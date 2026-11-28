# Master implementation brief — YANA premium motion

Act as a senior mobile UX engineer and accessibility specialist. Add restrained, meaningful micro-interactions to the existing YANA product. Preserve the approved circular logo, login-first launch, explicit guest path, all fields, location restrictions, OTP, payments and booking rules. Do not redesign screens or add steps. Use the existing React Native Animated API without new dependencies.

Motion rules: one-shot 180–220 ms, transform/opacity only, no loops, no flashing, no navigation delay or touch-target changes. Respect reduced motion from OS and web, default to static while preferences load, stop animations on unmount, maintain clear keyboard focus. Use existing touch feedback rather than duplicate button effects.

Phase 1: reusable reduced-motion provider, logo entrance, selected tab emphasis, pickup selection and swap feedback, reduced-motion stack transitions; fix accessible names on registration controls that blocked prior browser regression. Phase 2: inspect real verification success and loading states before adding motion; never animate a success state before real confirmation. Phase 3: verify motion-enabled and reduced-motion behavior, mobile and desktop screens, rapid repeat interaction, no network/booking changes, real-device checks.

Verification gates: exact-commit frontend/backend CI, reduced-motion browser assertions, motion-enabled visual check and hosted preview verification. Maintain the private repository and protected preview; no production deployment without release approval. Do not claim 10/10 without evidence. An unrelated earlier commit introduced automatic pickup location requests; preserve its source in this motion-only change and audit consent separately.

## Loading phase
Replaced the unbranded app startup spinner, GPS/location-search indicators and OTP pending icons with shared YANA-branded progress components. Ride-results cards use one shared pulse, static under reduced motion, rather than independent animated cards. No artificial loading duration, no false completion states, no change to auth/geocoding/booking requests. Real-device/hosted validation pending. Corrected animation value construction to satisfy React compiler lint.
