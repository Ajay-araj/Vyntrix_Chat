"""Add tenant-scoped catalogue retrieval.

Revision ID: 0003
Revises: 0002
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY


revision = '0003'
down_revision = '0002'
branch_labels = None
depends_on = None


def upgrade():
    op.execute('CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public')
    op.create_unique_constraint('uq_products_tenant_id', 'products', ['business_id', 'id'])
    op.create_table(
        'product_embeddings',
        sa.Column('product_id', sa.Integer(), nullable=False),
        sa.Column('business_id', sa.Integer(), nullable=False),
        sa.Column('model', sa.String(128), nullable=False),
        sa.Column('content_hash', sa.String(64), nullable=False),
        sa.Column('embedding', ARRAY(sa.REAL()), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.PrimaryKeyConstraint('product_id', name=op.f('pk_product_embeddings')),
        sa.ForeignKeyConstraint(['business_id', 'product_id'], ['products.business_id', 'products.id'],
                                name='fk_embeddings_tenant_product', ondelete='CASCADE'),
    )
    op.create_index(op.f('ix_product_embeddings_business_id'), 'product_embeddings', ['business_id'])


def downgrade():
    op.drop_table('product_embeddings')
    op.drop_constraint('uq_products_tenant_id', 'products', type_='unique')

