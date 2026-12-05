from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    JSON, Boolean, CheckConstraint, Date, DateTime, ForeignKey, ForeignKeyConstraint, Index, LargeBinary,
    MetaData, Numeric, REAL, String, Text, UniqueConstraint, func, text,
)
from sqlalchemy.dialects.postgresql import ARRAY
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention={
        'ix': 'ix_%(column_0_label)s',
        'uq': 'uq_%(table_name)s_%(column_0_name)s',
        'ck': 'ck_%(table_name)s_%(constraint_name)s',
        'fk': 'fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s',
        'pk': 'pk_%(table_name)s',
    })


class Created:
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class Updated(Created):
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class Business(Base, Updated):
    __tablename__ = 'businesses'

    id: Mapped[int] = mapped_column(primary_key=True)
    slug: Mapped[str] = mapped_column(String(80), unique=True)
    name: Mapped[str] = mapped_column(String(160))
    business_type: Mapped[str | None] = mapped_column(String(80))
    email: Mapped[str | None] = mapped_column(String(254))
    phone: Mapped[str | None] = mapped_column(String(40))
    address: Mapped[str | None] = mapped_column(String(320))
    location: Mapped[str] = mapped_column(String(160))
    max_discount_percent: Mapped[Decimal] = mapped_column(Numeric(5, 2))
    quote_validity_days: Mapped[int]
    follow_up_days: Mapped[int]
    currency: Mapped[str] = mapped_column(String(3))
    preferred_language: Mapped[str] = mapped_column(String(24))
    fuzzy_threshold: Mapped[Decimal] = mapped_column(Numeric(4, 3))
    is_demo: Mapped[bool] = mapped_column(Boolean, server_default=text('false'))
    __table_args__ = (
        CheckConstraint('max_discount_percent BETWEEN 0 AND 100', name='discount_range'),
        CheckConstraint('quote_validity_days BETWEEN 1 AND 365', name='validity_range'),
        CheckConstraint('follow_up_days BETWEEN 1 AND 365', name='follow_up_range'),
        CheckConstraint('fuzzy_threshold BETWEEN 0 AND 1', name='score_range'),
    )


class User(Base, Created):
    __tablename__ = 'users'

    id: Mapped[int] = mapped_column(primary_key=True)
    business_id: Mapped[int | None] = mapped_column(ForeignKey('businesses.id'), index=True)
    name: Mapped[str] = mapped_column(String(120))
    role: Mapped[str] = mapped_column(String(20))
    email: Mapped[str | None] = mapped_column(String(254), unique=True)
    phone: Mapped[str | None] = mapped_column(String(40))
    password_hash: Mapped[str | None] = mapped_column(String(255))
    active: Mapped[bool] = mapped_column(Boolean, server_default=text('true'))
    business: Mapped[Business | None] = relationship()
    __table_args__ = (
        CheckConstraint("role IN ('owner', 'staff', 'customer')", name='role_values'),
        CheckConstraint(
            "(role = 'customer' AND business_id IS NULL AND email IS NOT NULL) OR "
            "(role IN ('owner', 'staff') AND business_id IS NOT NULL)",
            name='account_scope',
        ),
        CheckConstraint('(email IS NULL) = (password_hash IS NULL)', name='credentials_pair'),
        Index('uq_users_owner_per_business', 'business_id', unique=True, postgresql_where=text("role = 'owner'")),
    )


class UserSession(Base, Created):
    __tablename__ = 'user_sessions'

    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    user: Mapped[User] = relationship()


class Customer(Base, Updated):
    __tablename__ = 'customers'

    id: Mapped[int] = mapped_column(primary_key=True)
    business_id: Mapped[int] = mapped_column(ForeignKey('businesses.id'), index=True)
    name: Mapped[str] = mapped_column(String(120))
    contact: Mapped[str | None] = mapped_column(String(120))
    email: Mapped[str | None] = mapped_column(String(254))
    phone: Mapped[str | None] = mapped_column(String(40))
    address: Mapped[str | None] = mapped_column(String(320))
    active: Mapped[bool] = mapped_column(Boolean, server_default=text('true'))
    __table_args__ = (UniqueConstraint('business_id', 'id'),)


