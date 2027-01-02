import { bindMagnets, mountHomeAbout } from './magnet.js';
import { mountOtpKey } from './otp-key.js';
import { mountWelcomeLamp } from './welcome-lamp.js';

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
const emailField = document.getElementById('emailField');
const passField = document.getElementById('passField');
const emailIn = document.getElementById('email');
const passwordIn = document.getElementById('password');
const eyeBtn = document.getElementById('eyeBtn');
const forgotRow = document.getElementById('forgotRow');
const forgotBtn = document.getElementById('forgotBtn');
const backAuthBtn = document.getElementById('backAuthBtn');
const otpLoginBtn = document.getElementById('otpLoginBtn');
const altAuthBox = document.getElementById('altAuthBox');
const otpKeyHost = document.getElementById('otpKeyHost');
const title = document.getElementById('title');
const subtitle = document.getElementById('subtitle');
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
// viewMode: 'signin' | 'signup' | 'otp-email' | 'reset-email' | 'otp-key' | 'reset-newpass'
let viewMode = 'signin';
let otpPurpose = 'signin';
let otpEmail = '';
let destroyOtpKey = null;
let moodIndex = 0;
let dragging = false;
let startY = 0;
let pullDist = 0;
let lastBeadStep = 0;
let submitting = false;

// Tactile Web Audio synthesizer for lamp cord, brass switch, & key-cut OTP foley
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

function playTone(freqStart, freqEnd, dur, gainVal, type = 'sine', delay = 0) {
  if (!soundOn) return;
  try {
    const ctx = ensureAudio();
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), t + dur);
    g.gain.setValueAtTime(gainVal, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.01);
  } catch {}
}

function playPullChainClick(turningOn) {
  if (!soundOn) return;
  try {
    const ctx = ensureAudio();
    if (!ctx) return;
    const t = ctx.currentTime;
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

    playTone(turningOn ? 250 : 170, turningOn ? 94 : 62, 0.04, turningOn ? 0.24 : 0.18, 'triangle');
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
  } catch {}
}

const playChainBeadTick = () => playTone(1520, 690, 0.014, 0.045, 'sine');
const playRotaryClick = () => playTone(540 + moodIndex * 110, 210, 0.026, 0.11, 'triangle');

const otpSfx = {
  cut: digit => {
    playTone(1850 + digit * 120, 920 + digit * 40, 0.035, 0.065, 'triangle');
    playTone(3200, 1400, 0.018, 0.03, 'sine', 0.02);
  },
  fuse: () => {
    playTone(280, 130, 0.06, 0.12, 'triangle');
    playTone(520, 380, 0.05, 0.06, 'sine', 0.26);
  },
  success: () => {
    playTone(523.25, 523.25, 0.18, 0.08, 'sine', 0.1);
    playTone(659.25, 659.25, 0.22, 0.08, 'sine', 0.22);
    playTone(783.99, 783.99, 0.28, 0.09, 'sine', 0.34);
    playTone(1046.5, 1046.5, 0.35, 0.1, 'triangle', 1.18);
  },
  failure: () => {
    playTone(165, 82, 0.09, 0.14, 'sawtooth', 0.22);
    playTone(150, 78, 0.09, 0.12, 'sawtooth', 0.42);
  }
};

