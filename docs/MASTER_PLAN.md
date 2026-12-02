# POLTERGEIST — The Haunt Engine

> Don't build a haunted house. Possess one.

Kiroween 2026 · Category: **Frankenstein** · Deadline **Dec 5, 2026 03:30 IST** (Dec 4, 2:00 PM PT).
Internal submit target: **Dec 5, 01:30 IST** (2 hours of buffer).

## 1. What it is (one paragraph)

POLTERGEIST turns phones, laptops and tablets people already own into connected props for a Halloween
haunting. A host opens the site, other devices join with a QR code, and one persistent ghost lives on
the server and moves between the screens. It remembers what players did, survives a device dropping
out by jumping to another screen, and leads players through a short story with puzzles. Stories are
data, not code: a compiler checks every story (including AI-written ones) before it can run.

## 2. What last year's winners tell us (Kiroween 2025, checked on Devpost)

| Prize | Project | Why it won (our read) |
|---|---|---|
| 1st overall | InteractionKit | Reusable toolkit + two apps built on it; very detailed Kiro story (3 custom hooks, steering, MCP, specs) |
| 2nd overall | UnitSet | A tool for creators; Frankenstein of canvas + AI + code + sandboxes; full spec → design → tasks flow |
| 3rd overall | SpookBnB | One unforgettable twist (dark mode turns a rental site into an escape room) |
| Best Frankenstein | RumorNet | Serious real-world problem (misinformation, 100+ languages) |
| Best Resurrection | Faxi | Named real audience (offline seniors in Japan), end-to-end working system |
| Best Costume | Seance | Polished, themed UI |
| Best Skeleton Crew | Impulse Kit | Clean template, two apps |

Patterns we copy (not the projects):
1. **A named audience with a real problem**, said in the first 20 seconds of the video.
2. **An engine or tool that others build on**, shown with more than one use.
3. **One "wait, what?" moment** you can describe in one sentence. Ours: *the ghost jumps from the
   laptop onto the judge's own phone, and when you kill that phone it comes back somewhere else.*
4. **A Kiro write-up with specifics**: named hooks and what they automated, spec structure, steering
   strategy, what PBT caught. Vague "we used specs" loses points.
5. **It works end to end**, live, with no account.
6. Blog Post and Social Blitz bonuses went to many projects. They are cheap; we do both.

## 3. Scope: what we build vs. cut (≈51 hours, one person + two AI tools)

The ChatGPT brief is a good vision but roughly 3–4× too large for the time left. Rule: if the ghost
migration + recovery + one complete story + live deploy are not solid, nothing else gets built.

### Agreed decisions (Dec 3, after review with the user)
- POLTERGEIST is a **creation platform**, not one game. The Haunt Architect is MUST, in simplified form.
- Stories are data. **Nothing story-specific lives in the reducer**; two different experiences run on the same engine.
- The ghost's memory (interactions, found clues, visitor nicknames, mood) survives migration and recovery. Dialogue = deterministic variants.
- Folklore is part of the puzzles and unlocks Grimoire pages; it is not a separate encyclopedia.
- Friendly and Haunted modes both keep every essential clue and the full story.
- Deploy on **Render free tier**. No paid services without the user's OK. Design for cold starts, socket reconnects, in-memory (ephemeral) sessions and the Dec 16 – Jan 29 judging window.
- Premium gothic look with tasteful audio; no SaaS dashboard look.
- Kiro has Pro: Kiro owns specs, steering, Soul Engine, Resurrection, Compiler, property tests and hooks.
- Claude may scaffold in parallel only on separate files and never writes schemas or event contracts before Kiro's design is agreed.

### MUST (the submission fails without these)
1. Session create / join by QR + link, host vs. participant tokens.
2. Server-authoritative Soul Engine: one ghost, mood, memory, revisioned state.
3. Ghost migration between real devices with a cinematic transition.
4. Resurrection: real socket disconnect → grace period → ghost + essential clues move to another vessel,
   or pause if none. Reconnecting device gets current state.
