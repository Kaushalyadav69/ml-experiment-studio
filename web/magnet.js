const DEFAULT_SPRING = { stiffness: 170, damping: 16, mass: 1 };

const smoothstep = (edge0, edge1, value) => {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

const registry = new Set();
const field = { pointer: null, owner: null };
let detach = null;
let arbitrateRaf = 0;
let rectsDirty = true;

const reach = (rect, pointer) => {
  const dx = pointer.x - (rect.left + rect.width / 2);
  const dy = pointer.y - (rect.top + rect.height / 2);
  const outside = Math.hypot(
    Math.max(0, Math.abs(dx) - rect.width / 2),
    Math.max(0, Math.abs(dy) - rect.height / 2)
  );
  return { dx, dy, outside };
};

const invalidateMagnetRects = () => {
  rectsDirty = true;
};

const arbitrate = () => {
  arbitrateRaf = 0;
  let winner = null;
  let nearest = Infinity;
  let closest = Infinity;
  const refreshRects = rectsDirty;
  rectsDirty = false;
  for (const entry of registry) {
    if (!entry.el.isConnected) {
      entry.destroy();
      continue;
    }
    const s = entry.settings;
    let near = null;
    if (field.pointer && !s.disabled && !entry.reduce) {
      if (refreshRects || !entry.rect) entry.rect = entry.el.getBoundingClientRect();
      near = reach(entry.rect, field.pointer);
      if (near.outside > s.padding) near = null;
    }
    if (!s.exclusive) {
      if (near || entry.active) entry.wake();
      continue;
    }
    if (!near) continue;
    const center = Math.hypot(near.dx, near.dy);
    if (near.outside < nearest || (near.outside === nearest && center < closest)) {
      winner = entry;
      nearest = near.outside;
      closest = center;
    }
  }
  const previous = field.owner;
  field.owner = winner;
  if (previous && previous !== winner) previous.wake();
  if (winner) winner.wake();
};

const scheduleArbitrate = () => {
  if (!arbitrateRaf) arbitrateRaf = requestAnimationFrame(arbitrate);
};

const attach = () => {
  const onPointerMove = event => {
    if (event.pointerType === 'touch') return;
    field.pointer = { x: event.clientX, y: event.clientY };
    scheduleArbitrate();
  };
  const onScrollOrResize = () => {
    rectsDirty = true;
    if (field.pointer) scheduleArbitrate();
  };
  const onLeave = () => {
    field.pointer = null;
    scheduleArbitrate();
  };
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('scroll', onScrollOrResize, { passive: true, capture: true });
  window.addEventListener('resize', onScrollOrResize, { passive: true });
  document.documentElement.addEventListener('pointerleave', onLeave);
  window.addEventListener('blur', onLeave);
  return () => {
    cancelAnimationFrame(arbitrateRaf);
    arbitrateRaf = 0;
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('scroll', onScrollOrResize, { capture: true });
    window.removeEventListener('resize', onScrollOrResize);
    document.documentElement.removeEventListener('pointerleave', onLeave);
    window.removeEventListener('blur', onLeave);
  };
};

export function attachMagnet(el, options = {}) {
  if (!el || el.dataset.magnetBound === '1') return () => {};
  el.dataset.magnetBound = '1';

  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const settings = {
    padding: Math.max(0, options.padding ?? 85),
    disabled: Boolean(options.disabled),
    strength: Math.max(0.1, options.magnetStrength ?? 2.4),
    maxOffset: options.maxOffset ?? 14,
    exclusive: options.exclusive ?? true,
    axis: options.axis ?? 'both',
    tilt: options.tilt ?? 0,
    scale: options.scale ?? 1.02,
    stiffness: Math.max(1, options.spring?.stiffness ?? DEFAULT_SPRING.stiffness),
    damping: Math.max(0, options.spring?.damping ?? DEFAULT_SPRING.damping),
    mass: Math.max(0.01, options.spring?.mass ?? DEFAULT_SPRING.mass)
  };

  const current = { x: 0, y: 0, tiltX: 0, tiltY: 0, scale: 1 };
  const velocity = { x: 0, y: 0, tiltX: 0, tiltY: 0, scale: 0 };
  let active = false;
  let raf = 0;
  let last = 0;

  const solve = (target, dt) => {
    let resting = true;
    for (const key of Object.keys(current)) {
      const force = settings.stiffness * (target[key] - current[key]) - settings.damping * velocity[key];
      velocity[key] += (force / settings.mass) * dt;
      current[key] += velocity[key] * dt;
      const epsilon = key === 'scale' ? 0.001 : 0.05;
      if (Math.abs(target[key] - current[key]) > epsilon || Math.abs(velocity[key]) > epsilon) resting = false;
    }
    return resting;
  };

  const measure = () => {
    const target = { x: 0, y: 0, tiltX: 0, tiltY: 0, scale: 1 };
    if (settings.disabled || reduce || !field.pointer) return { target, engaged: false };
    if (settings.exclusive && field.owner !== entry) return { target, engaged: false };
    const rect = (rectsDirty || !entry.rect) ? (entry.rect = el.getBoundingClientRect()) : entry.rect;
    const { dx, dy, outside } = reach(rect, field.pointer);
    if (outside > settings.padding) return { target, engaged: false };
    const pull = settings.padding > 0 ? 1 - smoothstep(settings.padding * 0.5, settings.padding, outside) : 1;
    let x = settings.axis === 'y' ? 0 : (dx / settings.strength) * pull;
    let y = settings.axis === 'x' ? 0 : (dy / settings.strength) * pull;
    if (settings.maxOffset !== undefined && settings.maxOffset !== null) {
      const length = Math.hypot(x, y);
      if (length > settings.maxOffset) {
        x *= settings.maxOffset / length;
        y *= settings.maxOffset / length;
      }
    }
    const nx = Math.max(-1, Math.min(1, dx / Math.max(rect.width / 2, 1)));
    const ny = Math.max(-1, Math.min(1, dy / Math.max(rect.height / 2, 1)));
    target.x = x;
    target.y = y;
    target.tiltX = -ny * settings.tilt * pull;
    target.tiltY = nx * settings.tilt * pull;
    target.scale = 1 + (settings.scale - 1) * pull;
    return { target, engaged: true };
  };

  const apply = () => {
    const { x, y, tiltX, tiltY, scale } = current;
    const turned = Math.abs(tiltX) > 0.01 || Math.abs(tiltY) > 0.01;
    el.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)${
      turned ? ` perspective(800px) rotateX(${tiltX.toFixed(2)}deg) rotateY(${tiltY.toFixed(2)}deg)` : ''
    }${Math.abs(scale - 1) > 0.0005 ? ` scale(${scale.toFixed(4)})` : ''}`;
  };

  const frame = now => {
    raf = 0;
    const dt = last ? Math.min((now - last) / 1000, 1 / 30) : 1 / 60;
    last = now;
    const { target, engaged } = measure();
    if (engaged !== active) {
      active = engaged;
      entry.active = engaged;
      if (engaged) el.setAttribute('data-magnet-active', '');
      else el.removeAttribute('data-magnet-active');
    }
    const steps = Math.ceil(dt / (1 / 120));
    let resting = true;
    for (let i = 0; i < steps; i++) resting = solve(target, dt / steps);
    if (resting) {
      for (const key of Object.keys(current)) {
        current[key] = target[key];
        velocity[key] = 0;
      }
      el.style.transform = '';
      last = 0;
      return;
    }
    apply();
    raf = requestAnimationFrame(frame);
  };

  function wake() {
    if (!raf) raf = requestAnimationFrame(frame);
  }

  function destroy() {
    cancelAnimationFrame(raf);
    registry.delete(entry);
    delete el.dataset.magnetBound;
    el.removeAttribute('data-magnet-active');
    if (field.owner === entry) field.owner = null;
    if (!registry.size && detach) {
      detach();
      detach = null;
    }
  }

  const entry = { el, settings, reduce, wake, destroy, active: false };
  registry.add(entry);
  if (!detach) detach = attach();
  return destroy;
}

export function bindMagnets(root = document) {
  const groups = [
    ['.banner .light, .banner .ghost-light', { padding: 95, magnetStrength: 2.3, maxOffset: 16, scale: 1.04 }],
    ['.cmd-trigger, .sign-out-button, .eclipse-toggle', { padding: 70, magnetStrength: 3, maxOffset: 10, scale: 1.03 }],
    ['.primary:not(.banner .primary)', { padding: 75, magnetStrength: 2.8, maxOffset: 12, scale: 1.03 }],
    ['.dashboard-project', { padding: 65, magnetStrength: 3.8, maxOffset: 10, tilt: 3, scale: 1.02 }],
    ['.stat', { padding: 55, magnetStrength: 5, maxOffset: 8, tilt: 4, scale: 1.02 }],
    ['.demo-card, .report-card', { padding: 50, magnetStrength: 5.5, maxOffset: 8, tilt: 3, scale: 1.015 }],
    ['.auth-submit, .google-btn', { padding: 85, magnetStrength: 2.6, maxOffset: 12, scale: 1.025 }]
  ];
  for (const [selector, opts] of groups) {
    root.querySelectorAll(selector).forEach(el => attachMagnet(el, opts));
  }
}

/* === Experiment Studio · 3D AI Product Home / About Experience === */
const HOME_CSS = `
.es-home {
  --h-bg: #070911;
  --h-surface: rgba(15, 19, 34, 0.78);
  --h-surface-solid: #0F1322;
  --h-ink: #F5F7FA;
  --h-muted: #9BA7C2;
  --h-violet: #7C5CFF;
  --h-violet-hover: #6744F5;
  --h-cyan: #22D3EE;
  --h-mint: #12B76A;
  --h-pink: #EC4899;
  --h-amber: #F59E0B;
  --h-border: rgba(148, 163, 184, 0.17);
  --h-ease: cubic-bezier(0.22, 1, 0.36, 1);
  position: relative;
  color: var(--h-ink);
  background: var(--h-bg);
  border-radius: 22px;
  border: 1px solid var(--h-border);
  padding: 0 0 60px;
  overflow-x: clip;
  box-shadow: 0 30px 80px rgba(2, 4, 12, 0.65);
  font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
}
.es-home::before {
  content: "";
  position: absolute;
  inset: -120px -60px auto;
  height: 760px;
  pointer-events: none;
  z-index: 0;
  background:
    radial-gradient(ellipse 48% 52% at 18% 18%, rgba(124, 92, 255, 0.24), transparent 68%),
    radial-gradient(ellipse 42% 46% at 82% 14%, rgba(34, 211, 238, 0.2), transparent 66%),
    radial-gradient(ellipse 40% 42% at 52% 44%, rgba(236, 72, 153, 0.13), transparent 70%);
  animation: es-aurora-shift 12s ease-in-out infinite alternate;
}
@keyframes es-aurora-shift {
  0% { transform: translate3d(0, 0, 0) scale(1); }
  50% { transform: translate3d(2%, 14px, 0) scale(1.04); }
  100% { transform: translate3d(-2%, -8px, 0) scale(1.01); }
}
@keyframes es-gradient-pan {
  0% { background-position: 0% 50%; }
  50% { background-position: 100% 50%; }
  100% { background-position: 0% 50%; }
}
@keyframes es-pulse-dot {
  0%, 100% { transform: scale(1); opacity: 0.9; }
  50% { transform: scale(1.45); opacity: 1; }
}
@keyframes es-border-glow {
  0% { border-color: rgba(124, 92, 255, 0.52); box-shadow: 0 18px 42px rgba(124, 92, 255, 0.22); }
  33% { border-color: rgba(34, 211, 238, 0.58); box-shadow: 0 18px 42px rgba(34, 211, 238, 0.22); }
  66% { border-color: rgba(236, 72, 153, 0.52); box-shadow: 0 18px 42px rgba(236, 72, 153, 0.18); }
  100% { border-color: rgba(124, 92, 255, 0.52); box-shadow: 0 18px 42px rgba(124, 92, 255, 0.22); }
}
.es-home *, .es-home *::before, .es-home *::after { box-sizing: border-box; }
.es-home h1, .es-home h2, .es-home h3, .es-home h4, .es-home p { margin-top: 0; }

.es-bg-neural-wrap {
  position: sticky;
  top: 0;
  height: 0;
  overflow: visible;
  pointer-events: none;
  z-index: 0;
}
.es-bg-neural {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100vh;
  pointer-events: none;
  opacity: 0.55;
}
.es-hero, .es-wrap { position: relative; z-index: 2; }

/* Sticky Section Nav & Sliding Spring Pill */
.es-home-bar {
  position: sticky;
  top: 0;
  z-index: 24;
  width: 100%;
  max-width: 100%;
  margin: 0 auto;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 12px clamp(18px, 3vw, 36px);
  background: rgba(7, 9, 17, 0.88);
  backdrop-filter: blur(20px) saturate(175%);
  -webkit-backdrop-filter: blur(20px) saturate(175%);
  border: 1px solid transparent;
  border-bottom-color: var(--h-border);
  border-radius: 22px 22px 0 0;
  box-shadow: 0 10px 28px rgba(2, 6, 18, 0.28);
  transition:
    max-width 0.44s cubic-bezier(0.22, 1, 0.36, 1),
    width 0.44s cubic-bezier(0.22, 1, 0.36, 1),
    top 0.42s cubic-bezier(0.22, 1, 0.36, 1),
    padding 0.4s cubic-bezier(0.22, 1, 0.36, 1),
    border-radius 0.42s cubic-bezier(0.22, 1, 0.36, 1),
    background 0.34s ease,
    border-color 0.34s ease,
    box-shadow 0.42s ease;
}
.es-home-bar::before {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.36s ease;
  background:
    radial-gradient(64% 110% at 50% 0%, rgba(255, 248, 228, 0.24), transparent 68%),
    linear-gradient(90deg, transparent 8%, rgba(255, 250, 238, 0.42) 50%, transparent 92%) top / 100% 1px no-repeat;
}
.es-home-bar > * {
  position: relative;
  z-index: 1;
}
.es-home-bar.is-scrolled {
  top: 14px;
  max-width: 920px;
  width: calc(100% - 28px);
  padding: 7px 10px 7px 18px;
  border-radius: 999px;
}
.es-home-bar.is-scrolled::before {
  opacity: 1;
}
.es-home-brand {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  font-size: 14px;
  font-weight: 700;
  color: var(--h-ink);
  white-space: nowrap;
}
.es-home-brand i {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: linear-gradient(135deg, var(--h-violet), var(--h-cyan), var(--h-pink));
  background-size: 200% 200%;
  animation: es-gradient-pan 4s ease infinite, es-pulse-dot 2.4s ease-in-out infinite;
  box-shadow: 0 0 14px rgba(34, 211, 238, 0.72);
}
.es-home-nav {
  position: relative;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid rgba(148, 163, 184, 0.12);
  overflow-x: auto;
  scrollbar-width: none;
}
.es-home-nav::-webkit-scrollbar { display: none; }
.es-nav-pill {
  position: absolute;
  top: 4px;
  left: 0;
  height: calc(100% - 8px);
  border-radius: 999px;
  background: linear-gradient(120deg, rgba(99, 102, 241, 0.34), rgba(34, 211, 238, 0.24));
  border: 1px solid rgba(34, 211, 238, 0.52);
  box-shadow: 0 6px 20px rgba(34, 211, 238, 0.24), inset 0 1px 0 rgba(255, 255, 255, 0.2);
  pointer-events: none;
  z-index: 0;
  opacity: 0;
  transform: translate3d(0, 0, 0);
  transition: transform 0.36s cubic-bezier(0.34, 1.56, 0.64, 1), width 0.32s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease;
}
.es-home-nav button {
  position: relative;
  z-index: 1;
  border: 1px solid transparent;
  background: transparent;
  color: var(--h-muted);
  font: inherit;
  font-size: 12.5px;
  font-weight: 560;
  padding: 7px 14px;
  border-radius: 999px;
  white-space: nowrap;
  cursor: pointer;
  transition: color 0.2s ease, transform 0.24s cubic-bezier(0.34, 1.56, 0.64, 1), text-shadow 0.2s ease;
}
.es-home-nav button::after {
  content: "";
  position: absolute;
  left: 22%;
  right: 22%;
  bottom: 3px;
  height: 2px;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--h-violet), var(--h-cyan));
  transform: scaleX(0);
  opacity: 0;
  transition: transform 0.24s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease;
}
.es-home-nav button:hover {
  color: var(--h-ink);
  transform: translateY(-2px) scale(1.04);
}
.es-home-nav button:hover::after {
  transform: scaleX(0.8);
  opacity: 0.75;
}
.es-home-nav button.is-active {
  color: #FFFFFF;
  font-weight: 650;
  text-shadow: 0 0 12px rgba(34, 211, 238, 0.45);
}
.es-home-nav button.is-active::after {
  transform: scaleX(1);
  opacity: 1;
}
.es-home-nav button:active {
  transform: scale(0.95) !important;
}
.es-home-progress {
  position: absolute;
  left: 0;
  right: 0;
  bottom: -1px;
  height: 3px;
  background: rgba(148, 163, 184, 0.12);
  overflow: hidden;
  pointer-events: none;
  transition: opacity 0.25s ease;
}
.es-home-bar.is-scrolled .es-home-progress {
  opacity: 0;
}
.es-home-progress-fill {
  width: 100%;
  height: 100%;
  background: linear-gradient(90deg, var(--h-violet), var(--h-cyan), var(--h-mint), var(--h-pink), var(--h-violet));
  background-size: 220% 100%;
  animation: es-gradient-pan 5s linear infinite;
  transform-origin: left center;
  transform: scaleX(0);
}

.es-wrap {
  max-width: 1320px;
  margin: 0 auto;
  padding: 0 clamp(18px, 3vw, 38px);
}
.es-section {
  padding-top: clamp(48px, 6vw, 78px);
  scroll-margin-top: 144px;
}
.es-kicker {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 5px 12px;
  border-radius: 999px;
  background: linear-gradient(120deg, rgba(124, 92, 255, 0.16), rgba(34, 211, 238, 0.12), rgba(236, 72, 153, 0.12));
  background-size: 200% 200%;
  animation: es-gradient-pan 6s ease infinite;
  border: 1px solid rgba(124, 92, 255, 0.36);
  color: #D6CEFF;
  font-size: 11px;
  font-weight: 650;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  margin-bottom: 14px;
}
.es-kicker i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--h-cyan);
  box-shadow: 0 0 10px var(--h-cyan);
  animation: es-pulse-dot 2s ease-in-out infinite;
}
.es-section-head {
  max-width: 760px;
  margin-bottom: 26px;
}
.es-section-head h2 {
  font-size: clamp(24px, 3vw, 36px);
  font-weight: 700;
  letter-spacing: -0.025em;
  line-height: 1.18;
  color: var(--h-ink);
  margin-bottom: 10px;
}
.es-section-head p {
  color: var(--h-muted);
  font-size: 15px;
  line-height: 1.65;
  margin: 0;
}
.es-example-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 650;
  letter-spacing: 0.03em;
  text-transform: uppercase;
  color: var(--h-cyan);
  background: rgba(34, 211, 238, 0.12);
  border: 1px solid rgba(34, 211, 238, 0.3);
}