function enterStudio(hash = '#dashboard') {
  try {
    history.replaceState(null, '', '/' + hash);
  } catch {
    location.hash = hash;
  }
  location.reload();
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

function syncPosture() {
  if (!lampOn) {
    scene.dataset.posture = 'upright';
    return;
  }
  const enteringHiddenPassword = !passField.hidden && document.activeElement === passwordIn && passwordIn.type === 'password';
  scene.dataset.posture = enteringHiddenPassword ? 'privacy' : 'upright';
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
applyMood(Math.max(0, moods.findIndex(m => m.id === savedTemp)));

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

function cleanupOtpHost() {
  destroyOtpKey?.destroy?.();
  destroyOtpKey = null;
  otpKeyHost.hidden = true;
  otpKeyHost.innerHTML = '';
}

function setView(next, opts = {}) {
  viewMode = next;
  if (next !== 'otp-key') cleanupOtpHost();
  panel.classList.toggle('is-otp-wide', next === 'otp-key');
  setStatus('');

  if (next === 'signin' || next === 'signup') {
    const isUp = next === 'signup';
    backAuthBtn.hidden = true;
    form.hidden = false;
    emailField.hidden = false;
    passField.hidden = false;
    forgotRow.hidden = isUp;
    altAuthBox.hidden = false;
    title.textContent = isUp ? 'Create account' : 'Sign in';
    subtitle.textContent = isUp ? 'Create your Experiment Studio credentials' : 'Enter your credentials to continue';
    submitBtn.textContent = isUp ? 'Create account' : 'Sign in';
    switchText.textContent = isUp ? 'Already have an account?' : 'No account yet?';
    switchBtn.textContent = isUp ? 'Sign in' : 'Create account';
    passwordIn.autocomplete = isUp ? 'new-password' : 'current-password';
    passwordIn.placeholder = isUp ? 'New password (min 10 characters)' : 'Password';
  } else if (next === 'otp-email' || next === 'reset-email') {
    otpPurpose = next === 'reset-email' ? 'reset' : 'signin';
    backAuthBtn.hidden = false;
    form.hidden = false;
    emailField.hidden = false;
    passField.hidden = true;
    forgotRow.hidden = true;
    altAuthBox.hidden = true;
    title.textContent = otpPurpose === 'reset' ? 'Reset password' : 'Sign in with OTP';
    subtitle.textContent = otpPurpose === 'reset'
      ? 'We’ll generate a 6-digit key to verify your email'
      : 'Enter your email to forge a 6-digit access key';
    submitBtn.textContent = 'Send 6-digit code';
    emailIn.focus();
  } else if (next === 'otp-key') {
    backAuthBtn.hidden = false;
    form.hidden = true;
    altAuthBox.hidden = true;
    otpKeyHost.hidden = false;
    title.textContent = otpPurpose === 'reset' ? 'Verify your email' : 'Enter your code';
    subtitle.textContent = `Every digit cuts a notch for ${opts.maskedEmail || otpEmail}`;
    mountOtpView(opts.maskedEmail, opts.previewCode);
  } else if (next === 'reset-newpass') {
    backAuthBtn.hidden = false;
    form.hidden = false;
    emailField.hidden = true;
    passField.hidden = false;
    forgotRow.hidden = true;
    altAuthBox.hidden = true;
    passwordIn.value = '';
    passwordIn.type = 'password';
    passwordIn.autocomplete = 'new-password';
    passwordIn.placeholder = 'New password (min 10 characters)';
    eyeBtn?.setAttribute('aria-pressed', 'false');
    title.textContent = 'Set new password';
    subtitle.textContent = `Verified ${otpEmail}. Choose your new password.`;
    submitBtn.textContent = 'Update password & sign in';
    passwordIn.focus();
  }
  syncPosture();
}

async function requestOtpForEmail(targetEmail, purpose) {
  const response = await fetch('/api/session/otp/request', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: targetEmail, purpose })
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Could not send code.');
  return result;
}

function mountOtpView(maskedEmail, previewCode) {
  cleanupOtpHost();
  otpKeyHost.hidden = false;
  destroyOtpKey = mountOtpKey(otpKeyHost, {
    maskedEmail,
    sfx: otpSfx,
    onVerifyCode: async code => {
      const response = await fetch('/api/session/otp/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code })
      });
      return response.json();
    },
    onResend: () => requestOtpForEmail(otpEmail, otpPurpose),
    onSuccessDone: () => {
      if (otpPurpose === 'reset') {
        setView('reset-newpass');
      } else {
        enterStudio('#dashboard');
      }
    }
  });
  if (previewCode) setTimeout(() => destroyOtpKey?.showBanner(previewCode), 180);
}

soundBtn?.addEventListener('click', () => {
  soundOn = !soundOn;
  soundBtn.setAttribute('aria-pressed', String(soundOn));
  if (soundLabel) soundLabel.textContent = soundOn ? 'Sound on' : 'Sound off';
  if (soundOn) playRotaryClick();
});

cord.addEventListener('pointerdown', e => {
  ensureAudio();
  dragging = true;
  startY = e.clientY;
  pullDist = 0;
  lastBeadStep = 0;
  cord.style.transition = 'none';
  cord.setPointerCapture(e.pointerId);
});

cord.addEventListener('pointermove', e => {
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
cord.addEventListener('keydown', e => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    ensureAudio();
    scene.style.setProperty('--pull-y', '22px');
    setTimeout(() => scene.style.setProperty('--pull-y', '0px'), 150);
    toggleLamp(true);
  }
});

baseSwitch?.addEventListener('click', () => cycleColor({ igniteIfOff: true }));
moodBtn.addEventListener('click', () => cycleColor({ igniteIfOff: false }));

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

switchBtn.addEventListener('click', () => setView(viewMode === 'signup' ? 'signin' : 'signup'));
forgotBtn?.addEventListener('click', () => setView('reset-email'));
otpLoginBtn?.addEventListener('click', () => setView('otp-email'));
backAuthBtn?.addEventListener('click', () => setView(viewMode === 'otp-key' ? (otpPurpose === 'reset' ? 'reset-email' : 'otp-email') : 'signin'));

const queryError = new URLSearchParams(location.search).get('error');
if (queryError) {
  if (!lampOn) toggleLamp(false);
  setStatus(queryError, true);
  history.replaceState(null, '', location.pathname);
}

