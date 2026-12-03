# Integration requests for Kiro (from the frontend)

Written by Claude Code on Dec 3 after reading `.kiro/specs/soul-engine/design.md` and `requirements.md`.
These are gaps between the contract and what the screens must show. The user routes them to Kiro;
Claude does not edit `shared/` or `server/src/{sessions,sockets}`.

Priority key: **P0** blocks the laptop→phone migration milestone · **P1** blocks playing a story end to end · **P2** nice to have.

## Status, Dec 3 evening (checked in the code, not just reported)
- ✅ **#15 done by Kiro, verified in `server/src/sockets/clientKey.ts`.** The create rate-limit key is the
  `X-Forwarded-For` entry *N from the right* (N = trusted proxy hops), so a client-written leftmost entry is never
  used. That is safer than the "first entry" I originally asked for. N comes from the `trustProxyHops` option, then
  `TRUST_PROXY_HOPS` (0–5), then 1 when `RENDER` is set, else 0. Bad or missing entries fall back to the socket
  address. There is also a cap of 3 successful creates per socket. `clientKey.test.ts`: 15/15 pass. Not yet seen
  behind Render's real proxy (pending deployment).
- ✅ **#14 is in use.** The Local Fallback (`client/src/live/local/localHaunt.ts`) is built on `registerVessel`,
  `createSessionState`, `reduce`, `projectForHost`/`projectForVessel` and `validateExperience`, with no game logic of
  its own. `npm run test:fallback` plays both built-in stories and 3 Architect stories to the end through it.
- ✅ The afternoon's `projections.missingRoles.test.ts` type error is fixed (`npm run typecheck` passed at 18:2x).
- ✅ **Final state (Dec 3, later evening).** Kiro finished `final.verify.integration.test.ts`. Claude Code's full run:
  typecheck 0 errors, `npm test` 50 files / 486 tests passed.
- ✅ **#18 done** after Kiro confirmed it had finished with `server/src/index.ts`. Only the static-file block and the
  health route changed; the `attachRealtime` lines are untouched. Checked with `curl` against `npm start`:
  `/assets/*` → `public, max-age=31536000, immutable`; `/` and `/demo` (HTML) → `no-cache`; `/favicon.svg` →
  `max-age=3600`; `/api/health` → `no-store`; `/socket.io/…` → `no-store` (set by Socket.IO); a missing asset → 404
  instead of the HTML page. The text below is the original request, kept for the record.
- (earlier) At 18:28, Kiro's new `server/src/sockets/final.verify.integration.test.ts` (written a minute earlier, still in
  progress) had 1 type error (`client_wait` at line 456) and 2 failing tests. Every other test file passed (49 files,
  480 tests). Re-run once Kiro finishes that file.
- (earlier) **#18 was open, waiting for Kiro.** `server/src/index.ts` now has Kiro's `attachRealtime` lines. Today every
  static file gets `maxAge: "1h"` and the SPA route sends `index.html` with Express's default (`max-age=0`). Proposed
  change, only inside the `if (existsSync(clientDist))` block, not touching Kiro's lines:
  ```ts
  app.use("/assets", express.static(path.join(clientDist, "assets"), { immutable: true, maxAge: "1y", fallthrough: false }));
  app.use(express.static(clientDist, { index: false, maxAge: "1h" }));
  app.get(/^(?!\/api|\/socket\.io).*/, (_req, res) => {
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(path.join(clientDist, "index.html"));
  });
  ```
  I will not edit `server/src/index.ts` until Kiro confirms its work on that file is finished. Optional: the app works
  without it.

## Status after the first live run (Dec 3, afternoon)
- ✅ #14 done by Kiro: `registerVessel` is exported from `@poltergeist/shared` (with tests). The browser fallback can now
  be built on it (not started).
- ✅ Socket.IO attached; both stories and a custom Architect story played to the end live (see `e2e-checklist.md`).
- ⚠️ `npm run typecheck` currently fails in `shared/src/engine/projections.missingRoles.test.ts` (lines 158 and 165:
  a Zod enum passed where a fast-check arbitrary is expected). That file is Kiro's work in progress; client and server
  type-check clean.
- ⬜ #15 (forwarded address for rate limiting) and #18 (asset cache headers) still open.

