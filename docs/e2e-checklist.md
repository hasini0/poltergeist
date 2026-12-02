# End-to-end test checklist

Record results with date, device and browser. ✅ pass · ❌ fail (note what happened) · ⏭ not run.

## A. Automated (run before every manual pass)
| Command | What it proves | Last result |
|---|---|---|
| `npm run typecheck` | shared, server, client (incl. live code) compile | ✅ 0 errors (Dec 3) |
| `npm test` | Kiro's engine unit + property tests | (Kiro) |
| `npm run validate:content` | built-in stories pass Kiro's `validateExperience` | ✅ 2/2 (Dec 3) |
| `npm run check:architect` | ~100 generated stories: valid, every step completable, ending reachable | ✅ 98 valid, 10 intentionally empty, 0 failed (Dec 3) |
| `npm run test:stories` | every built-in + 8 generated stories played to the end on the real `reduce`, clean and with a mid-story disconnect + recovery; no answers in any vessel view | ✅ 20/20 (Dec 3) |
| `npm run build` | production bundle | ✅ |

## B. Devices
Laptop: Chrome + Safari on the Mac. Phone: Safari (iOS) and/or Chrome (Android). One older tablet if available.

## C. Pairing (needs Kiro's socket server)
- [ ] C1 Laptop `/` → **Possess my phone** → QR shows; "Copy invite link" copies a link with a real address (not `localhost`).
- [ ] C2 Phone scans QR → consent screen (no camera/mic) → nickname + Friendly/Haunted → **Enter the haunting**.
- [ ] C3 Laptop shows "Your phone · connected"; portrait gets the spirit after start.
- [ ] C4 Phone on a different network (mobile data) works against the deployed URL.
- [ ] C5 Bad/old link → "This invitation has faded". `/join` with no session → "incomplete".
- [ ] C6 Phone opening `/` → "Possess my phone" shows the join panel, never a QR to scan itself.

## D. Migration (milestone)
- [ ] D1 Knock on the laptop portrait → story moves the spirit to the phone (leave animation on laptop, arrive on phone, line shown on phone).
- [ ] D2 "Send it to my phone" / "Call it back" (host migrate) work both ways.
- [ ] D3 Phone shows the line in its own intensity (switch Friendly/Haunted on the phone; laptop unaffected).
- [ ] D4 Refresh the phone mid-story → same vessel, same state, no ghost duplicated.
- [ ] D5 Nickname appears in a later line after migration.

## E. Resurrection
- [ ] E1 Spirit on phone; lock the phone / close the tab → other screens show "It has lost its vessel" for ~3 s → spirit re-forms on another vessel (glitch animation), memory intact.
- [ ] E2 Reopen the phone within 3 s → spirit stays on the phone (no move).
- [ ] E3 Host **Sever** in Control room → that device shows "gone dark", spirit recovers elsewhere; **Restore** → device can rejoin.
- [ ] E4 All vessels gone → "The spirit has nowhere to go"; one returns → resumes, no progress lost.
- [ ] E5 Lost the only Portrait mid-story → Control room warns; reassigning Portrait to another device lets the ritual continue.

## F. Hollow Lantern, start to finish (3 devices: laptop portrait, phone detector, tablet radio)
- [ ] F1 Awakening line on portrait; knock → spirit to phone; riddle clue + prompt on phone.
- [ ] F2 Wrong answer → "not it", mood worsens; "jack-o'-lantern" (any spelling) or "pumpkin" → solved, Grimoire unlocked later.
- [ ] F3 Spirit to radio; clue says 93.1; tune to 93.1 (static clears) → **Lock 93.1 MHz** → solved.
- [ ] F4 Transmission clue names Eleanor; answer "Eleanor" on radio → solved, mood friendly.
- [ ] F5 Spirit to portrait; three quick knocks (candle marks fill) → release on every screen; Grimoire pages: jack-o'-lantern, Samhain.

## G. Masquerade Guest
- [ ] G1 Start by tuning the radio and pressing Lock (no puzzle) OR knocking → dance begins on the phone.
- [ ] G2 "costume"/"mask" → solved; souling choice on the radio: "Soul cakes" → solved; others → wrong.
- [ ] G3 Ending on all screens; Grimoire: guising, souling.

## H. Haunt Architect (custom stories)
- [ ] H1 Inspect: "Your ritual is stable", counts and graph; choose a puzzle needing a missing vessel → note explains it was left out.
- [ ] H2 No usable puzzle → Summon disabled.
- [ ] H3 Summon (engine up) → Control room opens with the new title; invite a phone; play to the end.
- [ ] H4 A story with "Say my name": dial 88.9 reveals the name; typing the spirit's name solves it.
- [ ] H5 Difficulty: Gentle shows hints in clues; Fiendish shows no hint button.

## I. One-laptop demo
- [ ] I1 `/demo` → Begin → three framed vessels connect (virtual), roles assigned, story starts.
- [ ] I2 Play to the end inside the frames; spirit trail flies between frames.
- [ ] I3 Sever a frame → recovery; Restore → frame rejoins.
- [ ] I4 Engine down → Begin disabled with an honest message.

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
- [ ] K2 Server restart during a session → devices show "This haunting has ended" (not a broken screen).
