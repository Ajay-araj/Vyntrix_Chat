from collections.abc import Iterator
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.orm import Session

from app.db import SessionLocal
from app.models import User, UserSession
from app.security import COOKIE, authenticated_session
from app.services.common import DomainError, Shop, require_owner


def database() -> Iterator[Session]:
    with SessionLocal() as db:
        yield db


Database = Annotated[Session, Depends(database)]


def current_session(request: Request, db: Database) -> UserSession:
    return authenticated_session(db, request.cookies.get(COOKIE))


CurrentSession = Annotated[UserSession, Depends(current_session)]


def current_customer(session: CurrentSession) -> User:
    account = session.user
    if account.role != 'customer' or account.business_id is not None:
        raise DomainError(403, 'customer_account_required', 'This feature requires a customer account.')
    return account


CurrentCustomer = Annotated[User, Depends(current_customer)]


def current_shop(db: Database, session: CurrentSession) -> Shop:
    account = session.user
    if account.role not in {'owner', 'staff'} or account.business_id is None:
        raise DomainError(403, 'business_account_required', 'This feature requires a business account.')
    return Shop(db, account)


CurrentShop = Annotated[Shop, Depends(current_shop)]


def owner_shop(shop: CurrentShop) -> Shop:
    require_owner(shop)
    return shop


OwnerShop = Annotated[Shop, Depends(owner_shop)]

