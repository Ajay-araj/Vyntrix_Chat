import json
import logging
import re
from typing import Any, TypedDict

import httpx
from langgraph.graph import END, START, StateGraph
from sqlalchemy import select

from app.config import analysis_provider, gemini_api_key, gemini_model, groq_api_key, groq_model
from app.models import Quotation
from app.schemas import EnquiryCreate, ManualItem
from app.services.common import DomainError, Shop, get_product
from app.services.customers import list_customers
from app.services.enquiries import add_manual_item, create_enquiry, get_enquiry, process_enquiry
from app.services.inventory import list_products, product_categories
from app.services.matching import extract_items, normalize
from app.services.quotations import get_quote, make_quote
from app.services.rag import has_active_documents, search_knowledge
from app.services.retrieval import match_catalogue
from app.services.sarvam import LANGUAGE_BY_CODE, normalize_bcp47


MAX_TOOL_TURNS = 6
MAX_UNHELPFUL_KNOWLEDGE_SEARCHES = 2
logger = logging.getLogger('uvicorn.error')
_KNOWLEDGE_STOPWORDS = frozenset({
    'a', 'an', 'the', 'is', 'are', 'was', 'were', 'do', 'does', 'did', 'you', 'your', 'our', 'we', 'i',
    'for', 'of', 'to', 'in', 'on', 'at', 'by', 'with', 'from', 'and', 'or', 'if', 'any', 'what', 'which',
    'how', 'when', 'where', 'about', 'please', 'tell', 'me', 'policy', 'policies', 'terms', 'rules',
})


def _knowledge_tokens(query: str) -> frozenset[str]:
    tokens = frozenset(normalize(query).split())
    meaningful = tokens - _KNOWLEDGE_STOPWORDS
    return meaningful or tokens

AGENT_TOOLS = [
    {
        'functionDeclarations': [
            {
                'name': 'search_catalogue',
                'description': (
                    'Search the business product catalogue using Agentic RAG (exact SKU/name, aliases, '
                    'PostgreSQL trigram fuzzy matching, and semantic vector similarity). '
                    'Always use this before stating any product name, SKU, price, unit, or stock.'
                ),
                'parameters': {
                    'type': 'OBJECT',
                    'properties': {
                        'query': {'type': 'STRING', 'description': 'Product name, SKU, or customer wording to match.'},
                        'category': {'type': 'STRING', 'description': 'Optional category filter.'},
                    },
                    'required': ['query'],
                },
            },
            {
                'name': 'search_knowledge',
                'description': (
                    'Search uploaded business knowledge documents (policies, manuals, product specifications, '
                    'delivery rules, bulk discounts, FAQs) via RAG.'
                ),
                'parameters': {
                    'type': 'OBJECT',
                    'properties': {
                        'query': {'type': 'STRING', 'description': 'Question or keywords to search in business documents.'},
                        'category': {'type': 'STRING', 'description': 'Optional document category: policy, manual, catalogue_spec, faq, general.'},
                    },
                    'required': ['query'],
                },
            },
            {
                'name': 'check_inventory',
                'description': (
                    'Look up live PostgreSQL inventory levels (on_hand, reserved, available, min_stock) '
                    'and prices for products by SKU, product IDs, or low-stock status.'
                ),
                'parameters': {
                    'type': 'OBJECT',
                    'properties': {
                        'sku': {'type': 'STRING', 'description': 'Optional product SKU.'},
                        'product_ids': {
                            'type': 'ARRAY',
                            'items': {'type': 'INTEGER'},
                            'description': 'Optional list of product IDs.',
                        },
                        'low_stock_only': {'type': 'BOOLEAN', 'description': 'True to list only low-stock products.'},
                    },
                },
            },
            {
                'name': 'list_product_categories',
                'description': 'List all product categories currently in this business catalogue.',
                'parameters': {'type': 'OBJECT', 'properties': {}},
            },
            {
                'name': 'lookup_customer',
                'description': 'Search existing active customers by name, phone, or email.',
                'parameters': {
                    'type': 'OBJECT',
                    'properties': {
                        'query': {'type': 'STRING', 'description': 'Customer name, phone, or email snippet.'},
                    },
                    'required': ['query'],
                },
            },
            {
                'name': 'create_enquiry_and_match',
                'description': (
                    'Save a formal customer enquiry in PostgreSQL and attach matched catalogue items. '
                    'Pass confirmed `items` ([{product_id, quantity}]) whenever you have already verified exact '
                    'product_id(s) via search_catalogue/check_inventory. Pass `enquiry_id` to update an existing '
                    'enquiry instead of creating a duplicate.'
                ),
                'parameters': {
                    'type': 'OBJECT',
                    'properties': {
                        'message': {'type': 'STRING', 'description': 'Customer enquiry text with items and quantities.'},
                        'enquiry_id': {'type': 'INTEGER', 'description': 'Optional existing enquiry ID to update instead of creating a new one.'},
                        'items': {
                            'type': 'ARRAY',
                            'description': 'Optional verified catalogue items with confirmed product_id and integer quantity.',
                            'items': {
                                'type': 'OBJECT',
                                'properties': {
                                    'product_id': {'type': 'INTEGER', 'description': 'Verified catalogue product ID.'},
                                    'quantity': {'type': 'INTEGER', 'description': 'Positive integer quantity.'},
                                },
                                'required': ['product_id', 'quantity'],
                            },
                        },
                        'customer_id': {'type': 'INTEGER', 'description': 'Existing customer ID if known.'},
                        'customer_name': {'type': 'STRING', 'description': 'Customer name if creating or walk-in.'},
                        'contact': {'type': 'STRING', 'description': 'Optional customer phone or email.'},
                    },
                    'required': ['message'],
                },
            },
            {
                'name': 'draft_quotation_from_enquiry',
                'description': (
                    'Create a draft quotation (PENDING_APPROVAL) in PostgreSQL from a MATCHED enquiry. '
                    'Server computes exact totals, discounts, and taxes.'
                ),
                'parameters': {
                    'type': 'OBJECT',
                    'properties': {
                        'enquiry_id': {'type': 'INTEGER', 'description': 'ID of a MATCHED enquiry.'},
                    },
                    'required': ['enquiry_id'],
                },
            },
            {
                'name': 'get_quotation_status',
                'description': 'Check the status, totals, validity, and line items of an existing quotation.',
                'parameters': {
                    'type': 'OBJECT',
                    'properties': {
                        'quotation_id': {'type': 'INTEGER', 'description': 'Quotation database ID.'},
                        'quote_number': {'type': 'STRING', 'description': 'Quotation reference such as VQ-00001.'},
                    },
                },
            },
        ]
    }
]


