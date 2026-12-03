# End-to-end test checklist

Record results with date, device and browser. ✅ pass · ❌ fail (note what happened) · ⏭ not run.

## A. Automated (run before every manual pass)
| Command | What it proves | Last result |
|---|---|---|
| `npm run typecheck` | shared, server, client (incl. live code) compile | ✅ 0 errors (Dec 3) |
| `npm test` | Kiro's engine unit + property tests | ✅ 40 files, 323 tests (Dec 3, 04:53) |
| `npm run validate:content` | built-in stories pass Kiro's `validateExperience` | ✅ 2/2 (Dec 3) |
| `npm run check:architect` | ~100 generated stories: valid, every step completable, ending reachable | ✅ 98 valid, 10 intentionally empty, 0 failed (Dec 3) |
| `npm run test:stories` | every built-in + 8 generated stories played to the end on the real `reduce`, clean and with a mid-story disconnect + recovery; no answers in any vessel view | ✅ 20/20 (Dec 3) |
| `npm run build` | production bundle | ✅ |

## B. Devices
**Dec 3 live run:** Kiro's Socket.IO server attached in the dev server; Mac browser pane, one tab as host/laptop and a second
tab at 375 px as the "phone" (same Mac, `localhost`; the Mac had no Wi-Fi address at the time). "(tabs)" below means verified
that way. **No physical phone has been tested yet**: every item still needs a real-device pass.

Laptop: Chrome + Safari on the Mac. Phone: Safari (iOS) and/or Chrome (Android). One older tablet if available.

## C. Pairing
- [x] C1 ✅ Dec 3 (tabs) (QR + link; LAN address not checked: no Wi-Fi) · Laptop `/` → **Possess my phone** → QR shows; "Copy invite link" copies a link with a real address (not `localhost`).
- [x] C2 ✅ Dec 3 (tabs) · Phone scans QR → consent screen (no camera/mic) → nickname + Friendly/Haunted → **Enter the haunting**.
- [x] C3 ✅ Dec 3 (tabs) · Laptop shows "Your phone · connected"; portrait gets the spirit after start.
- [ ] C4 Phone on a different network (mobile data) works against the deployed URL.
- [ ] C5 Bad/old link → "This invitation has faded". `/join` with no session → "incomplete".
- [ ] C6 Phone opening `/` → "Possess my phone" shows the join panel, never a QR to scan itself.

## D. Migration (milestone)
- [x] D1 ✅ Dec 3 (tabs) · Knock on the laptop portrait → story moves the spirit to the phone (leave animation on laptop, arrive on phone, line shown on phone).
- [ ] D2 "Send it to my phone" / "Call it back" (host migrate) work both ways.
- [x] D3 ✅ Dec 3 (tabs) (phone Friendly, laptop Haunted, different lines at once) · Phone shows the line in its own intensity (switch Friendly/Haunted on the phone; laptop unaffected).
- [x] D4 ✅ Dec 3 (tabs) (same vesselId after reload) · Refresh the phone mid-story → same vessel, same state, no ghost duplicated.
- [x] D5 ✅ Dec 3 (tabs) (nickname kept after a disconnect and recovery) · Nickname appears in a later line after migration.

## E. Resurrection
- [x] E1 ✅ Dec 3 (tabs) for closing the tab; ⏳ locking a real phone · Spirit on phone; lock the phone / close the tab → other screens show "It has lost its vessel" for ~3 s → spirit re-forms on another vessel (glitch animation), memory intact.
- [ ] E2 Reopen the phone within 3 s → spirit stays on the phone (no move).
- [x] E3 ✅ Dec 3 (demo frames) · Host **Sever** in Control room → that device shows "gone dark", spirit recovers elsewhere; **Restore** → device can rejoin.
- [ ] E4 All vessels gone → "The spirit has nowhere to go"; one returns → resumes, no progress lost.
- [ ] E5 Lost the only Portrait mid-story → Control room warns; reassigning Portrait to another device lets the ritual continue.

## F. Hollow Lantern, start to finish (3 devices: laptop portrait, phone detector, tablet radio)
- [x] F1 ✅ Dec 3 (demo frames, all of F1–F5) Awakening line on portrait; knock → spirit to phone; riddle clue + prompt on phone.
- [x] F2 Wrong answer → "not it", mood worsens; "jack-o'-lantern" (any spelling) or "pumpkin" → solved, Grimoire unlocked later.
- [x] F3 Spirit to radio; clue says 93.1; tune to 93.1 (static clears) → **Lock 93.1 MHz** → solved.
- [x] F4 Transmission clue names Eleanor; answer "Eleanor" on radio → solved, mood friendly.
- [x] F5 Spirit to portrait; three quick knocks (candle marks fill) → release on every screen; Grimoire pages: jack-o'-lantern, Samhain.

