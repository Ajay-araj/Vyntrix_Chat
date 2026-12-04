from decimal import Decimal
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.config import analysis_provider, voice_provider
from app.models import Business, User
from app.schemas import BusinessView
from app.security import PASSWORDS, revoke_user_sessions
from app.services.common import DomainError, Shop, audit, require_owner


def create_account(db, payload, business, *, role, phone=None):
    email = str(payload.email).casefold()
    if db.scalar(select(User.id).where(User.email == email)) is not None:
        raise DomainError(409, 'email_unavailable', 'This email address is unavailable.')
    account = User(business=business, name=payload.name, role=role, email=email, phone=phone,
                   password_hash=PASSWORDS.hash(payload.password))
    db.add(account)
    try:
        db.flush()
    except IntegrityError as error:
        if getattr(getattr(error.orig, 'diag', None), 'constraint_name', None) == 'uq_users_email':
            raise DomainError(409, 'email_unavailable', 'This email address is unavailable.') from None
        raise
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
        is_demo=record.is_demo, analysis_provider=analysis_provider(), voice_provider=voice_provider(),
    )


def update_business(shop, payload):
    for key, value in payload.model_dump().items():
        setattr(shop.business, key, value)
    audit(shop, 'BUSINESS_UPDATED', 'business', shop.business_id, 'Business profile and quotation settings updated.')
    return business_profile(shop)


def update_staff(shop: Shop, user_id: int, *, name: str | None = None, active: bool | None = None) -> User:
    require_owner(shop)
    account = shop.db.scalar(
        select(User).where(
            User.id == user_id,
            User.business_id == shop.business_id,
            User.role == 'staff',
        )
    )
    if account is None:
        raise DomainError(404, 'staff_not_found', 'This staff account could not be found.')
    if name is not None:
        account.name = name
    if active is not None:
        account.active = active
        if not active:
            revoke_user_sessions(shop.db, account.id)
    shop.db.flush()
    action = 'STAFF_DEACTIVATED' if active is False else 'STAFF_UPDATED'
    detail = f'Staff account {account.name} deactivated.' if active is False else f'Staff account {account.name} updated.'
    audit(shop, action, 'user', account.id, detail)
    return account

