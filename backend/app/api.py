from typing import Annotated

from fastapi import APIRouter, Header, Query, Response
from sqlalchemy import select, text

from app.account_routes import router as account_router
from app.dependencies import CurrentShop, Database, OwnerShop
from app.models import Enquiry, FollowUp, InventoryTransaction, Quotation
from app.schemas import (
    AliasInput, AuditView, BusinessUpdate, BusinessView, CatalogueMatches, CatalogueQuery, CustomerInput,
    CustomerView, DashboardView, EmbeddingStatus,
    EnquiryCreate, EnquiryReprocess, EnquiryView, ErrorView, FollowUpCreate, FollowUpEdit, FollowUpView,
    InventoryEvent, ManualItem, MessagePreview, ProductCreate, ProductEdit, ProductView, QuoteDecision,
    QuoteEdit, QuoteView, ResolveItem, StockAdjust,
)
from app.services.accounts import business_profile, update_business
from app.services.common import DomainError, audit
from app.services.customers import deactivate_customer, get_customer, list_customers, save_customer
from app.services.embeddings import embedding_status, rebuild_embeddings
from app.services.enquiries import add_manual_item, create_enquiry, get_enquiry, process_enquiry, remove_item, resolve_item
from app.services.inventory import (add_product_alias, adjust_stock, deactivate_product, get_product, list_products,
                                    product_categories, remove_product_alias, save_product)
from app.services.pdf import prepare_pdf
from app.services.quotations import approve_quote, edit_quote, get_quote, make_quote, reject_quote
from app.services.reporting import (audit_actions, create_follow_up, dashboard, follow_up_query, get_follow_up,
                                    list_audit, update_follow_up)
from app.services.retrieval import match_catalogue


router = APIRouter(prefix='/api/v1', responses={
    401: {'model': ErrorView}, 403: {'model': ErrorView},
    404: {'model': ErrorView}, 409: {'model': ErrorView}, 422: {'model': ErrorView},
    503: {'model': ErrorView},
})
router.include_router(account_router)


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
def customers(shop: CurrentShop, search: Annotated[str, Query(max_length=160)] = '', active: bool | None = None):
    return list_customers(shop, search, active)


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
def enquiries(shop: CurrentShop):
    return list(shop.db.scalars(select(Enquiry).where(Enquiry.business_id == shop.business_id)
                                .order_by(Enquiry.created_at.desc(), Enquiry.id.desc())))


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


@router.get('/products', tags=['Inventory'], response_model=list[ProductView])
def products(shop: CurrentShop, search: Annotated[str, Query(max_length=160)] = '',
             category: Annotated[str, Query(max_length=60)] = '', low: bool = False, active: bool | None = None):
    return list_products(shop, search, category, low, active)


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
def quotations(shop: CurrentShop):
    return list(shop.db.scalars(select(Quotation).where(Quotation.business_id == shop.business_id)
                                .order_by(Quotation.created_at.desc(), Quotation.id.desc())))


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
def pdf(quote_id: int, shop: CurrentShop):
    record = prepare_pdf(shop, quote_id)
    shop.db.commit()
    if not record.pdf:
        raise DomainError(503, 'pdf_unavailable', 'PDF rendering failed. Try downloading again.')
    return Response(record.pdf, media_type='application/pdf',
                    headers={'Content-Disposition': f'attachment; filename="{record.number}-r{record.version}.pdf"',
                             'Cache-Control': 'no-store'})


@router.get('/follow-ups', tags=['Follow-ups'], response_model=list[FollowUpView])
def follow_ups(shop: CurrentShop):
    return list(shop.db.scalars(follow_up_query(shop).order_by(FollowUp.due_date, FollowUp.id.desc())))


@router.post('/follow-ups', tags=['Follow-ups'], response_model=FollowUpView, status_code=201)
def add_follow_up(shop: CurrentShop, payload: FollowUpCreate):
    record = create_follow_up(shop, payload)
    shop.db.commit()
    return record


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
              action: Annotated[str | None, Query(max_length=48)] = None):
    return list_audit(shop, limit, action)


@router.get('/audit/actions', tags=['Activity'], response_model=list[str])
def list_audit_actions(shop: CurrentShop):
    return audit_actions(shop)

