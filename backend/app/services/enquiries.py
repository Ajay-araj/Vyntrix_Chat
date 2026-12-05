from decimal import Decimal
from time import perf_counter

from sqlalchemy import select
from app.models import Customer, Enquiry, EnquiryItem, ProductAlias
from app.schemas import EnquiryCreate, ManualItem, ResolveItem
from app.services.common import DomainError, Shop, audit, get_product
from app.services.customers import get_customer
from app.services.embeddings import invalidate_embedding, semantic_scores
from app.services.extraction import extract_enquiry
from app.services.matching import normalize, product_qualifiers
from app.services.retrieval import retrieve_catalogue


def get_enquiry(shop: Shop, enquiry_id: int, *, lock=False) -> Enquiry:
    query = select(Enquiry).where(Enquiry.id == enquiry_id, Enquiry.business_id == shop.business_id)
    enquiry = shop.db.scalar(query.with_for_update() if lock else query)
    if enquiry is None:
        raise DomainError(404, 'enquiry_not_found', 'This enquiry could not be found.')
    return enquiry


def create_enquiry(shop: Shop, payload: EnquiryCreate) -> Enquiry:
    customer = (get_customer(shop, payload.customer_id, active=True) if payload.customer_id else
                Customer(business_id=shop.business_id, name=payload.customer_name, contact=payload.contact))
    enquiry = Enquiry(
        business_id=shop.business_id,
        customer=customer,
        message=payload.message,
    )
    shop.db.add(enquiry)
    shop.db.flush()
    audit(shop, 'ENQUIRY_RECEIVED', 'enquiry', enquiry.id, f'Enquiry from {customer.name}.')
    return enquiry


def update_state(shop: Shop, enquiry: Enquiry):
    if not enquiry.items:
        enquiry.state = 'RECEIVED'
        enquiry.analysis_summary = None
        return
    pending = [item for item in enquiry.items if item.product_id is None or item.quantity is None]
    if pending:
        enquiry.state = 'NEEDS_CLARIFICATION'
        audit(shop, 'CLARIFICATION_REQUESTED', 'enquiry', enquiry.id,
              f'{len(pending)} requested item(s) need product or quantity confirmation.', system=True)
    else:
        enquiry.state = 'MATCHED'
    if enquiry.analysis_source in {'gemini', 'groq', 'openai', 'ollama'}:
        requested = len(enquiry.items)
        enquiry.analysis_summary = (
            f'{requested - len(pending)} of {requested} requested lines have a catalogue match and quantity. '
            + (f'Review the {len(pending)} remaining lines to draft a quotation.' if pending else
               'Review the matched items below before drafting a quotation.')
        )


def process_enquiry(shop: Shop, enquiry_id: int, message: str | None = None, *, provider: str | None = None) -> Enquiry:
    enquiry = get_enquiry(shop, enquiry_id, lock=True)
    if enquiry.quotation is not None:
        raise DomainError(409, 'quote_exists', 'A quotation already exists. Edit the quotation to update its items.')
    if enquiry.state != 'RECEIVED':
        audit(shop, 'PROCESSING_RETRIED', 'enquiry', enquiry.id, 'Enquiry processing was run again.')
    reviewed_message = enquiry.reviewed_message if message is None else (
        message if message != enquiry.message else None
    )
    started = perf_counter()
    source = reviewed_message or enquiry.message
    try:
        result = extract_enquiry(source, shop.business.preferred_language, provider=provider)
    except DomainError as error:
        if not enquiry.items:
            enquiry.state = 'FAILED'
            enquiry.reviewed_message = reviewed_message
            enquiry.language = 'unknown'
            enquiry.analysis_source = None
            enquiry.analysis_summary = None
            enquiry.processing_ms = None
        enquiry.processing_error = error.message
        audit(shop, 'PROCESSING_FAILED', 'enquiry', enquiry.id, error.message, system=True)
        raise
    items = result.items
    if not items or len(items) > 30:
        if not enquiry.items:
            enquiry.state = 'FAILED'
            enquiry.reviewed_message = reviewed_message
            enquiry.language = result.language
            enquiry.analysis_source = result.source
            enquiry.analysis_summary = None
            enquiry.processing_ms = max(1, round((perf_counter() - started) * 1000))
        enquiry.processing_error = 'No usable product lines were extracted. Review the message or add catalogue items manually.'
        audit(shop, 'PROCESSING_FAILED', 'enquiry', enquiry.id, enquiry.processing_error, system=True)
        return enquiry

    enquiry.items.clear()
    enquiry.reviewed_message = reviewed_message
    enquiry.language = result.language
    enquiry.analysis_source = result.source
    enquiry.analysis_summary = None
    enquiry.processing_error = None
    retrieval_notice = None
    try:
        requests = list(dict.fromkeys(item.requested for item in items)) if result.source != 'mock' else []
        vectors = semantic_scores(shop, requests)
    except DomainError as error:
        vectors = {}
        retrieval_notice = error.message
        audit(shop, 'SEMANTIC_SEARCH_UNAVAILABLE', 'enquiry', enquiry.id, retrieval_notice, system=True)
    source_words = set(normalize(source).split())
    captured_qualifiers = set().union(*(product_qualifiers(item.requested) for item in items))
    omitted_qualifiers = product_qualifiers(source) - captured_qualifiers
    audit(shop, 'EXTRACTION_COMPLETED', 'enquiry', enquiry.id,
          f'Extracted {len(items)} requested item(s) using {result.source}.', system=True)
    for parsed in items:
        candidates, match, reason = retrieve_catalogue(shop, parsed.requested, vectors.get(parsed.requested, {}))
        if match and parsed.unit:
            catalogue_unit = get_product(shop, match['product_id']).unit
            if catalogue_unit != parsed.unit:
                reason = f'Request uses {parsed.unit}; catalogue sells by {catalogue_unit}. Confirm the product and quantity.'
                match = None
        if match and omitted_qualifiers:
            reason = 'The extraction omitted a size or rating from the customer message. Confirm the product and quantity.'
            match = None
        if match and result.source != 'mock' and not set(normalize(parsed.requested).split()) <= source_words:
            reason = 'The suggested product wording differs from the customer’s message. Confirm the intended item.'
            match = None
        entry = EnquiryItem(requested=parsed.requested, quantity=parsed.quantity, candidates=candidates,
                           reason=reason if parsed.quantity else f'{reason} Confirm the quantity.')
        if match:
            entry.product_id = match['product_id']
            entry.method = match['method']
            entry.confidence = Decimal(str(match['confidence']))
            audit(shop, 'PRODUCT_MATCHED', 'enquiry', enquiry.id,
                  f'{parsed.requested} matched {match["sku"]} via {entry.method}.', system=True)
        enquiry.items.append(entry)
    update_state(shop, enquiry)
    if retrieval_notice:
        enquiry.analysis_summary = f'{enquiry.analysis_summary} {retrieval_notice}'
    enquiry.processing_ms = max(1, round((perf_counter() - started) * 1000))
    shop.db.flush()
    return enquiry


