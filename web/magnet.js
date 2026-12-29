const DEFAULT_SPRING = { stiffness: 170, damping: 16, mass: 1 };

const smoothstep = (edge0, edge1, value) => {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

const registry = new Set();
const field = { pointer: null, owner: null };
let detach = null;

const reach = (rect, pointer) => {
  const dx = pointer.x - (rect.left + rect.width / 2);
  const dy = pointer.y - (rect.top + rect.height / 2);
  const outside = Math.hypot(
    Math.max(0, Math.abs(dx) - rect.width / 2),
    Math.max(0, Math.abs(dy) - rect.height / 2)
  );
  return { dx, dy, outside };
};

const arbitrate = () => {
  let winner = null;
  let nearest = Infinity;
  let closest = Infinity;
  for (const entry of registry) {
    if (!entry.el.isConnected) {
      entry.destroy();
      continue;
    }
    const s = entry.settings;
    let near = null;
    if (field.pointer && !s.disabled && !entry.reduce) {
      near = reach(entry.el.getBoundingClientRect(), field.pointer);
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

const attach = () => {
  const onPointerMove = event => {
    if (event.pointerType === 'touch') return;
    field.pointer = { x: event.clientX, y: event.clientY };
    arbitrate();
  };
  const onLeave = () => {
    field.pointer = null;
    arbitrate();
  };
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('scroll', arbitrate, { passive: true, capture: true });
  document.documentElement.addEventListener('pointerleave', onLeave);
  window.addEventListener('blur', onLeave);
  return () => {
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('scroll', arbitrate, { capture: true });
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
    const rect = el.getBoundingClientRect();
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
