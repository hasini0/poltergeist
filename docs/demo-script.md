# Demo video script (target 2:50, hard limit 3:00)

Status of what each scene shows (Dec 3, 2026):
- ✅ **Verified live** in two browser tabs on the Mac against Kiro's real Socket.IO server (one tab sized as a phone).
  This is **not** a physical-phone test: every phone shot stays ⏳ until it has worked on a real phone.
- ⏳ **Pending** = not yet seen working on a physical phone, on Render, or not built yet. Do not record a pending scene as if
  it works; re-check it on the real devices first and tick the [recording checklist](recording-checklist.md).

Equipment: the Mac (Chrome), one real phone, optionally a tablet. Screen-record the Mac; film the phone with a second
phone or use the phone's own screen recording and edit it in side by side.

---

## 0:00 – 0:15 · The problem (voice over the landing page)
**Screen:** landing page hero, slow scroll.

> "A haunted house needs props, speakers and hardware that party hosts, libraries and small escape rooms don't own.
> But everyone in the room already carries a screen. POLTERGEIST is a reusable engine that turns those screens into
> one connected haunting. No app, no account: just a QR code."

## 0:15 – 0:45 · Possess my phone ✅ (⏳ on a physical phone)
**Screen:** Mac landing page → **Possess my phone** → QR appears. Cut to the real phone scanning it → consent screen
(no camera, no microphone) → nickname "Sam" → **Friendly** → **Enter the haunting**. Mac shows "Your phone · connected".

> "I press Possess my phone and scan. The phone picks its own nickname and how scary it wants this to be."

Knock on the laptop portrait. The ghost leaves the painting and appears on the phone's Spirit Detector.

> "One ghost. It lives on the server, and right now it lives in my phone."

## 0:45 – 1:05 · One spirit, two moods ✅
**Screen:** split: Mac (Haunted) and phone (Friendly). Same story beat, different line and look.

> "The story is the same for everyone, but each device chooses Friendly or Haunted for itself.
> My phone gets a warm ghost; the laptop gets the cold one."

Solve the lantern riddle on the phone (type "jack o lantern").

## 1:05 – 1:35 · Switch it off. It comes back. ✅ tab closed (⏳ lock-screen on a physical phone)
**Screen:** spirit on the phone. Lock the phone. The Mac portrait shows "It has lost its vessel… searching the room" for
about 3 seconds, then the ghost re-forms in the portrait.

> "Phones die. Tabs get closed. When the device holding the spirit disconnects, the server waits three seconds,
> then resurrects the spirit somewhere else. Same memory, same story."

Unlock the phone: it rejoins as the same device. Tune the frequency (93.1) and show the next line using the nickname (Friendly: "You found me, Sam!";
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
`tasks.md`. Terminal: `npm test` → "Test Files 50 passed (50) / Tests 486 passed (486)" on Dec 3 (re-run on
recording day and show the real numbers).

> "The engine was built spec-first in Kiro: 28 requirements, a design with 22 correctness properties, and tasks that
> turned each property into a fast-check property test. The reducer is pure and deterministic, so we can prove things
> like 'there is never more than one ghost' across thousands of random command sequences."

⏳ **Hooks:** `.kiro/hooks/engine-tests-on-save.json` exists, but it has not yet been seen firing in the Kiro IDE.
Only show it (and say "a hook re-runs the engine tests on every save") if you have watched it fire; otherwise cut
this line.

## 2:50 – 3:00 · Close
**Screen:** `/demo` with three frames, or the landing page's final line.

> "Don't build a haunted house. Possess one. POLTERGEIST."

---

### If something fails on recording day
- No phone available or the network blocks devices: record the same beats in **One-laptop demo** (`/demo`) and say so on
  screen ("three virtual devices, each a separate live connection"). Never present the virtual frames as physical phones.
- Server unreachable (e.g. Render asleep or down): `/demo` offers **Play the local fallback (no network)** ✅. It runs the
  same engine in the tab and is labelled "Local fallback · no network" on screen. Say so in the voice-over; don't
  present it as the networked version.
- Optional 5-second beat if time allows: show the fallback label and say "and if the network dies, the same engine runs
  right in the browser".
- The free Render host sleeps: open the URL a few minutes before recording.
