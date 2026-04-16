// change red light
// console.log("sending request...");
// fetch('/api/hue?resource=light&rid=d59e9bb8-6f91-4180-b39a-b95b307c479d', {
//   method: 'PUT',
//   headers: { 'Content-Type': 'application/json' },
//   body: JSON.stringify(
//     {
//         "on": { "on": true },
//         "dimming": { "brightness": 100 },
//         "color": {
//             "xy": {
//             "x": 0.17,
//             "y": 0.70
//             }
//         }
//     }
//   )
// })
// .then(res => res.json())
// .then(data => console.log("response:", data))
// .catch(err => console.error("error:", err));
// ── Note name map (MIDI note → label) ────────────────
const NOTE_NAMES = ['C','C#','D','Eb','E','F','F#','G','Ab','A','Bb','B'];

function noteName(midi) {
  const oct = Math.floor(midi / 12) - 1;
  return NOTE_NAMES[midi % 12] + oct;
}

// ── Piano layout C3–B5 (3 octaves, nice wide display) ─
const WHITE_NOTES = [];
const BLACK_NOTES = [];
const BLACK_SEMITONES = new Set([1, 3, 6, 8, 10]); // C#,Eb,F#,Ab,Bb

for (let midi = 48; midi <= 83; midi++) {          // C3–B5
  const sem = midi % 12;
  if (BLACK_SEMITONES.has(sem)) BLACK_NOTES.push(midi);
  else WHITE_NOTES.push(midi);
}

// ── Build DOM ─────────────────────────────────────────
const piano = document.getElementById('piano');
const keyEls = {};

WHITE_NOTES.forEach(midi => {
  const el = document.createElement('div');
  el.className = 'key white';
  el.dataset.midi = midi;
  piano.appendChild(el);
  keyEls[midi] = el;
});

BLACK_NOTES.forEach(midi => {
  const el = document.createElement('div');
  el.className = 'key black';
  el.dataset.midi = midi;
  piano.appendChild(el);
  keyEls[midi] = el;
});

// Position black keys between their white neighbours
function layoutBlackKeys() {
  const pianoRect = piano.getBoundingClientRect();
  BLACK_NOTES.forEach(midi => {
    const el = keyEls[midi];
    // White neighbour to the left
    const leftMidi  = [...WHITE_NOTES].reverse().find(w => w < midi);
    const rightMidi = WHITE_NOTES.find(w => w > midi);
    if (leftMidi === undefined || rightMidi === undefined) return;

    const lRect = keyEls[leftMidi].getBoundingClientRect();
    const rRect = keyEls[rightMidi].getBoundingClientRect();
    const center = (lRect.right + rRect.left) / 2 - pianoRect.left;

    el.style.position = 'absolute';
    el.style.left = (center - 13.5) + 'px';
    el.style.top  = '0';
  });
}

window.addEventListener('load', layoutBlackKeys);
window.addEventListener('resize', layoutBlackKeys);

// ── Audio (piano synth via Web Audio) ────────────────
const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
const activeNodes = {};

function midiToFreq(note) { return 440 * Math.pow(2, (note - 69) / 12); }

function playNote(note) {
  if (activeNodes[note]) return;
  audioCtx.resume();

  const freq = midiToFreq(note);
  const now  = audioCtx.currentTime;

  const osc1 = audioCtx.createOscillator();
  const osc2 = audioCtx.createOscillator();
  const osc3 = audioCtx.createOscillator();

  osc1.type = 'triangle'; osc1.frequency.value = freq;
  osc2.type = 'sine';     osc2.frequency.value = freq * 2;  osc2.detune.value =  4;
  osc3.type = 'sine';     osc3.frequency.value = freq * 3;  osc3.detune.value = -3;

  const g1 = audioCtx.createGain(); g1.gain.value = 1;
  const g2 = audioCtx.createGain(); g2.gain.value = 0.28;
  const g3 = audioCtx.createGain(); g3.gain.value = 0.09;
  const master = audioCtx.createGain();

  master.gain.setValueAtTime(0, now);
  master.gain.linearRampToValueAtTime(0.32, now + 0.012);
  master.gain.exponentialRampToValueAtTime(0.16, now + 0.35);
  master.gain.exponentialRampToValueAtTime(0.10, now + 1.4);

  [osc1,osc2,osc3].forEach((o,i) => { o.connect([g1,g2,g3][i]); [g1,g2,g3][i].connect(master); });
  master.connect(audioCtx.destination);

  osc1.start(now); osc2.start(now); osc3.start(now);
  activeNodes[note] = { osc1, osc2, osc3, master };
}

