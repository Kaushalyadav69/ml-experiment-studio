import { bindMagnets, mountHomeAbout } from './magnet.js';

const scene = document.getElementById('scene');
const lampWrap = document.getElementById('lampWrap');
const cord = document.getElementById('cord');
const baseSwitch = document.getElementById('baseSwitch');
const soundBtn = document.getElementById('soundBtn');
const soundLabel = document.getElementById('soundLabel');
const moodBtn = document.getElementById('moodBtn');
const moodLabel = document.getElementById('moodLabel');
const panel = document.getElementById('panel');
const form = document.getElementById('form');
const emailIn = document.getElementById('email');
const passwordIn = document.getElementById('password');
const eyeBtn = document.getElementById('eyeBtn');
const title = document.getElementById('title');
const submitBtn = document.getElementById('submitBtn');
const switchText = document.getElementById('switchText');
const switchBtn = document.getElementById('switchBtn');
const statusEl = document.getElementById('status');

// 4 Light Color Temperatures: Amber, Tungsten, Halogen, Daylight
const moods = [
  { id: '2200k', label: 'Amber 2200K' },
  { id: '2700k', label: 'Tungsten 2700K' },
  { id: '3400k', label: 'Halogen 3400K' },
  { id: '4800k', label: 'Daylight 4800K' }
];

let lampOn = false;
let soundOn = true;
let isSignup = false;
let moodIndex = 0;
let dragging = false;
let startY = 0;
let pullDist = 0;
let lastBeadStep = 0;
let submitting = false;

// Tactile Web Audio synthesizer for beaded chain, brass switch, & rotary base click
let audioCtx = null;
let clickNoiseBuf = null;

function ensureAudio() {
  if (!soundOn) return null;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    if (!clickNoiseBuf && audioCtx) {
      const len = Math.floor(audioCtx.sampleRate * 0.055);
      clickNoiseBuf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
      const data = clickNoiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.24));
      }
    }
    return audioCtx;
  } catch {
    return null;
  }
}

function playPullChainClick(turningOn) {
  if (!soundOn) return;
  try {
    const ctx = ensureAudio();
    if (!ctx) return;
    const t = ctx.currentTime;

    // 1. Crisp metallic pull-chain switch snap
    const src = ctx.createBufferSource();
    src.buffer = clickNoiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(turningOn ? 2950 : 1700, t);
    bp.Q.value = 3.2;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(turningOn ? 0.3 : 0.22, t);
    ng.gain.exponentialRampToValueAtTime(0.001, t + 0.036);
    src.connect(bp).connect(ng).connect(ctx.destination);
    src.start(t);

    // 2. Mechanical housing clack
    const osc = ctx.createOscillator();
    const og = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(turningOn ? 250 : 170, t);
    osc.frequency.exponentialRampToValueAtTime(turningOn ? 94 : 62, t + 0.04);
    og.gain.setValueAtTime(turningOn ? 0.24 : 0.18, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.046);
    osc.connect(og).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.05);

    // 3. Warm bulb filament ignition hum
    if (turningOn) {
      const hum = ctx.createOscillator();
      const hg = ctx.createGain();
      hum.type = 'sine';
      hum.frequency.setValueAtTime(120, t + 0.015);
      hum.frequency.exponentialRampToValueAtTime(98, t + 0.18);
      hg.gain.setValueAtTime(0.001, t + 0.015);
      hg.gain.linearRampToValueAtTime(0.06, t + 0.048);
      hg.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
      hum.connect(hg).connect(ctx.destination);
      hum.start(t + 0.015);
      hum.stop(t + 0.21);
    }
  } catch {
    // Ignore audio restrictions in headless/locked contexts
  }
}

function playChainBeadTick() {
  if (!soundOn) return;
  try {
    const ctx = ensureAudio();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1520, t);
    osc.frequency.exponentialRampToValueAtTime(690, t + 0.012);
    g.gain.setValueAtTime(0.045, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.015);
    osc.connect(g).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.017);
  } catch {
    // Ignore audio errors
  }
}