class Product(Base, Updated):
    __tablename__ = 'products'

    id: Mapped[int] = mapped_column(primary_key=True)
    business_id: Mapped[int] = mapped_column(ForeignKey('businesses.id'), index=True)
    sku: Mapped[str] = mapped_column(String(40))
    name: Mapped[str] = mapped_column(String(160))
    normalized_name: Mapped[str] = mapped_column(String(160), index=True)
    category: Mapped[str] = mapped_column(String(60), index=True)
    description: Mapped[str] = mapped_column(String(400))
    unit: Mapped[str] = mapped_column(String(24))
    unit_price: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    cost_price: Mapped[Decimal | None] = mapped_column(Numeric(12, 2))
    tax_percent: Mapped[Decimal] = mapped_column(Numeric(5, 2))
    on_hand: Mapped[int]
    reserved: Mapped[int] = mapped_column(default=0, server_default='0')
    min_stock: Mapped[int]
    active: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text('true'))
    aliases: Mapped[list['ProductAlias']] = relationship(cascade='all, delete-orphan')

    __table_args__ = (
        UniqueConstraint('business_id', 'sku'),
        UniqueConstraint('business_id', 'id', name='uq_products_tenant_id'),
        CheckConstraint('on_hand >= reserved AND reserved >= 0 AND min_stock >= 0', name='stock_bounds'),
        CheckConstraint('unit_price >= 0 AND tax_percent BETWEEN 0 AND 100', name='price_tax_bounds'),
        CheckConstraint('cost_price >= 0', name='cost_price_bounds'),
    )

    @property
    def available(self) -> int:
        return self.on_hand - self.reserved


class ProductAlias(Base, Created):
    __tablename__ = 'product_aliases'

    id: Mapped[int] = mapped_column(primary_key=True)
    product_id: Mapped[int] = mapped_column(ForeignKey('products.id', ondelete='CASCADE'), index=True)
    text: Mapped[str] = mapped_column(String(160))
    normalized: Mapped[str] = mapped_column(String(160), index=True)
    language: Mapped[str] = mapped_column(String(16))
    source: Mapped[str] = mapped_column(String(20))
    __table_args__ = (UniqueConstraint('product_id', 'normalized'),)


class ProductEmbedding(Base, Updated):
    __tablename__ = 'product_embeddings'

    product_id: Mapped[int] = mapped_column(primary_key=True)
    business_id: Mapped[int] = mapped_column(index=True)
    model: Mapped[str] = mapped_column(String(128))
    content_hash: Mapped[str] = mapped_column(String(64))
    embedding: Mapped[list[float]] = mapped_column(ARRAY(REAL()))
    __table_args__ = (
        ForeignKeyConstraint(['business_id', 'product_id'], ['products.business_id', 'products.id'],
                             name='fk_embeddings_tenant_product', ondelete='CASCADE'),
    )


class Enquiry(Base, Updated):
    __tablename__ = 'enquiries'

    id: Mapped[int] = mapped_column(primary_key=True)
    business_id: Mapped[int] = mapped_column(ForeignKey('businesses.id'), index=True)
    customer_id: Mapped[int] = mapped_column(index=True)
    message: Mapped[str] = mapped_column(Text)
    reviewed_message: Mapped[str | None] = mapped_column(Text)
    language: Mapped[str] = mapped_column(String(16), default='unknown')
    analysis_source: Mapped[str | None] = mapped_column(String(16))
    analysis_summary: Mapped[str | None] = mapped_column(String(300))
    state: Mapped[str] = mapped_column(String(24), index=True, default='RECEIVED')
    processing_error: Mapped[str | None] = mapped_column(String(300))
    processing_ms: Mapped[int | None]
    customer: Mapped[Customer] = relationship()
    items: Mapped[list['EnquiryItem']] = relationship(cascade='all, delete-orphan', order_by='EnquiryItem.id')
    quotation: Mapped['Quotation | None'] = relationship(back_populates='enquiry')
    __table_args__ = (
        UniqueConstraint('business_id', 'id'),
        ForeignKeyConstraint(['business_id', 'customer_id'], ['customers.business_id', 'customers.id'],
                             name='fk_enquiries_tenant_customer'),
    )

    @property
    def reference(self) -> str:
        return f'EN-{self.id:05d}'


