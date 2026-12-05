import re
from dataclasses import dataclass

import httpx

from app.config import sarvam_api_key, sarvam_stt_model, sarvam_tts_model
from app.services.common import DomainError


SARVAM_BASE_URL = 'https://api.sarvam.ai'
MAX_AUDIO_BYTES = 10 * 1024 * 1024
MAX_TTS_CHARS = 2400

ALLOWED_STT_MODES = {'transcribe', 'translate', 'verbatim', 'translit', 'codemix'}
ALLOWED_AUDIO_CODECS = {'wav', 'mp3'}


@dataclass(frozen=True)
class LanguageProfile:
    code: str
    short_code: str
    name: str
    native_name: str
    v4_speaker: str | None
    v3_speaker: str


PRIORITIZED_LANGUAGES: tuple[LanguageProfile, ...] = (
    LanguageProfile('en-IN', 'en', 'English', 'English', 'simran_en_customer', 'simran'),
    LanguageProfile('kn-IN', 'kn', 'Kannada', 'ಕನ್ನಡ', 'chaitra_kn_conversation', 'shubh'),
    LanguageProfile('ml-IN', 'ml', 'Malayalam', 'മലയാളം', None, 'pooja'),
    LanguageProfile('hi-IN', 'hi', 'Hindi', 'हिन्दी', 'kavya_hi_conversational', 'kavya'),
    LanguageProfile('ta-IN', 'ta', 'Tamil', 'தமிழ்', 'aravind_ta_ads', 'ritu'),
    LanguageProfile('te-IN', 'te', 'Telugu', 'తెలుగు', 'kavitha_te_conversation', 'kavitha'),
    LanguageProfile('mr-IN', 'mr', 'Marathi', 'मराठी', 'ishita_mr_conversational', 'ishita'),
)

LANGUAGE_BY_CODE = {item.code: item for item in PRIORITIZED_LANGUAGES}
LANGUAGE_BY_SHORT = {item.short_code: item for item in PRIORITIZED_LANGUAGES}

EXTRA_TTS_CODES = {'bn-IN', 'gu-IN', 'pa-IN', 'od-IN'}
EXTRA_STT_CODES = EXTRA_TTS_CODES | {
    'as-IN', 'ur-IN', 'ne-IN', 'kok-IN', 'ks-IN', 'sd-IN',
    'sa-IN', 'sat-IN', 'mni-IN', 'brx-IN', 'mai-IN', 'doi-IN',
}

V3_SPEAKERS = {
    'shubh', 'aditya', 'ritu', 'priya', 'neha', 'rahul', 'pooja', 'rohan', 'simran', 'kavya',
    'amit', 'dev', 'ishita', 'shreya', 'ratan', 'varun', 'manan', 'sumit', 'roopa', 'kabir',
    'aayan', 'ashutosh', 'advait', 'anand', 'tanya', 'tarun', 'sunny', 'mani', 'gokul', 'vijay',
    'shruti', 'suhani', 'mohit', 'kavitha', 'rehan', 'soham', 'rupali',
}


def normalize_bcp47(language: str | None, *, allow_unknown: bool = False) -> str:
    raw = (language or '').strip()
    if not raw or raw.lower() in {'unknown', 'auto'}:
        return 'unknown' if allow_unknown else 'en-IN'
    if raw in LANGUAGE_BY_CODE or raw in EXTRA_STT_CODES:
        return raw
    lowered = raw.lower()
    if lowered in LANGUAGE_BY_SHORT:
        return LANGUAGE_BY_SHORT[lowered].code
    region_code = f'{lowered}-IN'
    if region_code in EXTRA_STT_CODES:
        return region_code
    for item in PRIORITIZED_LANGUAGES:
        if lowered == item.name.lower():
            return item.code
    for code in set(LANGUAGE_BY_CODE) | EXTRA_STT_CODES:
        if lowered == code.lower():
            return code
    raise DomainError(422, 'unsupported_language', f'Unsupported language code: {raw}')


def short_language_code(language: str | None) -> str:
    raw = (language or '').strip()
    if not raw or raw.lower() in {'unknown', 'auto'}:
        return 'unknown'
    if raw in LANGUAGE_BY_SHORT:
        return raw
    if raw in LANGUAGE_BY_CODE:
        return LANGUAGE_BY_CODE[raw].short_code
    lowered = raw.lower()
    if lowered in LANGUAGE_BY_SHORT:
        return lowered
    for item in PRIORITIZED_LANGUAGES:
        if lowered == item.name.lower() or lowered == item.code.lower():
            return item.short_code
    return lowered.split('-')[0] if '-' in lowered else 'unknown'