def resolve_item(shop: Shop, enquiry_id: int, item_id: int, payload: ResolveItem) -> Enquiry:
    enquiry = get_enquiry(shop, enquiry_id, lock=True)
    if enquiry.quotation is not None:
        raise DomainError(409, 'quote_exists', 'A quotation already exists. Edit the quotation to update its items.')
    item = next((item for item in enquiry.items if item.id == item_id), None)
    if item is None:
        raise DomainError(404, 'enquiry_item_not_found', 'This requested item could not be found.')
    product = get_product(shop, payload.product_id, lock=True, active=True)
    changed_product = item.product_id != product.id
    item.product = product
    item.quantity = payload.quantity
    item.method = 'owner'
    item.confidence = None
    item.reason = 'Product and quantity verified by the owner.'
    alias_saved = False
    normalized = normalize(item.requested)
    if changed_product and payload.remember_alias and shop.actor.role == 'owner' and normalized and item.requested != 'Unspecified product':
        if normalized != product.normalized_name and all(alias.normalized != normalized for alias in product.aliases):
            product.aliases.append(ProductAlias(text=item.requested, normalized=normalized, language=enquiry.language,
                                                source='owner'))
            invalidate_embedding(shop, product.id)
            alias_saved = True
    shop.db.flush()
    audit(shop, 'PRODUCT_MATCH_CORRECTED', 'enquiry', enquiry.id,
          f'Owner selected {product.sku}, quantity {item.quantity}.' + (' Saved the wording as a product alias.' if alias_saved else ''))
    update_state(shop, enquiry)
    return enquiry


def add_manual_item(shop: Shop, enquiry_id: int, payload: ManualItem) -> Enquiry:
    enquiry = get_enquiry(shop, enquiry_id, lock=True)
    if enquiry.quotation is not None:
        raise DomainError(409, 'quote_exists', 'A quotation already exists. Edit the quotation to update its items.')
    if len(enquiry.items) >= 30:
        raise DomainError(422, 'item_limit', 'An enquiry can contain up to 30 requested items.')
    product = get_product(shop, payload.product_id, lock=True, active=True)
    enquiry.items.append(EnquiryItem(requested=product.name, quantity=payload.quantity, product=product,
                                     method='owner', reason='Product and quantity entered by the owner.', candidates=[]))
    enquiry.processing_error = None
    shop.db.flush()
    audit(shop, 'PRODUCT_ADDED_MANUALLY', 'enquiry', enquiry.id,
          f'Owner added {product.sku}, quantity {payload.quantity}.')
    update_state(shop, enquiry)
    return enquiry


def remove_item(shop: Shop, enquiry_id: int, item_id: int) -> Enquiry:
    enquiry = get_enquiry(shop, enquiry_id, lock=True)
    if enquiry.quotation is not None:
        raise DomainError(409, 'quote_exists', 'A quotation already exists. Edit the quotation to update its items.')
    item = next((entry for entry in enquiry.items if entry.id == item_id), None)
    if item is None:
        raise DomainError(404, 'enquiry_item_not_found', 'This requested item could not be found.')
    enquiry.items.remove(item)
    audit(shop, 'ENQUIRY_ITEM_REMOVED', 'enquiry', enquiry.id, f'Owner removed the extracted item {item.requested}.')
    update_state(shop, enquiry)
    return enquiry

