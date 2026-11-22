"""NEXORA RIDE - Admin Audit Log SQLAlchemy Models."""

import uuid
from datetime import UTC, datetime

from sqlalchemy import Column, DateTime, Index, String, Text

from backend.app.database import Base


class AdminAuditLog(Base):
    __tablename__ = "admin_audit_log"

    id = Column(String(64), primary_key=True, default=lambda: f"audit_{uuid.uuid4().hex[:12]}")
    admin_id = Column(String(64), nullable=False, index=True)
    action = Column(String(64), nullable=False, index=True)
    target_id = Column(String(64), nullable=True, index=True)
    details = Column(Text, nullable=True)
    created_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(UTC),
        nullable=False,
    )

    __table_args__ = (
        Index("idx_admin_action_created", "admin_id", "action", "created_at"),
    )