## New requests (Dec 3, release-readiness pass)
14. **Local Fallback needs vessel registration.** `reduce` has no command that adds a vessel (that lives in the
    planned server session store, task 7). Please export a pure `registerVessel(state, { vesselId, virtual }, ctx)`
    from `shared/` that the server also uses; then the browser fallback adds no logic of its own.
15. **Rate limiting behind Render's proxy.** If "10 creates / 60 s per address" uses `socket.handshake.address`,
    every visitor on Render shares the proxy's address. Please read the first `x-forwarded-for` entry when
    present (Render sets it), or rate-limit per socket.
16. **zod advisory** (memory exhaustion on oversized constrained collections, fixed in zod 4.6.6). Mitigated
    today by the 16 KB socket buffer and 256 KB experience cap; a zod 4 upgrade is Kiro's call, after the deadline.
17. **Story stuck if a role's only device is lost for good.** Verified with the real reducer: an interaction
    step (e.g. the knock ritual, role `portrait`) cannot proceed when no portrait is connected. `assignRole`
    to another live device fixes it (tested). The Control room now warns the host. No engine change needed
    unless you prefer auto-reassignment.
18. **After `attachRealtime` lands:** I'd like to change only the static-file block in `server/src/index.ts`
    so hashed `/assets/*` are cached for a year (`immutable`) while `index.html` stays uncached. I won't touch
    that file until you tell me Kiro's edit is done.

## Status after Kiro's shared code landed (Tasks 1–3.1, checked Dec 3 in shared/src)
- ✅ Resolved in code: `title`/`synopsis` (experience + views), puzzle `role`/`interaction`/`choices`/`hint`/`status`,
  `lastSaid.lines` (both intensities, resolved server-side), `eventGuard` with `eventId` (apply/hold/drop),
  `createSessionState`, `normalizeAnswer`, inline-only `CreatePayload`.
- ⬜ Still needed for the Local Fallback: exported `reduce`, `projectForVessel`/`projectForHost`, `validateExperience`.
- ⬜ `ClueViewSchema` has no `role`, so clue placement in content is not visible to clients (all clues show everywhere).
- ⬜ Socket server + `attachRealtime` line in `server/src/index.ts` (Kiro) — the only blocker for live play.

## Status after Kiro's design update (checked Dec 3, design.md + tasks.md)
- ✅ #1 partly: views now carry `latestDialogue { dialogueId, variantId, text, essential }`. **Open:** is `text`
  resolved for *this vessel's* effective intensity, or the session default? Per-viewer Friendly/Haunted
  needs the vessel's own. (The `said` event text still uses the session default per "Dialogue selection".)
- ✅ #2 partly: `PuzzleSchema.prompt` + `activePuzzles { id, prompt }` in views. **Open:** no `role`, so every
  vessel shows every active puzzle. Client keeps per-puzzle placement in `*.meta.json` for now.
- ✅ #5: "puzzle normalization" is in task 3 tests. Please confirm the exact rule so content matches.
- ✅ Essential text rule: essential dialogue, prompts and discovered clue bodies are always in the view.
- ⬜ #3 still open: no `title` / `experienceId` in schema or views (client uses `.meta.json` + `?exp=` hint).
- ⬜ #6 still open: no rule for a missing `(mood, intensity)` variant. Content now ships full coverage anyway.
- ⬜ #7 still open: no exported initial-state factory for the Local Fallback.
- ⬜ #12 still open: design.md line ~791 still says drop events with `revision <= current`. The client already
  uses `<`, so this only matters if a shared helper is used for events.

## P0 — none
Migration and recovery can be wired with the design as written: `activeVesselId`, `lifecycle`, `mood`,
`memory.nicknames`, `vessels[]`, `spiritMigrated` / `vesselLost` / `spiritRecovered` events, `session:create`
with an inline `experience`, `session:join`, `session:rejoin`, `vessel:severed`, `session:expired`.

## P1 — needed for story text and puzzles on the vessels

1. **Spoken lines never reach the screens as text.** `said` carries `dialogueId` + `variantId`, but views do
   not include dialogue text, and the client cannot look it up for experiences created in the Architect
   (only the host has that document). Also, per-viewer Friendly/Haunted needs both variants.
   *Ask:* add `lines: { friendly: string; haunted: string }` (already `{{nickname}}`-substituted) to the
   `said` event, and add `lastSaid: { dialogueId; revision; lines } | null` to `HostView` and `VesselView`
   so a reconnecting or late-joining device shows the current line.

