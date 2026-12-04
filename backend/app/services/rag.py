import hashlib
import re
from io import BytesIO
from pathlib import Path

import httpx
from pypdf import PdfReader
from sqlalchemy import select
from sqlalchemy.orm import selectinload

from app.models import KnowledgeChunk, KnowledgeDocument
from app.services.common import DomainError, Shop, audit, require_owner
from app.services.embeddings import cosine, embed, embedding_model, vector_namespace
from app.services.matching import normalize


MAX_DOC_BYTES = 10 * 1024 * 1024
MAX_CHUNKS_PER_DOC = 250
ALLOWED_EXTENSIONS = {'.pdf', '.txt', '.md', '.csv'}
ALLOWED_CATEGORIES = {'policy', 'manual', 'catalogue_spec', 'faq', 'general'}
_LEXICAL_STOPWORDS = frozenset({
    'a', 'an', 'the', 'is', 'are', 'was', 'were', 'do', 'does', 'did', 'you', 'your', 'our', 'we', 'i',
    'for', 'of', 'to', 'in', 'on', 'at', 'by', 'with', 'from', 'and', 'or', 'if', 'any', 'what', 'which',
    'how', 'when', 'where', 'about', 'can',
})


def extract_document_text(raw_bytes: bytes, filename: str) -> str:
    if not raw_bytes:
        raise DomainError(422, 'empty_document', 'Uploaded file is empty.')
    if len(raw_bytes) > MAX_DOC_BYTES:
        raise DomainError(413, 'document_too_large', 'Document must be 10 MB or smaller.')
    ext = Path(filename or '').suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise DomainError(
            422,
            'unsupported_document_type',
            'Supported document formats are PDF, TXT, MD, and CSV.',
        )
    if ext == '.pdf':
        try:
            reader = PdfReader(BytesIO(raw_bytes))
            pages = [page.extract_text() or '' for page in reader.pages]
            text = '\n\n'.join(page.strip() for page in pages if page.strip())
        except Exception:
            raise DomainError(422, 'unreadable_pdf', 'Could not read text from this PDF file.') from None
    else:
        text = raw_bytes.decode('utf-8-sig', errors='replace')
    cleaned = re.sub(r'\r\n?', '\n', text).strip()
    if not cleaned:
        raise DomainError(422, 'empty_document', 'No readable text could be extracted from this file.')
    return cleaned


