# Devpost submission draft

Draft only. Every claim below must match what the final video and the live app show. Items marked ⏳ are not
verified yet; remove or reword them if they are still pending at submission time.

**How things were tested so far (Dec 3, 2026).** Keep these apart in every sentence:
- **Browser tabs:** two or more Chrome tabs on one Mac against Kiro's real Socket.IO server, one tab sized like a phone.
  This tests the real network protocol, but **not** a physical smartphone.
- **Local fallback:** the in-browser engine with no server, in Chrome on the Mac (dev build and production build).
- **Scripts:** headless runs of the real engine (`test:stories`, `test:fallback`, `check:architect`) and Kiro's
  Vitest suite.
- **Physical smartphone:** ⏳ not done yet. No real phone has scanned a QR code, been locked, or used mobile data.

**Name:** POLTERGEIST: The Haunt Engine
**Category:** Frankenstein
**Tagline (under 200 characters):** A reusable engine for Halloween experiences: guests join by QR on the phones and laptops already in the room, and one ghost moves between screens.

**Links:** ⏳ live app (Render) · ⏳ video (YouTube) · ⏳ public GitHub repository

---

## Inspiration
A haunted house needs props, speakers and hardware that most people don't own: not the family hosting a party, not
the librarian running a Halloween night, not the small escape room. But every room full of people is also a room full
of screens: phones, a laptop, a tablet, an old phone in a drawer. We wanted an engine that turns those screens into
one haunted room, with a single ghost that travels between them, and that anyone can reuse for their own story.

## What it does
POLTERGEIST is a reusable engine for screen-based Halloween experiences, for event organisers, haunted attractions,
escape-room designers and groups.
- **Possess my phone.** The laptop shows a QR code. Each device scans it and joins in the browser: no app, no account,
  no camera or microphone. Every device becomes a prop: a haunted portrait, a spirit detector or a spirit radio.
  Up to 16 devices per haunting.
- **One spirit, many screens.** A single ghost lives on the server and moves between devices as the story unfolds.
  It remembers the nicknames players give it and what they did, and uses them in later lines.
- **Resurrection.** If the device holding the spirit disconnects, the server waits three seconds and then brings the
  spirit back on another device with its memory intact. Puzzles that needed the missing device move to the remaining
  ones. If the only device with a needed role is gone for good, the host gives that role to another device in the
  Control room, which warns when this is needed.
- **Friendly or Haunted, per person.** Each device chooses its own intensity. Everyone plays the same story and sees
  the same clues; only the tone and visuals change.
- **The Haunt Architect.** Hosts build a new haunting from templates: theme, spirit, devices, difficulty, intensity and
  puzzles. The engine's own validator checks that the story can be finished before it is summoned, and a graph shows
  the path from awakening to release. Stories are data (JSON), never code.
- **The Control room.** The host sees every device, assigns roles, moves the spirit, severs and restores devices, and
  watches the spirit's mood, memory and a live event ledger.
- **Two built-in stories:** *The Curse of the Hollow Lantern* (about 10 minutes: riddle, radio frequency, the spirit's
  name, a three-knock ritual) and *The Masquerade Guest* (about 6 minutes).
- **The Grimoire.** Solving puzzles unlocks short pages on real traditions (turnip lanterns, Samhain, guising, souling,
  All Hallows' Eve) that keep documented history separate from legend and cite their sources (National Museum of
  Ireland, Historic Environment Scotland, National Records of Scotland, the Traditional Ballad Index, Wikipedia).
- **One-laptop demo.** Three virtual devices on one page, each a separate live connection to the server.
- **Local fallback (no network).** If the server can't be reached, the demo offers a clearly labelled fallback that
  runs the *same* shared engine inside the browser tab, with three simulated devices. Phones can't join it; the
  networked engine stays the default.
- **Accessible by default.** Every spoken line, clue and puzzle is written on screen; sound is off until turned on;
  reduced motion is respected. (⏳ No full keyboard or screen-reader audit yet.)

## How we built it
- **Kiro** built the engine spec-first. The `soul-engine` spec has 28 requirements written as EARS-style
  "THE … SHALL" statements, a design with 22 numbered correctness properties and a contract change log, and a task
  list (83 tasks, all complete) that turned the properties into fast-check property-based tests (21 property-test
  files) and real-socket integration tests (9 files). Six steering documents (product, structure, tech, testing,
  engine invariants, accessibility and security) kept it consistent.
  Kiro implemented the shared Zod schemas, the pure `reduce(state, command)` engine, per-device projections, the
  experience validator, the server session store, presence and grace timers, proxy-aware rate limiting and the
  Socket.IO gateway. Kiro also has one agent hook, `engine-tests-on-agent-stop`, that runs the tests and typecheck
  whenever a Kiro agent turn ends. (⏳ The hook file exists; it has not yet been seen firing in the Kiro IDE. Keep this sentence
  only once it has, and screenshot it.)
- **Claude Code** built the React client (vessel screens, animations, the Architect, the Control room, the demo and
  the Local fallback host), the story content and template library, the Grimoire, and the scripts that play every
  story to its ending against Kiro's real engine.
- The two tools shared one repository with written ownership rules: the client never redefines a contract, it imports
  Kiro's schemas from `@poltergeist/shared`. When the frontend needed something new (dialogue text in snapshots,
  puzzle placement, an event guard, a pure vessel-registration function), it went to Kiro as a written integration
  request instead of being patched around.
