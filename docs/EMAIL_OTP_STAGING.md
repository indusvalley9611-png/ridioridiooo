# India email-only authentication

India passengers and drivers sign in with six-digit Supabase Email OTP using Brevo SMTP. A valid +91 contact number is mandatory and is not treated as verified without actual confirmation. Drivers still require manual document approval. France SMS is disabled by default (`EXPO_PUBLIC_FRANCE_SMS_ENABLED=false`); optional emergency/notification SMS is separately disabled (`TWILIO_SMS_ENABLED=false`).

## Release gates

- Keep production deployment held until all required production migrations, backup, recovery plan and owner review are complete.
- In each Supabase project, configure Brevo custom SMTP, enable Email authentication, disable Phone authentication, and ensure confirmation and magic-link templates use `{{ .Token }}` with six-digit OTP, expiry and resend cooldown. Do not share SMTP credentials in chat.
- Check email-only passenger and driver signup, session restoration, driver KYC upload/approval, publication, booking, private contact access, cancellation and unauthorized access using staging accounts with no confirmed phone.
- Preserve legacy phone-only accounts; do not merge accounts by unverified mobile number. Plan secure email enrollment/account recovery for any existing phone-only users before switching production.
- No emergency SMS is sent when Twilio is disabled; emergency UI must accurately describe the dialer behavior.
