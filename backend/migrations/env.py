from alembic import context

from app.db import database_url, new_engine
from app.models import Base


def run():
    if context.is_offline_mode():
        context.configure(url=new_engine(database_url()).url, target_metadata=Base.metadata, literal_binds=True)
        with context.begin_transaction():
            context.run_migrations()
        return

    migration_engine = context.config.attributes.get('engine') or new_engine(database_url())
    with migration_engine.connect() as connection:
        context.configure(connection=connection, target_metadata=Base.metadata)
        with context.begin_transaction():
            context.run_migrations()


run()

