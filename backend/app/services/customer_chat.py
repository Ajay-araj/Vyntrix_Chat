import httpx

from app.config import analysis_provider, gemini_api_key, gemini_model, groq_api_key, groq_model
from app.services.common import DomainError
from app.services.sarvam import LANGUAGE_BY_CODE


_HELP_GUIDE = (
    'You are the VYNTRIX customer assistant. Help a customer prepare a product enquiry, understand '
    'quotations, compare offers, and use the customer account. Customers can manage their own contact '
    'details in Profile. Give practical steps and ask clear follow-up questions. You have no access to any '
    'business catalogue, pricing, inventory, customer records, orders, or quotation status. Do not invent '
    'specific prices, availability, shop names, or claim to have sent an enquiry, created an order, '
    'or changed an account. You can draft a request for the customer to copy and send.'
)


def customer_reply(history: list[dict[str, str]], language: str) -> str:
    profile = LANGUAGE_BY_CODE.get(language)
    system = f'{_HELP_GUIDE} Answer in {profile.name if profile else language} using its native script.'
    if analysis_provider() == 'mock':
        replies = {
            'hi-IN': 'उत्पाद का नाम, मात्रा और ज़रूरी जानकारी बताइए। मैं दुकान को भेजने के लिए अनुरोध तैयार करने में मदद कर सकता हूँ।',
            'te-IN': 'ఉత్పత్తి పేరు, పరిమాణం, అవసరమైన వివరాలు చెప్పండి. దుకాణానికి పంపే అభ్యర్థనను సిద్ధం చేయడంలో సహాయం చేస్తాను.',
        }
        return replies.get(language, 'Tell me the product name, quantity, and any specifications. I can help draft a request for the shop.')

    timeout = httpx.Timeout(20.0, connect=5.0)
    providers = ('groq', 'gemini') if analysis_provider() == 'groq' else ('gemini', 'groq')
    for provider in providers:
        try:
            if provider == 'gemini' and (key := gemini_api_key()):
                response = httpx.post(
                    f'https://generativelanguage.googleapis.com/v1beta/models/{gemini_model()}:generateContent',
                    headers={'x-goog-api-key': key},
                    json={
                        'systemInstruction': {'parts': [{'text': system}]},
                        'contents': [{'role': 'model' if turn['role'] == 'assistant' else 'user',
                                      'parts': [{'text': turn['content']}]} for turn in history],
                        'generationConfig': {'temperature': 0.3, 'maxOutputTokens': 768},
                    },
                    timeout=timeout,
                )
                response.raise_for_status()
                parts = response.json()['candidates'][0]['content']['parts']
                reply = '\n'.join(part.get('text', '') for part in parts if not part.get('thought')).strip()
            elif provider == 'groq' and (key := groq_api_key()):
                response = httpx.post(
                    'https://api.groq.com/openai/v1/chat/completions',
                    headers={'Authorization': f'Bearer {key}'},
                    json={'model': groq_model(), 'messages': [{'role': 'system', 'content': system}, *history],
                          'temperature': 0.3, 'max_completion_tokens': 768},
                    timeout=timeout,
                )
                response.raise_for_status()
                reply = response.json()['choices'][0]['message']['content'].strip()
            else:
                continue
        except (httpx.HTTPError, KeyError, IndexError, TypeError, AttributeError, ValueError):
            continue
        if reply:
            return reply

    raise DomainError(503, 'customer_chat_unavailable', 'The customer assistant is temporarily unavailable. Try again shortly.')
