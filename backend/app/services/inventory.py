from sqlalchemy import func, or_, select
from sqlalchemy.orm import selectinload

from app.models import InventoryTransaction, Product, ProductAlias
from app.services.common import DomainError, Shop, audit, get_product, require_owner
from app.services.embeddings import invalidate_embedding
from app.services.matching import detect_language, normalize


def product_categories(shop: Shop):
    return list(shop.db.scalars(select(Product.category).where(Product.business_id == shop.business_id)
                                .distinct().order_by(Product.category)))


def list_products(shop: Shop, search: str, category: str, low: bool, active: bool | None):
    query = select(Product).where(Product.business_id == shop.business_id)
    if search.strip():
        term = search.strip().casefold()
        normalized = normalize(term)
        predicates = [func.lower(Product.name).contains(term, autoescape=True),
                      func.lower(Product.sku).contains(term, autoescape=True)]
        if normalized:
            predicates.append(Product.aliases.any(ProductAlias.normalized.contains(normalized, autoescape=True)))
        query = query.where(or_(*predicates))
    if category:
        query = query.where(Product.category == category)
    if active is not None:
        query = query.where(Product.active == active)
    if low:
        query = query.where(Product.on_hand - Product.reserved <= Product.min_stock, Product.active.is_(True))
    return list(shop.db.scalars(query.options(selectinload(Product.aliases))
                                .order_by(Product.category, Product.name, Product.id)))


def inventory_summary(shop: Shop) -> dict[str, int]:
    available = Product.on_hand - Product.reserved
    active = Product.active.is_(True)
    return dict(shop.db.execute(select(
        func.count().label('total_products'),
        func.count().filter(active).label('active_products'),
        func.count().filter(Product.reserved > 0).label('reserved_products'),
        func.count().filter(active, available > 0, available <= Product.min_stock).label('low_stock_products'),
        func.count().filter(active, available == 0).label('out_of_stock_products'),
    ).where(Product.business_id == shop.business_id)).mappings().one())


def inventory_event(shop, product, kind, delta, note, quote=None):
    shop.db.add(InventoryTransaction(product_id=product.id, actor_id=shop.actor.id,
                                     quotation_id=quote.id if quote else None, kind=kind,
                                     quantity_delta=delta, available_after=product.available, note=note))


def save_product(shop, payload, product_id=None):
    require_owner(shop)
    data = payload.model_dump()
    data['sku'] = data['sku'].upper()
    data['normalized_name'] = normalize(data['name'])
    duplicate = select(Product.id).where(Product.business_id == shop.business_id, Product.sku == data['sku'])
    if product_id is not None:
        duplicate = duplicate.where(Product.id != product_id)
    if shop.db.scalar(duplicate):
        raise DomainError(409, 'duplicate_sku', 'Another catalogue product already uses this SKU.')
    if product_id is None:
        product = Product(business_id=shop.business_id, **data)
        shop.db.add(product)
        shop.db.flush()
        inventory_event(shop, product, 'OPENING', product.on_hand, 'Opening stock.')
        action = 'PRODUCT_ADDED'
    else:
        product = get_product(shop, product_id, lock=True)
        changed_document = any(data[key] != getattr(product, key) for key in ('sku', 'name', 'category', 'description'))
        for key, value in data.items():
            setattr(product, key, value)
        if changed_document:
            invalidate_embedding(shop, product.id)
        action = 'PRODUCT_UPDATED'
    audit(shop, action, 'product', product.id, f'{product.sku} · {product.name}')
    return product


def adjust_stock(shop, product_id, on_hand, note):
    require_owner(shop)
    product = get_product(shop, product_id, lock=True)
    if on_hand < product.reserved:
        raise DomainError(409, 'stock_below_reservations',
                          f'At least {product.reserved} {product.unit} must remain on hand for existing reservations.')
    delta = on_hand - product.on_hand
    product.on_hand = on_hand
    if delta:
        inventory_event(shop, product, 'ADJUSTMENT', delta, note)
        audit(shop, 'STOCK_ADJUSTED', 'product', product.id, f'{product.sku}: {delta:+d} on hand. {note}')
    return product


def deactivate_product(shop, product_id):
    require_owner(shop)
    product = get_product(shop, product_id, lock=True)
    if product.active:
        product.active = False
        audit(shop, 'PRODUCT_DEACTIVATED', 'product', product.id, 'Product removed from the active catalogue.')
    return product


def add_product_alias(shop, product_id, wording):
    require_owner(shop)
    product = get_product(shop, product_id, lock=True)
    normalized = normalize(wording)
    if not normalized:
        raise DomainError(422, 'invalid_alias', 'Enter an alias with letters or numbers.')
    if any(alias.normalized == normalized for alias in product.aliases):
        raise DomainError(409, 'alias_exists', 'This product already has that alias.')
    product.aliases.append(ProductAlias(text=wording, normalized=normalized,
                                       language=detect_language(wording), source='owner'))
    invalidate_embedding(shop, product.id)
    audit(shop, 'ALIAS_ADDED', 'product', product.id, 'Catalogue alias added.')
    return product


def remove_product_alias(shop, product_id, alias_id):
    require_owner(shop)
    product = get_product(shop, product_id, lock=True)
    alias = next((entry for entry in product.aliases if entry.id == alias_id), None)
    if alias is None:
        raise DomainError(404, 'alias_not_found', 'This alias could not be found.')
    product.aliases.remove(alias)
    invalidate_embedding(shop, product.id)
    audit(shop, 'ALIAS_REMOVED', 'product', product.id, 'Catalogue alias removed.')
    return product

