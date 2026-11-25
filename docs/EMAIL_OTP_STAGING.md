# Email OTP staging rollout

Email login is opt-in via EXPO_PUBLIC_EMAIL_OTP_ENABLED=true. Do not enable it in production until integration, account recovery, authorization and E2E tests pass.

1. In Brevo, verify a sender/domain, obtain the SMTP login, generate a fresh SMTP key. Never commit, log, or paste the key in chat.
2. In the staging Supabase Auth SMTP settings, enable custom SMTP and enter the Brevo sender email, sender name, SMTP login, host smtp-relay.brevo.com, port 587 and SMTP key directly.
3. Enable email sign-ins and edit the Magic Link template to display {{ .Token }} as a six-digit code. Review confirmation template and OTP rate limits/expiry.
4. Enable the flag in staging frontend only. Verify delivery and correct/wrong/expired OTPs, resends, account persistence, logout, login from another device and India/France market preference.
5. Existing phone OTP accounts remain valid. Do not merge accounts using unverified profile email. Phone verification remains required for bookings and KYC until same-account phone linking and server-side passenger policy are separately reviewed and tested.

No SMTP credentials belong in the frontend, repository, or Vercel public environment.