class EnquiryItem(Base, Created):
    __tablename__ = 'enquiry_items'

    id: Mapped[int] = mapped_column(primary_key=True)
    enquiry_id: Mapped[int] = mapped_column(ForeignKey('enquiries.id', ondelete='CASCADE'), index=True)
    requested: Mapped[str] = mapped_column(String(160))
    quantity: Mapped[int | None]
    product_id: Mapped[int | None] = mapped_column(ForeignKey('products.id'))
    method: Mapped[str | None] = mapped_column(String(24))
    confidence: Mapped[Decimal | None] = mapped_column(Numeric(4, 3))
    reason: Mapped[str] = mapped_column(String(300))
    candidates: Mapped[list] = mapped_column(JSON, default=list)
    product: Mapped[Product | None] = relationship()
    __table_args__ = (CheckConstraint('quantity > 0', name='positive_quantity'),)


class Quotation(Base, Updated):
    __tablename__ = 'quotations'

    id: Mapped[int] = mapped_column(primary_key=True)
    business_id: Mapped[int] = mapped_column(ForeignKey('businesses.id'), index=True)
    enquiry_id: Mapped[int] = mapped_column(unique=True)
    customer_name_snapshot: Mapped[str] = mapped_column(String(120))
    customer_contact_snapshot: Mapped[str | None] = mapped_column(String(254))
    status: Mapped[str] = mapped_column(String(24), index=True, default='PENDING_APPROVAL')
    version: Mapped[int] = mapped_column(default=1)
    discount_percent: Mapped[Decimal] = mapped_column(Numeric(5, 2))
    currency: Mapped[str] = mapped_column(String(3))
    subtotal: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    discount: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    tax: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    total: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    valid_until: Mapped[date] = mapped_column(Date)
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    approval_key: Mapped[str | None] = mapped_column(String(100))
    pdf: Mapped[bytes | None] = mapped_column(LargeBinary, deferred=True)
    pdf_status: Mapped[str] = mapped_column(String(12), default='PENDING', server_default='PENDING')
    enquiry: Mapped[Enquiry] = relationship(back_populates='quotation')
    items: Mapped[list['QuotationItem']] = relationship(cascade='all, delete-orphan', order_by='QuotationItem.id')

    __table_args__ = (
        UniqueConstraint('business_id', 'id'),
        ForeignKeyConstraint(['business_id', 'enquiry_id'], ['enquiries.business_id', 'enquiries.id'],
                             name='fk_quotations_tenant_enquiry'),
        CheckConstraint('version > 0 AND total >= 0 AND discount_percent BETWEEN 0 AND 100', name='amount_bounds'),
        CheckConstraint("status IN ('PENDING_APPROVAL', 'APPROVED', 'REJECTED')", name='status_values'),
        CheckConstraint("(status = 'APPROVED') = (approved_at IS NOT NULL AND approval_key IS NOT NULL)", name='approval_consistency'),
    )

    @property
    def number(self) -> str:
        return f'VQ-{self.id:05d}'

    @property
    def customer_name(self) -> str:
        return self.customer_name_snapshot

    @property
    def customer_contact(self) -> str | None:
        return self.customer_contact_snapshot


class QuotationItem(Base):
    __tablename__ = 'quotation_items'

    id: Mapped[int] = mapped_column(primary_key=True)
    quotation_id: Mapped[int] = mapped_column(ForeignKey('quotations.id', ondelete='CASCADE'), index=True)
    product_id: Mapped[int] = mapped_column(ForeignKey('products.id'))
    sku: Mapped[str] = mapped_column(String(40))
    name: Mapped[str] = mapped_column(String(160))
    unit: Mapped[str] = mapped_column(String(24))
    quantity: Mapped[int]
    unit_price: Mapped[Decimal] = mapped_column(Numeric(12, 2))
    tax_percent: Mapped[Decimal] = mapped_column(Numeric(5, 2))
    subtotal: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    discount: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    tax: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    total: Mapped[Decimal] = mapped_column(Numeric(14, 2))
    product: Mapped[Product] = relationship()

    __table_args__ = (
        UniqueConstraint('quotation_id', 'product_id'),
        CheckConstraint('quantity > 0 AND unit_price >= 0 AND total >= 0', name='line_bounds'),
    )

    @property
    def available(self) -> int:
        return self.product.available


class StockReservation(Base, Created):
    __tablename__ = 'stock_reservations'

    id: Mapped[int] = mapped_column(primary_key=True)
    quotation_id: Mapped[int] = mapped_column(ForeignKey('quotations.id'), index=True)
    version: Mapped[int]
    product_id: Mapped[int] = mapped_column(ForeignKey('products.id'), index=True)
    quantity: Mapped[int]
    released_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (
        UniqueConstraint('quotation_id', 'version', 'product_id'),
        CheckConstraint('quantity > 0', name='positive_quantity'),
        Index('uq_active_reservation', 'quotation_id', 'product_id', unique=True, postgresql_where=text('released_at IS NULL')),
    )


