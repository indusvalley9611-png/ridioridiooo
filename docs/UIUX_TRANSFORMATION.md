# NEXORA RIDE — UI-only refinement

Base: main bf140666ea889d05b263d4712f791a1bcadcac22. Separate branch codex/premium-uiux-transformation. PR #4 is not merged.

## Scope
Shared theme, controls, viewport, navigation, home search, onboarding, sign-in, profile, ride details and tickets, results, publish screen, KYC, location search, admin screens, maps attribution, safety and chat availability. No database migrations, service modules, backend code, authentication logic or payment calculations are changed. CI trigger and validation checks added. Unavailable chat and France checkout/payout UI are disabled; server authorization remains independent.

## Review gates
- [ ] Full lint, TypeScript, source tests and web export pass.
- [ ] Backend regression passes; baseline defects may remain because this branch is based on main rather than PR #4.
- [ ] Vercel staging-only preview built after scoped environment configuration.
- [ ] Visual screenshots at 320/360/390/430/768/1024/1280/1440/1920 px.
- [ ] Manual keyboard, screen reader, 200% zoom and reduced-motion checks.
- [ ] Real auth/KYC/booking workflows with synthetic data after the backend is available.
- [ ] Complete localization, guided publishing/KYC simplification, dedicated desktop layout review and usability testing.
- [ ] Production deployment explicitly approved before merge.

This is a design refinement checkpoint, not certification or a public launch approval. Do not use real customer data. No paid services authorized.

## Design preference correction
Restore the previous home-screen presentation and original bottom navigation at all screen sizes, at the user's request. Preserve accurate trust copy from the prior hardening version. No further redesign until the user approves the design direction. Other UI branch changes remain unmerged.
