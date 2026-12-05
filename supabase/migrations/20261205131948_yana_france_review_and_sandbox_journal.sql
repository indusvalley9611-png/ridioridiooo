-- France-only persistence foundation. No activation or existing data changes.
-- All financial records below are sandbox-only until a separately reviewed migration.
create table public.france_driver_evidence_reviews (
  id uuid primary key default gen_random_uuid(),
  driver_profile_id uuid not null references public.driver_profiles(id) on delete cascade,
  profile_revision timestamptz not null,
  reviewer_id uuid not null,
  policy_version text not null check (policy_version = 'fr-manual-evidence-v1'),
  outcome text not null check (outcome in ('needs_evidence','eligible_for_further_review','ineligible')),
  licence_issuing_country text not null check (licence_issuing_country ~ '^[A-Z]{2}$'),
  recognition_until date,
  insurance_until date,
  inspection_until date,
  inspection_status text not null check (inspection_status in ('unreviewed','not_yet_due','favourable','exempt','unfavourable')),
  issue_codes text[] not null default '{}',
  -- No document numbers, copies, signed URLs or free-form sensitive evidence.
  evidence_revision text not null check (evidence_revision ~ '^[a-f0-9]{64}$'),
  reviewed_at timestamptz not null default now(),
  check (outcome <> 'eligible_for_further_review' or
    (recognition_until is not null and insurance_until is not null and
     inspection_status in ('not_yet_due','favourable','exempt') and
     (inspection_status <> 'favourable' or inspection_until is not null) and cardinality(issue_codes)=0)),
  unique(driver_profile_id,profile_revision,evidence_revision,reviewer_id)
);
create index france_evidence_review_profile_idx on public.france_driver_evidence_reviews(driver_profile_id, reviewed_at desc);

create table public.france_payment_orders (
  booking_id uuid primary key references public.carpool_bookings(id),
  connected_account_id text not null check (connected_account_id ~ '^acct_[A-Za-z0-9]{1,128}$'),
  gross_cents integer not null check (gross_cents between 50 and 1000000),
  platform_fee_cents integer generated always as ((gross_cents + 5) / 10) stored,
  driver_allocation_cents integer generated always as (gross_cents - ((gross_cents + 5) / 10)) stored,
  currency text not null default 'EUR' check (currency='EUR'),
  environment text not null default 'sandbox' check (environment='sandbox'),
  policy_version text not null default 'full-charge-v1' check (policy_version='full-charge-v1'),
  created_at timestamptz not null default now()
);
-- Immutable operation reservation before making any remote call; stable idempotency key.
create table public.france_payment_operations (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.france_payment_orders(booking_id),
  operation text not null check (operation in ('charge','transfer','refund','transfer_reversal')),
  idempotency_key text not null unique check (char_length(idempotency_key) between 1 and 200),
  amount_cents integer not null check (amount_cents between 1 and 1000000),
  created_at timestamptz not null default now()
);
create unique index france_payment_one_charge on public.france_payment_operations(booking_id) where operation='charge';
create unique index france_payment_one_transfer on public.france_payment_operations(booking_id) where operation='transfer';
create index france_payment_ops_booking_idx on public.france_payment_operations(booking_id);
-- Provider-confirmed financial facts; not an instruction to charge or transfer.
create table public.france_payment_journal (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.france_payment_orders(booking_id),
  provider_event_id text not null check (provider_event_id ~ '^evt_[A-Za-z0-9]{1,128}$'),
  provider_object_id text not null check (provider_object_id ~ '^[A-Za-z][A-Za-z0-9_]{1,160}$'),
  entry_type text not null check (entry_type in ('capture','refund','transfer','transfer_reversal','processing_fee','dispute_debit','dispute_credit')),
  amount_cents integer not null check (amount_cents between 1 and 1000000),
  currency text not null default 'EUR' check (currency='EUR'),
  environment text not null default 'sandbox' check (environment='sandbox'),
  occurred_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  unique(provider_event_id,entry_type),
  unique(provider_object_id,entry_type)
);
create unique index france_journal_one_capture on public.france_payment_journal(booking_id) where entry_type='capture';
create unique index france_journal_one_transfer on public.france_payment_journal(booking_id) where entry_type='transfer';
create index france_journal_booking_idx on public.france_payment_journal(booking_id,occurred_at);

-- Ownership/country checks also hold for the privileged application writer.
create function public.yana_validate_france_private_record() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if TG_TABLE_NAME='france_driver_evidence_reviews' then
    if not exists (select 1 from public.driver_profiles d
      where d.id=new.driver_profile_id and d.country_code='FR' and d.updated_at=new.profile_revision) then
      raise exception 'French driver evidence revision is not current' using errcode='23514';
    end if;
  elsif TG_TABLE_NAME='france_payment_orders' then
    if not exists (select 1 from public.carpool_bookings b join public.rides r on r.id=b.ride_id
      where b.id=new.booking_id and b.country_code='FR' and r.country_code='FR' and r.currency='EUR'
      and b.total_amount*100=new.gross_cents) then
      raise exception 'French booking or amount mismatch' using errcode='23514';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.yana_validate_france_private_record() from public,anon,authenticated;
grant execute on function public.yana_validate_france_private_record() to service_role;
create trigger france_review_validate before insert on public.france_driver_evidence_reviews
for each row execute function public.yana_validate_france_private_record();
create trigger france_order_validate before insert on public.france_payment_orders
for each row execute function public.yana_validate_france_private_record();

alter table public.france_driver_evidence_reviews enable row level security;
alter table public.france_payment_orders enable row level security;
alter table public.france_payment_operations enable row level security;
alter table public.france_payment_journal enable row level security;
revoke all on public.france_driver_evidence_reviews,public.france_payment_orders,public.france_payment_operations,public.france_payment_journal from public,anon,authenticated,service_role;
grant select,insert on public.france_driver_evidence_reviews,public.france_payment_orders,public.france_payment_operations,public.france_payment_journal to service_role;
