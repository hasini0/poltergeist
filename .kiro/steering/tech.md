---
inclusion: always
---

# Tech stack and TypeScript conventions

## Stack
- npm workspaces: `shared/` (`@poltergeist/shared`), `server/` (`@poltergeist/server`), `client/`.
- Node 20+, TypeScript strict everywhere, ESM (`"type": "module"`).
- Server: Express 4 + Socket.IO 4, run with `tsx`.
- Client: React 18 + Vite 6.
- Validation: Zod 3. Tests: Vitest 3 + fast-check 4.
- Deploy: Render free tier, one process serving the built client and the socket server.
- Not allowed: Redis, databases, microservices, auth providers, new paid services. Do not add dependencies without asking the user.

## Commands (run from repo root)
- `npm test` runs `vitest run`.
- `npm run typecheck` runs `tsc --noEmit` in every workspace.
- `npm run dev` starts server and client. Do not start it as a blocking command in chat.

## TypeScript conventions
- Types for schemas come from Zod: `export type X = z.infer<typeof XSchema>`. One definition, in `shared/`. Never redefine them in server or client.
- No `any`. Use `unknown` and narrow with Zod at trust boundaries.
- Model variants as discriminated unions on a `type` field. Switch exhaustively with a `never` check.
- Prefer `readonly` data and returning new objects. The engine never mutates its input.
- Import from `@poltergeist/shared`, not by relative path across workspaces.
- Use `import type` for type-only imports. Named exports only.
- Randomness and time are injected (`ctx`), never read inside `shared/engine`.
- Secrets only in env vars. `.env.example` lists names only.
