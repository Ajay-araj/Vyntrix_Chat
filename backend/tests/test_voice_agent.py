import base64
import wave
from decimal import Decimal
from io import BytesIO
from types import SimpleNamespace

import httpx
import pytest

from app.services import agent, sarvam
from app.services.common import DomainError


def test_sarvam_supported_languages_include_telugu_and_marathi():
    codes = [item['code'] for item in sarvam.supported_languages()]
    assert codes == ['en-IN', 'kn-IN', 'ml-IN', 'hi-IN', 'ta-IN', 'te-IN', 'mr-IN']


def test_sarvam_stt_contract_and_auto_detect(monkeypatch):
    monkeypatch.setenv('SARVAM_API_KEY', 'test-sarvam-key')
    monkeypatch.setenv('SARVAM_STT_MODEL', 'saaras:v4')

    def transport(url, *, headers, files, data, timeout):
        assert url == 'https://api.sarvam.ai/speech-to-text'
        assert headers == {'api-subscription-key': 'test-sarvam-key'}
        assert files['file'] == ('voice.webm', b'webm-audio', 'audio/webm')
        assert data == {'model': 'saaras:v4', 'language_code': 'kn-IN', 'mode': 'transcribe'}
        assert timeout is not None
        return httpx.Response(200, request=httpx.Request('POST', url), json={
            'request_id': 'req-stt-1',
            'transcript': 'ನನಗೆ 10 ಸಿಮೆಂಟ್ ಬ್ಯಾಗ್ ಬೇಕು',
            'language_code': 'kn-IN',
            'language_probability': 0.99,
        })

    monkeypatch.setattr(sarvam.httpx, 'post', transport)
    result = sarvam.speech_to_text(
        b'webm-audio', filename='voice.webm', content_type='audio/webm;codecs=opus', language_code='kn-IN',
    )
    assert result['transcript'] == 'ನನಗೆ 10 ಸಿಮೆಂಟ್ ಬ್ಯಾಗ್ ಬೇಕು'
    assert result['language_code'] == 'kn-IN'
    assert result['model'] == 'saaras:v4'


def test_sarvam_tts_routes_malayalam_to_bulbul_v3_and_others_to_v4_flash(monkeypatch):
    monkeypatch.setenv('SARVAM_API_KEY', 'test-sarvam-key')
    monkeypatch.setenv('SARVAM_TTS_MODEL', 'bulbul:v4-flash')
    calls = []

    def transport(url, *, headers, json, timeout):
        assert url == 'https://api.sarvam.ai/text-to-speech'
        assert headers['api-subscription-key'] == 'test-sarvam-key'
        calls.append(json)
        return httpx.Response(200, request=httpx.Request('POST', url), json={
            'request_id': 'req-tts-1',
            'audios': [base64.b64encode(b'WAVDATA').decode('ascii')],
        })

    monkeypatch.setattr(sarvam.httpx, 'post', transport)

    tamil = sarvam.text_to_speech('வணக்கம் **Vyntrix**!', language_code='ta-IN')
    assert tamil['model'] == 'bulbul:v4-flash'
    assert tamil['speaker'] == 'aravind_ta_ads'
    assert calls[-1]['text'] == 'வணக்கம் Vyntrix!'

    malayalam = sarvam.text_to_speech('നമസ്കാരം', language_code='ml-IN')
    assert malayalam['model'] == 'bulbul:v3'
    assert malayalam['speaker'] == 'pooja'
    assert calls[-1]['language_code'] == 'ml-IN'


def test_sarvam_translate_and_lid_contracts(monkeypatch):
    monkeypatch.setenv('SARVAM_API_KEY', 'test-sarvam-key')

    def transport(url, *, headers, json, timeout):
        assert headers['api-subscription-key'] == 'test-sarvam-key'
        if url.endswith('/text-lid'):
            return httpx.Response(200, request=httpx.Request('POST', url), json={
                'language_code': 'hi-IN',
                'script_code': 'Deva',
            })
        assert url.endswith('/translate')
        assert json == {'input': 'I need cement', 'source_language_code': 'en-IN', 'target_language_code': 'hi-IN'}
        return httpx.Response(200, request=httpx.Request('POST', url), json={
            'translated_text': 'मुझे सीमेंट चाहिए',
            'source_language_code': 'en-IN',
        })

    monkeypatch.setattr(sarvam.httpx, 'post', transport)
    assert sarvam.identify_language('नमस्ते')['language_code'] == 'hi-IN'
    translated = sarvam.translate_text('I need cement', target_language_code='hi-IN', source_language_code='en-IN')
    assert translated['translated_text'] == 'मुझे सीमेंट चाहिए'


