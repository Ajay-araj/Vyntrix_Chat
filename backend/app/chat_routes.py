import wave
from datetime import datetime
from io import BytesIO
from typing import Annotated, Literal

from anyio import from_thread
from fastapi import APIRouter, File, Form, Path, Query, Request, Response, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import select

from app.dependencies import CurrentShop
from app.models import Conversation, ConversationMessage, Enquiry, Quotation
from app.schemas import ConversationCreate, EnquiryView, Input, Label, QuoteView, RagCitation
from app.services.agent import run_agent_chat
from app.services.common import DomainError, Shop
from app.services.conversations import (
    append_turn, archive_conversation, create_conversation, get_conversation, list_conversations,
)
from app.services.sarvam import MAX_AUDIO_BYTES, normalize_bcp47, speech_to_text, text_to_speech


router = APIRouter(tags=['Voice & Chat'])
ThreadId = Annotated[int, Path(gt=0, le=2_147_483_647)]


class ThreadCreate(Input):
    title: Label = ConversationCreate.model_fields['title'].default


class ThreadSend(Input):
    thread_id: Annotated[int, Field(gt=0, le=2_147_483_647)] | None = None
    message: Annotated[str, Field(min_length=1, max_length=2000)]
    language: str | None = Field(default=None, max_length=24)
    raw_transcript: str | None = Field(default=None, max_length=2000)


class InventoryItem(BaseModel):
    name: str
    sku: str
    available: int
    reserved: int
    status: str


class InventoryBlock(BaseModel):
    type: Literal['inventory'] = 'inventory'
    items: list[InventoryItem]


class EnquirySummaryBlock(BaseModel):
    type: Literal['enquiry_summary'] = 'enquiry_summary'
    enquiry: dict


class QuotationPreviewBlock(BaseModel):
    type: Literal['quotation_preview'] = 'quotation_preview'
    quotation: dict


class ApprovalRequestBlock(BaseModel):
    type: Literal['approval_request'] = 'approval_request'
    quotation_id: int
    quote_number: str
    message: str


ChatStructuredBlock = Annotated[
    InventoryBlock | EnquirySummaryBlock | QuotationPreviewBlock | ApprovalRequestBlock,
    Field(discriminator='type'),
]


class ChatMessage(BaseModel):
    id: str
    role: Literal['user', 'assistant']
    content: str
    created_at: datetime
    language: str
    citations: list[RagCitation] = Field(default_factory=list)
    structured: list[ChatStructuredBlock] = Field(default_factory=list)


class ChatThread(BaseModel):
    id: str
    title: str
    updated_at: datetime
    language: str
    messages: list[ChatMessage] = Field(default_factory=list)


class SendResponse(BaseModel):
    thread_id: str
    message: ChatMessage
    assistant_message: ChatMessage


class Transcription(BaseModel):
    transcript: str
    language: str
    confidence: float | None = None


class SynthesisRequest(Input):
    text: Annotated[str, Field(min_length=1, max_length=4000)]
    language: str = Field(default='en-IN', max_length=24)


class Synthesis(BaseModel):
    audio_url: str


def message_view(record: ConversationMessage, shop: Shop | None = None) -> ChatMessage:
    structured: list[ChatStructuredBlock] = []
    items = [
        InventoryItem(
            name=product['name'], sku=product['sku'], available=product['available'],
            reserved=product['reserved'], status='Available' if product['available'] > 0 else 'Out of stock',
        )
        for product in (record.matched_products or [])
    ]
    if items:
        structured.append(InventoryBlock(items=items))

    if shop is not None and record.enquiry_id:
        enquiry = shop.db.scalar(
            select(Enquiry).where(Enquiry.id == record.enquiry_id, Enquiry.business_id == shop.business_id)
        )
        if enquiry is not None:
            structured.append(EnquirySummaryBlock(enquiry=EnquiryView.model_validate(enquiry).model_dump(mode='json')))

    if shop is not None and record.quotation_id:
        quote = shop.db.scalar(
            select(Quotation).where(Quotation.id == record.quotation_id, Quotation.business_id == shop.business_id)
        )
        if quote is not None:
            structured.append(QuotationPreviewBlock(quotation=QuoteView.model_validate(quote).model_dump(mode='json')))
            if quote.status == 'PENDING_APPROVAL':
                structured.append(ApprovalRequestBlock(
                    quotation_id=quote.id,
                    quote_number=quote.number,
                    message='Draft quotation is awaiting owner approval before stock reservation.',
                ))

    citations = [RagCitation.model_validate(cite) for cite in (record.citations or [])]
    return ChatMessage(
        id=str(record.id), role=record.role, content=record.content, created_at=record.created_at,
        language=record.language_code, citations=citations, structured=structured,
    )


