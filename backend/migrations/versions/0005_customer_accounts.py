"""Allow standalone customer accounts.

Revision ID: 0005
Revises: 0004
"""
from alembic import op
import sqlalchemy as sa


revision = '0005'
down_revision = '0004'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('users', sa.Column('phone', sa.String(length=40), nullable=True))
    op.alter_column('users', 'business_id', existing_type=sa.Integer(), nullable=True)
    op.drop_constraint(op.f('ck_users_role_values'), 'users', type_='check')
    op.create_check_constraint(op.f('ck_users_role_values'), 'users', "role IN ('owner', 'staff', 'customer')")
    op.create_check_constraint(
        op.f('ck_users_account_scope'),
        'users',
        "(role = 'customer' AND business_id IS NULL AND email IS NOT NULL) OR "
        "(role IN ('owner', 'staff') AND business_id IS NOT NULL)",
    )


def downgrade():
    op.execute('LOCK TABLE users IN ACCESS EXCLUSIVE MODE')
    op.execute("""
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM users WHERE role = 'customer' OR phone IS NOT NULL) THEN
                RAISE EXCEPTION 'Customer accounts or profile phone numbers would be lost by this downgrade.';
            END IF;
        END $$;
    """)
    op.drop_constraint(op.f('ck_users_account_scope'), 'users', type_='check')
    op.drop_constraint(op.f('ck_users_role_values'), 'users', type_='check')
    op.create_check_constraint(op.f('ck_users_role_values'), 'users', "role IN ('owner', 'staff')")
    op.alter_column('users', 'business_id', existing_type=sa.Integer(), nullable=False)
    op.drop_column('users', 'phone')
