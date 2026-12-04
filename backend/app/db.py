import os
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import create_engine, make_url
from sqlalchemy.orm import sessionmaker

ROOT = Path(__file__).resolve().parents[2]
load_dotenv(ROOT / '.env')
load_dotenv(ROOT / 'backend' / '.env')


def database_url():
    url = os.getenv('DATABASE_URL', '').strip()
    if not url:
        raise RuntimeError('Set DATABASE_URL in the project .env or server environment.')
    return url


def new_engine(url):
    parsed = make_url(url)
    if parsed.drivername in {'postgres', 'postgresql'}:
        parsed = parsed.set(drivername='postgresql+psycopg')
    if parsed.drivername != 'postgresql+psycopg':
        raise ValueError('Use a PostgreSQL connection string with the psycopg driver.')
    return create_engine(parsed, pool_pre_ping=True, connect_args={'connect_timeout': 5})


engine = new_engine(database_url())
SessionLocal = sessionmaker(engine, expire_on_commit=False)