def chunk_text(text: str, *, chunk_size: int = 750, overlap: int = 120) -> list[str]:
    normalized = re.sub(r'[ \t]+', ' ', text)
    normalized = re.sub(r'\n{3,}', '\n\n', normalized).strip()
    if not normalized:
        return []
    chunks: list[str] = []
    start = 0
    length = len(normalized)
    while start < length and len(chunks) < MAX_CHUNKS_PER_DOC:
        end = min(length, start + chunk_size)
        if end < length:
            for sep in ('\n\n', '\n', '. ', ' '):
                split_at = normalized.rfind(sep, start + chunk_size // 2, end)
                if split_at > start:
                    end = split_at + len(sep)
                    break
        piece = normalized[start:end].strip()
        if piece:
            chunks.append(piece)
        if end >= length:
            break
        start = max(end - overlap, start + 1)
    return chunks


def _index_chunks(chunks: list[KnowledgeChunk]) -> tuple[str | None, str | None]:
    model = embedding_model()
    if not model or not chunks:
        return None, None
    texts = [chunk.content for chunk in chunks]
    vectors: list[list[float]] = []
    try:
        for start in range(0, len(texts), 8):
            vectors.extend(embed(model, texts[start:start + 8], read_timeout=60.0))
    except (httpx.HTTPError, KeyError, TypeError, ValueError):
        return None, 'Embedding service unavailable during indexing. Lexical search remains active.'
    for chunk, vector in zip(chunks, vectors, strict=True):
        chunk.embedding_model = model
        chunk.embedding = vector
    return model, None


def has_active_documents(shop: Shop) -> bool:
    doc_id = shop.db.scalar(
        select(KnowledgeDocument.id)
        .where(
            KnowledgeDocument.business_id == shop.business_id,
            KnowledgeDocument.active.is_(True),
        )
        .limit(1)
    )
    return doc_id is not None


def list_documents(shop: Shop, *, category: str = '', limit: int = 100, offset: int = 0) -> tuple[list[KnowledgeDocument], int]:
    base = select(KnowledgeDocument).where(
        KnowledgeDocument.business_id == shop.business_id,
        KnowledgeDocument.active.is_(True),
    )
    if category.strip():
        base = base.where(KnowledgeDocument.category == category.strip().lower())
    rows = list(shop.db.scalars(base.order_by(KnowledgeDocument.updated_at.desc(), KnowledgeDocument.id.desc())))
    total = len(rows)
    return rows[offset: offset + limit], total


def get_document(shop: Shop, document_id: int) -> KnowledgeDocument:
    doc = shop.db.scalar(
        select(KnowledgeDocument)
        .where(
            KnowledgeDocument.id == document_id,
            KnowledgeDocument.business_id == shop.business_id,
            KnowledgeDocument.active.is_(True),
        )
        .options(selectinload(KnowledgeDocument.chunks))
    )
    if doc is None:
        raise DomainError(404, 'document_not_found', 'This knowledge document could not be found.')
    return doc


def upload_document(
    shop: Shop,
    *,
    raw_bytes: bytes,
    filename: str,
    mime_type: str,
    title: str,
    category: str = 'general',
) -> KnowledgeDocument:
    require_owner(shop)
    clean_category = (category or 'general').strip().lower()
    if clean_category not in ALLOWED_CATEGORIES:
        raise DomainError(
            422,
            'invalid_category',
            f'Category must be one of: {", ".join(sorted(ALLOWED_CATEGORIES))}.',
        )
    text = extract_document_text(raw_bytes, filename)
    pieces = chunk_text(text)
    content_hash = hashlib.sha256(raw_bytes).hexdigest()
    doc = KnowledgeDocument(
        business_id=shop.business_id,
        uploaded_by=shop.actor.id,
        title=(title or filename).strip()[:160],
        category=clean_category,
        filename=(filename or 'document.txt')[:255],
        mime_type=(mime_type or 'application/octet-stream')[:100],
        file_size=len(raw_bytes),
        content_hash=content_hash,
        status='INDEXED',
        chunk_count=len(pieces),
    )
    chunks = [
        KnowledgeChunk(
            business_id=shop.business_id,
            chunk_index=idx,
            content=piece,
            token_estimate=max(1, len(piece) // 4),
        )
        for idx, piece in enumerate(pieces)
    ]
    _model, warning = _index_chunks(chunks)
    if warning:
        doc.error_message = warning
    doc.chunks = chunks
    shop.db.add(doc)
    shop.db.flush()
    audit(
        shop,
        'KNOWLEDGE_DOCUMENT_UPLOADED',
        'knowledge_document',
        doc.id,
        f'Uploaded "{doc.title}" ({doc.chunk_count} chunk(s)).',
    )
    return doc


def reindex_document(shop: Shop, document_id: int) -> KnowledgeDocument:
    require_owner(shop)
    doc = get_document(shop, document_id)
    _model, warning = _index_chunks(doc.chunks)
    doc.error_message = warning
    doc.status = 'INDEXED'
    shop.db.flush()
    audit(shop, 'KNOWLEDGE_DOCUMENT_REINDEXED', 'knowledge_document', doc.id, f'Re-indexed "{doc.title}".')
    return doc


def delete_document(shop: Shop, document_id: int) -> KnowledgeDocument:
    require_owner(shop)
    doc = get_document(shop, document_id)
    doc.active = False
    shop.db.flush()
    audit(shop, 'KNOWLEDGE_DOCUMENT_DELETED', 'knowledge_document', doc.id, f'Removed "{doc.title}".')
    return doc


def _lexical_score(query_tokens: set[str], normalized_query: str, content: str) -> float:
    if not query_tokens:
        return 0.0
    norm_content = normalize(content)
    if not norm_content:
        return 0.0
    if normalized_query and normalized_query in norm_content:
        return 1.0
    content_tokens = set(norm_content.split())
    overlap = len(query_tokens & content_tokens)
    return overlap / len(query_tokens)


def search_knowledge(
    shop: Shop,
    query: str,
    *,
    category: str | None = None,
    top_k: int = 5,
) -> list[dict]:
    cleaned = query.strip()
    if not cleaned:
        return []
    stmt = (
        select(KnowledgeChunk, KnowledgeDocument.title, KnowledgeDocument.category)
        .join(
            KnowledgeDocument,
            (KnowledgeDocument.id == KnowledgeChunk.document_id)
            & (KnowledgeDocument.business_id == KnowledgeChunk.business_id),
        )
        .where(
            KnowledgeChunk.business_id == shop.business_id,
            KnowledgeDocument.active.is_(True),
        )
    )
    if category and category.strip():
        stmt = stmt.where(KnowledgeDocument.category == category.strip().lower())
    rows = shop.db.execute(stmt).all()
    if not rows:
        return []

    model = embedding_model()
    query_vector: list[float] | None = None
    if model and any(chunk.embedding and chunk.embedding_model == model for chunk, _, _ in rows):
        try:
            query_vector = embed(model, [cleaned], task_type='RETRIEVAL_QUERY')[0]
        except (httpx.HTTPError, KeyError, TypeError, ValueError):
            query_vector = None

    normalized_query = normalize(cleaned)
    raw_tokens = set(normalized_query.split())
    query_tokens = (raw_tokens - _LEXICAL_STOPWORDS) or raw_tokens

    scored: list[dict] = []
    for chunk, title, doc_cat in rows:
        lex = _lexical_score(query_tokens, normalized_query, chunk.content)
        sem = 0.0
        if query_vector and chunk.embedding and chunk.embedding_model == model:
            sem = max(0.0, cosine(chunk.embedding, query_vector))
        if query_vector and sem > 0:
            if lex == 0 and sem < 0.56:
                continue
            score = round(0.72 * sem + 0.28 * lex, 4)
        else:
            score = round(lex, 4)
        if score <= 0.05:
            continue
        excerpt = chunk.content[:220].replace('\n', ' ').strip()
        if len(chunk.content) > 220:
            excerpt += '…'
        scored.append({
            'document_id': chunk.document_id,
            'title': title,
            'category': doc_cat,
            'chunk_index': chunk.chunk_index,
            'score': score,
            'content': chunk.content,
            'excerpt': excerpt,
        })

    scored.sort(key=lambda item: (-item['score'], item['document_id'], item['chunk_index']))
    return scored[:max(1, min(20, top_k))]
