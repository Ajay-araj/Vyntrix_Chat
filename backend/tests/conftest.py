import os
import secrets
from uuid import uuid4

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import make_url
from sqlalchemy.orm import sessionmaker
from sqlalchemy.schema import CreateSchema, DropSchema

from app import dependencies
from app.db import ROOT, database_url, new_engine
from app.main import app
from app.seed import demo_fixture, seed


@pytest.fixture
def client_db(monkeypatch):
    monkeypatch.setenv('VYNTRIX_ENVIRONMENT', 'test')
    monkeypatch.setenv('VYNTRIX_SHOP_SLUG', demo_fixture('business')['slug'])
    monkeypatch.setenv('VYNTRIX_AI_MODE', 'mock')
    monkeypatch.setenv('OLLAMA_EMBED_MODEL', '')
    monkeypatch.setenv('VYNTRIX_DEMO_LOGIN', 'true')
    monkeypatch.setenv('VYNTRIX_JWT_SECRET', secrets.token_urlsafe(48))
    url = os.getenv('TEST_DATABASE_URL')
    if not url:
        pytest.skip('Set TEST_DATABASE_URL to run PostgreSQL integration tests.')
    test_url, dev_url = make_url(url), make_url(database_url())
    if (test_url.host, test_url.port, test_url.database) == (dev_url.host, dev_url.port, dev_url.database):
        pytest.fail('TEST_DATABASE_URL must target a separate database.')
    admin = new_engine(url)
    schema = 'vyntrix_test_' + uuid4().hex
    with admin.begin() as connection:
        connection.execute(CreateSchema(schema))
    isolated = new_engine(url)
    from sqlalchemy import event

    @event.listens_for(isolated, 'connect', insert=True)
    def set_search_path(connection, _connection_record):
        saved = connection.autocommit
        connection.autocommit = True
        try:
            connection.execute('SET search_path TO ' + schema)
        finally:
            connection.autocommit = saved

    try:
        config = Config(str(ROOT / 'backend' / 'alembic.ini'))
        config.attributes['engine'] = isolated
        command.upgrade(config, 'head')
        sessions = sessionmaker(isolated, expire_on_commit=False)
        with sessions.begin() as db:
            assert seed(db)
            assert not seed(db)
        monkeypatch.setattr(dependencies, 'SessionLocal', sessions)
        with TestClient(app) as client:
            assert client.post('/api/v1/auth/demo').status_code == 200
            yield client, sessions
    finally:
        isolated.dispose()
        with admin.begin() as connection:
            connection.execute(DropSchema(schema, cascade=True))
        admin.dispose()


