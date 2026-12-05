from secrets import token_urlsafe

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.main import app
from app.db import database_url
from app.models import User
from app.security import COOKIE


API = '/api/v1'


def test_missing_database_configuration_is_explicit(monkeypatch):
    monkeypatch.setenv('DATABASE_URL', '')
    with pytest.raises(RuntimeError, match='Set DATABASE_URL'):
        database_url()


def register(client, key, password, name='North Workshop'):
    result = client.post(API + '/auth/register', json={
        'name': 'Example Owner',
        'email': f'{key}@business-demo.net',
        'password': password,
        'business': {'name': name, 'business_type': 'Tailoring'},
        'currency': 'INR',
    })
    assert result.status_code == 201, result.text
    assert 'HttpOnly' in result.headers['set-cookie'] and 'SameSite=lax' in result.headers['set-cookie']
    return result.json()


def test_registration_login_and_revocable_session(client_db):
    _demo, sessions = client_db
    password = token_urlsafe(18) + ' '
    with TestClient(app, base_url='https://testserver') as client:
        assert client.get(API + '/dashboard').status_code == 401
        account = register(client, 'owner-session', password)
        assert account['role'] == 'owner'
        assert 'password' not in account and 'password_hash' not in account
        assert client.get(API + '/auth/me').json() == account
        with sessions() as db:
            stored = db.get(User, account['id'])
            assert stored.password_hash.startswith('$argon2id$') and password not in stored.password_hash
        token = client.cookies.get(COOKIE)
        blocked = client.post(API + '/auth/logout', headers={'Origin': 'https://untrusted.example'})
        assert blocked.status_code == 403
        assert client.get(API + '/auth/me').status_code == 200
        assert client.post(API + '/auth/logout').status_code == 204
        assert client.get(API + '/auth/me').status_code == 401
        with TestClient(app) as stale:
            stale.cookies.set(COOKIE, token)
            assert stale.get(API + '/auth/me').status_code == 401
            stale.cookies.set(COOKIE, 'invalid-signed-session')
            assert stale.get(API + '/auth/me').status_code == 401
        login = {'email': account['email'], 'password': password.strip()}
        assert client.post(API + '/auth/login', json=login).status_code == 401
        login['password'] = password
        assert client.post(API + '/auth/login', json=login).json() == account
        assert client.get(API + '/dashboard').json()['total_products'] == 0