def _product_snapshot(product, *, confidence: float | None = None, method: str | None = None, reason: str | None = None) -> dict:
    return {
        'product_id': product.id,
        'sku': product.sku,
        'name': product.name,
        'category': product.category,
        'unit': product.unit,
        'unit_price': str(product.unit_price),
        'tax_percent': str(product.tax_percent),
        'on_hand': product.on_hand,
        'reserved': product.reserved,
        'available': product.available,
        'active': product.active,
        'confidence': confidence,
        'method': method,
        'reason': reason,
    }


def _enquiry_snapshot(enquiry) -> dict:
    return {
        'id': enquiry.id,
        'reference': enquiry.reference,
        'state': enquiry.state,
        'language': enquiry.language,
        'customer_name': enquiry.customer.name,
        'items': [
            {
                'id': item.id,
                'requested': item.requested,
                'quantity': item.quantity,
                'product_id': item.product_id,
                'product_name': item.product.name if item.product else None,
                'sku': item.product.sku if item.product else None,
                'available': item.product.available if item.product else None,
                'unit_price': str(item.product.unit_price) if item.product else None,
                'method': item.method,
                'reason': item.reason,
                'candidates': item.candidates[:4],
            }
            for item in enquiry.items
        ],
    }


def _quote_snapshot(quote) -> dict:
    return {
        'id': quote.id,
        'number': quote.number,
        'status': quote.status,
        'version': quote.version,
        'currency': quote.currency,
        'customer_name': quote.customer_name,
        'subtotal': str(quote.subtotal),
        'discount': str(quote.discount),
        'tax': str(quote.tax),
        'total': str(quote.total),
        'valid_until': quote.valid_until.isoformat(),
        'items': [
            {
                'product_id': line.product_id,
                'sku': line.sku,
                'name': line.name,
                'unit': line.unit,
                'quantity': line.quantity,
                'unit_price': str(line.unit_price),
                'tax_percent': str(line.tax_percent),
                'total': str(line.total),
            }
            for line in quote.items
        ],
    }


