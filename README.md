# POLTERGEIST — The Haunt Engine

> Don't build a haunted house. Possess one.

POLTERGEIST is a reusable engine for screen-based Halloween experiences. It turns the phones, laptops and tablets
already in a room into connected props: one ghost lives on the server and moves between the screens, remembers
what players did and the names they gave, and comes back on another device if the one holding it goes dark.

It is built for whoever runs the haunting: **event organisers** (parties, school, library and office events),
**haunted attractions** (a portrait on a TV, visitors' phones as detectors), **escape-room designers** (puzzles split
across devices, checked by the engine) and **groups and families**. Stories are data, not code: two built-in
hauntings ship with it, and the **Haunt Architect** builds new ones from templates, with the engine proving each one
can be finished before it runs. Up to 16 devices can join one haunting.

Built for **Kiroween 2026**, Frankenstein category, with Kiro and Claude Code.

**Live app:** _add the Render URL here_ · **Video:** _add the YouTube link here_

---

## Play it

### On one laptop (no other device needed)
Open the app and choose **One-laptop demo** (`/demo`). Three virtual devices (a laptop portrait, a phone
detector and a tablet radio) open as separate live connections on one page. Knock, tune and answer inside the
frames; press **Sever** to cut one off and watch the spirit come back somewhere else.

**No network?** If the server can't be reached, `/demo` offers the **Local fallback** (`/demo?mode=local`): the same
shared engine runs inside the browser tab behind the same socket protocol, with three simulated devices. It is
clearly labelled, phones can't join it, and the haunting ends when you leave the page. The networked engine stays
the default.

### With a laptop and a phone
1. On the laptop, open the app and press **Possess my phone**. A QR code appears.
2. Scan it with the phone's camera. Pick a nickname and **Friendly** or **Haunted** for that phone.
3. Knock on the laptop's portrait. The spirit leaves the painting and appears on your phone.
4. Lock the phone or close the tab. After about 3 seconds the spirit returns to the laptop.

### Host your own haunting
**Create a haunting** (`/architect`): pick a theme, name the spirit, choose your screens, difficulty, intensity
and puzzles. **Inspect** checks the story with the engine's validator and draws its graph. **Summon** starts it
and opens the **Control room**, where you invite devices by QR, give each a role, move the spirit, sever and
restore devices, and watch the spirit's mood, memory and every event.

### Everyone can play
- Each person chooses **Friendly** (warm, no frights) or **Haunted** on their own device; the story and clues
  are the same for both.
- Every spoken line, clue and puzzle is written on screen. Sound is off until you turn it on.
- Reduced motion follows your device setting (or the header toggle).
- No camera, microphone, account or personal data. It's a web page; close the tab to leave.

## The stories
| Story | Length | What happens |
|---|---|---|
| **The Curse of the Hollow Lantern** | ~10 min | A spirit trapped in a portrait. Knock to wake her, solve the lantern riddle on the phone, tune the radio to hear her name, say it, then perform the three-knock ritual to release her. Unlocks Grimoire pages on the jack-o'-lantern and Samhain. |
| **The Masquerade Guest** | ~6 min | A ball where every guest is masked but one. Answer why the living wear disguises, then pick what the soulers asked for at the door. Unlocks pages on guising and souling. |

Grimoire pages separate documented history from legend and cite their sources (`content/folklore/entries.json`).

## Run it locally
Requirements: Node 20+ (developed on 23), npm.
```bash
npm install
npm run dev
```
- Open http://localhost:5173 on your computer.
- Phones on the **same Wi-Fi** can join: QR codes automatically use your computer's network address.
  If the phone can't connect, allow `node` in the macOS firewall prompt, or use a phone hotspot
  (some networks block device-to-device traffic). Force an address with `LAN_HOST=192.168.x.y npm run dev`.

Production mode (what Render runs):
```bash
npm run build
npm start          # http://localhost:3001
```

Deploying: see [docs/deploy-render.md](docs/deploy-render.md).

