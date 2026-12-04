"""Add conversations and business knowledge RAG tables.

Revision ID: 0004
Revises: 0003
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import ARRAY


revision = '0004'
down_revision = '0003'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        'knowledge_documents',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('business_id', sa.Integer(), nullable=False),
        sa.Column('uploaded_by', sa.Integer(), nullable=False),
        sa.Column('title', sa.String(length=160), nullable=False),
        sa.Column('category', sa.String(length=60), nullable=False),
        sa.Column('filename', sa.String(length=255), nullable=False),
        sa.Column('mime_type', sa.String(length=100), nullable=False),
        sa.Column('file_size', sa.Integer(), nullable=False),
        sa.Column('content_hash', sa.String(length=64), nullable=False),
        sa.Column('status', sa.String(length=16), nullable=False),
        sa.Column('chunk_count', sa.Integer(), server_default='0', nullable=False),
        sa.Column('error_message', sa.String(length=300), nullable=True),
        sa.Column('active', sa.Boolean(), server_default=sa.text('true'), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("status IN ('PENDING', 'INDEXED', 'FAILED')", name=op.f('ck_knowledge_documents_status_values')),
        sa.ForeignKeyConstraint(['business_id'], ['businesses.id'], name=op.f('fk_knowledge_documents_business_id_businesses')),
        sa.ForeignKeyConstraint(['uploaded_by'], ['users.id'], name=op.f('fk_knowledge_documents_uploaded_by_users')),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_knowledge_documents')),
        sa.UniqueConstraint('business_id', 'id', name='uq_knowledge_documents_tenant_id'),
    )
    op.create_index(op.f('ix_knowledge_documents_business_id'), 'knowledge_documents', ['business_id'])
    op.create_index(op.f('ix_knowledge_documents_category'), 'knowledge_documents', ['category'])

    op.create_table(
        'knowledge_chunks',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('business_id', sa.Integer(), nullable=False),
        sa.Column('document_id', sa.Integer(), nullable=False),
        sa.Column('chunk_index', sa.Integer(), nullable=False),
        sa.Column('content', sa.Text(), nullable=False),
        sa.Column('token_estimate', sa.Integer(), nullable=False),
        sa.Column('embedding_model', sa.String(length=128), nullable=True),
        sa.Column('embedding', ARRAY(sa.REAL()), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(
            ['business_id', 'document_id'],
            ['knowledge_documents.business_id', 'knowledge_documents.id'],
            name='fk_chunks_tenant_document',
            ondelete='CASCADE',
        ),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_knowledge_chunks')),
        sa.UniqueConstraint('document_id', 'chunk_index', name=op.f('uq_knowledge_chunks_document_id')),
    )
    op.create_index(op.f('ix_knowledge_chunks_business_id'), 'knowledge_chunks', ['business_id'])
    op.create_index(op.f('ix_knowledge_chunks_document_id'), 'knowledge_chunks', ['document_id'])

    op.create_table(
        'conversations',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('business_id', sa.Integer(), nullable=False),
        sa.Column('user_id', sa.Integer(), nullable=True),
        sa.Column('customer_id', sa.Integer(), nullable=True),
        sa.Column('title', sa.String(length=160), nullable=False),
        sa.Column('preferred_language', sa.String(length=16), nullable=False),
        sa.Column('status', sa.String(length=16), server_default='ACTIVE', nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("status IN ('ACTIVE', 'ARCHIVED')", name=op.f('ck_conversations_status_values')),
        sa.ForeignKeyConstraint(['business_id'], ['businesses.id'], name=op.f('fk_conversations_business_id_businesses')),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], name=op.f('fk_conversations_user_id_users')),
        sa.ForeignKeyConstraint(
            ['business_id', 'customer_id'],
            ['customers.business_id', 'customers.id'],
            name='fk_conversations_tenant_customer',
        ),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_conversations')),
        sa.UniqueConstraint('business_id', 'id', name='uq_conversations_tenant_id'),
    )
    op.create_index(op.f('ix_conversations_business_id'), 'conversations', ['business_id'])
    op.create_index(op.f('ix_conversations_customer_id'), 'conversations', ['customer_id'])
    op.create_index(op.f('ix_conversations_user_id'), 'conversations', ['user_id'])

    op.create_table(
        'conversation_messages',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('business_id', sa.Integer(), nullable=False),
        sa.Column('conversation_id', sa.Integer(), nullable=False),
        sa.Column('role', sa.String(length=16), nullable=False),
        sa.Column('content', sa.Text(), nullable=False),
        sa.Column('raw_transcript', sa.Text(), nullable=True),
        sa.Column('language_code', sa.String(length=16), nullable=False),
        sa.Column('intent', sa.String(length=48), nullable=True),
        sa.Column('provider', sa.String(length=16), nullable=True),
        sa.Column('tool_calls', sa.JSON(), nullable=False),
        sa.Column('citations', sa.JSON(), nullable=False),
        sa.Column('matched_products', sa.JSON(), nullable=False),
        sa.Column('enquiry_id', sa.Integer(), nullable=True),
        sa.Column('quotation_id', sa.Integer(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("role IN ('user', 'assistant')", name=op.f('ck_conversation_messages_role_values')),
        sa.ForeignKeyConstraint(
            ['business_id', 'conversation_id'],
            ['conversations.business_id', 'conversations.id'],
            name='fk_messages_tenant_conversation',
            ondelete='CASCADE',
        ),
        sa.PrimaryKeyConstraint('id', name=op.f('pk_conversation_messages')),
    )
    op.create_index(op.f('ix_conversation_messages_business_id'), 'conversation_messages', ['business_id'])
    op.create_index(op.f('ix_conversation_messages_conversation_id'), 'conversation_messages', ['conversation_id'])


def downgrade():
    op.drop_table('conversation_messages')
    op.drop_table('conversations')
    op.drop_table('knowledge_chunks')
    op.drop_table('knowledge_documents')