def test_sarvam_requires_api_key(monkeypatch):
    monkeypatch.delenv('SARVAM_API_KEY', raising=False)
    with pytest.raises(DomainError, match='not configured') as error:
        sarvam.speech_to_text(b'audio')
    assert error.value.code == 'voice_unavailable'


def test_gemini_agent_tool_calling_coordinates_catalogue_and_inventory(monkeypatch):
    monkeypatch.setenv('VYNTRIX_AI_MODE', 'gemini')
    monkeypatch.setenv('GEMINI_API_KEY', 'test-gemini-key')
    monkeypatch.setenv('GEMINI_MODEL', 'gemini-2.5-flash')

    fake_product = SimpleNamespace(
        id=42,
        sku='BLD-CEM50',
        name='OPC Cement 50 kg',
        category='Building Materials',
        unit='bag',
        unit_price=Decimal('410.00'),
        tax_percent=Decimal('28.00'),
        on_hand=120,
        reserved=20,
        available=100,
        active=True,
    )
    fake_shop = SimpleNamespace(
        business_id=1,
        business=SimpleNamespace(
            name='Suvarna Hardware',
            currency='INR',
            business_type='Hardware',
            preferred_language='Kannada',
        ),
        db=SimpleNamespace(),
        actor=SimpleNamespace(id=1, role='owner', name='Owner'),
    )

    monkeypatch.setattr(
        agent,
        'match_catalogue',
        lambda _shop, _q: (
            [{'product_id': 42, 'name': 'OPC Cement 50 kg', 'sku': 'BLD-CEM50',
              'confidence': 0.99, 'method': 'exact', 'reason': 'Exact match'}],
            {'product_id': 42},
            'Exact match',
        ),
    )
    monkeypatch.setattr(agent, 'get_product', lambda _shop, pid: fake_product if pid == 42 else None)

    turn_counter = {'n': 0}

    def gemini_transport(url, *, headers, json, timeout):
        assert url == 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent'
        assert headers['x-goog-api-key'] == 'test-gemini-key'
        turn_counter['n'] += 1
        if turn_counter['n'] == 1:
            assert json['tools'] == agent.AGENT_TOOLS
            return httpx.Response(200, request=httpx.Request('POST', url), json={
                'candidates': [{'content': {'parts': [
                    {'functionCall': {'name': 'search_catalogue', 'args': {'query': 'cement'}}}
                ]}}],
            })
        assert json['contents'][-1]['parts'][0]['functionResponse']['name'] == 'search_catalogue'
        return httpx.Response(200, request=httpx.Request('POST', url), json={
            'candidates': [{'content': {'parts': [
                {'text': 'OPC Cement 50 kg (BLD-CEM50) costs INR 410.00 per bag with 100 bags available.'}
            ]}}],
        })

    monkeypatch.setattr(agent.httpx, 'post', gemini_transport)
    result = agent.run_agent_chat(fake_shop, message='ಸಿಮೆಂಟ್ ಬೆಲೆ ಎಷ್ಟು?', preferred_language='kn-IN')
    assert result['provider'] == 'gemini'
    assert result['language_code'] == 'kn-IN'
    assert '410.00' in result['reply']
    assert result['tool_calls'][0]['name'] == 'search_catalogue'
    assert result['matched_products'][0]['sku'] == 'BLD-CEM50'
    assert result['matched_products'][0]['available'] == 100


