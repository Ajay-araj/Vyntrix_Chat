from decimal import Decimal
from types import SimpleNamespace

from app.services.matching import ExtractedItem, detect_language, extract_items, normalize, suggest
from app.services.quotations import calculate_line


def product(name, sku, id_, aliases=(), category='Plumbing'):
    return SimpleNamespace(name=name, sku=sku, id=id_, normalized_name=normalize(name), category=category,
                           aliases=[SimpleNamespace(normalized=normalize(alias)) for alias in aliases])


def test_extracts_quantities_without_confusing_product_dimensions():
    assert extract_items('I need 20 bags of cement and 10 PVC pipes 15mm.') == [
        ExtractedItem('cement', 20, 'bag'), ExtractedItem('PVC pipes 15mm', 10),
    ]
    assert extract_items('Do you have 15mm PVC pipe? I need 12 pieces.') == [ExtractedItem('15mm PVC pipe', 12, 'piece')]
    assert extract_items('ನನಗೆ 10 cement bags ಬೇಕು.') == [ExtractedItem('cement', 10)]
    assert extract_items('Give me 2.5mm wire.') == [ExtractedItem('2.5mm wire', None)]
    assert extract_items('I need 1,200 red bricks.') == [ExtractedItem('red bricks', 1200)]
    assert extract_items('I need 0 switches.') == [ExtractedItem('switches', None)]
    assert extract_items('I need -5 switches.') == [ExtractedItem('switches', None)]
    assert extract_items('I need 20.5 switches.') == [ExtractedItem('switches', None)]


def test_detects_language_and_mixed_input():
    assert detect_language('मुझे 4 सीमेंट चाहिए।') == 'hi'
    assert detect_language('ನನಗೆ 10 ಸಿಮೆಂಟ್ ಬೇಕು') == 'kn'
    assert detect_language('എനിക്ക് 5 സിമന്റ് വേണം') == 'ml'
    assert detect_language('எனக்கு 5 சிமெண்ட் வேண்டும்') == 'ta'
    assert detect_language('ನನಗೆ 10 cement bags ಬೇಕು') == 'mixed'
    assert detect_language('10 kilo wire aur 5 switches chahiye') == 'mixed'


def test_exact_alias_fuzzy_and_ambiguous_matching():
    pipe = product('PVC Pipe 15 mm', 'PL-PVC15', 1, ['15mm pvc pipe', 'pipe'])
    other = product('CPVC Pipe 20 mm', 'PL-CPVC20', 2)
    catalogue = [pipe, other]
    assert suggest('PL-PVC15', catalogue, 0.56)[1]['method'] == 'exact'
    assert suggest('15mm PVC pipe', catalogue, 0.56)[1]['method'] == 'alias'
    candidates, match, _ = suggest('PVC Piep 15mm', catalogue, 0.56)
    assert candidates[0]['method'] == 'fuzzy'
    assert match is None
    candidates, match, reason = suggest('pipes', catalogue, 0.56)
    assert len(candidates) == 2 and match is None
    assert 'Which pipe' in reason


def test_line_calculation_rounds_discount_and_tax_in_paise():
    row = SimpleNamespace(id=1, sku='EL-WIRE15', name='Copper Wire', unit='metre',
                          unit_price=Decimal('33.50'), tax_percent=Decimal('18.00'))
    result = calculate_line(row, 3, Decimal('2.50'))
    assert result.subtotal == Decimal('100.50')
    assert result.discount == Decimal('2.51')
    assert result.tax == Decimal('17.64')
    assert result.total == Decimal('115.63')

