const express = require('express');
const https = require('https');
const http    = require('http');
const { WebSocketServer } = require('ws');
const path = require('path');

const app = express();
const server = http.createServer(app);
const wss    = new WebSocketServer({ server });
const PORT = 3000;

// ================= Hue config =========================
const HUE_IP  = '192.168.188.23';
const HUE_KEY = '4YihVuvbedas4IbQo5MIQN4z0ea8plPKLWQH35YC';
// ======================================================

// ================= Secret chord =======================
// C minor = C, Eb, G
const SECRET_PITCH_CLASSES = [0, 3, 7];

// ================= Light RIDs =========================
const LIGHTS = [
  'd59e9bb8-6f91-4180-b39a-b95b307c479d',
  '8a30632b-cfa2-4854-abd3-e8b1c0e828b3',
  'b5aba358-68ba-4e54-a497-0620aa9bf561',
];

app.use(express.json());
app.use(express.static(__dirname));

// ========== Hue helper ==========
function hueRequest(method, resourcePath, body) {
  return new Promise((resolve, reject) => {
    const bodyStr = body ? JSON.stringify(body) : null;
    const options = {
      hostname: HUE_IP,
      path: resourcePath,
      method,
      rejectUnauthorized: false,
      headers: {
        'hue-application-key': HUE_KEY,
        'Content-Type': 'application/json',
        ...(bodyStr ? { 'Content-Length': Buffer.byteLength(bodyStr) } : {}),
      },
    };
    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(data) }); }
        catch { resolve({ status: res.statusCode, body: data }); }
      });
    });
    req.on('error', reject);
    if (bodyStr) req.write(bodyStr);
    req.end();
  });
}

function setLight(rid, payload) {
  return hueRequest('PUT', `/clip/v2/resource/light/${rid}`, payload);
}

const delay = ms => new Promise(r => setTimeout(r, ms));

// ========== Hex → CIE XY ==========
function hexToXY(hex) {
  hex = hex.replace('#', '');
  let r = parseInt(hex.slice(0, 2), 16) / 255;
  let g = parseInt(hex.slice(2, 4), 16) / 255;
  let b = parseInt(hex.slice(4, 6), 16) / 255;

  r = r > 0.04045 ? Math.pow((r + 0.055) / 1.055, 2.4) : r / 12.92;
  g = g > 0.04045 ? Math.pow((g + 0.055) / 1.055, 2.4) : g / 12.92;
  b = b > 0.04045 ? Math.pow((b + 0.055) / 1.055, 2.4) : b / 12.92;

  const X = r * 0.664511 + g * 0.154324 + b * 0.162028;
  const Y = r * 0.283881 + g * 0.668433 + b * 0.047685;
  const Z = r * 0.000088 + g * 0.072310 + b * 0.986039;

  const sum = X + Y + Z;
  if (sum === 0) return { x: 0, y: 0 };
  return { x: +(X / sum).toFixed(4), y: +(Y / sum).toFixed(4) };
}

const WARM_WHITE = { x: 0.4599, y: 0.4106 };

// ==== Rainbow palette (cold → warm, 12 steps, wraps) ====
// Violet → Blue → Cyan → Green → Yellow → Orange → Red
const RAINBOW_HEX = [
  '#8b00ff', // 0  violet
  '#6600ff', // 1  blue-violet
  '#0000ff', // 2  blue
  '#0055ff', // 3  blue-azure
  '#00aaff', // 4  azure
  '#00ffff', // 5  cyan
  '#00ff88', // 6  spring green
  '#00ff00', // 7  green
  '#aaff00', // 8  chartreuse
  '#ffff00', // 9  yellow
  '#ff8800', // 10 orange
  '#ff2200', // 11 red
];

const RAINBOW_XY = RAINBOW_HEX.map(hexToXY);
let rainbowIndex = 0;  // advances with each single-note press

// ====== Chord colours =======
const GREEN = hexToXY('#00ff44');
const RED   = hexToXY('#ff1100');

// ====== Global MIDI state ======
const heldNotes  = new Set();
const lastChord  = new Set();
let evaluating   = false;
let releaseTimer = null;
 
function broadcast(obj) {
  const msg = JSON.stringify(obj);
  for (const c of wss.clients)
    if (c.readyState === 1) c.send(msg);
}
 
// ===== Single-note → rainbow ======
async function handleSingleNote(note) {
  const idx = rainbowIndex % RAINBOW_XY.length;
  const xy  = RAINBOW_XY[idx];
  rainbowIndex = (rainbowIndex + 1) % RAINBOW_XY.length;
 
  console.log(`🌈 Single note ${note} → rainbow[${idx}] ${RAINBOW_HEX[idx]}`);
  broadcast({ type: 'rainbow', note, colorIndex: idx, hex: RAINBOW_HEX[idx] });
 
  await Promise.all(LIGHTS.map(rid =>
    setLight(rid, { on: { on: true }, dimming: { brightness: 90 }, color: { xy } })
  ));
}