class InventoryTransaction(Base, Created):
    __tablename__ = 'inventory_transactions'

    id: Mapped[int] = mapped_column(primary_key=True)
    product_id: Mapped[int] = mapped_column(ForeignKey('products.id'), index=True)
    actor_id: Mapped[int] = mapped_column(ForeignKey('users.id'))
    quotation_id: Mapped[int | None] = mapped_column(ForeignKey('quotations.id'))
    kind: Mapped[str] = mapped_column(String(20))
    quantity_delta: Mapped[int]
    available_after: Mapped[int]
    note: Mapped[str] = mapped_column(String(300))


class FollowUp(Base, Created):
    __tablename__ = 'follow_ups'

    id: Mapped[int] = mapped_column(primary_key=True)
    business_id: Mapped[int] = mapped_column(ForeignKey('businesses.id'), index=True)
    customer_id: Mapped[int] = mapped_column(index=True)
    quotation_id: Mapped[int | None] = mapped_column(index=True)
    version: Mapped[int | None]
    title: Mapped[str] = mapped_column(String(120))
    due_date: Mapped[date] = mapped_column(Date, index=True)
    status: Mapped[str] = mapped_column(String(16), index=True, default='PENDING')
    notes: Mapped[str] = mapped_column(String(500))
    quotation: Mapped[Quotation | None] = relationship(viewonly=True)
    customer: Mapped[Customer] = relationship(viewonly=True)
    __table_args__ = (
        UniqueConstraint('quotation_id', 'version'),
        ForeignKeyConstraint(['business_id', 'customer_id'], ['customers.business_id', 'customers.id'],
                             name='fk_follow_ups_tenant_customer'),
        ForeignKeyConstraint(['business_id', 'quotation_id'], ['quotations.business_id', 'quotations.id'],
                             name='fk_follow_ups_tenant_quote'),
        CheckConstraint('(quotation_id IS NULL) = (version IS NULL)', name='quote_revision_pair'),
        CheckConstraint("status IN ('PENDING', 'COMPLETED', 'CANCELLED')", name='status_values'),
    )

    @property
    def customer_name(self) -> str:
        return self.quotation.customer_name if self.quotation else self.customer.name

    @property
    def quote_number(self) -> str | None:
        return self.quotation.number if self.quotation else None


class AuditLog(Base, Created):
    __tablename__ = 'audit_logs'

    id: Mapped[int] = mapped_column(primary_key=True)
    business_id: Mapped[int] = mapped_column(ForeignKey('businesses.id'), index=True)
    actor_id: Mapped[int | None] = mapped_column(ForeignKey('users.id'))
    actor_name: Mapped[str] = mapped_column(String(120))
    action: Mapped[str] = mapped_column(String(48), index=True)
    record_type: Mapped[str] = mapped_column(String(24))
    record_id: Mapped[int]
    details: Mapped[str] = mapped_column(String(500))
    __table_args__ = (Index('ix_audit_business_time', 'business_id', 'created_at'),)


class KnowledgeDocument(Base, Updated):
    __tablename__ = 'knowledge_documents'

    id: Mapped[int] = mapped_column(primary_key=True)
    business_id: Mapped[int] = mapped_column(ForeignKey('businesses.id'), index=True)
    uploaded_by: Mapped[int] = mapped_column(ForeignKey('users.id'))
    title: Mapped[str] = mapped_column(String(160))
    category: Mapped[str] = mapped_column(String(60), index=True)
    filename: Mapped[str] = mapped_column(String(255))
    mime_type: Mapped[str] = mapped_column(String(100))
    file_size: Mapped[int]
    content_hash: Mapped[str] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(String(16), default='PENDING')
    chunk_count: Mapped[int] = mapped_column(default=0, server_default='0')
    error_message: Mapped[str | None] = mapped_column(String(300))
    active: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text('true'))
    chunks: Mapped[list['KnowledgeChunk']] = relationship(cascade='all, delete-orphan', order_by='KnowledgeChunk.chunk_index')
    __table_args__ = (
        UniqueConstraint('business_id', 'id', name='uq_knowledge_documents_tenant_id'),
        CheckConstraint("status IN ('PENDING', 'INDEXED', 'FAILED')", name='status_values'),
    )