function playRotaryClick() {
  if (!soundOn) return;
  try {
    const ctx = ensureAudio();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(540 + moodIndex * 110, t);
    osc.frequency.exponentialRampToValueAtTime(210, t + 0.024);
    g.gain.setValueAtTime(0.11, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.026);
    osc.connect(g).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.028);
  } catch {
    // Ignore audio errors
  }
}

function setStatus(msg, isError = false) {
  statusEl.textContent = msg;
  statusEl.classList.toggle('is-err', isError);
}

function flickerLamp() {
  if (!lampWrap) return;
  lampWrap.classList.remove('is-flicker');
  void lampWrap.offsetWidth;
  lampWrap.classList.add('is-flicker');
}

// Lamp head stays completely upright unless password field is actively focused and masked
function syncPosture() {
  if (!lampOn) {
    scene.dataset.posture = 'upright';
    return;
  }
  const typingHiddenPassword = document.activeElement === passwordIn && passwordIn.type === 'password';
  scene.dataset.posture = typingHiddenPassword ? 'privacy' : 'upright';
}

function applyMood(index) {
  moodIndex = ((index % moods.length) + moods.length) % moods.length;
  const m = moods[moodIndex];
  scene.dataset.temp = m.id;
  moodLabel.textContent = m.label;
  try { localStorage.setItem('studio-lamp-temp', m.id); } catch {}
}

let savedTemp = null;
try { savedTemp = localStorage.getItem('studio-lamp-temp'); } catch {}
const initialMood = Math.max(0, moods.findIndex(m => m.id === savedTemp));

function cycleColor({ igniteIfOff = false } = {}) {
  ensureAudio();
  if (!lampOn && igniteIfOff) {
    applyMood(moodIndex + 1);
    toggleLamp(true);
    return;
  }
  applyMood(moodIndex + 1);
  playRotaryClick();
  if (lampOn) flickerLamp();
}

function toggleLamp(withSound = true) {
  lampOn = !lampOn;
  scene.dataset.lamp = lampOn ? 'on' : 'off';
  cord.setAttribute('aria-pressed', String(lampOn));
  if (lampOn) panel.removeAttribute('inert');
  else panel.setAttribute('inert', '');
  if (withSound) playPullChainClick(lampOn);
  syncPosture();
}

applyMood(initialMood);

soundBtn?.addEventListener('click', () => {
  soundOn = !soundOn;
  soundBtn.setAttribute('aria-pressed', String(soundOn));
  if (soundLabel) soundLabel.textContent = soundOn ? 'Sound on' : 'Sound off';
  if (soundOn) playRotaryClick();
});

cord.addEventListener('pointerdown', (e) => {
  ensureAudio();
  dragging = true;
  startY = e.clientY;
  pullDist = 0;
  lastBeadStep = 0;
  cord.style.transition = 'none';
  cord.setPointerCapture(e.pointerId);
});

cord.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  pullDist = Math.max(0, Math.min(46, e.clientY - startY));
  scene.style.setProperty('--pull-y', `${pullDist}px`);
  const beadStep = Math.floor(pullDist / 10);
  if (beadStep > lastBeadStep) {
    lastBeadStep = beadStep;
    playChainBeadTick();
  }
});

function releaseCord() {
  if (!dragging) return;
  dragging = false;
  cord.style.transition = '';
  scene.style.setProperty('--pull-y', '0px');
  if (pullDist > 16 || pullDist < 6) toggleLamp(true);
}

cord.addEventListener('pointerup', releaseCord);
cord.addEventListener('pointercancel', releaseCord);

cord.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    ensureAudio();
    scene.style.setProperty('--pull-y', '22px');
    setTimeout(() => scene.style.setProperty('--pull-y', '0px'), 150);
    toggleLamp(true);
  }
});

// Clicking the bottom base button cycles through the 4 colors (no color name printed on base)
baseSwitch?.addEventListener('click', () => cycleColor({ igniteIfOff: true }));

// Top-right mood pill also cycles all 4 color temperatures
moodBtn.addEventListener('click', () => cycleColor({ igniteIfOff: false }));