def test_voice_and_chat_fastapi_routes_without_db(monkeypatch):
    from fastapi.testclient import TestClient
    from app import dependencies
    from app.main import app

    monkeypatch.setenv('SARVAM_API_KEY', 'test-sarvam-key')
    monkeypatch.setenv('VYNTRIX_AI_MODE', 'gemini')
    monkeypatch.setenv('GEMINI_API_KEY', 'test-gemini-key')

    fake_db = SimpleNamespace(commit=lambda: None, flush=lambda: None)
    fake_shop = SimpleNamespace(
        business_id=1,
        business=SimpleNamespace(name='Suvarna Hardware', currency='INR', business_type='Hardware', preferred_language='Kannada'),
        db=fake_db,
        actor=SimpleNamespace(id=1, role='owner', name='Owner'),
    )
    app.dependency_overrides[dependencies.current_shop] = lambda: fake_shop

    def fake_http_post(url, **kwargs):
        if url.endswith('/speech-to-text'):
            return httpx.Response(200, request=httpx.Request('POST', url), json={
                'request_id': 'r1',
                'transcript': 'എനിക്ക് സിമന്റ് വില അറിയണം',
                'language_code': 'ml-IN',
            })
        if url.endswith('/text-to-speech'):
            assert kwargs['json']['model'] == 'bulbul:v3'
            return httpx.Response(200, request=httpx.Request('POST', url), json={
                'request_id': 'r2',
                'audios': [base64.b64encode(b'WAV').decode('ascii')],
            })
        if 'generativelanguage.googleapis.com' in url:
            return httpx.Response(200, request=httpx.Request('POST', url), json={
                'candidates': [{'content': {'parts': [{'text': 'സിമന്റ് ബാഗിന് INR 410 ആണ്.'}]}}],
            })
        raise AssertionError(f'Unexpected URL {url}')

    monkeypatch.setattr(httpx, 'post', fake_http_post)

    try:
        with TestClient(app) as client:
            langs = client.get('/api/v1/voice/languages')
            assert langs.status_code == 200
            assert [row['code'] for row in langs.json()['languages']] == [
                'en-IN', 'kn-IN', 'ml-IN', 'hi-IN', 'ta-IN', 'te-IN', 'mr-IN',
            ]

            stt = client.post(
                '/api/v1/voice/stt',
                files={'file': ('enquiry.webm', b'audio-bytes', 'audio/webm')},
                data={'language_code': 'ml-IN', 'mode': 'transcribe'},
            )
            assert stt.status_code == 200
            assert stt.json()['transcript'] == 'എനിക്ക് സിമന്റ് വില അറിയണം'

            chat = client.post('/api/v1/chat', json={
                'message': stt.json()['transcript'],
                'preferred_language': 'ml-IN',
                'speak_response': True,
            })
            assert chat.status_code == 200, chat.text
            body = chat.json()
            assert body['provider'] == 'gemini'
            assert body['tts_model'] == 'bulbul:v3'
            assert body['audio_base64'] == base64.b64encode(b'WAV').decode('ascii')
    finally:
        app.dependency_overrides.pop(dependencies.current_shop, None)


def test_voice_and_chat_endpoints_integration(client_db, monkeypatch):
    client, _ = client_db
    monkeypatch.setenv('SARVAM_API_KEY', 'test-sarvam-key')

    def fake_sarvam_post(url, *, headers, **kwargs):
        if url.endswith('/speech-to-text'):
            return httpx.Response(200, request=httpx.Request('POST', url), json={
                'request_id': 'r1',
                'transcript': 'I need 2 bags of cement',
                'language_code': 'en-IN',
            })
        if url.endswith('/text-to-speech'):
            return httpx.Response(200, request=httpx.Request('POST', url), json={
                'request_id': 'r2',
                'audios': [base64.b64encode(b'WAV').decode('ascii')],
            })
        raise AssertionError(f'Unexpected URL {url}')

    monkeypatch.setattr(sarvam.httpx, 'post', fake_sarvam_post)

    langs = client.get('/api/v1/voice/languages')
    assert langs.status_code == 200
    assert langs.json()['voice_provider'] == 'sarvam'

    stt = client.post(
        '/api/v1/voice/stt',
        files={'file': ('enquiry.webm', b'audio-bytes', 'audio/webm')},
        data={'language_code': 'en-IN', 'mode': 'transcribe'},
    )
    assert stt.status_code == 200
    assert stt.json()['transcript'] == 'I need 2 bags of cement'

    chat = client.post('/api/v1/chat', json={
        'message': stt.json()['transcript'],
        'preferred_language': 'en-IN',
        'create_enquiry': True,
        'speak_response': True,
    })
    assert chat.status_code == 200, chat.text
    body = chat.json()
    assert body['enquiry'] is not None
    assert body['quotation'] is not None
    assert body['audio_base64'] is not None


