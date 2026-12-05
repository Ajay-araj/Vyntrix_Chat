from uuid import uuid4

from fastapi.testclient import TestClient

from app import customer_chat_routes
from app.chat_routes import Synthesis, Transcription
from app.main import app


def register_customer(client):
    result = client.post('/api/v1/auth/register-customer', json={
        'name': 'Assistant Test Customer',
        'email': f'customer-{uuid4().hex[:12]}@example.com',
        'password': uuid4().hex,
    })
    assert result.status_code == 201


def test_customer_assistant_history_voice_and_account_isolation(client_db, monkeypatch):
    owner, _ = client_db
    path = '/api/v1/customer/chat'
    assert owner.get(path + '/threads').status_code == 403

    calls = []

    def reply(history, language):
        calls.append((history, language))
        return 'మీ అభ్యర్థన రాయడంలో సహాయం చేస్తాను.'

    monkeypatch.setattr(customer_chat_routes, 'customer_reply', reply)
    monkeypatch.setattr(customer_chat_routes, 'transcribe_upload', lambda audio, language:
                        Transcription(transcript='సిమెంట్ కావాలి', language=language))
    monkeypatch.setattr(customer_chat_routes, 'synthesize_audio', lambda payload:
                        Synthesis(audio_url='data:audio/wav;base64,V0FW'))

    with TestClient(app) as first, TestClient(app) as other:
        assert first.get(path + '/threads').status_code == 401
        register_customer(first)
        register_customer(other)
        assert first.get('/api/v1/chat/threads').status_code == 403

        sent = first.post(path + '/messages', json={'message': 'Help me write a request.', 'language': 'te-IN'})
        assert sent.status_code == 200
        data = sent.json()
        thread_id = data['thread_id']
        thread_url = path + '/threads/' + thread_id
        assert data['assistant_message']['language'] == 'te-IN'
        assert data['assistant_message']['structured'] == []
        assert other.get(path + '/threads').json() == []
        assert other.get(thread_url).status_code == 404
        assert other.post(path + '/messages', json={'thread_id': thread_id, 'message': 'Continue'}).status_code == 404
        assert other.delete(thread_url).status_code == 404

        saved = first.get(thread_url).json()
        assert saved['messages'] == [data['message'], data['assistant_message']]
        follow_up = first.post(path + '/messages', json={'thread_id': thread_id, 'message': 'Add the quantity.'})
        assert follow_up.status_code == 200
        assert calls[-1][1] == 'te-IN'
        assert [turn['role'] for turn in calls[-1][0]] == ['user', 'assistant', 'user']

        voice_url = '/api/v1/customer/voice'
        assert owner.post(voice_url + '/synthesize', json={'text': 'Hello'}).status_code == 403
        transcript = first.post(voice_url + '/transcribe', files={'audio': ('test.webm', b'fixture')},
                                data={'language': 'te-IN'})
        assert transcript.json()['transcript'] == 'సిమెంట్ కావాలి'
        assert first.post(voice_url + '/synthesize', json={'text': 'సిమెంట్', 'language': 'te-IN'}).status_code == 200
        assert first.delete(thread_url).status_code == 204
        assert first.get(thread_url).status_code == 404