class AgentToolbox:
    def __init__(self, shop: Shop):
        self.shop = shop
        self.matched_products: dict[int, dict] = {}
        self.citations: list[dict] = []
        self._citation_keys: set[tuple[int, int]] = set()
        self.latest_enquiry: dict | None = None
        self.latest_quotation: dict | None = None
        self.tool_calls: list[dict] = []
        self._knowledge_base_empty: bool | None = None
        self._knowledge_attempts: list[dict[str, Any]] = []
        self._unhelpful_knowledge_calls = 0

    def _remember_product(self, snapshot: dict):
        pid = snapshot['product_id']
        existing = self.matched_products.get(pid)
        if existing is None or (snapshot.get('confidence') or 0) > (existing.get('confidence') or 0):
            self.matched_products[pid] = snapshot

    def _remember_citation(self, hit: dict):
        key = (hit['document_id'], hit['chunk_index'])
        if key not in self._citation_keys:
            self._citation_keys.add(key)
            self.citations.append({
                'document_id': hit['document_id'],
                'title': hit['title'],
                'category': hit['category'],
                'chunk_index': hit['chunk_index'],
                'score': hit['score'],
                'excerpt': hit['excerpt'],
            })

    def _knowledge_empty(self) -> bool:
        if self._knowledge_base_empty is not None:
            return self._knowledge_base_empty
        if not hasattr(self.shop.db, 'scalar'):
            self._knowledge_base_empty = False
            return False
        self._knowledge_base_empty = not has_active_documents(self.shop)
        return self._knowledge_base_empty

    def _knowledge_retry_block(self, query: str, category: str | None) -> dict[str, Any] | None:
        if self._knowledge_empty():
            return {
                'results': [],
                'knowledge_base_empty': True,
                'stop_retrying': True,
                'message': (
                    'No business knowledge documents are uploaded for this business. '
                    'Do not call search_knowledge again. Answer any verified catalogue/inventory items you found, '
                    'and clearly inform the customer that no policy or knowledge documents are uploaded.'
                ),
            }
        if not self._knowledge_attempts:
            return None

        tokens = _knowledge_tokens(query)
        for prev in self._knowledge_attempts:
            same_context = prev['category'] == category
            if same_context and (tokens == prev['tokens'] or tokens <= prev['tokens']):
                return {
                    'results': [],
                    'duplicate_search': True,
                    'stop_retrying': True,
                    'message': (
                        'You already searched the knowledge base for this topic without finding additional useful excerpts. '
                        'Only call search_knowledge again if you search a genuinely different topic or category; otherwise '
                        'inform the customer clearly that the uploaded business documents do not contain this information.'
                    ),
                }

        if self._unhelpful_knowledge_calls >= MAX_UNHELPFUL_KNOWLEDGE_SEARCHES:
            prior_union = frozenset().union(*(attempt['tokens'] for attempt in self._knowledge_attempts))
            has_new_topic = bool(tokens - prior_union) and all(
                attempt['category'] != category
                or (len(tokens & attempt['tokens']) / max(1, len(tokens | attempt['tokens']))) < 0.35
                for attempt in self._knowledge_attempts
            )
            if not has_new_topic or self._unhelpful_knowledge_calls >= MAX_UNHELPFUL_KNOWLEDGE_SEARCHES + 1:
                return {
                    'results': [],
                    'stop_retrying': True,
                    'message': (
                        'Repeated knowledge searches did not find relevant business document excerpts. '
                        'Stop calling search_knowledge and clearly inform the customer that the business '
                        'knowledge base does not contain the requested information.'
                    ),
                }
        return None

    def _run_knowledge_search(self, query: str, category: str | None) -> dict[str, Any]:
        if not query:
            return {'results': [], 'message': 'Provide keywords to search business documents.'}
        blocked = self._knowledge_retry_block(query, category)
        if blocked is not None:
            return blocked

        hits = search_knowledge(self.shop, query, category=category, top_k=5)
        new_hits = [hit for hit in hits if (hit['document_id'], hit['chunk_index']) not in self._citation_keys]
        for hit in hits:
            self._remember_citation(hit)

        tokens = _knowledge_tokens(query)
        helpful = bool(new_hits)
        self._knowledge_attempts.append({'tokens': tokens, 'category': category, 'helpful': helpful})
        if not helpful:
            self._unhelpful_knowledge_calls += 1

        payload: dict[str, Any] = {
            'results': [
                {
                    'document_id': hit['document_id'],
                    'title': hit['title'],
                    'category': hit['category'],
                    'score': hit['score'],
                    'content': hit['content'],
                }
                for hit in hits
            ]
        }
        if not hits:
            payload['stop_retrying'] = self._unhelpful_knowledge_calls >= MAX_UNHELPFUL_KNOWLEDGE_SEARCHES
            payload['message'] = (
                'No uploaded business documents matched this query. Do not retry with simple synonyms; '
                'only search again if there is a genuinely new topic or category, otherwise inform the customer '
                'clearly that the knowledge base does not contain this information.'
            )
        elif not new_hits:
            payload['stop_retrying'] = self._unhelpful_knowledge_calls >= MAX_UNHELPFUL_KNOWLEDGE_SEARCHES
            payload['message'] = (
                'This search only returned document excerpts already retrieved earlier. '
                'If they do not answer the question, do not retry; tell the customer clearly that the '
                'uploaded business documents do not cover this detail.'
            )
        return payload

    def _parse_confirmed_items(self, raw_items: Any) -> list[ManualItem]:
        if not isinstance(raw_items, list) or not raw_items:
            return []
        parsed: list[ManualItem] = []
        for entry in raw_items[:30]:
            if not isinstance(entry, dict):
                raise DomainError(422, 'invalid_input', 'Each confirmed item must include product_id and quantity.')
            try:
                pid = int(entry['product_id'])
                qty = int(entry['quantity'])
            except (KeyError, TypeError, ValueError):
                raise DomainError(422, 'invalid_input', 'Each confirmed item must include valid integer product_id and quantity.') from None
            parsed.append(ManualItem(product_id=pid, quantity=qty))
        return parsed

    def _run_create_enquiry_and_match(self, args: dict[str, Any]) -> dict[str, Any]:
        message = str(args.get('message') or '').strip()
        if not message:
            raise DomainError(422, 'invalid_input', 'Provide an enquiry message.')
        confirmed_items = self._parse_confirmed_items(args.get('items'))
        requested_id = args.get('enquiry_id')
        existing_id = int(requested_id) if requested_id is not None else (
            self.latest_enquiry['id'] if self.latest_enquiry else None
        )

        if existing_id is not None:
            record = get_enquiry(self.shop, existing_id, lock=True)
            if record.quotation is not None:
                snap = _enquiry_snapshot(record)
                self.latest_enquiry = snap
                return {**snap, 'already_created': True, 'message': 'Enquiry already has a quotation.'}
            if confirmed_items:
                record.items.clear()
                self.shop.db.flush()
                for item in confirmed_items:
                    record = add_manual_item(self.shop, record.id, item)
                processed = record
            elif record.state == 'MATCHED':
                snap = _enquiry_snapshot(record)
                self.latest_enquiry = snap
                return {
                    **snap,
                    'already_created': True,
                    'message': 'Enquiry is already MATCHED. Call draft_quotation_from_enquiry with this enquiry_id.',
                }
            else:
                processed = process_enquiry(self.shop, record.id, message=message)
        else:
            customer_id = args.get('customer_id')
            customer_name = str(args.get('customer_name') or '').strip() or None
            contact = str(args.get('contact') or '').strip() or None
            if not customer_id and not customer_name:
                customer_name = 'Walk-in Customer'
            payload = (
                EnquiryCreate(customer_id=int(customer_id), message=message)
                if customer_id
                else EnquiryCreate(customer_name=customer_name, contact=contact, message=message)
            )
            record = create_enquiry(self.shop, payload)
            self.shop.db.flush()
            if confirmed_items:
                for item in confirmed_items:
                    record = add_manual_item(self.shop, record.id, item)
                processed = record
            else:
                processed = process_enquiry(self.shop, record.id)

        snap = _enquiry_snapshot(processed)
        self.latest_enquiry = snap
        for item in processed.items:
            if item.product:
                self._remember_product(
                    _product_snapshot(
                        item.product,
                        confidence=float(item.confidence) if item.confidence is not None else None,
                        method=item.method,
                        reason=item.reason,
                    )
                )
        return snap

    def execute(self, name: str, args: dict[str, Any]) -> dict[str, Any]:
        try:
            result = self._dispatch(name, args or {})
        except DomainError as error:
            result = {'error': error.code, 'message': error.message, 'details': error.details}
        summary = self._summarize(name, result)
        self.tool_calls.append({'name': name, 'args': args or {}, 'summary': summary})
        return result

    def _dispatch(self, name: str, args: dict[str, Any]) -> dict[str, Any]:
        if name == 'search_catalogue':
            query = str(args.get('query') or '').strip()
            category = str(args.get('category') or '').strip()
            if not query and not category:
                return {'matches': [], 'reason': 'Provide a product query or category.'}
            candidates, selected, reason = match_catalogue(self.shop, query) if query else ([], None, '')
            rows: list[dict] = []
            seen_ids: set[int] = set()
            for cand in candidates:
                product = get_product(self.shop, cand['product_id'])
                if category and product.category.lower() != category.lower():
                    continue
                snap = _product_snapshot(
                    product,
                    confidence=cand.get('confidence'),
                    method=cand.get('method'),
                    reason=cand.get('reason'),
                )
                rows.append(snap)
                self._remember_product(snap)
                seen_ids.add(product.id)
            if not rows or category:
                for product in list_products(self.shop, query, category, False, True)[:8]:
                    if product.id in seen_ids:
                        continue
                    snap = _product_snapshot(product, method='catalogue_search', reason='Catalogue keyword match.')
                    rows.append(snap)
                    self._remember_product(snap)
                    seen_ids.add(product.id)
            return {
                'selected_product_id': selected['product_id'] if selected else None,
                'reason': reason,
                'matches': rows[:8],
            }

        if name == 'search_knowledge':
            query = str(args.get('query') or '').strip()
            category = str(args.get('category') or '').strip().lower() or None
            return self._run_knowledge_search(query, category)

        if name == 'check_inventory':
            sku = str(args.get('sku') or '').strip()
            product_ids = args.get('product_ids') or []
            low_stock_only = bool(args.get('low_stock_only', False))
            products = []
            if product_ids:
                for pid in product_ids[:20]:
                    try:
                        products.append(get_product(self.shop, int(pid)))
                    except (DomainError, ValueError, TypeError):
                        continue
            elif sku:
                products = list_products(self.shop, sku, '', low_stock_only, True)[:10]
            else:
                products = list_products(self.shop, '', '', low_stock_only, True)[:15]
            snapshots = [_product_snapshot(product) for product in products]
            for snap in snapshots:
                self._remember_product(snap)
            return {'products': snapshots, 'count': len(snapshots)}

        if name == 'list_product_categories':
            return {'categories': product_categories(self.shop)}

        if name == 'lookup_customer':
            query = str(args.get('query') or '').strip()
            customers = list_customers(self.shop, query, True)[:10]
            return {
                'customers': [
                    {
                        'id': customer.id,
                        'name': customer.name,
                        'contact': customer.contact,
                        'phone': customer.phone,
                        'email': customer.email,
                    }
                    for customer in customers
                ]
            }

        if name == 'create_enquiry_and_match':
            return self._run_create_enquiry_and_match(args)

        if name == 'draft_quotation_from_enquiry':
            enquiry_id = int(args['enquiry_id'])
            enquiry = get_enquiry(self.shop, enquiry_id)
            if enquiry.state != 'MATCHED':
                return {
                    'error': 'clarification_required',
                    'message': 'All items and quantities must be confirmed before drafting a quotation.',
                    'enquiry': _enquiry_snapshot(enquiry),
                }
            quote = make_quote(self.shop, enquiry_id)
            self.shop.db.flush()
            snap = _quote_snapshot(quote)
            self.latest_quotation = snap
            return snap

        if name == 'get_quotation_status':
            quotation_id = args.get('quotation_id')
            quote_number = str(args.get('quote_number') or '').strip().upper()
            if quotation_id is not None:
                quote = get_quote(self.shop, int(quotation_id))
            elif quote_number:
                match = re.match(r'^VQ-0*(\d+)$', quote_number)
                if not match:
                    return {'error': 'quote_not_found', 'message': f'Could not parse quotation number {quote_number}.'}
                quote = self.shop.db.scalar(
                    select(Quotation).where(
                        Quotation.id == int(match.group(1)),
                        Quotation.business_id == self.shop.business_id,
                    )
                )
                if quote is None:
                    return {'error': 'quote_not_found', 'message': f'Quotation {quote_number} was not found.'}
            else:
                return {'error': 'invalid_input', 'message': 'Provide quotation_id or quote_number.'}
            snap = _quote_snapshot(quote)
            self.latest_quotation = snap
            return snap

        return {'error': 'unknown_tool', 'message': f'Tool {name} is not registered.'}

    @staticmethod
    def _summarize(name: str, result: dict[str, Any]) -> str:
        if 'error' in result:
            return f'{name}: {result.get("message", result["error"])}'
        if name == 'search_catalogue':
            return f'Found {len(result.get("matches", []))} catalogue match(es)'
        if name == 'search_knowledge':
            if result.get('knowledge_base_empty'):
                return 'Knowledge base has no uploaded documents'
            if result.get('duplicate_search'):
                return 'Stopped duplicate empty knowledge search'
            if result.get('stop_retrying') and not result.get('results'):
                return 'No matching business documents found (stopped retries)'
            return f'Retrieved {len(result.get("results", []))} document excerpt(s)'
        if name == 'check_inventory':
            return f'Checked stock for {result.get("count", 0)} product(s)'
        if name == 'list_product_categories':
            return f'{len(result.get("categories", []))} categories'
        if name == 'lookup_customer':
            return f'Found {len(result.get("customers", []))} customer(s)'
        if name == 'create_enquiry_and_match':
            return f'Created {result.get("reference")} ({result.get("state")})'
        if name == 'draft_quotation_from_enquiry':
            return f'Drafted {result.get("number")} ({result.get("currency")} {result.get("total")})'
        if name == 'get_quotation_status':
            return f'{result.get("number")} is {result.get("status")}'
        return name


