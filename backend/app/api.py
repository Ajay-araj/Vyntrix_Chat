from typing import Annotated, Literal

from fastapi import APIRouter, File, Form, Header, Query, Response, UploadFile
from sqlalchemy import case, select, text

from app.account_routes import router as account_router
from app.chat_routes import router as chat_router
from app.config import voice_provider
from app.customer_chat_routes import router as customer_chat_router
from app.dependencies import CurrentShop, Database, OwnerShop
from app.models import Enquiry, FollowUp, InventoryTransaction, Quotation
from app.schemas import (
    AgentChatRequest, AgentChatResponse, AliasInput, AuditView, BusinessUpdate, BusinessView, CatalogueMatches,
    CatalogueQuery, ConversationCreate, ConversationDetailView, ConversationView, CustomerInput, CustomerView,
    DashboardView, EmbeddingStatus, EnquiryCreate, EnquiryReprocess, EnquiryView, ErrorView, FollowUpCreate,
    FollowUpEdit, FollowUpView, IdentifyLanguageRequest, IdentifyLanguageResponse, InventoryEvent, InventorySummary,
    KnowledgeDocumentView, KnowledgeSearchRequest, KnowledgeSearchResponse, ManualItem, MessagePreview,
    ProductCreate, ProductEdit, ProductView, QuoteDecision, QuoteEdit, QuoteView, ResolveItem, StockAdjust,
    SttResponse, TranslateRequest, TranslateResponse, TtsRequest, TtsResponse, VoiceLanguagesResponse,
)
from app.services.accounts import business_profile, update_business
from app.services.agent import run_agent_chat
from app.services.common import DomainError, audit
from app.services.conversations import (
    append_turn,
    archive_conversation,
    create_conversation,
    get_conversation,
    list_conversations,
)
from app.services.customers import deactivate_customer, get_customer, list_customers, save_customer
from app.services.embeddings import embedding_status, rebuild_embeddings
from app.services.enquiries import add_manual_item, create_enquiry, get_enquiry, process_enquiry, remove_item, resolve_item
from app.services.inventory import (add_product_alias, adjust_stock, deactivate_product, get_product, inventory_summary, list_products,
                                    product_categories, remove_product_alias, save_product)
from app.services.pdf import PREVIEW_LABELS, prepare_pdf, render_pdf
from app.services.quotations import approve_quote, edit_quote, get_quote, make_quote, reject_quote, verify_version
from app.services.rag import (
    delete_document as delete_rag_document,
    get_document as get_rag_document,
    list_documents as list_rag_documents,
    reindex_document as reindex_rag_document,
    search_knowledge,
    upload_document as upload_rag_document,
)
from app.services.reporting import (audit_actions, create_follow_up, dashboard, follow_up_query, get_follow_up,
                                    list_audit, update_follow_up)
from app.services.retrieval import match_catalogue
from app.services.sarvam import (
    MAX_AUDIO_BYTES,
    identify_language as sarvam_identify_language,
    speech_to_text as sarvam_speech_to_text,
    supported_languages,
    text_to_speech as sarvam_text_to_speech,
    translate_text as sarvam_translate_text,
)


router = APIRouter(prefix='/api/v1', responses={
    401: {'model': ErrorView}, 403: {'model': ErrorView},
    404: {'model': ErrorView}, 409: {'model': ErrorView}, 422: {'model': ErrorView},
    429: {'model': ErrorView}, 503: {'model': ErrorView},
})
router.include_router(account_router)
router.include_router(chat_router)
router.include_router(customer_chat_router)


def paginate_rows(rows: list, response: Response, limit: int, offset: int) -> list:
    response.headers['X-Total-Count'] = str(len(rows))
    return rows[offset: offset + limit]


@router.get('/health', tags=['System'])
def health(db: Database) -> dict[str, str]:
    db.execute(text('SELECT 1'))
    return {'status': 'ok', 'database': 'postgresql'}


@router.get('/business', tags=['System'])
def business(shop: CurrentShop) -> BusinessView:
    return business_profile(shop)


@router.put('/business', tags=['System'], response_model=BusinessView)
def edit_business(shop: OwnerShop, payload: BusinessUpdate):
    record = update_business(shop, payload)
    shop.db.commit()
    return record


