# Demo video script (target 2:50, hard limit 3:00)

Status of what each scene shows (Dec 4, 2026; horror layer added Dec 4):
- ✅ **Verified live** in two browser tabs on the Mac against Kiro's real Socket.IO server (one tab sized as a phone).
  This is **not** a physical-phone test: every phone shot stays ⏳ until it has worked on a real phone.
- ⏳ **Pending** = not yet seen working on a physical phone, on Render, or not built yet. Do not record a pending scene as if
  it works; re-check it on the real devices first and tick the [recording checklist](recording-checklist.md).

Equipment: the Mac (Chrome), one real phone, optionally a tablet. Screen-record the Mac; film the phone with a second
phone or use the phone's own screen recording and edit it in side by side.

---

## 0:00 – 0:15 · Cold open: the house wakes up ✅
**Screen:** landing page. Figures drift through the fog and eyes open in the corners. Press **Enter Haunted mode** →
the warning ("Haunted mode contains sudden scares") → **I understand. Let it in.** → black screen, two eyes open,
a face rushes the camera, "IT IS AWAKE." Turn sound on first (header speaker) for the riser and sting.

> "A haunted house needs props, speakers and hardware most people don't own. But everyone in the room already carries
> a screen. POLTERGEIST turns those screens into one connected haunting. No app, no account: just a QR code."

Tip: record the awakening twice and keep the cleaner take. To replay it, turn scares off with the skull button in the
header, then press **Enter Haunted mode** again.

## 0:15 – 0:45 · Possess my phone ✅ (⏳ on a physical phone)
**Screen:** Mac landing page → **Possess my phone** → QR appears. Cut to the real phone scanning it → consent screen
(no camera, no microphone) → nickname "Sam" → **Friendly** → **Enter the haunting**. Mac shows "Your phone · connected".

> "I press Possess my phone and scan. The phone picks its own nickname and how scary it wants this to be."

Knock on the laptop portrait. **Migration sequence** (Haunted, scares on): the portrait darkens, the face stares out and
lunges, then dissolves into smoke; on the phone the screen tears with static and the face bursts in. These are driven
by the server's real `spiritMigrated` event, not a timer.

> "One ghost. It lives on the server, and right now it lives in my phone."

## 0:45 – 1:05 · One spirit, two moods ✅
**Screen:** split: Mac (Haunted) and phone (Friendly). Same story beat, different line and look.

> "The story is the same for everyone, but each device chooses Friendly or Haunted for itself.
> My phone gets a warm ghost; the laptop gets the cold one."

Type a wrong answer first ("a candle"): in Haunted the spirit's angry face fills the screen with "DO NOT LIE TO ME." (or
another line), then the feedback stays readable underneath. Then solve it (type "jack o lantern").

## 1:05 – 1:35 · Switch it off. It comes back. ✅ tab closed (⏳ lock-screen on a physical phone)
**Screen:** spirit on the phone. Lock the phone. The phone's frame on the Mac dies (the picture collapses like an old tube
set); the portrait's candles go out and red eyes sweep the dark ("It has lost its vessel"), with a low heartbeat if sound
is on. When the server's real `spiritRecovered` arrives (about 3 seconds), the **resurrection** hits: black, smoke, a
close-up face rushing the screen, and **"YOU CANNOT KILL WHAT IS ALREADY DEAD."**

> "Phones die. Tabs get closed. When the device holding the spirit disconnects, the server waits three seconds,
> then resurrects the spirit somewhere else. Same memory, same story."

Unlock the phone: it rejoins as the same device. Tune the frequency (93.1): a drowned face surfaces behind the radio glass
as the static clears, and locking it in makes the face burst out of the static. Show the next line using the nickname (Friendly: "You found me, Sam!";
Haunted: "You heard me, Sam.").

> "It still remembers my name."

## 1:35 – 2:05 · The Haunt Architect ✅
**Screen:** `/architect`: type a title, pick a theme, name the spirit, choose vessels and puzzles. **Inspect**: "Your
ritual is stable", counts and the story graph. **Summon** → Control room with the new title. Phone joins; host gives it a
role; play one puzzle; show the event ledger filling up.

> "Hosts aren't stuck with our two stories. The Haunt Architect builds a new one from templates, and the engine's own
> validator proves it can be finished before it runs. Summon it, and the Control room shows every device, the spirit's
> mood, memory, and every event."

## 2:05 – 2:20 · Real Halloween inside the puzzles ✅
**Screen:** finale on every screen: "Eleanor Hollow is free", Grimoire pages with History / Legend and their sources.

> "Every puzzle is built on a real tradition (turnip lanterns, Samhain, guising, souling), with history and legend kept
> apart and sources you can check."

## 2:20 – 2:50 · Built with Kiro ✅ (⏳ hooks)
**Screen:** Kiro IDE: `.kiro/specs/soul-engine/requirements.md` → `design.md` correctness properties →
`tasks.md`. Terminal: `npm test` → "Test Files 52 passed (52) / Tests 493 passed (493)" on Dec 4 (re-run on
recording day and show the real numbers).

> "The engine was built spec-first in Kiro: 28 requirements, a design with 22 correctness properties, and tasks that
> turned each property into a fast-check property test. The reducer is pure and deterministic, so we can prove things
> like 'there is never more than one ghost' across thousands of random command sequences."

⏳ **Hooks:** `.kiro/hooks/engine-tests-on-agent-stop.json` exists, but it has not yet been seen firing in the Kiro IDE.
Only show it (and say "a hook re-runs the engine tests every time Kiro finishes a turn") if you have watched it fire; otherwise cut
this line.

## 2:50 – 3:00 · Close
**Screen:** `/demo` with three frames and the "Now" objective bar, or **Preview the scares → Resurrection** for a final hit
(say nothing over it: it is a preview, not a game event).

> "Don't build a haunted house. Possess one. POLTERGEIST."

---

### Horror moments at a glance (all ✅ in the browser, Dec 4; ⏳ on a physical phone)
| Moment | How to trigger | Driven by |
|---|---|---|
| Awakening | Landing → Enter Haunted mode → accept | Your consent (once) |
| Emerge from the portrait | Begin a story with scares on | First `spiritMigrated` (no source) |
| Depart + arrive | Any knock or solved puzzle that moves the spirit | `spiritMigrated` |
| Angry face | Wrong answer on that device | `puzzleFailed` for that device's own answer |
| Face in the static | Lock the right frequency on the radio | `puzzleSolved` (skipped if the spirit also moves) |
| Dead screen, searching eyes, heartbeat | Sever or close the possessed device | `vesselLost` / lifecycle `recovering` |
| Resurrection | Wait for the server to recover the spirit | `spiritRecovered` |
| Ambient (eyes, hand, shadow, whisper, edge peek, tear) | Leave the story running for 15–60 s | Random timer, one at a time, decoration only |

Friendly mode never shows any of these: it gets warm sparks when the spirit appears. Reduced motion turns every scare
into a slow fade.

### If something fails on recording day
- No phone available or the network blocks devices: record the same beats in **One-laptop demo** (`/demo`) and say so on
  screen ("three virtual devices, each a separate live connection"). Never present the virtual frames as physical phones.
- Server unreachable (e.g. Render asleep or down): `/demo` offers **Play the local fallback (no network)** ✅. It runs the
  same engine in the tab and is labelled "Local fallback · no network" on screen. Say so in the voice-over; don't
  present it as the networked version.
- Optional 5-second beat if time allows: show the fallback label and say "and if the network dies, the same engine runs
  right in the browser".
- The free Render host sleeps: open the URL a few minutes before recording.