function stopNote(note) {
  const n = activeNodes[note];
  if (!n) return;
  const now = audioCtx.currentTime;
  n.master.gain.cancelScheduledValues(now);
  n.master.gain.setValueAtTime(n.master.gain.value, now);
  n.master.gain.exponentialRampToValueAtTime(0.0001, now + 1.0);
  n.osc1.stop(now + 1.01); n.osc2.stop(now + 1.01); n.osc3.stop(now + 1.01);
  delete activeNodes[note];
}

// ── Note pill UI ──────────────────────────────────────
const pillsEl  = document.getElementById('notePills');
const statusEl = document.getElementById('status');
const flashEl  = document.getElementById('flash');
const heldUI   = new Set();

function addPill(midi) {
  if (heldUI.has(midi)) return;
  heldUI.add(midi);
  renderPills();
}

function removePill(midi) {
  heldUI.delete(midi);
  renderPills();
}

function renderPills() {
  if (heldUI.size === 0) { // awaiting input
    pillsEl.innerHTML = '<span class="no-notes"></span>';
    return;
  }
  pillsEl.innerHTML = '';
  [...heldUI].sort((a,b)=>a-b).forEach(midi => {
    const p = document.createElement('span');
    p.className = 'pill';
    p.textContent = noteName(midi);
    pillsEl.appendChild(p);
  });
}

// ── WebSocket ─────────────────────────────────────────
const dot       = document.getElementById('dot');
const connLabel = document.getElementById('connLabel');

function connect() {
  const ws = new WebSocket(`ws://${location.host}`);

  ws.addEventListener('open', () => {
    dot.classList.add('live');
    connLabel.textContent = 'connected';
  });

  ws.addEventListener('close', () => {
    dot.classList.remove('live');
    connLabel.textContent = 'reconnecting…';
    setTimeout(connect, 2000);
  });

  ws.addEventListener('message', e => {
    const msg = JSON.parse(e.data);

    if (msg.type === 'noteon') {
      addPill(msg.note);
      if (keyEls[msg.note]) keyEls[msg.note].classList.add('active');
      playNote(msg.note);

    } else if (msg.type === 'noteoff') {
      removePill(msg.note);
      if (keyEls[msg.note]) keyEls[msg.note].classList.remove('active');
      stopNote(msg.note);

    } else if (msg.type === 'sync') {
      // Sync state on reconnect
      msg.notes.forEach(n => { addPill(n); if (keyEls[n]) keyEls[n].classList.add('active'); });

    } else if (msg.type === 'chord_result') {
      showResult(msg.correct);

    } else if (msg.type === 'redirect') {
      setTimeout(() => { window.location.href = msg.url; }, 900);
    }
  });
}

connect();

// ── Result feedback ───────────────────────────────────
function showResult(correct) {
  statusEl.className = 'status show ' + (correct ? 'ok' : 'fail');
  statusEl.textContent = correct ? '✓ correct' : '✗ try again';

  flashEl.style.background = correct
    ? 'rgba(124,158,138,0.07)'
    : 'rgba(176,48,32,0.07)';
  flashEl.classList.add('show');
  setTimeout(() => flashEl.classList.remove('show'), 300);

  if (!correct) {
    setTimeout(() => { statusEl.className = 'status'; }, 2500);
  }
}