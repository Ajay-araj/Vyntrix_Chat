import json
import logging
from time import perf_counter
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import IntegrityError, OperationalError

from app.api import router
from app.config import allowed_origins
from app.services.common import DomainError


app = FastAPI(title='VYNTRIX CHAT', version='0.1.0',
              description='Business operations API for VYNTRIX CHAT.')
app.include_router(router)
origins = allowed_origins()
app.add_middleware(CORSMiddleware, allow_origins=origins, allow_credentials=True,
                   allow_methods=['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
                   allow_headers=['Content-Type', 'Idempotency-Key'])
access_log = logging.getLogger('uvicorn.error')


def error_response(status, code, message, details=None):
    return JSONResponse(status_code=status, content={'error': {'code': code, 'message': message, 'details': details}})


@app.middleware('http')
async def browser_origin_and_request_log(request: Request, call_next):
    request_id = uuid4().hex
    started = perf_counter()
    origin = request.headers.get('origin')
    own_origin = f'{request.url.scheme}://{request.url.netloc}'
    unsafe_method = request.method not in {'GET', 'HEAD', 'OPTIONS'}
    if unsafe_method and ((origin and origin not in [own_origin, *origins])
                          or (not origin and request.headers.get('sec-fetch-site') == 'cross-site')):
        response = error_response(403, 'origin_not_allowed', 'This browser origin cannot change workspace data.')
    else:
        response = await call_next(request)
    response.headers['X-Request-ID'] = request_id
    if request.url.path.startswith('/api/'):
        response.headers['Cache-Control'] = 'no-store'
        access_log.info(json.dumps({
            'event': 'api_request', 'request_id': request_id, 'method': request.method,
            'route': getattr(request.scope.get('route'), 'path', None),
            'status': response.status_code, 'duration_ms': round((perf_counter() - started) * 1000, 1),
        }))
    return response


@app.exception_handler(DomainError)
def domain_error(_request: Request, error: DomainError):
    return error_response(error.status, error.code, error.message, error.details)


@app.exception_handler(RequestValidationError)
def validation_error(_request: Request, error: RequestValidationError):
    details = [{'field': '.'.join(map(str, item['loc'])), 'message': item['msg']} for item in error.errors()]
    return error_response(422, 'invalid_input', 'Check the submitted fields and try again.', details)


@app.exception_handler(OperationalError)
def database_unavailable(_request: Request, _error: OperationalError):
    return error_response(503, 'database_unavailable', 'The shop database is temporarily unavailable.')


@app.exception_handler(IntegrityError)
def integrity_conflict(_request: Request, _error: IntegrityError):
    return error_response(409, 'data_conflict', 'This record conflicts with a recent change. Refresh and try again.')