// Only tilt lamp head away when entering masked password; upright otherwise
passwordIn.addEventListener('focus', syncPosture);
passwordIn.addEventListener('blur', () => setTimeout(syncPosture, 20));
emailIn.addEventListener('focus', syncPosture);
form.addEventListener('focusout', () => setTimeout(syncPosture, 30));

eyeBtn?.addEventListener('click', () => {
  const show = passwordIn.type === 'password';
  passwordIn.type = show ? 'text' : 'password';
  eyeBtn.setAttribute('aria-pressed', String(show));
  eyeBtn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
  syncPosture();
});

switchBtn.addEventListener('click', () => {
  isSignup = !isSignup;
  title.textContent = isSignup ? 'Create account' : 'Sign in';
  submitBtn.textContent = isSignup ? 'Create account' : 'Sign in';
  switchText.textContent = isSignup ? 'Already have an account?' : 'No account yet?';
  switchBtn.textContent = isSignup ? 'Sign in' : 'Create account';
  passwordIn.autocomplete = isSignup ? 'new-password' : 'current-password';
  passwordIn.placeholder = isSignup ? 'Password (min 10 characters)' : 'Password';
  setStatus('');
});

const queryError = new URLSearchParams(location.search).get('error');
if (queryError) {
  if (!lampOn) toggleLamp(false);
  setStatus(queryError, true);
  history.replaceState(null, '', location.pathname);
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (submitting || !lampOn) return;
  const email = emailIn.value.trim();
  const password = passwordIn.value;

  if (!email.includes('@')) {
    flickerLamp();
    setStatus('Enter a valid email address.', true);
    emailIn.focus();
    return;
  }
  if (isSignup ? password.length < 10 : !password) {
    flickerLamp();
    setStatus(isSignup ? 'Password must be at least 10 characters.' : 'Enter your password.', true);
    passwordIn.focus();
    return;
  }

  submitting = true;
  submitBtn.disabled = true;
  switchBtn.disabled = true;
  setStatus(isSignup ? `Creating account for ${email}…` : `Signing in ${email}…`);

  try {
    const response = await fetch(isSignup ? '/api/session/register' : '/api/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Could not continue.');
    scene.dataset.posture = 'upright';
    setStatus(isSignup ? 'Account ready. Entering studio…' : 'Authenticated. Entering studio…');
    location.replace('/');
  } catch (err) {
    flickerLamp();
    setStatus(err.message || 'Could not continue.', true);
    submitting = false;
    submitBtn.disabled = false;
    switchBtn.disabled = false;
  }
});

// Public About / 3D Tour toggle
const tourBtn = document.getElementById('toggle-about-tour');
const tourLabel = document.getElementById('tour-btn-label');
const publicAbout = document.getElementById('public-about-container');
let destroyPublicAbout = null;

function setAboutTour(open) {
  if (!publicAbout || !scene) return;
  if (open) {
    scene.hidden = true;
    publicAbout.hidden = false;
    if (!destroyPublicAbout) {
      destroyPublicAbout = mountHomeAbout(publicAbout, {
        isSignedIn: false,
        onOpenWorkspace: () => {
          setAboutTour(false);
          if (!lampOn) toggleLamp(false);
          emailIn.focus();
        },
        onExploreDemos: () => {
          setAboutTour(false);
          if (!lampOn) toggleLamp(false);
          if (!isSignup) switchBtn.click();
          emailIn.focus();
        }
      });
    }
    if (tourLabel) tourLabel.textContent = '← Back to Sign in';
    tourBtn?.setAttribute('aria-expanded', 'true');
  } else {
    destroyPublicAbout?.();
    destroyPublicAbout = null;
    publicAbout.hidden = true;
    publicAbout.innerHTML = '';
    scene.hidden = false;
    if (tourLabel) tourLabel.textContent = 'About · 3D Tour';
    tourBtn?.setAttribute('aria-expanded', 'false');
  }
}

tourBtn?.addEventListener('click', () => setAboutTour(publicAbout?.hidden));
if (location.hash === '#about' || location.hash === '#home') setAboutTour(true);
bindMagnets(document);
