"""NEXORA RIDE - Database Engine and Session Management."""

from collections.abc import Generator

from sqlalchemy import create_engine
from sqlalchemy.orm import Session, declarative_base, sessionmaker

from backend.app.config import settings

# Engine configuration with connect_args for sqlite if needed
connect_args = {}
pool_options = {}
if settings.DATABASE_URL.startswith("sqlite"):
    connect_args = {"check_same_thread": False}
else:
    # Bound each worker to ten connections (5 steady + 5 overflow).
    # Current database budget is 60 connections, shared with Supabase services.
    # Re-evaluate this cap before increasing the worker/instance count.
    pool_options = {"pool_size": 5, "max_overflow": 5, "pool_timeout": 10, "pool_recycle": 300}

engine = create_engine(
    settings.DATABASE_URL,
    connect_args=connect_args,
    echo=settings.DEBUG,
    hide_parameters=True,
    pool_pre_ping=not settings.DATABASE_URL.startswith("sqlite"),
    **pool_options,
)

# Qualify all ORM tables in staging. Never fall back to public.bookings.
if settings.backend_db_schema:
    engine = engine.execution_options(
        schema_translate_map={None: settings.backend_db_schema},
    )

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()


def get_db() -> Generator[Session, None, None]:
    """Dependency that provides a transactional database session."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
