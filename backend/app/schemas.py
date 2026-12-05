from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints, model_validator


class Input(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)


class View(BaseModel):
    model_config = ConfigDict(from_attributes=True)


Quantity = Annotated[int, Field(strict=True, ge=1, le=100_000)]
Money = Annotated[Decimal, Field(ge=0, max_digits=10, decimal_places=2)]
Percent = Annotated[Decimal, Field(ge=0, le=100, max_digits=5, decimal_places=2)]
Label = Annotated[str, StringConstraints(min_length=1, max_length=160)]
RecordId = Annotated[int, Field(strict=True, gt=0, le=2_147_483_647)]
PersonName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
Password = Annotated[str, StringConstraints(min_length=12, max_length=128)]
Phone = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]


class BusinessProfileInput(Input):
    name: Label
    business_type: str | None = Field(default=None, max_length=80)
    location: str = Field(default='', max_length=160)
    email: EmailStr | None = None
    phone: str | None = Field(default=None, max_length=40)
    address: str | None = Field(default=None, max_length=320)


class BusinessUpdate(BusinessProfileInput):
    max_discount_percent: Percent
    quote_validity_days: Annotated[int, Field(strict=True, ge=1, le=365)]
    follow_up_days: Annotated[int, Field(strict=True, ge=1, le=365)]
    preferred_language: Annotated[str, StringConstraints(min_length=1, max_length=24)]


class LoginInput(BaseModel):
    model_config = ConfigDict(extra='forbid')
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class StaffCreate(LoginInput):
    name: PersonName
    password: Password


class Registration(StaffCreate):
    business: BusinessProfileInput
    currency: Annotated[str, StringConstraints(pattern=r'^[A-Z]{3}$')]


class CustomerRegistration(StaffCreate):
    phone: Phone | None = None


class ProfileUpdate(Input):
    name: PersonName
    phone: Phone | None = None


class AccountView(View):
    id: int
    name: str
    email: EmailStr | None
    role: Literal['owner', 'staff', 'customer']
    business_id: int | None
    phone: str | None = None
    active: bool = True


class StaffUpdate(Input):
    name: PersonName | None = None
    active: bool | None = None


class CustomerInput(Input):
    name: PersonName
    email: EmailStr | None = None
    phone: str | None = Field(default=None, max_length=40)
    address: str | None = Field(default=None, max_length=320)


class EnquiryCreate(Input):
    customer_id: RecordId | None = None
    customer_name: PersonName | None = None
    contact: str | None = Field(default=None, max_length=120)
    message: Annotated[str, Field(min_length=2, max_length=2000)]

    @model_validator(mode='after')
    def one_customer(self):
        if (self.customer_id is None) == (self.customer_name is None) or (self.customer_id and self.contact):
            raise ValueError('Choose an existing customer or enter a new customer name and contact.')
        return self


class EnquiryReprocess(Input):
    message: Annotated[str, Field(min_length=2, max_length=2000)] | None = None


class ResolveItem(Input):
    product_id: Annotated[int, Field(strict=True, gt=0)]
    quantity: Quantity
    remember_alias: bool = True


class ManualItem(Input):
    product_id: Annotated[int, Field(strict=True, gt=0, le=2_147_483_647)]
    quantity: Quantity


class CustomerView(View):
    id: int
    name: str
    contact: str | None
    email: EmailStr | None
    phone: str | None
    address: str | None
    active: bool
    created_at: datetime


class CandidateView(View):
    product_id: int
    name: str
    sku: str
    confidence: float
    method: str
    reason: str


class CatalogueQuery(Input):
    requested: Label


class CatalogueMatches(BaseModel):
    candidates: list[CandidateView]
    selected_product_id: int | None
    reason: str


class EmbeddingStatus(BaseModel):
    model: str | None
    indexed: int
    active_products: int
    engine: Literal['pgvector', 'cosine', 'disabled']


class ProductRef(View):
    id: int
    name: str
    sku: str
    unit: str
    unit_price: Decimal
    available: int
    active: bool


class EnquiryItemView(View):
    id: int
    requested: str
    quantity: int | None
    product: ProductRef | None
    confidence: Decimal | None
    method: str | None
    reason: str
    candidates: list[CandidateView]


class QuoteRef(View):
    id: int
    number: str
    status: Literal['PENDING_APPROVAL', 'APPROVED', 'REJECTED']
    version: int


class EnquiryView(View):
    id: int
    reference: str
    created_at: datetime
    customer: CustomerView
    message: str
    reviewed_message: str | None
    language: str
    analysis_source: Literal['gemini', 'groq', 'openai', 'ollama', 'mock'] | None
    analysis_summary: str | None
    state: str
    processing_error: str | None
    processing_ms: int | None
    items: list[EnquiryItemView]
    quotation: QuoteRef | None


