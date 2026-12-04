import json
from decimal import Decimal

from sqlalchemy import select

from app.config import local_workspace
from app.db import ROOT, SessionLocal
from app.models import Business, Enquiry, ProductAlias, User
from app.schemas import EnquiryCreate, ProductCreate, QuoteEdit, ResolveItem
from app.services.common import Shop
from app.services.enquiries import create_enquiry, process_enquiry, resolve_item
from app.services.inventory import save_product
from app.services.matching import detect_language, normalize
from app.services.pdf import prepare_pdf
from app.services.quotations import approve_quote, edit_quote, make_quote, reject_quote


def demo_fixture(name):
    return json.loads((ROOT / 'database' / 'demo' / f'{name}.json').read_text(encoding='utf-8'))


def seed(db):
    if not local_workspace():
        raise RuntimeError('Fictional data may only be seeded in an explicitly configured local environment.')
    profile = demo_fixture('business')
    owner_name = profile.pop('owner')
    for field in ('max_discount_percent', 'fuzzy_threshold'):
        profile[field] = Decimal(profile[field])
    existing = db.scalar(select(Business).where(Business.slug == profile['slug']))
    if existing:
        if not existing.is_demo:
            raise RuntimeError('The configured fixture slug is already used by a business outside demo mode.')
        return False
    business = Business(**profile, is_demo=True)
    owner = User(business=business, name=owner_name, role='owner')
    db.add(owner)
    db.flush()
    shop = Shop(db, owner)
    products = {}
    for row in demo_fixture('catalogue'):
        aliases = row.pop('aliases')
        product = save_product(shop, ProductCreate.model_validate(row))
        products[product.sku] = product
        for wording in {normalize(alias): alias for alias in aliases}.values():
            product.aliases.append(ProductAlias(text=wording, normalized=normalize(wording),
                                                language=detect_language(wording), source='seed'))
    db.flush()
    for row in demo_fixture('enquiries'):
        target = row.pop('scenario')
        correction = row.pop('correction', None)
        revision_discount = row.pop('revision_discount_percent', None)
        entry = create_enquiry(shop, EnquiryCreate.model_validate(row))
        if target == 'received':
            continue
        process_enquiry(shop, entry.id, provider='mock')
        if correction:
            resolve_item(shop, entry.id, entry.items[0].id, ResolveItem(
                product_id=products[correction['sku']].id, quantity=correction['quantity']))
        if target in {'clarification', 'learned'} or entry.state != 'MATCHED':
            continue
        quote = make_quote(shop, entry.id)
        if target == 'approved':
            if revision_discount is not None:
                edit_quote(shop, quote.id, QuoteEdit(version=quote.version, discount_percent=Decimal(revision_discount),
                           items=[{'product_id': line.product_id, 'quantity': line.quantity} for line in quote.items]))
            approve_quote(shop, quote.id, quote.version, f'demo-seed-{quote.id}')
            prepare_pdf(shop, quote.id)
        if target == 'rejected':
            reject_quote(shop, quote.id, quote.version)
    for entry in db.scalars(select(Enquiry).where(Enquiry.business_id == shop.business_id)):
        entry.processing_ms = None
    return True


def main():
    with SessionLocal.begin() as db:
        seeded = seed(db)
    print('Fictional demo data loaded.' if seeded else 'Demo seed is already present.')


if __name__ == '__main__':
    main()