5. Three vessels: **Haunted Portrait**, **Spirit Detector**, **Spirit Radio** (radio is a tuning dial,
   cheap and very visual; text captions for every audio clue).
6. Flagship story **The Curse of the Hollow Lantern**: 5 acts, 3 puzzles, real ending on all screens.
7. **Virtual Vessel mode**: one browser, three vessels, real protocol. Judges with one laptop can play.
8. Haunt Compiler: schema, references, reachability, clue-before-puzzle ordering, vessel/fallback check.
9. Host Control room: devices, roles, ghost location, scene, event log, start/pause/reset, "sever vessel".
10. Friendly / Haunted intensity, sound toggle, reduced motion, captions, keyboard access.
11. Grimoire: 5 sourced folklore entries, 2 unlocked by the story.
12. Public deploy, public repo + MIT license, `.kiro/` committed, README, video, Kiro write-up.
13. **Haunt Architect (template-based)**: user picks title, theme, spirit (name + personality), vessels,
    difficulty, Friendly/Haunted, and puzzles from a library → builds experience JSON → compiler report +
    read-only story graph → "Summon" launches it on the same engine. Labelled "Built from templates".
14. **Two experiences**: The Curse of the Hollow Lantern (full, 5 acts) and a short second one
    (e.g. *The Masquerade Guest*, ~3 scenes, costume/disguise folklore) using the same vessels.
15. **"Possess My Phone"** on the landing page: QR → the judge's real phone joins → ghost jumps onto it.
16. Spirit memory incl. visitor nicknames, shown in dialogue after migration/recovery.

### SHOULD (only after MUST works on a real phone)
- Live AI generation in the Architect (server-side key, strict JSON schema, compiled before run, rate-limited, clearly labelled "AI-generated").

### CUT (mention as roadmap only, never claim)
Nightmare mode, camera mirror, drag-and-drop editor, multiple ghosts, runtime AI dialogue,
marketplace, smart-home, accounts, saved projects, Redis/DB, Playwright suite.

## 4. Architecture (simplest thing that is reliable)

```
poltergeist/            npm workspaces, TypeScript everywhere
├── shared/             THE ENGINE (pure, no I/O) — Kiro owns
│   ├── schema/         Zod: Experience, Scene, Puzzle, Clue, Action, Vessel, Spirit…
│   ├── protocol/       command + event types, who may send what
│   ├── engine/         reduce(state, command) → { state, events }  deterministic
│   └── compiler/       compile(experienceJson) → { ok, program | errors, warnings, report }
├── server/             Express + Socket.IO, thin authority — Kiro owns sockets/sessions
│   └── src/            sessions, tokens, presence + grace timers, broadcast snapshots
├── client/             React + Vite — Claude owns
│   └── src/            pages, vessels, host room, creator, grimoire, transports
├── content/            experiences/*.json, folklore/*.json (sourced) — Claude owns
├── .kiro/              specs, steering, hooks — created by Kiro only
└── docs/               plans, status, kiro-usage, demo script
```

Key decisions (and why):
- **Pure reducer engine in `shared/`.** All game rules are one deterministic function. This makes
  property-based tests easy ("after any event sequence there is at most one active vessel"), and
  lets the same engine run on the server and, as a fallback, in the browser.
- **Snapshots, not diffs.** State is tiny; the server sends the whole session state with a
  `revision` after every change. Clients drop any snapshot with an older revision. This removes
  most sync bugs.
- **Virtual mode uses real sockets.** The virtual page opens three real Socket.IO clients to the live
  server. If the server can't be reached, it falls back to running the same engine in-browser and
  says so on screen ("offline demo").
- **"Sever vessel" really disconnects.** The host button tells that client to close its socket, so the
  recovery the judges see is the real code path, not an animation.
- **One process deploy.** Express serves the built client and the socket server. Sessions in memory
  with expiry; we say honestly that a server restart ends live sessions.
- **AI is optional.** The app is fully usable with no key. AI output is JSON that must pass the
  compiler; it can only use a fixed list of engine actions. Never executed as code.

## 5. Who does what