/* Buttons */
.es-btn-row { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.es-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 42px;
  padding: 0 18px;
  border-radius: 10px;
  border: 1px solid transparent;
  font: inherit;
  font-size: 13.5px;
  font-weight: 650;
  cursor: pointer;
  white-space: nowrap;
  transition: transform 0.18s var(--h-ease), background-color 0.18s ease, border-color 0.18s ease, box-shadow 0.2s ease;
}
.es-btn:active { transform: scale(0.97); }
.es-btn-sm { height: 32px; padding: 0 12px; font-size: 12px; border-radius: 8px; }
.es-btn-primary {
  background: linear-gradient(120deg, var(--h-violet), #5B42F3, #0EA5E9, var(--h-violet));
  background-size: 220% 220%;
  animation: es-gradient-pan 6s ease infinite;
  color: #FFFFFF;
  box-shadow: 0 8px 26px rgba(124, 92, 255, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.26);
}
.es-btn-primary:hover {
  transform: translateY(-2px);
  box-shadow: 0 14px 34px rgba(34, 211, 238, 0.36);
}
.es-btn-ghost {
  background: rgba(255, 255, 255, 0.05);
  color: var(--h-ink);
  border-color: var(--h-border);
}
.es-btn-ghost:hover {
  background: rgba(34, 211, 238, 0.12);
  border-color: rgba(34, 211, 238, 0.48);
  transform: translateY(-1px);
}
.es-btn-auto {
  background: rgba(18, 183, 106, 0.12);
  color: #6EE7B7;
  border-color: rgba(18, 183, 106, 0.38);
}
.es-btn-auto[aria-pressed="false"] {
  background: rgba(148, 163, 184, 0.1);
  color: var(--h-muted);
  border-color: var(--h-border);
}
.es-btn:focus-visible, .es-home button:focus-visible, .es-home input:focus-visible {
  outline: 2px solid var(--h-cyan);
  outline-offset: 2px;
}

/* 1. Big Hero + Volumetric 3D Neural Hologram Stage */
.es-hero {
  display: grid;
  grid-template-columns: minmax(0, 0.84fr) minmax(0, 1.36fr);
  gap: clamp(22px, 3.2vw, 40px);
  align-items: center;
  padding: clamp(24px, 3.4vw, 44px) clamp(18px, 3vw, 38px) 18px;
  max-width: 1320px;
  margin: 0 auto;
}
.es-hero h1 {
  font-size: clamp(32px, 3.8vw, 50px);
  font-weight: 780;
  line-height: 1.06;
  letter-spacing: -0.032em;
  color: var(--h-ink);
  margin: 0 0 16px;
}
.es-hero h1 span {
  background: linear-gradient(108deg, var(--h-ink) 8%, #818CF8 50%, var(--h-cyan) 96%);
  background-size: 200% 200%;
  animation: es-gradient-pan 7s ease infinite;
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
}
.es-hero-sub {
  font-size: 15.5px;
  line-height: 1.65;
  color: var(--h-muted);
  max-width: 490px;
  margin: 0 0 22px;
}
.es-hero-notes {
  display: flex;
  flex-wrap: wrap;
  gap: 12px 18px;
  margin-top: 20px;
  font-size: 12.5px;
  color: var(--h-muted);
}
.es-hero-notes span { display: inline-flex; align-items: center; gap: 7px; }
.es-hero-notes i { width: 7px; height: 7px; border-radius: 50%; background: var(--h-mint); box-shadow: 0 0 8px var(--h-mint); }

.es-nn-stage {
  position: relative;
  border-radius: 24px;
  background:
    radial-gradient(circle at 50% 44%, rgba(124, 92, 255, 0.25), rgba(34, 211, 238, 0.08) 44%, rgba(7, 9, 17, 0.96) 76%);
  border: 1px solid rgba(124, 92, 255, 0.42);
  animation: es-border-glow 8s ease-in-out infinite;
  min-height: 540px;
  overflow: hidden;
  perspective: 1200px;
  contain: layout style paint;
}
.es-nn-canvas {
  width: 100%;
  height: 540px;
  display: block;
  cursor: grab;
}
.es-nn-canvas:active { cursor: grabbing; }
.es-nn-top-hud {
  position: absolute;
  top: 14px;
  left: 14px;
  right: 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  pointer-events: none;
}
.es-nn-top-hud > * { pointer-events: auto; }
.es-nn-float {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 8px 13px;
  border-radius: 12px;
  background: rgba(11, 14, 26, 0.84);
  border: 1px solid rgba(34, 211, 238, 0.34);
  backdrop-filter: blur(12px);
  font-size: 11px;
  color: var(--h-ink);
  box-shadow: 0 12px 26px rgba(2, 4, 10, 0.5);
  transition: transform 0.2s ease-out;
  font-variant-numeric: tabular-nums;
}
.es-nn-float div small { display: block; color: var(--h-cyan); font-size: 9.5px; font-weight: 700; letter-spacing: 0.05em; }
.es-nn-float div strong { font-size: 13px; }
.es-nn-hud {
  position: absolute;
  left: 14px;
  right: 14px;
  bottom: 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  pointer-events: none;
  font-size: 11px;
  color: var(--h-muted);
}
.es-nn-hud > * { pointer-events: auto; }
.es-nn-pill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 5px 11px;
  border-radius: 999px;
  background: rgba(7, 9, 17, 0.84);
  border: 1px solid var(--h-border);
  backdrop-filter: blur(10px);
}
.es-nn-pill i {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--h-cyan);
  box-shadow: 0 0 8px var(--h-cyan);
  animation: es-pulse-dot 1.8s ease-in-out infinite;
}

/* Cards with Chromatic Cursor Glow */
.es-grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px; }
.es-card {
  position: relative;
  overflow: hidden;
  background: var(--h-surface);
  border: 1px solid var(--h-border);
  border-radius: 18px;
  padding: 24px;
  contain: layout style paint;
  box-shadow: 0 16px 38px rgba(4, 6, 14, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.06);
  transition: transform 0.28s var(--h-ease), border-color 0.24s ease, box-shadow 0.28s ease;
}
.es-card::before {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
  opacity: 0;
  background: radial-gradient(360px circle at var(--gx, 50%) var(--gy, 50%), rgba(34, 211, 238, 0.14), rgba(124, 92, 255, 0.07) 42%, transparent 72%);
  transition: opacity 0.25s ease;
}
.es-card:hover::before { opacity: 1; }
.es-card:hover {
  border-color: rgba(34, 211, 238, 0.36);
  transform: translateY(-3px);
  box-shadow: 0 22px 46px rgba(10, 14, 32, 0.54), 0 0 24px rgba(124, 92, 255, 0.12);
}
.es-card > * { position: relative; z-index: 1; }
.es-card h3 { font-size: 17px; font-weight: 650; color: var(--h-ink); margin-bottom: 8px; }
.es-card p { font-size: 14px; line-height: 1.62; color: var(--h-muted); margin: 0; }

.es-example-banner {
  margin-top: 18px;
  background: linear-gradient(125deg, rgba(124, 92, 255, 0.16), rgba(34, 211, 238, 0.09) 45%, rgba(236, 72, 153, 0.1) 80%, rgba(15, 19, 34, 0.96));
  background-size: 200% 200%;
  animation: es-gradient-pan 9s ease infinite;
  border: 1px solid rgba(124, 92, 255, 0.34);
  border-radius: 18px;
  padding: 24px;
  display: grid;
  grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr);
  gap: 20px;
  align-items: center;
}
.es-example-runs { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.es-mini-run {
  background: rgba(7, 9, 17, 0.8);
  border: 1px solid var(--h-border);
  border-radius: 12px;
  padding: 14px;
  transition: transform 0.25s var(--h-ease), border-color 0.25s ease;
}
.es-mini-run:hover { transform: translateY(-2px); }
.es-mini-run.is-winner {
  border-color: rgba(34, 211, 238, 0.56);
  animation: es-border-glow 6s ease-in-out infinite;
}
.es-mini-run small { display: block; font-size: 11px; color: var(--h-muted); margin-bottom: 4px; }
.es-mini-run strong { display: block; font-size: 14px; color: var(--h-ink); margin-bottom: 8px; }
.es-mini-metric { font-size: 21px; font-weight: 700; color: var(--h-cyan); font-variant-numeric: tabular-nums; }

/* Automated 3D Neural Conduit Pipeline */
.es-flow-bus {
  width: 100%;
  height: 44px;
  display: block;
  margin-bottom: -6px;
}
.es-bus-wire {
  fill: none;
  stroke: rgba(148, 163, 184, 0.16);
  stroke-width: 2;
}
.es-bus-flow {
  fill: none;
  stroke-width: 2.6;
  stroke-linecap: round;
  stroke-dasharray: 28 160;
  animation: es-wire-run 2.4s linear infinite;
}
@keyframes es-wire-run {
  from { stroke-dashoffset: 188; }
  to { stroke-dashoffset: 0; }
}
.es-flow {
  position: relative;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px;
  perspective: 1100px;
}
.es-flow-step {
  position: relative;
  text-align: left;
  background: var(--h-surface);
  border: 1px solid var(--h-border);
  border-radius: 16px;
  padding: 20px;
  color: var(--h-ink);
  cursor: pointer;
  transform-style: preserve-3d;
  contain: layout style;
  transition: transform 0.34s var(--h-ease), border-color 0.24s ease, box-shadow 0.34s ease, background 0.34s ease;
}
.es-flow-step:hover, .es-flow-step.is-active {
  transform: translateY(-7px) rotateX(6deg) rotateY(-3deg) scale(1.015);
  border-color: var(--h-cyan);
}
.es-flow-step.is-active {
  background: linear-gradient(150deg, rgba(124, 92, 255, 0.24), rgba(34, 211, 238, 0.12) 55%, rgba(15, 19, 34, 0.96));
  animation: es-border-glow 5s ease-in-out infinite;
}
.es-flow-num {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border-radius: 8px;
  background: rgba(124, 92, 255, 0.22);
  color: #C4B5FD;
  font-size: 12px;
  font-weight: 700;
  margin-bottom: 12px;
  transform: translateZ(16px);
  transition: background-color 0.24s ease, color 0.24s ease, box-shadow 0.24s ease;
}
.es-flow-step.is-active .es-flow-num {
  background: linear-gradient(135deg, var(--h-cyan), var(--h-mint));
  color: #070911;
  box-shadow: 0 0 18px rgba(34, 211, 238, 0.65);
}
.es-flow-step h3 { font-size: 15px; margin-bottom: 6px; transform: translateZ(12px); }
.es-flow-step p { font-size: 13px; color: var(--h-muted); line-height: 1.5; margin: 0; }
.es-flow-stream {
  margin-top: 16px;
  padding: 15px 18px;
  border-radius: 14px;
  background: var(--h-surface-solid);
  border: 1px solid var(--h-border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}
.es-flow-track {
  position: relative;
  flex: 1;
  min-width: 220px;
  height: 5px;
  border-radius: 999px;
  background: rgba(148, 163, 184, 0.16);
  overflow: hidden;
}
.es-flow-packet {
  position: absolute;
  top: 0;
  left: -25%;
  width: 30%;
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, transparent, var(--h-violet), var(--h-cyan), var(--h-pink), transparent);
  animation: es-stream 2.1s linear infinite;
}
@keyframes es-stream { from { transform: translateX(0); } to { transform: translateX(460%); } }

/* Interactive 3D ML Visualizations */
.es-viz-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px; }
.es-viz-wide { grid-column: 1 / -1; }
.es-viz-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 16px; flex-wrap: wrap; }
.es-viz-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }

/* 3D Parallax Run Cards */
.es-3d-cards {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px;
  perspective: 1100px;
}
.es-3d-card {
  position: relative;
  background: linear-gradient(155deg, rgba(22, 27, 46, 0.92), rgba(10, 13, 24, 0.96));
  border: 1px solid var(--h-border);
  border-radius: 16px;
  padding: 18px;
  cursor: pointer;
  transform-style: preserve-3d;
  contain: layout style;
  transition: transform 0.2s ease-out, border-color 0.25s ease, box-shadow 0.25s ease;
}
.es-3d-card::after {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
  opacity: 0;
  background: radial-gradient(280px circle at var(--gx, 50%) var(--gy, 50%), rgba(34, 211, 238, 0.22), rgba(236, 72, 153, 0.1) 50%, transparent 72%);
  transition: opacity 0.2s ease;
}
.es-3d-card:hover::after { opacity: 1; }
.es-3d-card.is-selected {
  animation: es-border-glow 5s ease-in-out infinite;
  transform: translateY(-4px);
}
.es-3d-layer-pop { transform: translateZ(24px); }
.es-3d-card h4 { font-size: 14.5px; color: var(--h-ink); margin: 10px 0 4px; transform: translateZ(16px); }
.es-3d-card p { font-size: 12.5px; color: var(--h-muted); margin: 0 0 10px; }
.es-mini-spark { width: 100%; height: 36px; margin: 4px 0 10px; display: block; }
.es-spark-anim {
  stroke-dasharray: 160;
  stroke-dashoffset: 0;
  animation: es-spark-flow 3s ease-in-out infinite;
}
@keyframes es-spark-flow {
  0% { stroke-dashoffset: 160; }
  55%, 100% { stroke-dashoffset: 0; }
}
.es-chip-row { display: flex; flex-wrap: wrap; gap: 6px; }
.es-chip {
  font-size: 11px;
  padding: 3px 8px;
  border-radius: 999px;
  background: rgba(124, 92, 255, 0.16);
  color: #C4B5FD;
  border: 1px solid rgba(124, 92, 255, 0.28);
}
.es-3d-detail {
  margin-top: 14px;
  padding: 12px 15px;
  border-radius: 10px;
  background: linear-gradient(90deg, rgba(124, 92, 255, 0.12), rgba(34, 211, 238, 0.08));
  border: 1px solid rgba(34, 211, 238, 0.28);
  font-size: 13px;
  color: var(--h-ink);
}

/* 3D Graphs Dual & Training Ribbon */
.es-3d-graphs-split {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.12fr);
  gap: 18px;
  align-items: stretch;
}
.es-canvas-box {
  position: relative;
  border-radius: 16px;
  background: radial-gradient(circle at 50% 38%, rgba(124, 92, 255, 0.16), rgba(7, 9, 17, 0.95) 78%);
  border: 1px solid var(--h-border);
  overflow: hidden;
  padding: 12px 12px 38px;
  contain: layout style paint;
}
.es-3d-bars, .es-3d-surface, .es-3d-scatter {
  width: 100%;
  height: 290px;
  display: block;
}
.es-3d-training {
  width: 100%;
  height: 300px;
  display: block;
}
.es-canvas-tip {
  position: absolute;
  left: 12px;
  right: 12px;
  bottom: 10px;
  font-size: 12px;
  color: var(--h-cyan);
  background: rgba(7, 9, 17, 0.88);
  border: 1px solid rgba(34, 211, 238, 0.28);
  border-radius: 8px;
  padding: 6px 10px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.es-seg {
  display: inline-flex;
  padding: 3px;
  border-radius: 9px;
  background: rgba(7, 9, 17, 0.88);
  border: 1px solid var(--h-border);
  gap: 4px;
}
.es-seg button {
  border: 0;
  background: transparent;
  color: var(--h-muted);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  padding: 5px 10px;
  border-radius: 6px;
  cursor: pointer;
  transition: background-color 0.16s ease, color 0.16s ease;
}
.es-seg button[aria-pressed="true"] {
  background: linear-gradient(120deg, var(--h-violet), #0EA5E9);
  color: #FFFFFF;
}

/* AI Documentation 3D Sheet + Scan Beam */
.es-doc-stage { perspective: 1000px; }
.es-doc-box {
  position: relative;
  overflow: hidden;
  background: linear-gradient(155deg, rgba(17, 21, 36, 0.94), rgba(7, 9, 17, 0.97));
  border: 1px solid rgba(124, 92, 255, 0.34);
  border-radius: 14px;
  padding: 18px;
  font-size: 13px;
  line-height: 1.58;
  color: var(--h-muted);
  transform: rotateY(-4deg) rotateX(2.5deg);
  box-shadow: 0 18px 40px rgba(3, 5, 14, 0.54);
  transition: transform 0.35s var(--h-ease), border-color 0.24s ease, box-shadow 0.35s ease;
}
.es-doc-box::after {
  content: "";
  position: absolute;
  top: -100%;
  left: 0;
  right: 0;
  height: 60%;
  background: linear-gradient(180deg, transparent, rgba(34, 211, 238, 0.14), transparent);
  pointer-events: none;
  opacity: 0;
}
.es-doc-box.is-scanning::after {
  opacity: 1;
  animation: es-doc-scan 1s ease-out;
}
@keyframes es-doc-scan { from { top: -60%; } to { top: 120%; } }
.es-doc-stage:hover .es-doc-box {
  transform: rotateY(0deg) rotateX(0deg) translateY(-2px);
  border-color: var(--h-cyan);
  box-shadow: 0 22px 48px rgba(34, 211, 238, 0.16);
}
.es-doc-box pre {
  margin: 0;
  white-space: pre-wrap;
  font-family: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  color: #C4B5FD;
}
.es-doc-box h4 { font-size: 14px; color: var(--h-ink); margin: 0 0 6px; }
.es-doc-box ul { margin: 8px 0 0; padding-left: 18px; }

/* Project Stack Explorer */
.es-proj-tabs { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
.es-proj-tabs button {
  border: 1px solid var(--h-border);
  background: rgba(7, 9, 17, 0.78);
  color: var(--h-muted);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  padding: 6px 11px;
  border-radius: 8px;
  cursor: pointer;
  transition: border-color 0.16s ease, color 0.16s ease, transform 0.14s ease;
}
.es-proj-tabs button:hover { transform: translateY(-1px); color: var(--h-ink); }
.es-proj-tabs button.is-active {
  background: rgba(34, 211, 238, 0.15);
  border-color: var(--h-cyan);
  color: var(--h-ink);
}
.es-proj-stack { display: grid; gap: 9px; }
.es-proj-row {
  position: relative;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 11px 13px 15px;
  border-radius: 11px;
  background: rgba(7, 9, 17, 0.8);
  border: 1px solid var(--h-border);
  font-size: 13px;
  transition: transform 0.2s var(--h-ease), border-color 0.2s ease;
}
.es-proj-row:hover { transform: translateX(4px); border-color: rgba(34, 211, 238, 0.44); }
.es-proj-row strong { color: var(--h-ink); display: block; }
.es-proj-row small { color: var(--h-muted); font-size: 11.5px; }
.es-proj-score { color: var(--h-cyan); font-weight: 650; font-variant-numeric: tabular-nums; white-space: nowrap; }
.es-proj-meter {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 3px;
  background: rgba(148, 163, 184, 0.12);
}
.es-proj-meter i {
  display: block;
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--h-violet), var(--h-cyan), var(--h-mint));
  background-size: 200% 100%;
  animation: es-gradient-pan 4s linear infinite;
  transition: width 0.55s var(--h-ease);
}

/* Metrics Simulator + 3D Scatter Boundary */
.es-metrics-split {
  display: grid;
  grid-template-columns: minmax(0, 0.92fr) minmax(0, 1.08fr);
  gap: 18px;
  align-items: center;
}
.es-metrics-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.es-metric-box {
  background: rgba(7, 9, 17, 0.82);
  border: 1px solid var(--h-border);
  border-radius: 12px;
  padding: 14px;
}
.es-metric-box strong {
  display: block;
  font-size: 24px;
  color: var(--h-ink);
  margin: 4px 0;
  font-variant-numeric: tabular-nums;
}
.es-slider-row { display: flex; align-items: center; gap: 12px; margin-top: 14px; font-size: 12.5px; color: var(--h-muted); }
.es-slider-row input[type="range"] { flex: 1; accent-color: var(--h-cyan); margin: 0; padding: 0; border: 0; background: transparent; }

.es-grid-4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; }
.es-grid-3 { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }
.es-cta-card {
  background:
    radial-gradient(ellipse 60% 80% at 85% 20%, rgba(34, 211, 238, 0.2), transparent 60%),
    linear-gradient(125deg, rgba(124, 92, 255, 0.24), rgba(236, 72, 153, 0.12) 55%, rgba(15, 19, 34, 0.96));
  background-size: 200% 200%;
  animation: es-gradient-pan 9s ease infinite;
  border: 1px solid rgba(124, 92, 255, 0.42);
  border-radius: 20px;
  padding: clamp(26px, 3.6vw, 40px);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 24px;
  flex-wrap: wrap;
}
.es-cta-card h2 { font-size: clamp(22px, 2.5vw, 30px); color: var(--h-ink); margin: 0 0 8px; }
.es-cta-card p { color: var(--h-muted); font-size: 14.5px; max-width: 540px; margin: 0; line-height: 1.6; }

.es-reveal {
  opacity: 0;
  transform: translate3d(0, 22px, 0) scale(0.985);
  transition: opacity 0.6s var(--h-ease), transform 0.6s var(--h-ease);
}
.es-reveal.is-in { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }

