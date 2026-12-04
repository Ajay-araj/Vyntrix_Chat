from io import BytesIO
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient
from reportlab.platypus import Paragraph, SimpleDocTemplate
from reportlab.lib.styles import getSampleStyleSheet

from app import dependencies, security
from app.main import app
from app.services import agent, rag
from app.services.common import DomainError


def _make_pdf_bytes(text: str) -> bytes:
    buf = BytesIO()
    doc = SimpleDocTemplate(buf)
    styles = getSampleStyleSheet()
    doc.build([Paragraph(text, styles['Normal'])])
    return buf.getvalue()


def test_rag_extract_text_supports_pdf_txt_md_csv_and_validates_limits():
    pdf_bytes = _make_pdf_bytes('Free delivery on hardware orders above INR 5000 within Shivamogga.')
    extracted = rag.extract_document_text(pdf_bytes, 'delivery-policy.pdf')
    assert 'Free delivery' in extracted and '5000' in extracted

    assert 'SKU' in rag.extract_document_text(b'SKU,Name\nBLD-CEM50,Cement', 'sheet.csv')
    assert 'Warranty' in rag.extract_document_text(b'# Warranty\n12 months motor warranty.', 'warranty.md')

    with pytest.raises(DomainError) as empty_err:
        rag.extract_document_text(b'', 'empty.txt')
    assert empty_err.value.code == 'empty_document'

    with pytest.raises(DomainError) as ext_err:
        rag.extract_document_text(b'binary', 'malware.exe')
    assert ext_err.value.code == 'unsupported_document_type'

    with pytest.raises(DomainError) as size_err:
        rag.extract_document_text(b'a' * (rag.MAX_DOC_BYTES + 1), 'huge.txt')
    assert size_err.value.code == 'document_too_large'


def test_rag_chunk_text_splits_with_overlap():
    paragraph = ('Cement bags must be stored in a dry warehouse away from moisture. ' * 25).strip()
    chunks = rag.chunk_text(paragraph, chunk_size=300, overlap=60)
    assert len(chunks) >= 3
    assert all(len(chunk) <= 320 for chunk in chunks)
    # Overlap preserves shared words between consecutive chunks.
    assert any(word in chunks[1] for word in chunks[0].split()[-8:])


def test_login_rate_limiter_blocks_brute_force_and_clears_on_success():
    key = '127.0.0.1:attacker@example.com'
    security.clear_login_failures(key)
    for _ in range(security.LOGIN_MAX_ATTEMPTS):
        security.check_login_rate_limit(key)
        security.record_login_failure(key)
    with pytest.raises(DomainError) as blocked:
        security.check_login_rate_limit(key)
    assert blocked.value.status == 429 and blocked.value.code == 'rate_limited'
    security.clear_login_failures(key)
    security.check_login_rate_limit(key)


