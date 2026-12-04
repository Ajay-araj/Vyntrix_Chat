from collections import deque
from datetime import timedelta
import os
from secrets import token_urlsafe
from threading import Lock
from time import monotonic
from uuid import uuid4

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from sqlalchemy import delete, select
from sqlalchemy.orm import joinedload

from app.config import local_workspace
from app.models import User, UserSession
from app.services.common import DomainError, now


COOKIE = 'vyntrix_session'
COOKIE_PATH = '/api/v1'
ISSUER = 'vyntrix-chat'
SESSION_TTL = timedelta(hours=12)
PASSWORDS = PasswordHasher()
DUMMY_HASH = PASSWORDS.hash(token_urlsafe(32))
_LOGIN_ATTEMPTS: dict[str, deque[float]] = {}
_LOGIN_LOCK = Lock()
LOGIN_WINDOW_SECONDS = 60.0
LOGIN_MAX_ATTEMPTS = 15


def check_login_rate_limit(key: str) -> None:
    cutoff = monotonic() - LOGIN_WINDOW_SECONDS
    with _LOGIN_LOCK:
        bucket = _LOGIN_ATTEMPTS.get(key)
        if not bucket:
            return
        while bucket and bucket[0] < cutoff:
            bucket.popleft()
        if len(bucket) >= LOGIN_MAX_ATTEMPTS:
            raise DomainError(429, 'rate_limited', 'Too many failed sign-in attempts. Wait a minute and try again.')


def record_login_failure(key: str) -> None:
    now_ts = monotonic()
    cutoff = now_ts - LOGIN_WINDOW_SECONDS
    with _LOGIN_LOCK:
        bucket = _LOGIN_ATTEMPTS.setdefault(key, deque())
        while bucket and bucket[0] < cutoff:
            bucket.popleft()
        bucket.append(now_ts)


def clear_login_failures(key: str) -> None:
    with _LOGIN_LOCK:
        _LOGIN_ATTEMPTS.pop(key, None)


def revoke_user_sessions(db, user_id: int) -> None:
    db.execute(delete(UserSession).where(UserSession.user_id == user_id))


def signing_key():
    key = os.getenv('VYNTRIX_JWT_SECRET', '')
    if len(key.encode('utf-8')) < 32:
        raise DomainError(503, 'auth_configuration_required', 'The workspace session signing key is missing or too short.')
    return key


def unauthorized():
    return DomainError(401, 'authentication_required', 'Sign in to access this workspace.')


def authenticate_password(db, email, password):
    account = db.scalar(select(User).where(User.email == email.casefold()))
    stored = account.password_hash if account and account.password_hash else DUMMY_HASH
    try:
        valid = PASSWORDS.verify(stored, password)
    except (VerificationError, InvalidHashError):
        valid = False
    if not account or not account.active or not valid or account.password_hash is None:
        raise DomainError(401, 'invalid_credentials', 'The email or password is incorrect.')
    if PASSWORDS.check_needs_rehash(stored):
        account.password_hash = PASSWORDS.hash(password)
    return account


def issue_session(db, account):
    issued = now()
    expires = issued + SESSION_TTL
    session_id = str(uuid4())
    token = jwt.encode({'iss': ISSUER, 'aud': ISSUER, 'sub': str(account.id), 'jti': session_id,
                        'iat': issued, 'exp': expires}, signing_key(), algorithm='HS256')
    db.execute(delete(UserSession).where(UserSession.user_id == account.id, UserSession.expires_at <= issued))
    db.add(UserSession(id=session_id, user_id=account.id, expires_at=expires))
    return token


def authenticated_session(db, token):
    if not token or len(token) > 2048:
        raise unauthorized()
    try:
        claims = jwt.decode(token, signing_key(), algorithms=['HS256'], issuer=ISSUER, audience=ISSUER,
                            options={'require': ['iss', 'aud', 'sub', 'iat', 'exp', 'jti']})
        subject = int(claims['sub'])
        session_id = claims['jti']
        if not 0 < subject <= 2_147_483_647 or len(session_id) != 36:
            raise ValueError
    except (jwt.InvalidTokenError, ValueError, TypeError):
        raise unauthorized() from None
    current = db.scalar(select(UserSession).where(
        UserSession.id == session_id, UserSession.user_id == subject, UserSession.expires_at > now()
    ).options(joinedload(UserSession.user).joinedload(User.business)))
    if current is None or not current.user.active:
        raise unauthorized()
    return current


def secure_cookie():
    return not local_workspace() or os.getenv('VYNTRIX_COOKIE_SECURE', '').lower() == 'true'


def set_session_cookie(response, token):
    response.set_cookie(COOKIE, token, max_age=int(SESSION_TTL.total_seconds()), path=COOKIE_PATH,
                        secure=secure_cookie(), httponly=True, samesite='lax')


def clear_session_cookie(response):
    response.delete_cookie(COOKIE, path=COOKIE_PATH, secure=secure_cookie(), httponly=True, samesite='lax')