class AgentState(TypedDict):
    contents: list[dict]
    pending_calls: list[dict]
    reply_text: str
    turns: int


def _system_instruction(shop: Shop, language_code: str) -> str:
    lang = LANGUAGE_BY_CODE.get(language_code)
    lang_label = f'{lang.name} ({lang.native_name}, {lang.code})' if lang else language_code
    return (
        f'You are VYNTRIX CHAT, the Agentic AI business operations assistant for {shop.business.name} '
        f'(currency: {shop.business.currency}, business type: {shop.business.business_type or "SMB"}). '
        f'The selected reply language is {lang_label}. Write the final answer in this language, using its native '
        f'script, even when the message, conversation history, or tool results use another language. '
        f'Keep product names, SKUs, reference numbers, prices, and units accurate. Use clear, concise sentences '
        f'that sound natural when read aloud.\n\n'
        'Rules:\n'
        '1. NEVER guess or invent product names, SKUs, prices, taxes, policies, or stock quantities. Always call '
        '`search_catalogue`, `check_inventory`, or `search_knowledge` to get verified PostgreSQL values.\n'
        '2. When a customer asks about policies, delivery terms, warranties, manuals, or specifications, call '
        '`search_knowledge` and cite the retrieved business document. If `search_knowledge` returns no useful '
        'excerpts or returns `knowledge_base_empty: true` / `stop_retrying: true`, do NOT retry with synonyms; '
        'only run another `search_knowledge` call for a genuinely different topic or category, and otherwise '
        'tell the customer clearly that the business documents do not contain that information.\n'
        '3. If a request is ambiguous (multiple variants like PVC vs CPVC pipes) or missing a quantity, '
        'present the matching options from `search_catalogue` and ask the customer to clarify.\n'
        '4. When the customer wants to place/log an enquiry or get a formal quotation and products/quantities '
        'are clear, first verify product IDs with `search_catalogue`, then call `create_enquiry_and_match` '
        'passing confirmed `items` ([{product_id, quantity}]) whenever exact product IDs and quantities are known. '
        'Never create duplicate enquiries; pass `enquiry_id` to update an existing enquiry, and once '
        '`state == "MATCHED"`, call `draft_quotation_from_enquiry` to generate a draft quotation '
        '(PENDING_APPROVAL for owner approval).\n'
        '5. Remind the customer if an item has insufficient stock or if a draft quotation requires owner approval.'
    )


