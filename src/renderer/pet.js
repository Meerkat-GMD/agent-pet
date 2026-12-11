'use strict';
/* global window, document, Hamster */
const api = window.pet;

const ACCENTS = {
  claude: '#d97757',
  codex: '#6e56cf',
  antigravity: '#1a73e8',
  test: '#e05a8a',
};
const ERROR_ACCENT = '#e5484d';

const $ = (id) => document.getElementById(id);
const body = document.body;
// Draw the doodle hamster, then keep its lines gently "boiling" like a hand-drawn animation.
$('jumper').insertAdjacentHTML('beforeend', Hamster.buildSVG(0));
const petSvg = $('pet');
const BOIL = Hamster.variants(3);
const boilPaths = Array.from(petSvg.querySelectorAll('[data-p]'));
let boilFrame = 0;
setInterval(() => {
  if (document.hidden) return;
  boilFrame = (boilFrame + 1) % BOIL.length;
  const frame = BOIL[boilFrame];
  for (const el of boilPaths) el.setAttribute('d', frame[el.dataset.p]);
}, 170);
const bubble = $('bubble');
const fx = $('fx');

let current = { state: 'idle', dir: 1, alert: null, count: 0 };

// ------------------------------------------------------------ render state from main
function render(u) {
  current = u;
  body.dataset.state = u.state;
  petSvg.classList.toggle('flip', u.dir < 0);

  const a = u.alert;
  if (!a) {
    bubble.classList.add('hidden');
    delete body.dataset.kind;
    return;
  }
  body.dataset.kind = a.kind;
  const accent = a.kind === 'error' ? ERROR_ACCENT : ACCENTS[a.source] || '#888';
  document.documentElement.style.setProperty('--accent', accent);

  $('b-source').textContent = a.sourceLabel;
  $('b-project').textContent = a.project ? `· ${a.project}` : '';
  $('b-count').textContent = u.count > 1 ? `+${u.count - 1}` : '';
  $('b-title').textContent = a.title;
  $('b-msg').textContent = a.message || '';

  const wasHidden = bubble.classList.contains('hidden');
  if (wasHidden || bubble.dataset.id !== a.id) {
    bubble.dataset.id = a.id;
    bubble.classList.remove('hidden');
    // restart the pop-in animation
    bubble.style.animation = 'none';
    void bubble.offsetWidth;
    bubble.style.animation = '';
  }
}

api.on('pet:update', render);

// ------------------------------------------------------------ reactions
function showFx(type) {
  fx.innerHTML = Hamster.fx(type);
  fx.classList.remove('show');
  void fx.offsetWidth;
  fx.classList.add('show');
}
function squish() {
  body.classList.remove('squish');
  void body.offsetWidth;
  body.classList.add('squish');
  setTimeout(() => body.classList.remove('squish'), 400);
}
api.on('pet:react', (type) => {
  if (type === 'happy') { showFx('heart'); squish(); }
  else if (type === 'poke') {
    showFx(Hamster.FX_TYPES[Math.floor(Math.random() * Hamster.FX_TYPES.length)]);
    squish();
    body.classList.add('joy');
    setTimeout(() => body.classList.remove('joy'), 900);
  }
  else if (type === 'land') squish();
});

// ------------------------------------------------------------ sound (synthesized, no assets)
let audio = null;
function chime(kind) {
  try {
    audio = audio || new window.AudioContext();
    if (audio.state === 'suspended') audio.resume();
    const notes = kind === 'question'
      ? [880, 1175, 880, 1175]
      : kind === 'error'
        ? [523, 392, 311]
        : [784, 1047, 1319];
    notes.forEach((freq, i) => {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      const t = audio.currentTime + i * 0.13;
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.2, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
      osc.connect(gain).connect(audio.destination);
      osc.start(t);
      osc.stop(t + 0.3);
    });
  } catch (_) { /* audio is optional */ }
}
api.on('pet:ring', (r) => { if (r && r.sound) chime(r.kind); });

// ------------------------------------------------------------ blinking
function scheduleBlink() {
  setTimeout(() => {
    body.classList.add('blink');
    setTimeout(() => body.classList.remove('blink'), 140);
    scheduleBlink();
  }, 2200 + Math.random() * 3500);
}
scheduleBlink();

// ------------------------------------------------------------ idle quirks: glance around, tilt head, twitch an ear, munch
// While walking only the eyes and ears move: a tilt or munch would fight the waddle.
const IDLE_QUIRKS = ['look-l', 'look-r', 'look-up', 'tilt', 'twitch', 'munch', 'tilt', 'twitch'];
const WALK_QUIRKS = ['look-l', 'look-r', 'look-up', 'twitch'];
function scheduleQuirk() {
  setTimeout(() => {
    const list = current.state === 'idle' ? IDLE_QUIRKS : current.state === 'walk' ? WALK_QUIRKS : null;
    if (list) {
      const q = list[Math.floor(Math.random() * list.length)];
      body.classList.add(q);
      setTimeout(() => body.classList.remove(q), q === 'twitch' ? 1050 : 1300);
    }
    scheduleQuirk();
  }, 3000 + Math.random() * 5000);
}
scheduleQuirk();

// ------------------------------------------------------------ mouse: click-through except on the pet/bubble
let inside = false;
let press = null;
let dragging = false;

function setInside(v) {
  if (v === inside) return;
  inside = v;
  api.send('pet:hover', v);
}

window.addEventListener('mousemove', (e) => {
  if (press) return; // keep capturing while pressed
  const el = document.elementFromPoint(e.clientX, e.clientY);
  setInside(!!(el && el.closest('.hit')));
});
document.addEventListener('mouseleave', () => { if (!press) setInside(false); });

petSvg.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  press = { sx: e.screenX, sy: e.screenY, cx: e.clientX, cy: e.clientY };
  dragging = false;
  petSvg.setPointerCapture(e.pointerId);
});
petSvg.addEventListener('pointermove', (e) => {
  if (!press || dragging) return;
  if (Math.hypot(e.screenX - press.sx, e.screenY - press.sy) > 5) {
    dragging = true;
    api.send('pet:drag-start', { x: press.cx, y: press.cy });
  }
});
function endPress() {
  if (!press) return;
  if (dragging) api.send('pet:drag-end');
  else api.send('pet:click');
  press = null;
  dragging = false;
}
petSvg.addEventListener('pointerup', endPress);
petSvg.addEventListener('pointercancel', () => {
  if (dragging) api.send('pet:drag-end');
  press = null;
  dragging = false;
});

bubble.addEventListener('click', () => api.send('pet:click'));
window.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  api.send('pet:menu');
});

api.send('pet:ready');
