# Virtual Class Studio

Virtual Class Studio is a dark-themed, real-time collaborative coding and virtual learning platform built with Next.js 15 App Router, Cloud SQL PostgreSQL (Drizzle ORM), Firebase Authentication, WebSockets (`ws`), Yjs CRDT synchronization, Monaco Editor, and Stripe/Paystack billing.

## Core Architecture

- **Frontend & Workspace**: Next.js 15 App Router (`/app`), Tailwind CSS v4, Motion (`motion/react`), Monaco Editor, Yjs CRDTs.
- **Custom Real-Time Server**: `/server.ts` serves both Next.js and the authenticated `/ws` WebSocket room hub on port `3000`.
- **Database**: Cloud SQL PostgreSQL managed with Drizzle ORM (`/src/db/schema.ts`, `/src/db/index.ts`).
- **Isolated Execution Sandbox**: `/app/api/v1/projects/[id]/run` runs Python 3 and Node.js snippets in isolated temporary directories with timeout guards and stripped environment variables; web projects run inside `<iframe sandbox="allow-scripts">` with console log bridging.
- **Audio & Video**: Supports LiveKit SFU (`/api/v1/classrooms/[id]/livekit-token`) when configured, with automatic peer-to-peer WebRTC signaling over `/ws` as a fallback.

## Environment Variables

Configure these in AI Studio Secrets or `.env.local` (never commit secrets):

- `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME` — Cloud SQL PostgreSQL connection credentials.
- `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` — Enables live Stripe Checkout and signed webhook verification (`/api/v1/payments/webhooks/stripe`).
- `PAYSTACK_SECRET_KEY` — Enables live Paystack Checkout and HMAC-SHA512 webhook verification (`/api/v1/payments/webhooks/paystack`).
- `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` — Optional LiveKit SFU token issuance for large-cohort audio/video.
- `ADMIN_PASSCODE` — Optional passcode for claiming platform administrator privileges on `/admin`.