def test_langgraph_agent_executes_rag_knowledge_and_catalogue_tools(monkeypatch):
    monkeypatch.setenv('VYNTRIX_AI_MODE', 'gemini')
    monkeypatch.setenv('GEMINI_API_KEY', 'test-gemini-key')
    monkeypatch.setenv('GEMINI_MODEL', 'gemini-2.5-flash')

    fake_shop = SimpleNamespace(
        business_id=1,
        business=SimpleNamespace(name='Suvarna Hardware', currency='INR', business_type='Hardware', preferred_language='English'),
        db=SimpleNamespace(),
        actor=SimpleNamespace(id=1, role='owner', name='Owner'),
    )
    monkeypatch.setattr(
        agent,
        'search_knowledge',
        lambda _shop, _q, **_kw: [{
            'document_id': 7,
            'title': 'Delivery & Bulk Policy',
            'category': 'policy',
            'chunk_index': 0,
            'score': 0.91,
            'content': 'Orders above INR 5,000 qualify for free local delivery within 24 hours.',
            'excerpt': 'Orders above INR 5,000 qualify for free local delivery within 24 hours.',
        }],
    )

    turn = {'count': 0}

    def fake_gemini(url, *, headers, json, timeout):
        turn['count'] += 1
        if turn['count'] == 1:
            return httpx.Response(200, request=httpx.Request('POST', url), json={
                'candidates': [{'content': {'parts': [
                    {'functionCall': {'name': 'search_knowledge', 'args': {'query': 'free delivery minimum order'}}}
                ]}}],
            })
        assert json['contents'][-1]['parts'][0]['functionResponse']['name'] == 'search_knowledge'
        return httpx.Response(200, request=httpx.Request('POST', url), json={
            'candidates': [{'content': {'parts': [
                {'text': 'According to our Delivery & Bulk Policy, orders above INR 5,000 get free local delivery within 24 hours.'}
            ]}}],
        })

    monkeypatch.setattr(httpx, 'post', fake_gemini)
    result = agent.run_agent_chat(fake_shop, message='Do you offer free delivery?', preferred_language='en-IN')
    assert result['provider'] == 'gemini'
    assert result['intent'] == 'knowledge_lookup'
    assert len(result['citations']) == 1
    assert result['citations'][0]['title'] == 'Delivery & Bulk Policy'
    assert result['tool_calls'][0]['name'] == 'search_knowledge'


def test_knowledge_and_staff_rbac_routes_without_db(monkeypatch):
    fake_db = SimpleNamespace(commit=lambda: None, flush=lambda: None)
    staff_shop = SimpleNamespace(
        business_id=1,
        business=SimpleNamespace(name='Suvarna Hardware', currency='INR', business_type='Hardware', preferred_language='English'),
        db=fake_db,
        actor=SimpleNamespace(id=2, role='staff', name='Staff Operator'),
    )
    owner_shop = SimpleNamespace(
        business_id=1,
        business=staff_shop.business,
        db=fake_db,
        actor=SimpleNamespace(id=1, role='owner', name='Owner'),
    )

    monkeypatch.setattr(
        'app.api.search_knowledge',
        lambda _shop, query, **_kw: [{
            'document_id': 3,
            'title': 'Warranty Policy',
            'category': 'policy',
            'chunk_index': 0,
            'score': 0.88,
            'content': f'Warranty details matching {query}.',
            'excerpt': f'Warranty details matching {query}.',
        }],
    )

    try:
        app.dependency_overrides[dependencies.current_shop] = lambda: staff_shop
        with TestClient(app) as client:
            # Staff can search knowledge documents.
            search = client.post('/api/v1/knowledge/search', json={'query': 'warranty'})
            assert search.status_code == 200
            assert search.json()['results'][0]['title'] == 'Warranty Policy'
            # Staff cannot upload documents or update staff accounts (owner_required -> 403).
            denied_upload = client.post(
                '/api/v1/knowledge/documents',
                files={'file': ('policy.txt', b'No returns after 7 days.', 'text/plain')},
                data={'title': 'Returns', 'category': 'policy'},
            )
            assert denied_upload.status_code == 403
            denied_staff = client.patch('/api/v1/business/staff/2', json={'active': False})
            assert denied_staff.status_code == 403

        app.dependency_overrides[dependencies.current_shop] = lambda: owner_shop
        monkeypatch.setattr(
            'app.api.upload_rag_document',
            lambda _shop, **_kw: SimpleNamespace(
                id=10,
                title='Returns',
                category='policy',
                filename='policy.txt',
                mime_type='text/plain',
                file_size=26,
                status='INDEXED',
                chunk_count=1,
                error_message=None,
                active=True,
                created_at='2026-12-04T12:00:00Z',
                updated_at='2026-12-04T12:00:00Z',
            ),
        )
        with TestClient(app) as client:
            uploaded = client.post(
                '/api/v1/knowledge/documents',
                files={'file': ('policy.txt', b'No returns after 7 days.', 'text/plain')},
                data={'title': 'Returns', 'category': 'policy'},
            )
            assert uploaded.status_code == 201
            assert uploaded.json()['status'] == 'INDEXED'
    finally:
        app.dependency_overrides.pop(dependencies.current_shop, None)