| Area | Owner | Why |
|---|---|---|
| Steering docs, 3 specs (Soul Engine, Resurrection, Compiler) | Kiro | Core of the 20% Kiro score; must be real |
| `shared/` engine + compiler + fast-check property tests | Kiro | Correctness-heavy, spec-driven, fits PBT |
| Server sessions/sockets/presence/recovery | Kiro | Same spec, same invariants |
| Kiro hook: run engine tests on save, report failures | Kiro (IDE) | Must actually fire; screenshot it |
| Scaffold, workspaces, build, deploy | Claude | Plumbing |
| All UI: landing, vessels, host room, virtual mode, Architect UI, grimoire | Claude | Design is 20% |
| Architect template library → experience JSON (uses Kiro's schema) | Claude, reviewed by Kiro | Kiro checks generated output can't bypass the compiler |
| Story + folklore content, captions | Claude (you review sources) | |
| README, demo script, write-up drafts | Claude, from real records only | |

Never two agents on the same files at the same time. Hand-off = tests pass → status doc updated → commit.

## 6. Schedule (IST)

| When | Goal | Exit check |
|---|---|---|
| Dec 3 00:30–03:00 | Claude: scaffold + empty deploy. Kiro: steering + Soul Engine spec | `npm run dev` works, health route live, spec reviewed |
| Dec 3 03:00–04:00 | **Sleep at least 5 h somewhere today.** Tired demos lose. | |
| Dec 3 day | Kiro: engine + server + PBT. Claude: landing, portrait/detector/radio visuals on mock state | Ghost migrates between laptop and phone |
| Dec 3 night | Kiro: Resurrection. Claude: host room, story content, wire UI to engine | Kill the phone → ghost comes back |
| Dec 4 morning | Kiro: compiler + PBT. Claude: virtual mode, grimoire, accessibility | Full story playable on 1 laptop and on 2 devices |
| Dec 4 afternoon | Claude: Architect + report + graph + 2nd experience; deploy; phone test on 4G | Custom haunting launches; works on deployed URL from a phone |
| Dec 4 evening | Feature freeze 20:00. README, kiro-usage.md, record video | |
| Dec 4 22:00–Dec 5 01:30 | Edit video, YouTube, Devpost form, blog + social post. **Submit by 01:30** | Submitted |

## 6b. Render free tier: what we design for
- Service sleeps after ~15 min idle; first load can take up to a minute → themed "the spirits are waking…" screen that polls `/api/health`, then connects.
- Socket.IO auto-reconnect + rejoin with stored token; server replies with latest snapshot.
- Disk and memory are ephemeral → built-in experiences ship in the repo; sessions expire; user-made experiences can be exported/imported as JSON (SHOULD).
- If the server cannot be reached, virtual mode runs the engine in the browser, labelled "Local fallback — no network".

## 7. Three-minute video outline
0:00 laptop portrait → tap → ghost leaves, lands on a real phone in hand ("You shouldn't have let me out.")
0:15 the problem + who it's for (party hosts, schools, small escape rooms; old devices; Friendly mode)
0:40 Haunt Architect: pick theme, spirit, vessels, puzzles → compiler report + graph → Summon; QR join
1:10 pull the phone's plug / sever it → ghost returns on the tablet, memory intact ("You cannot kill what is already dead.")
1:40 puzzle + final ritual across all screens + grimoire page
2:15 built with Kiro: spec → tasks, a property test that caught a real bug, the hook firing
2:45 closing line and URL

## 8. Bonus prizes to enter
- Social Blitz (post must **start** with `#KiroweenHackathon26`) — you write it in your own words.
- Blog post (must say it's for Kiroween 2026) — dev.to or Medium.
- Best Student Project: only if you're a current student (needs student email, school, year, LinkedIn).
- Do **not** claim Best Kiro Crew App unless we build a separate Kiro Crew app.
- Best Ghost of Kiroween Past only if you registered for Kiroween 2025.

## 9. Honesty rules
Only claim what works. Label template output as templates and virtual devices as virtual. Kiro files
are written by Kiro. Every Kiro prompt we use is saved in `docs/kiro-prompts/` with its date.