@router.get('/customers', tags=['Customers'], response_model=list[CustomerView])
def customers(shop: CurrentShop, response: Response, search: Annotated[str, Query(max_length=160)] = '',
              active: bool | None = None, limit: Annotated[int, Query(ge=1, le=500)] = 200,
              offset: Annotated[int, Query(ge=0)] = 0):
    return paginate_rows(list_customers(shop, search, active), response, limit, offset)


@router.post('/customers', tags=['Customers'], response_model=CustomerView, status_code=201)
def add_customer(shop: CurrentShop, payload: CustomerInput):
    customer = save_customer(shop, payload)
    shop.db.commit()
    return customer


@router.get('/customers/{customer_id}', tags=['Customers'], response_model=CustomerView)
def customer_detail(customer_id: int, shop: CurrentShop):
    return get_customer(shop, customer_id)


@router.put('/customers/{customer_id}', tags=['Customers'], response_model=CustomerView)
def update_customer(customer_id: int, shop: CurrentShop, payload: CustomerInput):
    customer = save_customer(shop, payload, customer_id)
    shop.db.commit()
    return customer


@router.delete('/customers/{customer_id}', tags=['Customers'], response_model=CustomerView)
def delete_customer(customer_id: int, shop: OwnerShop):
    customer = deactivate_customer(shop, customer_id)
    shop.db.commit()
    return customer


@router.get('/dashboard', tags=['System'], response_model=DashboardView)
def get_dashboard(shop: CurrentShop):
    return dashboard(shop)


@router.get('/enquiries', tags=['Enquiries'], response_model=list[EnquiryView])
def enquiries(shop: CurrentShop, response: Response, limit: Annotated[int, Query(ge=1, le=500)] = 200,
              offset: Annotated[int, Query(ge=0)] = 0):
    rows = list(shop.db.scalars(select(Enquiry).where(Enquiry.business_id == shop.business_id)
                                .order_by(Enquiry.created_at.desc(), Enquiry.id.desc())))
    return paginate_rows(rows, response, limit, offset)


@router.post('/enquiries', tags=['Enquiries'], response_model=EnquiryView, status_code=201)
def add_enquiry(payload: EnquiryCreate, shop: CurrentShop):
    record = create_enquiry(shop, payload)
    shop.db.commit()
    return record


@router.get('/enquiries/{enquiry_id}', tags=['Enquiries'], response_model=EnquiryView)
def enquiry(enquiry_id: int, shop: CurrentShop):
    return get_enquiry(shop, enquiry_id)


@router.post('/enquiries/{enquiry_id}/process', tags=['Enquiries'], response_model=EnquiryView)
def process(enquiry_id: int, shop: CurrentShop, payload: EnquiryReprocess | None = None):
    try:
        record = process_enquiry(shop, enquiry_id, payload.message if payload else None)
    except DomainError as error:
        if error.code == 'ai_unavailable':
            shop.db.commit()
        raise
    shop.db.commit()
    return record


@router.patch('/enquiries/{enquiry_id}/items/{item_id}', tags=['Enquiries'], response_model=EnquiryView)
def clarify(enquiry_id: int, item_id: int, payload: ResolveItem, shop: CurrentShop):
    record = resolve_item(shop, enquiry_id, item_id, payload)
    shop.db.commit()
    return record


@router.post('/enquiries/{enquiry_id}/items', tags=['Enquiries'], response_model=EnquiryView, status_code=201)
def add_item(enquiry_id: int, payload: ManualItem, shop: CurrentShop):
    record = add_manual_item(shop, enquiry_id, payload)
    shop.db.commit()
    return record


@router.delete('/enquiries/{enquiry_id}/items/{item_id}', tags=['Enquiries'], response_model=EnquiryView)
def delete_item(enquiry_id: int, item_id: int, shop: CurrentShop):
    record = remove_item(shop, enquiry_id, item_id)
    shop.db.commit()
    return record


@router.post('/enquiries/{enquiry_id}/quotation', tags=['Quotations'], response_model=QuoteView)
def draft(enquiry_id: int, shop: CurrentShop):
    record = make_quote(shop, enquiry_id)
    shop.db.commit()
    return record