def test_staff_lifecycle_conversations_rag_and_pagination_integration(client_db):
    from secrets import token_urlsafe

    client, _ = client_db
    owner_pwd, staff_pwd = token_urlsafe(18), token_urlsafe(18)

    with TestClient(app) as north, TestClient(app) as south, TestClient(app) as staff_client:
        reg_n = north.post('/api/v1/auth/register', json={
            'name': 'North Owner',
            'email': 'north-stage2@business-demo.net',
            'password': owner_pwd,
            'business': {'name': 'North Hardware', 'business_type': 'Hardware'},
            'currency': 'INR',
        })
        assert reg_n.status_code == 201, reg_n.text

        reg_s = south.post('/api/v1/auth/register', json={
            'name': 'South Owner',
            'email': 'south-stage2@business-demo.net',
            'password': owner_pwd,
            'business': {'name': 'South Hardware', 'business_type': 'Hardware'},
            'currency': 'INR',
        })
        assert reg_s.status_code == 201, reg_s.text

        # 1. Staff lifecycle & session revocation
        created_staff = north.post('/api/v1/business/staff', json={
            'name': 'Kiran Staff',
            'email': 'kiran-stage2@business-demo.net',
            'password': staff_pwd,
        })
        assert created_staff.status_code == 201, created_staff.text
        staff_id = created_staff.json()['id']

        assert staff_client.post('/api/v1/auth/login', json={
            'email': 'kiran-stage2@business-demo.net',
            'password': staff_pwd,
        }).status_code == 200
        assert staff_client.get('/api/v1/auth/me').status_code == 200

        deactivated = north.delete(f'/api/v1/business/staff/{staff_id}')
        assert deactivated.status_code == 200 and deactivated.json()['active'] is False
        assert staff_client.get('/api/v1/auth/me').status_code == 401
        assert staff_client.post('/api/v1/auth/login', json={
            'email': 'kiran-stage2@business-demo.net',
            'password': staff_pwd,
        }).status_code == 401

        reactivated = north.patch(f'/api/v1/business/staff/{staff_id}', json={
            'name': 'Kiran Senior Staff',
            'active': True,
        })
        assert reactivated.status_code == 200
        assert reactivated.json()['active'] is True and reactivated.json()['name'] == 'Kiran Senior Staff'
        assert staff_client.post('/api/v1/auth/login', json={
            'email': 'kiran-stage2@business-demo.net',
            'password': staff_pwd,
        }).status_code == 200

        # 2. RAG Document upload, search, reindex, delete & tenant isolation
        pdf_bytes = _make_pdf_bytes('Free delivery within 24 hours on cement orders above INR 5000.')
        up = north.post(
            '/api/v1/knowledge/documents',
            files={'file': ('delivery.pdf', pdf_bytes, 'application/pdf')},
            data={'title': 'Delivery Policy', 'category': 'policy'},
        )
        assert up.status_code == 201, up.text
        doc_id = up.json()['id']
        assert up.json()['status'] == 'INDEXED' and up.json()['chunk_count'] >= 1

        docs_list = north.get('/api/v1/knowledge/documents')
        assert docs_list.status_code == 200 and len(docs_list.json()) == 1
        assert docs_list.headers['x-total-count'] == '1'
        assert south.get(f'/api/v1/knowledge/documents/{doc_id}').status_code == 404

        hit = staff_client.post('/api/v1/knowledge/search', json={'query': 'free delivery cement'})
        assert hit.status_code == 200 and len(hit.json()['results']) == 1
        assert hit.json()['results'][0]['title'] == 'Delivery Policy'
        assert south.post('/api/v1/knowledge/search', json={'query': 'free delivery cement'}).json()['results'] == []

        reindexed = north.post(f'/api/v1/knowledge/documents/{doc_id}/reindex')
        assert reindexed.status_code == 200 and reindexed.json()['status'] == 'INDEXED'

        # 3. Conversation persistence & multi-turn chat in mock mode + tenant isolation
        conv = north.post('/api/v1/conversations', json={'title': 'New conversation', 'preferred_language': 'en-IN'})
        assert conv.status_code == 201, conv.text
        conv_id = conv.json()['id']
        assert south.get(f'/api/v1/conversations/{conv_id}').status_code == 404

        turn1 = north.post('/api/v1/chat', json={
            'conversation_id': conv_id,
            'message': 'What is your free delivery policy?',
            'raw_transcript': 'what is your free delivery policy',
            'preferred_language': 'en-IN',
        })
        assert turn1.status_code == 200, turn1.text
        assert turn1.json()['conversation_id'] == conv_id
        assert len(turn1.json()['citations']) >= 1

        detail = north.get(f'/api/v1/conversations/{conv_id}')
        assert detail.status_code == 200
        msgs = detail.json()['messages']
        assert len(msgs) == 2
        assert msgs[0]['role'] == 'user' and msgs[0]['raw_transcript'] == 'what is your free delivery policy'
        assert msgs[1]['role'] == 'assistant' and len(msgs[1]['citations']) >= 1

        archived = north.delete(f'/api/v1/conversations/{conv_id}')
        assert archived.status_code == 200 and archived.json()['status'] == 'ARCHIVED'
        assert north.get(f'/api/v1/conversations/{conv_id}').status_code == 404

        deleted_doc = north.delete(f'/api/v1/knowledge/documents/{doc_id}')
        assert deleted_doc.status_code == 200 and deleted_doc.json()['active'] is False

        # 4. Pagination on existing seeded demo workspace (client)
        page1 = client.get('/api/v1/products?limit=5&offset=0')
        page2 = client.get('/api/v1/products?limit=5&offset=5')
        assert page1.status_code == 200 and len(page1.json()) == 5
        assert page2.status_code == 200 and len(page2.json()) == 5
        assert int(page1.headers['x-total-count']) >= 30
        assert {p['id'] for p in page1.json()}.isdisjoint({p['id'] for p in page2.json()})

        # 5. Audit log recorded staff lifecycle & knowledge events
        actions = {e['action'] for e in north.get('/api/v1/audit?limit=100').json()}
        assert {'STAFF_CREATED', 'STAFF_DEACTIVATED', 'STAFF_UPDATED',
                'KNOWLEDGE_DOCUMENT_UPLOADED', 'KNOWLEDGE_DOCUMENT_REINDEXED',
                'KNOWLEDGE_DOCUMENT_DELETED'} <= actions