// ===== Chord evaluation =====
async function evaluateChord(chord) {
  if (evaluating) return;
  evaluating = true;

  // Octave-agnostic: reduce to pitch classes
  const playedPCs = new Set([...chord].map(n => n % 12));

  const allCorrect = SECRET_PITCH_CLASSES.every(pc => playedPCs.has(pc)) && playedPCs.size === SECRET_PITCH_CLASSES.length;

  console.log('Chord PCs:', [...playedPCs].sort((a,b)=>a-b), '→', allCorrect ? '✓' : '✗');
  broadcast({ type: 'chord_result', correct: allCorrect, pitchClasses: [...playedPCs] });

  if (allCorrect) {
    // All lights green, hold, then redirect
    // Change all lights to green
    await Promise.all(LIGHTS.map(rid =>
      setLight(rid, { on: { on: true }, dimming: { brightness: 100 }, color: { xy: GREEN } })
    ));
    await delay(1400);
    broadcast({ type: 'redirect', url: '/story.html' });
  } else {
    // Flicker yellow twice
    const yellow = hexToXY('#ffcc00');
    for (let i = 0; i < 2; i++) {
      await Promise.all(LIGHTS.map(rid =>
        setLight(rid, { on: { on: true }, dimming: { brightness: 25 }, color: { xy: yellow } })
      ));
      await delay(250);
      await Promise.all(LIGHTS.map(rid =>
        setLight(rid, { dimming: { brightness: 4 } })
      ));
      await delay(250);
    }
    // Restore last rainbow colour at medium brightness
    const lastXY = RAINBOW_XY[(rainbowIndex - 1 + RAINBOW_XY.length) % RAINBOW_XY.length];
    await Promise.all(LIGHTS.map(rid =>
      setLight(rid, { on: { on: true }, dimming: { brightness: 60 }, color: { xy: lastXY } })
    ));
  }

  evaluating = false;
}
 
// === Live chord hint: light each lamp red/green as notes held ====
async function updateChordHint(heldPCs) {
  for (let i = 0; i < LIGHTS.length; i++) {
    const pc  = SECRET_PITCH_CLASSES[i];
    const hit = heldPCs.has(pc);
    await setLight(LIGHTS[i], {
      on: { on: true },
      dimming: { brightness: hit ? 100 : 35 },
      color:   { xy: hit ? GREEN : RED },
    });
  }
}

const RELEASE_DELAY = 150;
// ===== Note handlers =====
function handleNoteOn(note, velocity) {
  heldNotes.add(note);
  lastChord.add(note);
  clearTimeout(releaseTimer);
  broadcast({ type: 'noteon', note, velocity });
  console.log(`▶ ON  ${note}  held:[${[...heldNotes]}]`);
 
  // As soon as 2+ notes are held, start showing red/green chord hint
  if (heldNotes.size >= 2) {
    const heldPCs = new Set([...heldNotes].map(n => n % 12));
    updateChordHint(heldPCs);
  }
}
 
function handleNoteOff(note) {
  heldNotes.delete(note);
  broadcast({ type: 'noteoff', note });
  console.log(`■ OFF ${note}  held:[${[...heldNotes]}]`);

  if (heldNotes.size === 0 && lastChord.size > 0) {
    clearTimeout(releaseTimer);

    releaseTimer = setTimeout(() => {
      const chordToEvaluate = new Set(lastChord);

      console.log("🎯 Evaluating chord after release:", [...chordToEvaluate]);

      if (chordToEvaluate.size === 1) {
        // Single note → rainbow
        const note = [...chordToEvaluate][0];
        handleSingleNote(note);
      } else {
        // Chord → evaluate
        evaluateChord(chordToEvaluate);
      }

      lastChord.clear();
    }, RELEASE_DELAY);
    // const snapshot = new Set(lastChord);
    // releaseTimer = setTimeout(() => {
    //   if (heldNotes.size === 0) {
    //     if (snapshot.size === 1) {
    //       handleSingleNote([...snapshot][0]);
    //     } else {
    //       evaluateChord(snapshot);
    //     }
    //     lastChord.clear();
    //   }
    // }, 80);  // 80 ms grace — fingers don't lift simultaneously
  }
}

// ========== Light sequences ==========
// async function correctSequence() {
//   const colors = [hexToXY('#ff2200'), hexToXY('#00ff44'), hexToXY('#0055ff')];
//   for (const xy of colors) {
//     for (const light of LIGHTS)
//       await setLight(light, { on: { on: true }, dimming: { brightness: 100 }, color: { xy } });
//     await delay(600);
//   }
//   // for (const light of LIGHTS)
//   //   await setLight(light, { on: { on: true }, dimming: { brightness: 80 }, color: { xy: WARM_WHITE } });
// }

