import hashlib
import math
import os

import httpx
from sqlalchemy import delete, func, select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import selectinload

from app.config import gemini_api_key, gemini_embed_model
from app.models import Product, ProductEmbedding
from app.services.common import DomainError, audit, require_owner


def embedding_model():
    ollama_model = os.getenv('OLLAMA_EMBED_MODEL', '').strip()
    if ollama_model and os.getenv('OLLAMA_URL', '').strip():
        return ollama_model
    gem_model = gemini_embed_model()
    if gem_model and gemini_api_key():
        return gem_model
    return None


def _is_gemini_embed(model: str) -> bool:
    return model == gemini_embed_model() and bool(gemini_api_key()) and not (
        os.getenv('OLLAMA_EMBED_MODEL', '').strip() and os.getenv('OLLAMA_URL', '').strip()
    )


def vector_namespace(db):
    return db.scalar(text("""
        SELECT ns.nspname FROM pg_extension AS ext
        JOIN pg_namespace AS ns ON ns.oid = ext.extnamespace
        WHERE ext.extname = 'vector'
    """))


def embed(model, documents, *, read_timeout=35.0, task_type='RETRIEVAL_DOCUMENT'):
    if _is_gemini_embed(model):
        key = gemini_api_key()
        vectors = []
        for document in documents:
            response = httpx.post(
                f'https://generativelanguage.googleapis.com/v1beta/models/{model}:embedContent',
                headers={'x-goog-api-key': key, 'Content-Type': 'application/json'},
                json={
                    'model': f'models/{model}',
                    'content': {'parts': [{'text': document}]},
                    'taskType': task_type,
                    'outputDimensionality': 768,
                },
                timeout=httpx.Timeout(read_timeout, connect=5.0),
            )
            response.raise_for_status()
            vectors.append([float(value) for value in response.json()['embedding']['values']])
    else:
        base_url = os.environ['OLLAMA_URL'].strip().rstrip('/')
        response = httpx.post(base_url + '/api/embed', json={'model': model, 'input': documents},
                              timeout=httpx.Timeout(read_timeout, connect=4.0), trust_env=False)
        response.raise_for_status()
        vectors = [[float(value) for value in row] for row in response.json()['embeddings']]
    if len(vectors) != len(documents) or not vectors:
        raise ValueError('Unexpected embedding response size.')
    dimension = len(vectors[0])
    if not 1 <= dimension <= 4096 or any(
        len(vector) != dimension or not all(math.isfinite(value) for value in vector)
        or not any(vector) for vector in vectors
    ):
        raise ValueError('Invalid embedding data.')
    return vectors


def catalogue_query(shop):
    return select(Product).where(Product.business_id == shop.business_id, Product.active.is_(True))


def embedding_status(shop):
    model = embedding_model()
    active_products = shop.db.scalar(select(func.count()).select_from(catalogue_query(shop).subquery()))
    count = 0
    if model:
        count = shop.db.scalar(select(func.count()).select_from(ProductEmbedding).join(
            Product, Product.id == ProductEmbedding.product_id).where(
            ProductEmbedding.business_id == shop.business_id, ProductEmbedding.model == model, Product.active.is_(True)))
    return {'model': model, 'indexed': count, 'active_products': active_products,
            'engine': ('pgvector' if vector_namespace(shop.db) else 'cosine') if model else 'disabled'}


def catalogue_document(product):
    aliases = ', '.join(sorted(alias.text for alias in product.aliases))
    return f'{product.name}. SKU {product.sku}. {product.category}. {product.description}. Aliases: {aliases}'


def invalidate_embedding(shop, product_id):
    shop.db.execute(delete(ProductEmbedding).where(
        ProductEmbedding.product_id == product_id, ProductEmbedding.business_id == shop.business_id))


