from sqlalchemy import func, or_, select

from app.models import Customer
from app.services.common import DomainError, Shop, audit


def get_customer(shop: Shop, customer_id: int, *, lock=False, active=False):
    query = select(Customer).where(Customer.business_id == shop.business_id, Customer.id == customer_id)
    if active:
        query = query.where(Customer.active.is_(True))
    record = shop.db.scalar(query.with_for_update() if lock else query)
    if record is None:
        raise DomainError(404, 'customer_not_found', 'This customer could not be found.')
    return record


def list_customers(shop: Shop, search: str, active: bool | None):
    query = select(Customer).where(Customer.business_id == shop.business_id)
    if active is not None:
        query = query.where(Customer.active == active)
    term = search.strip().lower()
    if term:
        query = query.where(or_(*(func.lower(field).contains(term, autoescape=True)
                                  for field in (Customer.name, Customer.email, Customer.phone, Customer.contact))))
    return list(shop.db.scalars(query.order_by(Customer.name, Customer.id)))


def save_customer(shop: Shop, payload, customer_id=None):
    details = payload.model_dump()
    if customer_id is None:
        customer = Customer(business_id=shop.business_id, **details)
        shop.db.add(customer)
        shop.db.flush()
        action = 'CUSTOMER_CREATED'
    else:
        customer = get_customer(shop, customer_id, lock=True)
        for key, value in details.items():
            setattr(customer, key, value)
        action = 'CUSTOMER_UPDATED'
    audit(shop, action, 'customer', customer.id, 'Customer directory record saved.')
    return customer


def deactivate_customer(shop: Shop, customer_id: int):
    customer = get_customer(shop, customer_id, lock=True)
    if customer.active:
        customer.active = False
        audit(shop, 'CUSTOMER_DEACTIVATED', 'customer', customer.id, 'Customer removed from the active directory.')
    return customer

