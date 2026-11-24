"""hardening_idempotency_timezone_audit

Revision ID: b91f18cc8de2
Revises: a86d97aa7ab5
Create Date: 2026-11-22 18:40:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "b91f18cc8de2"
down_revision: str | Sequence[str] | None = "a86d97aa7ab5"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # 1. Update bookings table idempotency index & timezone columns using batch_alter_table
    with op.batch_alter_table("bookings", schema=None) as batch_op:
        # Drop global unique index on idempotency_key if it exists
        try:
            batch_op.drop_index("ix_bookings_idempotency_key")
        except Exception:
            pass

        # Create composite unique constraint and index on (customer_id, idempotency_key)
        batch_op.create_unique_constraint(
            "uq_customer_idempotency_key", ["customer_id", "idempotency_key"]
        )
        batch_op.create_index(
            "ix_bookings_customer_idempotency", ["customer_id", "idempotency_key"], unique=False
        )

        # Alter timestamps to timezone-aware DateTime
        batch_op.alter_column(
            "created_at",
            type_=sa.DateTime(timezone=True),
            existing_type=sa.DateTime(),
            nullable=False,
        )
        batch_op.alter_column(
            "updated_at",
            type_=sa.DateTime(timezone=True),
            existing_type=sa.DateTime(),
            nullable=False,
        )
        batch_op.alter_column(
            "cancelled_at",
            type_=sa.DateTime(timezone=True),
            existing_type=sa.DateTime(),
            nullable=True,
        )

    # 2. Create sos_events table for emergency audit trails
    op.create_table(
        "sos_events",
        sa.Column("id", sa.String(length=64), nullable=False),
        sa.Column("user_id", sa.String(length=64), nullable=False),
        sa.Column("contact_phone_masked", sa.String(length=32), nullable=False),
        sa.Column("latitude", sa.Float(), nullable=False),
        sa.Column("longitude", sa.Float(), nullable=False),
        sa.Column("trip_id", sa.String(length=64), nullable=True),
        sa.Column("twilio_sid", sa.String(length=64), nullable=True),
        sa.Column("status", sa.String(length=32), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("idx_sos_user_created", "sos_events", ["user_id", "created_at"], unique=False)
    op.create_index(op.f("ix_sos_events_user_id"), "sos_events", ["user_id"], unique=False)

    # 3. Create admin_audit_log table
    op.create_table(
        "admin_audit_log",
        sa.Column("id", sa.String(length=64), nullable=False),
        sa.Column("admin_id", sa.String(length=64), nullable=False),
        sa.Column("action", sa.String(length=64), nullable=False),
        sa.Column("target_id", sa.String(length=64), nullable=True),
        sa.Column("details", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "idx_admin_action_created",
        "admin_audit_log",
        ["admin_id", "action", "created_at"],
        unique=False,
    )
    op.create_index(
        op.f("ix_admin_audit_log_admin_id"), "admin_audit_log", ["admin_id"], unique=False
    )
    op.create_index(op.f("ix_admin_audit_log_action"), "admin_audit_log", ["action"], unique=False)


def downgrade() -> None:
    op.drop_index(op.f("ix_admin_audit_log_action"), table_name="admin_audit_log")
    op.drop_index(op.f("ix_admin_audit_log_admin_id"), table_name="admin_audit_log")
    op.drop_index("idx_admin_action_created", table_name="admin_audit_log")
    op.drop_table("admin_audit_log")

    op.drop_index(op.f("ix_sos_events_user_id"), table_name="sos_events")
    op.drop_index("idx_sos_user_created", table_name="sos_events")
    op.drop_table("sos_events")

    with op.batch_alter_table("bookings", schema=None) as batch_op:
        batch_op.drop_index("ix_bookings_customer_idempotency")
        batch_op.drop_constraint("uq_customer_idempotency_key", type_="unique")
        batch_op.create_index("ix_bookings_idempotency_key", ["idempotency_key"], unique=True)
        batch_op.alter_column(
            "created_at",
            type_=sa.DateTime(),
            existing_type=sa.DateTime(timezone=True),
            nullable=False,
        )
        batch_op.alter_column(
            "updated_at",
            type_=sa.DateTime(),
            existing_type=sa.DateTime(timezone=True),
            nullable=False,
        )
        batch_op.alter_column(
            "cancelled_at",
            type_=sa.DateTime(),
            existing_type=sa.DateTime(timezone=True),
            nullable=True,
        )