form.addEventListener('submit', async e => {
  e.preventDefault();
  if (submitting || !lampOn) return;

  if (viewMode === 'otp-email' || viewMode === 'reset-email') {
    const mail = emailIn.value.trim().toLowerCase();
    if (!mail.includes('@')) {
      flickerLamp();
      setStatus('Enter a valid email address.', true);
      emailIn.focus();
      return;
    }
    submitting = true;
    submitBtn.disabled = true;
    setStatus('Sending 6-digit code…');
    try {
      const res = await requestOtpForEmail(mail, otpPurpose);
      otpEmail = mail;
      setView('otp-key', { maskedEmail: res.maskedEmail, previewCode: res.previewCode });
    } catch (err) {
      flickerLamp();
      setStatus(err.message || 'Could not send code.', true);
    } finally {
      submitting = false;
      submitBtn.disabled = false;
    }
    return;
  }

  if (viewMode === 'reset-newpass') {
    const newPass = passwordIn.value;
    if (newPass.length < 10) {
      flickerLamp();
      setStatus('Password must be at least 10 characters.', true);
      passwordIn.focus();
      return;
    }
    submitting = true;
    submitBtn.disabled = true;
    setStatus('Updating password…');
    try {
      const response = await fetch('/api/session/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: newPass })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not update password.');
      setStatus('Password updated. Entering studio…');
      enterStudio('#dashboard');
    } catch (err) {
      flickerLamp();
      setStatus(err.message || 'Could not update password.', true);
      submitting = false;
      submitBtn.disabled = false;
    }
    return;
  }

  // Standard signin / signup
  const isSignup = viewMode === 'signup';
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
    enterStudio('#dashboard');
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
          setView('signup');
          emailIn.focus();
        }
      });
    }
    if (tourBtn) tourBtn.hidden = true;
    tourBtn?.setAttribute('aria-expanded', 'true');
  } else {
    destroyPublicAbout?.();
    destroyPublicAbout = null;
    publicAbout.hidden = true;
    publicAbout.innerHTML = '';
    scene.hidden = false;
    if (tourBtn) tourBtn.hidden = false;
    if (tourLabel) tourLabel.textContent = '← Home';
    tourBtn?.setAttribute('aria-expanded', 'false');
  }
}

tourBtn?.addEventListener('click', () => setAboutTour(publicAbout?.hidden));

const welcomeOverlay = document.getElementById('welcome-overlay');
const welcomeCanvas = document.getElementById('welcome-lamp-canvas');
const welcomeStatusLine = document.getElementById('welcome-status-line');
const welcomeSkip = document.getElementById('welcome-skip');
const welcomeEnterHome = document.getElementById('welcome-enter-home');
const welcomeOpenSignin = document.getElementById('welcome-open-signin');
let destroyWelcome = null;

function dismissWelcome(target = 'home') {
  if (target === 'signin') setAboutTour(false);
  else setAboutTour(true);

  if (!welcomeOverlay || welcomeOverlay.hidden) return;
  welcomeOverlay.classList.add('is-leaving');
  setTimeout(() => {
    destroyWelcome?.();
    destroyWelcome = null;
    welcomeOverlay.hidden = true;
    welcomeOverlay.classList.remove('is-leaving');
    if (target === 'signin') {
      if (!lampOn) toggleLamp(false);
      emailIn.focus();
    }
  }, 440);
}

const phaseLabels = {
  standby: 'Ready in the atelier…',
  ignite: 'Warming the tungsten glow…',
  reach: 'A gentleman’s greeting…',
  bow: 'Welcome to Experiment Studio.',
  replace: 'At your service.',
  welcome: 'Ready whenever you are — step inside.'
};

const params = new URLSearchParams(location.search);
const startOnSignin = Boolean(queryError) || location.hash === '#signin' || location.hash === '#login' || location.hash === '#signup';
const skipIntroParam = params.get('skipIntro') === '1' || location.hash === '#about' || location.hash === '#home';

if (startOnSignin) {
  if (welcomeOverlay) welcomeOverlay.hidden = true;
  if (tourBtn) tourBtn.hidden = false;
  setAboutTour(false);
} else if (skipIntroParam) {
  if (welcomeOverlay) welcomeOverlay.hidden = true;
  setAboutTour(true);
} else if (welcomeOverlay && welcomeCanvas) {
  destroyWelcome = mountWelcomeLamp(welcomeCanvas, {
    onStageUpdate: phase => {
      if (welcomeStatusLine && phaseLabels[phase]) welcomeStatusLine.textContent = phaseLabels[phase];
      if (phase !== 'standby') welcomeOverlay.classList.add('is-lit');
      if (phase === 'welcome') welcomeOverlay.classList.add('is-ready');
    },
    onComplete: () => {
      welcomeOverlay.classList.add('is-lit', 'is-ready');
    }
  });
  welcomeSkip?.addEventListener('click', () => dismissWelcome('home'));
  welcomeEnterHome?.addEventListener('click', () => dismissWelcome('home'));
  welcomeOpenSignin?.addEventListener('click', () => dismissWelcome('signin'));
  window.addEventListener('keydown', e => {
    if (welcomeOverlay.hidden) return;
    if (e.key === 'Escape') dismissWelcome('home');
  });
} else {
  setAboutTour(true);
}
bindMagnets(document);