def test_tenant_isolation_staff_boundaries_and_persisted_customer_relationships(client_db):
    _demo, sessions = client_db
    owner_password, staff_password = token_urlsafe(18), token_urlsafe(18)
    with TestClient(app) as owner, TestClient(app) as other, TestClient(app) as staff:
        north = register(owner, 'tenant-north', owner_password)
        south = register(other, 'tenant-south', owner_password, name='South Tailoring')
        assert north['business_id'] != south['business_id']
        profile = owner.get(API + '/business').json()
        assert profile['name'] == 'North Workshop' and profile['business_type'] == 'Tailoring'
        result = owner.put(API + '/business', json={
            'name': 'North Textiles', 'business_type': 'Textile retail', 'location': 'Pune',
            'max_discount_percent': '4.50', 'quote_validity_days': 12, 'follow_up_days': 3,
            'preferred_language': 'Hindi',
        })
        assert result.status_code == 200 and result.json()['quote_validity_days'] == 12, result.text
        assert other.get(API + '/business').json()['name'] == 'South Tailoring'

        customer_response = owner.post(API + '/customers', json={'name': 'Example Client', 'phone': '555-0100'})
        assert customer_response.status_code == 201, customer_response.text
        customer_id = customer_response.json()['id']
        customer_path = f'{API}/customers/{customer_id}'
        assert other.get(customer_path).status_code == 404
        assert other.put(customer_path, json={'name': 'Other business'}).status_code == 404
        assert other.post(API + '/enquiries', json={'customer_id': customer_id, 'message': 'Need a sample'}).status_code == 404
        assert owner.get(API + '/customers?search=555').json()[0]['id'] == customer_id

        product_payload = {
            'name': 'Cotton Fabric', 'sku': 'CT-01', 'category': 'Fabric', 'description': 'Plain cotton fabric.',
            'unit': 'metre', 'unit_price': '42.75', 'cost_price': '30.00', 'tax_percent': '5',
            'min_stock': 2, 'on_hand': 12,
        }
        saved_product = owner.post(API + '/products', json=product_payload)
        assert saved_product.status_code == 201, saved_product.text
        product_id = saved_product.json()['id']
        product_path = f'{API}/products/{product_id}'
        assert other.get(API + '/products?search=CT-01').json() == []
        assert other.get(product_path).status_code == 404
        assert other.patch(product_path + '/stock', json={'on_hand': 100, 'note': 'Invalid warehouse'}).status_code == 404
        assert other.post(API + '/products', json=product_payload).status_code == 201
        alias = owner.post(product_path + '/aliases', json={'text': 'plain cotton'})
        assert alias.status_code == 201, alias.text
        assert other.get(API + '/products?search=plain+cotton').json() == []

        person = owner.post(API + '/business/staff', json={
            'name': 'Example Operator', 'email': 'operator@business-demo.net', 'password': staff_password,
        })
        assert person.status_code == 201, person.text
        assert staff.post(API + '/auth/login', json={
            'email': person.json()['email'], 'password': staff_password,
        }).json()['role'] == 'staff'
        assert staff.get(product_path).json()['id'] == product_id
        assert staff.post(API + '/products', json=product_payload).status_code == 403
        assert staff.post(product_path + '/aliases', json={'text': 'staff only'}).status_code == 403
        entry = staff.post(API + '/enquiries', json={
            'customer_id': customer_id, 'message': 'Need 2 metres of plain cotton.',
        })
        assert entry.status_code == 201, entry.text
        enquiry_id = entry.json()['id']
        enquiry_path = f'{API}/enquiries/{enquiry_id}'
        assert entry.json()['customer']['id'] == customer_id
        assert other.post(enquiry_path + '/process').status_code == 404
        processed = staff.post(enquiry_path + '/process')
        assert processed.status_code == 200 and processed.json()['state'] == 'MATCHED', processed.text
        assert processed.json()['items'][0]['method'] == 'alias'
        drafted = staff.post(enquiry_path + '/quotation')
        assert drafted.status_code == 200, drafted.text
        quote = drafted.json()
        assert quote['total'] == '89.78'
        assert other.get(f'{API}/quotations/{quote["id"]}').status_code == 404
        assert staff.post(f'{API}/quotations/{quote["id"]}/approve', json={'version': quote['version']},
                          headers={'Idempotency-Key': 'owner-only-approval'}).status_code == 403
        assert owner.put(customer_path, json={'name': 'Updated Example Client', 'phone': '555-0121'}).status_code == 200
        assert owner.get(f'{API}/quotations/{quote["id"]}').json()['customer_name'] == 'Example Client'

        manual = owner.post(API + '/follow-ups', json={
            'customer_id': customer_id, 'title': 'Discuss reorder timing', 'due_date': '2026-12-10',
        })
        assert manual.status_code == 201 and manual.json()['quotation_id'] is None, manual.text
        follow_path = f'{API}/follow-ups/{manual.json()["id"]}'
        assert other.patch(follow_path, json={'status': 'COMPLETED', 'notes': ''}).status_code == 404
        assert staff.patch(follow_path, json={'status': 'COMPLETED', 'notes': 'Customer confirmed.'}).status_code == 200
        assert owner.delete(customer_path).json()['active'] is False
        assert owner.post(API + '/enquiries', json={'customer_id': customer_id, 'message': 'Another request'}).status_code == 404
        dashboard = owner.get(API + '/dashboard').json()
        assert dashboard['total_customers'] == 1 and dashboard['total_products'] == 1
        assert other.get(API + '/dashboard').json()['total_enquiries'] == 0
        assert all(event['action'] != 'EXTRACTION_COMPLETED' for event in other.get(API + '/audit').json())
        with sessions() as db:
            assert len(db.scalars(select(User).where(User.business_id == north['business_id'])).all()) == 2


def test_demo_login_auto_seeds_in_production_when_explicitly_enabled(client_db, monkeypatch):
    from sqlalchemy import text

    _client, sessions = client_db
    monkeypatch.setenv('VYNTRIX_ENVIRONMENT', 'production')
    monkeypatch.setenv('VYNTRIX_COOKIE_SECURE', 'false')
    monkeypatch.delenv('GEMINI_API_KEY', raising=False)
    monkeypatch.delenv('OLLAMA_EMBED_MODEL', raising=False)

    # Clear existing seeded data to simulate a fresh deployed Render database.
    with sessions.begin() as db:
        db.execute(text('TRUNCATE TABLE businesses RESTART IDENTITY CASCADE'))

    with TestClient(app, base_url='https://testserver') as client:
        monkeypatch.setenv('VYNTRIX_DEMO_LOGIN', 'false')
        assert client.get(API + '/auth/options').json()['demo_available'] is False
        assert client.post(API + '/auth/demo').status_code == 404

        monkeypatch.setenv('VYNTRIX_DEMO_LOGIN', 'true')
        assert client.get(API + '/auth/options').json()['demo_available'] is True
        res = client.post(API + '/auth/demo')
        assert res.status_code == 200, res.text
        assert res.json()['role'] == 'owner'
        assert len(client.get(API + '/products').json()) == 35
        assert len(client.get(API + '/knowledge/documents').json()) == 2

