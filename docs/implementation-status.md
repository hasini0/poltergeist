# Implementation status

Last updated: Dec 3, 2026 (integration pass).  Legend: ⬜ todo · 🟨 in progress · ✅ done and tested

## Phase 0 — Planning (Claude)
- ✅ Environment checked: Node 23.7.0, npm 10.9.2, git 2.47.1, empty repo on `master`, Kiro Crew installed, Kiro IDE being installed (Kiro Pro active)
- ✅ Plan revised with user's 18 decisions (Architect is MUST, two experiences, Render free tier)
- ✅ `docs/MASTER_PLAN.md`, `CLAUDE.md`, this file
- ✅ First Kiro prompt saved: `docs/kiro-prompts/01-steering-and-soul-engine-spec.md`

## Phase 1 — Foundation
- ✅ (Claude) npm workspaces `shared/ server/ client/`, TS strict, Vitest + fast-check + zod installed, `.gitignore`, `.env.example`, MIT LICENSE, render.yaml
- ✅ (Claude) Express /api/health, Vite shell with "spirits are waking" check, Express serves built client (tested locally)
- ⬜ (Claude) Empty deploy live (host TBD — needs your OK)
- ✅ (Kiro) Steering docs in `.kiro/steering/` (on disk, not yet committed)
- 🟨 (Kiro) Spec `.kiro/specs/soul-engine/`: requirements ✅ design ✅ tasks in progress

## Phase 2 — Engine (Kiro) — top priority
- ⬜ Zod schemas + protocol types in `shared/`
- ⬜ `reduce(state, command)` engine: spirit, one active vessel, mood, memory, revision
- ⬜ Server sessions, host/participant tokens, Socket.IO, snapshots
- ⬜ Property tests (one vessel, revision never decreases, invalid command ≠ state change, session isolation)
- ⬜ Kiro hook runs engine tests and is shown firing

## Phase 3 — Haunted frontend (Claude)
Visual layer done (Dec 3), driven by PREVIEW data only (`client/src/preview/`). Not yet connected to any engine.
- ✅ Design system: tokens, atmosphere (fog, grain, motes, vignette), candles, gilt ornaments, device frames, buttons/panels/forms
- ✅ Prefs: Friendly/Haunted, sound toggle (off by default, Web Audio synth), reduced motion (system + manual), persisted per device
- ✅ Ghost with 7 moods, pointer-following eyes, arrive / leave / recover animations, ectoplasm particles, cross-screen spirit trail
- ✅ Vessels: Haunted Portrait (knock), Spirit Detector (gauge, lamps, trace, decoded text), Spirit Radio (drag/keyboard dial, captions), Severed overlay
- ✅ Landing page with "Possess my phone" stage (preview animation + QR to /join), vessel showcase, resurrection demo, folklore teaser, accessibility
- ✅ Haunt Architect layout (5 steps, summary, compiler + graph placeholders) · ✅ Control room layout · ✅ Vessel lab (future virtual mode) · ✅ Join page (visual)
- ✅ Cold-start "spirits are waking" banner with retry
- Checked in browser at 1440×900 and 375×812: no console errors, no horizontal scroll; migration, sever→recover, Friendly + reduced motion verified
- ✅ Per-viewer presentation: every vessel and the ghost take an optional `intensity` prop (falls back to the device setting); styling is scoped so Friendly and Haunted vessels can sit side by side. Mood stays shared; only its look changes. Lab has a Friendly/Haunted switch per virtual device.
- ✅ Integrated with Kiro's real shared exports (Dec 3): `client/src/live/` is now type-checked and bundled; live routes `/join/:sessionId`, `/host/:sessionId`, `/demo` enabled. They show an honest "engine is silent" screen until Kiro's socket server is attached. Uses real `snapshotGuard`, `eventGuard` (hold/apply/drop, bounded), `lastSaid.lines`, `activePuzzles` (text/choice/dial, solved status, recovery fallback):
  - typed socket + `useLink` (snapshotGuard, event acceptance, reconnect, severed/expired/denied/offline states, commandIds)
  - `useHostSession` (create inline experience, hostAttach, admin commands) · `useVesselSession` (join / rejoin with stored credentials, slots)
  - `useSpiritPresence` (position from snapshot only; events pick migrate vs recover animation; suspense during grace)
  - `VesselScreen` (/join/:sessionId), `LivePossessionStage` (landing: laptop = host + Portrait, QR + copy link), `LiveControlRoom` (/host/:sessionId)