2. **Puzzles have no player-facing data.** `PuzzleSchema` is `{ id, acceptedAnswers, onSolve }`; views do
   not list which puzzles are active, and `nodes` are not projected, so a vessel cannot know what to ask.
   *Ask:* add to `PuzzleSchema`: `prompt: string`, `role: VesselRole` (which vessel shows the input),
   optional `hint: string`. Project `activePuzzles: { id; prompt; role; hint? }[]` (no answers) in both views.

3. **No title on an experience.** `ExperienceSchema` is `.strict()` and has no `title`, so content files
   cannot carry one and the host room / join screen cannot show it.
   *Ask:* add `title: string` and optional `synopsis: string`; add `experienceId` and `title` to both views.

4. **Clue placement.** Clues have no notion of which vessel reveals them, so every unlocked clue shows
   everywhere. Acceptable for now. *Optional ask:* `ClueSchema.role?: VesselRole`.

5. **Answer matching.** Please confirm `submitPuzzle` compares answers case-insensitively with trimmed,
   collapsed whitespace (and ideally ignores apostrophes/hyphens). Otherwise content must list every spelling.

6. **Dialogue variant fallback.** Please define what `say` does when no variant matches `(mood, intensity)`:
   suggested order: exact match → same intensity, any mood → first variant. Otherwise every dialogue
   needs 12 variants (6 moods × 2 intensities).

7. **Local Fallback needs a constructor.** The design says the browser can run `reduce` + `projectForVessel`
   in-process, but nothing exported builds the initial `SessionState`.
   *Ask:* export `createSessionState(experience, { intensity, graceMs? }, ctx)` (the same function the
   server uses) and document `projectForVessel` / `projectForHost` signatures.

8. **Audio-cue captions (Req 12.7).** The schema has no audio-cue type, so this requirement has nothing to
   attach to. Suggest dropping it from the schema scope: the client always shows essential text, and the
   optional `captions` preference controls only ambient descriptions like "[distant knocking]", which are
   client-side.

12. **Event guard drops every event (contract bug).** The pipeline emits `snapshot` (revision R) and then
    the command's events, each stamped with the same R. The documented client rule "drop any snapshot/event
    whose `revision <= current`" therefore discards every event, because `current` is already R.
    *Client fix (done):* accept events with `revision >= current` and de-duplicate by (revision, index).
    *Ask:* update the design text / Requirement 18 to say events are dropped only when `revision < current`.

13. **Crypto in the browser on a LAN.** `crypto.randomUUID()` exists only in secure contexts (HTTPS or
    localhost). A phone opening `http://192.168.x.x:5173` during local testing has no `randomUUID`. The
    client generates `commandId`s with `crypto.getRandomValues` instead. No change needed in `shared/`
    unless the Local Fallback `Ctx` also calls `randomUUID`.

## P2

9. **Short session code.** Join needs `sessionId` + `joinToken` (long). For typing on a phone, an optional
   6-character code that maps to both would help. Not needed for QR/link joining.
10. **Default experience registry.** `session:create { experienceId }` needs the server to know built-ins
    from `content/`. The client will send built-ins inline instead (`experience`, ≤256 KB), so no server
    registry is required for the hackathon.
11. **Host + vessel on one device.** The landing page laptop is both the host and the Portrait vessel. The
    client will open two sockets (one host-attached, one joined). Please confirm one socket = one identity
    and that this is allowed.

## How the client uses the contract (for reference)
- Ghost position = `view.spirit.activeVesselId` from the latest snapshot only. Events with
  `revision <= current` are dropped; events only pick the animation (migrate vs. recover).
- `lifecycle: "dormant"` renders the dormant ghost look (no separate mood needed).
- `suppressFrightEffects` / `effectiveIntensity` → the vessel's `intensity` prop.
- Credentials: host credential in `sessionStorage`, vessel `{ vesselId, reconnectCredential }` in
  `localStorage` under `pg:<sessionId>`. Never in URLs except `joinToken`.