## G. Masquerade Guest
- [x] G1 ✅ Dec 3 (demo frames, radio-lock start; G1–G3) Start by tuning the radio and pressing Lock (no puzzle) OR knocking → dance begins on the phone.
- [x] G2 "costume"/"mask" → solved; souling choice on the radio: "Soul cakes" → solved; others → wrong.
- [x] G3 Ending on all screens; Grimoire: guising, souling.

## H. Haunt Architect (custom stories)
- [x] H1 ✅ Dec 3 (stable, counts, graph) Inspect: "Your ritual is stable", counts and graph; choose a puzzle needing a missing vessel → note explains it was left out.
- [ ] H2 No usable puzzle → Summon disabled.
- [x] H3 ✅ Dec 3 (tabs: one "phone" as Portrait played a custom story to its ending; ledger correct) Summon (engine up) → Control room opens with the new title; invite a phone; play to the end.
- [ ] H4 A story with "Say my name": dial 88.9 reveals the name; typing the spirit's name solves it.
- [ ] H5 Difficulty: Gentle shows hints in clues; Fiendish shows no hint button.

## I. One-laptop demo
- [x] I1 ✅ Dec 3 `/demo` → Begin → three framed vessels connect (virtual), roles assigned, story starts.
- [x] I2 ✅ Dec 3 Play to the end inside the frames; spirit trail flies between frames.
- [x] I3 ✅ Dec 3 Sever a frame → recovery; Restore → frame rejoins.
- [x] I4 ✅ Dec 3 Engine down (production build served with no server, port 4321) → pill "Live engine unavailable",
  Begin disabled, message "The live server can't be reached" and a **Play the local fallback (no network)** button.
- [x] I5 ✅ Dec 3 Local fallback `/demo?mode=local` (Chrome on the Mac, no phone): labelled "Local fallback · no network".
  Hollow Lantern (dev build) played to the end: knock → spirit to the virtual phone, phone severed while possessed →
  "Severed by the host" overlay, riddle moved to the other frames, spirit recovered on the virtual tablet after the
  grace period, phone restored and rejoined, riddle, 93.1 MHz, name, three-knock ritual, finale + Grimoire.
  Masquerade Guest (production build, no server running at all) played to the end.
- [x] I6 ✅ Dec 3 Live `/demo` still creates real Socket.IO sessions after the fallback change (regression check).

## J. Accessibility and preferences
- [ ] J1 Sound is off on first load; turning it on plays drone/knock/whoosh; turning it off stops everything.
- [ ] J2 Reduced motion (system setting or header toggle): no flicker/glitch/particles; migrations are simple fades; story still completes.
- [ ] J3 Friendly mode: warm colours, no frown lines, no crack, softer lines; same clues and puzzles as Haunted.
- [ ] J4 Captions preference off: ambient "[a rush of cold air]" lines disappear; dialogue, prompts, clues stay.
- [ ] J5 Keyboard only (laptop): knock portrait (Enter/Space), tune radio (arrow keys), answer puzzles, all buttons reachable with visible focus.
- [ ] J6 VoiceOver (iOS) reads the spirit's line, puzzle prompt and verdict.
- [ ] J7 375 px wide: no sideways scroll on any page (checked automatically Dec 3 ✅).

## K. Free-tier behaviour (deployed)
- [ ] K1 After 20 min idle, first load shows "The spirits are waking…" and recovers without manual refresh.
- [x] K2 ✅ Dec 3 on a local production build (port 3099), not yet on Render: Control room and join page show "ended"; the demo and the landing stage now say "The last haunting ended" and offer a new one (fixed Dec 3). Server restart during a session → devices show "This haunting has ended" (not a broken screen).

## Bugs found in the Dec 3 live run (all fixed in client/content, re-checked)
- Landing stage re-attached to the demo's session (shared "last host" key) → host keys are now per page.
- After a server restart the demo and landing stage kept showing a stale "running" story → now show an ended note.
- Control room memory labels used the wrong engine fields ("someone reached out" for knocks, mood missing) → fixed.
- "No portrait available" in the ledger when the spirit was already on the only portrait → reworded.
- Finale title overflowed the narrow phone frame → sized to its container.
- Two Grimoire sources ran together with no separator → separated.
- "The radio is gone, so this puzzle moved here" when no radio ever joined → "No radio is connected, so this puzzle appears here".
- "visitor… you heard me" started lowercase without a nickname → "You heard me, {{nickname}}."
- The portrait showed "1 of 3 knocks" after the single waking knock → progress shows from the second knock.
