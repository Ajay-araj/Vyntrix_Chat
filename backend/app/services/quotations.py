from datetime import timedelta
from decimal import Decimal, ROUND_HALF_UP

from sqlalchemy import select

from app.models import FollowUp, Product, Quotation, QuotationItem, StockReservation
from app.services.common import DomainError, audit, now, require_owner, shop_today
from app.services.enquiries import get_enquiry
from app.services.inventory import inventory_event


PAISA = Decimal('0.01')
NO_DISCOUNT = Decimal('0.00')


def money(value):
    return value.quantize(PAISA, rounding=ROUND_HALF_UP)


def get_quote(shop, quote_id, *, lock=False):
    query = select(Quotation).where(Quotation.id == quote_id, Quotation.business_id == shop.business_id)
    quote = shop.db.scalar(query.with_for_update() if lock else query)
    if quote is None:
        raise DomainError(404, 'quote_not_found', 'This quotation could not be found.')
    return quote


def locked_products(shop, product_ids):
    query = (select(Product).where(Product.business_id == shop.business_id, Product.id.in_(product_ids))
             .order_by(Product.id).with_for_update())
    return {product.id: product for product in shop.db.scalars(query)}


def calculate_line(product, quantity, discount_percent):
    subtotal = money(product.unit_price * quantity)
    discount = money(subtotal * discount_percent / 100)
    tax = money((subtotal - discount) * product.tax_percent / 100)
    return QuotationItem(product_id=product.id, sku=product.sku, name=product.name, unit=product.unit,
                         quantity=quantity, unit_price=product.unit_price, tax_percent=product.tax_percent,
                         subtotal=subtotal, discount=discount, tax=tax, total=subtotal - discount + tax)


def replace_lines(shop, quote, quantities, products, discount_percent):
    if any(quantity > 100_000 for quantity in quantities.values()):
        raise DomainError(422, 'quantity_limit', 'The total quantity for any item must be 100,000 units or less.')
    if len(quantities) != len(products) or any(not product.active for product in products.values()):
        raise DomainError(409, 'product_inactive', 'One or more products are unavailable in the active catalogue.')
    if discount_percent > shop.business.max_discount_percent:
        raise DomainError(422, 'discount_limit',
                          f'The maximum discount is {shop.business.max_discount_percent}%.')
    lines = [calculate_line(products[product_id], count, discount_percent) for product_id, count in quantities.items()]
    if quote.items:
        quote.items.clear()
        shop.db.flush()
    quote.items.extend(lines)
    quote.discount_percent = discount_percent
    for field in ('subtotal', 'discount', 'tax', 'total'):
        setattr(quote, field, sum((getattr(line, field) for line in lines), NO_DISCOUNT))
    if quote.total >= Decimal('1000000000000'):
        raise DomainError(422, 'quote_value_limit', 'The quotation exceeds the supported amount.')
    shop.db.flush()


def make_quote(shop, enquiry_id):
    enquiry = get_enquiry(shop, enquiry_id, lock=True)
    if enquiry.quotation:
        return enquiry.quotation
    if enquiry.state != 'MATCHED':
        raise DomainError(409, 'clarification_required', 'Confirm all requested products and quantities before drafting.')
    quantities = {}
    for item in enquiry.items:
        quantities[item.product_id] = quantities.get(item.product_id, 0) + item.quantity
    products = locked_products(shop, quantities)
    quote = Quotation(business_id=shop.business_id, enquiry=enquiry,
                      customer_name_snapshot=enquiry.customer.name,
                      customer_contact_snapshot=enquiry.customer.contact or enquiry.customer.phone or enquiry.customer.email,
                      currency=shop.business.currency,
                      valid_until=shop_today() + timedelta(days=shop.business.quote_validity_days))
    shop.db.add(quote)
    replace_lines(shop, quote, quantities, products, NO_DISCOUNT)
    enquiry.state = 'PENDING_APPROVAL'
    audit(shop, 'QUOTATION_DRAFTED', 'quotation', quote.id, f'{quote.number} is ready for owner review.')
    return quote


def verify_version(quote, version):
    if quote.version != version:
        raise DomainError(409, 'stale_version', 'This quotation has changed. Refresh and review the latest version.',
                          {'current_version': quote.version})


def release_reservations(shop, quote, products):
    active = shop.db.scalars(select(StockReservation).where(
        StockReservation.quotation_id == quote.id, StockReservation.released_at.is_(None)
    ).order_by(StockReservation.product_id).with_for_update())
    for reservation in active:
        product = products[reservation.product_id]
        product.reserved -= reservation.quantity
        reservation.released_at = now()
        inventory_event(shop, product, 'RELEASE', reservation.quantity, 'Quotation revision released stock.', quote)
        audit(shop, 'STOCK_RELEASED', 'quotation', quote.id, f'Released {reservation.quantity} {product.sku}.')
    follow_up = shop.db.scalar(select(FollowUp).where(
        FollowUp.quotation_id == quote.id, FollowUp.version == quote.version
    ).with_for_update())
    if follow_up and follow_up.status == 'PENDING':
        follow_up.status = 'CANCELLED'
        audit(shop, 'FOLLOW_UP_CANCELLED', 'follow_up', follow_up.id, f'{quote.number} was revised.')


