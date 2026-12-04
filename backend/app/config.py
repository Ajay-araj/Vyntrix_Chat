import os


LOCAL_ENVIRONMENTS = {'demo', 'development', 'test'}


def environment() -> str:
    return os.getenv('VYNTRIX_ENVIRONMENT', 'production').strip().lower()


def local_workspace() -> bool:
    return environment() in LOCAL_ENVIRONMENTS


def allowed_origins() -> list[str]:
    origins = [origin.strip().rstrip('/') for origin in os.getenv('VYNTRIX_ALLOWED_ORIGINS', '').split(',') if origin.strip()]
    if any(not origin.startswith(('https://', 'http://')) or '*' in origin for origin in origins):
        raise ValueError('VYNTRIX_ALLOWED_ORIGINS must contain exact HTTP or HTTPS origins.')
    return origins


def analysis_provider() -> str:
    mode = os.getenv('VYNTRIX_AI_MODE', 'openai').strip().lower()
    if mode == 'mock' and local_workspace():
        return 'mock'
    if mode == 'openai' and os.getenv('OPENAI_API_KEY', '').strip() and os.getenv('OPENAI_MODEL', '').strip():
        return 'openai'
    if mode == 'ollama' and os.getenv('OLLAMA_URL', '').strip() and os.getenv('OLLAMA_MODEL', '').strip():
        return 'ollama'
    return 'unavailable'