class ProductEdit(Input):
    sku: Annotated[str, StringConstraints(min_length=1, max_length=40, pattern=r'^[A-Za-z0-9][A-Za-z0-9.-]*$')]
    name: Label
    category: Annotated[str, StringConstraints(min_length=1, max_length=60)]
    description: Annotated[str, StringConstraints(min_length=1, max_length=400)]
    unit: Annotated[str, StringConstraints(min_length=1, max_length=24)]
    unit_price: Money
    cost_price: Money | None = None
    tax_percent: Percent
    min_stock: Annotated[int, Field(strict=True, ge=0, le=100_000)]
    active: bool = True


class ProductCreate(ProductEdit):
    on_hand: Annotated[int, Field(strict=True, ge=0, le=1_000_000)] = 0


class AliasView(View):
    id: int
    text: str
    language: str
    source: str


class AliasInput(Input):
    text: Label


class ProductView(ProductRef):
    category: str
    description: str
    cost_price: Decimal | None
    tax_percent: Decimal
    on_hand: int
    reserved: int
    min_stock: int
    aliases: list[AliasView]


class InventorySummary(BaseModel):
    total_products: int
    active_products: int
    reserved_products: int
    low_stock_products: int
    out_of_stock_products: int


class StockAdjust(Input):
    on_hand: Annotated[int, Field(strict=True, ge=0, le=1_000_000)]
    note: Annotated[str, Field(min_length=2, max_length=300)]


class InventoryEvent(View):
    id: int
    quotation_id: int | None
    kind: str
    quantity_delta: int
    available_after: int
    note: str
    created_at: datetime


class QuoteLineInput(Input):
    product_id: Annotated[int, Field(strict=True, gt=0)]
    quantity: Quantity


class QuoteEdit(Input):
    version: Annotated[int, Field(strict=True, ge=1)]
    items: Annotated[list[QuoteLineInput], Field(min_length=1, max_length=30)]
    discount_percent: Percent = Decimal('0')


class QuoteDecision(Input):
    version: Annotated[int, Field(strict=True, ge=1)]


class QuoteItemView(View):
    product_id: int
    name: str
    sku: str
    unit: str
    quantity: int
    available: int
    unit_price: Decimal
    tax_percent: Decimal
    subtotal: Decimal
    discount: Decimal
    tax: Decimal
    total: Decimal


class QuoteView(QuoteRef):
    enquiry_id: int
    customer_name: str
    customer_contact: str | None
    currency: str
    discount_percent: Decimal
    subtotal: Decimal
    discount: Decimal
    tax: Decimal
    total: Decimal
    items: list[QuoteItemView]
    created_at: datetime
    valid_until: date
    approved_at: datetime | None
    pdf_status: Literal['PENDING', 'READY', 'FAILED']


class FollowUpView(View):
    id: int
    quotation_id: int | None
    quote_number: str | None
    version: int | None
    title: str
    customer_name: str
    due_date: date
    status: Literal['PENDING', 'COMPLETED', 'CANCELLED']
    notes: str


class FollowUpCreate(Input):
    customer_id: RecordId
    title: PersonName
    due_date: date
    notes: str = Field(default='', max_length=500)


class FollowUpEdit(Input):
    status: Literal['PENDING', 'COMPLETED', 'CANCELLED']
    notes: str = Field(max_length=500)
    due_date: date | None = None


class MessagePreview(BaseModel):
    simulated: Literal[True] = True
    message: str


class AuditView(View):
    id: int
    actor_name: str
    action: str
    record_type: str
    record_id: int
    details: str
    created_at: datetime


class BusinessView(BaseModel):
    name: str
    location: str
    owner: str
    business_type: str | None
    email: EmailStr | None
    phone: str | None
    address: str | None
    max_discount_percent: Decimal
    quote_validity_days: int
    follow_up_days: int
    currency: str
    preferred_language: str
    is_demo: bool
    analysis_provider: Literal['gemini', 'groq', 'openai', 'ollama', 'mock', 'unavailable']
    voice_provider: Literal['sarvam', 'unavailable'] = 'unavailable'


class DashboardView(BaseModel):
    total_products: int
    total_customers: int
    total_enquiries: int
    pending_quotations: int
    approved_quotations: int
    pending_follow_ups: int
    low_stock_products: int
    completed_workflows: int
    measured_workflows: int
    measured_processing_ms: int
    estimated_savings_ms: int | None
    demo_baseline_seconds: int | None
    enquiry_statuses: dict[str, int]
    quotation_statuses: dict[str, int]
    recent_activity: list[AuditView]
    low_stock: list[ProductView]


class ErrorBody(BaseModel):
    code: str
    message: str
    details: dict | list | None = None


class ErrorView(BaseModel):
    error: ErrorBody