def test_thread_language_switch_reaches_agent_and_sarvam(client_db, monkeypatch):
    client, _ = client_db
    monkeypatch.setenv('SARVAM_API_KEY', 'test-sarvam-key')
    monkeypatch.setenv('SARVAM_TTS_MODEL', 'bulbul:v4-flash')

    cases = [
        ('en-IN', 'simran_en_customer', 'simran', 'I need cement', 'A', 'z'),
        ('hi-IN', 'kavya_hi_conversational', 'kavya', 'मुझे सीमेंट चाहिए', '\u0900', '\u097f'),
        ('te-IN', 'kavitha_te_conversation', 'kavitha', 'నాకు సిమెంట్ కావాలి', '\u0c00', '\u0c7f'),
    ]
    calls = []

    def sarvam_post(url, **kwargs):
        if url.endswith('/speech-to-text'):
            language = kwargs['data']['language_code']
            calls.append(('stt', language))
            text = next(row[3] for row in cases if row[0] == language)
            return httpx.Response(200, request=httpx.Request('POST', url),
                                  json={'transcript': text, 'language_code': language})
        assert url.endswith('/text-to-speech')
        data = kwargs['json']
        calls.append(('tts', data['language_code'], data['speaker']))
        return httpx.Response(200, request=httpx.Request('POST', url), json={'audios': ['V0FW']})

    monkeypatch.setattr(sarvam.httpx, 'post', sarvam_post)
    thread_id = None
    for language, speaker, legacy_speaker, _, start, end in cases:
        assert sarvam.resolve_tts_config(language) == ('bulbul:v4-flash', speaker)
        with monkeypatch.context() as legacy:
            legacy.setenv('SARVAM_TTS_MODEL', 'bulbul:v3')
            assert sarvam.resolve_tts_config(language) == ('bulbul:v3', legacy_speaker)
        transcript = client.post('/api/v1/voice/transcribe',
                                 files={'audio': ('recording.webm', b'audio', 'audio/webm')},
                                 data={'language': language})
        assert transcript.status_code == 200
        response = client.post('/api/v1/chat/messages', json={
            'thread_id': thread_id, 'message': transcript.json()['transcript'], 'language': language,
        })
        assert response.status_code == 200
        result = response.json()
        assert result['thread_id'] == (thread_id or result['thread_id'])
        thread_id = result['thread_id']
        reply = result['assistant_message']
        assert reply['language'] == language
        assert any(start <= character <= end for character in reply['content'])
        audio = client.post('/api/v1/voice/synthesize', json={'text': reply['content'], 'language': reply['language']})
        assert audio.status_code == 200
        assert calls[-2:] == [('stt', language), ('tts', language, speaker)]
    saved = client.get(f'/api/v1/chat/threads/{thread_id}').json()
    assert [message['language'] for message in saved['messages'][1::2]] == [row[0] for row in cases]


def test_recording_transcription_retries_with_language_detection(client_db, monkeypatch):
    client, _ = client_db
    monkeypatch.setenv('SARVAM_API_KEY', 'test-sarvam-key')
    calls = []

    def transcribe(url, *, files, data, **kwargs):
        calls.append(data['language_code'])
        assert files['file'] == ('recording.wav', b'clip', 'audio/wav')
        recovered = data['language_code'] == 'unknown' and len(calls) == 2
        return httpx.Response(200, request=httpx.Request('POST', url), json={
            'transcript': 'నాకు సిమెంట్ కావాలి' if recovered else '',
            'language_code': 'te-IN' if recovered else None,
        })

    monkeypatch.setattr(sarvam.httpx, 'post', transcribe)
    url = '/api/v1/voice/transcribe'
    clip = {'audio': ('recording.wav', b'clip', 'audio/wav')}
    recovered = client.post(url, files=clip, data={'language': 'en-IN'})
    assert recovered.status_code == 200
    assert recovered.json()['language'] == 'te-IN'
    assert recovered.json()['transcript'] == 'నాకు సిమెంట్ కావాలి'
    assert calls == ['en-IN', 'unknown']

    for language, expected in [('hi-IN', ['hi-IN', 'unknown']), ('auto', ['unknown'])]:
        offset = len(calls)
        silent = client.post(url, files=clip, data={'language': language})
        assert silent.status_code == 422
        assert silent.json()['error']['code'] == 'no_speech_detected'
        assert calls[offset:] == expected