// async function incorrectSequence() {
//   const yellow = hexToXY('#ffcc00');
//   for (let i = 0; i < 2; i++) {
//     for (const light of LIGHTS)
//       await setLight(light, { on: { on: true }, dimming: { brightness: 25 }, color: { xy: yellow } });
//     await delay(250);
//     for (const light of LIGHTS)
//       await setLight(light, { dimming: { brightness: 4 } });
//     await delay(250);
//   }
//   for (const light of LIGHTS)
//     await setLight(light, { on: { on: true }, dimming: { brightness: 40 }, color: { xy: WARM_WHITE } });
// }


// async function evaluateChord(chord) {
//   if (evaluating) return;
//   evaluating = true;

//   const correct =
//     chord.size === SECRET_CHORD.size &&
//     [...SECRET_CHORD].every(n => chord.has(n));

//   console.log('Chord:', [...chord].sort((a,b)=>a-b), '→', correct ? '✓' : '✗');
//   broadcast({ type: 'chord_result', correct, notes: [...chord] });

//   if (correct) {
//     await correctSequence();
//     broadcast({ type: 'redirect', url: '/story.html' });
//   } else {
//     await incorrectSequence();
//   }

//   evaluating = false;
// }

// function handleNoteOn(note, velocity) {
//   heldNotes.add(note);
//   lastChord.add(note);
//   clearTimeout(releaseTimer);
//   broadcast({ type: 'noteon', note, velocity });
//   console.log(`▶ ON  ${note}  held:[${[...heldNotes]}]`);
// }

// function handleNoteOff(note) {
//   heldNotes.delete(note);
//   broadcast({ type: 'noteoff', note });
//   console.log(`■ OFF ${note}  held:[${[...heldNotes]}]`);

//   if (heldNotes.size === 0 && lastChord.size > 0) {
//     const snapshot = new Set(lastChord);
//     // 80 ms grace period — fingers don't all lift at exactly the same tick
//     releaseTimer = setTimeout(() => {
//       if (heldNotes.size === 0) {
//         evaluateChord(snapshot);
//         lastChord.clear();
//       }
//     }, 80);
//   }
// }

// ========== MIDI ==========
try {
  const easymidi = require('easymidi');
  const inputs   = easymidi.getInputs();
  console.log('MIDI inputs:', inputs);

  if (inputs.length === 0) {
    console.warn('⚠  No MIDI inputs found. Connect controller and restart.');
  } else {
    const input = new easymidi.Input(inputs[0]);
    console.log(`🎹  Listening on: ${inputs[0]}`);

    input.on('noteon', msg => {
      // Some controllers send noteon vel=0 instead of noteoff
      if (msg.velocity === 0) { handleNoteOff(msg.note); return; }
      handleNoteOn(msg.note, msg.velocity);
    });

    input.on('noteoff', msg => handleNoteOff(msg.note));
  }
} catch (e) {
  console.error('MIDI init error:', e.message);
}

// ========== WebSocket (UI sync only) ==========
wss.on('connection', ws => {
  ws.send(JSON.stringify({ type: 'sync', notes: [...heldNotes] }));
});

// ========== REST proxy ==========
app.get('/api/hue', async (req, res) => {
  const { resource, rid } = req.query;
  if (!resource || !rid) return res.status(400).json({ error: 'Missing resource or rid' });
  try {
    const { status, body } = await hueRequest('GET', `/clip/v2/resource/${resource}/${rid}`);
    res.status(status).json(body);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.put('/api/hue', async (req, res) => {
  const { resource, rid } = req.query;
  if (!resource || !rid) return res.status(400).json({ error: 'Missing resource or rid' });
  try {
    const { status, body } = await hueRequest('PUT', `/clip/v2/resource/${resource}/${rid}`, req.body);
    res.status(status).json(body);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/scene', async (req, res) => {
  const { type } = req.query;

  try {
    let colors;

    if (type === 'x') {
      colors = ['#ff0000', '#00ffcc', '#6600ff']; // Story X colors
    } else if (type === 'y') {
      colors = ['#ffcc00', '#00ff00', '#ff00aa']; // Story Y colors
    } else {
      return res.status(400).json({ error: 'Invalid scene' });
    }

    await Promise.all(LIGHTS.map((id, i) => {
      const xy = hexToXY(colors[i]);

      return setLight(id, {
        on: { on: true },
        dimming: { brightness: 100 },
        color: { xy }
      });
    }));

    res.json({ success: true });

  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

server.listen(PORT, () => {
  console.log(`\nHue Dashboard running\nOpen http://localhost:${PORT}\n`);
});