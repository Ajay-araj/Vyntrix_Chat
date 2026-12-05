from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from io import BytesIO
from threading import Barrier

from pypdf import PdfReader
from sqlalchemy import select

from app.models import FollowUp, Product, StockReservation
from app.services.common import shop_today


API = '/api/v1'


def submit(client, message, name='Suresh Demo'):
    result = client.post(API + '/enquiries', json={'customer_name': name, 'message': message})
    assert result.status_code == 201, result.text
    assert result.json()['state'] == 'RECEIVED'
    entry_id = result.json()['id']
    result = client.post(f'{API}/enquiries/{entry_id}/process')
    assert result.status_code == 200, result.text
    return result.json()


def draft(client, entry_id):
    result = client.post(f'{API}/enquiries/{entry_id}/quotation')
    assert result.status_code == 200, result.text
    return result.json()


def approve(client, quote, key):
    return client.post(f'{API}/quotations/{quote["id"]}/approve', json={'version': quote['version']},
                       headers={'Idempotency-Key': key})


def test_inventory_summary_follow_up_reschedule_and_audit_paging(client_db):
    client, _ = client_db
    summary_url = API + '/inventory/summary'
    baseline = client.get(summary_url).json()
    created = client.post(API + '/products', json={
        'name': 'Ledger Test Product', 'sku': 'LEDGER-TEST', 'category': 'Test',
        'unit': 'piece', 'description': 'A product for inventory verification.',
        'unit_price': '12.00', 'tax_percent': 0, 'min_stock': 10, 'on_hand': 0, 'active': True,
    })
    assert created.status_code == 201
    product_id = created.json()['id']
    product_url = f'{API}/products/{product_id}'
    assert client.get(summary_url).json()['out_of_stock_products'] == baseline['out_of_stock_products'] + 1
    adjusted = client.patch(product_url + '/stock', json={'on_hand': 8, 'note': 'Received stock'})
    assert adjusted.status_code == 200 and adjusted.json()['available'] == 8
    assert client.get(summary_url).json()['low_stock_products'] == baseline['low_stock_products'] + 1

    enquiry = client.post(API + '/enquiries', json={'customer_name': 'Ledger Test Customer', 'message': 'Need three units.'})
    assert enquiry.status_code == 201
    entry_id = enquiry.json()['id']
    assert client.post(f'{API}/enquiries/{entry_id}/items', json={'product_id': product_id, 'quantity': 3}).status_code == 201
    quote = draft(client, entry_id)
    assert approve(client, quote, 'ledger-verification').status_code == 200
    stock = client.get(product_url).json()
    assert (stock['on_hand'], stock['reserved'], stock['available']) == (8, 3, 5)
    assert client.get(summary_url).json()['reserved_products'] == baseline['reserved_products'] + 1
    history = client.get(product_url + '/stock-history').json()
    assert [event['kind'] for event in history] == ['RESERVATION', 'ADJUSTMENT', 'OPENING']

    follow_up = next(row for row in client.get(API + '/follow-ups').json() if row['quotation_id'] == quote['id'])
    follow_up_url = f'{API}/follow-ups/{follow_up["id"]}'
    assert client.get(follow_up_url).json() == follow_up
    due_date = (shop_today() + timedelta(days=9)).isoformat()
    for notes in ['Check availability', 'Confirmed with customer']:
        saved = client.patch(follow_up_url, json={'status': 'PENDING', 'notes': notes, 'due_date': due_date})
        assert saved.status_code == 200 and saved.json()['due_date'] == due_date
    saved = client.get(follow_up_url).json()
    assert saved['notes'] == 'Confirmed with customer'
    first = client.get(API + '/audit?action=FOLLOW_UP_UPDATED&limit=1&offset=0').json()[0]
    second = client.get(API + '/audit?action=FOLLOW_UP_UPDATED&limit=1&offset=1').json()[0]
    assert first['id'] != second['id']
    assert first['record_id'] == second['record_id'] == follow_up['id']