@router.get('/inventory/summary', tags=['Inventory'], response_model=InventorySummary)
def get_inventory_summary(shop: CurrentShop):
    return inventory_summary(shop)


@router.get('/products', tags=['Inventory'], response_model=list[ProductView])
def products(shop: CurrentShop, response: Response, search: Annotated[str, Query(max_length=160)] = '',
             category: Annotated[str, Query(max_length=60)] = '', low: bool = False, active: bool | None = None,
             limit: Annotated[int, Query(ge=1, le=500)] = 200, offset: Annotated[int, Query(ge=0)] = 0):
    return paginate_rows(list_products(shop, search, category, low, active), response, limit, offset)


@router.get('/products/categories', tags=['Inventory'], response_model=list[str])
def categories(shop: CurrentShop):
    return product_categories(shop)


@router.post('/products/match', tags=['Inventory'], response_model=CatalogueMatches)
def match_products(shop: CurrentShop, payload: CatalogueQuery):
    candidates, selected, reason = match_catalogue(shop, payload.requested)
    return CatalogueMatches(candidates=candidates, selected_product_id=selected['product_id'] if selected else None,
                            reason=reason)


@router.get('/products/embeddings', tags=['Inventory'], response_model=EmbeddingStatus)
def index_status(shop: OwnerShop):
    return embedding_status(shop)


@router.post('/products/embeddings/rebuild', tags=['Inventory'], response_model=EmbeddingStatus)
def rebuild_index(shop: OwnerShop, limit: Annotated[int, Query(ge=1, le=12)] = 4):
    record = rebuild_embeddings(shop, limit)
    shop.db.commit()
    return record


@router.post('/products', tags=['Inventory'], response_model=ProductView, status_code=201)
def add_product(payload: ProductCreate, shop: OwnerShop):
    product = save_product(shop, payload)
    shop.db.commit()
    return product


@router.get('/products/{product_id}', tags=['Inventory'], response_model=ProductView)
def product_detail(product_id: int, shop: CurrentShop):
    return get_product(shop, product_id)


@router.put('/products/{product_id}', tags=['Inventory'], response_model=ProductView)
def update_product(product_id: int, payload: ProductEdit, shop: OwnerShop):
    product = save_product(shop, payload, product_id)
    shop.db.commit()
    return product


@router.patch('/products/{product_id}/stock', tags=['Inventory'], response_model=ProductView)
def stock(product_id: int, payload: StockAdjust, shop: OwnerShop):
    product = adjust_stock(shop, product_id, payload.on_hand, payload.note)
    shop.db.commit()
    return product


@router.delete('/products/{product_id}', tags=['Inventory'], response_model=ProductView)
def delete_product(product_id: int, shop: OwnerShop):
    product = deactivate_product(shop, product_id)
    shop.db.commit()
    return product


@router.post('/products/{product_id}/aliases', tags=['Inventory'], response_model=ProductView, status_code=201)
def add_alias(product_id: int, shop: OwnerShop, payload: AliasInput):
    product = add_product_alias(shop, product_id, payload.text)
    shop.db.commit()
    return product


@router.delete('/products/{product_id}/aliases/{alias_id}', tags=['Inventory'], response_model=ProductView)
def delete_alias(product_id: int, alias_id: int, shop: OwnerShop):
    product = remove_product_alias(shop, product_id, alias_id)
    shop.db.commit()
    return product


@router.get('/products/{product_id}/stock-history', tags=['Inventory'], response_model=list[InventoryEvent])
def stock_history(product_id: int, shop: CurrentShop):
    get_product(shop, product_id)
    return list(shop.db.scalars(select(InventoryTransaction).where(InventoryTransaction.product_id == product_id)
                                .order_by(InventoryTransaction.id.desc())))


@router.get('/quotations', tags=['Quotations'], response_model=list[QuoteView])
def quotations(shop: CurrentShop, response: Response, limit: Annotated[int, Query(ge=1, le=500)] = 200,
               offset: Annotated[int, Query(ge=0)] = 0):
    rows = list(shop.db.scalars(select(Quotation).where(Quotation.business_id == shop.business_id)
                                .order_by(Quotation.created_at.desc(), Quotation.id.desc())))
    return paginate_rows(rows, response, limit, offset)


