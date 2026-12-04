from sqlalchemy import func, or_, select, text
from sqlalchemy.orm import selectinload
from sqlalchemy.sql.functions import Function

from app.models import Product, ProductAlias
from app.services.common import DomainError
from app.services.embeddings import semantic_scores
from app.services.matching import normalized_request, suggest


def extension_namespace(db, extension):
    return db.scalar(text("""
        SELECT ns.nspname FROM pg_extension AS ext
        JOIN pg_namespace AS ns ON ns.oid = ext.extnamespace
        WHERE ext.extname = :extension
    """), {'extension': extension})


def lexical_candidates(shop, query, threshold, namespace, semantic_ids):
    similarity = lambda a, b: Function('similarity', a, b, packagenames=(namespace,))
    contained = lambda column: func.concat(' ', column, ' ').contains(' ' + query + ' ', autoescape=True)
    sku = func.regexp_replace(func.lower(Product.sku), '[^a-z0-9]+', ' ', 'g')
    exact = or_(Product.normalized_name == query, sku == query, Product.aliases.any(ProductAlias.normalized == query))
    family = or_(contained(Product.normalized_name), Product.aliases.any(contained(ProductAlias.normalized)))
    alias_score = (select(func.max(similarity(ProductAlias.normalized, query)))
                   .where(ProductAlias.product_id == Product.id).correlate(Product).scalar_subquery())
    score = func.greatest(similarity(Product.normalized_name, query), similarity(sku, query), func.coalesce(alias_score, 0))
    relevant = or_(exact, family, score >= threshold, Product.id.in_(semantic_ids))
    return shop.db.execute(
        select(Product, score.label('score'))
        .where(Product.business_id == shop.business_id, Product.active.is_(True), relevant)
        .options(selectinload(Product.aliases))
        .order_by(exact.desc(), family.desc(), score.desc(), Product.id)
        .limit(40)
    ).all()


def retrieve_catalogue(shop, requested, semantic):
    query = normalized_request(requested)
    if not query:
        return [], None, 'Choose a catalogue product.'
    threshold = float(shop.business.fuzzy_threshold)
    namespace = extension_namespace(shop.db, 'pg_trgm')
    if namespace is None:
        products = list(shop.db.scalars(
            select(Product).where(Product.business_id == shop.business_id, Product.active.is_(True))
            .options(selectinload(Product.aliases))
        ))
        return suggest(requested, products, threshold, semantic_scores=semantic)
    rows = lexical_candidates(shop, query, threshold, namespace, semantic.keys())
    return suggest(requested, [product for product, _ in rows], threshold,
                   trigram_scores={product.id: score for product, score in rows}, semantic_scores=semantic)


def match_catalogue(shop, requested):
    try:
        scores = semantic_scores(shop, [requested])
    except DomainError as error:
        candidates, selected, reason = retrieve_catalogue(shop, requested, {})
        return candidates, selected, f'{reason} {error.message}'
    return retrieve_catalogue(shop, requested, scores.get(requested, {}))

