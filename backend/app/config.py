import os
from pathlib import Path

from dotenv import load_dotenv

_ROOT = Path(__file__).resolve().parents[2]
load_dotenv(_ROOT / '.env')
load_dotenv(_ROOT / 'backend' / '.env')


LOCAL_ENVIRONMENTS = {'demo', 'development', 'test'}


def environment() -> str:
    return os.getenv('VYNTRIX_ENVIRONMENT', 'production').strip().lower()


def local_workspace() -> bool:
    return environment() in LOCAL_ENVIRONMENTS


def demo_login_enabled() -> bool:
    return os.getenv('VYNTRIX_DEMO_LOGIN', '').strip().lower() == 'true'


def allowed_origins() -> list[str]:
    origins = [origin.strip().rstrip('/') for origin in os.getenv('VYNTRIX_ALLOWED_ORIGINS', '').split(',') if origin.strip()]
    if any(not origin.startswith(('https://', 'http://')) or '*' in origin for origin in origins):
        raise ValueError('VYNTRIX_ALLOWED_ORIGINS must contain exact HTTP or HTTPS origins.')
    return origins


def _clean_env(name: str, default: str = '') -> str:
    return os.getenv(name, default).strip().strip('"').strip("'")


def gemini_api_key() -> str:
    return _clean_env('GEMINI_API_KEY')


def gemini_model() -> str:
    return _clean_env('GEMINI_MODEL', 'gemini-3.5-flash-lite') or 'gemini-3.5-flash-lite'


def gemini_embed_model() -> str:
    return _clean_env('GEMINI_EMBED_MODEL')


def groq_api_key() -> str:
    return _clean_env('GROQ_API_KEY')


def groq_model() -> str:
    return _clean_env('GROQ_MODEL', 'llama-3.3-70b-versatile') or 'llama-3.3-70b-versatile'


def sarvam_api_key() -> str:
    return _clean_env('SARVAM_API_KEY')


def sarvam_stt_model() -> str:
    return os.getenv('SARVAM_STT_MODEL', 'saaras:v4').strip() or 'saaras:v4'


def sarvam_tts_model() -> str:
    return os.getenv('SARVAM_TTS_MODEL', 'bulbul:v4-flash').strip() or 'bulbul:v4-flash'


def voice_provider() -> str:
    return 'sarvam' if sarvam_api_key() else 'unavailable'


def analysis_provider() -> str:
    mode = os.getenv('VYNTRIX_AI_MODE', '').strip().lower()
    if not mode:
        if gemini_api_key():
            return 'gemini'
        if groq_api_key() and groq_model():
            return 'groq'
        if os.getenv('OPENAI_API_KEY', '').strip() and os.getenv('OPENAI_MODEL', '').strip():
            return 'openai'
        return 'unavailable'
    if mode == 'mock' and local_workspace():
        return 'mock'
    if mode == 'gemini' and gemini_api_key() and gemini_model():
        return 'gemini'
    if mode == 'groq' and groq_api_key() and groq_model():
        return 'groq'
    if mode == 'openai' and os.getenv('OPENAI_API_KEY', '').strip() and os.getenv('OPENAI_MODEL', '').strip():
        return 'openai'
    if mode == 'ollama' and os.getenv('OLLAMA_URL', '').strip() and os.getenv('OLLAMA_MODEL', '').strip():
        return 'ollama'
    return 'unavailable'