def _infer_intent(message: str, tool_calls: list[dict]) -> str:
    names = {call['name'] for call in tool_calls}
    if 'draft_quotation_from_enquiry' in names:
        return 'quotation_drafted'
    if 'get_quotation_status' in names:
        return 'quotation_status'
    if 'create_enquiry_and_match' in names:
        return 'enquiry_created'
    if 'search_knowledge' in names:
        return 'knowledge_lookup'
    if 'check_inventory' in names:
        return 'inventory_lookup'
    if 'search_catalogue' in names:
        return 'product_enquiry'
    lower = message.lower()
    if any(word in lower for word in ('quote', 'quotation', 'price', 'cost', 'rate')):
        return 'quotation_enquiry'
    if any(word in lower for word in ('stock', 'available', 'inventory')):
        return 'inventory_lookup'
    return 'general_assistant'


_MOCK_REPLIES = {
    'en-IN': {
        'quote': 'Created {reference} and drafted quotation {number} for {currency} {total} (pending owner approval).',
        'enquiry': 'Logged enquiry {reference} ({state}). Review any items needing clarification.',
        'products': 'Verified from catalogue & inventory: {lines}.',
        'product': '{name} ({sku}): {currency} {unit_price} per {unit}, {available} available',
        'citation': 'From {title}: {excerpt}',
        'no_match': 'I could not find matching products or documents. Please share the product name, SKU, or policy question.',
    },
    'hi-IN': {
        'quote': 'पूछताछ {reference} दर्ज हुई। {currency} {total} का कोटेशन {number} तैयार है और मालिक की मंज़ूरी बाकी है।',
        'enquiry': 'पूछताछ {reference} ({state}) दर्ज हुई। जिन वस्तुओं की जानकारी अधूरी है, उनकी जाँच करें।',
        'products': 'कैटलॉग और स्टॉक से सत्यापित: {lines}।',
        'product': '{name} ({sku}): प्रति {unit} {currency} {unit_price}, उपलब्ध मात्रा {available}',
        'citation': '{title} से: {excerpt}',
        'no_match': 'कोई मेल खाता उत्पाद या दस्तावेज़ नहीं मिला। कृपया उत्पाद का नाम, SKU या नीति से जुड़ा सवाल बताइए।',
    },
    'te-IN': {
        'quote': 'విచారణ {reference} నమోదు అయింది. {currency} {total}కి కొటేషన్ {number} సిద్ధమైంది. యజమాని ఆమోదం పెండింగ్‌లో ఉంది.',
        'enquiry': 'విచారణ {reference} ({state}) నమోదు అయింది. వివరాలు అవసరమైన వస్తువులను పరిశీలించండి.',
        'products': 'కేటలాగ్ మరియు నిల్వల ద్వారా ధృవీకరించిన వివరాలు: {lines}.',
        'product': '{name} ({sku}): ఒక్కో {unit}కి {currency} {unit_price}, అందుబాటులో {available}',
        'citation': '{title} నుండి: {excerpt}',
        'no_match': 'సరిపోలే ఉత్పత్తులు లేదా పత్రాలు దొరకలేదు. దయచేసి ఉత్పత్తి పేరు, SKU లేదా విధానానికి సంబంధించిన ప్రశ్నను తెలియజేయండి.',
    },
}


