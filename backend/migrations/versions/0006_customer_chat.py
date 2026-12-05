"""Store customer assistant conversations separately from business conversations."""
from alembic import op
import sqlalchemy as sa


revision = '0006'
down_revision = '0005'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'customer_chat_threads',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('user_id', sa.Integer(), nullable=False),
        sa.Column('title', sa.String(length=160), nullable=False),
        sa.Column('language', sa.String(length=16), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
    )
    op.create_index(op.f('ix_customer_chat_threads_user_id'), 'customer_chat_threads', ['user_id'])
    op.create_table(
        'customer_chat_messages',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('thread_id', sa.Integer(), nullable=False),
        sa.Column('role', sa.String(length=16), nullable=False),
        sa.Column('content', sa.Text(), nullable=False),
        sa.Column('raw_transcript', sa.Text(), nullable=True),
        sa.Column('language', sa.String(length=16), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("role IN ('user', 'assistant')", name=op.f('ck_customer_chat_messages_role_values')),
        sa.ForeignKeyConstraint(['thread_id'], ['customer_chat_threads.id'], ondelete='CASCADE'),
    )
    op.create_index(op.f('ix_customer_chat_messages_thread_id'), 'customer_chat_messages', ['thread_id'])


def downgrade():
    op.execute('LOCK TABLE customer_chat_threads, customer_chat_messages IN ACCESS EXCLUSIVE MODE')
    op.execute("""
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM customer_chat_threads) THEN
                RAISE EXCEPTION 'Customer conversations would be lost by this downgrade.';
            END IF;
        END $$;
    """)
    op.drop_table('customer_chat_messages')
    op.drop_table('customer_chat_threads')