def thread_view(record: Conversation, *, shop: Shop | None = None, include_messages: bool = False) -> ChatThread:
    return ChatThread(
        id=str(record.id), title=record.title, updated_at=record.updated_at,
        language=record.preferred_language,
        messages=[message_view(message, shop) for message in record.messages] if include_messages else [],
    )


@router.get('/chat/threads', response_model=list[ChatThread])
def threads(
    shop: CurrentShop,
    response: Response,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    records, total = list_conversations(shop, limit=limit, offset=offset)
    response.headers['X-Total-Count'] = str(total)
    return [thread_view(record) for record in records]


@router.post('/chat/threads', response_model=ChatThread, status_code=201)
def new_thread(shop: CurrentShop, payload: ThreadCreate):
    record = create_conversation(shop, title=payload.title)
    shop.db.commit()
    return thread_view(record)


@router.get('/chat/threads/{thread_id}', response_model=ChatThread)
def thread_detail(thread_id: ThreadId, shop: CurrentShop):
    return thread_view(get_conversation(shop, thread_id), shop=shop, include_messages=True)


@router.delete('/chat/threads/{thread_id}', status_code=204)
def delete_thread(thread_id: ThreadId, shop: CurrentShop):
    archive_conversation(shop, thread_id)
    shop.db.commit()


@router.post('/chat/messages', response_model=SendResponse)
def send_message(request: Request, shop: CurrentShop, payload: ThreadSend):
    if payload.thread_id is None:
        conversation = create_conversation(shop, preferred_language=payload.language or 'en-IN')
        history = []
    else:
        conversation = get_conversation(shop, payload.thread_id)
        history = [{'role': row.role, 'text': row.content} for row in conversation.messages[-8:]]

    result = run_agent_chat(
        shop, message=payload.message, preferred_language=payload.language or conversation.preferred_language,
        history=history, customer_id=conversation.customer_id,
    )
    user_message, assistant_message = append_turn(
        shop, conversation, user_text=payload.message, raw_transcript=payload.raw_transcript,
        language_code=result['language_code'], result=result,
    )
    response = SendResponse(
        thread_id=str(conversation.id), message=message_view(user_message, shop),
        assistant_message=message_view(assistant_message, shop),
    )
    ensure_chat_connected(request)
    shop.db.commit()
    return response


def ensure_chat_connected(request: Request) -> None:
    # The session rolls back the entire turn if the browser has stopped waiting.
    if from_thread.run(request.is_disconnected):
        raise DomainError(499, 'chat_stopped', 'The reply was stopped.')


@router.post('/voice/transcribe', response_model=Transcription)
def transcribe(
    _shop: CurrentShop,
    audio: UploadFile = File(...),
    language: Annotated[str, Form(max_length=24)] = 'unknown',
):
    return transcribe_upload(audio, language)


def transcribe_upload(audio: UploadFile, language: str) -> Transcription:
    clip = audio.file.read(MAX_AUDIO_BYTES + 1)
    filename = audio.filename or 'recording.webm'
    content_type = audio.content_type or 'audio/webm'
    language_code = normalize_bcp47(language, allow_unknown=True)
    if len(clip) <= MAX_AUDIO_BYTES and _is_silent_wav(clip):
        raise DomainError(422, 'silent_recording',
                          'The recording is silent. Check that your browser is using the correct microphone and try again.')
    result = speech_to_text(clip, filename=filename, content_type=content_type, language_code=language_code)
    if not result['transcript'] and language_code != 'unknown':
        result = speech_to_text(clip, filename=filename, content_type=content_type, language_code='unknown')
    if not result['transcript']:
        raise DomainError(422, 'no_speech_detected',
                          'No speech was detected. Play the clip to check that your microphone captured your voice.')
    return Transcription(
        transcript=result['transcript'], language=result['language_code'],
        confidence=result['language_probability'],
    )


def _is_silent_wav(clip: bytes) -> bool:
    if not clip.startswith(b'RIFF') or clip[8:12] != b'WAVE':
        return False
    try:
        with wave.open(BytesIO(clip), 'rb') as wav:
            if wav.getsampwidth() != 2:
                return False
            samples = wav.readframes(wav.getnframes())
            return not any(samples)
    except (EOFError, wave.Error):
        return False


@router.post('/voice/synthesize', response_model=Synthesis)
def synthesize(_shop: CurrentShop, payload: SynthesisRequest):
    return synthesize_audio(payload)


def synthesize_audio(payload: SynthesisRequest) -> Synthesis:
    result = text_to_speech(payload.text, language_code=payload.language)
    return Synthesis(audio_url=f"data:{result['mime_type']};base64,{result['audio_base64']}")
