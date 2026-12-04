from io import BytesIO
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from app.services.common import DomainError, audit
from app.services.quotations import get_quote


INK = colors.HexColor('#1C2926')
GREEN = colors.HexColor('#155849')
LINE = colors.HexColor('#DAE3DC')
PREVIEW_INK = colors.HexColor('#8A3924')
PREVIEW_LABELS = {
    'PENDING_APPROVAL': 'DRAFT - PENDING APPROVAL',
    'REJECTED': 'REJECTED - FOR REFERENCE',
}


def render_pdf(quote, business, *, preview_label=None):
    output = BytesIO()
    doc = SimpleDocTemplate(output, pagesize=A4, leftMargin=38, rightMargin=38,
                            topMargin=42, bottomMargin=42, title=f'{quote.number} | VYNTRIX CHAT')
    styles = getSampleStyleSheet()
    styles.add(ParagraphStyle('Kicker', fontName='Helvetica-Bold', fontSize=10, textColor=GREEN, spaceAfter=12))
    styles.add(ParagraphStyle('Cell', fontSize=9, leading=12, textColor=INK, splitLongWords=True))
    styles.add(ParagraphStyle('Total', fontName='Helvetica-Bold', fontSize=13, alignment=TA_RIGHT, textColor=GREEN))
    content = [
        Paragraph('VYNTRIX CHAT', styles['Kicker']),
        Paragraph(escape(business.name), styles['Title']),
        Paragraph(escape(business.location), styles['Normal']),
        Spacer(1, 20),
        Paragraph(f'Quotation {quote.number} · Revision {quote.version}', styles['Heading2']),
        Paragraph(f'{quote.created_at:%d %b %Y}  |  Valid through {quote.valid_until:%d %b %Y}', styles['Normal']),
        Spacer(1, 10),
        Paragraph(f'<b>Prepared for</b> {escape(quote.customer_name)}', styles['Normal']),
    ]
    if quote.customer_contact:
        content.append(Paragraph(escape(quote.customer_contact), styles['Normal']))
    content.append(Spacer(1, 20))
    code = quote.currency
    rows = [['Product / SKU', 'Qty', f'Rate ({code})', f'Net ({code})', 'Tax', f'Total ({code})']]
    for item in quote.items:
        rows.append([Paragraph(f'{escape(item.name)}<br/><font color="#546761">{escape(item.sku)} · {escape(item.unit)}</font>',
                               styles['Cell']), str(item.quantity), f'{item.unit_price:,.2f}',
                     f'{item.subtotal - item.discount:,.2f}', f'{item.tax_percent:g}%', f'{item.total:,.2f}'])
    table = Table(rows, colWidths=[170, 44, 77, 77, 60, 91], repeatRows=1, hAlign='LEFT')
    table.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), GREEN),
        ('FONTNAME', (0, 0), (-1, 0), 'Helvetica-Bold'),
        ('TEXTCOLOR', (0, 0), (-1, 0), colors.white),
        ('FONTSIZE', (0, 0), (-1, -1), 9),
        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
        ('ALIGN', (1, 0), (-1, -1), 'RIGHT'),
        ('TOPPADDING', (0, 0), (-1, -1), 8),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 8),
        ('LINEBELOW', (0, 1), (-1, -1), 0.4, LINE),
    ]))
    content.extend([table, Spacer(1, 14)])
    totals = Table([['Subtotal', f'{code} {quote.subtotal:,.2f}'],
                    ['Discount', f'{code} {quote.discount:,.2f}'],
                    ['Tax', f'{code} {quote.tax:,.2f}']], colWidths=[82, 120], hAlign='RIGHT')
    totals.setStyle(TableStyle([('ALIGN', (1, 0), (1, -1), 'RIGHT')]))
    footer = preview_label or 'Approved quotation'
    if business.is_demo:
        footer += ' · Fictional demo business'
    content.extend([totals, Spacer(1, 6), Paragraph(f'Grand total {code} {quote.total:,.2f}', styles['Total']),
                    Spacer(1, 22), Paragraph(footer, styles['Italic'])])

    def draw_preview_label(canvas, document):
        canvas.saveState()
        canvas.setFont('Helvetica-Bold', 10)
        canvas.setFillColor(PREVIEW_INK)
        canvas.drawString(document.leftMargin + 6, document.pagesize[1] - 26, preview_label)
        canvas.restoreState()

    if preview_label:
        doc.build(content, onFirstPage=draw_preview_label, onLaterPages=draw_preview_label)
    else:
        doc.build(content)
    return output.getvalue()


def prepare_pdf(shop, quote_id, *, version=None):
    quote = get_quote(shop, quote_id, lock=True)
    if version is not None and quote.version != version:
        return quote
    if quote.status != 'APPROVED':
        raise DomainError(409, 'approval_required', 'Approve this quotation to generate the PDF.')
    if not quote.pdf:
        try:
            quote.pdf = render_pdf(quote, shop.business)
        except Exception:
            quote.pdf_status = 'FAILED'
            audit(shop, 'PDF_GENERATION_FAILED', 'quotation', quote.id, 'PDF rendering failed. Download can retry.',
                  system=True)
        else:
            quote.pdf_status = 'READY'
            audit(shop, 'PDF_GENERATED', 'quotation', quote.id, f'PDF generated for version {quote.version}.', system=True)
    return quote