def supported_languages() -> list[dict]:
    items = []
    for entry in PRIORITIZED_LANGUAGES:
        tts_model, speaker = resolve_tts_config(entry.code)
        items.append({
            'code': entry.code,
            'short_code': entry.short_code,
            'name': entry.name,
            'native_name': entry.native_name,
            'stt_model': sarvam_stt_model(),
            'tts_model': tts_model,
            'default_speaker': speaker,
        })
    return items


def _sarvam_headers() -> dict[str, str]:
    key = sarvam_api_key()
    if not key:
        raise DomainError(
            503,
            'voice_unavailable',
            'Sarvam AI voice service is not configured. Set SARVAM_API_KEY on the server.',
        )
    return {'api-subscription-key': key}


def _clean_tts_text(text: str) -> str:
    cleaned = re.sub(r'```[\s\S]*?```', ' ', text)
    cleaned = re.sub(r'[`*_#]+', '', cleaned)
    cleaned = re.sub(r'\s+', ' ', cleaned).strip()
    if len(cleaned) <= MAX_TTS_CHARS:
        return cleaned
    clipped = cleaned[:MAX_TTS_CHARS]
    for sep in ('. ', '। ', '? ', '! ', '\n', ', '):
        idx = clipped.rfind(sep)
        if idx >= MAX_TTS_CHARS // 2:
            return clipped[: idx + 1].strip()
    return clipped.strip()


def resolve_tts_config(language_code: str, speaker: str | None = None) -> tuple[str, str]:
    code = normalize_bcp47(language_code, allow_unknown=False)
    if code not in LANGUAGE_BY_CODE and code not in EXTRA_TTS_CODES:
        raise DomainError(422, 'unsupported_tts_language', f'Sarvam TTS does not support {code}.')
    configured_model = sarvam_tts_model()
    profile = LANGUAGE_BY_CODE.get(code)
    chosen_speaker = (speaker or '').strip() or None

    # Use a v3 voice when the selected language has no configured v4 persona.
    if configured_model == 'bulbul:v4-flash' and (
        code in {'ml-IN', 'od-IN'}
        or chosen_speaker in V3_SPEAKERS
        or (not chosen_speaker and (not profile or not profile.v4_speaker))
    ):
        model = 'bulbul:v3'
    elif configured_model in {'bulbul:v3', 'bulbul:v4-flash'}:
        model = configured_model
    else:
        model = 'bulbul:v3'

    if model == 'bulbul:v4-flash':
        if not chosen_speaker:
            chosen_speaker = profile.v4_speaker
    else:
        if not chosen_speaker:
            chosen_speaker = profile.v3_speaker if profile else 'shubh'
    return model, chosen_speaker


def speech_to_text(
    audio_bytes: bytes,
    *,
    filename: str = 'recording.webm',
    content_type: str = 'audio/webm',
    language_code: str = 'unknown',
    mode: str = 'transcribe',
) -> dict:
    if not audio_bytes:
        raise DomainError(422, 'empty_audio', 'No audio was recorded. Please speak and try again.')
    if len(audio_bytes) > MAX_AUDIO_BYTES:
        raise DomainError(413, 'audio_too_large', 'Audio clip exceeds the 10 MB limit. Keep voice messages under 30 seconds.')
    if mode not in ALLOWED_STT_MODES:
        raise DomainError(422, 'invalid_stt_mode', f'Unsupported STT mode: {mode}')

    bcp47 = normalize_bcp47(language_code, allow_unknown=True)
    model = sarvam_stt_model()
    headers = _sarvam_headers()
    # MediaRecorder can include a codecs parameter; Sarvam matches the base MIME type.
    media_type = content_type.partition(';')[0].strip().lower() or 'application/octet-stream'
    try:
        response = httpx.post(
            f'{SARVAM_BASE_URL}/speech-to-text',
            headers=headers,
            files={'file': (filename or 'recording.webm', audio_bytes, media_type)},
            data={'model': model, 'language_code': bcp47, 'mode': mode},
            timeout=httpx.Timeout(30.0, connect=6.0),
        )
        response.raise_for_status()
        payload = response.json()
    except DomainError:
        raise
    except (httpx.HTTPError, ValueError, TypeError):
        raise DomainError(
            503,
            'voice_unavailable',
            'Sarvam speech-to-text could not process the audio. Please try again or type your message.',
        ) from None

    transcript = str(payload.get('transcript') or '').strip()
    detected = payload.get('language_code') or (None if bcp47 == 'unknown' else bcp47)
    return {
        'transcript': transcript,
        'language_code': detected or 'en-IN',
        'language_probability': payload.get('language_probability'),
        'model': model,
        'mode': mode,
        'request_id': payload.get('request_id'),
    }