def test_pending_and_rejected_pdf_copies_do_not_approve_quotation(client_db):
    client, sessions = client_db
    quote = draft(client, submit(client, 'I need 2 bags of cement.')['id'])
    quote_url = f'{API}/quotations/{quote["id"]}'
    pdf_url = quote_url + '/pdf'
    assert client.get(pdf_url, params={'preview': 'draft', 'version': quote['version'] + 1}).json()['error']['code'] == 'stale_version'

    draft_pdf = client.get(pdf_url, params={'preview': 'draft', 'version': quote['version']})
    assert draft_pdf.status_code == 200
    assert draft_pdf.headers['content-type'] == 'application/pdf'
    assert draft_pdf.headers['content-disposition'].endswith('-draft.pdf"')
    draft_text = PdfReader(BytesIO(draft_pdf.content)).pages[0].extract_text()
    assert 'DRAFT - PENDING APPROVAL' in draft_text
    assert quote['number'] in draft_text and 'Grand total' in draft_text
    pending = client.get(quote_url).json()
    assert pending['status'] == 'PENDING_APPROVAL' and pending['pdf_status'] == 'PENDING'

    rejected = client.post(quote_url + '/reject', json={'version': quote['version']})
    assert rejected.status_code == 200
    assert client.get(pdf_url, params={'preview': 'draft'}).json()['error']['code'] == 'preview_unavailable'
    rejected_pdf = client.get(pdf_url, params={'preview': 'rejected', 'version': quote['version']})
    assert rejected_pdf.status_code == 200
    assert rejected_pdf.headers['content-disposition'].endswith('-rejected.pdf"')
    assert 'REJECTED - FOR REFERENCE' in PdfReader(BytesIO(rejected_pdf.content)).pages[0].extract_text()
    assert client.get(pdf_url).status_code == 409
    with sessions() as db:
        assert db.scalar(select(StockReservation.id).where(StockReservation.quotation_id == quote['id'])) is None


def test_complete_workflow_edit_pdf_followup_duplicate_and_release(client_db):
    client, sessions = client_db
    assert len(client.get(API + '/products').json()) >= 30
    seeded_entries = client.get(API + '/enquiries').json()
    assert len(seeded_entries) >= 8
    assert {'COMPLETED', 'REJECTED', 'NEEDS_CLARIFICATION', 'PENDING_APPROVAL'} <= {entry['state'] for entry in seeded_entries}
    entry = submit(client, 'I need 20 bags of cement and 10 PVC pipes 15mm.')
    assert entry['state'] == 'MATCHED'
    quote = draft(client, entry['id'])
    quote_url = f'{API}/quotations/{quote["id"]}'
    assert quote['total'] == '11695.00'
    assert client.get(quote_url + '/pdf').status_code == 409
    sku = quote['items'][0]['sku']
    product_id = quote['items'][0]['product_id']
    before = client.get(f'{API}/products/{product_id}').json()['available']
    changes = {'version': quote['version'], 'items': [{'product_id': product_id, 'quantity': 2}], 'discount_percent': '5.00'}
    edited = client.put(quote_url, json=changes)
    assert edited.status_code == 200, edited.text
    edited = edited.json()
    assert edited['version'] == quote['version'] + 1
    assert client.get(f'{API}/products/{product_id}').json()['available'] == before
    assert approve(client, quote, 'old-version').json()['error']['code'] == 'stale_version'
    first = approve(client, edited, 'approve-once')
    assert first.status_code == 200, first.text
    assert first.json()['status'] == 'APPROVED'
    assert first.json()['pdf_status'] == 'READY'
    assert approve(client, edited, 'approve-once').status_code == 200
    assert approve(client, edited, 'different-key').status_code == 409
    assert client.get(f'{API}/products/{product_id}').json()['available'] == before - 2
    result = client.get(quote_url + '/pdf')
    assert result.headers['content-type'] == 'application/pdf'
    pdf_text = PdfReader(BytesIO(result.content)).pages[0].extract_text()
    assert edited['number'] in pdf_text and sku in pdf_text and 'Suresh Demo' in pdf_text
    assert 'Grand total' in pdf_text
    tasks = [item for item in client.get(API + '/follow-ups').json() if item['quotation_id'] == quote['id']]
    assert len(tasks) == 1
    task = tasks[0]
    assert client.get(f'{API}/follow-ups/{task["id"]}/preview').json()['simulated'] is True
    counts = client.get(API + '/dashboard').json()
    assert counts['measured_workflows'] == 1 and counts['measured_processing_ms'] > 0
    revised = client.put(quote_url, json={**changes, 'version': edited['version']})
    assert revised.status_code == 200, revised.text
    assert revised.json()['status'] == 'PENDING_APPROVAL'
    assert client.get(quote_url + '/pdf').status_code == 409
    assert client.get(f'{API}/products/{product_id}').json()['available'] == before
    assert approve(client, edited, 'approve-once').json()['error']['code'] == 'stale_version'
    with sessions() as db:
        reservations = db.scalars(select(StockReservation).where(StockReservation.quotation_id == quote['id'])).all()
        assert len(reservations) == 1 and reservations[0].released_at is not None
        assert db.get(FollowUp, task['id']).status == 'CANCELLED'
    events = client.get(API + '/audit?limit=200').json()
    assert {'APPROVAL_GRANTED', 'STOCK_RESERVED', 'STOCK_RELEASED', 'FOLLOW_UP_CREATED', 'PDF_GENERATED'} <= {
        event['action'] for event in events
    }


