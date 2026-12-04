from secrets import token_urlsafe

import httpx
from fastapi.testclient import TestClient

from app.main import app
from app.services import embeddings


API = '/api/v1'


def test_postgresql_trigrams_rank_typos_without_auto_selecting(client_db):
    client, _ = client_db
    exact = client.post(API + '/products/match', json={'requested': 'PL-PVC15'})
    assert exact.status_code == 200, exact.text
    assert exact.json()['selected_product_id'] is not None
    assert exact.json()['candidates'][0]['method'] == 'exact'
    typo = client.post(API + '/products/match', json={'requested': 'Red Cley Brick'})
    assert typo.status_code == 200, typo.text
    result = typo.json()
    assert result['selected_product_id'] is None
    assert result['candidates'][0]['sku'] == 'BLD-BRICK'
    assert 'PostgreSQL trigram' in result['candidates'][0]['reason']


def test_embedding_results_isolate_tenants_and_refresh_after_catalogue_edit(client_db, monkeypatch):
    monkeypatch.setenv('OLLAMA_EMBED_MODEL', 'test-retrieval-model')
    monkeypatch.setenv('OLLAMA_URL', 'http://127.0.0.1:11434')
    monkeypatch.setattr(embeddings, 'embed', lambda model, inputs, **options: [[1.0, 0.0, 0.0] for _ in inputs])
    payload = {
        'name': 'Sheet Material', 'sku': 'SHT01', 'description': 'Heavy packaging liner.',
        'category': 'Materials', 'unit': 'piece', 'unit_price': '10', 'tax_percent': '5',
        'min_stock': 2, 'on_hand': 12,
    }
    with TestClient(app) as north, TestClient(app) as south:
        product_ids = []
        for client, key in ((north, 'retrieval-north'), (south, 'retrieval-south')):
            created = client.post(API + '/auth/register', json={
                'name': 'Demo individual', 'email': f'{key}@business-demo.net', 'password': token_urlsafe(18),
                'business': {'name': key}, 'currency': 'INR',
            })
            assert created.status_code == 201, created.text
            product = client.post(API + '/products', json=payload)
            assert product.status_code == 201, product.text
            product_ids.append(product.json()['id'])
            index = client.post(API + '/products/embeddings/rebuild')
            assert index.status_code == 200 and index.json()['indexed'] == 1, index.text
        for client, own_id in zip((north, south), product_ids, strict=True):
            query = client.post(API + '/products/match', json={'requested': 'protective carton insert'})
            assert query.status_code == 200, query.text
            assert query.json()['selected_product_id'] is None
            assert [(item['product_id'], item['method']) for item in query.json()['candidates']] == [(own_id, 'semantic')]
        def unavailable(*_args):
            raise httpx.ReadTimeout('Simulated embedding timeout')

        monkeypatch.setattr(embeddings, 'embed', unavailable)
        fallback = north.post(API + '/products/match', json={'requested': 'SHT01'}).json()
        assert fallback['selected_product_id'] == product_ids[0]
        assert 'Semantic search is temporarily unavailable' in fallback['reason']
        del payload['on_hand']
        payload['description'] = 'Updated product wording.'
        assert north.put(API + '/products/' + str(product_ids[0]), json=payload).status_code == 200
        assert north.get(API + '/products/embeddings').json()['indexed'] == 0
        assert south.get(API + '/products/embeddings').json()['indexed'] == 1

