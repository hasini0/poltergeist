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

## Engineering evidence to capture
- [ ] Kiro IDE showing `.kiro/specs/soul-engine/requirements.md` (28 requirements, EARS style)
- [ ] `design.md` → "Correctness Properties" (22 properties) and the Contract change log at the end
- [ ] `tasks.md` with completed tasks; open the task view in Kiro if it shows status
- [ ] `.kiro/steering/` (6 documents: product, structure, tech, testing, engine-invariants, accessibility-security)
- [ ] One property test open next to its property, e.g. `shared/src/engine/properties/singleActiveVessel.property.test.ts`
- [ ] Terminal: `npm test` summary line with the real counts and duration (Dec 3 evening: 50 files, 486 tests passed)
- [ ] Terminal: `npm run test:stories` (20/20 on Dec 3), `npm run test:fallback` (5/5 on Dec 3) and `npm run check:architect` (98 valid, 0 failed on Dec 3)
- [ ] ⏳ Kiro hook: `engine-tests-on-save` exists but has not been seen firing. Capture it only after it fires in the
      IDE (save an engine file, show the run); otherwise leave hooks out of the video
- [ ] ⏳ Kiro chat/spec sessions: capture only real history; nothing reconstructed

## After recording
- [ ] Video under 3:00, uploaded to YouTube (public or unlisted), link added to README and Devpost
- [ ] Screenshots for the Devpost gallery: hero, phone detector, resurrection veil, Architect graph, Control room, finale
- [ ] Re-read every sentence of the video against what was actually shown