class VoiceLanguageView(BaseModel):
    code: str
    short_code: str
    name: str
    native_name: str
    stt_model: str
    tts_model: str
    default_speaker: str


class VoiceLanguagesResponse(BaseModel):
    voice_provider: Literal['sarvam', 'unavailable']
    languages: list[VoiceLanguageView]


class SttResponse(BaseModel):
    transcript: str
    language_code: str
    language_probability: float | None = None
    model: str
    mode: str
    request_id: str | None = None


class TtsRequest(Input):
    text: Annotated[str, Field(min_length=1, max_length=4000)]
    language_code: str = 'en-IN'
    speaker: str | None = Field(default=None, max_length=80)
    pace: Annotated[float, Field(ge=0.5, le=2.0)] = 1.0
    output_audio_codec: Literal['wav', 'mp3'] = 'wav'


class TtsResponse(BaseModel):
    audio_base64: str
    mime_type: str
    model: str
    speaker: str
    language_code: str
    request_id: str | None = None


class TranslateRequest(Input):
    text: Annotated[str, Field(min_length=1, max_length=2000)]
    target_language_code: str
    source_language_code: str = 'auto'


class TranslateResponse(BaseModel):
    translated_text: str
    source_language_code: str
    target_language_code: str


class IdentifyLanguageRequest(Input):
    text: Annotated[str, Field(min_length=1, max_length=1000)]


class IdentifyLanguageResponse(BaseModel):
    language_code: str
    script_code: str | None = None


class ChatTurn(Input):
    role: Literal['user', 'assistant']
    text: Annotated[str, Field(min_length=1, max_length=2000)]


class AgentChatRequest(Input):
    message: Annotated[str, Field(min_length=1, max_length=2000)]
    raw_transcript: Annotated[str, Field(max_length=2000)] | None = None
    conversation_id: RecordId | None = None
    preferred_language: str = 'en-IN'
    history: Annotated[list[ChatTurn], Field(max_length=12)] = []
    customer_id: RecordId | None = None
    customer_name: PersonName | None = None
    contact: str | None = Field(default=None, max_length=120)
    create_enquiry: bool = False
    speak_response: bool = False


class AgentProductCard(BaseModel):
    product_id: int
    sku: str
    name: str
    category: str
    unit: str
    unit_price: str
    tax_percent: str
    on_hand: int
    reserved: int
    available: int
    active: bool
    confidence: float | None = None
    method: str | None = None
    reason: str | None = None


class AgentToolTrace(BaseModel):
    name: str
    args: dict
    summary: str


class RagCitation(BaseModel):
    document_id: int
    title: str
    category: str
    chunk_index: int
    score: float
    excerpt: str


class AgentChatResponse(BaseModel):
    conversation_id: int | None = None
    reply: str
    intent: str
    language_code: str
    provider: Literal['gemini', 'groq', 'mock']
    matched_products: list[AgentProductCard] = []
    citations: list[RagCitation] = []
    tool_calls: list[AgentToolTrace] = []
    enquiry: dict | None = None
    quotation: dict | None = None
    audio_base64: str | None = None
    audio_mime_type: str | None = None
    tts_model: str | None = None
    tts_speaker: str | None = None
    tts_error: str | None = None


class KnowledgeDocumentView(View):
    id: int
    title: str
    category: str
    filename: str
    mime_type: str
    file_size: int
    status: Literal['PENDING', 'INDEXED', 'FAILED']
    chunk_count: int
    error_message: str | None = None
    active: bool
    created_at: datetime
    updated_at: datetime


class KnowledgeSearchRequest(Input):
    query: Annotated[str, Field(min_length=1, max_length=400)]
    category: str | None = Field(default=None, max_length=60)
    top_k: Annotated[int, Field(strict=True, ge=1, le=20)] = 5


class KnowledgeHitView(BaseModel):
    document_id: int
    title: str
    category: str
    chunk_index: int
    score: float
    content: str
    excerpt: str


class KnowledgeSearchResponse(BaseModel):
    results: list[KnowledgeHitView]


class ConversationCreate(Input):
    title: str = Field(default='New conversation', min_length=1, max_length=160)
    preferred_language: str = 'en-IN'
    customer_id: RecordId | None = None


class ConversationMessageView(View):
    id: int
    role: Literal['user', 'assistant']
    content: str
    raw_transcript: str | None = None
    language_code: str
    intent: str | None = None
    provider: str | None = None
    tool_calls: list = []
    citations: list = []
    matched_products: list = []
    enquiry_id: int | None = None
    quotation_id: int | None = None
    created_at: datetime


class ConversationView(View):
    id: int
    title: str
    preferred_language: str
    customer_id: int | None = None
    status: Literal['ACTIVE', 'ARCHIVED']
    created_at: datetime
    updated_at: datetime


class ConversationDetailView(ConversationView):
    messages: list[ConversationMessageView] = []