def test_silent_pcm_recording_does_not_call_sarvam(client_db, monkeypatch):
    client, _ = client_db
    clip = BytesIO()
    with wave.open(clip, 'wb') as wav:
        wav.setparams((1, 2, 16000, 0, 'NONE', 'not compressed'))
        wav.writeframes(bytes(32000))

    def unexpected_call(*args, **kwargs):
        pytest.fail('Silent input must be rejected before calling Sarvam.')

    monkeypatch.setenv('SARVAM_API_KEY', 'test-sarvam-key')
    monkeypatch.setattr(sarvam.httpx, 'post', unexpected_call)
    response = client.post('/api/v1/voice/transcribe', data={'language': 'en-IN'},
                           files={'audio': ('silence.wav', clip.getvalue(), 'audio/wav')})
    assert response.status_code == 422
    assert response.json()['error']['code'] == 'silent_recording'


def test_disconnected_chat_rolls_back_turn_and_workspace_changes(client_db, monkeypatch):
    from fastapi import Request
    from app import chat_routes

    client, _ = client_db
    run_agent = chat_routes.run_agent_chat

    def agent_with_workflow(shop, **kwargs):
        return run_agent(shop, create_enquiry_flag=True, **kwargs)

    async def disconnected(_request):
        return True

    monkeypatch.setattr(chat_routes, 'run_agent_chat', agent_with_workflow)
    monkeypatch.setattr(Request, 'is_disconnected', disconnected)
    enquiry_path = '/api/v1/enquiries'
    before = client.get(enquiry_path).json()
    threads = client.get('/api/v1/chat/threads').json()

    stopped = client.post('/api/v1/chat/messages', json={'message': 'I need 2 bags of cement'})
    assert stopped.status_code == 499
    assert stopped.json()['error']['code'] == 'chat_stopped'
    assert client.get('/api/v1/chat/threads').json() == threads
    assert client.get(enquiry_path).json() == before


def test_voice_stt_errors_and_chat_tts_graceful_degradation(monkeypatch):
    from fastapi.testclient import TestClient
    from app import dependencies
    from app.main import app

    monkeypatch.setenv('SARVAM_API_KEY', 'test-sarvam-key')
    monkeypatch.setenv('VYNTRIX_AI_MODE', 'gemini')
    monkeypatch.setenv('GEMINI_API_KEY', 'test-gemini-key')

    fake_db = SimpleNamespace(commit=lambda: None, flush=lambda: None)
    fake_shop = SimpleNamespace(
        business_id=1,
        business=SimpleNamespace(name='Suvarna Hardware', currency='INR', business_type='Hardware', preferred_language='English'),
        db=fake_db,
        actor=SimpleNamespace(id=1, role='owner', name='Owner'),
    )
    app.dependency_overrides[dependencies.current_shop] = lambda: fake_shop

    def failing_sarvam_and_ok_gemini(url, **kwargs):
        if url.endswith('/speech-to-text'):
            raise httpx.ReadTimeout('Simulated STT timeout')
        if url.endswith('/text-to-speech'):
            return httpx.Response(502, request=httpx.Request('POST', url), json={'error': 'bad gateway'})
        if 'generativelanguage.googleapis.com' in url:
            return httpx.Response(200, request=httpx.Request('POST', url), json={
                'candidates': [{'content': {'parts': [{'text': 'Cement is INR 390.00 per bag.'}]}}],
            })
        raise AssertionError(f'Unexpected URL {url}')

    monkeypatch.setattr(httpx, 'post', failing_sarvam_and_ok_gemini)

    try:
        with TestClient(app) as client:
            empty_stt = client.post(
                '/api/v1/voice/stt',
                files={'file': ('empty.wav', b'', 'audio/wav')},
                data={'language_code': 'en-IN'},
            )
            assert empty_stt.status_code == 422
            assert empty_stt.json()['error']['code'] == 'empty_audio'

            timeout_stt = client.post(
                '/api/v1/voice/stt',
                files={'file': ('clip.wav', b'bad-audio', 'audio/wav')},
                data={'language_code': 'en-IN'},
            )
            assert timeout_stt.status_code == 503
            assert timeout_stt.json()['error']['code'] == 'voice_unavailable'

            chat = client.post('/api/v1/chat', json={
                'message': 'Cement price?',
                'preferred_language': 'en-IN',
                'speak_response': True,
            })
            assert chat.status_code == 200
            body = chat.json()
            assert body['reply'] == 'Cement is INR 390.00 per bag.'
            assert body['audio_base64'] is None
            assert body['tts_error'] == 'Sarvam text-to-speech is temporarily unavailable.'
    finally:
        app.dependency_overrides.pop(dependencies.current_shop, None)
