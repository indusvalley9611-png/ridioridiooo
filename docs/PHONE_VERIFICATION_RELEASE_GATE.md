# Phone verification activation gate

The frontend calls Supabase Auth signInWithOtp({phone}) and verifyOtp({phone,type:'sms'}). Backend TWILIO_* settings alone do not configure this flow.

Before launch:
1. Owner provisions/authorizes Twilio and completes any required sender/account registration for intended destinations. Do not send real SMS or purchase services without owner authorization.
2. Configure the SMS provider securely in the correct Supabase project's Authentication phone-provider settings. Keep staging test configuration isolated. Never paste credentials into chat or commit them.
3. Configure backend Twilio separately where transactional/support SMS is required. Verify that staging SMS remains disabled or uses supported test facilities.
4. Test consented +91 and +33 accounts: delivery, correct code, wrong code, expiry, resend limits, replay rejection, session creation and verified-phone metadata. Confirm a number-change invalidates the previous number's verified status.
5. Test driver enrollment and approval with the resulting verified session; keep legal-document and driver eligibility gates intact.

Current state: account funding is planned by owner; provider configuration and real delivery have NOT been verified. Do not claim OTP readiness based only on a funded Twilio account, mocked tests, or backend health.
