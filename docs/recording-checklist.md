# Recording checklist

Tick each item only after seeing it on the real setup on recording day. Anything unticked stays out of the video.
Script: [demo-script.md](demo-script.md).

## Before recording
- [ ] `npm run typecheck` and `npm test` pass (show the real output; re-run on the day, don't reuse old numbers)
- [ ] Recording on: ⏳ Render URL (preferred, pending deployment) or local `npm run build && npm start` on the Mac
- [ ] Mac and phone on the same Wi-Fi (local) or phone on mobile data (deployed)
- [ ] Phone: brightness up, Do Not Disturb on, Safari/Chrome tabs closed, screen recording enabled
- [ ] Mac: Chrome window 1440×900, bookmarks bar hidden, notifications off, sound on if using audio
- [ ] Clear old sessions: open the site in a fresh window (host keys live in that tab only)
- [ ] Horror: on the Mac press **Enter Haunted mode** and accept the warning (this is where the awakening plays); turn
      sound on and set the header volume slider to about half. On the phone, accept scares from the skull button only if
      you want scares on the phone too; for the Friendly comparison leave the phone on Friendly
- [ ] Turn **Reduce motion** off on the recording machine (with it on, every scare becomes a slow fade)

## App screens to capture
| # | Screen | Shows | Verified live |
|---|---|---|---|
| 1 | Landing hero | the problem and the pitch | ✅ |
| 2 | Possess my phone → QR + invite link | pairing | ✅ browser tab · ⏳ real phone |
| 3 | Phone consent → nickname → Friendly/Haunted | no camera/mic, per-device mood | ✅ tab · ⏳ real phone |
| 4 | Knock on portrait → ghost to phone | migration | ✅ tab · ⏳ real phone |
| 5 | Side by side Friendly vs Haunted | per-viewer intensity | ✅ |
| 6 | Lock phone → "It has lost its vessel" → ghost back in portrait | resurrection | ✅ tab closed · ⏳ phone locked |
| 7 | Phone reopened → same device, nickname in a later line | memory | ✅ |
| 8 | Architect: Inspect (stable, counts, graph) → Summon | custom stories | ✅ |
| 9 | Control room: roles, Move spirit here, Sever/Restore, mood, memory, ledger | host tools | ✅ |
| 10 | Finale + Grimoire pages with sources | folklore | ✅ |
| 11 | `/demo` three frames, Sever one | backup if no phone | ✅ |
| 12 | `/demo?mode=local`: "Local fallback · no network" label, story to the end | no-network fallback | ✅ dev + production build, Chrome on Mac |
| 13 | Landing "Who runs a haunting" section | reusable platform | ✅ |
| 14 | Landing → Enter Haunted mode → warning → awakening (eyes, face lunge, "IT IS AWAKE.") | consent + opening scare | ✅ dev, Chrome on Mac |
| 15 | Migration: source darkens, face lunges and dissolves; destination tears with static, face bursts in | event-driven scares | ✅ `/demo` live + local fallback · ⏳ real phone |
| 16 | Wrong answer → angry face and a line, feedback still readable | `puzzleFailed` reaction | ✅ `/demo` |
| 17 | Radio: drowned face behind the glass, face bursts out of the static on 93.1 | radio vessel | ✅ `/demo` |
| 18 | Sever the possessed device → dead screen, candles out, red eyes searching → "YOU CANNOT KILL WHAT IS ALREADY DEAD." | resurrection | ✅ `/demo` · ⏳ real phone locked |
| 19 | `/demo` "Now" objective bar and the glowing frame that needs you | judge guidance | ✅ |
| 20 | Friendly mode: same beats, warm sparks, no faces | Friendly stays friendly | ✅ `/demo` |

## Engineering evidence to capture
- [ ] Kiro IDE showing `.kiro/specs/soul-engine/requirements.md` (28 requirements, EARS style)
- [ ] `design.md` → "Correctness Properties" (22 properties) and the Contract change log at the end
- [ ] `tasks.md` with completed tasks; open the task view in Kiro if it shows status
- [ ] `.kiro/steering/` (6 documents: product, structure, tech, testing, engine-invariants, accessibility-security)
- [ ] One property test open next to its property, e.g. `shared/src/engine/properties/singleActiveVessel.property.test.ts`
- [ ] Terminal: `npm test` summary line with the real counts and duration (Dec 4: 52 files, 493 tests passed)
- [ ] Terminal: `npm run test:stories` (20/20 on Dec 3), `npm run test:fallback` (5/5 on Dec 3) and `npm run check:architect` (98 valid, 0 failed on Dec 3)
- [ ] ⏳ Kiro hook: `engine-tests-on-agent-stop` exists but has not been seen firing. Capture it only after it fires in
      the IDE (finish a Kiro agent turn, then show `/tmp/poltergeist-agent-stop-hook.log`); otherwise leave hooks out of the video
- [ ] ⏳ Kiro chat/spec sessions: capture only real history; nothing reconstructed

## After recording
- [ ] Video under 3:00, uploaded to YouTube (public or unlisted), link added to README and Devpost
- [ ] Screenshots for the Devpost gallery: hero, the awakening face, phone detector, resurrection line, radio face, Architect graph, Control room, finale
- [ ] Re-read every sentence of the video against what was actually shown