def test_clarification_manual_alias_learning_and_input_validation(client_db):
    client, _ = client_db
    entry = submit(client, 'Give me 10 pipes.')
    item = entry['items'][0]
    assert entry['state'] == 'NEEDS_CLARIFICATION'
    assert len(item['candidates']) >= 3 and item['product'] is None
    assert client.post(f'{API}/enquiries/{entry["id"]}/quotation').status_code == 409
    candidate = next(row for row in item['candidates'] if row['sku'] == 'PL-PVC15')
    path = f'{API}/enquiries/{entry["id"]}/items/{item["id"]}'
    assert client.patch(path, json={'product_id': candidate['product_id'], 'quantity': 0}).status_code == 422
    fixed = client.patch(path, json={'product_id': candidate['product_id'], 'quantity': 10})
    assert fixed.status_code == 200, fixed.text
    assert fixed.json()['state'] == 'MATCHED'
    assert submit(client, '3 pipes.')['state'] == 'NEEDS_CLARIFICATION'
    new = submit(client, '2 contractor glow bulbs.')
    bulb = client.get(API + '/products?search=EL-LED9').json()[0]
    resolved = client.patch(f'{API}/enquiries/{new["id"]}/items/{new["items"][0]["id"]}',
                            json={'product_id': bulb['id'], 'quantity': 2, 'remember_alias': True})
    assert resolved.status_code == 200, resolved.text
    remembered = submit(client, '3 contractor glow bulbs.')
    assert remembered['items'][0]['method'] == 'alias'
    assert remembered['items'][0]['product']['id'] == bulb['id']
    unsafe = client.put(f'{API}/quotations/{draft(client, remembered["id"])["id"]}',
                        json={'version': 1, 'items': [{'product_id': bulb['id'], 'quantity': 3, 'unit_price': '0.00'}]})
    assert unsafe.status_code == 422


def test_insufficient_stock_rolls_back_every_line(client_db):
    client, sessions = client_db
    entry = submit(client, 'I need 2 bags of cement and 15 wall fans.')
    quote = draft(client, entry['id'])
    before = {line['product_id']: line['available'] for line in quote['items']}
    result = approve(client, quote, 'shortage-test')
    assert result.status_code == 409, result.text
    assert result.json()['error']['details']['items'][0]['sku'] == 'EL-FAN400'
    assert client.get(f'{API}/quotations/{quote["id"]}').json()['status'] == 'PENDING_APPROVAL'
    for product_id, amount in before.items():
        assert client.get(f'{API}/products/{product_id}').json()['available'] == amount
    with sessions() as db:
        assert db.scalar(select(StockReservation.id).where(StockReservation.quotation_id == quote['id'])) is None
        assert db.scalar(select(FollowUp.id).where(FollowUp.quotation_id == quote['id'])) is None
    assert client.get(API + '/audit?action=APPROVAL_BLOCKED').json()[0]['record_id'] == quote['id']


