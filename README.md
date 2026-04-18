# Evoluon exhibit


An interactive exhibit for the Evoluon building in Eindhoven where visitors communicate with aliens through music. Play a melody to make the lights dance through the rainbow, then discover and play the secret chord to unlock a glimpse of the future.

---

## Context

Humans want to communicate with the aliens that landed their ship — the Evoluon building — in the city of Eindhoven. Since human language is not understandable, music is used instead.

There is a secret chord visitors must play to convey their message. If guessed correctly, the aliens show a glimpse of the future of the planet in return. Since only part of the future is foreseeable and set in stone, visitors can also project light shapes onto the future picture — representing possible futures. Will you choose a technology-heavy scenario with robots, spaceships and machinery, or a nature-focused scenario with renewable energy, rich flora and fauna?

---

## System Architecture
![Architecture Diagram](assets/light-piano-sys.jpeg)

```
┌─────────────────────────────────────────────────────────┐
│                     Node.js Server                      │
│                       server.js                         │
│                                                         │
│  ┌──────────┐   ┌──────────────┐   ┌─────────────────┐  │
│  │ easymidi │   │   Express    │   │  WebSocketServer│  │
│  │  (MIDI)  │──>│  HTTP + REST │   │    (ws)         │  │
│  └──────────┘   └──────┬───────┘   └─────────┬───────┘  │
│                        │                     │          │
│         ┌──────────────┘                     │          │
│         ⌄                                    │          │
│  ┌─────────────┐                             │          │
│  │  Hue Bridge │<── https.request ───────────┘          │
│  │  CLIP v2    │    (self-signed cert bypass)           │
│  └─────────────┘                                        │
└─────────────────────────────────────────────────────────┘
         ^                        ^
         │ MIDI USB               │ WebSocket 
         │                        │
┌────────┴───────┐      ┌─────────┴────────────┐
│ MIDI Controller│      │   Browser (UI)       │
│ (hardware)     │      │ index.html / piano.js│
└────────────────┘      │ story.html / story.js│
                        └──────────────────────┘
```

### Data flow

1. **MIDI controller** sends note-on/off events to the server via `easymidi`.
2. **Server** processes notes, determines if it is a single-note melody or a chord attempt, then:
   - Fires HTTP requests to the **Philips Hue Bridge** (CLIP v2 API) to change light colours.
   - Broadcasts events over **WebSocket** to all connected browsers for real-time UI sync.
3. **Browser** receives WebSocket events and mirrors the state: keys light up, note names appear, audio plays via Web Audio API.
4. On a correct chord, the server triggers the green light sequence, then broadcasts a `redirect` event —> the browser navigates to `story.html`.
5. The visitor picks a future scenario and places the stencils over the projector. They can choose a color combination to match their chosen future from the options on `story.html`.

---

## Features

### Melody mode (single notes)
Playing one key at a time advances a 12-step rainbow palette across all three lights — cold to warm, looping:

> Violet → Blue-violet → Blue → Azure → Cyan → Spring green → Green → Chartreuse → Yellow → Orange → Red → (back to Violet)

### Chord mode (3 simultaneous notes)
When two or more notes are held, the system enters chord-evaluation mode:
- Each of the three lights maps to one note of the secret chord.
- **Green** = that chord note is currently held; **Red** = the chord note is not a match.

### Secret chord
**C minor (C, Eb, G)** — octave-agnostic. C3, C4, and C5 all count as C. The pitch class (`note % 12`) is what matters.

|  Light  | Note | Pitch class |
|---------|------|-------------|
| Light 1 |   C  |      0      |
| Light 2 |   Eb |      3      |
| Light 3 |   G  |      7      |

### Correct answer
All three lights go full green → 1.4 s hold → browser redirects to the story page.

### Wrong answer
All lights double-flicker in dimmed yellow (25% brightness), then restore to the last rainbow colour.

### Story page — Future scenario selector
Two buttons let the visitor project a colour palette onto the future picture shown on the projectors:

|    Scenario   | Palette |
|---------------|---------|
| **Technology** — robots, machines, spaceflight | Primary red · Blue · Green |
| **Nature** — forests, renewables, fauna | Leaf green · Golden amber · Soil brown |

Clicking a button calls `POST /api/scene` and the server sets each light to its corresponding colour.

---

## Installation

### Prerequisites

| Tool | Version | Notes |
|------|---------|-------|
| Node.js | ≥ 18 | Ships with native `fetch` |
| npm | ≥ 9 | |
| MIDI controller | — | Any USB class-compliant device |
| Philips Hue Bridge | v2 | Must be on the same LAN |
| ALSA (Linux) | — | Required by `easymidi` on Linux. |

### 1. Clone / copy the project

```bash
# Copy the project folder to your machine
cd evoluon-exhibit
```

### 2. Install dependencies

```bash
npm install express ws easymidi
```

On Linux, `easymidi` requires ALSA development headers:

```bash
sudo apt-get install libasound2-dev   # Debian / Ubuntu
```

### 3. Configure the Hue Bridge

Edit the constants at the top of `server.js`:

```js
const HUE_IP  = '192.168.x.x';          // IP address of your Hue Bridge
const HUE_KEY = 'your-hue-api-key';     // API key (see below)
```

**Getting a Hue API key:**

1. Open `http://<bridge-ip>/debug/clip.html` in a browser.
2. Press the physical button on the bridge.
3. POST to `/api` with body `{"devicetype":"evoluon#piano"}`.
4. Copy the `username` from the response — that is your key.

### 4. Configure light IDs

Replace the three RIDs in the `LIGHTS` array with your actual light resource IDs:

```js
const LIGHTS = [
  'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx',   // Light 1 (maps to C)
  'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx',   // Light 2 (maps to Eb)
  'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx',   // Light 3 (maps to G)
];
```

To find RIDs, call the Hue CLIP v2 API:

```bash
curl -sk -H "hue-application-key: <YOUR_KEY>" \
  https://<BRIDGE_IP>/clip/v2/resource/light | python3 -m json.tool | grep -E '"id"|"name"'
```

### 5. Connect MIDI controller

Plug in your USB MIDI keyboard. The server picks the first available input automatically.

To see available inputs:

```js
const easymidi = require('easymidi');
console.log(easymidi.getInputs());
```

To use a specific controller, change line in `server.js`:

```js
const input = new easymidi.Input(inputs[0]);   // change index or use the exact name string
```

### 6. Run

```bash
node server.js
```

Open **http://localhost:3000** in a browser.

---

## File Structure

```
hue-piano/
├── server.js          # Main server — MIDI, Hue, WebSocket, Express
├── package.json
├── index.html         # Piano UI (served from root; uses WebSocket)
├── piano.js           # Browser-side: piano display, Web Audio synth, WS client
└── story.html         # Post-correct-chord page; scenario colour selector
├── css/               # CSS files
│   ├── story.css
│   ├── style.css
└── assets/            # Images
```

> Note: static files are served from `__dirname` (project root), not a `public/` subfolder.

---

## Configuration Reference

All tuneable values live at the top of `server.js`:

| Constant | Default | Description |
|----------|---------|-------------|
| `PORT` | `3000` | HTTP/WS server port |
| `HUE_IP` | `192.168.188.23` | Hue Bridge IP |
| `HUE_KEY` | *(your key)* | Hue application key |
| `SECRET_PITCH_CLASSES` | `[0, 3, 7]` | C minor — change to any 3 pitch classes |
| `LIGHTS` | *(3 RIDs)* | One RID per light, order matches chord notes |
| `RAINBOW_HEX` | 12-step array | Rainbow palette for melody mode |
| Release debounce | `80 ms` | Grace period for finger lift stagger |

---

## API Reference

| Method | Path | Description |
|--------|------|-------------|
| `GET`  | `/api/hue?resource=light&rid=<id>` | Proxy read from Hue bridge |
| `PUT`  | `/api/hue?resource=light&rid=<id>` | Proxy write to Hue bridge |
| `POST` | `/api/scene` | Set scenario lights |

WebSocket messages (server → browser):

| `type` | Payload | Meaning |
|--------|---------|---------|
| `sync` | `{ notes }` | Current held notes on connect |
| `noteon` | `{ note, velocity }` | MIDI key pressed |
| `noteoff` | `{ note }` | MIDI key released |
| `rainbow` | `{ note, colorIndex, hex }` | Single-note rainbow step |
| `chord_result` | `{ correct, pitchClasses }` | Chord evaluated |
| `redirect` | `{ url }` | Navigate browser to URL |

---

## Current State

### Working
- MIDI input via hardware controller (easymidi)
- Single-note melody mode → 12-step rainbow across all lights
- 3-note chord detection (octave-agnostic, pitch-class based)
- Live red/green chord hint lights as notes are held
- Correct chord sequence → all-green → redirect to story page
- Incorrect chord → red lights for the wrong notes and green for the correct ones → double yellow flicker
- WebSocket real-time sync between server and browser
- Web Audio piano synth (layered oscillators) mirrors MIDI in browser
- Story page with Technology / Nature scenario selector → applies colour palette to lights
- Auto-reconnecting WebSocket client

### Pending / Not yet implemented
- Story page narrative content
- Visitor reset flow after story (currently requires browser back)
- Multi-session support (single global MIDI state; designed for one active visitor at a time)

---

## Troubleshooting

**`MIDI init error: Failed to initialise RtMidi`**
ALSA is not available or the controller is not connected. On Linux: `sudo apt-get install libasound2-dev`, then reconnect the controller and restart the server.

**Lights not responding**
Verify `HUE_IP` and `HUE_KEY` are correct. The bridge must be reachable from the server machine. The server bypasses SSL certificate verification (`rejectUnauthorized: false`) for the self-signed certificate the bridge uses.

**Wrong light colours**
Hue uses CIE 1931 XY colour space. The `hexToXY()` function in `server.js` handles the conversion. If a colour looks off, the bulb's gamut may clip it — this is a hardware limitation.

**Notes not registering**
Some controllers send `noteon` with velocity 0 instead of a `noteoff` message. The server handles this case already. If notes get "stuck", check that `noteoff` events are being emitted by your controller.
