# NEXORA RIDE

India and France carpool application. Expo/React Native frontend, Supabase authentication and database, and FastAPI backend.

## Local development

- Install frontend dependencies: `npm ci`.
- Copy `.env.example` to `.env` and configure your own development or staging project. Only client-public values belong in Expo public variables.
- Start the frontend: `npm start`.
- Run frontend tests: `npm test`; lint: `npm run lint`; web build: `npm run build`.
- Backend setup: see [backend README](backend/README.md).

## Security and deployment

Do not place service-role keys, SMTP credentials, Stripe secret keys, database passwords, or bearer tokens in source files, Expo public variables, logs, or chat messages. Keep secrets in the relevant hosted service or private local environment. Use staging for tests; never run test writes against real passenger accounts.

- Secret-pattern and public-environment checks: `npm run security:check`.
- [India release runbook](INDIA_RELEASE_RUNBOOK.md)
- [Email OTP staging](docs/EMAIL_OTP_STAGING.md)
- [Deployment notes](DEPLOY.md)

Production deployment is held until the live schema and required service configuration are verified. Passing CI is not proof of a successful live booking or a complete security audit.