- ✅ Phone landing: "Possess my phone" on a phone opens a join panel (open invite link / go host on a laptop), never asks it to scan itself
- ✅ Live screens use Kiro's `latestDialogue` and `activePuzzles`; content files only add placement, titles and per-viewer variants
- ✅ Ritual knock progress on the portrait · one StateScreen for waking / waiting / lost / ended / invalid states
- ✅ New presentational pieces: SuspenseVeil (grace period), PuzzleCard, ClueList, Finale with Grimoire pages
- ⬜ Not yet tested on a real phone or in Safari

## Phase 4 — Resurrection (Kiro)
- ⬜ Presence + grace period · ⬜ fallback vessel choice · ⬜ pause when none · ⬜ "sever vessel" real disconnect · ⬜ tests

## Phase 5 — Story + accessibility (Claude)
- ✅ Hollow Lantern + Masquerade Guest as data in Kiro's schema (`content/experiences/*.json`) + public `.meta.json` (titles, prompts, radio bands). Reference/reachability checked by script; not yet run through Kiro's `validateExperience` (not published yet)
- ✅ 5 Grimoire entries; all 9 claims checked against the cited Wikipedia pages on Dec 3 (Britannica blocked automated reading, so it is no longer cited); 3 wordings tightened. A human should still re-read before submission
- ✅ Both stories: puzzle `prompt` field, essential flags on instruction lines, every dialogue has all 12 mood × intensity variants
- ⬜ Friendly/Haunted, sound, reduced motion, captions

## Phase 6 — Compiler (Kiro) + Haunt Architect (Claude) — MUST
- ⬜ (Kiro) compiler checks + PBT · ⬜ (Kiro) spec for compiler incl. Architect output review
- ⬜ (Claude) Architect form: title, theme, spirit, vessels, difficulty, intensity, puzzle picks
- ✅ (Claude) template library (`content/templates/library.json`) + deterministic builder → real Experience JSON (`client/src/live/architect/buildExperience.ts`, checked by script)
- ✅ (Claude) Architect form options now read from the same library
- ✅ (Claude) 3 new library puzzles (spirit's own name hidden on the radio, souling, Samhain) so built stories differ in structure, vessels and folklore
- ✅ (Claude) StoryGraph component + `toGraph(experience)` for the Inspect step
- ✅ (Claude) Inspect builds + validates with the real ExperienceSchema and draws the graph; Summon calls session:create (enabled automatically when the engine responds) · ⬜ compiler report UI · ⬜ read-only story graph · ⬜ Summon launches it
- ✅ (Claude) *The Masquerade Guest* rewritten: 4 scenes, branching start (knock OR tune), 2 folklore puzzles (guising, souling) on different vessels. Running it needs the engine
- ⬜ (SHOULD) live AI generation, labelled

## Phase 7 — Virtual mode (Claude) · Phase 8 — Deploy + submission
- 🟨 `/demo` written (`client/src/live/VirtualDemo.tsx`): host + 3 virtual vessels on real sockets, real sever/restore, spirit trail between frames. Blocked on shared exports; offline fallback blocked on request #7
- ⬜ Phone test on deployed URL · ⬜ README · ⬜ kiro-usage.md · ⬜ video · ⬜ Devpost · ⬜ blog · ⬜ social

## Release readiness (Claude, Dec 3)
- ✅ `npm run test:stories`: both built-ins + 8 generated stories played to the end on Kiro's real `reduce`/`projectForVessel`, clean and with a mid-story disconnect + grace + recovery: 20/20 pass; no answers in any vessel view
- ✅ Builder and content check now use Kiro's `validateExperience`
- ✅ LAN pairing: dev QR/invite links use the Mac's network address instead of localhost; warning shown if a link would still be localhost
- ✅ Mobile/a11y sweep at 375 px: no sideways scroll on any route (fixed laptop-base overflow), no control under 32 px, all controls named, one h1 per page, text contrast ≥ 4.5:1 (gold-dim raised to 5.2:1+)
- ✅ Control room warns when a role has no live device (story could stall); reassigning fixes it (tested on the real reducer)
- ✅ Security sweep: no secrets, no env files, no raw HTML/eval, no credentials in URLs/logs; prod audit advisories documented in docs/integration-requests.md
- ✅ README rewritten for players/judges; docs/deploy-render.md; docs/e2e-checklist.md; asset credits updated
- ⬜ Local fallback: waits on a shared `registerVessel` helper (request #14)
- ⬜ Real device tests (Mac + phone): wait on Kiro's socket server

## Known limitations (keep honest)
- Puzzle answers of built-in and Architect stories are visible in the browser bundle (snapshots never send them).
- Local fallback waits on Kiro exporting reduce + projections + validateExperience.
- Sessions live in server memory; a server restart ends live sessions.