def _mock_agent_chat(shop: Shop, message: str, language_code: str, toolbox: AgentToolbox,
                     customer_id: int | None = None, customer_name: str | None = None,
                     contact: str | None = None, create_enquiry_flag: bool = False) -> dict:
    extracted = extract_items(message)
    for item in extracted:
        toolbox.execute('search_catalogue', {'query': item.requested})
    if not extracted:
        toolbox.execute('search_catalogue', {'query': message[:120]})
    if not toolbox.matched_products:
        toolbox.execute('search_knowledge', {'query': message[:120]})

    if create_enquiry_flag:
        enq = toolbox.execute('create_enquiry_and_match', {
            'message': message,
            'customer_id': customer_id,
            'customer_name': customer_name,
            'contact': contact,
        })
        if enq.get('state') == 'MATCHED':
            toolbox.execute('draft_quotation_from_enquiry', {'enquiry_id': enq['id']})

    products = list(toolbox.matched_products.values())
    replies = _MOCK_REPLIES.get(language_code, _MOCK_REPLIES['en-IN'])
    if toolbox.latest_quotation:
        reply = replies['quote'].format(reference=toolbox.latest_enquiry['reference'], **toolbox.latest_quotation)
    elif toolbox.latest_enquiry:
        reply = replies['enquiry'].format(**toolbox.latest_enquiry)
    elif products:
        lines = [replies['product'].format(currency=shop.business.currency, **p) for p in products[:4]]
        reply = replies['products'].format(lines='; '.join(lines))
    elif toolbox.citations:
        reply = replies['citation'].format(**toolbox.citations[0])
    else:
        reply = replies['no_match']

    return {
        'reply': reply,
        'intent': _infer_intent(message, toolbox.tool_calls),
        'language_code': language_code,
        'provider': 'mock',
        'matched_products': products,
        'citations': toolbox.citations,
        'tool_calls': toolbox.tool_calls,
        'enquiry': toolbox.latest_enquiry,
        'quotation': toolbox.latest_quotation,
    }


_FINALIZE_PROMPT = (
    'Do not call any more tools. Provide your final response to the customer using '
    'only the verified tool results above, and clearly state if any policy or '
    'document information was not found in the knowledge base.'
)


def _log_provider_error(provider_name: str, exc: Exception) -> None:
    if isinstance(exc, httpx.HTTPStatusError):
        body = exc.response.text[:300].replace('\n', ' ')
        logger.warning('Agent provider %s HTTP %s: %s', provider_name, exc.response.status_code, body)
    else:
        logger.warning('Agent provider %s failed (%s): %s', provider_name, type(exc).__name__, exc)


def _to_json_schema(schema: dict[str, Any]) -> dict[str, Any]:
    converted: dict[str, Any] = {}
    for key, value in schema.items():
        if key == 'type' and isinstance(value, str):
            converted[key] = value.lower()
        elif isinstance(value, dict):
            converted[key] = _to_json_schema(value)
        else:
            converted[key] = value
    return converted


def _groq_tools() -> list[dict[str, Any]]:
    declarations = AGENT_TOOLS[0]['functionDeclarations']
    return [
        {
            'type': 'function',
            'function': {
                'name': decl['name'],
                'description': decl['description'],
                'parameters': _to_json_schema(decl['parameters']),
            },
        }
        for decl in declarations
    ]


def _compile_agent_graph(call_llm, run_tools, finalize):
    def route_after_llm(state: AgentState) -> str:
        return 'tools' if state['pending_calls'] else END

    def route_after_tools(state: AgentState) -> str:
        return 'finalize' if state['turns'] >= MAX_TOOL_TURNS else 'llm'

    graph = StateGraph(AgentState)
    graph.add_node('llm', call_llm)
    graph.add_node('tools', run_tools)
    graph.add_node('finalize', finalize)
    graph.add_edge(START, 'llm')
    graph.add_conditional_edges('llm', route_after_llm, {'tools': 'tools', END: END})
    graph.add_conditional_edges('tools', route_after_tools, {'llm': 'llm', 'finalize': 'finalize'})
    graph.add_edge('finalize', END)
    return graph.compile()