class KnowledgeChunk(Base, Created):
    __tablename__ = 'knowledge_chunks'

    id: Mapped[int] = mapped_column(primary_key=True)
    business_id: Mapped[int] = mapped_column(index=True)
    document_id: Mapped[int] = mapped_column(index=True)
    chunk_index: Mapped[int]
    content: Mapped[str] = mapped_column(Text)
    token_estimate: Mapped[int]
    embedding_model: Mapped[str | None] = mapped_column(String(128))
    embedding: Mapped[list[float] | None] = mapped_column(ARRAY(REAL()))
    document: Mapped[KnowledgeDocument] = relationship(back_populates='chunks', viewonly=True)
    __table_args__ = (
        UniqueConstraint('document_id', 'chunk_index'),
        ForeignKeyConstraint(['business_id', 'document_id'], ['knowledge_documents.business_id', 'knowledge_documents.id'],
                             name='fk_chunks_tenant_document', ondelete='CASCADE'),
    )


class Conversation(Base, Updated):
    __tablename__ = 'conversations'

    id: Mapped[int] = mapped_column(primary_key=True)
    business_id: Mapped[int] = mapped_column(ForeignKey('businesses.id'), index=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey('users.id'), index=True)
    customer_id: Mapped[int | None] = mapped_column(index=True)
    title: Mapped[str] = mapped_column(String(160))
    preferred_language: Mapped[str] = mapped_column(String(16), default='en-IN')
    status: Mapped[str] = mapped_column(String(16), default='ACTIVE', server_default='ACTIVE')
    messages: Mapped[list['ConversationMessage']] = relationship(
        cascade='all, delete-orphan', order_by='ConversationMessage.id'
    )
    __table_args__ = (
        UniqueConstraint('business_id', 'id', name='uq_conversations_tenant_id'),
        ForeignKeyConstraint(['business_id', 'customer_id'], ['customers.business_id', 'customers.id'],
                             name='fk_conversations_tenant_customer'),
        CheckConstraint("status IN ('ACTIVE', 'ARCHIVED')", name='status_values'),
    )


class ConversationMessage(Base, Created):
    __tablename__ = 'conversation_messages'

    id: Mapped[int] = mapped_column(primary_key=True)
    business_id: Mapped[int] = mapped_column(index=True)
    conversation_id: Mapped[int] = mapped_column(index=True)
    role: Mapped[str] = mapped_column(String(16))
    content: Mapped[str] = mapped_column(Text)
    raw_transcript: Mapped[str | None] = mapped_column(Text)
    language_code: Mapped[str] = mapped_column(String(16), default='en-IN')
    intent: Mapped[str | None] = mapped_column(String(48))
    provider: Mapped[str | None] = mapped_column(String(16))
    tool_calls: Mapped[list] = mapped_column(JSON, default=list)
    citations: Mapped[list] = mapped_column(JSON, default=list)
    matched_products: Mapped[list] = mapped_column(JSON, default=list)
    enquiry_id: Mapped[int | None]
    quotation_id: Mapped[int | None]
    __table_args__ = (
        ForeignKeyConstraint(['business_id', 'conversation_id'], ['conversations.business_id', 'conversations.id'],
                             name='fk_messages_tenant_conversation', ondelete='CASCADE'),
        CheckConstraint("role IN ('user', 'assistant')", name='role_values'),
    )


class CustomerChatThread(Base, Updated):
    __tablename__ = 'customer_chat_threads'

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey('users.id', ondelete='CASCADE'), index=True)
    title: Mapped[str] = mapped_column(String(160))
    language: Mapped[str] = mapped_column(String(16))
    messages: Mapped[list['CustomerChatMessage']] = relationship(
        cascade='all, delete-orphan', passive_deletes=True, order_by='CustomerChatMessage.id',
    )


class CustomerChatMessage(Base, Created):
    __tablename__ = 'customer_chat_messages'

    id: Mapped[int] = mapped_column(primary_key=True)
    thread_id: Mapped[int] = mapped_column(ForeignKey('customer_chat_threads.id', ondelete='CASCADE'), index=True)
    role: Mapped[str] = mapped_column(String(16))
    content: Mapped[str] = mapped_column(Text)
    raw_transcript: Mapped[str | None] = mapped_column(Text)
    language: Mapped[str] = mapped_column(String(16))
    __table_args__ = (CheckConstraint("role IN ('user', 'assistant')", name='role_values'),)

