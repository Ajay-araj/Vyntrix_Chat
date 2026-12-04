from decimal import Decimal
from uuid import uuid4

from sqlalchemy import select

from app.config import analysis_provider
from app.models import Business, User
from app.schemas import BusinessView
from app.security import PASSWORDS
from app.services.common import DomainError, Shop, audit


def create_account(db, payload, business, *, role):
    email = str(payload.email).casefold()
    if db.scalar(select(User.id).where(User.email == email)) is not None:
        raise DomainError(409, 'email_unavailable', 'This email address is unavailable.')
    account = User(business=business, name=payload.name, role=role, email=email,
                   password_hash=PASSWORDS.hash(payload.password))
    db.add(account)
    db.flush()
    return account


def register_business(db, payload):
    business = Business(slug=uuid4().hex, currency=payload.currency, **payload.business.model_dump(),
                        max_discount_percent=Decimal('0'), quote_validity_days=7, follow_up_days=2,
                        preferred_language='English', fuzzy_threshold=Decimal('0.56'))
    account = create_account(db, payload, business, role='owner')
    audit(Shop(db, account), 'BUSINESS_REGISTERED', 'business', business.id, 'Business workspace registered.')
    return account


def business_profile(shop):
    record = shop.business
    owner_name = shop.db.scalar(select(User.name).where(
        User.business_id == record.id, User.role == 'owner'))
    return BusinessView(
        name=record.name, location=record.location, owner=owner_name or shop.actor.name,
        business_type=record.business_type, email=record.email, phone=record.phone, address=record.address,
        max_discount_percent=record.max_discount_percent, quote_validity_days=record.quote_validity_days,
        follow_up_days=record.follow_up_days, currency=record.currency, preferred_language=record.preferred_language,
        is_demo=record.is_demo, analysis_provider=analysis_provider(),
    )


def update_business(shop, payload):
    for key, value in payload.model_dump().items():
        setattr(shop.business, key, value)
    audit(shop, 'BUSINESS_UPDATED', 'business', shop.business_id, 'Business profile and quotation settings updated.')
    return business_profile(shop)