def _build_langgraph(url: str, headers: dict[str, str], system: str, toolbox: AgentToolbox):
    def call_gemini(state: AgentState) -> dict:
        response = httpx.post(
            url,
            headers=headers,
            json={
                'systemInstruction': {'parts': [{'text': system}]},
                'contents': state['contents'],
                'tools': AGENT_TOOLS,
                'generationConfig': {'temperature': 0.2},
            },
            timeout=httpx.Timeout(30.0, connect=6.0),
        )
        response.raise_for_status()
        data = response.json()
        candidates = data.get('candidates') or []
        if not candidates:
            raise DomainError(503, 'ai_unavailable', 'Gemini returned no response.')
        parts = (candidates[0].get('content') or {}).get('parts') or []
        function_calls = [part['functionCall'] for part in parts if isinstance(part, dict) and 'functionCall' in part]
        text_parts = [part['text'] for part in parts if isinstance(part, dict) and isinstance(part.get('text'), str)]
        if function_calls:
            return {
                'contents': [*state['contents'], {'role': 'model', 'parts': parts}],
                'pending_calls': function_calls,
                'turns': state['turns'] + 1,
            }
        return {
            'pending_calls': [],
            'reply_text': '\n'.join(text_parts).strip(),
        }

    def run_tools(state: AgentState) -> dict:
        response_parts = []
        for call in state['pending_calls']:
            fn_name = call.get('name', '')
            fn_args = call.get('args') or {}
            fn_result = toolbox.execute(fn_name, fn_args)
            response_parts.append({
                'functionResponse': {
                    'name': fn_name,
                    'response': {'result': fn_result},
                }
            })
        return {
            'contents': [*state['contents'], {'role': 'user', 'parts': response_parts}],
            'pending_calls': [],
        }

    def finalize(state: AgentState) -> dict:
        response = httpx.post(
            url,
            headers=headers,
            json={
                'systemInstruction': {'parts': [{'text': system}]},
                'contents': [
                    *state['contents'],
                    {'role': 'user', 'parts': [{'text': _FINALIZE_PROMPT}]},
                ],
                'tools': AGENT_TOOLS,
                'toolConfig': {'functionCallingConfig': {'mode': 'NONE'}},
                'generationConfig': {'temperature': 0.2},
            },
            timeout=httpx.Timeout(30.0, connect=6.0),
        )
        response.raise_for_status()
        data = response.json()
        candidates = data.get('candidates') or []
        parts = ((candidates[0].get('content') or {}).get('parts') or []) if candidates else []
        text_parts = [part['text'] for part in parts if isinstance(part, dict) and isinstance(part.get('text'), str)]
        return {'pending_calls': [], 'reply_text': '\n'.join(text_parts).strip()}

    return _compile_agent_graph(call_gemini, run_tools, finalize)


def _build_groq_langgraph(url: str, headers: dict[str, str], model: str, system: str, toolbox: AgentToolbox):
    tools = _groq_tools()

    def call_groq(state: AgentState) -> dict:
        response = httpx.post(
            url,
            headers=headers,
            json={
                'model': model,
                'messages': [{'role': 'system', 'content': system}, *state['contents']],
                'tools': tools,
                'tool_choice': 'auto',
                'temperature': 0.2,
            },
            timeout=httpx.Timeout(30.0, connect=6.0),
        )
        response.raise_for_status()
        data = response.json()
        choices = data.get('choices') or []
        if not choices:
            raise DomainError(503, 'ai_unavailable', 'Groq returned no response.')
        msg = choices[0].get('message') or {}
        raw_calls = msg.get('tool_calls') or []
        if raw_calls:
            pending_calls = []
            for call in raw_calls:
                fn = call.get('function') or {}
                raw_args = fn.get('arguments') or '{}'
                try:
                    parsed_args = json.loads(raw_args) if isinstance(raw_args, str) else dict(raw_args)
                except ValueError:
                    parsed_args = {}
                pending_calls.append({
                    'id': call.get('id') or f'call_{len(pending_calls)}',
                    'name': fn.get('name', ''),
                    'args': parsed_args if isinstance(parsed_args, dict) else {},
                })
            assistant_msg = {
                'role': 'assistant',
                'content': msg.get('content'),
                'tool_calls': raw_calls,
            }
            return {
                'contents': [*state['contents'], assistant_msg],
                'pending_calls': pending_calls,
                'turns': state['turns'] + 1,
            }
        return {
            'pending_calls': [],
            'reply_text': str(msg.get('content') or '').strip(),
        }

    def run_tools(state: AgentState) -> dict:
        tool_messages = []
        for call in state['pending_calls']:
            fn_result = toolbox.execute(call.get('name', ''), call.get('args') or {})
            tool_messages.append({
                'role': 'tool',
                'tool_call_id': call['id'],
                'content': json.dumps(fn_result),
            })
        return {
            'contents': [*state['contents'], *tool_messages],
            'pending_calls': [],
        }

    def finalize(state: AgentState) -> dict:
        response = httpx.post(
            url,
            headers=headers,
            json={
                'model': model,
                'messages': [
                    {'role': 'system', 'content': system},
                    *state['contents'],
                    {'role': 'user', 'content': _FINALIZE_PROMPT},
                ],
                'temperature': 0.2,
            },
            timeout=httpx.Timeout(35.0, connect=10.0),
        )
        response.raise_for_status()
        data = response.json()
        choices = data.get('choices') or []
        content = ((choices[0].get('message') or {}).get('content') or '') if choices else ''
        return {'pending_calls': [], 'reply_text': str(content).strip()}

    return _compile_agent_graph(call_groq, run_tools, finalize)