## Checks
```bash
npm run typecheck          # shared, server and client
npm test                   # engine unit + property-based tests (Kiro)
npm run validate:content   # built-in stories through the engine's validateExperience
npm run check:architect    # ~100 Architect-generated stories: valid, completable, ending reachable
npm run test:stories       # play every story to the end on the real engine, with and without a device failure
npm run test:fallback      # play both stories + 3 Architect stories through the in-browser Local fallback
```
Last full run (Dec 4 2026, one Mac): typecheck 0 errors in all three workspaces; `npm test` 52 files, 493 tests passed
(21 property-based test files, 9 real-socket test files); 2 of 2 built-in stories valid; 98 Architect stories built and
valid, 0 failed; `test:stories` 20 of 20; `test:fallback` 5 of 5; production build OK.

Manual end-to-end checklist: [docs/e2e-checklist.md](docs/e2e-checklist.md).

## How it works
```
 Haunt Architect / built-in story ──► Experience (data, validated)
                                            │ session:create
                                            ▼
 phone ◄──snapshots── Soul Engine (server) ──snapshots──► laptop
 phone ──commands───►  reduce(state, command) ◄──commands── laptop
```
- **`shared/`** (built with Kiro): Zod schemas, the Socket.IO contract and the Soul Engine, a pure,
  deterministic `reduce(state, command)` with property-based tests. Stories never contain code.
- **`server/`**: Express + Socket.IO. The server is the only authority; every accepted command produces a full
  snapshot with a higher revision. Clients ignore older snapshots.
- **`client/`**: React. Each device shows its own projection of the state; animations follow snapshots, never the
  other way round.
- **`content/`**: the two stories, the Architect template library and the Grimoire pages.
- **`.kiro/`**: the Kiro spec (`specs/soul-engine`: requirements, design, tasks), the steering documents used to build
  the engine, and one agent hook (`hooks/engine-tests-on-agent-stop.json`: runs the tests and typecheck when a Kiro agent turn
  ends; created, not yet seen firing).

Ownership between the two AI tools is documented in `.kiro/steering/structure.md`; how Kiro was used is in
`docs/kiro-usage.md`.

## Known limitations
- **Puzzle answers are not secret in the browser.** Snapshots never send answers, but the built-in stories and
  stories made in the Architect are full documents in the client, so their answers can be read by inspecting
  the page. Fine for a party game; not a security boundary.
- Sessions live in server memory. A server restart, or the free host going to sleep, ends live hauntings.
- The free host sleeps when idle: the first visit can take up to a minute ("The spirits are waking…").
- **A device lost for good can stall the story.** When a device drops, the spirit recovers on another one and puzzles
  move to the remaining devices automatically. But if the only device with a role (e.g. the Portrait) is gone for
  good, an interaction for that role (like the knock ritual) can't happen until the host gives that role to another
  device in the Control room. The Control room warns when this happens.
- The Local fallback runs in one tab only: no phones, no Control room, nothing saved.
- **Open dependency advisories.** `npm audit --omit=dev` reports 6 (1 moderate, 5 high) in `zod` 3, `react-router` 6 and
  the `ws` copy inside `socket.io-client`. Every fix npm offers is a breaking major-version change, so none was applied.
  The server caps payload sizes and bounds every experience field before validation, which lowers the zod risk without
  removing it. Details: `docs/kiro-usage.md` section 9.
- **Rate limiting behind Render's proxy is not yet verified.** The session-create limit trusts one `X-Forwarded-For` hop
  when running on Render. That has been tested locally, not against Render's real proxy; set `TRUST_PROXY_HOPS` if the
  deployed service sits behind more than one.
- Not yet tested on a physical smartphone; all "phone" testing so far used browser tabs on one Mac. That includes the
  horror effects: their smoothness on a low-end phone is unmeasured.
- **Sudden scares are opt-in per device.** Haunted mode shows atmosphere to everyone, but jump scares only play after the
  visitor accepts the warning (skull button or **Enter Haunted mode**). Each phone decides for itself.

## Credits and license
All artwork and sound are original (SVG/CSS and Web Audio synthesis). Fonts: Cinzel, Cormorant Garamond, IM Fell English
and Inter (SIL Open Font License). Full list: [docs/asset-credits.md](docs/asset-credits.md).

Not an official Kiro product. MIT License, see [LICENSE](LICENSE).