@router.get('/quotations/{quote_id}', tags=['Quotations'], response_model=QuoteView)
def quotation(quote_id: int, shop: CurrentShop):
    return get_quote(shop, quote_id)


@router.put('/quotations/{quote_id}', tags=['Quotations'], response_model=QuoteView)
def update_quote(quote_id: int, payload: QuoteEdit, shop: CurrentShop):
    record = edit_quote(shop, quote_id, payload)
    shop.db.commit()
    return record


@router.post('/quotations/{quote_id}/approve', tags=['Quotations'], response_model=QuoteView)
def approve(quote_id: int, payload: QuoteDecision, shop: OwnerShop,
            idempotency_key: Annotated[str, Header(min_length=8, max_length=100, pattern=r'^[A-Za-z0-9_-]+$')]):
    try:
        approve_quote(shop, quote_id, payload.version, idempotency_key)
        shop.db.commit()
    except DomainError as error:
        shop.db.rollback()
        if error.record:
            audit(shop, *error.record, error.message)
            shop.db.commit()
        raise
    # The reservation transaction has committed. PDF retries never repeat inventory effects.
    shop.db.expire_all()
    record = prepare_pdf(shop, quote_id, version=payload.version)
    shop.db.commit()
    return record


@router.post('/quotations/{quote_id}/reject', tags=['Quotations'], response_model=QuoteView)
def reject(quote_id: int, payload: QuoteDecision, shop: OwnerShop):
    record = reject_quote(shop, quote_id, payload.version)
    shop.db.commit()
    return record


@router.get('/quotations/{quote_id}/pdf', tags=['Quotations'], response_class=Response,
            responses={200: {'content': {'application/pdf': {}}}})
def pdf(quote_id: int, shop: CurrentShop, preview: Literal['draft', 'rejected'] | None = None,
        version: Annotated[int | None, Query(ge=1)] = None):
    if preview:
        record = get_quote(shop, quote_id, lock=True)
        if version is not None:
            verify_version(record, version)
        expected_status = 'PENDING_APPROVAL' if preview == 'draft' else 'REJECTED'
        if record.status != expected_status:
            raise DomainError(409, 'preview_unavailable', 'The quotation status changed. Refresh before downloading.')
        try:
            content = render_pdf(record, shop.business, preview_label=PREVIEW_LABELS[expected_status])
        except Exception:
            raise DomainError(503, 'pdf_unavailable', 'PDF rendering failed. Try downloading again.') from None
        suffix = f'-{preview}'
    else:
        record = prepare_pdf(shop, quote_id, version=version)
        if version is not None:
            verify_version(record, version)
        content = record.pdf
        shop.db.commit()
        if not content:
            raise DomainError(503, 'pdf_unavailable', 'PDF rendering failed. Try downloading again.')
        suffix = ''
    filename = f'{record.number}-r{record.version}{suffix}.pdf'
    return Response(content, media_type='application/pdf',
                    headers={'Content-Disposition': f'attachment; filename="{filename}"',
                             'Cache-Control': 'no-store'})


@router.get('/follow-ups', tags=['Follow-ups'], response_model=list[FollowUpView])
def follow_ups(shop: CurrentShop, response: Response, limit: Annotated[int, Query(ge=1, le=500)] = 200,
               offset: Annotated[int, Query(ge=0)] = 0):
    pending_first = case((FollowUp.status == 'PENDING', 0), else_=1)
    rows = list(shop.db.scalars(follow_up_query(shop).order_by(pending_first, FollowUp.due_date, FollowUp.id.desc())))
    return paginate_rows(rows, response, limit, offset)


@router.post('/follow-ups', tags=['Follow-ups'], response_model=FollowUpView, status_code=201)
def add_follow_up(shop: CurrentShop, payload: FollowUpCreate):
    record = create_follow_up(shop, payload)
    shop.db.commit()
    return record


@router.get('/follow-ups/{follow_id}', tags=['Follow-ups'], response_model=FollowUpView)
def follow_up_detail(follow_id: int, shop: CurrentShop):
    return get_follow_up(shop, follow_id)


