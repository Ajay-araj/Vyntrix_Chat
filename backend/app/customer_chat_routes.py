from typing import Annotated

from fastapi import APIRouter, File, Form, Query, Request, UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.chat_routes import (
    ChatMessage, ChatThread, SendResponse, Synthesis, SynthesisRequest, ThreadCreate, ThreadId, ThreadSend,
    Transcription, ensure_chat_connected, synthesize_audio, transcribe_upload,
)
from app.dependencies import CurrentCustomer, Database
from app.models import CustomerChatMessage, CustomerChatThread
from app.services.common import DomainError, now
from app.services.customer_chat import customer_reply
from app.services.sarvam import normalize_bcp47


router = APIRouter(prefix='/customer', tags=['Customer Assistant'])


def get_thread(db: Session, user_id: int, thread_id: int, *, include_messages=False, lock=False):
    query = select(CustomerChatThread).where(CustomerChatThread.id == thread_id, CustomerChatThread.user_id == user_id)
    if include_messages:
        query = query.options(selectinload(CustomerChatThread.messages))
    if lock:
        query = query.with_for_update()
    thread = db.scalar(query)
    if thread is None:
        raise DomainError(404, 'conversation_not_found', 'This conversation could not be found.')
    return thread


def message_view(message: CustomerChatMessage) -> ChatMessage:
    return ChatMessage(id=str(message.id), role=message.role, content=message.content,
                       created_at=message.created_at, language=message.language)


def thread_view(thread: CustomerChatThread, *, include_messages=False) -> ChatThread:
    return ChatThread(id=str(thread.id), title=thread.title, updated_at=thread.updated_at, language=thread.language,
                      messages=[message_view(row) for row in thread.messages] if include_messages else [])


@router.get('/chat/threads', response_model=list[ChatThread])
def list_threads(customer: CurrentCustomer, db: Database,
                 limit: Annotated[int, Query(ge=1, le=200)] = 50, offset: Annotated[int, Query(ge=0)] = 0):
    query = select(CustomerChatThread).where(CustomerChatThread.user_id == customer.id).order_by(
        CustomerChatThread.updated_at.desc(), CustomerChatThread.id.desc(),
    ).limit(limit).offset(offset)
    return [thread_view(thread) for thread in db.scalars(query)]


@router.post('/chat/threads', response_model=ChatThread, status_code=201)
def create_thread(payload: ThreadCreate, customer: CurrentCustomer, db: Database):
    thread = CustomerChatThread(user_id=customer.id, title=payload.title, language='en-IN')
    db.add(thread)
    db.commit()
    return thread_view(thread)


@router.get('/chat/threads/{thread_id}', response_model=ChatThread)
def read_thread(thread_id: ThreadId, customer: CurrentCustomer, db: Database):
    return thread_view(get_thread(db, customer.id, thread_id, include_messages=True), include_messages=True)


@router.delete('/chat/threads/{thread_id}', status_code=204)
def delete_thread(thread_id: ThreadId, customer: CurrentCustomer, db: Database):
    db.delete(get_thread(db, customer.id, thread_id, lock=True))
    db.commit()


@router.post('/chat/messages', response_model=SendResponse)
def send_message(request: Request, payload: ThreadSend, customer: CurrentCustomer, db: Database):
    thread = get_thread(db, customer.id, payload.thread_id, lock=True) if payload.thread_id is not None else None
    language = normalize_bcp47(payload.language or (thread.language if thread else 'en-IN'))
    previous = []
    if thread:
        previous = list(db.scalars(
            select(CustomerChatMessage).where(CustomerChatMessage.thread_id == thread.id)
            .order_by(CustomerChatMessage.id.desc()).limit(8)
        ))
    history = [{'role': row.role, 'content': row.content} for row in reversed(previous)]
    history.append({'role': 'user', 'content': payload.message})
    reply = customer_reply(history, language)

    title = ' '.join(payload.message.split())[:80]
    if thread is None:
        thread = CustomerChatThread(user_id=customer.id, title=title, language=language)
        db.add(thread)
        db.flush()
    elif not previous and thread.title == 'New conversation':
        thread.title = title
    thread.language = language
    thread.updated_at = now()
    user_message = CustomerChatMessage(thread_id=thread.id, role='user', content=payload.message,
                                       raw_transcript=payload.raw_transcript, language=language)
    assistant_message = CustomerChatMessage(thread_id=thread.id, role='assistant', content=reply, language=language)
    db.add_all([user_message, assistant_message])
    db.flush()
    response = SendResponse(thread_id=str(thread.id), message=message_view(user_message),
                            assistant_message=message_view(assistant_message))
    ensure_chat_connected(request)
    db.commit()
    return response


@router.post('/voice/transcribe', response_model=Transcription)
def transcribe(_customer: CurrentCustomer, audio: UploadFile = File(...),
               language: Annotated[str, Form(max_length=24)] = 'unknown'):
    return transcribe_upload(audio, language)


@router.post('/voice/synthesize', response_model=Synthesis)
def synthesize(payload: SynthesisRequest, _customer: CurrentCustomer):
    return synthesize_audio(payload)