def test_concurrent_quotes_cannot_reserve_the_same_stock(client_db):
    client, sessions = client_db
    first = draft(client, submit(client, 'I need 2 wall fans.', 'Customer One')['id'])
    second = draft(client, submit(client, 'I need 2 wall fans.', 'Customer Two')['id'])
    barrier = Barrier(2)

    def act(quote):
        barrier.wait(timeout=10)
        return approve(client, quote, f'concurrent-{quote["id"]}')

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(act, (first, second)))
    assert sorted(result.status_code for result in results) == [200, 409]
    with sessions() as db:
        product = db.scalar(select(Product).where(Product.sku == 'EL-FAN400'))
        assert product.available == 0 and product.reserved == 2
        reservations = db.scalars(select(StockReservation).where(StockReservation.product_id == product.id)).all()
        assert len(reservations) == 1 and reservations[0].quantity == 2


def test_failed_pdf_retries_without_a_second_reservation(client_db, monkeypatch):
    from app.services import pdf

    client, sessions = client_db
    quote = draft(client, submit(client, 'I need 2 brass padlock.')['id'])
    actual = pdf.render_pdf

    def failed_pdf(*_args):
        raise RuntimeError('Render failure for integration test')

    monkeypatch.setattr(pdf, 'render_pdf', failed_pdf)
    approved = approve(client, quote, 'pdf-failure')
    assert approved.json()['status'] == 'APPROVED'
    assert approved.json()['pdf_status'] == 'FAILED'
    assert client.get(f'{API}/quotations/{quote["id"]}/pdf').status_code == 503
    monkeypatch.setattr(pdf, 'render_pdf', actual)
    assert client.get(f'{API}/quotations/{quote["id"]}/pdf').status_code == 200
    with sessions() as db:
        assert len(db.scalars(select(StockReservation).where(StockReservation.quotation_id == quote['id'])).all()) == 1


def test_unavailable_ai_persists_error_and_allows_manual_items(client_db, monkeypatch):
    client, _ = client_db
    monkeypatch.setenv('VYNTRIX_AI_MODE', 'openai')
    monkeypatch.delenv('OPENAI_API_KEY', raising=False)
    entry = client.post(API + '/enquiries', json={'customer_name': 'Owner Entered',
                                                  'message': 'Please quote a new product'}).json()
    path = f'{API}/enquiries/{entry["id"]}'
    result = client.post(path + '/process')
    assert result.status_code == 503
    assert result.json()['error']['code'] == 'ai_unavailable'
    fetched = client.get(path).json()
    assert fetched['state'] == 'FAILED' and fetched['message'] == entry['message']
    assert fetched['analysis_source'] is None and fetched['items'] == []
    product = client.get(API + '/products?search=CEM-OPC53').json()[0]
    manual = client.post(path + '/items', json={'product_id': product['id'], 'quantity': 3})
    assert manual.status_code == 201
    assert client.get(path).json()['items'][0]['method'] == 'owner'
    quote = draft(client, entry['id'])
    assert quote['currency'] == client.get(API + '/business').json()['currency']
    assert quote['total'] == '1497.60'