def test_agent_stops_unnecessary_knowledge_retries_on_empty_kb(monkeypatch):
    monkeypatch.setenv('VYNTRIX_AI_MODE', 'gemini')
    monkeypatch.setenv('GEMINI_API_KEY', 'test-gemini-key')
    monkeypatch.setenv('GEMINI_MODEL', 'gemini-3.5-flash-lite')

    fake_shop = SimpleNamespace(
        business_id=1,
        business=SimpleNamespace(name='Suvarna Hardware', currency='INR', business_type='Hardware', preferred_language='English'),
        db=SimpleNamespace(scalar=lambda _stmt: None),
        actor=SimpleNamespace(id=1, role='owner', name='Owner'),
    )
    rag_calls = {'count': 0}

    def fake_search_knowledge(*_args, **_kwargs):
        rag_calls['count'] += 1
        return []

    monkeypatch.setattr(agent, 'search_knowledge', fake_search_knowledge)
    monkeypatch.setattr(
        agent,
        'match_catalogue',
        lambda _shop, _q: (
            [{'product_id': 1, 'name': 'OPC Cement', 'sku': 'CEM-OPC53', 'confidence': 0.99, 'method': 'exact', 'reason': 'Exact'}],
            {'product_id': 1},
            'Exact',
        ),
    )
    monkeypatch.setattr(
        agent,
        'get_product',
        lambda _shop, _pid: SimpleNamespace(
            id=1, sku='CEM-OPC53', name='OPC Cement', category='Building Materials', unit='bag',
            unit_price=390, tax_percent=28, on_hand=100, reserved=0, available=100, active=True,
        ),
    )

    toolbox = agent.AgentToolbox(fake_shop)
    first = toolbox.execute('search_knowledge', {'query': 'delivery policy'})
    second = toolbox.execute('search_knowledge', {'query': 'shipping charges'})
    catalogue = toolbox.execute('search_catalogue', {'query': 'cement'})

    assert first['knowledge_base_empty'] is True and first['stop_retrying'] is True
    assert second['knowledge_base_empty'] is True and second['stop_retrying'] is True
    assert rag_calls['count'] == 0
    assert len(catalogue['matches']) == 1 and catalogue['matches'][0]['sku'] == 'CEM-OPC53'


