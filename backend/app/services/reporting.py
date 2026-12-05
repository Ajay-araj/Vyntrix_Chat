import os
from datetime import timedelta

from sqlalchemy import func, select

from app.models import AuditLog, Customer, Enquiry, FollowUp, Product, Quotation
from app.services.common import DomainError, audit, shop_today
from app.services.customers import get_customer
from app.services.inventory import list_products


def list_audit(shop, limit, action=None, *, offset=0):
    query = select(AuditLog).where(AuditLog.business_id == shop.business_id)
    if action:
        query = query.where(AuditLog.action == action)
    return list(shop.db.scalars(query.order_by(AuditLog.created_at.desc(), AuditLog.id.desc()).limit(limit).offset(offset)))


def audit_actions(shop):
    return list(shop.db.scalars(select(AuditLog.action).where(AuditLog.business_id == shop.business_id)
                                .distinct().order_by(AuditLog.action)))


def follow_up_query(shop):
    return select(FollowUp).where(FollowUp.business_id == shop.business_id)


def get_follow_up(shop, follow_id, *, lock=False):
    query = follow_up_query(shop).where(FollowUp.id == follow_id)
    if lock:
        query = query.with_for_update(of=FollowUp)
    entry = shop.db.scalar(query)
    if entry is None:
        raise DomainError(404, 'follow_up_not_found', 'This follow-up could not be found.')
    return entry


def update_follow_up(shop, follow_id, payload):
    entry = get_follow_up(shop, follow_id, lock=True)
    quote = entry.quotation
    if payload.status == 'PENDING' and quote and (quote.version != entry.version or quote.status != 'APPROVED'):
        raise DomainError(409, 'approval_required', 'This follow-up belongs to an earlier quotation revision.')
    entry.status = payload.status
    entry.notes = payload.notes
    if payload.due_date is not None:
        entry.due_date = payload.due_date
    audit(shop, 'FOLLOW_UP_UPDATED', 'follow_up', entry.id,
          f'Follow-up marked {entry.status.lower()}. Due {entry.due_date}.')
    return entry


def create_follow_up(shop, payload):
    get_customer(shop, payload.customer_id, active=True)
    entry = FollowUp(business_id=shop.business_id, **payload.model_dump())
    shop.db.add(entry)
    shop.db.flush()
    audit(shop, 'FOLLOW_UP_CREATED', 'follow_up', entry.id, f'Customer follow-up due {entry.due_date}.')
    return entry


def dashboard(shop):
    enquiry_status = dict(shop.db.execute(select(Enquiry.state, func.count()).where(
        Enquiry.business_id == shop.business_id).group_by(Enquiry.state)).all())
    quote_status = dict(shop.db.execute(select(Quotation.status, func.count()).where(
        Quotation.business_id == shop.business_id).group_by(Quotation.status)).all())
    pending_follows = shop.db.scalar(select(func.count()).select_from(
        follow_up_query(shop).where(FollowUp.status == 'PENDING').subquery()))
    low_stock = list_products(shop, '', '', True, True)
    durations = list(shop.db.scalars(select(Enquiry.processing_ms).join(Quotation).where(
        Quotation.business_id == shop.business_id, Quotation.status == 'APPROVED',
        Enquiry.processing_ms.is_not(None))))
    baseline_setting = os.getenv('VYNTRIX_MANUAL_BASELINE_SECONDS', '')
    baseline = ((int(baseline_setting) or None) if
                shop.business.is_demo and baseline_setting.isdecimal() and len(baseline_setting) <= 6 else None)
    return {
        'total_products': shop.db.scalar(select(func.count(Product.id)).where(Product.business_id == shop.business_id)),
        'total_customers': shop.db.scalar(select(func.count(Customer.id)).where(Customer.business_id == shop.business_id)),
        'total_enquiries': sum(enquiry_status.values()),
        'pending_quotations': quote_status.get('PENDING_APPROVAL', 0),
        'approved_quotations': quote_status.get('APPROVED', 0),
        'pending_follow_ups': pending_follows,
        'low_stock_products': len(low_stock),
        'completed_workflows': quote_status.get('APPROVED', 0),
        'measured_workflows': len(durations),
        'measured_processing_ms': sum(durations),
        'estimated_savings_ms': sum(max(0, baseline * 1000 - time) for time in durations) if baseline else None,
        'demo_baseline_seconds': baseline,
        'enquiry_statuses': enquiry_status,
        'quotation_statuses': quote_status,
        'recent_activity': list_audit(shop, 6),
        'low_stock': low_stock[:5],
    }