def test_failed_reanalysis_preserves_saved_enquiry_items(client_db, monkeypatch):
    from app.services import enquiries
    from app.services.common import DomainError
    from app.services.extraction import Extraction

    client, _ = client_db
    entry = submit(client, 'I need 2 bags of cement.')
    path = f'{API}/enquiries/{entry["id"]}'
    item = entry['items'][0]
    confirmed = client.patch(path + f'/items/{item["id"]}', json={
        'product_id': item['product']['id'],
        'quantity': 4,
    })
    assert confirmed.status_code == 200
    original = client.get(path).json()
    assert original['items'][0]['method'] == 'owner'

    def analysis_unavailable(*_args, **_kwargs):
        raise DomainError(503, 'ai_unavailable', 'Analysis unavailable.')

    monkeypatch.setattr(enquiries, 'extract_enquiry', analysis_unavailable)
    assert client.post(path + '/process', json={'message': 'Change to 9 bags of cement.'}).status_code == 503
    saved = client.get(path).json()
    assert saved['state'] == 'MATCHED'
    assert saved['items'] == original['items']
    assert saved['reviewed_message'] == original['reviewed_message']
    assert saved['processing_error'] == 'Analysis unavailable.'

    monkeypatch.setattr(enquiries, 'extract_enquiry', lambda *_args, **_kwargs: Extraction('en', [], 'mock'))
    result = client.post(path + '/process', json={'message': 'Try a different request.'})
    assert result.status_code == 200
    saved = result.json()
    assert saved['state'] == 'MATCHED'
    assert saved['items'] == original['items']
    assert saved['reviewed_message'] == original['reviewed_message']
    assert 'No usable product lines' in saved['processing_error']


def test_reviewed_message_preserves_original_and_conflicting_units_require_review(client_db):
    client, _ = client_db
    entry = submit(client, 'I need 2 kg cement.')
    assert entry['state'] == 'NEEDS_CLARIFICATION'
    assert entry['items'][0]['product'] is None
    record = client.post(f'{API}/enquiries/{entry["id"]}/process', json={'message': 'I need 2 bags of cement.'}).json()
    assert record['message'] == 'I need 2 kg cement.'
    assert record['reviewed_message'] == 'I need 2 bags of cement.'
    assert record['state'] == 'MATCHED'


def test_product_and_rate_changes_persist_and_quotes_keep_reviewed_snapshot(client_db):
    client, _ = client_db
    payload = {
        'sku': 'NEW-SKU', 'name': 'Test Gasket', 'category': 'Test Components', 'description': 'Owner-added gasket.',
        'unit': 'piece', 'unit_price': '24.25', 'tax_percent': '8', 'min_stock': 2, 'active': True, 'on_hand': 6,
    }
    response = client.post(API + '/products', json=payload)
    assert response.status_code == 201, response.text
    product = response.json()
    assert client.get(API + '/products?search=NEW-SKU').json()[0]['id'] == product['id']
    assert payload['category'] in client.get(API + '/products/categories').json()
    quote = draft(client, submit(client, 'I need 2 test gasket.')['id'])
    assert quote['total'] == '52.38'
    del payload['on_hand']
    payload['unit_price'] = '29.00'
    assert client.put(f'{API}/products/{product["id"]}', json=payload).status_code == 200
    assert client.get(f'{API}/quotations/{quote["id"]}').json()['total'] == '52.38'
    assert approve(client, quote, 'snapshot-approved').json()['total'] == '52.38'
    updated = client.put(f'{API}/quotations/{quote["id"]}',
                         json={'version': 1, 'items': [{'product_id': product['id'], 'quantity': 2}]}).json()
    assert updated['total'] == '62.64'


def test_ai_extraction_cannot_silently_match_an_omitted_specification(client_db, monkeypatch):
    from app.services import enquiries
    from app.services.extraction import Extraction
    from app.services.matching import ExtractedItem

    client, _ = client_db
    monkeypatch.setattr(enquiries, 'extract_enquiry', lambda *_args, **_kwargs:
                        Extraction('en', [ExtractedItem('cpvc pipe', 2)], 'ollama'))
    parsed = submit(client, 'I need 2 CPVC pipes 35mm.')
    assert parsed['analysis_source'] == 'ollama'
    assert parsed['state'] == 'NEEDS_CLARIFICATION'
    assert parsed['items'][0]['product'] is None
    assert 'omitted a size' in parsed['items'][0]['reason']
    path = f'{API}/enquiries/{parsed["id"]}'
    removed = client.delete(f'{path}/items/{parsed["items"][0]["id"]}')
    assert removed.status_code == 200
    record = client.get(path).json()
    assert record['state'] == 'RECEIVED' and record['items'] == []
    assert record['message'] == 'I need 2 CPVC pipes 35mm.'

