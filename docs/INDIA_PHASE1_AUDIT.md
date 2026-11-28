# Phase 1 India audit — 25 November 2026

Baseline main: `f8711dbaf852e64eb170b227ffe5008f4a4058ef`. No production database or deployment changes authorized until the backup/restore and owner gates pass. Cancelled India email-only-driver experiment and its rollback are staging history only and must not be replayed in production.

## Observed live schema mismatch

Production has 11 public tables versus staging's 16, two recorded migrations versus 15 (including cancelled experiment and rollback). Production lacks `profiles.country_code`, `profiles.contact_phone`, `driver_profiles.country_code`, `driver_profiles.kyc_details`, `carpool_bookings.idempotency_key`, atomic India booking/cancellation RPCs, notifications, privacy requests and payment webhook receipts. Production has a broad driver KYC ALL policy, public-to-authenticated profile SELECT, broad booking INSERT/UPDATE and publicly executable legacy booking and cancellation definer functions. Production legal documents count is zero; staging has two. Both private driver-documents buckets are non-public. Never blindly copy staging-only legacy users/drivers tables or cancelled migration history. Inventory observed 1 auth account per environment; staging auth-to-profile persistence must be rechecked.

Production security advisor: 1 ERROR (security-definer view), 4 WARN categories (mutable function search path, anon/authenticated definer execution, leaked-password protection), 1 INFO (France Connect intentionally closed). Staging: no ERROR, 2 WARN categories (authenticated definer execution and leaked-password protection). Performance advisors also report index and policy findings; do not drop indexes solely based on a quiet staging workload.

## New source controls

The new verified-driver migration is ordered after existing critical security and contact migrations. It supplements ownership policies with actual Auth-confirmed phone checks, requires pending applications, protects approved application records against client resets, restricts document uploads and prevents client replacement/deletion of uploaded evidence. Existing passenger Email OTP and 0% India commission remain unchanged. India booking checks the assigned driver's actual phone and approval. Privileged backend retention/deletion and administrator reopening of approved records remain separate controlled operations; users may submit new files after rejection. The private helper is not in the public API schema.

## Release gates and backups

No connected backup creation/export tool or verified restore is available in this session. Do not execute production DDL until a recoverable encrypted backup (including applicable Auth data and separate Storage objects), tested isolated restoration, maintenance plan and owner/reviewer approval exist. Official instructions: https://supabase.com/docs/guides/platform/backups and https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore. Free projects can use CLI/manual backups; no paid add-on is authorized. Keep backup files outside the repository.

Production Email OTP: configure custom SMTP in production Supabase dashboard, verify six-digit Token template and resend limits; rotate any previously exposed SMTP credential via provider dashboard without disclosing it. Production SMS configuration and same-account verification still require real-device testing. Never copy credentials or test accounts from staging.

Phase 1 remains incomplete until production schema reconciliation, backup/restore, legal reference data review, security migrations, verified live auth/booking, hosted backend connectivity and full security/secret-history checks pass. Current source changes and CI tests are not proof of real OTP delivery or authentic government documents.
