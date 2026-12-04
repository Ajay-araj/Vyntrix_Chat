import re
import unicodedata
from dataclasses import dataclass
from difflib import SequenceMatcher


DIMENSION = r'\d+(?:\.\d+)?\s*(?:(?:sq\s*)?mm|cm|inch(?:es)?|awg|amp(?:s)?|[awv])\b'
NUMBER = re.compile(r'(?<![\w.])\d+(?:\.\d+)?(?![\w.])')
UNIT = r'bags?|pieces?|pcs?|units?|kgs?|kilos?|kilograms?|metres?|meters?|rolls?|boxes?|nos?'
UNIT_NAMES = {'bags': 'bag', 'pieces': 'piece', 'pcs': 'piece', 'pc': 'piece', 'units': 'piece',
              'unit': 'piece', 'no': 'piece', 'nos': 'piece', 'kgs': 'kg', 'kilo': 'kg', 'kilos': 'kg',
              'kilogram': 'kg', 'kilograms': 'kg', 'metres': 'metre', 'meter': 'metre', 'meters': 'metre',
              'rolls': 'roll', 'boxes': 'box'}
PREFIX = re.compile(
    r"\b(?:do you (?:have|stock)|i (?:would like|want|need)|we need|can (?:i get|you (?:send|quote))|"
    r"please (?:quote|send|give me)|give me|looking for|need|want|have|quote)\b|मुझे|ನನಗೆ",
    re.IGNORECASE,
)
SUFFIX = re.compile(r'\b(?:chahiye|beku|please|thanks|available|in stock|for a job)\b|चाहिए|ಬೇಕು', re.IGNORECASE)
SEPARATORS = re.compile(r'\b(?:and|aur|mattu)\b|और|ಮತ್ತು|,(?!\d{3}\b)|[?!;\n]|(?<!\d)\.(?!\d)|\s+\+\s+', re.IGNORECASE)
@dataclass(frozen=True)
class ExtractedItem:
    requested: str
    quantity: int | None
    unit: str | None = None


def normalize(value: str) -> str:
    value = unicodedata.normalize('NFKC', value).casefold()
    value = ''.join(char if unicodedata.category(char)[0] in 'LMN' else ' ' for char in value)
    value = re.sub(r'\b(\d+)\s+(mm|cm|a|w|v|inch)\b', r'\1\2', value)
    words = {'pipes': 'pipe', 'switches': 'switch', 'fans': 'fan', 'wires': 'wire', 'bags': 'bag',
             'padlocks': 'padlock', 'bricks': 'brick', 'bulbs': 'bulb'}
    return ' '.join(words.get(word, word) for word in value.split())


def detect_language(message: str) -> str:
    scripts = set()
    for pattern, language in [
        (r'[\u0900-\u097f]', 'hi'),
        (r'[\u0c80-\u0cff]', 'kn'),
        (r'[\u0d00-\u0d7f]', 'ml'),
        (r'[\u0b80-\u0bff]', 'ta'),
        (r'[A-Za-z]', 'en'),
    ]:
        if re.search(pattern, message):
            scripts.add(language)
    if len(scripts) > 1 or re.search(r'\b(?:aur|chahiye|mattu|beku|venum|vendam|venam|mathi)\b', message, re.IGNORECASE):
        return 'mixed'
    return next(iter(scripts), 'unknown')


def product_qualifiers(text: str) -> set[str]:
    return {re.sub(r'\s+', '', value.casefold()) for value in re.findall(DIMENSION, text, re.IGNORECASE)}


