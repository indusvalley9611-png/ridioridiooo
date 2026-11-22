"""NEXORA RIDE - Safety & SOS SQLAlchemy Models."""

import uuid
from datetime import UTC, datetime

from sqlalchemy import Column, DateTime, Float, Index, String

from backend.app.database import Base


class SosEvent(Base):
    __tablename__ = "sos_events"

    id = Column(String(64), primary_key=True, default=lambda: f"sos_{uuid.uuid4().hex[:12]}")
    user_id = Column(String(64), nullable=False, index=True)
    contact_phone_masked = Column(String(32), nullable=False)
    latitude = Column(Float, nullable=False)
    longitude = Column(Float, nullable=False)
    trip_id = Column(String(64), nullable=True)
    twilio_sid = Column(String(64), nullable=True)
    status = Column(String(32), nullable=False, default="dispatched")
    created_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(UTC),
        nullable=False,
    )

    __table_args__ = (
        Index("idx_sos_user_created", "user_id", "created_at"),
    )
