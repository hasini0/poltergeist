# Development log

Real events only, newest last. Each entry: date/time (IST), tool, what happened, evidence (commit/file).

- Dec 3 00:15 · Claude Code · Read the brief, checked Kiroween 2025 winners on Devpost, wrote MASTER_PLAN, CLAUDE.md, status doc, Kiro prompt 01.
- Dec 3 · Claude Code · Revised plan with the user's 18 decisions (Architect is MUST, two experiences, Render free tier).
- Dec 3 · Claude Code · Scaffolded npm workspaces (shared/server/client), Express shell with /api/health and static serving, Vite + React shell, render.yaml, MIT license. Verified: typecheck passes, build passes, production server serves client and health; dev proxy forwards /api.
- Dec 3 · Claude Code · Built the visual layer on presentation-only preview data: design system, prefs (Friendly/Haunted, sound, reduced motion), ghost + migration/manifest/resurrection animations, Portrait/Detector/Radio vessels, landing page with "Possess my phone" stage, Architect, Control room, Vessel lab, Join. All art and sound original (see asset-credits.md). Verified: typecheck + build pass; checked in browser at laptop and phone sizes. Found and fixed in review: phone vessel hid the spirit's line, portrait cropped on phones.
- Dec 3 · Claude Code · Made Friendly/Haunted a per-vessel presentation prop (scoped CSS, same shared mood), added per-device switches to the Vessel lab, strengthened the radio apparition. Verified in browser: Friendly tablet and Haunted phone render the same angry mood differently.
- Dec 3 · Claude Code · Read Kiro's soul-engine requirements/design. Wrote docs/integration-requests.md (P1 gaps: line text, puzzle prompts, title in views; event-guard contract bug). Built the contract-bound client layer in client/src/live/ (blocked on shared exports), phone join panel, Hollow Lantern + Masquerade content, Grimoire entries, template library + builder (verified by a reference/reachability script).
- Dec 3 · Claude Code · Read Kiro's updated design (prompt, latestDialogue, activePuzzles). Updated content and live screens to match; recorded remaining open items in docs/integration-requests.md. Masquerade rewritten with souling puzzle; full dialogue coverage; 3 new Architect puzzles; StoryGraph; /demo virtual-device page; unified state screens; Grimoire claims checked against Wikipedia (Britannica blocked) and citations switched.
- Dec 3 · Claude Code · Integrated Kiro's real shared exports: migrated both stories to the real schema (title, puzzle role/interaction; meta files removed), rebuilt the Architect library/builder (dial/choice/text + ritual; 98 generated stories pass schema + completability checks), switched hooks to snapshotGuard/eventGuard/lastSaid/activePuzzles, removed the src/live typecheck exclusion, enabled /join/:sessionId, /host/:sessionId, /demo, wired Architect Inspect/Summon. Added npm run validate:content and check:architect.
- Dec 3 · Claude Code · Release-readiness: real-engine story tests (20/20), validateExperience in builder/content checks, LAN QR addresses, mobile/a11y sweep fixes (overflow, tap targets, contrast), Control-room missing-role warning, security + dependency review, README, deploy guide, e2e checklist, credits. Not committed (user commits manually).

