from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.models import Conversation, ConversationMessage
from app.services.common import DomainError, Shop
from app.services.customers import get_customer
from app.services.sarvam import normalize_bcp47


def list_conversations(shop: Shop, *, limit: int = 50, offset: int = 0) -> tuple[list[Conversation], int]:
    stmt = (
        select(Conversation)
        .where(Conversation.business_id == shop.business_id, Conversation.status == 'ACTIVE')
        .order_by(Conversation.updated_at.desc(), Conversation.id.desc())
    )
    rows = list(shop.db.scalars(stmt))
    return rows[offset: offset + limit], len(rows)


def create_conversation(
    shop: Shop,
    *,
    title: str = 'New conversation',
    preferred_language: str = 'en-IN',
    customer_id: int | None = None,
) -> Conversation:
    if customer_id is not None:
        get_customer(shop, customer_id, active=True)
    lang = normalize_bcp47(preferred_language, allow_unknown=False)
    conv = Conversation(
        business_id=shop.business_id,
        user_id=shop.actor.id,
        customer_id=customer_id,
        title=(title or 'New conversation').strip()[:160],
        preferred_language=lang,
        status='ACTIVE',
    )
    shop.db.add(conv)
    shop.db.flush()
    return conv


def get_conversation(shop: Shop, conversation_id: int, *, include_messages: bool = True) -> Conversation:
    stmt = select(Conversation).where(
        Conversation.id == conversation_id,
        Conversation.business_id == shop.business_id,
        Conversation.status == 'ACTIVE',
    )
    if include_messages:
        stmt = stmt.options(selectinload(Conversation.messages))
    conv = shop.db.scalar(stmt)
    if conv is None:
        raise DomainError(404, 'conversation_not_found', 'This conversation could not be found.')
    return conv


def archive_conversation(shop: Shop, conversation_id: int) -> Conversation:
    conv = get_conversation(shop, conversation_id, include_messages=False)
    conv.status = 'ARCHIVED'
    shop.db.flush()
    return conv


def append_turn(
    shop: Shop,
    conv: Conversation,
    *,
    user_text: str,
    raw_transcript: str | None,
    language_code: str,
    result: dict,
) -> None:
    if conv.title == 'New conversation' and user_text.strip():
        snippet = ' '.join(user_text.strip().split())
        conv.title = snippet[:80] + ('…' if len(snippet) > 80 else '')
    conv.preferred_language = language_code
    shop.db.add(
        ConversationMessage(
            business_id=shop.business_id,
            conversation_id=conv.id,
            role='user',
            content=user_text,
            raw_transcript=raw_transcript,
            language_code=language_code,
        )
    )
    enquiry = result.get('enquiry')
    quotation = result.get('quotation')
    shop.db.add(
        ConversationMessage(
            business_id=shop.business_id,
            conversation_id=conv.id,
            role='assistant',
            content=result['reply'],
            language_code=result['language_code'],
            intent=result.get('intent'),
            provider=result.get('provider'),
            tool_calls=result.get('tool_calls') or [],
            citations=result.get('citations') or [],
            matched_products=result.get('matched_products') or [],
            enquiry_id=enquiry['id'] if isinstance(enquiry, dict) else None,
            quotation_id=quotation['id'] if isinstance(quotation, dict) else None,
        )
    )
    shop.db.flush()
