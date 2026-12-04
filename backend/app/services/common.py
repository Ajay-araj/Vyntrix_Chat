from dataclasses import dataclass
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import AuditLog, Product, User


class DomainError(Exception):
    def __init__(self, status: int, code: str, message: str, details=None, *, record=None):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.details = details
        self.record = record


@dataclass
class Shop:
    db: Session
    actor: User

    @property
    def business_id(self) -> int:
        return self.actor.business_id

    @property
    def business(self):
        return self.actor.business


def require_owner(shop: Shop):
    if shop.actor.role != 'owner':
        raise DomainError(403, 'owner_required', 'Only a business owner can perform this action.')


def now():
    return datetime.now(timezone.utc)


def shop_today():
    return datetime.now(ZoneInfo('Asia/Kolkata')).date()


def audit(shop: Shop, action: str, record_type: str, record_id: int, details: str, *, system=False):
    shop.db.add(AuditLog(
        business_id=shop.business_id,
        actor_id=None if system else shop.actor.id,
        actor_name='VYNTRIX CHAT' if system else shop.actor.name,
        action=action,
        record_type=record_type,
        record_id=record_id,
        details=details,
    ))


def get_product(shop: Shop, product_id: int, *, lock=False, active=False) -> Product:
    query = select(Product).where(Product.id == product_id, Product.business_id == shop.business_id)
    if lock:
        query = query.with_for_update()
    if active:
        query = query.where(Product.active.is_(True))
    product = shop.db.scalar(query)
    if product is None:
        raise DomainError(404, 'product_not_found', 'The selected product could not be found.')
    return product