def test_agent_retry_guard_blocks_duplicates_allows_meaningful_change_and_finalizes(monkeypatch):
    monkeypatch.setenv('VYNTRIX_AI_MODE', 'gemini')
    monkeypatch.setenv('GEMINI_API_KEY', 'test-gemini-key')
    monkeypatch.setenv('GEMINI_MODEL', 'gemini-3.5-flash-lite')

    fake_shop = SimpleNamespace(
        business_id=1,
        business=SimpleNamespace(name='Suvarna Hardware', currency='INR', business_type='Hardware', preferred_language='English'),
        db=SimpleNamespace(scalar=lambda _stmt: 1),
        actor=SimpleNamespace(id=1, role='owner', name='Owner'),
    )
    queries_executed: list[tuple[str, str | None]] = []

    def fake_search_knowledge(_shop, query, *, category=None, **_kw):
        queries_executed.append((query, category))
        if query == 'warranty coverage' and category is None:
            return [{
                'document_id': 2,
                'title': 'Warranty Manual',
                'category': 'manual',
                'chunk_index': 0,
                'score': 0.85,
                'content': '5-year replacement warranty on CPVC pipes.',
                'excerpt': '5-year replacement warranty on CPVC pipes.',
            }]
        return []

    monkeypatch.setattr(agent, 'search_knowledge', fake_search_knowledge)
    toolbox = agent.AgentToolbox(fake_shop)

    r1 = toolbox.execute('search_knowledge', {'query': 'delivery policy', 'category': 'policy'})
    assert r1['results'] == [] and r1['stop_retrying'] is False
    # Subset / duplicate query with same category is blocked without querying RAG again.
    r_dup = toolbox.execute('search_knowledge', {'query': 'delivery', 'category': 'policy'})
    assert r_dup['duplicate_search'] is True and r_dup['stop_retrying'] is True
    # Meaningful category/context change is still allowed.
    r_broad = toolbox.execute('search_knowledge', {'query': 'delivery policy'})
    assert r_broad['results'] == [] and r_broad['stop_retrying'] is True
    # Meaningful new topic is still allowed once, and returns the matching document.
    r_new_topic = toolbox.execute('search_knowledge', {'query': 'warranty coverage'})
    assert len(r_new_topic['results']) == 1 and len(toolbox.citations) == 1
    assert queries_executed == [
        ('delivery policy', 'policy'),
        ('delivery policy', None),
        ('warranty coverage', None),
    ]

    # Verify finalize node stops infinite MAX_TOOL_TURNS loops cleanly.
    call_count = {'n': 0}

    def always_loop_until_none(url, *, headers, json, timeout):
        call_count['n'] += 1
        if json.get('toolConfig', {}).get('functionCallingConfig', {}).get('mode') == 'NONE':
            return httpx.Response(200, request=httpx.Request('POST', url), json={
                'candidates': [{'content': {'parts': [{'text': 'The uploaded documents do not cover export wire transfers.'}]}}],
            })
        return httpx.Response(200, request=httpx.Request('POST', url), json={
            'candidates': [{'content': {'parts': [
                {'functionCall': {'name': 'search_knowledge', 'args': {'query': f'wire export attempt {call_count["n"]}'}}}
            ]}}],
        })

    monkeypatch.setattr(httpx, 'post', always_loop_until_none)
    final_res = agent.run_agent_chat(fake_shop, message='Do you accept Euro wire transfers?', preferred_language='en-IN')
    assert call_count['n'] == agent.MAX_TOOL_TURNS + 1
    assert 'do not cover export wire transfers' in final_res['reply']


