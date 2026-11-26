"""Validate the repository's baseline and ordered migrations in CI PostgreSQL.

The DSN is restricted to a dedicated loopback database; never point this at a
hosted project. Supabase-owned auth/storage objects are stubbed separately.
"""
from __future__ import annotations

import os
from pathlib import Path

import psycopg2
from psycopg2.extensions import parse_dsn

ROOT = Path(__file__).resolve().parents[1]
DSN = os.environ.get("CANONICAL_FRESH_DATABASE_URL", "")

PLATFORM = """
create schema auth;
create table auth.users (
  id uuid primary key, phone text, phone_confirmed_at timestamptz,
  email text, email_confirmed_at timestamptz, is_anonymous boolean default false
);
create function auth.uid() returns uuid language sql stable as
$$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
end $$;
grant usage on schema auth to anon, authenticated, service_role;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean,
  file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(),
  bucket_id text, name text, owner text);
create function storage.foldername(text) returns text[] language sql immutable as
$$ select string_to_array($1, '/') $$;
"""


def main() -> None:
    settings = parse_dsn(DSN)
    if settings.get("host") not in {"localhost", "127.0.0.1", "::1"} or settings.get("dbname") != "nexora_canonical_fresh":
        raise RuntimeError("Canonical fresh install requires the dedicated loopback CI database")
    if any(key in settings for key in ("hostaddr", "service", "servicefile")):
        raise RuntimeError("Connection indirection is prohibited")
    stages = [ROOT / "supabase/schema.sql", *sorted((ROOT / "supabase/migrations").glob("*.sql"))]
    with psycopg2.connect(DSN) as connection:
        with connection.cursor() as cursor:
            cursor.execute(PLATFORM)
            for stage in stages:
                try:
                    cursor.execute(stage.read_text(encoding="utf-8"))
                except psycopg2.Error as exc:
                    connection.rollback()
                    print(f"FAIL canonical_fresh_install file={stage.name} sqlstate={exc.pgcode} object={exc.diag.table_name or exc.diag.constraint_name or 'n/a'}")
                    raise SystemExit(1) from None
            cursor.execute("select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r'")
            tables = cursor.fetchone()[0]
            cursor.execute("select count(*) from pg_policies where schemaname='public'")
            policies = cursor.fetchone()[0]
            assert tables >= 11 and policies >= 20
            connection.rollback()
    print(f"PASS canonical_fresh_install migrations={len(stages)-1} public_tables={tables} policies={policies} rollback=true")


if __name__ == "__main__":
    main()