@router.patch('/follow-ups/{follow_id}', tags=['Follow-ups'], response_model=FollowUpView)
def edit_follow_up(follow_id: int, payload: FollowUpEdit, shop: CurrentShop):
    record = update_follow_up(shop, follow_id, payload)
    shop.db.commit()
    return record


@router.get('/follow-ups/{follow_id}/preview', tags=['Follow-ups'])
def preview(follow_id: int, shop: CurrentShop) -> MessagePreview:
    record = get_follow_up(shop, follow_id)
    subject = f'quotation {record.quote_number}' if record.quote_number else record.title
    return MessagePreview(message=f'Hello {record.customer_name}, this is {shop.business.name} following up on '
                                  f'{subject}. Please let us know if you would like to discuss it.')


@router.get('/audit', tags=['Activity'], response_model=list[AuditView])
def audit_log(shop: CurrentShop, limit: Annotated[int, Query(ge=1, le=200)] = 100,
              action: Annotated[str | None, Query(max_length=48)] = None,
              offset: Annotated[int, Query(ge=0)] = 0):
    return list_audit(shop, limit, action, offset=offset)


@router.get('/audit/actions', tags=['Activity'], response_model=list[str])
def list_audit_actions(shop: CurrentShop):
    return audit_actions(shop)


@router.get('/voice/languages', tags=['Voice & Chat'], response_model=VoiceLanguagesResponse)
def voice_languages(_shop: CurrentShop):
    return VoiceLanguagesResponse(voice_provider=voice_provider(), languages=supported_languages())


@router.post('/voice/stt', tags=['Voice & Chat'], response_model=SttResponse)
def voice_stt(
    _shop: CurrentShop,
    file: UploadFile = File(...),
    language_code: Annotated[str, Form()] = 'unknown',
    mode: Annotated[str, Form()] = 'transcribe',
):
    audio_bytes = file.file.read(MAX_AUDIO_BYTES + 1)
    return sarvam_speech_to_text(
        audio_bytes,
        filename=file.filename or 'recording.webm',
        content_type=file.content_type or 'audio/webm',
        language_code=language_code,
        mode=mode,
    )


@router.post('/voice/tts', tags=['Voice & Chat'], response_model=TtsResponse)
def voice_tts(_shop: CurrentShop, payload: TtsRequest):
    return sarvam_text_to_speech(
        payload.text,
        language_code=payload.language_code,
        speaker=payload.speaker,
        pace=payload.pace,
        output_audio_codec=payload.output_audio_codec,
    )


@router.post('/voice/translate', tags=['Voice & Chat'], response_model=TranslateResponse)
def voice_translate(_shop: CurrentShop, payload: TranslateRequest):
    return sarvam_translate_text(
        payload.text,
        target_language_code=payload.target_language_code,
        source_language_code=payload.source_language_code,
    )


@router.post('/voice/identify', tags=['Voice & Chat'], response_model=IdentifyLanguageResponse)
def voice_identify(_shop: CurrentShop, payload: IdentifyLanguageRequest):
    return sarvam_identify_language(payload.text)


@router.get('/conversations', tags=['Voice & Chat'], response_model=list[ConversationView])
def conversations(shop: CurrentShop, response: Response, limit: Annotated[int, Query(ge=1, le=200)] = 50,
                  offset: Annotated[int, Query(ge=0)] = 0):
    rows, total = list_conversations(shop, limit=limit, offset=offset)
    response.headers['X-Total-Count'] = str(total)
    return rows


@router.post('/conversations', tags=['Voice & Chat'], response_model=ConversationDetailView, status_code=201)
def new_conversation(shop: CurrentShop, payload: ConversationCreate):
    record = create_conversation(
        shop,
        title=payload.title,
        preferred_language=payload.preferred_language,
        customer_id=payload.customer_id,
    )
    shop.db.commit()
    return get_conversation(shop, record.id)


@router.get('/conversations/{conversation_id}', tags=['Voice & Chat'], response_model=ConversationDetailView)
def conversation_detail(conversation_id: int, shop: CurrentShop):
    return get_conversation(shop, conversation_id)


