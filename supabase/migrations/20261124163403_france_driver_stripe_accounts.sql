CREATE TABLE public.france_driver_stripe_accounts (
    driver_profile_id uuid NOT NULL REFERENCES public.driver_profiles(id),
    livemode boolean NOT NULL,
    stripe_account_id text NOT NULL CHECK (stripe_account_id ~ '^acct_[A-Za-z0-9]+$'),
    PRIMARY KEY (driver_profile_id, livemode),
    UNIQUE (livemode, stripe_account_id)
);
ALTER TABLE public.france_driver_stripe_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.france_driver_stripe_accounts FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.france_driver_stripe_accounts TO service_role;