def rebuild_embeddings(shop, limit):
    require_owner(shop)
    model = embedding_model()
    if not model:
        raise DomainError(503, 'embeddings_unavailable', 'Configure an Ollama embedding model to index the catalogue.')
    query = catalogue_query(shop).options(selectinload(Product.aliases)).order_by(Product.id)
    products = list(shop.db.scalars(query))
    snapshots = {product.id: catalogue_document(product) for product in products}
    hashes = {key: hashlib.sha256(document.encode('utf-8')).hexdigest() for key, document in snapshots.items()}
    stored = dict(shop.db.execute(select(ProductEmbedding.product_id, ProductEmbedding.content_hash).where(
        ProductEmbedding.business_id == shop.business_id, ProductEmbedding.model == model)).all())
    pending = [(key, document) for key, document in snapshots.items() if hashes[key] != stored.get(key)]
    batch = dict(pending[:limit])
    documents = list(batch.values())
    vectors = []
    try:
        for start in range(0, len(documents), 2):
            vectors.extend(embed(model, documents[start:start + 2], read_timeout=75.0))
    except (httpx.HTTPError, KeyError, TypeError, ValueError):
        raise DomainError(503, 'embeddings_unavailable', 'The embedding service failed. Catalogue search remains available.') from None
    lock_query = query.where(Product.id.in_(batch)).with_for_update().execution_options(populate_existing=True)
    confirmed_products = list(shop.db.scalars(lock_query))
    if {product.id: catalogue_document(product) for product in confirmed_products} != batch:
        raise DomainError(409, 'catalogue_changed', 'The catalogue changed during indexing. Rebuild the index again.')
    for product_id, vector in zip(batch, vectors, strict=True):
        write = insert(ProductEmbedding).values(
            business_id=shop.business_id, product_id=product_id, model=model,
            content_hash=hashes[product_id], embedding=vector,
        )
        shop.db.execute(write.on_conflict_do_update(index_elements=[ProductEmbedding.product_id], set_={
            'model': model, 'content_hash': hashes[product_id], 'embedding': vector, 'updated_at': func.now(),
        }))
    if vectors:
        audit(shop, 'CATALOGUE_INDEXED', 'business', shop.business_id, f'Indexed {len(vectors)} products for semantic search.')
    return embedding_status(shop)


def cosine(left, right):
    if len(left) != len(right):
        return 0
    denominator = math.sqrt(math.fsum(value * value for value in left) * math.fsum(value * value for value in right))
    if not denominator:
        return 0
    return math.fsum(a * b for a, b in zip(left, right)) / denominator


def pgvector_scores(shop, model, query, namespace):
    safe_schema = shop.db.get_bind().dialect.identifier_preparer.quote_schema(namespace)
    distance = f'CAST(idx.embedding AS {safe_schema}.vector) OPERATOR({safe_schema}.<=>) CAST(CAST(:embedding AS real[]) AS {safe_schema}.vector)'
    rows = shop.db.execute(text(f"""
        SELECT idx.product_id, 1 - ({distance}) AS score
        FROM product_embeddings AS idx JOIN products AS product ON product.id = idx.product_id
        WHERE idx.business_id = :business_id AND product.business_id = idx.business_id AND product.active
          AND idx.model = :model AND cardinality(idx.embedding) = :dimensions
        ORDER BY score DESC LIMIT 12
    """), {'business_id': shop.business_id, 'model': model, 'embedding': query, 'dimensions': len(query)})
    return [(row.product_id, float(row.score)) for row in rows]


def semantic_scores(shop, requests):
    model = embedding_model()
    if not model or not requests:
        return {}
    query = select(ProductEmbedding.product_id, ProductEmbedding.embedding).join(
        Product, Product.id == ProductEmbedding.product_id).where(
        ProductEmbedding.business_id == shop.business_id, ProductEmbedding.model == model, Product.active.is_(True))
    namespace = vector_namespace(shop.db)
    if namespace:
        if not shop.db.scalar(select(query.exists())):
            return {}
        stored = []
    else:
        stored = shop.db.execute(query).all()
        if not stored:
            return {}
    try:
        vectors = embed(model, requests)
    except (httpx.HTTPError, KeyError, TypeError, ValueError):
        raise DomainError(503, 'semantic_unavailable', 'Semantic search is temporarily unavailable. Showing text matches.') from None
    results = {}
    try:
        threshold = float(os.getenv('VYNTRIX_SEMANTIC_THRESHOLD', '0.68'))
    except ValueError:
        threshold = 0.68
    if not 0 <= threshold <= 1:
        threshold = 0.68
    for request, vector in zip(requests, vectors, strict=True):
        if namespace:
            candidates = pgvector_scores(shop, model, vector, namespace)
        else:
            candidates = sorted(((key, cosine(embedding, vector)) for key, embedding in stored),
                                key=lambda row: (-row[1], row[0]))[:12]
        results[request] = {key: min(1.0, score) for key, score in candidates if score >= threshold}
    return results