def edit_quote(shop, quote_id, payload):
    quote = get_quote(shop, quote_id, lock=True)
    verify_version(quote, payload.version)
    if quote.status == 'APPROVED':
        require_owner(shop)
    if quote.currency != shop.business.currency:
        raise DomainError(409, 'currency_changed', 'The shop currency changed. This quotation cannot be repriced.')
    quantities = {line.product_id: line.quantity for line in payload.items}
    if len(quantities) != len(payload.items):
        raise DomainError(422, 'duplicate_items', 'Each catalogue product should appear once on a quotation.')
    old_ids = {line.product_id for line in quote.items}
    products = locked_products(shop, old_ids | quantities.keys())
    if quote.status == 'APPROVED':
        release_reservations(shop, quote, products)
    replace_lines(shop, quote, quantities, {key: products[key] for key in quantities if key in products},
                  payload.discount_percent)
    quote.version += 1
    quote.status, quote.approved_at, quote.approval_key = 'PENDING_APPROVAL', None, None
    quote.pdf, quote.pdf_status = None, 'PENDING'
    quote.valid_until = shop_today() + timedelta(days=shop.business.quote_validity_days)
    quote.enquiry.state = 'PENDING_APPROVAL'
    audit(shop, 'QUOTATION_EDITED', 'quotation', quote.id, f'{quote.number} version {quote.version} needs owner review.')
    return quote


def approve_quote(shop, quote_id, version, key):
    require_owner(shop)
    quote = get_quote(shop, quote_id, lock=True)
    verify_version(quote, version)
    if quote.status == 'APPROVED' and key == quote.approval_key:
        return quote
    if quote.status != 'PENDING_APPROVAL':
        raise DomainError(409, 'quote_already_decided', f'{quote.number} is already {quote.status.lower()}.')
    if quote.valid_until < shop_today():
        raise DomainError(409, 'quote_expired', 'Revise this quotation to renew its validity before approval.')
    products = locked_products(shop, [line.product_id for line in quote.items])
    shortages = []
    for line in quote.items:
        product = products[line.product_id]
        if not product.active or product.available < line.quantity:
            shortages.append({'sku': line.sku, 'name': line.name, 'required': line.quantity,
                              'available': product.available, 'active': product.active})
    if shortages:
        raise DomainError(409, 'stock_unavailable', 'Approval blocked. Review the affected products and quantities.',
                          {'items': shortages}, record=('APPROVAL_BLOCKED', 'quotation', quote.id))
    quote.status, quote.approved_at, quote.approval_key = 'APPROVED', now(), key
    quote.enquiry.state = 'COMPLETED'
    audit(shop, 'APPROVAL_GRANTED', 'quotation', quote.id, f'Owner approved {quote.number}, version {version}.')
    for line in quote.items:
        product = products[line.product_id]
        product.reserved += line.quantity
        shop.db.add(StockReservation(quotation_id=quote.id, version=version, product_id=product.id, quantity=line.quantity))
        inventory_event(shop, product, 'RESERVATION', -line.quantity, 'Owner-approved quotation.', quote)
        audit(shop, 'STOCK_RESERVED', 'quotation', quote.id, f'Reserved {line.quantity} {line.sku}.')
    follow_up = FollowUp(business_id=shop.business_id, customer_id=quote.enquiry.customer_id,
                         quotation_id=quote.id, version=version, title='Quotation follow-up',
                         due_date=shop_today() + timedelta(days=shop.business.follow_up_days),
                         notes='Ask whether the customer would like to proceed with the quotation.')
    shop.db.add(follow_up)
    shop.db.flush()
    audit(shop, 'FOLLOW_UP_CREATED', 'follow_up', follow_up.id, f'Follow-up for {quote.number} is due {follow_up.due_date}.',
          system=True)
    return quote


def reject_quote(shop, quote_id, version):
    require_owner(shop)
    quote = get_quote(shop, quote_id, lock=True)
    verify_version(quote, version)
    if quote.status != 'PENDING_APPROVAL':
        raise DomainError(409, 'quote_already_decided', f'{quote.number} is already {quote.status.lower()}.')
    quote.status = 'REJECTED'
    quote.enquiry.state = 'REJECTED'
    audit(shop, 'APPROVAL_REJECTED', 'quotation', quote.id, f'Owner rejected {quote.number}, version {version}.')
    return quote

