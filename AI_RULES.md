# AI_RULES.md — Thirteen Game (Tiến Lên Score Tracker)

Realtime, multi-device score-tracking PWA for the Vietnamese card game Tiến Lên ("Thirteen").
Full-stack: SSR React Router frontend + Express/Socket.IO backend + PostgreSQL.

## Tech Stack

- **React 19 + React Router v7 (framework mode, SSR enabled)** — route config in `app/routes.ts`, route modules (pages, loaders, actions) in `app/routes/`.
- **TypeScript (strict)** everywhere; path alias `~/*` → `app/*`.
- **Vite + Tailwind CSS v4** (`@tailwindcss/vite`) with `tw-animate-css`; theme via CSS variables in `app/app.css`.
- **shadcn/ui** primitives built on **radix-ui** + `class-variance-authority` + `clsx` + `tailwind-merge`, located in `app/components/ui/`.
- **Zustand** for client-side global state (persisted to localStorage) in `app/stores/`.
- **Socket.IO** for all realtime sync — client wrapper `app/lib/socket.client.ts`, server bootstrap `app/lib/socket.server.ts`; one room per session: `session:${code}`.
- **Express 5** (`server/index.ts`) serves the React Router build and mounts Socket.IO on the same HTTP server; bundled with **tsup**, watched with **tsx** in dev via `concurrently`.
- **PostgreSQL + Drizzle ORM** (`drizzle-orm` + `pg`) — schema in `app/db/schema/`, client in `app/db/client.server.ts`; **codebase-first** schema management with `drizzle-kit push` (do NOT use `db:migrate`).
- **Feature libs**: `lucide-react` (icons), `recharts` (charts), `qrcode` + `@yudiel/react-qr-scanner` (QR), `web-push` (push notifications), `yet-another-react-lightbox`, `read-vietnamese-number`.
- **Tooling**: Vitest for tests (colocated `*.test.ts`), Docker multi-stage build (`node:20-alpine`), PWA via `public/manifest.json` + `public/sw.js`.

## Library Rules — what to use for what

| Concern | Use | Don't use |
|---|---|---|
| UI primitives | Existing shadcn/ui in `app/components/ui/*` | Editing the ui primitives directly (compose new components in `app/components/` instead) |
| Variants / class merging | `cva` + `cn()` from `app/lib/utils.ts` | Manual string concatenation of class names |
| Styling | Tailwind utility classes | Per-component CSS files, CSS-in-JS, inline styles (except truly dynamic values) |
| Icons | `lucide-react` | Emoji or hand-rolled SVG icons |
| Client global state | Zustand stores in `app/stores/` | Redux, Context-based state, React Query |
| Local component state | `useState` / `useReducer` | Lifting state into global stores unnecessarily |
| Data fetching / mutations | React Router loaders + actions in route modules, delegating to `app/lib/*.server.ts` | axios, react-query, ad-hoc `fetch` for game data |
| Realtime game sync | Socket.IO via `app/lib/socket.client.ts` | Polling HTTP endpoints for game state |
| Database access | Drizzle ORM through `db` from `app/db/client.server.ts`; tables defined in `app/db/schema/` and re-exported from `schema/index.ts` | Raw SQL, raw `pg` queries outside the client, Prisma or other ORMs |
| Schema changes | Edit `app/db/schema/*` then `npm run db:push` | Hand-editing SQL files in `drizzle/` or `db:migrate` |
| Server-only logic | Files suffixed `.server.ts` in `app/lib/` (e.g. `round.server.ts`, `push.server.ts`); secrets loaded via `app/lib/env.server.ts` (dotenv) | Importing `.server` modules from client code; hardcoding secrets |
| Charts | `recharts` | Chart.js, d3 |
| QR codes | `qrcode` (generate), `@yudiel/react-qr-scanner` (scan) | Other QR libraries |
| Push notifications | `web-push` via `app/lib/push.server.ts` / `app/helpers/push-subscribe.ts` | Firebase FCM |
| Vietnamese number reading | `read-vietnamese-number` | Custom converters |
| Tests | Vitest, colocated `*.test.ts` | Jest |

## Architecture Rules

- **Where logic lives** (do NOT put logic in `app/modules/**` — those files are empty stubs):
  - HTTP handling + DB writes → route loaders/actions in `app/routes/`.
  - Server logic → `app/lib/*.server.ts`.
  - Pure calculations (scoring math) → `app/helpers/` with colocated Vitest tests.
  - UI logic → `app/hooks/`; client realtime state → `app/stores/useSessionStore.ts`.
- **Realtime flow (authoritative server)**: route writes DB → client emits socket command (`round:publish`, `round:delete`, …) → socket server re-reads DB → broadcasts events (`round:finished`, `score:updated`, `round:deleted`) → clients update the Zustand store. Never trust client-sent scores; always re-read DB server-side.
- New pages must be registered in `app/routes.ts` and implemented as route modules under `app/routes/` (nested routes use dot naming, e.g. `session.$sessionId.match.tsx`).
- PWA assets live in `public/` (`manifest.json`, `sw.js`).

## Commands

- `npm run dev` — Vite (:5173) + Express/Socket server (:3000) together.
- `npm run build` / `npm start` — production build (client + tsup server bundle) and run.
- `npm run typecheck` — react-router typegen + tsc.
- `npm run db:push` — sync the Drizzle schema to the database.
- `npm test` — Vitest.
