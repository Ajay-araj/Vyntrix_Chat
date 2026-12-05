import os

from fastapi import APIRouter, Request, Response
from sqlalchemy import select

from app.config import demo_login_enabled, local_workspace
from app.dependencies import CurrentSession, Database, OwnerShop
from app.models import Business, User
from app.schemas import (
    AccountView, CustomerRegistration, LoginInput, ProfileUpdate, Registration, StaffCreate, StaffUpdate,
)
from app.security import (
    authenticate_password,
    check_login_rate_limit,
    clear_login_failures,
    clear_session_cookie,
    issue_session,
    record_login_failure,
    set_session_cookie,
)
from app.seed import demo_fixture, seed, seed_demo_knowledge
from app.services.accounts import create_account, register_business, update_staff
from app.services.common import DomainError, Shop, audit


router = APIRouter(tags=['Authentication'])


def start_session(db, response, account):
    token = issue_session(db, account)
    db.commit()
    set_session_cookie(response, token)
    return account


def demo_available(_request=None):
    return demo_login_enabled()


@router.get('/auth/options')
def options(request: Request) -> dict[str, bool]:
    return {'demo_available': demo_available(request), 'customer_registration_available': True}


@router.post('/auth/register', response_model=AccountView, status_code=201)
def register(payload: Registration, response: Response, db: Database):
    return start_session(db, response, register_business(db, payload))


@router.post('/auth/register-customer', response_model=AccountView, status_code=201)
def register_customer(payload: CustomerRegistration, response: Response, db: Database):
    account = create_account(db, payload, None, role='customer', phone=payload.phone)
    return start_session(db, response, account)


@router.post('/auth/login', response_model=AccountView)
def login(payload: LoginInput, request: Request, response: Response, db: Database):
    host = request.client.host if request.client else 'unknown'
    rate_key = f'{host}:{str(payload.email).casefold()}'
    check_login_rate_limit(rate_key)
    try:
        account = authenticate_password(db, str(payload.email), payload.password)
    except DomainError as error:
        if error.code == 'invalid_credentials':
            record_login_failure(rate_key)
        raise
    clear_login_failures(rate_key)
    return start_session(db, response, account)


@router.post('/auth/demo', response_model=AccountView)
def demo_login(request: Request, response: Response, db: Database):
    if not demo_available(request):
        raise DomainError(404, 'demo_unavailable', 'Demo workspace is unavailable.')
    slug = os.getenv('VYNTRIX_SHOP_SLUG', '').strip() or demo_fixture('business')['slug']
    query = select(User).join(Business).where(
        Business.slug == slug, Business.is_demo.is_(True), User.role == 'owner',
        User.email.is_(None), User.active.is_(True))
    account = db.scalar(query)
    if account is None:
        seed(db)
        db.flush()
        account = db.scalar(query)
    if account is None:
        raise DomainError(404, 'demo_unavailable', 'Demo workspace data could not be loaded.')
    if not local_workspace():
        seed_demo_knowledge(Shop(db, account))
    return start_session(db, response, account)


@router.get('/auth/me', response_model=AccountView)
def me(session: CurrentSession):
    return session.user


@router.patch('/auth/profile', response_model=AccountView)
def update_profile(payload: ProfileUpdate, session: CurrentSession, db: Database):
    account = session.user
    account.name = payload.name
    if 'phone' in payload.model_fields_set:
        account.phone = payload.phone
    db.commit()
    return account


@router.post('/auth/logout', status_code=204)
def logout(response: Response, db: Database, session: CurrentSession):
    db.delete(session)
    db.commit()
    clear_session_cookie(response)


@router.get('/business/staff', response_model=list[AccountView])
def staff(shop: OwnerShop):
    return list(shop.db.scalars(select(User).where(
        User.business_id == shop.business_id, User.role == 'staff').order_by(User.name)))


@router.post('/business/staff', response_model=AccountView, status_code=201)
def add_staff(shop: OwnerShop, payload: StaffCreate):
    account = create_account(shop.db, payload, shop.business, role='staff')
    audit(shop, 'STAFF_CREATED', 'user', account.id, 'Staff account added by the business owner.')
    shop.db.commit()
    return account


@router.patch('/business/staff/{user_id}', response_model=AccountView)
def edit_staff(user_id: int, shop: OwnerShop, payload: StaffUpdate):
    account = update_staff(shop, user_id, name=payload.name, active=payload.active)
    shop.db.commit()
    return account


@router.delete('/business/staff/{user_id}', response_model=AccountView)
def deactivate_staff(user_id: int, shop: OwnerShop):
    account = update_staff(shop, user_id, active=False)
    shop.db.commit()
    return account