def text_to_speech(
    text: str,
    *,
    language_code: str = 'en-IN',
    speaker: str | None = None,
    pace: float = 1.0,
    output_audio_codec: str = 'wav',
) -> dict:
    clean_text = _clean_tts_text(text)
    if not clean_text:
        raise DomainError(422, 'empty_tts_text', 'Provide non-empty text to synthesize speech.')
    codec = output_audio_codec.lower().strip()
    if codec not in ALLOWED_AUDIO_CODECS:
        raise DomainError(422, 'invalid_audio_codec', 'Supported audio codecs are wav and mp3.')
    clamped_pace = max(0.5, min(2.0, float(pace)))
    bcp47 = normalize_bcp47(language_code, allow_unknown=False)
    model, chosen_speaker = resolve_tts_config(bcp47, speaker=speaker)
    headers = {**_sarvam_headers(), 'Content-Type': 'application/json'}

    try:
        response = httpx.post(
            f'{SARVAM_BASE_URL}/text-to-speech',
            headers=headers,
            json={
                'text': clean_text,
                'language_code': bcp47,
                'model': model,
                'speaker': chosen_speaker,
                'pace': clamped_pace,
                'output_audio_codec': codec,
            },
            timeout=httpx.Timeout(30.0, connect=6.0),
        )
        response.raise_for_status()
        payload = response.json()
    except DomainError:
        raise
    except (httpx.HTTPError, ValueError, TypeError):
        raise DomainError(
            503,
            'voice_unavailable',
            'Sarvam text-to-speech is temporarily unavailable.',
        ) from None

    audios = payload.get('audios') or []
    if not audios or not isinstance(audios[0], str):
        raise DomainError(503, 'voice_unavailable', 'Sarvam text-to-speech returned no audio.')

    return {
        'audio_base64': audios[0],
        'mime_type': 'audio/mpeg' if codec == 'mp3' else 'audio/wav',
        'model': model,
        'speaker': chosen_speaker,
        'language_code': bcp47,
        'request_id': payload.get('request_id'),
    }


def identify_language(text: str) -> dict:
    snippet = text.strip()[:1000]
    if not snippet:
        raise DomainError(422, 'empty_text', 'Provide text to identify its language.')
    headers = {**_sarvam_headers(), 'Content-Type': 'application/json'}
    try:
        response = httpx.post(
            f'{SARVAM_BASE_URL}/text-lid',
            headers=headers,
            json={'input': snippet},
            timeout=httpx.Timeout(15.0, connect=5.0),
        )
        response.raise_for_status()
        payload = response.json()
    except (httpx.HTTPError, ValueError, TypeError):
        raise DomainError(503, 'voice_unavailable', 'Sarvam language identification is temporarily unavailable.') from None
    return {
        'language_code': payload.get('language_code') or 'unknown',
        'script_code': payload.get('script_code'),
    }


def translate_text(
    text: str,
    *,
    target_language_code: str,
    source_language_code: str = 'auto',
) -> dict:
    snippet = text.strip()
    if not snippet:
        raise DomainError(422, 'empty_text', 'Provide text to translate.')
    target = normalize_bcp47(target_language_code, allow_unknown=False)
    source = 'auto' if source_language_code.strip().lower() in {'auto', 'unknown', ''} else normalize_bcp47(source_language_code)
    headers = {**_sarvam_headers(), 'Content-Type': 'application/json'}
    try:
        response = httpx.post(
            f'{SARVAM_BASE_URL}/translate',
            headers=headers,
            json={
                'input': snippet[:2000],
                'source_language_code': source,
                'target_language_code': target,
            },
            timeout=httpx.Timeout(20.0, connect=5.0),
        )
        response.raise_for_status()
        payload = response.json()
    except (httpx.HTTPError, ValueError, TypeError):
        raise DomainError(503, 'voice_unavailable', 'Sarvam translation is temporarily unavailable.') from None
    return {
        'translated_text': payload.get('translated_text') or '',
        'source_language_code': payload.get('source_language_code') or source,
        'target_language_code': target,
    }
