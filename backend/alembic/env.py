import os
import sys
from logging.config import fileConfig

from sqlalchemy import engine_from_config, pool, text

from alembic import context

# Add repository root to sys.path so backend package is importable
current_dir = os.path.dirname(os.path.abspath(__file__))
project_root = os.path.abspath(os.path.join(current_dir, "..", ".."))
if project_root not in sys.path:
    sys.path.insert(0, project_root)

from backend.app.config import settings
from backend.app.database import Base
from backend.app.models import AdminAuditLog, Booking, SosEvent  # noqa: F401

# this is the Alembic Config object, which provides
# access to the values within the .ini file in use.
config = context.config

# Interpret the config file for Python logging.
# This line sets up loggers basically.
if config.config_file_name is not None:
    fileConfig(config.config_file_name)

# add your model's MetaData object here
# for 'autogenerate' support
target_metadata = Base.metadata


def get_url():
    return settings.DATABASE_URL


def run_migrations_offline() -> None:
    """Run migrations in 'offline' mode."""
    if settings.backend_db_schema:
        raise RuntimeError("Private backend migrations require an online isolated connection.")
    url = get_url()
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
    )

    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    """Run migrations in 'online' mode."""
    configuration = config.get_section(config.config_ini_section, {})
    configuration["sqlalchemy.url"] = get_url()

    connectable = engine_from_config(
        configuration,
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )

    with connectable.connect() as connection:
        if settings.backend_db_schema:
            # Fixed schema name, no user-controlled identifiers or public fallback.
            # Existing revisions remain unchanged and run in the private namespace.
            with connection.begin():
                connection.execute(text("CREATE SCHEMA IF NOT EXISTS nexora_backend"))
                connection.execute(text("REVOKE ALL ON SCHEMA nexora_backend FROM PUBLIC"))
                roles = connection.execute(text(
                    "SELECT rolname FROM pg_roles WHERE rolname IN "
                    "('anon', 'authenticated', 'service_role')"
                )).scalars().all()
                for role in roles:
                    connection.execute(text(
                        f"REVOKE ALL ON SCHEMA nexora_backend FROM {role}"
                    ))
                connection.execute(text(
                    "SET LOCAL search_path TO nexora_backend, pg_catalog, pg_temp"
                ))
                context.configure(
                    connection=connection,
                    target_metadata=target_metadata,
                    version_table_schema="nexora_backend",
                )
                with context.begin_transaction():
                    context.run_migrations()
                for role in ["PUBLIC", *roles]:
                    connection.execute(text(
                        f"REVOKE ALL ON ALL TABLES IN SCHEMA nexora_backend FROM {role}"
                    ))
                for table in ("bookings", "sos_events", "admin_audit_log", "alembic_version"):
                    exists = connection.execute(
                        text("SELECT to_regclass(:name) IS NOT NULL"),
                        {"name": f"nexora_backend.{table}"},
                    ).scalar_one()
                    if exists:
                        connection.execute(text(
                            f"ALTER TABLE nexora_backend.{table} ENABLE ROW LEVEL SECURITY"
                        ))
        else:
            context.configure(connection=connection, target_metadata=target_metadata)

            with context.begin_transaction():
                context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
