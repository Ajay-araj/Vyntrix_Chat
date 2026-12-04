from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, File, Form, Path, Query, Response, UploadFile
from pydantic import BaseModel, Field

from app.dependencies import CurrentShop
from app.models import Conversation, ConversationMessage
from app.schemas import ConversationCreate, Input, Label
from app.services.agent import run_agent_chat
from app.services.common import DomainError
from app.services.conversations import (
    append_turn, archive_conversation, create_conversation, get_conversation, list_conversations,
)
from app.services.sarvam import MAX_AUDIO_BYTES, speech_to_text, text_to_speech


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


class ChatMessage(BaseModel):
    id: str
    role: Literal['user', 'assistant']
    content: str
    created_at: datetime
    language: str
    structured: list[InventoryBlock] = Field(default_factory=list)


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


def message_view(record: ConversationMessage) -> ChatMessage:
    items = [
        InventoryItem(
            name=product['name'], sku=product['sku'], available=product['available'],
            reserved=product['reserved'], status='Available' if product['available'] > 0 else 'Out of stock',
        )
        for product in record.matched_products
    ]
    return ChatMessage(
        id=str(record.id), role=record.role, content=record.content, created_at=record.created_at,
        language=record.language_code, structured=[InventoryBlock(items=items)] if items else [],
    )


def thread_view(record: Conversation, *, include_messages: bool = False) -> ChatThread:
    return ChatThread(
        id=str(record.id), title=record.title, updated_at=record.updated_at,
        language=record.preferred_language,
        messages=[message_view(message) for message in record.messages] if include_messages else [],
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
    return thread_view(get_conversation(shop, thread_id), include_messages=True)


@router.delete('/chat/threads/{thread_id}', status_code=204)
def delete_thread(thread_id: ThreadId, shop: CurrentShop):
    archive_conversation(shop, thread_id)
    shop.db.commit()


@router.post('/chat/messages', response_model=SendResponse)
def send_message(shop: CurrentShop, payload: ThreadSend):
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
        thread_id=str(conversation.id), message=message_view(user_message),
        assistant_message=message_view(assistant_message),
    )
    shop.db.commit()
    return response


@router.post('/voice/transcribe', response_model=Transcription)
def transcribe(
    _shop: CurrentShop,
    audio: UploadFile = File(...),
    language: Annotated[str, Form(max_length=24)] = 'unknown',
):
    result = speech_to_text(
        audio.file.read(MAX_AUDIO_BYTES + 1), filename=audio.filename or 'recording.webm',
        content_type=audio.content_type or 'audio/webm', language_code=language,
    )
    if not result['transcript']:
        raise DomainError(422, 'no_speech_detected', 'No speech was detected. Record again and speak clearly.')
    return Transcription(
        transcript=result['transcript'], language=result['language_code'],
        confidence=result['language_probability'],
    )


@router.post('/voice/synthesize', response_model=Synthesis)
def synthesize(_shop: CurrentShop, payload: SynthesisRequest):
    result = text_to_speech(payload.text, language_code=payload.language)
    return Synthesis(audio_url=f"data:{result['mime_type']};base64,{result['audio_base64']}")