- **One engine, two hosts.** The Local fallback contains no game rules: it calls the same exported functions the server
  calls (`validateExperience`, `createSessionState`, `registerVessel`, `reduce`, `projectForHost`/`projectForVessel`)
  and speaks the same socket events, so the same screens run on both.
- **Stack:** TypeScript, React 18 + Vite, Express + Socket.IO 4, Zod, Vitest + fast-check, hosted on ⏳ Render's free tier.
- **The server is the only authority.** Every accepted command produces a full snapshot with a higher revision; clients
  ignore older snapshots, and animations follow snapshots, never the other way round.

## Challenges we ran into
- **Making disconnection a feature.** "The phone was locked" had to become a story beat instead of an error: grace
  timers, choosing the next device, keeping memory, and moving puzzles whose device has gone.
- **Ordering.** Snapshots and events arrive over an unreliable network. An early version of the design would have
  dropped every event, because events share their snapshot's revision. We found this while integrating, and Kiro
  added a shared event guard (apply, hold or drop) with its own property test.
- **Same story, different intensities.** Friendly and Haunted had to change the mood without changing any clue, so
  every line ships in both versions and each device receives only its own.
- **Proving custom stories can be finished.** An Architect story with a puzzle for a device nobody has would be stuck
  forever. The builder drops impossible steps, and the engine's validator checks every path before Summon is enabled.
- **A fallback without a second engine.** Running offline meant hosting the engine in the browser without copying any
  rules. Kiro exported a pure vessel-registration function so the browser host needs none of its own.
- **Two AI tools in one codebase.** Clear ownership, a single contract and written requests kept them from overwriting
  each other.

## Accomplishments that we're proud of
- On Dec 3, in **browser tabs on one Mac** against Kiro's live server, we played both built-in stories and an
  Architect-made story to their endings. Along the way we severed and restored a device mid-story, closed the "phone"
  tab and watched the spirit resurrect on the laptop, and saw the nickname remembered afterwards. (⏳ Not yet repeated
  on a physical phone or on the deployed site.)
- The **Local fallback** played both built-in stories to their endings in Chrome with no server running (including a
  sever, recovery onto another device and restore), and `npm run test:fallback` plays both stories plus 3 Architect
  stories through it: 5 of 5 pass.
- Kiro's engine and server suite passes, including property-based tests for determinism, at most one active spirit,
  memory preserved across migration and recovery, and projection privacy (answers never sent to devices).
  Dec 4: 52 test files, 493 tests, all passing, and typecheck clean in all three workspaces. (Re-run on
  submission day and quote the real counts.)
- An automated script plays every built-in story and 8 generated stories to the end on the real engine, cleanly and
  with a mid-story disconnect: 20 of 20 runs pass. About 100 Architect combinations are checked for completability.

## What we learned
- Writing the contract first (schemas plus correctness properties) made a two-tool project integrate quickly: most
  integration problems showed up as a written mismatch, not at runtime.
- Property-based tests find the cases nobody writes by hand, especially for reconnection and ordering.
- A pure, deterministic engine pays off twice: it is easy to prove things about, and it can run anywhere, including
  inside the browser when the network is gone.
- Designing for failure (devices dropping out) made the experience better, not just more robust: resurrection is one
  of the best moments in the game.

## Known limitations (say these plainly)
- **Puzzle answers are visible in the browser.** Snapshots never send answers, but built-in stories and stories made in
  the Architect are full documents in the page, so answers can be found by inspecting it. Fine for play, not for prizes.
- **Permanent device loss can need the host.** Recovery and puzzle placement are automatic, but if the only device with
  a role is gone for good, the host must reassign that role in the Control room.
- Sessions live in server memory: a restart or the free host sleeping ends live hauntings.
- **Dependency advisories are open.** `npm audit` reports 6 (1 moderate, 5 high) in zod 3, react-router 6 and the `ws`
  inside socket.io-client. The fixes are breaking major upgrades and were deferred; the server bounds payload sizes
  before validation to reduce the zod risk.
- **Rate limiting behind Render's proxy is unverified.** It trusts one `X-Forwarded-For` hop on Render; this has been
  tested locally only. (⏳ check after deploy)

## What's next
- Secret answers for custom stories (checked on the server without sending the document to the browser).
- Short typed join codes, more vessel types (a TV "mirror", a smart-speaker voice), more templates and stories.
- Sessions that survive a server restart.

## Built with
typescript, react, vite, node.js, express, socket.io, zod, vitest, fast-check, kiro, claude-code, render (⏳)

---

### Pending before submission
- [ ] Physical phone run of the demo script (pairing by QR, migration, lock-screen resurrection, mobile data)
- [ ] GitHub repository public, Render deployment and its post-deploy checks ([deploy-render.md](deploy-render.md))
- [ ] Video recorded per [recording-checklist.md](recording-checklist.md)
- [x] `docs/kiro-usage.md` written by Kiro from its real records (reviewed Dec 3 evening)
- [ ] Hook seen firing in the Kiro IDE (screenshots per `docs/kiro-usage.md` section 8); otherwise drop the hook sentence
- [ ] Re-run `npm test` and quote the real counts