/* Unified Light Mode Synchronization */
:root[data-theme="light"] .es-home {
  --h-bg: #F4F7FB;
  --h-surface: rgba(255, 255, 255, 0.90);
  --h-surface-solid: #FFFFFF;
  --h-ink: #0F172A;
  --h-muted: #475569;
  --h-violet: #4F46E5;
  --h-violet-hover: #4338CA;
  --h-cyan: #0EA5E9;
  --h-mint: #10B981;
  --h-border: rgba(15, 23, 42, 0.10);
  box-shadow: 0 20px 54px rgba(15, 23, 42, 0.08);
}
:root[data-theme="light"] .es-home::before {
  background:
    radial-gradient(ellipse 48% 52% at 18% 18%, rgba(79, 70, 229, 0.10), transparent 68%),
    radial-gradient(ellipse 42% 46% at 82% 14%, rgba(14, 165, 233, 0.09), transparent 66%);
}
:root[data-theme="light"] .es-home-bar {
  background: rgba(244, 247, 251, 0.90);
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.06);
}
:root[data-theme="light"] .es-home-nav {
  background: rgba(15, 23, 42, 0.04);
  border-color: rgba(15, 23, 42, 0.08);
}
:root[data-theme="light"] .es-nav-pill {
  background: linear-gradient(120deg, rgba(79, 70, 229, 0.16), rgba(14, 165, 233, 0.14));
  border-color: rgba(79, 70, 229, 0.36);
  box-shadow: 0 4px 14px rgba(79, 70, 229, 0.14);
}
:root[data-theme="light"] .es-home-nav button.is-active {
  color: #3730A3;
  text-shadow: none;
}
:root[data-theme="light"] .es-kicker {
  color: #4338CA;
  background: rgba(79, 70, 229, 0.08);
  border-color: rgba(79, 70, 229, 0.22);
}
:root[data-theme="light"] .es-example-badge {
  color: #0284C7;
  background: rgba(14, 165, 233, 0.10);
  border-color: rgba(14, 165, 233, 0.24);
}
:root[data-theme="light"] .es-btn-ghost {
  background: rgba(15, 23, 42, 0.04);
  color: #0F172A;
}
:root[data-theme="light"] .es-btn-auto {
  color: #047857;
  background: rgba(16, 185, 129, 0.12);
}
:root[data-theme="light"] .es-card,
:root[data-theme="light"] .es-flow-step {
  box-shadow: 0 8px 26px rgba(15, 23, 42, 0.055), inset 0 1px 0 rgba(255, 255, 255, 0.95);
}
:root[data-theme="light"] .es-3d-card {
  background: linear-gradient(155deg, #FFFFFF, #F1F5F9);
}
:root[data-theme="light"] .es-chip {
  background: rgba(79, 70, 229, 0.08);
  color: #4338CA;
  border-color: rgba(79, 70, 229, 0.20);
}
:root[data-theme="light"] .es-example-banner {
  background: linear-gradient(125deg, rgba(79, 70, 229, 0.08), rgba(14, 165, 233, 0.06) 55%, #FFFFFF);
}
:root[data-theme="light"] .es-mini-run,
:root[data-theme="light"] .es-metric-box,
:root[data-theme="light"] .es-proj-row,
:root[data-theme="light"] .es-proj-tabs button {
  background: #F8FAFC;
}
:root[data-theme="light"] .es-flow-step.is-active {
  background: linear-gradient(150deg, rgba(79, 70, 229, 0.10), rgba(14, 165, 233, 0.08) 55%, #FFFFFF);
}
:root[data-theme="light"] .es-flow-num {
  background: rgba(79, 70, 229, 0.12);
  color: #4338CA;
}
:root[data-theme="light"] .es-doc-box {
  background: linear-gradient(155deg, #FFFFFF, #F8FAFC);
}
:root[data-theme="light"] .es-doc-box pre { color: #3730A3; }
:root[data-theme="light"] .es-cta-card {
  background: linear-gradient(125deg, rgba(79, 70, 229, 0.10), rgba(14, 165, 233, 0.08) 55%, #FFFFFF);
}
:root[data-theme="light"] .es-nn-hud,
:root[data-theme="light"] .es-nn-pill,
:root[data-theme="light"] .es-nn-float {
  color: #F1F5F9;
}
:root[data-theme="light"] .es-canvas-box .es-seg { background: rgba(7, 9, 17, 0.88); }

@media (max-width: 1020px) {
  .es-hero, .es-example-banner, .es-viz-grid, .es-grid-2, .es-3d-graphs-split, .es-metrics-split { grid-template-columns: 1fr; }
  .es-nn-stage { min-height: 440px; }
  .es-nn-canvas { height: 440px; }
  .es-flow, .es-grid-4 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .es-3d-cards, .es-grid-3 { grid-template-columns: 1fr; }
  .es-flow-bus { display: none; }
}
@media (max-width: 600px) {
  .es-home-nav { display: none; }
  .es-home-bar.is-scrolled { top: 10px; width: calc(100% - 16px); padding: 7px 12px; }
  .es-flow, .es-grid-4, .es-example-runs, .es-metrics-grid { grid-template-columns: 1fr; }
  .es-nn-stage { min-height: 340px; }
  .es-nn-canvas { height: 340px; }
  .es-nn-float { display: none; }
}
@media (prefers-reduced-motion: reduce) {
  .es-home::before, .es-home-brand i, .es-home-progress-fill, .es-kicker, .es-kicker i, .es-btn-primary,
  .es-hero h1 span, .es-nn-stage, .es-nn-pill i, .es-example-banner, .es-mini-run.is-winner, .es-flow-step.is-active,
  .es-flow-packet, .es-bus-flow, .es-3d-card.is-selected, .es-spark-anim, .es-proj-meter i, .es-cta-card {
    animation: none !important;
  }
  .es-home-bar, .es-home-bar::before { transition: none !important; }
  .es-reveal { opacity: 1 !important; transform: none !important; transition: none !important; }
  .es-3d-card, .es-btn, .es-flow-step, .es-doc-box, .es-proj-row { transition: none !important; }
  .es-doc-stage .es-doc-box { transform: none !important; }
  .es-bg-neural { display: none; }
}

/* === Atelier Obsidian & Warm Brass Synchronization === */
.es-home {
  --h-bg: #080706;
  --h-surface: rgba(18, 17, 16, 0.9);
  --h-surface-solid: #121110;
  --h-ink: #F2EFE9;
  --h-muted: rgba(242, 239, 233, 0.62);
  --h-violet: #E5A94C;
  --h-violet-hover: #ECA844;
  --h-cyan: #F2D79C;
  --h-mint: #6BC49C;
  --h-pink: #C4721C;
  --h-amber: #F2B24C;
  --h-border: rgba(255, 248, 236, 0.10);
  box-shadow: 0 28px 72px rgba(0, 0, 0, 0.72);
}
.es-home::before {
  background:
    radial-gradient(ellipse 46% 50% at 24% 18%, rgba(242, 178, 76, 0.16), transparent 68%),
    radial-gradient(ellipse 40% 44% at 78% 14%, rgba(196, 114, 28, 0.13), transparent 66%);
  animation: none;
}
.es-home-bar {
  background: rgba(10, 9, 8, 0.90);
  border-color: transparent;
  border-bottom-color: rgba(255, 248, 236, 0.08);
  box-shadow: 0 10px 26px rgba(0, 0, 0, 0.45);
}
.es-home-bar.is-scrolled {
  background: linear-gradient(180deg, rgba(46, 42, 36, 0.78) 0%, rgba(16, 15, 13, 0.88) 54%, rgba(28, 25, 20, 0.82) 100%);
  border-color: rgba(255, 246, 224, 0.30);
  backdrop-filter: blur(26px) saturate(185%);
  -webkit-backdrop-filter: blur(26px) saturate(185%);
  box-shadow:
    0 20px 48px rgba(0, 0, 0, 0.62),
    0 4px 16px rgba(229, 169, 76, 0.14),
    inset 0 1.5px 0 rgba(255, 252, 244, 0.56),
    inset 0 -1px 0 rgba(235, 194, 118, 0.22);
}
.es-home-brand i {
  background: linear-gradient(135deg, #FFF1CE, #E5A94C);
  box-shadow: 0 0 12px rgba(242, 178, 76, 0.65);
}
.es-home-nav {
  background: rgba(18, 16, 13, 0.82);
  border-color: rgba(242, 215, 156, 0.34);
  box-shadow: inset 0 1px 0 rgba(255, 248, 236, 0.06), 0 4px 16px rgba(0, 0, 0, 0.32);
}
.es-home-bar.is-scrolled .es-home-nav {
  background: rgba(12, 11, 10, 0.44);
  border-color: rgba(255, 245, 224, 0.16);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08);
}
.es-nav-pill {
  background: linear-gradient(180deg, #FDF6E2 0%, #F1DAB0 52%, #D4AC64 100%);
  border: 1px solid rgba(255, 250, 238, 0.84);
  box-shadow:
    0 6px 20px rgba(229, 169, 76, 0.34),
    inset 0 1.5px 0 rgba(255, 255, 255, 0.95),
    inset 0 -2px 5px rgba(138, 92, 24, 0.28);
}
.es-home-nav button::after,
.es-home-nav button:hover::after,
.es-home-nav button.is-active::after {
  opacity: 0;
  transform: scaleX(0);
}
.es-home-nav button.is-active {
  color: #150E05;
  font-weight: 700;
  text-shadow: none;
}
.es-home-bar .es-btn-primary {
  border-radius: 999px;
  background: linear-gradient(180deg, #FDF6E2 0%, #F1DAB0 52%, #D4AC64 100%);
  color: #150E05;
  font-weight: 700;
  border: 1px solid rgba(255, 250, 238, 0.72);
  box-shadow:
    0 6px 20px rgba(229, 169, 76, 0.32),
    inset 0 1.5px 0 rgba(255, 255, 255, 0.92),
    inset 0 -2px 4px rgba(138, 92, 24, 0.24);
}
.es-kicker {
  background: rgba(229, 169, 76, 0.12);
  color: #F2D79C;
  border-color: rgba(229, 169, 76, 0.34);
}
.es-btn-primary {
  background: linear-gradient(135deg, #E5A94C, #F2D79C);
  color: #150E05;
  box-shadow: 0 8px 24px rgba(229, 169, 76, 0.28), inset 0 1px 0 rgba(255, 250, 236, 0.45);
}
.es-btn-primary:hover {
  box-shadow: 0 12px 30px rgba(229, 169, 76, 0.4);
}
.es-btn-ghost:hover {
  background: rgba(229, 169, 76, 0.12);
  border-color: rgba(242, 178, 76, 0.46);
}
.es-hero h1 span {
  background: linear-gradient(110deg, #FFF1CE, #E5A94C);
  -webkit-background-clip: text;
  background-clip: text;
}
.es-nn-stage,
.es-canvas-box,
.es-3d-card {
  background: radial-gradient(circle at 50% 34%, rgba(242, 178, 76, 0.11), rgba(14, 13, 11, 0.96) 76%);
  border-color: rgba(255, 248, 236, 0.12);
}
.es-chip {
  background: rgba(229, 169, 76, 0.12);
  color: #F2D79C;
  border-color: rgba(229, 169, 76, 0.28);
}
.es-3d-detail,
.es-example-banner,
.es-flow-step.is-active,
.es-cta-card {
  background: linear-gradient(135deg, rgba(229, 169, 76, 0.11), rgba(18, 17, 16, 0.96) 62%);
  border-color: rgba(229, 169, 76, 0.28);
}
.es-flow-num {
  background: rgba(229, 169, 76, 0.18);
  color: #F2D79C;
}
.es-canvas-tip {
  color: #F2D79C;
  background: rgba(12, 11, 10, 0.92);
  border-color: rgba(229, 169, 76, 0.28);
}
:root[data-theme="light"] .es-home {
  --h-bg: #F6F3ED;
  --h-surface: rgba(255, 253, 249, 0.94);
  --h-surface-solid: #FFFDF9;
  --h-ink: #1A1714;
  --h-muted: #6B645B;
  --h-violet: #B9791D;
  --h-violet-hover: #9C6214;
  --h-cyan: #C98A2B;
  --h-mint: #167F5A;
  --h-border: rgba(26, 23, 20, 0.10);
  box-shadow: 0 20px 54px rgba(26, 23, 20, 0.08);
}
:root[data-theme="light"] .es-home::before {
  background:
    radial-gradient(ellipse 46% 50% at 24% 18%, rgba(185, 121, 29, 0.10), transparent 68%),
    radial-gradient(ellipse 40% 44% at 78% 14%, rgba(212, 155, 66, 0.09), transparent 66%);
}
:root[data-theme="light"] .es-home-bar {
  background: rgba(246, 243, 237, 0.92);
  border-color: transparent;
  border-bottom-color: rgba(26, 23, 20, 0.10);
}
:root[data-theme="light"] .es-home-bar.is-scrolled {
  background: linear-gradient(180deg, rgba(255, 253, 248, 0.84) 0%, rgba(243, 238, 229, 0.90) 100%);
  border-color: rgba(26, 23, 20, 0.16);
  box-shadow:
    0 18px 42px rgba(26, 23, 20, 0.14),
    inset 0 1.5px 0 rgba(255, 255, 255, 0.96),
    inset 0 -1px 0 rgba(185, 121, 29, 0.16);
}
:root[data-theme="light"] .es-home-nav {
  background: rgba(255, 253, 249, 0.86);
  border-color: rgba(185, 121, 29, 0.30);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.9), 0 4px 14px rgba(26, 23, 20, 0.06);
}
:root[data-theme="light"] .es-home-bar.is-scrolled .es-home-nav {
  background: rgba(255, 253, 249, 0.56);
  border-color: rgba(26, 23, 20, 0.12);
}
:root[data-theme="light"] .es-nav-pill {
  background: linear-gradient(180deg, #FBF2DA 0%, #ECD197 54%, #D2AB66 100%);
  border-color: rgba(185, 121, 29, 0.48);
  box-shadow:
    0 4px 14px rgba(185, 121, 29, 0.22),
    inset 0 1px 0 rgba(255, 255, 255, 0.94);
}
:root[data-theme="light"] .es-home-nav button.is-active {
  color: #1A140A;
}
:root[data-theme="light"] .es-btn-primary {
  background: linear-gradient(135deg, #B9791D, #D49B42);
  color: #FFFDF9;
}
:root[data-theme="light"] .es-home-bar .es-btn-primary {
  background: linear-gradient(180deg, #FBF2DA 0%, #ECD197 54%, #D2AB66 100%);
  color: #1A140A;
  border-color: rgba(185, 121, 29, 0.46);
  box-shadow: 0 4px 14px rgba(185, 121, 29, 0.22), inset 0 1px 0 rgba(255, 255, 255, 0.94);
}
:root[data-theme="light"] .es-kicker,
:root[data-theme="light"] .es-chip {
  background: rgba(185, 121, 29, 0.10);
  color: #8A530D;
  border-color: rgba(185, 121, 29, 0.24);
}
:root[data-theme="light"] .es-3d-card {
  background: linear-gradient(155deg, #FFFDF9, #EFECE4);
}
:root[data-theme="light"] .es-example-banner,
:root[data-theme="light"] .es-flow-step.is-active,
:root[data-theme="light"] .es-cta-card {
  background: linear-gradient(135deg, rgba(185, 121, 29, 0.09), #FFFDF9 60%);
}
:root[data-theme="light"] .es-flow-num {
  background: rgba(185, 121, 29, 0.14);
  color: #8A530D;
}
`;

function ensureHomeStyles() {
  let style = document.getElementById('es-home-styles');
  if (!style) {
    style = document.createElement('style');
    style.id = 'es-home-styles';
    document.head.appendChild(style);
  }
  style.textContent = HOME_CSS;
}

export function mountHomeAbout(container, { onOpenWorkspace, onExploreDemos, isSignedIn = false } = {}) {
  if (!container) return () => {};
  ensureHomeStyles();

  const runExamples = [
    { id: 'linear', title: 'House Prices · Baseline', model: 'Linear Regression', rmse: 32000, r2: 0.76, pts: '0,28 30,24 60,21 90,17 120,14',
      inputs: ['Size (sq ft)', 'Bedrooms'], summary: 'Draws a simple straight line through house sizes. Fast baseline, misses neighborhood curves.' },
    { id: 'forest', title: 'House Prices · Forest', model: 'Random Forest', rmse: 24500, r2: 0.89, pts: '0,28 30,21 60,14 90,9 120,6',
      inputs: ['Size (sq ft)', 'Bedrooms', 'Neighborhood'], summary: 'Combines 100 small decision trees. Cuts typical prediction error by $7,500 on this example split.' },
    { id: 'boost', title: 'House Prices · Tuned', model: 'Gradient Boosted Trees', rmse: 21800, r2: 0.92, pts: '0,28 30,19 60,11 90,6 120,4',
      inputs: ['Size (sq ft)', 'Bedrooms', 'Neighborhood', 'Age'], summary: 'Learns from earlier mistakes step by step. Strongest score on this illustrative comparison.' }
  ];

  const flowDetails = [
    '01 · Dataset: Start with examples—like historical home sizes, bedrooms, and sale prices—so everyone knows what data was used.',
    '02 · Model Run: Record which algorithm, input columns, and settings you tested without losing track of earlier attempts.',
    '03 · Compare Results: Inspect 3D model comparisons, live training curves, and side-by-side metrics on matching test splits.',
    '04 · Documentation: Turn raw experiment results into a clear summary, limitations checklist, and downloadable PDF report.'
  ];

  const sampleProjects = {
    houses: [
      { name: 'House Prices · Baseline', model: 'Linear Regression', score: 'RMSE $32,000', pct: 76 },
      { name: 'House Prices · Forest', model: 'Random Forest', score: 'RMSE $24,500', pct: 89 },
      { name: 'House Prices · Tuned', model: 'Boosted Trees', score: 'RMSE $21,800', pct: 92 }
    ],
    students: [
      { name: 'Exam Scores · Hours Only', model: 'Linear Regression', score: 'MAE 8.4 marks', pct: 78 },
      { name: 'Exam Scores · Hours + Attendance', model: 'Gradient Boost', score: 'MAE 5.9 marks', pct: 91 }
    ],
    spam: [
      { name: 'Spam Filter · Word Counts', model: 'Naive Bayes', score: 'Precision 86%', pct: 86 },
      { name: 'Spam Filter · Logistic Tuned', model: 'Logistic Regression', score: 'Precision 93%', pct: 93 }
    ]
  };

  container.innerHTML = `
  <div class="es-home">
    <div class="es-bg-neural-wrap" aria-hidden="true"><canvas class="es-bg-neural"></canvas></div>

    <div class="es-home-bar">
      <div class="es-home-brand"><i></i><span>Experiment Studio</span></div>
      <nav class="es-home-nav" aria-label="About sections">
        <span class="es-nav-pill" aria-hidden="true"></span>
        <button type="button" data-jump="#es-about">What is it</button>
        <button type="button" data-jump="#es-how">How it works</button>
        <button type="button" data-jump="#es-visualizations">3D Visuals</button>
        <button type="button" data-jump="#es-who">Who &amp; Features</button>
        <button type="button" data-jump="#es-start">Get started</button>
      </nav>
      <button type="button" class="es-btn es-btn-sm es-btn-primary" data-home-open>${isSignedIn ? 'Open Workspace' : 'Sign in / Open'}</button>
      <div class="es-home-progress" aria-hidden="true"><div class="es-home-progress-fill"></div></div>
    </div>

    <section class="es-hero">
      <div class="es-hero-copy">
        <div class="es-kicker"><i></i> 3D NEURAL ML WORKSPACE</div>
        <h1>Your Machine Learning <span>Experiment Workspace</span></h1>
        <p class="es-hero-sub">A visual, animated home for tracking AI experiments—explore live 3D neural architectures, watch color-wave model graphs update automatically, and export crisp reports.</p>
        <div class="es-btn-row">
          <button type="button" class="es-btn es-btn-primary" data-home-open>Open Workspace</button>
          <button type="button" class="es-btn es-btn-ghost" data-jump="#es-visualizations">Explore Features</button>
        </div>
        <div class="es-hero-notes">
          <span><i></i> Plain-English ML guides</span>
          <span><i></i> Auto-running 3D model graphs</span>
          <span><i></i> Instant PDF &amp; Gemini reports</span>
        </div>
      </div>

      <div class="es-nn-stage">
        <canvas class="es-nn-canvas" aria-label="Large interactive 3D neural network visualization"></canvas>
        <div class="es-nn-top-hud">
          <div class="es-seg" role="group" aria-label="Choose 3D ML architecture">
            <button type="button" data-arch="mesh" aria-pressed="true">Neural Mesh</button>
            <button type="button" data-arch="transformer" aria-pressed="false">Transformer</button>
            <button type="button" data-arch="helix" aria-pressed="false">ResNet Helix</button>
          </div>
          <div class="es-nn-float" id="es-nn-badge">
            <div><small>EPOCH</small><strong id="es-hero-epoch">32 / 64</strong></div>
            <div><small>LOSS</small><strong id="es-hero-loss" style="color:#F472B6">0.142</strong></div>
            <div><small>ACCURACY</small><strong id="es-hero-acc" style="color:#22D3EE">91.4%</strong></div>
          </div>
        </div>
        <div class="es-nn-hud">
          <span class="es-nn-pill"><i></i> Click stage to fire 3D color shockwave · Drag to orbit 360°</span>
          <div style="display:flex;gap:8px">
            <button type="button" class="es-btn es-btn-sm es-btn-ghost" id="es-hero-pulse">Fire Color Wave</button>
            <button type="button" class="es-btn es-btn-sm es-btn-auto" id="es-hero-auto" aria-pressed="true">Auto-Pulse: ON</button>
          </div>
        </div>
      </div>
    </section>

    <div class="es-wrap">
      <section id="es-about" class="es-section es-reveal">
        <div class="es-section-head">
          <div class="es-kicker"><i></i> EXPLAINED SIMPLY</div>
          <h2>What is Experiment Studio &amp; why does it matter?</h2>
          <p>Training machine learning models means testing lots of ideas. Without a workspace, it is easy to forget which inputs worked or why a score improved.</p>
        </div>

        <div class="es-grid-2">
          <article class="es-card">
            <h3>What is Experiment Studio?</h3>
            <p>Think of it as a smart lab notebook for machine learning. Every time you test a model—using a dataset, inputs, and score—you save a clean experiment card inside a project folder.</p>
          </article>
          <article class="es-card">
            <h3>Why is it useful?</h3>
            <p>Instead of hunting through scattered spreadsheets, you can compare runs side-by-side, see which model made fewer mistakes, and export a formatted PDF report in one click.</p>
          </article>
        </div>

        <div class="es-example-banner">
          <div>
            <span class="es-example-badge">Practical Example · Example Data</span>
            <h3 style="margin:10px 0 8px;font-size:18px;color:var(--h-ink)">Comparing two models that predict house prices</h3>
            <p style="font-size:14px;line-height:1.6;color:var(--h-muted);margin:0">Imagine predicting home values from square footage and bedrooms. Run 1 uses a straight-line formula and misses by $32,000 on average. Run 2 uses a Random Forest and lowers the error to $24,500.</p>
          </div>
          <div class="es-example-runs">
            <div class="es-mini-run">
              <small>RUN 1 · LINEAR BASELINE</small>
              <strong>Linear Regression</strong>
              <span class="es-mini-metric">$32,000 error</span>
            </div>
            <div class="es-mini-run is-winner">
              <small>RUN 2 · 23% BETTER</small>
              <strong>Random Forest</strong>
              <span class="es-mini-metric">$24,500 error</span>
            </div>
          </div>
        </div>
      </section>

      <section id="es-how" class="es-section es-reveal">
        <div class="es-section-head">
          <div class="es-kicker"><i></i> AUTOMATED NEURAL DATA PIPELINE</div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
            <h2 style="margin-bottom:6px">How does it work? From dataset to report</h2>
            <button type="button" class="es-btn es-btn-sm es-btn-auto" id="es-flow-auto" aria-pressed="true">Auto-Flow: ON</button>
          </div>
          <p>Watch live color signals flow automatically across all four pipeline stages, or click any card to lock and inspect.</p>
        </div>

        <svg class="es-flow-bus" viewBox="0 0 1000 44" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="es-bus-g1" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stop-color="#7C5CFF"/><stop offset="50%" stop-color="#22D3EE"/><stop offset="100%" stop-color="#12B76A"/>
            </linearGradient>
            <linearGradient id="es-bus-g2" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stop-color="#EC4899"/><stop offset="50%" stop-color="#7C5CFF"/><stop offset="100%" stop-color="#22D3EE"/>
            </linearGradient>
          </defs>
          <path class="es-bus-wire" d="M 125 38 C 190 8, 310 8, 375 38 M 375 38 C 440 8, 560 8, 625 38 M 625 38 C 690 8, 810 8, 875 38" />
          <path class="es-bus-flow" stroke="url(#es-bus-g1)" d="M 125 38 C 190 8, 310 8, 375 38 C 440 8, 560 8, 625 38 C 690 8, 810 8, 875 38" />
          <path class="es-bus-flow" stroke="url(#es-bus-g2)" style="animation-delay:-1.2s" d="M 125 38 C 190 8, 310 8, 375 38 C 440 8, 560 8, 625 38 C 690 8, 810 8, 875 38" />
        </svg>

        <div class="es-flow">
          <button type="button" class="es-flow-step is-active" data-step="0">
            <span class="es-flow-num">01</span>
            <h3>Dataset</h3>
            <p>Record the data table and input columns used to train and test.</p>
          </button>
          <button type="button" class="es-flow-step" data-step="1">
            <span class="es-flow-num">02</span>
            <h3>Model Run</h3>
            <p>Log the model name, parameters, and evaluation split settings.</p>
          </button>
          <button type="button" class="es-flow-step" data-step="2">
            <span class="es-flow-num">03</span>
            <h3>Results</h3>
            <p>Compare accuracy, precision, or prediction error side-by-side.</p>
          </button>
          <button type="button" class="es-flow-step" data-step="3">
            <span class="es-flow-num">04</span>
            <h3>Documentation</h3>
            <p>Generate structured AI summaries and export a clean PDF report.</p>
          </button>
        </div>

        <div class="es-flow-stream">
          <div class="es-flow-track" aria-hidden="true"><div class="es-flow-packet"></div></div>
          <p id="es-flow-caption" style="margin:0;font-size:13.5px;color:var(--h-ink);flex:2;min-width:260px">${flowDetails[0]}</p>
        </div>
      </section>

      <section id="es-visualizations" class="es-section es-reveal">
        <div class="es-section-head">
          <div class="es-kicker"><i></i> 3D GRAPHS &amp; LIVE AUTOMATIONS</div>
          <h2>Interactive 3D ML graphs &amp; live visualizations</h2>
          <p>Orbit 3D color-shaded accuracy surfaces, inspect live epoch training curves, rotate 3D isometric model comparisons, and automate model tuning. All metrics below are labeled example data.</p>
        </div>

        <div class="es-viz-grid">
          <article class="es-card es-viz-wide">
            <div class="es-viz-head">
              <div>
                <h3>1 · Real-Time 3D Neural Training Curve (Auto-Animating)</h3>
                <p>Watch accuracy climb while training loss drops smoothly across 40 epochs in 3D perspective.</p>
              </div>
              <div class="es-viz-actions">
                <span class="es-example-badge">Example Data</span>
                <button type="button" class="es-btn es-btn-sm es-btn-ghost" id="es-train-rerun">Re-Train</button>
                <button type="button" class="es-btn es-btn-sm es-btn-auto" id="es-train-auto" aria-pressed="true">Auto-Loop: ON</button>
              </div>
            </div>
            <div class="es-canvas-box">
              <canvas class="es-3d-training" aria-label="Interactive 3D neural training loss and accuracy curve"></canvas>
              <div id="es-3d-train-tip" class="es-canvas-tip">Hover along the 3D curves to inspect exact Epoch, Loss, and Accuracy</div>
            </div>
          </article>

          <article class="es-card es-viz-wide">
            <div class="es-viz-head">
              <div>
                <h3>2 · Experiment Tracking (Auto-Cycling 3D Run Cards)</h3>
                <p>Move your cursor across any card for 3D depth tilt, click to inspect, or let Auto-Cycle spotlight each run.</p>
              </div>
              <div class="es-viz-actions">
                <span class="es-example-badge">Example Data</span>
                <button type="button" class="es-btn es-btn-sm es-btn-auto" id="es-runs-auto" aria-pressed="true">Auto-Cycle: ON</button>
              </div>
            </div>
            <div class="es-3d-cards">
              ${runExamples.map((run, idx) => `
                <div class="es-3d-card${idx === 1 ? ' is-selected' : ''}" tabindex="0" role="button" data-run-id="${run.id}">
                  <div class="es-3d-layer-pop"><span class="es-example-badge">${run.model}</span></div>
                  <h4>${run.title}</h4>
                  <p>Error: $${run.rmse.toLocaleString()} · R² ${run.r2}</p>
                  <svg class="es-mini-spark" viewBox="0 0 120 36" aria-hidden="true">
                    <defs>
                      <linearGradient id="es-sg-${run.id}" x1="0%" y1="0%" x2="100%" y2="0%">
                        <stop offset="0%" stop-color="#7C5CFF"/><stop offset="50%" stop-color="#22D3EE"/><stop offset="100%" stop-color="#12B76A"/>
                      </linearGradient>
                    </defs>
                    <polyline fill="none" stroke="rgba(148,163,184,0.22)" stroke-width="1.5" points="0,31 120,31"/>
                    <polyline class="es-spark-anim" fill="none" stroke="url(#es-sg-${run.id})" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" points="${run.pts}"/>
                  </svg>
                  <div class="es-chip-row">${run.inputs.map(inp => `<span class="es-chip">${inp}</span>`).join('')}</div>
                </div>
              `).join('')}
            </div>
            <div id="es-3d-detail" class="es-3d-detail"><strong>House Prices · Forest:</strong> ${runExamples[1].summary}</div>
          </article>

          <article class="es-card es-viz-wide">
            <div class="es-viz-head">
              <div>
                <h3>3 · 3D Isometric Model Comparison &amp; Shaded Accuracy Surface</h3>
                <p>Left: prismatic 3D bars with auto-spotlight &amp; floating sparks. Right: real 3D shaded height-map surface with running color waves.</p>
              </div>
              <div class="es-viz-actions">
                <span class="es-example-badge">Example Data</span>
                <div class="es-seg" role="group" aria-label="Choose comparison metric">
                  <button type="button" data-cmp-mode="rmse" aria-pressed="true">Error (RMSE)</button>
                  <button type="button" data-cmp-mode="r2" aria-pressed="false">Score (R²)</button>
                </div>
              </div>
            </div>

            <div class="es-3d-graphs-split">
              <div class="es-canvas-box">
                <canvas class="es-3d-bars" aria-label="3D isometric model comparison bar chart"></canvas>
                <div id="es-3d-bars-tip" class="es-canvas-tip">Hover any 3D bar to inspect exact house-price score</div>
              </div>
              <div class="es-canvas-box">
                <canvas class="es-3d-surface" aria-label="Interactive 3D shaded ML hyperparameter landscape graph"></canvas>
                <div id="es-3d-surface-tip" class="es-canvas-tip">Move cursor to orbit 3D shaded accuracy surface · Peak R² 0.92</div>
              </div>
            </div>
          </article>

          <article class="es-card">
            <div class="es-viz-head">
              <div>
                <h3>4 · AI Documentation</h3>
                <p>Raw JSON metrics animate cleanly into a 3D structured report sheet.</p>
              </div>
              <div class="es-seg" role="group" aria-label="Switch documentation view">
                <button type="button" data-doc-mode="raw" aria-pressed="false">Raw Data</button>
                <button type="button" data-doc-mode="report" aria-pressed="true">AI Report</button>
              </div>
            </div>
            <div class="es-doc-stage">
              <div id="es-doc-preview" class="es-doc-box"></div>
            </div>
          </article>

          <article class="es-card">
            <div class="es-viz-head">
              <div>
                <h3>5 · Project Management</h3>
                <p>Auto-rotating project groups with animated gradient score meters.</p>
              </div>
              <div class="es-viz-actions">
                <span class="es-example-badge">Example Data</span>
                <button type="button" class="es-btn es-btn-sm es-btn-auto" id="es-proj-auto" aria-pressed="true">Auto-Rotate: ON</button>
              </div>
            </div>
            <div class="es-proj-tabs">
              <button type="button" class="is-active" data-proj="houses">House Prices</button>
              <button type="button" data-proj="students">Student Scores</button>
              <button type="button" data-proj="spam">Spam Filter</button>
            </div>
            <div id="es-proj-list" class="es-proj-stack"></div>
          </article>

          <article class="es-card es-viz-wide">
            <div class="es-viz-head">
              <div>
                <h3>6 · Performance Metrics &amp; Automated 3D Decision Boundary</h3>
                <p>Watch the 3D classifier cube separate clusters in real time, or click Auto-Optimize to step through tuning automatically.</p>
              </div>
              <div class="es-viz-actions">
                <span class="es-example-badge">Example Data</span>
                <button type="button" class="es-btn es-btn-sm es-btn-auto" id="es-scat-auto" aria-pressed="true">Auto-Optimize: ON</button>
              </div>
            </div>

            <div class="es-metrics-split">
              <div>
                <div class="es-metrics-grid">
                  <div class="es-metric-box" title="Higher accuracy means more test predictions were right">
                    <small style="color:var(--h-cyan)">ACCURACY (HIGHER IS BETTER)</small>
                    <strong id="es-sim-acc">86%</strong>
                    <span style="font-size:12px;color:var(--h-muted)">Share of test predictions close to true answer.</span>
                  </div>
                  <div class="es-metric-box" title="Lower prediction error means smaller average mistakes">
                    <small style="color:#F472B6">PREDICTION ERROR (LOWER IS BETTER)</small>
                    <strong id="es-sim-err">$24,500</strong>
                    <span style="font-size:12px;color:var(--h-muted)">Average dollar mistake on example homes.</span>
                  </div>
                </div>
                <div class="es-slider-row">
                  <span>Baseline</span>
                  <input id="es-metric-slider" type="range" min="1" max="3" step="1" value="2" aria-label="Simulate model tuning level">
                  <span>Well-tuned</span>
                </div>
              </div>

              <div class="es-canvas-box">
                <canvas class="es-3d-scatter" aria-label="Interactive 3D point cloud classification cube"></canvas>
                <div id="es-3d-scatter-tip" class="es-canvas-tip">3D Cluster Separation · Drag/tilt or toggle Auto-Optimize</div>
              </div>
            </div>
          </article>
        </div>
      </section>

      <section id="es-who" class="es-section es-reveal">
        <div class="es-section-head">
          <div class="es-kicker"><i></i> BUILT FOR CLARITY</div>
          <h2>Who can use it &amp; what features are available?</h2>
          <p>Simple enough for first-time learners yet structured for daily ML experiment tracking.</p>
        </div>

        <div class="es-grid-4" style="margin-bottom:18px">
          <article class="es-card"><h3>Students &amp; Beginners</h3><p>Explore guided demos and plain-English metric explanations without complex setup.</p></article>
          <article class="es-card"><h3>ML Engineers</h3><p>Compare baselines against tuned models across shared datasets and evaluation splits.</p></article>
          <article class="es-card"><h3>Analysts &amp; Researchers</h3><p>Record reproducible notes, parameters, and limitations in one clean place.</p></article>
          <article class="es-card"><h3>Product Teams</h3><p>Export structured PDF reports to share experiment outcomes clearly with stakeholders.</p></article>
        </div>

        <div class="es-grid-3">
          <article class="es-card"><h3>Project Grouping</h3><p>Organize experiments by prediction goal such as House Prices or Spam Detection.</p></article>
          <article class="es-card"><h3>Comparison Charts</h3><p>Automatic side-by-side graphs highlighting which run scored best.</p></article>
          <article class="es-card"><h3>Gemini AI &amp; PDF Export</h3><p>Turn logged runs into formatted reports and instant PDF downloads.</p></article>
        </div>
      </section>

      <section id="es-start" class="es-section es-reveal">
        <div class="es-cta-card">
          <div>
            <div class="es-kicker"><i></i> HOW DO I GET STARTED?</div>
            <h2>Ready in under a minute</h2>
            <p>1. Open the workspace and sign in or create an account. 2. Load the starter demo or log a model run. 3. Compare two runs and export a clean PDF report.</p>
          </div>
          <div class="es-btn-row">
            <button type="button" class="es-btn es-btn-primary" data-home-open>Open Workspace</button>
            <button type="button" class="es-btn es-btn-ghost" data-home-demos>${isSignedIn ? 'Try Demo Library' : 'Create Free Account'}</button>
          </div>
        </div>
      </section>
    </div>
  </div>`;

  const root = container.querySelector('.es-home');
  const homeBar = root.querySelector('.es-home-bar');
  const homeNav = root.querySelector('.es-home-nav');
  const navPill = root.querySelector('.es-nav-pill');
  const progressFill = root.querySelector('.es-home-progress-fill');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const cleanups = [];

  const sections = [...root.querySelectorAll('.es-section[id]')];
  const navBtns = [...root.querySelectorAll('.es-home-nav button[data-jump]')];
  let activeJumpId = sections[0]?.id || 'es-about';
  let lockScrollSpyUntil = 0;

  const moveNavPill = btn => {
    if (!navPill || !homeNav || !btn || !btn.offsetWidth) {
      if (navPill) navPill.style.opacity = '0';
      return;
    }
    const x = btn.offsetLeft - homeNav.scrollLeft;
    navPill.style.opacity = '1';
    navPill.style.width = `${btn.offsetWidth.toFixed(1)}px`;
    navPill.style.transform = `translate3d(${x.toFixed(1)}px, 0, 0)`;
  };

  const setActiveNav = id => {
    if (!id) return;
    activeJumpId = id;
    let activeBtn = null;
    for (const b of navBtns) {
      const match = b.dataset.jump === '#' + id;
      b.classList.toggle('is-active', match);
      if (match) activeBtn = b;
    }
    moveNavPill(activeBtn);
  };

  const getStickyBottom = () => {
    const barRect = homeBar?.getBoundingClientRect();
    if (barRect && barRect.height > 0) return barRect.bottom + 14;
    return 130;
  };

  root.addEventListener('click', event => {
    const jump = event.target.closest('[data-jump]');
    if (jump) {
      const target = root.querySelector(jump.dataset.jump);
      if (target) {
        target.classList.add('is-in');
        const id = target.id || jump.dataset.jump.slice(1);
        setActiveNav(id);
        lockScrollSpyUntil = performance.now() + 750;
        const y = Math.max(0, target.getBoundingClientRect().top + window.scrollY - getStickyBottom());
        window.scrollTo({ top: y, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
      }
      return;
    }
    if (event.target.closest('[data-home-open]')) { onOpenWorkspace?.(); return; }
    if (event.target.closest('[data-home-demos]')) {
      if (onExploreDemos) onExploreDemos();
      else {
        const viz = root.querySelector('#es-visualizations');
        if (viz) {
          viz.classList.add('is-in');
          const y = Math.max(0, viz.getBoundingClientRect().top + window.scrollY - getStickyBottom());
          window.scrollTo({ top: y, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
        }
      }
    }
  });

  if (!reduceMotion.matches) {
    navBtns.forEach(btn => cleanups.push(attachMagnet(btn, { padding: 36, magnetStrength: 3.4, maxOffset: 6, scale: 1.04 })));
    const openTopBtn = homeBar?.querySelector('.es-btn-primary');
    if (openTopBtn) cleanups.push(attachMagnet(openTopBtn, { padding: 48, magnetStrength: 2.8, maxOffset: 8, scale: 1.04 }));
  }

  // Pointer chromatic spotlight on cards (rAF-coalesced)
  let pendingCard = null, cardX = 0, cardY = 0, cardRaf = 0;
  const paintCardPointer = () => {
    cardRaf = 0;
    if (!pendingCard || !pendingCard.isConnected) return;
    const r = pendingCard.getBoundingClientRect();
    pendingCard.style.setProperty('--gx', (cardX - r.left).toFixed(0) + 'px');
    pendingCard.style.setProperty('--gy', (cardY - r.top).toFixed(0) + 'px');
  };
  const onCardPointer = e => {
    const card = e.target.closest('.es-card');
    if (!card || reduceMotion.matches) return;
    pendingCard = card;
    cardX = e.clientX;
    cardY = e.clientY;
    if (!cardRaf) cardRaf = requestAnimationFrame(paintCardPointer);
  };
  root.addEventListener('pointermove', onCardPointer, { passive: true });
  cleanups.push(() => {
    cancelAnimationFrame(cardRaf);
    root.removeEventListener('pointermove', onCardPointer);
  });

  // Scroll progress, floating glass pill morph & section highlights
  let wasScrolled = false;
  const onNavResize = () => setActiveNav(activeJumpId);
  const onScroll = () => {
    const isScrolled = window.scrollY > 24;
    if (homeBar && isScrolled !== wasScrolled) {
      wasScrolled = isScrolled;
      homeBar.classList.toggle('is-scrolled', isScrolled);
      requestAnimationFrame(onNavResize);
    }
    const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const p = Math.min(1, Math.max(0, window.scrollY / max));
    if (progressFill) progressFill.style.transform = `scaleX(${p.toFixed(4)})`;
    if (performance.now() >= lockScrollSpyUntil) {
      const cut = getStickyBottom() + 48;
      let current = sections[0]?.id;
      for (const s of sections) if (s.getBoundingClientRect().top <= cut) current = s.id;
      if (current && current !== activeJumpId) setActiveNav(current);
      else if (!navPill.style.width) setActiveNav(current);
    }
  };
  const onBarTransitionEnd = e => {
    if (e.target === homeBar && (e.propertyName === 'max-width' || e.propertyName === 'padding-left')) {
      onNavResize();
    }
  };
  homeBar?.addEventListener('transitionend', onBarTransitionEnd);
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onNavResize, { passive: true });
  homeNav?.addEventListener('scroll', onNavResize, { passive: true });
  cleanups.push(() => {
    homeBar?.removeEventListener('transitionend', onBarTransitionEnd);
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', onNavResize);
    homeNav?.removeEventListener('scroll', onNavResize);
  });
  requestAnimationFrame(() => onScroll());

  if ('IntersectionObserver' in window && !reduceMotion.matches) {
    const io = new IntersectionObserver(entries => {
      for (const e of entries) if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); }
    }, { threshold: 0.08 });
    root.querySelectorAll('.es-reveal').forEach(el => io.observe(el));
    cleanups.push(() => io.disconnect());
  } else {
    root.querySelectorAll('.es-reveal').forEach(el => el.classList.add('is-in'));
  }

  // Shared off-screen pause controller so hidden or scrolled-away 3D canvases consume 0% GPU/CPU
  const visState = new WeakMap();
  const visCallbacks = new WeakMap();
  const canvasIo = ('IntersectionObserver' in window) ? new IntersectionObserver(entries => {
    for (const e of entries) {
      const prev = visState.get(e.target);
      visState.set(e.target, e.isIntersecting);
      if (e.isIntersecting && prev === false) visCallbacks.get(e.target)?.();
    }
  }, { rootMargin: '120px 0px' }) : null;
  const observeCanvas = (el, onResume) => {
    if (!el) return () => true;
    visState.set(el, true);
    if (onResume) visCallbacks.set(el, onResume);
    canvasIo?.observe(el);
    return () => (visState.get(el) !== false) && !document.hidden;
  };
  const onDocVis = () => {
    if (document.hidden || reduceMotion.matches) return;
    root.querySelectorAll('canvas').forEach(c => {
      if (visState.get(c) !== false) visCallbacks.get(c)?.();
    });
  };
  document.addEventListener('visibilitychange', onDocVis);
  cleanups.push(() => {
    canvasIo?.disconnect();
    document.removeEventListener('visibilitychange', onDocVis);
  });

  // Shared hardware-adaptive DPR, delta scaling & sprite caches (zero visual change, high FPS on weak GPUs)
  const lowEndDevice = ((navigator.hardwareConcurrency || 4) <= 4) || ((navigator.deviceMemory || 8) <= 4);
  const getCanvasDpr = (max = 1.65) => Math.min(window.devicePixelRatio || 1, lowEndDevice ? Math.min(1.25, max) : Math.min(1.6, max));
  const bgFrameMinMs = lowEndDevice ? 30 : 18;
  const simFrameMinMs = lowEndDevice ? 22 : 0;

  // Ambient Lower-Page Neural Constellation & Running Color Signals (viewport-pinned + sprite-cached)
  const bgCanvas = root.querySelector('.es-bg-neural');
  if (bgCanvas && !reduceMotion.matches) {
    const bgCtx = bgCanvas.getContext('2d');
    let bgW = 0, bgH = 0, bgRaf = 0, bgLast = 0, bgRenderLast = 0;
    let isBgActive = () => !document.hidden;
    const bgNodes = Array.from({ length: 24 }, (_, i) => ({
      x: ((i * 73) % 100) / 100,
      y: ((i * 37 + 11) % 100) / 100,
      vx: (((i % 5) - 2) * 0.00014),
      vy: ((((i * 3) % 5) - 2) * 0.0001),
      hueOffset: i * 24
    }));
    const bgPulses = Array.from({ length: 8 }, (_, i) => ({ a: i * 3, b: (i * 3 + 5) % bgNodes.length, t: i / 8 }));
    const bgPulseSprites = new Map();
    const getBgPulseSprite = hueBucket => {
      let sp = bgPulseSprites.get(hueBucket);
      if (sp) return sp;
      sp = document.createElement('canvas');
      sp.width = sp.height = 28;
      const sc = sp.getContext('2d');
      if (sc) {
        const g = sc.createRadialGradient(14, 14, 0, 14, 14, 14);
        g.addColorStop(0, `hsla(${hueBucket * 10}, 95%, 74%, 0.85)`);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        sc.fillStyle = g;
        sc.fillRect(0, 0, 28, 28);
      }
      bgPulseSprites.set(hueBucket, sp);
      return sp;
    };

    const resizeBg = () => {
      const dpr = lowEndDevice ? 1 : Math.min(window.devicePixelRatio || 1, 1.25);
      bgW = root.clientWidth || 1000;
      bgH = Math.min(window.innerHeight || 900, root.clientHeight || 900);
      const rw = Math.round(bgW * dpr), rh = Math.round(bgH * dpr);
      if (bgCanvas.width !== rw || bgCanvas.height !== rh) {
        bgCanvas.width = rw;
        bgCanvas.height = rh;
      }
      bgCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resizeBg();
    const roBg = typeof ResizeObserver === 'function' ? new ResizeObserver(resizeBg) : null;
    roBg?.observe(root);
    window.addEventListener('resize', resizeBg, { passive: true });

    const drawBg = now => {
      bgRaf = 0;
      if (!bgCanvas.isConnected) return;
      if (isBgActive()) {
        if (bgRenderLast && (now - bgRenderLast) < bgFrameMinMs) {
          bgRaf = requestAnimationFrame(drawBg);
          return;
        }
        const dtFactor = bgLast ? Math.min(2.5, Math.max(0.2, (now - bgLast) / 16.667)) : 1;
        bgLast = now;
        bgRenderLast = now;

        bgCtx.clearRect(0, 0, bgW, bgH);
        const hueShift = (now * 0.035) % 360;
        for (const n of bgNodes) {
          n.x += n.vx * dtFactor; n.y += n.vy * dtFactor;
          if (n.x < 0.04 || n.x > 0.96) n.vx *= -1;
          if (n.y < 0.05 || n.y > 0.95) n.vy *= -1;
        }
        bgCtx.lineWidth = 1;
        for (let i = 0; i < bgNodes.length; i++) {
          const ax = bgNodes[i].x * bgW, ay = bgNodes[i].y * bgH;
          const lineHue = Math.round((hueShift + i * 16) % 360);
          for (let j = i + 1; j < bgNodes.length; j++) {
            const bx = bgNodes[j].x * bgW, by = bgNodes[j].y * bgH;
            const dist = Math.hypot(ax - bx, ay - by);
            if (dist < 260) {
              const alpha = (1 - dist / 260) * 0.16;
              bgCtx.strokeStyle = `hsla(${lineHue}, 85%, 65%, ${alpha.toFixed(2)})`;
              bgCtx.beginPath();
              bgCtx.moveTo(ax, ay);
              bgCtx.lineTo(bx, by);
              bgCtx.stroke();
            }
          }
        }
        for (const p of bgPulses) {
          const na = bgNodes[p.a], nb = bgNodes[p.b];
          const px = (na.x + (nb.x - na.x) * p.t) * bgW;
          const py = (na.y + (nb.y - na.y) * p.t) * bgH;
          const hb = Math.round((hueShift + p.a * 30) / 10) % 36;
          bgCtx.drawImage(getBgPulseSprite(hb), px - 14, py - 14, 28, 28);
          p.t += 0.007 * dtFactor;
          if (p.t >= 1) { p.t = 0; p.a = p.b; p.b = (p.b + 5) % bgNodes.length; }
        }
        bgRaf = requestAnimationFrame(drawBg);
      }
    };
    isBgActive = observeCanvas(root, () => {
      bgLast = 0;
      if (!bgRaf && !reduceMotion.matches) bgRaf = requestAnimationFrame(drawBg);
    });
    bgRaf = requestAnimationFrame(drawBg);
    cleanups.push(() => {
      cancelAnimationFrame(bgRaf);
      roBg?.disconnect();
      window.removeEventListener('resize', resizeBg);
    });
  }

  // Flow Selector + Automated Pipeline Cycle
  const flowCaption = root.querySelector('#es-flow-caption');
  const flowSteps = [...root.querySelectorAll('.es-flow-step')];
  const flowAutoBtn = root.querySelector('#es-flow-auto');
  let flowIndex = 0;
  let flowAuto = !reduceMotion.matches;

  const setFlowStep = idx => {
    flowIndex = idx % flowSteps.length;
    flowSteps.forEach((b, i) => b.classList.toggle('is-active', i === flowIndex));
    if (flowCaption) flowCaption.textContent = flowDetails[flowIndex] || '';
  };
  flowSteps.forEach(btn => {
    btn.addEventListener('click', () => {
      flowAuto = false;
      if (flowAutoBtn) { flowAutoBtn.setAttribute('aria-pressed', 'false'); flowAutoBtn.textContent = 'Auto-Flow: OFF'; }
      setFlowStep(Number(btn.dataset.step) || 0);
    });
  });
  flowAutoBtn?.addEventListener('click', () => {
    flowAuto = !flowAuto;
    flowAutoBtn.setAttribute('aria-pressed', String(flowAuto));
    flowAutoBtn.textContent = flowAuto ? 'Auto-Flow: ON' : 'Auto-Flow: OFF';
  });
  const flowTimer = setInterval(() => {
    if (flowAuto && !document.hidden && !reduceMotion.matches) setFlowStep(flowIndex + 1);
  }, 2600);
  cleanups.push(() => clearInterval(flowTimer));

  // 1. Real-Time 3D Training Curve Canvas (Cinematic Slow Sweep)
  const trainCanvas = root.querySelector('.es-3d-training');
  const trainTip = root.querySelector('#es-3d-train-tip');
  const trainAutoBtn = root.querySelector('#es-train-auto');
  const trainRerunBtn = root.querySelector('#es-train-rerun');
  if (trainCanvas) {
    const tCtx = trainCanvas.getContext('2d');
    let tw = 0, th = 0, tRaf = 0;
    let isTrainActive = () => !document.hidden;
    let epochProgress = reduceMotion.matches ? 40 : 4;
    let trainAuto = !reduceMotion.matches;
    let hoverEpoch = -1;
    let lastNow = performance.now(), trainRenderLast = 0;
    let camTargetX = 0, camTargetY = 0, camX = 0, camY = 0, trainRect = null;

    const totalEpochs = 40;
    const accCurve = Array.from({ length: totalEpochs }, (_, i) => 0.48 + 0.46 * (1 - Math.exp(-i / 10)) + Math.sin(i * 0.7) * 0.012);
    const lossCurve = Array.from({ length: totalEpochs }, (_, i) => 0.92 * Math.exp(-i / 11) + 0.06 + Math.cos(i * 0.6) * 0.01);

    const makeOrbSprite = glowColor => {
      const c = document.createElement('canvas');
      c.width = c.height = 36;
      const gctx = c.getContext('2d');
      if (gctx) {
        const g = gctx.createRadialGradient(18, 18, 1, 18, 18, 18);
        g.addColorStop(0, '#FFFDF8');
        g.addColorStop(0.35, glowColor);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        gctx.fillStyle = g;
        gctx.fillRect(0, 0, 36, 36);
      }
      return c;
    };
    const orbLossSprite = makeOrbSprite('rgba(229, 169, 76, 0.9)');
    const orbAccSprite = makeOrbSprite('rgba(107, 196, 156, 0.9)');
    const ribbonPts = Array.from({ length: totalEpochs + 1 }, () => [0, 0]);
    const ribbonDepthPts = Array.from({ length: totalEpochs + 1 }, () => [0, 0]);

    const resizeTrain = () => {
      const dpr = getCanvasDpr(1.65);
      tw = trainCanvas.clientWidth || 720;
      th = trainCanvas.clientHeight || 300;
      trainRect = null;
      const rw = Math.round(tw * dpr), rh = Math.round(th * dpr);
      if (trainCanvas.width !== rw || trainCanvas.height !== rh) {
        trainCanvas.width = rw;
        trainCanvas.height = rh;
      }
      tCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resizeTrain();
    const roTrain = typeof ResizeObserver === 'function' ? new ResizeObserver(resizeTrain) : null;
    roTrain?.observe(trainCanvas);
    window.addEventListener('resize', resizeTrain, { passive: true });

    trainRerunBtn?.addEventListener('click', () => {
      epochProgress = 1;
      lastNow = performance.now();
    });
    trainAutoBtn?.addEventListener('click', () => {
      trainAuto = !trainAuto;
      lastNow = performance.now();
      trainAutoBtn.setAttribute('aria-pressed', String(trainAuto));
      trainAutoBtn.textContent = trainAuto ? 'Auto-Loop: ON' : 'Auto-Loop: PAUSED';
    });

    const onTrainMove = e => {
      const r = trainRect || (trainRect = trainCanvas.getBoundingClientRect());
      const nx = Math.max(0, Math.min(1, (e.clientX - r.left - 56) / Math.max(1, r.width - 112)));
      const ny = Math.max(0, Math.min(1, (e.clientY - r.top) / Math.max(1, r.height)));
      camTargetX = (nx - 0.5) * 2;
      camTargetY = (ny - 0.5) * 2;
      hoverEpoch = Math.min(totalEpochs - 1, Math.max(0, Math.round(nx * (totalEpochs - 1))));
      if (trainTip) {
        trainTip.textContent = `Epoch ${hoverEpoch + 1}/40 · Accuracy: ${(accCurve[hoverEpoch] * 100).toFixed(1)}% · Loss: ${lossCurve[hoverEpoch].toFixed(3)}`;
      }
    };
    const onTrainEnter = () => { trainRect = trainCanvas.getBoundingClientRect(); };
    const onTrainLeave = () => {
      hoverEpoch = -1;
      camTargetX = 0;
      camTargetY = 0;
      if (trainTip) trainTip.textContent = 'Hover along the 3D curves to inspect exact Epoch, Loss, and Accuracy';
    };
    trainCanvas.addEventListener('pointerenter', onTrainEnter, { passive: true });
    trainCanvas.addEventListener('pointermove', onTrainMove, { passive: true });
    trainCanvas.addEventListener('pointerleave', onTrainLeave, { passive: true });

    const drawSmoothPath = (pts, count) => {
      tCtx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < count - 1; i++) {
        const mx = (pts[i][0] + pts[i + 1][0]) * 0.5;
        const my = (pts[i][1] + pts[i + 1][1]) * 0.5;
        tCtx.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
      }
      const last = pts[count - 1];
      tCtx.lineTo(last[0], last[1]);
    };

    const drawTrain = now => {
      tRaf = 0;
      if (!trainCanvas.isConnected) return;
      if (isTrainActive() && simFrameMinMs && trainRenderLast && (now - trainRenderLast) < simFrameMinMs) {
        tRaf = requestAnimationFrame(drawTrain);
        return;
      }
      const dt = Math.min(0.05, Math.max(0, (now - lastNow) / 1000));
      lastNow = now;
      trainRenderLast = now;

      if (isTrainActive()) {
        tCtx.clearRect(0, 0, tw, th);

        // ~6.8 epochs/sec => smooth ~6s sweep + crisp hold & dissolve before loop
        const cycleEnd = totalEpochs + 7;
        if (trainAuto && !reduceMotion.matches) {
          epochProgress += dt * 6.8;
          if (epochProgress > cycleEnd) epochProgress = 1;
        }

        const loopFade = epochProgress > totalEpochs + 4
          ? Math.max(0, 1 - (epochProgress - (totalEpochs + 4)) / 3)
          : Math.min(1, epochProgress / 1.6);

        const clampedProg = Math.min(totalEpochs - 1, Math.max(1, epochProgress));
        const baseIdx = Math.floor(clampedProg);
        const frac = clampedProg - baseIdx;

        // Subtle cinematic camera breathing + pointer parallax
        camX += (camTargetX - camX) * 0.05;
        camY += (camTargetY - camY) * 0.05;
        const driftX = reduceMotion.matches ? 0 : Math.sin(now * 0.00045) * 4 + camX * 8;
        const driftY = reduceMotion.matches ? 0 : Math.cos(now * 0.00038) * 2.5 + camY * 5;

        const left = 56, right = tw - 66, bottom = th - 38, top = 40;
        const depthX = 28 + driftX, depthY = -20 + driftY;
        const spanW = right - left, spanH = bottom - top;

        tCtx.save();
        tCtx.globalAlpha = 0.25 + 0.75 * loopFade;

        // Architectural 3D grid wall + floor plane
        tCtx.strokeStyle = 'rgba(242, 239, 233, 0.10)';
        tCtx.lineWidth = 1;
        for (let g = 0; g <= 4; g++) {
          const y = bottom - (g / 4) * spanH;
          tCtx.beginPath();
          tCtx.moveTo(left + depthX, y + depthY);
          tCtx.lineTo(right + depthX, y + depthY);
          tCtx.stroke();

          tCtx.beginPath();
          tCtx.moveTo(left, y);
          tCtx.lineTo(left + depthX, y + depthY);
          tCtx.stroke();
        }
        const floorG = tCtx.createLinearGradient(left, bottom, left + depthX, bottom + depthY);
        floorG.addColorStop(0, 'rgba(229, 169, 76, 0.09)');
        floorG.addColorStop(1, 'rgba(107, 196, 156, 0.03)');
        tCtx.fillStyle = floorG;
        tCtx.beginPath();
        tCtx.moveTo(left, bottom);
        tCtx.lineTo(left + depthX, bottom + depthY);
        tCtx.lineTo(right + depthX, bottom + depthY);
        tCtx.lineTo(right, bottom);
        tCtx.closePath();
        tCtx.fill();

        const draw3DRibbon = (values, zOff, cStart, cMid, cEnd, label, orbSprite) => {
          const ox = depthX * zOff, oy = depthY * zOff;
          let count = 0;
          for (let i = 0; i <= baseIdx; i++) {
            const x = left + (i / (totalEpochs - 1)) * spanW + ox;
            const y = bottom - values[i] * spanH + oy;
            ribbonPts[count][0] = x; ribbonPts[count][1] = y;
            ribbonDepthPts[count][0] = x + 5; ribbonDepthPts[count][1] = y - 3;
            count++;
          }
          if (frac > 0.001 && baseIdx < totalEpochs - 1) {
            const nextV = values[baseIdx] + (values[baseIdx + 1] - values[baseIdx]) * frac;
            const nextX = left + ((baseIdx + frac) / (totalEpochs - 1)) * spanW + ox;
            const nextY = bottom - nextV * spanH + oy;
            ribbonPts[count][0] = nextX; ribbonPts[count][1] = nextY;
            ribbonDepthPts[count][0] = nextX + 5; ribbonDepthPts[count][1] = nextY - 3;
            count++;
          }
          if (count < 2) return;

          // Volumetric area wash
          const fillG = tCtx.createLinearGradient(0, top + oy, 0, bottom + oy);
          fillG.addColorStop(0, cMid.replace('ALPHA', '0.26'));
          fillG.addColorStop(1, cEnd.replace('ALPHA', '0.02'));
          tCtx.fillStyle = fillG;
          tCtx.beginPath();
          tCtx.moveTo(ribbonPts[0][0], bottom + oy);
          drawSmoothPath(ribbonPts, count);
          tCtx.lineTo(ribbonPts[count - 1][0], bottom + oy);
          tCtx.closePath();
          tCtx.fill();

          // Soft 3D extruded depth rim
          tCtx.strokeStyle = cEnd.replace('ALPHA', '0.28');
          tCtx.lineWidth = 5;
          tCtx.lineCap = 'round';
          tCtx.beginPath();
          drawSmoothPath(ribbonDepthPts, count);
          tCtx.stroke();

          // Ambient outer bloom pass
          const lineG = tCtx.createLinearGradient(left + ox, 0, right + ox, 0);
          lineG.addColorStop(0, cStart);
          lineG.addColorStop(0.55, cMid.replace('ALPHA', '1'));
          lineG.addColorStop(1, cEnd.replace('ALPHA', '1'));

          tCtx.strokeStyle = cEnd.replace('ALPHA', '0.32');
          tCtx.lineWidth = 7;
          tCtx.lineCap = 'round';
          tCtx.beginPath();
          drawSmoothPath(ribbonPts, count);
          tCtx.stroke();

          // Crisp luminous core curve
          tCtx.strokeStyle = lineG;
          tCtx.lineWidth = 2.6;
          tCtx.lineCap = 'round';
          tCtx.beginPath();
          drawSmoothPath(ribbonPts, count);
          tCtx.stroke();

          // Vertical floor laser drop from leading tip
          const [lx, ly] = ribbonPts[count - 1];
          const laserG = tCtx.createLinearGradient(lx, ly, lx, bottom + oy);
          laserG.addColorStop(0, cEnd.replace('ALPHA', '0.45'));
          laserG.addColorStop(1, cEnd.replace('ALPHA', '0'));
          tCtx.strokeStyle = laserG;
          tCtx.lineWidth = 1;
          tCtx.beginPath();
          tCtx.moveTo(lx, ly);
          tCtx.lineTo(lx, bottom + oy);
          tCtx.stroke();

          // Pulsing cinematic orb at leading edge (sprite-cached)
          const rOrb = 15 * (1 + (reduceMotion.matches ? 0 : Math.sin(now * 0.0035) * 0.18));
          tCtx.drawImage(orbSprite, lx - rOrb, ly - rOrb, rOrb * 2, rOrb * 2);

          tCtx.fillStyle = '#F2EFE9';
          tCtx.font = '600 11px Inter, sans-serif';
          tCtx.textAlign = 'left';
          tCtx.fillText(label, lx + 11, ly + 4);
        };

        draw3DRibbon(lossCurve, 0.85, '#E67D62', 'rgba(230, 143, 117, ALPHA)', 'rgba(229, 169, 76, ALPHA)', 'Loss', orbLossSprite);
        draw3DRibbon(accCurve, 0.15, '#F2D79C', 'rgba(182, 214, 152, ALPHA)', 'rgba(107, 196, 156, ALPHA)', 'Accuracy', orbAccSprite);

        // Film-grade Epoch HUD top-left inside scene
        const dispEpoch = Math.min(totalEpochs, Math.round(clampedProg + 1));
        tCtx.fillStyle = 'rgba(242, 239, 233, 0.62)';
        tCtx.font = '600 10.5px "IBM Plex Mono", ui-monospace, monospace';
        tCtx.textAlign = 'left';
        tCtx.fillText(`EPOCH ${String(dispEpoch).padStart(2, '0')} / ${totalEpochs}`, left + depthX, 18);

        if (hoverEpoch >= 0) {
          const hx = left + (hoverEpoch / (totalEpochs - 1)) * spanW;
          tCtx.strokeStyle = 'rgba(242, 215, 156, 0.35)';
          tCtx.setLineDash([4, 4]);
          tCtx.beginPath();
          tCtx.moveTo(hx, top - 6);
          tCtx.lineTo(hx, bottom);
          tCtx.stroke();
          tCtx.setLineDash([]);
        }
        tCtx.restore();
      }
      if (!reduceMotion.matches && isTrainActive()) tRaf = requestAnimationFrame(drawTrain);
    };
    isTrainActive = observeCanvas(trainCanvas, () => {
      lastNow = performance.now();
      if (!tRaf && !reduceMotion.matches) tRaf = requestAnimationFrame(drawTrain);
    });
    tRaf = requestAnimationFrame(drawTrain);
    cleanups.push(() => {
      cancelAnimationFrame(tRaf);
      roTrain?.disconnect();
      window.removeEventListener('resize', resizeTrain);
      trainCanvas.removeEventListener('pointerenter', onTrainEnter);
      trainCanvas.removeEventListener('pointermove', onTrainMove);
      trainCanvas.removeEventListener('pointerleave', onTrainLeave);
    });
  }

  // 2. 3D Run Cards + Auto-Cycle
  const detailBox = root.querySelector('#es-3d-detail');
  const runCards = [...root.querySelectorAll('.es-3d-card')];
  const runsAutoBtn = root.querySelector('#es-runs-auto');
  let runIdx = 1;
  let runsAuto = !reduceMotion.matches;

  const selectRunCard = card => {
    runCards.forEach(c => c.classList.remove('is-selected'));
    card.classList.add('is-selected');
    const found = runExamples.find(r => r.id === card.dataset.runId);
    if (found && detailBox) detailBox.innerHTML = `<strong>${found.title}:</strong> ${found.summary}`;
  };
  runCards.forEach((card, i) => {
    let tiltRaf = 0, px = 0, py = 0;
    const paintCardTilt = () => {
      tiltRaf = 0;
      if (!card.isConnected) return;
      const r = card.getBoundingClientRect();
      const nx = ((px - r.left) / Math.max(1, r.width)) - 0.5;
      const ny = ((py - r.top) / Math.max(1, r.height)) - 0.5;
      card.style.setProperty('--gx', (px - r.left).toFixed(0) + 'px');
      card.style.setProperty('--gy', (py - r.top).toFixed(0) + 'px');
      card.style.transform = `perspective(1000px) rotateX(${(-ny * 13).toFixed(2)}deg) rotateY(${(nx * 15).toFixed(2)}deg) translateY(-5px)`;
    };
    card.addEventListener('pointermove', e => {
      if (reduceMotion.matches) return;
      px = e.clientX; py = e.clientY;
      if (!tiltRaf) tiltRaf = requestAnimationFrame(paintCardTilt);
    }, { passive: true });
    card.addEventListener('pointerleave', () => {
      cancelAnimationFrame(tiltRaf);
      tiltRaf = 0;
      card.style.transform = '';
    }, { passive: true });
    const pick = () => {
      runsAuto = false;
      runIdx = i;
      if (runsAutoBtn) { runsAutoBtn.setAttribute('aria-pressed', 'false'); runsAutoBtn.textContent = 'Auto-Cycle: OFF'; }
      selectRunCard(card);
    };
    card.addEventListener('click', pick);
    card.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
  });
  runsAutoBtn?.addEventListener('click', () => {
    runsAuto = !runsAuto;
    runsAutoBtn.setAttribute('aria-pressed', String(runsAuto));
    runsAutoBtn.textContent = runsAuto ? 'Auto-Cycle: ON' : 'Auto-Cycle: OFF';
  });
  const runsTimer = setInterval(() => {
    if (runsAuto && !document.hidden && !reduceMotion.matches) {
      runIdx = (runIdx + 1) % runCards.length;
      selectRunCard(runCards[runIdx]);
    }
  }, 3200);
  cleanups.push(() => clearInterval(runsTimer));

  // 3A. 3D Isometric Extruded Model Bars Canvas (Color Wave + Floating Sparks + Auto-Spotlight)
  const barsCanvas = root.querySelector('.es-3d-bars');
  const barsTip = root.querySelector('#es-3d-bars-tip');
  let cmpMode = 'rmse';
  let redrawBars = null;
  if (barsCanvas) {
    const bCtx = barsCanvas.getContext('2d');
    let bw = 0, bh = 0, hoveredBar = -1, barRaf = 0;
    let isBarsActive = () => !document.hidden;
    const heights = [0.2, 0.2, 0.2];
    const barHitRects = [];
    const barSparks = Array.from({ length: 14 }, (_, i) => ({ off: (i * 0.19) % 1, speed: 0.008 + (i % 4) * 0.003 }));

    let barsLast = 0, barsRenderLast = 0, barsRect = null;
    const resizeBars = () => {
      const dpr = getCanvasDpr(1.65);
      bw = barsCanvas.clientWidth || 380;
      bh = barsCanvas.clientHeight || 290;
      barsRect = null;
      const rw = Math.round(bw * dpr), rh = Math.round(bh * dpr);
      if (barsCanvas.width !== rw || barsCanvas.height !== rh) {
        barsCanvas.width = rw;
        barsCanvas.height = rh;
      }
      bCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resizeBars();
    const roBars = typeof ResizeObserver === 'function' ? new ResizeObserver(resizeBars) : null;
    roBars?.observe(barsCanvas);
    window.addEventListener('resize', resizeBars, { passive: true });

    const onBarEnter = () => { barsRect = barsCanvas.getBoundingClientRect(); };
    const onBarMove = e => {
      const r = barsRect || (barsRect = barsCanvas.getBoundingClientRect());
      const mx = e.clientX - r.left, my = e.clientY - r.top;
      let found = -1;
      for (let i = 0; i < barHitRects.length; i++) {
        const b = barHitRects[i];
        if (mx >= b.x - 10 && mx <= b.x + b.w + 26 && my >= b.y - 24 && my <= b.base) found = i;
      }
      hoveredBar = found;
      if (barsTip) {
        if (found >= 0) {
          const item = runExamples[found];
          barsTip.textContent = cmpMode === 'rmse'
            ? `${item.model}: $${item.rmse.toLocaleString()} avg error (Lower is better)`
            : `${item.model}: ${Math.round(item.r2 * 100)}% R² explained (Higher is better)`;
        } else {
          barsTip.textContent = 'Hover any 3D bar to inspect exact house-price score';
        }
      }
    };
    barsCanvas.addEventListener('pointerenter', onBarEnter, { passive: true });
    barsCanvas.addEventListener('pointermove', onBarMove, { passive: true });
    barsCanvas.addEventListener('pointerleave', () => {
      hoveredBar = -1;
      if (barsTip) barsTip.textContent = 'Hover any 3D bar to inspect exact house-price score';
    }, { passive: true });

    const drawBars = now => {
      barRaf = 0;
      if (!barsCanvas.isConnected) return;
      if (isBarsActive()) {
        if (simFrameMinMs && barsRenderLast && (now - barsRenderLast) < simFrameMinMs) {
          barRaf = requestAnimationFrame(drawBars);
          return;
        }
        const dtFactor = barsLast ? Math.min(2.5, Math.max(0.2, (now - barsLast) / 16.667)) : 1;
        barsLast = now;
        barsRenderLast = now;

        bCtx.clearRect(0, 0, bw, bh);
        const isRmse = cmpMode === 'rmse';
        const targets = runExamples.map(r => isRmse ? r.rmse / 34000 : r.r2);
        const barSmooth = 1 - Math.pow(0.9, dtFactor);
        for (let i = 0; i < 3; i++) {
          heights[i] = reduceMotion.matches ? targets[i] : heights[i] + (targets[i] - heights[i]) * barSmooth;
        }

        const autoSpot = reduceMotion.matches ? 2 : Math.floor((now / 2800) % 3);
        const base = bh - 46;
        const maxH = bh - 98;
        const dx = 22, dy = -14;
        const barW = Math.min(58, Math.max(36, (bw - 128) / 4));
        const gap = (bw - barW * 3 - 44) / 2;
        const startX = 28;
        const hueCycle = (now * 0.04) % 360;

        bCtx.strokeStyle = 'rgba(148, 163, 184, 0.16)';
        bCtx.lineWidth = 1;
        for (let g = 0; g <= 3; g++) {
          const gy = base - (g / 3) * maxH;
          bCtx.beginPath();
          bCtx.moveTo(16, gy);
          bCtx.lineTo(bw - 16, gy);
          bCtx.stroke();
        }

        barHitRects.length = 0;
        const floatIdle = reduceMotion.matches ? 0 : Math.sin(now * 0.0024) * 2.5;
        runExamples.forEach((run, i) => {
          const active = hoveredBar >= 0 ? hoveredBar === i : autoSpot === i;
          const h = Math.max(20, heights[i] * maxH + (active ? 8 + floatIdle : 0));
          const x = startX + i * (barW + Math.max(24, gap));
          const y = base - h;
          barHitRects.push({ x, y, w: barW, base });

          const hTop = active ? (185 + hueCycle * 0.35) % 360 : (258 + i * 24 + hueCycle * 0.2) % 360;
          const hBot = active ? (255 + hueCycle * 0.35) % 360 : (240 + i * 18) % 360;

          bCtx.fillStyle = active ? `hsla(${hTop}, 90%, 60%, 0.24)` : 'rgba(124, 92, 255, 0.14)';
          bCtx.beginPath();
          bCtx.ellipse(x + barW * 0.68, base + 7, barW * 0.66, 8, 0, 0, Math.PI * 2);
          bCtx.fill();

          const fg = bCtx.createLinearGradient(x, y, x, base);
          fg.addColorStop(0, `hsl(${hTop}, 92%, 62%)`);
          fg.addColorStop(1, `hsl(${hBot}, 68%, 26%)`);
          bCtx.fillStyle = fg;
          bCtx.fillRect(x, y, barW, h);

          bCtx.fillStyle = `hsl(${hBot}, 75%, 32%)`;
          bCtx.beginPath();
          bCtx.moveTo(x + barW, y);
          bCtx.lineTo(x + barW + dx, y + dy);
          bCtx.lineTo(x + barW + dx, base + dy);
          bCtx.lineTo(x + barW, base);
          bCtx.closePath();
          bCtx.fill();

          bCtx.fillStyle = `hsl(${hTop}, 96%, 78%)`;
          bCtx.beginPath();
          bCtx.moveTo(x, y);
          bCtx.lineTo(x + dx, y + dy);
          bCtx.lineTo(x + barW + dx, y + dy);
          bCtx.lineTo(x + barW, y);
          bCtx.closePath();
          bCtx.fill();

          if (active && !reduceMotion.matches) {
            for (let s = 0; s < 5; s++) {
              const sp = barSparks[(i * 5 + s) % barSparks.length];
              sp.off = (sp.off + sp.speed * dtFactor) % 1;
              const sx = x + barW * (0.2 + s * 0.18) + Math.sin(now * 0.004 + s) * 5;
              const sy = y - sp.off * 34;
              bCtx.fillStyle = `hsla(${(hTop + s * 20) % 360}, 95%, 76%, ${(1 - sp.off).toFixed(2)})`;
              bCtx.beginPath();
              bCtx.arc(sx, sy, 2.2, 0, Math.PI * 2);
              bCtx.fill();
            }
          }

          bCtx.fillStyle = active ? '#22D3EE' : '#F5F7FA';
          bCtx.font = '700 11.5px Inter, sans-serif';
          bCtx.textAlign = 'center';
          const valText = isRmse ? `$${(run.rmse / 1000).toFixed(1)}k` : `${Math.round(run.r2 * 100)}%`;
          bCtx.fillText(valText, x + barW * 0.5 + dx * 0.4, y + dy - 8);

          bCtx.fillStyle = active ? '#F5F7FA' : '#9BA7C2';
          bCtx.font = '500 11px Inter, sans-serif';
          bCtx.fillText(run.model.split(' ')[0], x + barW * 0.5, base + 22);
        });
      }
      if (!reduceMotion.matches && isBarsActive()) barRaf = requestAnimationFrame(drawBars);
    };
    isBarsActive = observeCanvas(barsCanvas, () => { barsLast = 0; if (!barRaf && !reduceMotion.matches) barRaf = requestAnimationFrame(drawBars); });
    redrawBars = () => { cancelAnimationFrame(barRaf); barRaf = requestAnimationFrame(drawBars); };
    barRaf = requestAnimationFrame(drawBars);
    cleanups.push(() => {
      cancelAnimationFrame(barRaf);
      roBars?.disconnect();
      window.removeEventListener('resize', resizeBars);
      barsCanvas.removeEventListener('pointerenter', onBarEnter);
      barsCanvas.removeEventListener('pointermove', onBarMove);
    });
  }

  root.querySelectorAll('[data-cmp-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      cmpMode = btn.dataset.cmpMode;
      root.querySelectorAll('[data-cmp-mode]').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
      if (barsTip) barsTip.textContent = cmpMode === 'rmse' ? 'Showing Prediction Error (RMSE · Lower is better)' : 'Showing Explained Score (R² · Higher is better)';
      if (reduceMotion.matches) redrawBars?.();
    });
  });

  // 3B. True Painter-Sorted Shaded 3D Hyperparameter Landscape Surface
  const surfCanvas = root.querySelector('.es-3d-surface');
  const surfTip = root.querySelector('#es-3d-surface-tip');
  if (surfCanvas) {
    const sCtx = surfCanvas.getContext('2d');
    let sw = 0, sh = 0, sYaw = 0.62, sPitch = 0.52, tYaw = 0.62, tPitch = 0.52, sRaf = 0;
    let sLast = 0, sRenderLast = 0, surfRect = null;
    let isSurfActive = () => !document.hidden;

    const peakSprite = document.createElement('canvas');
    peakSprite.width = peakSprite.height = 44;
    const pkCtx = peakSprite.getContext('2d');
    if (pkCtx) {
      const g = pkCtx.createRadialGradient(22, 22, 1, 22, 22, 22);
      g.addColorStop(0, '#FFFFFF');
      g.addColorStop(0.35, '#22D3EE');
      g.addColorStop(1, 'rgba(34, 211, 238, 0)');
      pkCtx.fillStyle = g;
      pkCtx.fillRect(0, 0, 44, 44);
    }

    const surfN = 13;
    const surfPts = Array.from({ length: surfN + 1 }, () =>
      Array.from({ length: surfN + 1 }, () => ({ sx: 0, sy: 0, z: 0, val: 0 }))
    );
    const surfQuads = Array.from({ length: surfN * surfN }, () => ({ a: null, b: null, c: null, d: null, zAvg: 0, valAvg: 0 }));

    const resizeSurf = () => {
      const dpr = getCanvasDpr(1.65);
      sw = surfCanvas.clientWidth || 400;
      sh = surfCanvas.clientHeight || 290;
      surfRect = null;
      const rw = Math.round(sw * dpr), rh = Math.round(sh * dpr);
      if (surfCanvas.width !== rw || surfCanvas.height !== rh) {
        surfCanvas.width = rw;
        surfCanvas.height = rh;
      }
      sCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resizeSurf();
    const roSurf = typeof ResizeObserver === 'function' ? new ResizeObserver(resizeSurf) : null;
    roSurf?.observe(surfCanvas);
    window.addEventListener('resize', resizeSurf, { passive: true });

    const onSurfEnter = () => { surfRect = surfCanvas.getBoundingClientRect(); };
    const onSurfMove = e => {
      if (reduceMotion.matches) return;
      const r = surfRect || (surfRect = surfCanvas.getBoundingClientRect());
      const nx = (e.clientX - r.left) / Math.max(1, r.width) - 0.5;
      const ny = (e.clientY - r.top) / Math.max(1, r.height) - 0.5;
      tYaw = 0.62 + nx * 1.1;
      tPitch = 0.52 - ny * 0.4;
      if (surfTip) {
        const trees = Math.max(20, Math.min(200, Math.round((nx + 0.5) * 180 + 20)));
        const depth = Math.max(2, Math.min(16, Math.round((0.5 - ny) * 14 + 2)));
        const estR2 = Math.min(93, Math.max(72, Math.round(74 + 18 * Math.exp(-Math.pow((trees - 130) / 70, 2) - Math.pow((depth - 10) / 5, 2)))));
        surfTip.textContent = `Trees: ${trees} · Depth: ${depth} → Est. Score ${estR2}%`;
      }
    };
    const onSurfLeave = () => {
      tYaw = 0.62; tPitch = 0.52;
      if (surfTip) surfTip.textContent = 'Move cursor to orbit 3D shaded accuracy surface · Peak R² 0.92';
    };
    surfCanvas.addEventListener('pointerenter', onSurfEnter, { passive: true });
    surfCanvas.addEventListener('pointermove', onSurfMove, { passive: true });
    surfCanvas.addEventListener('pointerleave', onSurfLeave, { passive: true });

    const drawSurf = now => {
      sRaf = 0;
      if (!surfCanvas.isConnected) return;
      if (isSurfActive()) {
        if (simFrameMinMs && sRenderLast && (now - sRenderLast) < simFrameMinMs) {
          sRaf = requestAnimationFrame(drawSurf);
          return;
        }
        const dtFactor = sLast ? Math.min(2.5, Math.max(0.2, (now - sLast) / 16.667)) : 1;
        sLast = now;
        sRenderLast = now;

        sCtx.clearRect(0, 0, sw, sh);
        const wave = reduceMotion.matches ? 0 : now * 0.0018;
        const hueShift = (now * 0.03) % 360;
        const sSmooth = 1 - Math.pow(0.93, dtFactor);
        sYaw += (tYaw + (reduceMotion.matches ? 0 : Math.sin(wave * 0.28) * 0.2) - sYaw) * sSmooth;
        sPitch += (tPitch - sPitch) * sSmooth;

        const cy = Math.cos(sYaw), sy = Math.sin(sYaw);
        const cx = Math.cos(sPitch), sx = Math.sin(sPitch);
        const baseScale = Math.min(sw, sh) * 0.95;

        let peakX = 0, peakY = 0, bestVal = -Infinity;
        for (let i = 0; i <= surfN; i++) {
          const u = (i / surfN) * 2 - 1;
          const x = u * 1.18;
          for (let j = 0; j <= surfN; j++) {
            const v = (j / surfN) * 2 - 1;
            const z = v * 1.18;
            const peak = Math.exp(-((u - 0.16) ** 2 + (v + 0.14) ** 2) * 2.3) * 0.98;
            const ripple = Math.sin(u * 3.4 + wave) * Math.cos(v * 3.2 - wave * 0.8) * 0.07;
            const val = peak + ripple;
            const y = -val + 0.28;
            const x1 = x * cy - z * sy, z1 = x * sy + z * cy;
            const y2 = y * cx - z1 * sx, z2 = y * sx + z1 * cx;
            const scale = baseScale / (3.7 - z2);
            const pt = surfPts[i][j];
            pt.sx = sw * 0.5 + x1 * scale;
            pt.sy = sh * 0.6 + y2 * scale;
            pt.z = z2;
            pt.val = val;
            if (val > bestVal) { bestVal = val; peakX = pt.sx; peakY = pt.sy; }
          }
        }

        let qi = 0;
        for (let i = 0; i < surfN; i++) {
          for (let j = 0; j < surfN; j++) {
            const a = surfPts[i][j], b = surfPts[i + 1][j], c = surfPts[i + 1][j + 1], d = surfPts[i][j + 1];
            const q = surfQuads[qi++];
            q.a = a; q.b = b; q.c = c; q.d = d;
            q.zAvg = (a.z + b.z + c.z + d.z) * 0.25;
            q.valAvg = (a.val + b.val + c.val + d.val) * 0.25;
          }
        }
        surfQuads.sort((q1, q2) => q1.zAvg - q2.zAvg);

        sCtx.lineWidth = 0.85;
        for (let k = 0; k < surfQuads.length; k++) {
          const q = surfQuads[k];
          const norm = Math.max(0, Math.min(1, q.valAvg));
          const hue = Math.round(275 - norm * 115 + hueShift * 0.22 + 360) % 360;
          const light = Math.round(22 + norm * 36);
          sCtx.fillStyle = `hsla(${hue}, 86%, ${light}%, 0.78)`;
          sCtx.strokeStyle = `hsla(${(hue + 18) % 360}, 95%, ${light + 18}%, 0.45)`;
          sCtx.beginPath();
          sCtx.moveTo(q.a.sx, q.a.sy);
          sCtx.lineTo(q.b.sx, q.b.sy);
          sCtx.lineTo(q.c.sx, q.c.sy);
          sCtx.lineTo(q.d.sx, q.d.sy);
          sCtx.closePath();
          sCtx.fill();
          sCtx.stroke();
        }

        if (bestVal > -Infinity) {
          sCtx.drawImage(peakSprite, peakX - 22, peakY - 22, 44, 44);
          sCtx.fillStyle = '#F5F7FA';
          sCtx.font = '700 11px Inter, sans-serif';
          sCtx.fillText('Optimal Peak · 92%', peakX + 10, peakY - 10);
        }
      }
      if (!reduceMotion.matches && isSurfActive()) sRaf = requestAnimationFrame(drawSurf);
    };
    isSurfActive = observeCanvas(surfCanvas, () => { sLast = 0; if (!sRaf && !reduceMotion.matches) sRaf = requestAnimationFrame(drawSurf); });
    sRaf = requestAnimationFrame(drawSurf);
    cleanups.push(() => {
      cancelAnimationFrame(sRaf);
      roSurf?.disconnect();
      window.removeEventListener('resize', resizeSurf);
      surfCanvas.removeEventListener('pointerenter', onSurfEnter);
      surfCanvas.removeEventListener('pointermove', onSurfMove);
      surfCanvas.removeEventListener('pointerleave', onSurfLeave);
    });
  }

  // 4. AI Documentation 3D Sheet + Scan Beam
  const docPreview = root.querySelector('#es-doc-preview');
  const renderDoc = (mode, scan = false) => {
    if (!docPreview) return;
    if (scan) {
      docPreview.classList.remove('is-scanning');
      void docPreview.offsetWidth;
      docPreview.classList.add('is-scanning');
    }
    if (mode === 'raw') {
      docPreview.innerHTML = `<pre>{\n  "experiment": "House Prices · Forest",\n  "model": "Random Forest",\n  "inputs": ["Size", "Bedrooms", "Neighborhood"],\n  "evaluation": "80/20 test split",\n  "metrics": { "rmse": 24500, "r2": 0.89 }\n}</pre>`;
    } else {
      docPreview.innerHTML = `<h4>Structured Comparison Summary (Example)</h4>
        <p style="margin:0">Adding neighborhood location and switching to Random Forest reduced average prediction error from <strong>$32,000</strong> to <strong>$24,500</strong> (23% improvement).</p>
        <ul><li><strong>Setup verified:</strong> Tested on the same 20% hold-out split.</li><li><strong>PDF ready:</strong> Exports with 3D comparison charts and summary tables.</li></ul>`;
    }
  };
  root.querySelectorAll('[data-doc-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      root.querySelectorAll('[data-doc-mode]').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
      renderDoc(btn.dataset.docMode, true);
    });
  });
  renderDoc('report', false);

  // 5. Project Stack Explorer + Auto-Rotate
  const projList = root.querySelector('#es-proj-list');
  const projTabs = [...root.querySelectorAll('[data-proj]')];
  const projAutoBtn = root.querySelector('#es-proj-auto');
  const projKeys = ['houses', 'students', 'spam'];
  let projIdx = 0;
  let projAuto = !reduceMotion.matches;

  const renderProj = key => {
    const items = sampleProjects[key] || [];
    projTabs.forEach(b => b.classList.toggle('is-active', b.dataset.proj === key));
    if (projList) projList.innerHTML = items.map(item =>
      `<div class="es-proj-row"><div><strong>${item.name}</strong><small>${item.model}</small></div><span class="es-proj-score">${item.score}</span><span class="es-proj-meter"><i style="width:${item.pct}%"></i></span></div>`
    ).join('');
  };
  projTabs.forEach((btn, i) => {
    btn.addEventListener('click', () => {
      projAuto = false;
      projIdx = i;
      if (projAutoBtn) { projAutoBtn.setAttribute('aria-pressed', 'false'); projAutoBtn.textContent = 'Auto-Rotate: OFF'; }
      renderProj(btn.dataset.proj);
    });
  });
  projAutoBtn?.addEventListener('click', () => {
    projAuto = !projAuto;
    projAutoBtn.setAttribute('aria-pressed', String(projAuto));
    projAutoBtn.textContent = projAuto ? 'Auto-Rotate: ON' : 'Auto-Rotate: OFF';
  });
  renderProj('houses');
  const projTimer = setInterval(() => {
    if (projAuto && !document.hidden && !reduceMotion.matches) {
      projIdx = (projIdx + 1) % projKeys.length;
      renderProj(projKeys[projIdx]);
    }
  }, 3500);
  cleanups.push(() => clearInterval(projTimer));

  // 6. Performance Metrics + Automated 3D Bounding Cube Classifier
  const slider = root.querySelector('#es-metric-slider');
  const simAcc = root.querySelector('#es-sim-acc');
  const simErr = root.querySelector('#es-sim-err');
  const scatterTip = root.querySelector('#es-3d-scatter-tip');
  const scatAutoBtn = root.querySelector('#es-scat-auto');
  const presets = {
    '1': ['74%', '$32,000', 'Baseline: boundary tilts loosely, points overlap'],
    '2': ['86%', '$24,500', 'Balanced: clearer 3D margin between clusters'],
    '3': ['95%', '$19,200', 'Well-tuned: clean 3D hyperplane separates clusters cleanly']
  };
  let tuningLevel = 2;
  let scatAuto = !reduceMotion.matches;
  let redrawScat = null;

  const applyTuning = val => {
    tuningLevel = Number(val) || 2;
    if (slider) slider.value = String(tuningLevel);
    const [acc, err, note] = presets[String(tuningLevel)] || presets['2'];
    if (simAcc) simAcc.textContent = acc;
    if (simErr) simErr.textContent = err;
    if (scatterTip) scatterTip.textContent = note;
    if (reduceMotion.matches) redrawScat?.();
  };
  slider?.addEventListener('input', () => {
    scatAuto = false;
    if (scatAutoBtn) { scatAutoBtn.setAttribute('aria-pressed', 'false'); scatAutoBtn.textContent = 'Auto-Optimize: OFF'; }
    applyTuning(slider.value);
  });
  scatAutoBtn?.addEventListener('click', () => {
    scatAuto = !scatAuto;
    scatAutoBtn.setAttribute('aria-pressed', String(scatAuto));
    scatAutoBtn.textContent = scatAuto ? 'Auto-Optimize: ON' : 'Auto-Optimize: OFF';
  });
  const scatTimer = setInterval(() => {
    if (scatAuto && !document.hidden && !reduceMotion.matches) {
      applyTuning((tuningLevel % 3) + 1);
    }
  }, 2600);
  cleanups.push(() => clearInterval(scatTimer));

  const scatCanvas = root.querySelector('.es-3d-scatter');
  if (scatCanvas) {
    const scCtx = scatCanvas.getContext('2d');
    const cloud = Array.from({ length: 36 }, (_, i) => {
      const cls = i < 18 ? -1 : 1;
      return {
        x: cls * (0.42 + ((i * 7) % 10) * 0.05),
        y: (Math.sin(i * 2.1) * 0.55) + cls * 0.14,
        z: Math.cos(i * 1.7) * 0.65,
        cls,
        noise: (i % 6 === 0) ? -cls * 0.44 : 0
      };
    });
    let scYaw = 0.45, scPitch = 0.28, stYaw = 0.45, stPitch = 0.28, scW = 0, scH = 0, scRaf = 0;
    let scLast = 0, scRenderLast = 0, scatRect = null;
    let isScatActive = () => !document.hidden;

    const makeSphereSprite = midColor => {
      const c = document.createElement('canvas');
      c.width = c.height = 32;
      const gctx = c.getContext('2d');
      if (gctx) {
        const g = gctx.createRadialGradient(11.2, 11.2, 1, 16, 16, 16);
        g.addColorStop(0, '#FFFFFF');
        g.addColorStop(0.42, midColor);
        g.addColorStop(1, '#14152A');
        gctx.fillStyle = g;
        gctx.beginPath();
        gctx.arc(16, 16, 16, 0, Math.PI * 2);
        gctx.fill();
      }
      return c;
    };
    const sprPink = makeSphereSprite('#F472B6');
    const sprCyan = makeSphereSprite('#22D3EE');
    const sprViolet = makeSphereSprite('#9B82FF');
    const scatRendered = cloud.map(() => ({ sx: 0, sy: 0, z: 0, scale: 1, cls: 1, misfit: false }));

    const resizeScat = () => {
      const dpr = getCanvasDpr(1.65);
      scW = scatCanvas.clientWidth || 380;
      scH = scatCanvas.clientHeight || 290;
      scatRect = null;
      const rw = Math.round(scW * dpr), rh = Math.round(scH * dpr);
      if (scatCanvas.width !== rw || scatCanvas.height !== rh) {
        scatCanvas.width = rw;
        scatCanvas.height = rh;
      }
      scCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resizeScat();
    const roScat = typeof ResizeObserver === 'function' ? new ResizeObserver(resizeScat) : null;
    roScat?.observe(scatCanvas);
    window.addEventListener('resize', resizeScat, { passive: true });

    const onScatEnter = () => { scatRect = scatCanvas.getBoundingClientRect(); };
    const onScatMove = e => {
      if (reduceMotion.matches) return;
      const r = scatRect || (scatRect = scatCanvas.getBoundingClientRect());
      stYaw = ((e.clientX - r.left) / Math.max(1, r.width) - 0.5) * 1.25;
      stPitch = -((e.clientY - r.top) / Math.max(1, r.height) - 0.5) * 0.7 + 0.28;
    };
    scatCanvas.addEventListener('pointerenter', onScatEnter, { passive: true });
    scatCanvas.addEventListener('pointermove', onScatMove, { passive: true });

    const drawScat = now => {
      scRaf = 0;
      if (!scatCanvas.isConnected) return;
      if (isScatActive()) {
        if (simFrameMinMs && scRenderLast && (now - scRenderLast) < simFrameMinMs) {
          scRaf = requestAnimationFrame(drawScat);
          return;
        }
        const dtFactor = scLast ? Math.min(2.5, Math.max(0.2, (now - scLast) / 16.667)) : 1;
        scLast = now;
        scRenderLast = now;

        scCtx.clearRect(0, 0, scW, scH);
        const auto = reduceMotion.matches ? 0 : now * 0.00042;
        const scSmooth = 1 - Math.pow(0.94, dtFactor);
        scYaw += (stYaw + auto - scYaw) * scSmooth;
        scPitch += (stPitch - scPitch) * scSmooth;

        const proj = (x, y, z) => {
          const cy = Math.cos(scYaw), sy = Math.sin(scYaw);
          const x1 = x * cy - z * sy, z1 = x * sy + z * cy;
          const cx = Math.cos(scPitch), sx = Math.sin(scPitch);
          const y2 = y * cx - z1 * sx, z2 = y * sx + z1 * cx;
          const scale = (Math.min(scW, scH) * 0.72) / (3.45 - z2);
          return { sx: scW * 0.5 + x1 * scale, sy: scH * 0.52 + y2 * scale, z: z2, scale };
        };

        // 3D Wireframe Bounding Cube
        const c = 0.94;
        const corners = [
          proj(-c, -c, -c), proj(c, -c, -c), proj(c, c, -c), proj(-c, c, -c),
          proj(-c, -c, c), proj(c, -c, c), proj(c, c, c), proj(-c, c, c)
        ];
        const boxEdges = [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]];
        scCtx.strokeStyle = 'rgba(148, 163, 184, 0.2)';
        scCtx.lineWidth = 1;
        for (const [a, b] of boxEdges) {
          scCtx.beginPath();
          scCtx.moveTo(corners[a].sx, corners[a].sy);
          scCtx.lineTo(corners[b].sx, corners[b].sy);
          scCtx.stroke();
        }

        // Translucent Multi-Hue Hyperplane
        const tilt = (2 - tuningLevel) * 0.24;
        const pWave = reduceMotion.matches ? 0 : Math.sin(now * 0.002) * 0.05;
        const planePts = [
          proj(-0.08 + pWave, -0.84, -0.84 + tilt),
          proj(0.08 - pWave, 0.84, -0.84 - tilt),
          proj(0.08 + pWave, 0.84, 0.84 - tilt),
          proj(-0.08 - pWave, -0.84, 0.84 + tilt)
        ];
        const pGrad = scCtx.createLinearGradient(planePts[0].sx, planePts[0].sy, planePts[2].sx, planePts[2].sy);
        pGrad.addColorStop(0, 'rgba(124, 92, 255, 0.24)');
        pGrad.addColorStop(0.5, 'rgba(34, 211, 238, 0.22)');
        pGrad.addColorStop(1, 'rgba(236, 72, 153, 0.2)');
        scCtx.fillStyle = pGrad;
        scCtx.strokeStyle = 'rgba(34, 211, 238, 0.56)';
        scCtx.lineWidth = 1.3;
        scCtx.beginPath();
        planePts.forEach((p, idx) => idx === 0 ? scCtx.moveTo(p.sx, p.sy) : scCtx.lineTo(p.sx, p.sy));
        scCtx.closePath();
        scCtx.fill();
        scCtx.stroke();

        const spreadNoise = tuningLevel === 1 ? 1 : tuningLevel === 2 ? 0.35 : 0;
        const scCy = Math.cos(scYaw), scSy = Math.sin(scYaw);
        const scCx = Math.cos(scPitch), scSx = Math.sin(scPitch);
        const scBaseScale = Math.min(scW, scH) * 0.72;
        for (let i = 0; i < cloud.length; i++) {
          const p = cloud[i];
          const px = p.x + p.noise * spreadNoise;
          const x1 = px * scCy - p.z * scSy, z1 = px * scSy + p.z * scCy;
          const y2 = p.y * scCx - z1 * scSx, z2 = p.y * scSx + z1 * scCx;
          const scale = scBaseScale / (3.45 - z2);
          const slot = scatRendered[i];
          slot.sx = scW * 0.5 + x1 * scale;
          slot.sy = scH * 0.52 + y2 * scale;
          slot.z = z2;
          slot.scale = scale;
          slot.cls = p.cls;
          slot.misfit = Math.abs(p.noise * spreadNoise) > 0.1;
        }
        scatRendered.sort((a, b) => a.z - b.z);

        for (let i = 0; i < scatRendered.length; i++) {
          const pt = scatRendered[i];
          const r = Math.max(3.8, pt.scale * 0.056);
          const sp = pt.misfit ? sprPink : (pt.cls > 0 ? sprCyan : sprViolet);
          scCtx.drawImage(sp, pt.sx - r, pt.sy - r, r * 2, r * 2);
        }
      }
      if (!reduceMotion.matches && isScatActive()) scRaf = requestAnimationFrame(drawScat);
    };
    isScatActive = observeCanvas(scatCanvas, () => { scLast = 0; if (!scRaf && !reduceMotion.matches) scRaf = requestAnimationFrame(drawScat); });
    redrawScat = () => { cancelAnimationFrame(scRaf); scRaf = requestAnimationFrame(drawScat); };
    scRaf = requestAnimationFrame(drawScat);
    cleanups.push(() => {
      cancelAnimationFrame(scRaf);
      roScat?.disconnect();
      window.removeEventListener('resize', resizeScat);
      scatCanvas.removeEventListener('pointerenter', onScatEnter);
      scatCanvas.removeEventListener('pointermove', onScatMove);
    });
  }

  // Big Hero 3D ML Core Engine (Switchable Architectures + Perspective Floor Grid + Chromatic Waves + Click Shockwaves)
  const canvas = root.querySelector('.es-nn-canvas');
  const heroEpoch = root.querySelector('#es-hero-epoch');
  const heroLoss = root.querySelector('#es-hero-loss');
  const heroAcc = root.querySelector('#es-hero-acc');
  const heroAutoBtn = root.querySelector('#es-hero-auto');
  const heroPulseBtn = root.querySelector('#es-hero-pulse');

  if (canvas) {
    const ctx = canvas.getContext('2d');
    let arch = 'mesh';
    let autoPulse = !reduceMotion.matches;
    let nodes = [];
    let edges = [];
    let particles = [];
    const shockwaves = [];

    const buildArchitecture = kind => {
      arch = kind;
      nodes = [];
      edges = [];
      if (kind === 'mesh') {
        const layerSizes = [5, 8, 9, 7, 4];
        layerSizes.forEach((count, lIdx) => {
          const lx = (lIdx / (layerSizes.length - 1) - 0.5) * 3.1;
          for (let i = 0; i < count; i++) {
            const angle = (i / count) * Math.PI * 2 + lIdx * 0.45;
            const ring = lIdx === 2 ? 1.02 : (0.68 + (i % 2) * 0.28);
            const ly = (lIdx === 0 || lIdx === 4) ? ((i / (count - 1)) - 0.5) * 1.65 : Math.sin(angle) * ring;
            const lz = (lIdx === 0 || lIdx === 4) ? Math.sin(lIdx + i * 1.1) * 0.48 : Math.cos(angle) * ring;
            nodes.push({ x: lx, y: ly, z: lz, layer: lIdx, pulse: 0 });
          }
        });
      } else if (kind === 'transformer') {
        for (let ringIdx = 0; ringIdx < 4; ringIdx++) {
          const ly = (ringIdx / 3 - 0.5) * 2.1;
          const cnt = 8;
          for (let i = 0; i < cnt; i++) {
            const a = (i / cnt) * Math.PI * 2 + ringIdx * 0.38;
            const rad = ringIdx === 1 || ringIdx === 2 ? 1.08 : 0.84;
            nodes.push({ x: Math.cos(a) * rad * 1.15, y: ly, z: Math.sin(a) * rad * 1.15, layer: ringIdx, pulse: 0 });
          }
        }
      } else {
        for (let i = 0; i < 30; i++) {
          const t = (i / 29 - 0.5) * Math.PI * 3.2;
          const strand = i % 2 === 0 ? 1 : -1;
          const lx = ((i / 29) - 0.5) * 3.15;
          nodes.push({ x: lx, y: Math.sin(t) * 0.92 * strand, z: Math.cos(t) * 0.92 * strand, layer: Math.floor(i / 6), pulse: 0 });
        }
      }

      if (kind === 'helix') {
        for (let i = 0; i < nodes.length - 1; i++) {
          edges.push({ from: i, to: i + 1 });
          if (i + 2 < nodes.length) edges.push({ from: i, to: i + 2 });
          if (i + 5 < nodes.length && i % 3 === 0) edges.push({ from: i, to: i + 5 });
        }
      } else {
        for (let i = 0; i < nodes.length; i++) {
          for (let j = 0; j < nodes.length; j++) {
            if (nodes[j].layer === nodes[i].layer + 1 && ((i + j) % 2 === 0 || nodes[i].layer >= 2)) {
              edges.push({ from: i, to: j });
            }
          }
        }
      }

      particles = Array.from({ length: 56 }, (_, i) => ({
        edge: i % Math.max(1, edges.length),
        t: (i / 56),
        speed: 0.0075 + (i % 5) * 0.0022,
        hueOffset: i * 19
      }));
    };
    buildArchitecture('mesh');

    root.querySelectorAll('[data-arch]').forEach(btn => {
      btn.addEventListener('click', () => {
        root.querySelectorAll('[data-arch]').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
        buildArchitecture(btn.dataset.arch);
        shockwaves.push({ sx: cw * 0.5, sy: ch * 0.48, r: 10, alpha: 1, hue: 190 });
        if (reduceMotion.matches) { cancelAnimationFrame(rafId); rafId = requestAnimationFrame(drawFrame); }
      });
    });

    const triggerColorBurst = (sx = cw * 0.5, sy = ch * 0.48) => {
      shockwaves.push({ sx, sy, r: 12, alpha: 1, hue: (performance.now() * 0.1) % 360 });
      for (let i = 0; i < nodes.length; i++) nodes[i].pulse = 1;
      for (let i = 0; i < Math.min(18, particles.length); i++) {
        particles[i].speed = 0.022;
        setTimeout(() => { if (particles[i]) particles[i].speed = 0.009 + (i % 4) * 0.002; }, 750);
      }
    };

    heroPulseBtn?.addEventListener('click', () => triggerColorBurst());
    heroAutoBtn?.addEventListener('click', () => {
      autoPulse = !autoPulse;
      heroAutoBtn.setAttribute('aria-pressed', String(autoPulse));
      heroAutoBtn.textContent = autoPulse ? 'Auto-Pulse: ON' : 'Auto-Pulse: OFF';
    });

    let yaw = 0.25, pitch = 0.16, targetYaw = 0.25, targetPitch = 0.16;
    let dragStart = null, cw = 0, ch = 0, rafId = 0, isHeroActive = () => !document.hidden;
    let fluidSpeed = 0, lastFluidX = 0, lastFluidY = 0;
    let heroLast = 0, heroRenderLast = 0, heroRect = null;
    const heroRipples = [];

    // 72-bucket lazy hue sprite cache (~5° steps): replaces ~90 radial gradient allocs/frame with crisp cached drawImage blits
    const haloSprites = new Array(72);
    const sphereSprites = new Array(72);
    const getHaloSprite = bucket => {
      let sp = haloSprites[bucket];
      if (sp) return sp;
      sp = document.createElement('canvas');
      sp.width = sp.height = 48;
      const gctx = sp.getContext('2d');
      if (gctx) {
        const g = gctx.createRadialGradient(24, 24, 2, 24, 24, 24);
        g.addColorStop(0, `hsla(${bucket * 5}, 95%, 66%, 0.72)`);
        g.addColorStop(1, 'rgba(7, 9, 17, 0)');
        gctx.fillStyle = g;
        gctx.fillRect(0, 0, 48, 48);
      }
      haloSprites[bucket] = sp;
      return sp;
    };
    const getSphereSprite = bucket => {
      let sp = sphereSprites[bucket];
      if (sp) return sp;
      sp = document.createElement('canvas');
      sp.width = sp.height = 32;
      const gctx = sp.getContext('2d');
      if (gctx) {
        const g = gctx.createRadialGradient(10.4, 10.4, 1.8, 16, 16, 16);
        g.addColorStop(0, '#FFFFFF');
        g.addColorStop(0.38, `hsl(${bucket * 5}, 92%, 64%)`);
        g.addColorStop(1, '#14132C');
        gctx.fillStyle = g;
        gctx.beginPath();
        gctx.arc(16, 16, 16, 0, Math.PI * 2);
        gctx.fill();
      }
      sphereSprites[bucket] = sp;
      return sp;
    };
    const projPool = [];
    const sortedPool = [];

    const onStageDown = e => {
      if (reduceMotion.matches) return;
      heroRect = canvas.getBoundingClientRect();
      dragStart = { x: e.clientX, y: e.clientY, yaw: targetYaw, pitch: targetPitch, moved: false };
    };
    const onStageMove = e => {
      if (reduceMotion.matches || (!dragStart && !isHeroActive())) return;
      const r = heroRect || (heroRect = canvas.getBoundingClientRect());
      const rx = e.clientX - r.left, ry = e.clientY - r.top;
      if (!dragStart && (rx < -40 || ry < -40 || rx > r.width + 40 || ry > r.height + 40)) return;
      const nx = rx / Math.max(1, r.width) - 0.5;
      const ny = ry / Math.max(1, r.height) - 0.5;
      fluidSpeed = Math.min(2, Math.hypot(rx - lastFluidX, ry - lastFluidY) * 0.035);
      lastFluidX = rx; lastFluidY = ry;
      if (heroRipples.length < 6 && fluidSpeed > 0.35 && Math.random() < 0.3) {
        heroRipples.push({ x: nx * 3.5, z: ny * 3.5, r: 0.15, amp: 0.85 });
      }
      if (dragStart) {
        if (Math.hypot(e.clientX - dragStart.x, e.clientY - dragStart.y) > 4) dragStart.moved = true;
        targetYaw = dragStart.yaw + (e.clientX - dragStart.x) * 0.008;
        targetPitch = Math.max(-0.9, Math.min(0.9, dragStart.pitch + (e.clientY - dragStart.y) * 0.006));
      } else {
        targetYaw = nx * 0.9;
        targetPitch = -ny * 0.5;
      }
    };
    const onStageUp = e => {
      const r = heroRect || (heroRect = canvas.getBoundingClientRect());
      if (dragStart && !dragStart.moved) {
        triggerColorBurst(e.clientX - r.left, e.clientY - r.top);
      }
      dragStart = null;
    };
    const onStageLeave = () => {
      if (!dragStart) { targetYaw = 0.25; targetPitch = 0.16; }
    };
    const invalidateHeroRect = () => { heroRect = null; };

    canvas.addEventListener('pointerdown', onStageDown, { passive: true });
    window.addEventListener('pointermove', onStageMove, { passive: true });
    window.addEventListener('pointerup', onStageUp, { passive: true });
    window.addEventListener('scroll', invalidateHeroRect, { passive: true });
    canvas.addEventListener('pointerleave', onStageLeave, { passive: true });

    const resize = () => {
      const dpr = getCanvasDpr(1.65);
      cw = canvas.clientWidth || 640;
      ch = canvas.clientHeight || 540;
      heroRect = null;
      const rw = Math.round(cw * dpr), rh = Math.round(ch * dpr);
      if (canvas.width !== rw || canvas.height !== rh) {
        canvas.width = rw;
        canvas.height = rh;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const roHero = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
    roHero?.observe(canvas);
    window.addEventListener('resize', resize, { passive: true });

    const project = (x, y, z, rotY, rotX) => {
      const cy = Math.cos(rotY), sy = Math.sin(rotY);
      const x1 = x * cy - z * sy, z1 = x * sy + z * cy;
      const cx = Math.cos(rotX), sx = Math.sin(rotX);
      const y2 = y * cx - z1 * sx, z2 = y * sx + z1 * cx;
      const dist = 4.35;
      const scale = (Math.min(cw, ch) * 0.72) / (dist - z2);
      return { sx: cw * 0.5 + x1 * scale, sy: ch * 0.5 + y2 * scale, scale, z: z2 };
    };

    const drawRing = (rad, tiltX, tiltZ, spin, hue) => {
      ctx.beginPath();
      const segs = 56;
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2 + spin;
        const rx = Math.cos(a) * rad;
        const ry = Math.sin(a) * rad * Math.sin(tiltX);
        const rz = Math.sin(a) * rad * Math.cos(tiltX) + Math.cos(a) * tiltZ;
        const p = project(rx, ry, rz, yaw, pitch);
        i === 0 ? ctx.moveTo(p.sx, p.sy) : ctx.lineTo(p.sx, p.sy);
      }
      ctx.strokeStyle = `hsla(${hue % 360}, 92%, 66%, 0.28)`;
      ctx.lineWidth = 1.2;
      ctx.stroke();
    };

    // Octahedral spinning core inside center
    const coreVerts = [[0,0.44,0],[0,-0.44,0],[0.44,0,0],[-0.44,0,0],[0,0,0.44],[0,0,-0.44]];
    const coreEdges = [[0,2],[0,3],[0,4],[0,5],[1,2],[1,3],[1,4],[1,5],[2,4],[4,3],[3,5],[5,2]];

    let lastEpochTick = 0;
    const drawFrame = now => {
      rafId = 0;
      if (!canvas.isConnected) return;
      if (isHeroActive()) {
        if (simFrameMinMs && !dragStart && heroRenderLast && (now - heroRenderLast) < simFrameMinMs) {
          if (!reduceMotion.matches) rafId = requestAnimationFrame(drawFrame);
          return;
        }
        const dtFactor = heroLast ? Math.min(2.5, Math.max(0.2, (now - heroLast) / 16.667)) : 1;
        heroLast = now;
        heroRenderLast = now;

        ctx.clearRect(0, 0, cw, ch);
        const hueWave = (now * 0.045) % 360;
        const tFluid = reduceMotion.matches ? 0 : now * 0.0016;
        fluidSpeed *= Math.pow(0.94, dtFactor);
        const hrDecay = Math.pow(0.94, dtFactor);
        for (let i = heroRipples.length - 1; i >= 0; i--) {
          heroRipples[i].r += 0.07 * dtFactor;
          heroRipples[i].amp *= hrDecay;
          if (heroRipples[i].amp < 0.04) heroRipples.splice(i, 1);
        }
        const autoYaw = reduceMotion.matches ? 0.22 : (autoPulse ? now * 0.00038 : 0);
        const hSmooth = 1 - Math.pow(0.93, dtFactor);
        yaw += (targetYaw + autoYaw - yaw) * hSmooth;
        pitch += (targetPitch - pitch) * hSmooth;

        // Hydrodynamic fluid manifold wave floor responding to cursor forces & ripples
        const fluidY = (fx, fz) => {
          let y = 1.38 + Math.sin(fx * 1.9 + tFluid) * Math.cos(fz * 1.7 - tFluid * 0.8) * (0.09 + fluidSpeed * 0.04);
          for (const rp of heroRipples) {
            const d = Math.hypot(fx - rp.x, fz - rp.z);
            y -= Math.sin((d - rp.r) * 5.2) * Math.exp(-Math.abs(d - rp.r) * 1.8) * 0.16 * rp.amp;
          }
          return y;
        };
        ctx.lineWidth = 1.05;
        for (let gx = -5; gx <= 5; gx++) {
          ctx.strokeStyle = `hsla(${(hueWave + 190 + gx * 8) % 360}, 88%, 64%, 0.16)`;
          ctx.beginPath();
          for (let s = 0; s <= 18; s++) {
            const fz = -2.0 + (s / 18) * 4.0;
            const p = project(gx * 0.5, fluidY(gx * 0.5, fz), fz, yaw * 0.35, 0.14);
            s === 0 ? ctx.moveTo(p.sx, p.sy) : ctx.lineTo(p.sx, p.sy);
          }
          ctx.stroke();
        }
        for (let gz = -4; gz <= 4; gz++) {
          ctx.strokeStyle = `hsla(${(hueWave + 220 + gz * 9) % 360}, 85%, 62%, 0.14)`;
          ctx.beginPath();
          for (let s = 0; s <= 20; s++) {
            const fx = -2.5 + (s / 20) * 5.0;
            const p = project(fx, fluidY(fx, gz * 0.5), gz * 0.5, yaw * 0.35, 0.14);
            s === 0 ? ctx.moveTo(p.sx, p.sy) : ctx.lineTo(p.sx, p.sy);
          }
          ctx.stroke();
        }

        // Chromatic Floor Reflection Pool
        const floorG = ctx.createRadialGradient(cw * 0.5, ch * 0.87, 16, cw * 0.5, ch * 0.87, cw * 0.44);
        floorG.addColorStop(0, `hsla(${(hueWave + 260) % 360}, 90%, 62%, 0.3)`);
        floorG.addColorStop(0.5, `hsla(${(hueWave + 185) % 360}, 90%, 58%, 0.14)`);
        floorG.addColorStop(1, 'rgba(7, 9, 17, 0)');
        ctx.fillStyle = floorG;
        ctx.beginPath();
        ctx.ellipse(cw * 0.5, ch * 0.87, cw * 0.44, 34, 0, 0, Math.PI * 2);
        ctx.fill();

        // 4 Gyroscope Chromatic Rings
        const spin = reduceMotion.matches ? 0 : now * 0.00055;
        drawRing(2.05, 0.44, 0.28, spin, hueWave + 260);
        drawRing(1.78, -0.58, -0.24, -spin * 1.25, hueWave + 185);
        drawRing(1.48, 0.92, 0.34, spin * 1.6, hueWave + 320);

        // Spinning Latent Core Wireframe
        const coreRot = reduceMotion.matches ? 0.5 : now * 0.0012;
        const coreProj = coreVerts.map(([vx, vy, vz]) => {
          const rx = vx * Math.cos(coreRot) - vz * Math.sin(coreRot);
          const rz = vx * Math.sin(coreRot) + vz * Math.cos(coreRot);
          return project(rx, vy, rz, yaw, pitch);
        });
        ctx.strokeStyle = `hsla(${(hueWave + 185) % 360}, 95%, 70%, 0.58)`;
        ctx.lineWidth = 1.4;
        for (const [a, b] of coreEdges) {
          ctx.beginPath();
          ctx.moveTo(coreProj[a].sx, coreProj[a].sy);
          ctx.lineTo(coreProj[b].sx, coreProj[b].sy);
          ctx.stroke();
        }

        const nCy = Math.cos(yaw), nSy = Math.sin(yaw);
        const nCx = Math.cos(pitch), nSx = Math.sin(pitch);
        const hBaseScale = Math.min(cw, ch) * 0.72;
        const pulseDecay = Math.pow(0.92, dtFactor);
        projPool.length = nodes.length;
        sortedPool.length = nodes.length;
        for (let i = 0; i < nodes.length; i++) {
          const n = nodes[i];
          if (n.pulse > 0.01) n.pulse *= pulseDecay;
          const x1 = n.x * nCy - n.z * nSy, z1 = n.x * nSy + n.z * nCy;
          const y2 = n.y * nCx - z1 * nSx, z2 = n.y * nSx + z1 * nCx;
          const scale = hBaseScale / (4.35 - z2);
          let slot = projPool[i];
          if (!slot) slot = projPool[i] = { sx: 0, sy: 0, scale: 1, z: 0, node: n };
          slot.sx = cw * 0.5 + x1 * scale;
          slot.sy = ch * 0.5 + y2 * scale;
          slot.scale = scale;
          slot.z = z2;
          slot.node = n;
          sortedPool[i] = slot;
        }

        for (let i = 0; i < edges.length; i++) {
          const e = edges[i];
          const a = projPool[e.from], b = projPool[e.to];
          const depth = (a.z + b.z) * 0.5;
          const alpha = Math.max(0.08, Math.min(0.46, 0.22 + depth * 0.14));
          const hA = Math.round((hueWave + a.node.layer * 42) % 360);
          const hB = Math.round((hueWave + b.node.layer * 42) % 360);
          const grad = ctx.createLinearGradient(a.sx, a.sy, b.sx, b.sy);
          grad.addColorStop(0, `hsla(${hA}, 90%, 66%, ${alpha.toFixed(2)})`);
          grad.addColorStop(1, `hsla(${hB}, 90%, 66%, ${(alpha * 0.95).toFixed(2)})`);
          ctx.strokeStyle = grad;
          ctx.lineWidth = Math.max(0.9, 1.2 + depth * 0.35);
          ctx.beginPath();
          ctx.moveTo(a.sx, a.sy);
          ctx.lineTo(b.sx, b.sy);
          ctx.stroke();
        }

        for (let i = 0; i < particles.length; i++) {
          const p = particles[i];
          const e = edges[p.edge];
          if (!e) continue;
          const a = projPool[e.from], b = projPool[e.to];
          const px = a.sx + (b.sx - a.sx) * p.t;
          const py = a.sy + (b.sy - a.sy) * p.t;
          const prevT = Math.max(0, p.t - 0.14);
          const tx = a.sx + (b.sx - a.sx) * prevT;
          const ty = a.sy + (b.sy - a.sy) * prevT;
          const r = Math.max(2, (a.scale + b.scale) * 0.024);
          const pHue = Math.round((hueWave + p.hueOffset) % 360);

          const tg = ctx.createLinearGradient(tx, ty, px, py);
          tg.addColorStop(0, 'rgba(0,0,0,0)');
          tg.addColorStop(1, `hsla(${pHue}, 95%, 68%, 0.95)`);
          ctx.strokeStyle = tg;
          ctx.lineWidth = r * 1.5;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(tx, ty);
          ctx.lineTo(px, py);
          ctx.stroke();

          ctx.fillStyle = '#FFFFFF';
          ctx.beginPath();
          ctx.arc(px, py, r, 0, Math.PI * 2);
          ctx.fill();

          if (autoPulse && !reduceMotion.matches) {
            p.t += p.speed * dtFactor;
            if (p.t >= 1) {
              nodes[e.to].pulse = 1;
              p.t = 0;
              p.edge = (p.edge + 7) % edges.length;
            }
          }
        }

        sortedPool.sort((a, b) => a.z - b.z);
        for (let i = 0; i < sortedPool.length; i++) {
          const pt = sortedPool[i];
          const radius = Math.max(5.5, pt.scale * 0.092 + pt.node.pulse * 3.2);
          const hb = Math.round(((hueWave + pt.node.layer * 45) % 360) / 5) % 72;
          const haloR = radius * 2.8;
          ctx.globalAlpha = Math.min(1, 0.5 + pt.node.pulse * 0.48);
          ctx.drawImage(getHaloSprite(hb), pt.sx - haloR, pt.sy - haloR, haloR * 2, haloR * 2);
          ctx.globalAlpha = 1;
          ctx.drawImage(getSphereSprite(hb), pt.sx - radius, pt.sy - radius, radius * 2, radius * 2);
        }

        // Click Shockwaves
        const swDecay = Math.pow(0.92, dtFactor);
        for (let i = shockwaves.length - 1; i >= 0; i--) {
          const swave = shockwaves[i];
          ctx.strokeStyle = `hsla(${swave.hue}, 95%, 70%, ${swave.alpha.toFixed(2)})`;
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.arc(swave.sx, swave.sy, swave.r, 0, Math.PI * 2);
          ctx.stroke();
          swave.r += 9 * dtFactor;
          swave.alpha *= swDecay;
          if (swave.alpha < 0.03) shockwaves.splice(i, 1);
        }

        // Sync Live Telemetry HUD
        if (autoPulse && !reduceMotion.matches && now - lastEpochTick > 420) {
          lastEpochTick = now;
          const cyc = ((now / 420) % 64);
          const ep = Math.max(1, Math.floor(cyc) + 1);
          const ls = (0.44 * Math.exp(-ep / 24) + 0.068).toFixed(3);
          const ac = Math.min(96.4, 74 + 21 * (1 - Math.exp(-ep / 18))).toFixed(1);
          if (heroEpoch) heroEpoch.textContent = `${String(ep).padStart(2, '0')} / 64`;
          if (heroLoss) heroLoss.textContent = ls;
          if (heroAcc) heroAcc.textContent = `${ac}%`;
        }
      }
      if (!reduceMotion.matches && isHeroActive()) rafId = requestAnimationFrame(drawFrame);
    };

    isHeroActive = observeCanvas(canvas, () => { heroLast = 0; if (!rafId && !reduceMotion.matches) rafId = requestAnimationFrame(drawFrame); });
    rafId = requestAnimationFrame(drawFrame);
    cleanups.push(() => {
      cancelAnimationFrame(rafId);
      roHero?.disconnect();
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onStageMove);
      window.removeEventListener('pointerup', onStageUp);
      window.removeEventListener('scroll', invalidateHeroRect);
      canvas.removeEventListener('pointerdown', onStageDown);
      canvas.removeEventListener('pointerleave', onStageLeave);
    });
  }

  return () => cleanups.forEach(fn => fn());
}