def test_agent_create_enquiry_avoids_duplicates_and_chat_routes_expose_blocks(client_db, monkeypatch):
    from sqlalchemy import select
    from app.models import Business, Enquiry, User
    from app.services.common import Shop

    client, sessions = client_db

    # 1. Verify AgentToolbox reuses the existing enquiry instead of creating duplicates on retry.
    products = client.get('/api/v1/products?search=CEM-OPC53').json()
    cement = next(p for p in products if p['sku'] == 'CEM-OPC53')
    initial_enquiries = client.get('/api/v1/enquiries').json()
    initial_count = len(initial_enquiries)

    with sessions.begin() as db:
        biz = db.scalar(select(Business).where(Business.slug == 'suvarna-hardware'))
        owner = db.scalar(select(User).where(User.business_id == biz.id, User.role == 'owner').order_by(User.id))
        shop = Shop(db=db, actor=owner)
        toolbox = agent.AgentToolbox(shop)

        first = toolbox.execute('create_enquiry_and_match', {
            'message': 'Need 5 pipes',
            'customer_name': 'Walk-in Customer',
        })
        assert first['state'] == 'NEEDS_CLARIFICATION'

        second = toolbox.execute('create_enquiry_and_match', {
            'message': '5 bags of OPC 53 Cement',
            'items': [{'product_id': cement['id'], 'quantity': 5}],
        })
        assert second['id'] == first['id']
        assert second['state'] == 'MATCHED'
        assert second['items'][0]['product_id'] == cement['id']
        assert second['items'][0]['quantity'] == 5

        third = toolbox.execute('create_enquiry_and_match', {
            'message': '5 bags of OPC 53 Cement',
        })
        assert third['id'] == first['id']
        assert third.get('already_created') is True

        quote = toolbox.execute('draft_quotation_from_enquiry', {'enquiry_id': second['id']})
        assert quote['status'] == 'PENDING_APPROVAL'

    after_enquiries = client.get('/api/v1/enquiries').json()
    assert len(after_enquiries) == initial_count + 1

    # 2. Verify /chat/messages & /chat/threads/{id} expose RAG citations and structured workflow blocks.
    pdf_bytes = _make_pdf_bytes('Free delivery within 24 hours on cement orders above INR 5000.')
    up = client.post(
        '/api/v1/knowledge/documents',
        files={'file': ('delivery.pdf', pdf_bytes, 'application/pdf')},
        data={'title': 'Delivery Policy', 'category': 'policy'},
    )
    assert up.status_code == 201

    res = client.post('/api/v1/chat/messages', json={
        'message': 'What is your free delivery policy?',
        'language': 'en-IN',
    })
    assert res.status_code == 200, res.text
    body = res.json()
    assert len(body['assistant_message']['citations']) >= 1
    assert body['assistant_message']['citations'][0]['title'] == 'Delivery Policy'

    # Also test structured enquiry_summary, quotation_preview, and approval_request in /chat/messages.
    monkeypatch.setattr(
        'app.chat_routes.run_agent_chat',
        lambda *_a, **_kw: {
            'reply': f'Drafted {quote["number"]} from {second["reference"]}.',
            'intent': 'quotation_drafted',
            'language_code': 'en-IN',
            'provider': 'gemini',
            'matched_products': [],
            'citations': body['assistant_message']['citations'],
            'tool_calls': [],
            'enquiry': {'id': second['id']},
            'quotation': {'id': quote['id']},
        },
    )
    res2 = client.post('/api/v1/chat/messages', json={
        'thread_id': int(body['thread_id']),
        'message': 'Draft a quote for 5 bags of cement',
        'language': 'en-IN',
    })
    assert res2.status_code == 200, res2.text
    blocks = {b['type']: b for b in res2.json()['assistant_message']['structured']}
    assert 'enquiry_summary' in blocks and blocks['enquiry_summary']['enquiry']['id'] == second['id']
    assert 'quotation_preview' in blocks and blocks['quotation_preview']['quotation']['id'] == quote['id']
    assert 'approval_request' in blocks and blocks['approval_request']['quotation_id'] == quote['id']

    thread = client.get(f'/api/v1/chat/threads/{body["thread_id"]}').json()
    last_msg = thread['messages'][-1]
    assert len(last_msg['citations']) >= 1
    assert {b['type'] for b in last_msg['structured']} >= {'enquiry_summary', 'quotation_preview', 'approval_request'}