## Dec 3, 2026 (afternoon): first live run on Kiro's socket server, submission drafts (Claude Code)
- Kiro attached `attachRealtime` (uncommitted, Kiro's tasks 10, 13, 16–18 still open). `npm test`: 40 files, 323 tests
  passed (04:53).
- Live in two browser tabs on the Mac (no physical phone yet): pairing, knock migration laptop→phone, per-device
  Friendly/Haunted, refresh rejoin as the same vessel, tab closed → resurrection on the laptop after the grace period,
  nickname remembered afterwards. One-laptop demo: Hollow Lantern with sever/restore mid-story and Masquerade Guest to
  the end. Architect story summoned and played to the end with the Control room.
- Production build on port 3099: restarting the server now shows "The last haunting ended" on the demo and landing
  stage (previously a stale "running" screen).
- Fixed 9 client/content bugs found in the run (list in `docs/e2e-checklist.md`).
- Folklore citations moved to institutional sources first (National Museum of Ireland, Historic Environment Scotland,
  National Records of Scotland, Traditional Ballad Index), each read before citing; wording adjusted to match.
- Landing copy now states plainly what the game is, who it is for and what you need; final button goes to the live demo;
  removed a placeholder GitHub link.
- New: `docs/demo-script.md`, `docs/submission-draft.md`, `docs/recording-checklist.md` (pending items marked).
- Dec 3 (evening) · Claude Code · Built the Local fallback (no network) on Kiro's exported `validateExperience`, `createSessionState`, `registerVessel`, `reduce`, `projectForHost`/`projectForVessel`: `client/src/live/local/localHaunt.ts` hosts them in the tab and speaks the same socket events, selected through a small transport context (`client/src/live/transport.tsx`) used by `useLink`/`useHostSession`. `/demo` offers it when the server is unreachable; the engine probe now requires a real Engine.IO handshake. New `npm run test:fallback` (both stories + 3 Architect stories, with sever → grace → recovery → restore, per-device intensity, nickname memory, no answers in snapshots): 5/5. Played both stories to the end in Chrome via the fallback (one with no server running). Landing repositioned as a reusable platform (new "Who runs a haunting" section). Verified Kiro's proxy-aware rate limiting (#15) in code and tests. Submission docs reviewed for overclaims (browser tabs vs physical phone kept apart); GitHub + Render steps rewritten.
- Dec 3 (19:02 IST) · Kiro · Soul Engine implementation — final engineering pass.
  - Spec: `.kiro/specs/soul-engine/` (requirements.md, design.md, tasks.md, tasks.meta.json). Steering: six files in `.kiro/steering/` (product, tech, structure, testing, engine-invariants, accessibility-security).
  - Shipped: `shared/` schemas, protocol, reducer, projections, `validateExperience`, `registerVessel`; `server/src/sessions` store, command queue, expiry sweeper, presence; `server/src/sockets` gateway, `attachRealtime`, `clientKey`. The only change to existing server code is the hook-in in `server/src/index.ts` (5 lines added).
  - Final run now: `npm test` → Test Files 50 passed (50), Tests 486 passed (486), Duration 4.75s. `npm run typecheck` → the shared, server and client `tsc --noEmit` runs printed no errors.
  - Tests: 21 `*.property.test.ts` files (19 in `shared/src/engine/properties/`, 2 in `server/src/sessions/`). 8 `*.integration.test.ts` files in `server/src/sockets/` (basic, gateway, reconnection, resurrection, simultaneous, memory, inputBounds, final.verify).
  - Findings fixed: pause left the ghost on a dead vessel; the gateway's 16 KB cap is now enforced before parsing; rejoin always submits `vesselConnected`; zod bounds added on inputs.
  - Contract changes: listed in the Contract change log at the end of `.kiro/specs/soul-engine/design.md`.
  - Hook: `.kiro/hooks/engine-tests-on-save.json` (runs tests and typecheck on saving engine files). Its firing inside the IDE has not been observed yet.
  - Dependency advisories: zod has no fix within the allowed version range; deferred.
  - Open: confirm Render's `X-Forwarded-For` semantics after deploy; test on a real phone; capture the hook firing.

## Dec 3 (night): release preparation (Claude Code)
- **#18 static caching**, applied after Kiro confirmed it was done with `server/src/index.ts` (static-file block and
  health route only; `attachRealtime` untouched). Checked with `curl` on `npm start`: `/assets/*` immutable for 1 year,
  HTML `no-cache`, `/api/health` and `/socket.io` `no-store`, a missing asset gives 404 instead of the HTML page.
- **Preview labels:** the hero no longer shows "Preview" while it is still checking for the engine. The header's
  Control room link opens a sample tour; it now says so, links to the real Control room (Create → Summon), and its
  Start / Pause / End buttons, which did nothing, are disabled.
- **Keyboard and accessibility:** automated checks on `/`, `/architect`, `/demo`, `/control` and `/lab` (accessible
  names, labelled inputs, no positive tabindex, one h1, no skipped heading levels) found nothing. Keyboard-only run of
  `/demo?mode=local`: Begin, then knock with Enter, moved the spirit. Fixed: focus fell back to the top of the page
  after Begin (now moves to the host controls); text-input focus ring made stronger. No screen-reader test was done.
- **Clean checkout:** the 220 files that would be committed, copied to an empty folder: `npm ci --include=dev`, build,
  typecheck and `npm test` (50 files, 486 tests) pass; `RENDER=true npm start` serves health, the Socket.IO handshake
  and the app.
- **Repo hygiene:** no credentials, personal email or local paths in those files; no logs, temp files or build output.
- Final checks: typecheck 0 errors; `npm test` 50 files / 486 tests; content 2/2; Architect 98 valid, 0 failed;
  stories 20/20; fallback 5/5; build OK.

## Dec 4: post-push check (Claude Code)
Played an Architect story live end to end (Summon → Control room → one phone-sized device joins → riddle, dial,
ritual → Grimoire), over the real server. All checks re-run green (typecheck, 486 tests, content, Architect,
stories 20/20, fallback 5/5, build). Fixes:
- When the story moves the spirit to a role nobody has, the spirit stays put but its line may say "I'm on the
  radio!". The vessel now adds "No radio is connected, so the spirit stays here." (from the `migrationSkipped` event).
- Copy-link buttons failed silently where `navigator.clipboard` is missing (plain `http://` on a LAN). New
  `copyText` falls back to a selection copy; the Control room also shows the invite link as selectable text.
- Outdated code comments (written before the engine existed) corrected.

## Dec 4: horror layer

A presentation-only horror layer in `client/src/horror/`. No engine, server or shared files changed.

- **Consent first.** A new `scares` preference (off by default, stored on the device) gates every sudden scare. It only
  takes effect in Haunted. The landing page and `/demo` offer **Enter Haunted mode** with a warning dialog; accepting
  plays the awakening sequence. The skull button in the header turns scares off at any time.
- **Original artwork.** SVG face (three variants), eyes, a hand and a tall silhouette, all drawn in code.
- **Event-driven scares** (`VesselHaunt.tsx`), deduplicated by `eventId`. The first placement emerges from the portrait,
  each `spiritMigrated` plays depart on the source and arrive on the destination, and `spiritRecovered` plays the
  resurrection with "YOU CANNOT KILL WHAT IS ALREADY DEAD." A `puzzleFailed` for this device's own answer brings the
  angry face. On the radio, a `puzzleSolved` brings the face in the static, but it is skipped when the spirit moves in
  the same revision.
- **Ambient scares** on a bounded random timer (first 14–26 s, then 22–50 s). Only one effect may be on screen across
  the whole page, with 12 s of quiet after any scare. They pause while the tab is hidden and stop when the page changes,
  the story ends, the link drops, or scares or Haunted are turned off. They never move the ghost or imitate a migration.
- **Vessels.** Portrait: eyes that follow the pointer and a passing figure. Detector: spectral trace, interference and a
  lurking shadow. Radio: a drowned face behind the glass and whispers near a station. A severed screen collapses like an
  old tube set. While the spirit searches, candles go out, red eyes sweep the room and a heartbeat plays.
- **Audio.** Distant knocks, whisper, breath, heartbeat, riser, sting, interference and a Friendly shimmer. All
  synthesised, behind a limiter, off until the player turns sound on, with a volume slider.
- **Friendly / reduced motion.** Friendly gets warm sparks, never faces. Reduced motion turns every scare into a slow fade.
  No strobing.
- **`/demo` guidance.** A "Now" objective bar comes from the host view plus the launched story, and never gives answers.
  The device that needs you glows. A clearly labelled **Preview the scares** panel is there too: decoration, not a game
  event.
- **Fixes found while testing:**
  - Scares inside a scrolling phone frame were centred off-screen. They are now pinned to the visible screen.
  - The start of a story fired two scares at once. It now fires only "emerge".
  - Scare text broke mid-word in small frames. It is now sized to its frame.
  - Three simultaneous scares on the radio-name answer. Now only the migration plays.
- **Checks:** typecheck 0 errors. `npm test` 52 files, 493 tests (new: `scareBus.test.ts`, `objective.test.ts`).
  `validate:content` 2/2, Architect 98/0, stories 20/20, fallback 5/5, build OK.
- **Browser, Chrome on the Mac, dev server and the production build:** the full Hollow Lantern story in `/demo` with
  scares on, from start to Grimoire. The logged sequence was emerge → depart/arrive → rage → depart/arrive → face in the
  static → sever → resurrection → restore → depart/arrive → ritual → finale, plus one ambient whisper at 31 s. Also
  tested: Friendly (only warm sparks, no rage), reduced motion (soft fades), changing pages (effects cleared), the
  local fallback (same scares), 375 px phone layout (no sideways scroll) and no console errors on the production build.
  **Not tested on a physical phone.**

## Dec 4: corrections in Kiro's files (approved by the user)

Small factual fixes only. No requirement, property, task, schema or engine code changed.
- `.kiro/specs/soul-engine/design.md`: the Testing Strategy paragraph described the removed `engine-tests-on-save` hook as
  current. It now names `engine-tests-on-agent-stop.json` (`Stop` trigger, firing not yet observed). The socket schema
  path is corrected to `shared/src/protocol/socket.ts`, and a change-log row is added.
- `.kiro/specs/soul-engine/tasks.md`: a "where the finished work lives" note maps planned file names to the real ones
  (property tests in `shared/src/engine/properties/`, `*.integration.test.ts`, `gateway.ts`, `expirySweeper.ts`, the
  hook file).
- `.kiro/steering/structure.md`: removed the nonexistent `shared/compiler/` folder (the validator is
  `engine/validateExperience.ts`) and added the rule allowing small factual fixes with the user's approval.
- `.kiro/steering/testing.md`: "on-save hook" now reads "the test hook (run when an agent turn ends)".
- Reviewed with no fault found: the socket gateway (guards, identity from the binding, stale-socket handling,
  payload caps), the disconnect-cause mapping (recorded only, not used for decisions) and the spec counts (28
  requirements, 22 properties, 83/83 tasks).
- Checks after the fixes: typecheck 0 errors, 52 files / 493 tests, content 2/2, Architect 98/0, stories and fallback
  green, build OK.