def _invoke_gemini(
    system: str,
    user_text: str,
    history: list[dict[str, str]] | None,
    toolbox: AgentToolbox,
) -> dict:
    key = gemini_api_key()
    model = gemini_model()
    if not key:
        raise DomainError(
            503,
            'ai_unavailable',
            'Gemini AI is not configured. Set GEMINI_API_KEY and VYNTRIX_AI_MODE=gemini on the server.',
        )
    contents: list[dict] = []
    for turn in (history or [])[-8:]:
        role = 'model' if turn.get('role') == 'assistant' else 'user'
        text = str(turn.get('text') or '').strip()
        if text:
            contents.append({'role': role, 'parts': [{'text': text}]})
    contents.append({'role': 'user', 'parts': [{'text': user_text}]})
    url = f'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent'
    headers = {'x-goog-api-key': key, 'Content-Type': 'application/json'}
    app_graph = _build_langgraph(url, headers, system, toolbox)
    return app_graph.invoke({'contents': contents, 'pending_calls': [], 'reply_text': '', 'turns': 0})


def _invoke_groq(
    system: str,
    user_text: str,
    history: list[dict[str, str]] | None,
    toolbox: AgentToolbox,
) -> dict:
    key = groq_api_key()
    model = groq_model()
    if not key:
        raise DomainError(
            503,
            'ai_unavailable',
            'Groq AI is not configured. Set GROQ_API_KEY and VYNTRIX_AI_MODE=groq on the server.',
        )
    messages: list[dict] = []
    for turn in (history or [])[-8:]:
        role = 'assistant' if turn.get('role') == 'assistant' else 'user'
        text = str(turn.get('text') or '').strip()
        if text:
            messages.append({'role': role, 'content': text})
    messages.append({'role': 'user', 'content': user_text})
    url = 'https://api.groq.com/openai/v1/chat/completions'
    headers = {'Authorization': f'Bearer {key}', 'Content-Type': 'application/json'}
    app_graph = _build_groq_langgraph(url, headers, model, system, toolbox)
    return app_graph.invoke({'contents': messages, 'pending_calls': [], 'reply_text': '', 'turns': 0})


def run_agent_chat(
    shop: Shop,
    *,
    message: str,
    preferred_language: str = 'en-IN',
    history: list[dict[str, str]] | None = None,
    customer_id: int | None = None,
    customer_name: str | None = None,
    contact: str | None = None,
    create_enquiry_flag: bool = False,
) -> dict:
    language_code = normalize_bcp47(preferred_language, allow_unknown=False)
    toolbox = AgentToolbox(shop)
    provider = analysis_provider()

    if provider == 'mock':
        return _mock_agent_chat(
            shop,
            message,
            language_code,
            toolbox,
            customer_id=customer_id,
            customer_name=customer_name,
            contact=contact,
            create_enquiry_flag=create_enquiry_flag,
        )

    user_context = [f'Customer message: {message}']
    if customer_id:
        user_context.append(f'Active customer_id: {customer_id}')
    elif customer_name:
        user_context.append(f'Customer name: {customer_name}' + (f' (contact: {contact})' if contact else ''))
    if create_enquiry_flag:
        user_context.append('Instruction: Log this request as a formal enquiry and draft a quotation if all items match.')
    user_text = '\n'.join(user_context)
    system = _system_instruction(shop, language_code)

    active_provider = provider
    if active_provider == 'groq':
        try:
            final_state = _invoke_groq(system, user_text, history, toolbox)
        except DomainError as exc:
            _log_provider_error('groq', exc)
            raise
        except (httpx.HTTPError, KeyError, TypeError, ValueError) as exc:
            _log_provider_error('groq', exc)
            raise DomainError(
                503,
                'ai_unavailable',
                'Groq AI assistant is temporarily unavailable. Please retry in a moment.',
            ) from None
    elif active_provider == 'gemini':
        try:
            final_state = _invoke_gemini(system, user_text, history, toolbox)
        except (DomainError, httpx.HTTPError, KeyError, TypeError, ValueError) as exc:
            _log_provider_error('gemini', exc)
            if groq_api_key():
                active_provider = 'groq'
                try:
                    final_state = _invoke_groq(system, user_text, history, toolbox)
                except DomainError as groq_exc:
                    _log_provider_error('groq', groq_exc)
                    raise
                except (httpx.HTTPError, KeyError, TypeError, ValueError) as groq_exc:
                    _log_provider_error('groq', groq_exc)
                    raise DomainError(
                        503,
                        'ai_unavailable',
                        'AI assistant is temporarily unavailable. Please retry in a moment.',
                    ) from None
            elif isinstance(exc, DomainError):
                raise
            else:
                raise DomainError(
                    503,
                    'ai_unavailable',
                    'Gemini AI assistant is temporarily unavailable. Please retry in a moment.',
                ) from None
    else:
        raise DomainError(
            503,
            'ai_unavailable',
            'AI assistant is not configured. Set GEMINI_API_KEY or GROQ_API_KEY on the server.',
        )

    reply_text = (final_state.get('reply_text') or '').strip()
    if not reply_text:
        reply_text = 'I checked the catalogue and records; please refine your request to continue.'

    return {
        'reply': reply_text,
        'intent': _infer_intent(message, toolbox.tool_calls),
        'language_code': language_code,
        'provider': active_provider,
        'matched_products': list(toolbox.matched_products.values()),
        'citations': toolbox.citations,
        'tool_calls': toolbox.tool_calls,
        'enquiry': toolbox.latest_enquiry,
        'quotation': toolbox.latest_quotation,
    }