def test_groq_langgraph_agent_and_gemini_failover(monkeypatch):
    monkeypatch.setenv('VYNTRIX_AI_MODE', 'groq')
    monkeypatch.setenv('GROQ_API_KEY', 'test-groq-key')
    monkeypatch.setenv('GROQ_MODEL', 'llama-3.3-70b-versatile')

    fake_shop = SimpleNamespace(
        business_id=1,
        business=SimpleNamespace(name='Suvarna Hardware', currency='INR', business_type='Hardware', preferred_language='English'),
        db=SimpleNamespace(),
        actor=SimpleNamespace(id=1, role='owner', name='Owner'),
    )
    monkeypatch.setattr(
        agent,
        'search_knowledge',
        lambda _shop, _q, **_kw: [{
            'document_id': 7,
            'title': 'Delivery & Bulk Pricing Policy',
            'category': 'policy',
            'chunk_index': 0,
            'score': 0.91,
            'content': 'Orders above INR 5,000 qualify for free local delivery within 24 hours.',
            'excerpt': 'Orders above INR 5,000 qualify for free local delivery within 24 hours.',
        }],
    )

    turn = {'count': 0}

    def fake_groq(url, *, headers, json, timeout):
        assert url == 'https://api.groq.com/openai/v1/chat/completions'
        assert headers['Authorization'] == 'Bearer test-groq-key'
        turn['count'] += 1
        if turn['count'] == 1:
            return httpx.Response(200, request=httpx.Request('POST', url), json={
                'choices': [{'message': {
                    'role': 'assistant',
                    'content': '',
                    'tool_calls': [{
                        'id': 'call_1',
                        'type': 'function',
                        'function': {'name': 'search_knowledge', 'arguments': '{"query": "free delivery"}'},
                    }],
                }}],
            })
        assert json['messages'][-1]['role'] == 'tool'
        return httpx.Response(200, request=httpx.Request('POST', url), json={
            'choices': [{'message': {
                'role': 'assistant',
                'content': 'Orders above INR 5,000 qualify for free local delivery per Delivery & Bulk Pricing Policy.',
            }}],
        })

    monkeypatch.setattr(httpx, 'post', fake_groq)
    res = agent.run_agent_chat(fake_shop, message='Do you offer free delivery?', preferred_language='en-IN')
    assert res['provider'] == 'groq'
    assert res['intent'] == 'knowledge_lookup'
    assert len(res['citations']) == 1

    # Also test automatic failover from Gemini to Groq when Gemini fails.
    monkeypatch.setenv('VYNTRIX_AI_MODE', 'gemini')
    monkeypatch.setenv('GEMINI_API_KEY', 'test-gemini-key')
    turn['count'] = 0

    def gemini_fail_then_groq(url, *, headers, json, timeout):
        if 'generativelanguage.googleapis.com' in url:
            return httpx.Response(503, request=httpx.Request('POST', url), json={'error': 'unavailable'})
        return fake_groq(url, headers=headers, json=json, timeout=timeout)

    monkeypatch.setattr(httpx, 'post', gemini_fail_then_groq)
    failover = agent.run_agent_chat(fake_shop, message='Do you offer free delivery?', preferred_language='en-IN')
    assert failover['provider'] == 'groq'
    assert len(failover['citations']) == 1
