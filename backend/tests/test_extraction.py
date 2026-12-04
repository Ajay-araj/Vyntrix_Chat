import json

import httpx
import pytest

from app.services import extraction
from app.services.common import DomainError


def test_responses_api_contract_extracts_real_enquiry_text(monkeypatch):
    monkeypatch.setenv('VYNTRIX_AI_MODE', 'openai')
    monkeypatch.setenv('OPENAI_API_KEY', 'test-key-only')
    monkeypatch.setenv('OPENAI_MODEL', 'test-structured-model')
    enquiry = 'ನನಗೆ 8 ಸಿಮೆಂಟ್ ಬೇಕು.'

    def transport(url, *, headers, json, timeout):
        assert url == 'https://api.openai.com/v1/responses'
        assert headers == {'Authorization': 'Bearer test-key-only'}
        assert json['model'] == 'test-structured-model' and json['store'] is False
        assert enquiry in json['input'][0]['content'][0]['text']
        assert timeout > 0
        output_schema = json['text']['format']['schema']
        assert json['text']['format']['strict'] is True
        assert sorted(output_schema['required']) == ['items', 'language']
        return httpx.Response(200, request=httpx.Request('POST', url), json={
            'status': 'completed',
            'output': [{'type': 'reasoning'}, {'type': 'message', 'content': [{
                'type': 'output_text', 'text': reply_json('kn'),
            }]}],
        })

    monkeypatch.setattr(extraction.httpx, 'post', transport)
    output = extraction.extract_enquiry(enquiry, 'Kannada')
    assert output.source == 'openai' and output.language == 'kn'
    assert [(item.requested, item.quantity) for item in output.items] == [('ಸಿಮೆಂಟ್', 8)]


def reply_json(language):
    return json.dumps({'language': language, 'items': [{'requested': 'ಸಿಮೆಂಟ್', 'quantity': 8, 'unit': None}]})


def test_provider_failure_does_not_fall_back_to_mock(monkeypatch):
    monkeypatch.setenv('VYNTRIX_ENVIRONMENT', 'demo')
    monkeypatch.setenv('VYNTRIX_AI_MODE', 'openai')
    monkeypatch.setenv('OPENAI_API_KEY', 'test-key-only')
    monkeypatch.setenv('OPENAI_MODEL', 'test-structured-model')

    def time_out(*_args, **_kwargs):
        raise httpx.ReadTimeout('Simulated provider timeout')

    monkeypatch.setattr(extraction.httpx, 'post', time_out)
    with pytest.raises(DomainError, match='service is unavailable') as problem:
        extraction.extract_enquiry('I need 2 bags of cement.', 'English')
    assert problem.value.code == 'ai_unavailable'


def test_mock_mode_requires_an_explicit_local_environment(monkeypatch):
    monkeypatch.setenv('VYNTRIX_ENVIRONMENT', 'production')
    monkeypatch.setenv('VYNTRIX_AI_MODE', 'mock')
    with pytest.raises(DomainError, match='service is unavailable'):
        extraction.extract_enquiry('I need 2 bags of cement.', 'English')
    monkeypatch.setenv('VYNTRIX_ENVIRONMENT', 'development')
    assert extraction.extract_enquiry('I need 2 bags of cement.', 'English').source == 'mock'


def test_gemini_structured_output_contract(monkeypatch):
    monkeypatch.setenv('VYNTRIX_AI_MODE', 'gemini')
    monkeypatch.setenv('GEMINI_API_KEY', 'test-gemini-key')
    monkeypatch.setenv('GEMINI_MODEL', 'gemini-2.5-flash')
    enquiry = 'എനിക്ക് 5 സിമന്റ് ബാഗുകൾ വേണം.'

    def transport(url, *, headers, json, timeout):
        assert url == 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent'
        assert headers['x-goog-api-key'] == 'test-gemini-key'
        assert enquiry in json['contents'][0]['parts'][0]['text']
        assert json['generationConfig']['responseMimeType'] == 'application/json'
        assert 'responseSchema' in json['generationConfig']
        assert timeout is not None
        return httpx.Response(200, request=httpx.Request('POST', url), json={
            'candidates': [{'content': {'parts': [{'text': json_module.dumps({
                'language': 'ml',
                'items': [{'requested': 'സിമന്റ്', 'quantity': 5, 'unit': 'bag'}],
            })}]}}],
        })

    import json as json_module
    monkeypatch.setattr(extraction.httpx, 'post', transport)
    output = extraction.extract_enquiry(enquiry, 'Malayalam')
    assert output.source == 'gemini' and output.language == 'ml'
    assert [(item.requested, item.quantity, item.unit) for item in output.items] == [('സിമന്റ്', 5, 'bag')]


def test_groq_structured_output_and_gemini_failover(monkeypatch):
    monkeypatch.setenv('VYNTRIX_AI_MODE', 'groq')
    monkeypatch.setenv('GROQ_API_KEY', 'test-groq-key')
    monkeypatch.setenv('GROQ_MODEL', 'llama-3.3-70b-versatile')
    enquiry = 'Need 4 bags of OPC cement.'

    def groq_transport(url, *, headers, json, timeout):
        assert url == 'https://api.groq.com/openai/v1/chat/completions'
        assert headers['Authorization'] == 'Bearer test-groq-key'
        assert json['model'] == 'llama-3.3-70b-versatile'
        assert json['response_format'] == {'type': 'json_object'}
        assert timeout is not None
        return httpx.Response(200, request=httpx.Request('POST', url), json={
            'choices': [{'message': {'content': '{"language":"en","items":[{"requested":"OPC cement","quantity":4,"unit":"bag"}]}'}}],
        })

    monkeypatch.setattr(extraction.httpx, 'post', groq_transport)
    direct = extraction.extract_enquiry(enquiry, 'English')
    assert direct.source == 'groq'
    assert [(item.requested, item.quantity, item.unit) for item in direct.items] == [('OPC cement', 4, 'bag')]

    monkeypatch.setenv('VYNTRIX_AI_MODE', 'gemini')
    monkeypatch.setenv('GEMINI_API_KEY', 'test-gemini-key')

    def gemini_fail_then_groq(url, *, headers, json, timeout):
        if 'generativelanguage.googleapis.com' in url:
            raise httpx.ReadTimeout('Simulated Gemini timeout')
        return groq_transport(url, headers=headers, json=json, timeout=timeout)

    monkeypatch.setattr(extraction.httpx, 'post', gemini_fail_then_groq)
    fallback = extraction.extract_enquiry(enquiry, 'English')
    assert fallback.source == 'groq'
    assert [(item.requested, item.quantity, item.unit) for item in fallback.items] == [('OPC cement', 4, 'bag')]