@router.delete('/conversations/{conversation_id}', tags=['Voice & Chat'], response_model=ConversationView)
def remove_conversation(conversation_id: int, shop: CurrentShop):
    record = archive_conversation(shop, conversation_id)
    shop.db.commit()
    return record


@router.post('/chat', tags=['Voice & Chat'], response_model=AgentChatResponse)
def agent_chat(shop: CurrentShop, payload: AgentChatRequest):
    conversation = get_conversation(shop, payload.conversation_id) if payload.conversation_id else None
    history = (
        [{'role': msg.role, 'text': msg.content} for msg in conversation.messages[-8:]]
        if conversation
        else [turn.model_dump() for turn in payload.history]
    )
    result = run_agent_chat(
        shop,
        message=payload.message,
        preferred_language=payload.preferred_language,
        history=history,
        customer_id=payload.customer_id or (conversation.customer_id if conversation else None),
        customer_name=payload.customer_name,
        contact=payload.contact,
        create_enquiry_flag=payload.create_enquiry,
    )
    if conversation is not None:
        append_turn(
            shop,
            conversation,
            user_text=payload.message,
            raw_transcript=payload.raw_transcript,
            language_code=result['language_code'],
            result=result,
        )
        result['conversation_id'] = conversation.id
    shop.db.commit()
    if payload.speak_response:
        try:
            tts = sarvam_text_to_speech(result['reply'], language_code=result['language_code'])
            result['audio_base64'] = tts['audio_base64']
            result['audio_mime_type'] = tts['mime_type']
            result['tts_model'] = tts['model']
            result['tts_speaker'] = tts['speaker']
        except DomainError as error:
            result['tts_error'] = error.message
    return result


@router.get('/knowledge/documents', tags=['Knowledge RAG'], response_model=list[KnowledgeDocumentView])
def knowledge_documents(shop: CurrentShop, response: Response,
                        category: Annotated[str, Query(max_length=60)] = '',
                        limit: Annotated[int, Query(ge=1, le=200)] = 100,
                        offset: Annotated[int, Query(ge=0)] = 0):
    rows, total = list_rag_documents(shop, category=category, limit=limit, offset=offset)
    response.headers['X-Total-Count'] = str(total)
    return rows


@router.post('/knowledge/documents', tags=['Knowledge RAG'], response_model=KnowledgeDocumentView, status_code=201)
def upload_knowledge_document(
    shop: OwnerShop,
    file: UploadFile = File(...),
    title: Annotated[str, Form(max_length=160)] = '',
    category: Annotated[str, Form(max_length=60)] = 'general',
):
    raw_bytes = file.file.read()
    doc = upload_rag_document(
        shop,
        raw_bytes=raw_bytes,
        filename=file.filename or 'document.txt',
        mime_type=file.content_type or 'application/octet-stream',
        title=title or (file.filename or 'Untitled document'),
        category=category,
    )
    shop.db.commit()
    return doc


@router.get('/knowledge/documents/{document_id}', tags=['Knowledge RAG'], response_model=KnowledgeDocumentView)
def knowledge_document_detail(document_id: int, shop: CurrentShop):
    return get_rag_document(shop, document_id)


@router.post('/knowledge/documents/{document_id}/reindex', tags=['Knowledge RAG'], response_model=KnowledgeDocumentView)
def reindex_knowledge_document(document_id: int, shop: OwnerShop):
    doc = reindex_rag_document(shop, document_id)
    shop.db.commit()
    return doc


@router.delete('/knowledge/documents/{document_id}', tags=['Knowledge RAG'], response_model=KnowledgeDocumentView)
def delete_knowledge_document(document_id: int, shop: OwnerShop):
    doc = delete_rag_document(shop, document_id)
    shop.db.commit()
    return doc


@router.post('/knowledge/search', tags=['Knowledge RAG'], response_model=KnowledgeSearchResponse)
def search_knowledge_documents(shop: CurrentShop, payload: KnowledgeSearchRequest):
    return KnowledgeSearchResponse(
        results=search_knowledge(shop, payload.query, category=payload.category, top_k=payload.top_k)
    )