def extract_items(message: str) -> list[ExtractedItem]:
    message = re.sub(r'(?<=\d),(?=\d{3}\b)', '', message)
    items = []
    for fragment in SEPARATORS.split(message):
        fragment = SUFFIX.sub(' ', PREFIX.sub(' ', fragment))
        search_text = re.sub(DIMENSION, lambda match: ' ' * len(match[0]), fragment, flags=re.IGNORECASE)
        quantities = list(NUMBER.finditer(search_text))
        quantity = None
        unit = None
        if len(quantities) == 1:
            token = quantities[0]
            following = re.match(rf'\s*({UNIT})\b', fragment[token.end():], flags=re.IGNORECASE)
            if following:
                wording = following[1].lower()
                unit = UNIT_NAMES.get(wording, wording)
            signed = fragment[:token.start()].rstrip().endswith(('-', '−'))
            fragment = f'{fragment[:token.start()]} {fragment[token.end():]}'
            if not signed and '.' not in token[0] and len(token[0]) <= 6 and 0 < int(token[0]) <= 100_000:
                quantity = int(token[0])
        fragment = re.sub(rf'^\s*(?:x\s+)?(?:{UNIT})(?:\s+of)?\b', ' ', fragment.strip(), flags=re.IGNORECASE)
        fragment = re.sub(rf'\s+(?:x\s+)?(?:{UNIT})\s*$', '', fragment, flags=re.IGNORECASE)
        fragment = re.sub(r'^\s*(?:of|for|a|an|the)\s+', '', fragment, flags=re.IGNORECASE)
        requested = ' '.join(fragment.strip(' ,:-*').split())
        if not normalize(requested):
            if quantities:
                if items and items[-1].quantity is None:
                    items[-1] = ExtractedItem(items[-1].requested, quantity, unit or items[-1].unit)
                else:
                    items.append(ExtractedItem('Unspecified product', quantity, unit))
            continue
        items.append(ExtractedItem(requested[:160], quantity, unit))
    return items


def candidate(product, score, method, reason):
    return dict(product_id=product.id, name=product.name, sku=product.sku,
                confidence=round(score, 3), method=method, reason=reason)


def normalized_request(requested):
    return normalize(re.sub(rf'^(?:{UNIT})\s+of\s+', '', requested, flags=re.IGNORECASE))


def suggest(requested, products, fuzzy_threshold, *, trigram_scores=None, semantic_scores=None):
    query = normalized_request(requested)
    if not query:
        return [], None, 'Choose a catalogue product.'
    matches = []
    for product in products:
        tokens = {product.normalized_name, normalize(product.sku)}
        aliases = {alias.normalized for alias in product.aliases}
        if query in tokens:
            matches.append(candidate(product, 1.0, 'exact', 'Matches the catalogue name or SKU.'))
        elif query in aliases:
            matches.append(candidate(product, 0.99, 'alias', 'Matches a saved product alias.'))
        else:
            score = (trigram_scores.get(product.id, 0) if trigram_scores is not None else
                     max(SequenceMatcher(None, query, token).ratio() for token in tokens | aliases))
            phrases = {product.normalized_name} | aliases
            if any(f' {query} ' in f' {phrase} ' for phrase in phrases):
                matches.append(candidate(product, score, 'family', 'The requested wording is part of the catalogue name or alias.'))
            elif score >= fuzzy_threshold:
                source = 'PostgreSQL trigram similarity' if trigram_scores is not None else 'Text similarity'
                matches.append(candidate(product, score, 'fuzzy', f'{source}. Verify the requested variant.'))
            elif semantic_scores and product.id in semantic_scores:
                matches.append(candidate(product, semantic_scores[product.id], 'semantic',
                                         'Catalogue embedding similarity. Confirm the product before quoting.'))
    matches.sort(key=lambda match: (-match['confidence'], match['name']))
    if not matches:
        return [], None, 'No close catalogue match. Choose a product manually.'
    exact = [match for match in matches if match['method'] in {'exact', 'alias'}]
    family = [match for match in matches if match['method'] == 'family']
    if len(exact) == 1 and (exact[0]['method'] == 'exact' or not family):
        return matches[:6], exact[0], exact[0]['reason']
    if len(exact) + len(family) > 1:
        return (exact + family + [match for match in matches if match['method'] in {'fuzzy', 'semantic'}])[:6], None, \
            f'Which {query} did the customer mean? Choose a catalogue product.'
    return matches[:6], None, 'Please confirm the product from the catalogue.'

