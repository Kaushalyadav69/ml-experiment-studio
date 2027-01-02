// Cinematic 3D Desk Lamp Welcome Mascot for Experiment Studio
// Hierarchical 3D bone rig + analytical 2-bone IK arm + physically coupled hat-shade grip

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};
const easeInOutCubic = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) * 0.5);
const easeOutBack = (t, s = 1.35) => {
  const x = clamp(t, 0, 1) - 1;
  return 1 + (s + 1) * x * x * x + s * x * x;
};
const easeInOutSine = t => -(Math.cos(Math.PI * clamp(t, 0, 1)) - 1) * 0.5;

function sampleTrack(t, keyframes) {
  if (t <= keyframes[0][0]) return keyframes[0][1];
  for (let i = 0; i < keyframes.length - 1; i++) {
    const [t0, v0, ease0] = keyframes[i];
    const [t1, v1] = keyframes[i + 1];
    if (t <= t1) {
      const u = clamp((t - t0) / Math.max(0.0001, t1 - t0), 0, 1);
      const e = ease0 === 'back' ? easeOutBack(u, 1.1) : ease0 === 'sine' ? easeInOutSine(u) : easeInOutCubic(u);
      return lerp(v0, v1, e);
    }
  }
  return keyframes[keyframes.length - 1][1];
}

// Lightweight 3D vector & Euler rotation helpers
const v3 = (x = 0, y = 0, z = 0) => ({ x, y, z });
const add3 = (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const sub3 = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const scale3 = (a, s) => ({ x: a.x * s, y: a.y * s, z: a.z * s });
const len3 = a => Math.hypot(a.x, a.y, a.z) || 0.0001;
const norm3 = a => { const l = len3(a); return { x: a.x / l, y: a.y / l, z: a.z / l }; };
const dot3 = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross3 = (a, b) => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x
});

function rotX3(p, a) {
  const c = Math.cos(a), s = Math.sin(a);
  return { x: p.x, y: p.y * c - p.z * s, z: p.y * s + p.z * c };
}
function rotY3(p, a) {
  const c = Math.cos(a), s = Math.sin(a);
  return { x: p.x * c + p.z * s, y: p.y, z: -p.x * s + p.z * c };
}
function rotZ3(p, a) {
  const c = Math.cos(a), s = Math.sin(a);
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c, z: p.z };
}
function rotEuler3(p, rx, ry, rz) {
  let out = rotZ3(p, rz);
  out = rotX3(out, rx);
  return rotY3(out, ry);
}

// Analytical 2-bone 3D IK solver with pole vector so shoulder-elbow-wrist keep exact rigid lengths
function solveTwoBoneIK(root, target, l1, l2, poleDir) {
  const dirVec = sub3(target, root);
  const rawDist = len3(dirVec);
  const maxReach = (l1 + l2) * 0.996;
  const minReach = Math.abs(l1 - l2) + 0.04;
  const d = clamp(rawDist, minReach, maxReach);
  const forward = norm3(dirVec);

  const cosA = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));

  // Orthogonal bend axis toward pole vector
  const poleProj = sub3(poleDir, scale3(forward, dot3(poleDir, forward)));
  const bendDir = len3(poleProj) > 0.001 ? norm3(poleProj) : { x: 1, y: 0, z: -0.3 };

  const elbow = add3(root, add3(scale3(forward, l1 * cosA), scale3(bendDir, l1 * sinA)));
  const end = add3(root, scale3(forward, d));
  return { elbow, wrist: end };
}

export function mountWelcomeLamp(canvas, { onStageUpdate, onComplete } = {}) {
  if (!canvas) return () => {};
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};

  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const lowEnd = ((navigator.hardwareConcurrency || 4) <= 4) || ((navigator.deviceMemory || 8) <= 4);

  let cw = 0, ch = 0, dpr = 1, raf = 0, destroyed = false;
  let pointerX = 0, pointerY = 0;
  let lookYaw = 0, lookPitch = 0;
  let chainAngle = 0, chainVel = 0, prevHeadZ = 0;
  let completedEmitted = false;
  let stageSent = '';

  const DURATION = 5.65;
  const startTime = performance.now();
  let lastFrameTime = startTime;

  const motes = Array.from({ length: 24 }, (_, i) => ({
    u: ((i * 37) % 100) / 100,
    v: ((i * 67 + 19) % 100) / 100,
    r: 0.9 + (i % 3) * 0.7,
    phase: i * 0.7,
    speed: 0.055 + (i % 4) * 0.018
  }));

  // Offscreen radial glow sprites to avoid per-frame gradient thrash
  const makeGlowSprite = (stops) => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const gctx = c.getContext('2d');
    if (gctx) {
      const g = gctx.createRadialGradient(64, 64, 2, 64, 64, 64);
      for (const [offset, col] of stops) g.addColorStop(offset, col);
      gctx.fillStyle = g;
      gctx.fillRect(0, 0, 128, 128);
    }
    return c;
  };
  const bulbGlowSprite = makeGlowSprite([
    [0, 'rgba(255, 253, 246, 0.98)'],
    [0.24, 'rgba(255, 240, 200, 0.85)'],
    [0.58, 'rgba(242, 178, 76, 0.28)'],
    [1, 'rgba(242, 178, 76, 0)']
  ]);
  const floorPoolSprite = makeGlowSprite([
    [0, 'rgba(255, 241, 206, 0.34)'],
    [0.38, 'rgba(229, 169, 76, 0.19)'],
    [0.72, 'rgba(196, 114, 28, 0.06)'],
    [1, 'rgba(0, 0, 0, 0)']
  ]);

  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, lowEnd ? 1.25 : 1.75);
    cw = canvas.clientWidth || 540;
    ch = canvas.clientHeight || 520;
    const rw = Math.round(cw * dpr), rh = Math.round(ch * dpr);
    if (canvas.width !== rw || canvas.height !== rh) {
      canvas.width = rw;
      canvas.height = rh;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
  ro?.observe(canvas);
  window.addEventListener('resize', resize, { passive: true });

  const onPointerMove = e => {
    const r = canvas.getBoundingClientRect();
    pointerX = clamp(((e.clientX - r.left) / Math.max(1, r.width)) * 2 - 1, -1, 1);
    pointerY = clamp(((e.clientY - r.top) / Math.max(1, r.height)) * 2 - 1, -1, 1);
  };
  window.addEventListener('pointermove', onPointerMove, { passive: true });

  // Animation keyframe tracks (0.0s -> 5.65s)
  const tracks = {
    light:     [[0, 0], [0.48, 0], [0.64, 0.35], [0.82, 0.18], [1.18, 1.0], [5.65, 1.0]],
    camZ:      [[0, 5.45], [5.35, 4.88], [5.65, 4.88]],
    // Stage 3: charming slight head tilt toward visitor; Stage 6: bow head follow-through; Stage 8: warm final nod
    headRoll:  [[0, 0], [1.15, 0], [1.62, -0.17, 'back'], [2.25, -0.05], [3.05, 0.08], [3.85, 0.08], [4.7, -0.04], [5.15, 0], [5.65, 0]],
    headYaw:   [[0, 0], [1.15, 0], [1.62, 0.12], [2.4, 0.04], [3.4, 0.0], [4.6, 0.06], [5.25, 0.10], [5.65, 0.06]],
    headPitch: [[0, 0], [1.15, 0], [1.62, 0.10], [2.35, 0.05], [3.55, 0.24], [4.55, -0.04], [4.95, 0.0], [5.22, 0.22, 'sine'], [5.46, -0.03], [5.65, 0.04]],
    // Stage 6: articulated spine bends deep into gentlemanly bow + subtle hip counterbalance
    spine1:    [[0, 0], [2.80, 0], [2.98, -0.05], [3.55, 0.36], [3.92, 0.37], [4.75, -0.03], [5.02, 0], [5.65, 0]],
    spine2:    [[0, 0], [2.84, 0], [3.02, -0.04], [3.60, 0.40], [3.95, 0.41], [4.80, -0.04], [5.08, 0], [5.65, 0]],
    hipZ:      [[0, 0], [2.82, 0], [3.60, -0.22], [3.95, -0.22], [4.80, 0], [5.65, 0]],
    // Stage 4-7: 0 = arm at rest, 1 = arm reaching shade rim, then carrying shade smoothly, then returning & gesturing
    ikReach:   [[0, 0], [1.58, 0], [2.25, 1.0], [4.92, 1.0], [5.38, 0.0], [5.65, 0.0]],
    grip:      [[0, 0], [2.05, 0], [2.28, 1.0], [4.88, 1.0], [5.06, 0.0], [5.65, 0.0]],
    detach:    [[0, 0], [2.32, 0], [2.72, 1.0], [4.52, 1.0], [4.88, 0.0], [5.65, 0.0]],
    // Removed hat offset in world/upper-torso relative coordinates while detached
    hatLiftY:  [[0, 0], [2.32, 0], [2.82, 0.34, 'back'], [3.58, -0.06], [4.02, -0.04], [4.58, 0.24], [4.88, 0], [5.65, 0]],
    hatSideX:  [[0, 0], [2.32, 0], [2.85, 0.42], [3.58, 0.56], [3.98, 0.56], [4.58, 0.22], [4.88, 0], [5.65, 0]],
    hatFrontZ: [[0, 0], [2.32, 0], [2.85, 0.14], [3.58, 0.24], [3.98, 0.24], [4.58, 0.08], [4.88, 0], [5.65, 0]],
    hatTiltZ:  [[0, 0], [2.32, 0], [2.85, -0.34], [3.58, -0.62], [3.98, -0.60], [4.58, -0.18], [4.88, 0], [5.65, 0]],
    hatTiltY:  [[0, 0], [2.32, 0], [2.85, 0.22], [3.58, 0.48], [3.98, 0.45], [4.58, 0.12], [4.88, 0], [5.65, 0]],
    // Stage 8: warm open gesture toward the welcome CTAs on the right
    gesture:   [[0, 0], [4.98, 0], [5.42, 1.0, 'back'], [5.65, 1.0]]
  };

  // Projection function centered around desk y = 0, lamp extends up to y ≈ 2.2
  const camTargetY = 1.02;
  const projectPoint = (p, camZ) => {
    const camPitch = 0.14;
    const ry = rotY3({ x: p.x, y: p.y - camTargetY, z: p.z }, 0);
    const cp = rotX3(ry, camPitch);
    const zDist = Math.max(1.2, camZ - cp.z);
    const fov = Math.min(cw, ch) * 0.96;
    const scale = fov / zDist;
    return {
      x: cw * 0.5 + cp.x * scale,
      y: ch * 0.52 - cp.y * scale,
      z: cp.z,
      scale
    };
  };

  // Helper to draw a brushed metallic 3D capsule strut between two 3D points
  const drawBrassLimb = (pA, pB, rPx, highlightTint = 1) => {
    const dx = pB.x - pA.x, dy = pB.y - pA.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len;
    const g = ctx.createLinearGradient(
      (pA.x + pB.x) * 0.5 - nx * rPx,
      (pA.y + pB.y) * 0.5 - ny * rPx,
      (pA.x + pB.x) * 0.5 + nx * rPx,
      (pA.y + pB.y) * 0.5 + ny * rPx
    );
    g.addColorStop(0, '#4E391D');
    g.addColorStop(0.28, '#C8984C');
    g.addColorStop(0.52, highlightTint > 0.5 ? '#FFF0C6' : '#E5BA6D');
    g.addColorStop(0.82, '#8F672D');
    g.addColorStop(1, '#362611');
    ctx.strokeStyle = g;
    ctx.lineWidth = rPx * 2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(pA.x, pA.y);
    ctx.lineTo(pB.x, pB.y);
    ctx.stroke();
  };

  // Draw a turned 3D brass joint sphere / collar
  const drawBrassJoint = (pt, rPx, glow = 0) => {
    const g = ctx.createRadialGradient(pt.x - rPx * 0.3, pt.y - rPx * 0.32, rPx * 0.1, pt.x, pt.y, rPx);
    g.addColorStop(0, '#FFFDF6');
    g.addColorStop(0.35, '#ECCB82');
    g.addColorStop(0.78, '#8B622A');
    g.addColorStop(1, '#2D200E');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, rPx, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = glow > 0.2 ? `rgba(255, 241, 206, ${(0.28 + glow * 0.35).toFixed(2)})` : 'rgba(255, 244, 214, 0.22)';
    ctx.lineWidth = 1;
    ctx.stroke();
  };

  // Helper to project a 3D ring of points into 2D ellipse contour
  const buildRing2D = (center, uVec, vVec, radius, segs, camZ) => {
    const pts = [];
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const p3 = {
        x: center.x + (uVec.x * ca + vVec.x * sa) * radius,
        y: center.y + (uVec.y * ca + vVec.y * sa) * radius,
        z: center.z + (uVec.z * ca + vVec.z * sa) * radius
      };
      pts.push({ p3, p2: projectPoint(p3, camZ) });
    }
    return pts;
  };

  const drawFrame = now => {
    if (destroyed) return;
    const dt = clamp((now - lastFrameTime) / 1000, 0.004, 0.05);
    lastFrameTime = now;

    const elapsed = reduceMotion ? DURATION : Math.min(DURATION, (now - startTime) / 1000);
    const done = elapsed >= DURATION - 0.02;

    if (done && !completedEmitted) {
      completedEmitted = true;
      onComplete?.();
    }

    // Subtle idle breathing & cursor follow once sequence completes
    const idleTime = Math.max(0, (now - startTime) / 1000 - DURATION);
    const idleAmp = smoothstep(5.2, DURATION, elapsed);
    const breath = reduceMotion ? 0 : Math.sin(idleTime * 2.1) * 0.014 * idleAmp;

    lookYaw += (pointerX * 0.16 * idleAmp - lookYaw) * Math.min(1, dt * 6);
    lookPitch += (pointerY * 0.09 * idleAmp - lookPitch) * Math.min(1, dt * 6);

    const light = sampleTrack(elapsed, tracks.light);
    const camZ = sampleTrack(elapsed, tracks.camZ);
    const spine1 = sampleTrack(elapsed, tracks.spine1) + breath * 0.5;
    const spine2 = sampleTrack(elapsed, tracks.spine2) + breath;
    const hipZ = sampleTrack(elapsed, tracks.hipZ);
    const headPitch = sampleTrack(elapsed, tracks.headPitch) + lookPitch;
    const headYaw = sampleTrack(elapsed, tracks.headYaw) + lookYaw;
    const headRoll = sampleTrack(elapsed, tracks.headRoll);
    const ikReach = sampleTrack(elapsed, tracks.ikReach);
    const grip = sampleTrack(elapsed, tracks.grip);
    const detach = sampleTrack(elapsed, tracks.detach);
    const hatLiftY = sampleTrack(elapsed, tracks.hatLiftY);
    const hatSideX = sampleTrack(elapsed, tracks.hatSideX);
    const hatFrontZ = sampleTrack(elapsed, tracks.hatFrontZ);
    const hatTiltZ = sampleTrack(elapsed, tracks.hatTiltZ);
    const hatTiltY = sampleTrack(elapsed, tracks.hatTiltY);
    const gesture = sampleTrack(elapsed, tracks.gesture);

    // Emit phase cue text subtly once per phase
    const phase =
      elapsed < 0.55 ? 'standby' :
      elapsed < 1.3 ? 'ignite' :
      elapsed < 2.35 ? 'reach' :
      elapsed < 4.1 ? 'bow' :
      elapsed < 5.0 ? 'replace' : 'welcome';
    if (phase !== stageSent) {
      stageSent = phase;
      onStageUpdate?.(phase);
    }

    ctx.clearRect(0, 0, cw, ch);

    // === 1. SKELETAL KINEMATICS (3D WORLD COORDINATES, Y UP, Z TOWARD VIEWER) ===
    const baseRoot = v3(0, 0.08, 0);
    const jointMid = add3(baseRoot, rotEuler3(v3(0, 0.62, 0), spine1, 0, 0));
    jointMid.z += hipZ * 0.45;
    const shoulderCenter = add3(jointMid, rotEuler3(v3(0, 0.68, 0), spine1 + spine2, 0, 0));
    shoulderCenter.z += hipZ * 0.25;

    // Neck pivot leads smoothly up to lamp head socket
    const totalHeadPitch = spine1 * 0.55 + spine2 * 0.6 + headPitch;
    const socketPos = add3(shoulderCenter, rotEuler3(v3(0, 0.24, 0.04), totalHeadPitch, headYaw, headRoll));
    const bulbPos = add3(socketPos, rotEuler3(v3(0, 0.04, 0.02), totalHeadPitch, headYaw, headRoll));

    // Transform helper from Head Space -> World Space
    const headToWorld = local => add3(socketPos, rotEuler3(local, totalHeadPitch, headYaw, headRoll));

    // Shade attached base position sits centered around socket/top finial
    const shadeBaseCenter = headToWorld(v3(0, 0.23, 0.02));
    // When removed like a hat: offsets smoothly into lifted/held side arc in front-right of torso
    const hatWorldPos = {
      x: shadeBaseCenter.x + hatSideX,
      y: shadeBaseCenter.y + hatLiftY,
      z: shadeBaseCenter.z + hatFrontZ
    };
    const shadeCenter = {
      x: lerp(shadeBaseCenter.x, hatWorldPos.x, detach),
      y: lerp(shadeBaseCenter.y, hatWorldPos.y, detach),
      z: lerp(shadeBaseCenter.z, hatWorldPos.z, detach)
    };
    const shadeRx = totalHeadPitch * (1 - detach * 0.62) + hatTiltZ * 0.12;
    const shadeRy = headYaw + hatTiltY;
    const shadeRz = headRoll * (1 - detach * 0.4) + hatTiltZ;

    // Shade local axes in world space (used for true 3D rim ellipse + hand grip lock!)
    const shadeAxisX = rotEuler3(v3(1, 0, 0), shadeRx, shadeRy, shadeRz);
    const shadeAxisY = rotEuler3(v3(0, 1, 0), shadeRx, shadeRy, shadeRz);
    const shadeAxisZ = rotEuler3(v3(0, 0, 1), shadeRx, shadeRy, shadeRz);

    const shadeTopC = add3(shadeCenter, scale3(shadeAxisY, 0.22));
    const shadeBotC = add3(shadeCenter, scale3(shadeAxisY, -0.20));
    const shadeTopR = 0.21;
    const shadeBotR = 0.46;

    // Exact 3D grip point on the right-front edge of the lampshade brass rim
    const gripWorldPos = add3(
      shadeBotC,
      add3(scale3(shadeAxisX, shadeBotR * 0.96), scale3(shadeAxisZ, shadeBotR * 0.24))
    );

    // Articulated Gentleman Arm (mounted on right brass shoulder collar)
    const shoulderOffset = rotEuler3(v3(0.08, -0.05, 0.02), spine1 + spine2 * 0.7, 0, 0);
    const shoulderPos = add3(shoulderCenter, shoulderOffset);
    const restWrist = add3(
      shoulderPos,
      add3(
        rotEuler3(v3(0.28, -0.56, 0.14), spine1 * 0.45, 0, 0),
        scale3(v3(0.28, 0.16, 0.26), gesture)
      )
    );
    const handTarget = {
      x: lerp(restWrist.x, gripWorldPos.x, ikReach),
      y: lerp(restWrist.y, gripWorldPos.y, ikReach),
      z: lerp(restWrist.z, gripWorldPos.z, ikReach)
    };
    const armPole = norm3(v3(0.85, -0.18 + ikReach * 0.15, -0.45));
    const { elbow: elbowPos, wrist: wristPos } = solveTwoBoneIK(shoulderPos, handTarget, 0.64, 0.62, armPole);

    // Pull-chain pendulum inertia driven by head acceleration
    const chainTop = headToWorld(v3(-0.12, -0.02, 0.05));
    const headAccel = (socketPos.x - prevHeadZ) / Math.max(0.008, dt);
    prevHeadZ = socketPos.x;
    chainVel += (-headAccel * 0.35 - chainAngle * 34 - chainVel * 4.2) * dt;
    chainAngle = clamp(chainAngle + chainVel * dt, -0.55, 0.55);
    const chainBot = add3(chainTop, v3(Math.sin(chainAngle) * 0.22, -Math.cos(chainAngle) * 0.22, 0.02));

    // === 2. DESK FLOOR SHADOWS & VOLUMETRIC LIGHT POOL ===
    const floorCenter2 = projectPoint(v3(0, 0, 0), camZ);
    const deskHorizonY = floorCenter2.y - 38;

    // Subtle dark brushed studio desk sheen
    const deskGrad = ctx.createLinearGradient(0, deskHorizonY, 0, ch);
    deskGrad.addColorStop(0, 'rgba(18, 16, 13, 0)');
    deskGrad.addColorStop(0.22, 'rgba(22, 19, 15, 0.86)');
    deskGrad.addColorStop(1, 'rgba(8, 7, 6, 0.98)');
    ctx.fillStyle = deskGrad;
    ctx.fillRect(0, deskHorizonY, cw, ch - deskHorizonY);

    // Desk horizon hairline rim
    const rimG = ctx.createLinearGradient(cw * 0.15, 0, cw * 0.85, 0);
    rimG.addColorStop(0, 'rgba(229, 169, 76, 0)');
    rimG.addColorStop(0.5, `rgba(242, 215, 156, ${(0.06 + light * 0.14).toFixed(2)})`);
    rimG.addColorStop(1, 'rgba(229, 169, 76, 0)');
    ctx.strokeStyle = rimG;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cw * 0.12, deskHorizonY + 26);
    ctx.lineTo(cw * 0.88, deskHorizonY + 26);
    ctx.stroke();

    // Dynamic warm floor light pool shifting smoothly with bow & shade
    if (light > 0.01) {
      const beamFocus = v3(
        shadeBotC.x * 0.55 + bulbPos.x * 0.45,
        0,
        clamp(bulbPos.z + (spine1 + spine2) * 0.85, -0.3, 1.3)
      );
      const pool2 = projectPoint(beamFocus, camZ);
      const poolRx = pool2.scale * (1.28 + light * 0.35);
      const poolRy = poolRx * 0.3;
      ctx.save();
      ctx.globalAlpha = light * 0.92;
      ctx.drawImage(floorPoolSprite, pool2.x - poolRx, pool2.y - poolRy, poolRx * 2, poolRy * 2);
      ctx.restore();
    }

    // Soft contact shadow under heavy base + projected body bow shadow
    const baseProj = projectPoint(baseRoot, camZ);
    const bodyShadowShift = (spine1 + spine2) * 34;
    const shGrad = ctx.createRadialGradient(
      baseProj.x + bodyShadowShift * 0.35, floorCenter2.y + 4, 8,
      baseProj.x + bodyShadowShift * 0.35, floorCenter2.y + 4, baseProj.scale * 0.52
    );
    shGrad.addColorStop(0, 'rgba(0, 0, 0, 0.82)');
    shGrad.addColorStop(0.55, 'rgba(0, 0, 0, 0.36)');
    shGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = shGrad;
    ctx.beginPath();
    ctx.ellipse(baseProj.x + bodyShadowShift * 0.3, floorCenter2.y + 5, baseProj.scale * 0.54, baseProj.scale * 0.14, 0, 0, Math.PI * 2);
    ctx.fill();

    // Volumetric light beam cone behind/around stand
    const bulb2 = projectPoint(bulbPos, camZ);
    if (light > 0.02) {
      const coneSpread = lerp(1.0, 1.28, detach);
      const coneAimX = lerp(bulb2.x + Math.sin(headYaw) * 28, bulb2.x - hatSideX * 20, detach);
      const coneBottomY = floorCenter2.y + 18 + (spine1 + spine2) * 24;
      const topHalfW = bulb2.scale * 0.16;
      const botHalfW = bulb2.scale * 0.98 * coneSpread;

      const beamG = ctx.createLinearGradient(bulb2.x, bulb2.y, coneAimX, coneBottomY);
      beamG.addColorStop(0, `rgba(255, 241, 206, ${(0.28 * light).toFixed(3)})`);
      beamG.addColorStop(0.45, `rgba(229, 169, 76, ${(0.12 * light).toFixed(3)})`);
      beamG.addColorStop(1, 'rgba(196, 114, 28, 0)');
      ctx.fillStyle = beamG;
      ctx.beginPath();
      ctx.moveTo(bulb2.x - topHalfW, bulb2.y);
      ctx.lineTo(bulb2.x + topHalfW, bulb2.y);
      ctx.lineTo(coneAimX + botHalfW, coneBottomY);
      ctx.lineTo(coneAimX - botHalfW, coneBottomY);
      ctx.closePath();
      ctx.fill();

      // Subtle drifting dust motes floating inside warm light beam
      for (const m of motes) {
        m.v -= m.speed * dt * 0.45;
        if (m.v < 0.08) m.v = 0.98;
        const yMix = m.v;
        const halfSpan = lerp(topHalfW, botHalfW * 0.78, yMix);
        const mx = lerp(bulb2.x, coneAimX, yMix) + Math.sin(idleTime * 0.9 + m.phase + yMix * 4) * halfSpan * 0.85;
        const my = lerp(bulb2.y + 8, coneBottomY - 12, yMix);
        const ma = Math.sin(yMix * Math.PI) * (0.28 + 0.24 * Math.sin(idleTime * 2.2 + m.phase)) * light;
        ctx.fillStyle = `rgba(255, 243, 208, ${Math.max(0, ma).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(mx, my, m.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // === 3. STEPTED WEIGHTED BRASS BASE ===
    const drawBaseTier = (yOff, rx3d, hPx, topColA, topColB) => {
      const c2 = projectPoint(v3(0, yOff, 0), camZ);
      const rx = c2.scale * rx3d;
      const ry = rx * 0.28;
      // Side rim thickness
      const rimGrad = ctx.createLinearGradient(c2.x - rx, c2.y, c2.x + rx, c2.y);
      rimGrad.addColorStop(0, '#1B1813');
      rimGrad.addColorStop(0.28, '#53442C');
      rimGrad.addColorStop(0.55, '#99743A');
      rimGrad.addColorStop(0.84, '#3A2E1E');
      rimGrad.addColorStop(1, '#12100C');
      ctx.fillStyle = rimGrad;
      ctx.beginPath();
      ctx.ellipse(c2.x, c2.y + hPx, rx, ry, 0, 0, Math.PI);
      ctx.lineTo(c2.x - rx, c2.y);
      ctx.ellipse(c2.x, c2.y, rx, ry, 0, Math.PI, 0, true);
      ctx.closePath();
      ctx.fill();

      // Top chamfer surface
      const topG = ctx.createLinearGradient(c2.x - rx, c2.y - ry, c2.x + rx, c2.y + ry);
      topG.addColorStop(0, topColA);
      topG.addColorStop(0.5, topColB);
      topG.addColorStop(1, '#191612');
      ctx.fillStyle = topG;
      ctx.beginPath();
      ctx.ellipse(c2.x, c2.y, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(242, 215, 156, 0.22)';
      ctx.lineWidth = 1;
      ctx.stroke();
    };

    // Subtle fabric cord trailing behind base
    const cStart = projectPoint(v3(-0.24, 0.02, -0.18), camZ);
    const cMid = projectPoint(v3(-0.58, 0.01, -0.45), camZ);
    const cEnd = projectPoint(v3(-0.95, 0.0, -0.25), camZ);
    ctx.strokeStyle = '#181512';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cStart.x, cStart.y);
    ctx.quadraticCurveTo(cMid.x, cMid.y, cEnd.x, cEnd.y);
    ctx.stroke();

    drawBaseTier(0.02, 0.34, 11, '#2B261F', '#1E1B16');
    drawBaseTier(0.075, 0.22, 8, '#74582B', '#3D3222');

    // Illuminated brass switch jewel on front tier
    const jewel2 = projectPoint(v3(0, 0.09, 0.14), camZ);
    ctx.fillStyle = light > 0.15 ? '#FFF2CA' : '#856534';
    ctx.beginPath();
    ctx.arc(jewel2.x, jewel2.y, Math.max(3, jewel2.scale * 0.024), 0, Math.PI * 2);
    ctx.fill();

    // === 4. PROJECT SKELETAL JOINTS & SORT DEPTH ===
    const base2 = projectPoint(baseRoot, camZ);
    const mid2 = projectPoint(jointMid, camZ);
    const shC2 = projectPoint(shoulderCenter, camZ);
    const sock2 = projectPoint(socketPos, camZ);
    const sh2 = projectPoint(shoulderPos, camZ);
    const elb2 = projectPoint(elbowPos, camZ);
    const wri2 = projectPoint(wristPos, camZ);
    const chTop2 = projectPoint(chainTop, camZ);
    const chBot2 = projectPoint(chainBot, camZ);

    // Build 3D shade contour rings
    const segs = 28;
    const topRing = buildRing2D(shadeTopC, shadeAxisX, shadeAxisZ, shadeTopR, segs, camZ);
    const botRing = buildRing2D(shadeBotC, shadeAxisX, shadeAxisZ, shadeBotR, segs, camZ);
    const shadeVisibleUnderside = dot3(sub3(v3(0, camTargetY, camZ), shadeBotC), shadeAxisY) < 0.25;

    // Determine back/front draw order for arm vs torso vs shade
    const armInFrontOfTorso = wristPos.z >= shoulderCenter.z - 0.1;

    const drawSpine = () => {
      drawBrassLimb(base2, mid2, Math.max(4.8, base2.scale * 0.036), light);
      drawBrassJoint(mid2, Math.max(6.5, mid2.scale * 0.048), light);
      drawBrassLimb(mid2, shC2, Math.max(4.2, shC2.scale * 0.033), light);
      drawBrassJoint(shC2, Math.max(6.8, shC2.scale * 0.052), light);
      drawBrassLimb(shC2, sock2, Math.max(3.6, sock2.scale * 0.028), light);

      // Brushed brass socket collar
      drawBrassJoint(sock2, Math.max(7.2, sock2.scale * 0.054), light);

      // Decorative bead pull-chain swaying from socket
      ctx.strokeStyle = '#C9A45A';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([2, 2.5]);
      ctx.beginPath();
      ctx.moveTo(chTop2.x, chTop2.y);
      ctx.lineTo(chBot2.x, chBot2.y);
      ctx.stroke();
      ctx.setLineDash([]);
      drawBrassJoint(chBot2, Math.max(4.2, chBot2.scale * 0.028), light);

      // Bulb glass + luminous glow bloom
      const bulbR = Math.max(9, bulb2.scale * 0.075);
      if (light > 0.02) {
        const gRad = bulbR * (3.6 + light * 2.2);
        ctx.save();
        ctx.globalAlpha = light * 0.92;
        ctx.drawImage(bulbGlowSprite, bulb2.x - gRad, bulb2.y - gRad, gRad * 2, gRad * 2);
        ctx.restore();
      }
      const bGrad = ctx.createRadialGradient(bulb2.x - bulbR * 0.25, bulb2.y - bulbR * 0.25, 1, bulb2.x, bulb2.y, bulbR);
      if (light > 0.05) {
        bGrad.addColorStop(0, '#FFFFFF');
        bGrad.addColorStop(0.45, `rgba(255, 241, 206, ${clamp(0.4 + light * 0.6, 0, 1).toFixed(2)})`);
        bGrad.addColorStop(1, `rgba(229, 169, 76, ${clamp(0.35 + light * 0.65, 0, 1).toFixed(2)})`);
      } else {
        bGrad.addColorStop(0, '#6C6458');
        bGrad.addColorStop(0.65, '#3E3932');
        bGrad.addColorStop(1, '#1E1B18');
      }
      ctx.fillStyle = bGrad;
      ctx.beginPath();
      ctx.arc(bulb2.x, bulb2.y, bulbR, 0, Math.PI * 2);
      ctx.fill();
    };

    const drawArm = () => {
      // Shoulder bracket link
      drawBrassLimb(shC2, sh2, Math.max(3.5, sh2.scale * 0.026), light);
      drawBrassJoint(sh2, Math.max(6.2, sh2.scale * 0.046), light);
      drawBrassLimb(sh2, elb2, Math.max(3.8, elb2.scale * 0.028), light);
      drawBrassJoint(elb2, Math.max(6.0, elb2.scale * 0.044), light);
      drawBrassLimb(elb2, wri2, Math.max(3.3, wri2.scale * 0.024), light);
      drawBrassJoint(wri2, Math.max(5.2, wri2.scale * 0.036), light);

      // Sculpted mechanical hand + curled articulated grip fingers
      const armDir = norm3(sub3(wristPos, elbowPos));
      const handFwd = lerp(armDir.x, shadeAxisX.x * -0.5 + shadeAxisY.x * 0.6, grip);
      const handAngle = Math.atan2(wri2.y - elb2.y, wri2.x - elb2.x);
      const palmR = Math.max(6, wri2.scale * 0.042);

      ctx.save();
      ctx.translate(wri2.x, wri2.y);
      ctx.rotate(handAngle);
      ctx.translate(-palmR * 0.65 * grip, 0);

      // Palm chassis
      ctx.fillStyle = '#B8893D';
      ctx.strokeStyle = 'rgba(255, 244, 214, 0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(0, -palmR * 0.72, palmR * 1.45, palmR * 1.44, palmR * 0.55);
      ctx.fill();
      ctx.stroke();

      // Articulated 3 fingers curling cleanly around the hat rim when gripping or relaxed open gesture
      const curl = grip * 1.25 - gesture * 0.38;
      for (let f = -1; f <= 1; f++) {
        const fy = f * palmR * 0.44;
        const fLen = palmR * (f === 0 ? 1.12 : 0.96);
        const fx1 = palmR * 1.32 + Math.cos(curl * 0.7) * fLen * 0.55;
        const fy1 = fy + Math.sin(curl * 0.7) * fLen * 0.45 * (f === 0 ? 1 : 0.8);
        const fx2 = fx1 + Math.cos(curl * 1.45) * fLen * 0.5;
        const fy2 = fy1 + Math.sin(curl * 1.45) * fLen * 0.5;
        ctx.strokeStyle = '#ECC87D';
        ctx.lineWidth = Math.max(2.2, palmR * 0.28);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(palmR * 1.25, fy);
        ctx.lineTo(fx1, fy1);
        ctx.lineTo(fx2, fy2);
        ctx.stroke();
      }
      // Opposable brass thumb pinching rim
      const thumbCurl = grip * 0.95;
      ctx.strokeStyle = '#D2A152';
      ctx.lineWidth = Math.max(2.4, palmR * 0.3);
      ctx.beginPath();
      ctx.moveTo(palmR * 0.65, -palmR * 0.65);
      ctx.lineTo(palmR * 1.25, -palmR * (0.95 - thumbCurl * 0.45));
      ctx.stroke();
      ctx.restore();
      void handFwd;
    };

    const drawShade = () => {
      // Find leftmost & rightmost screen points of top & bottom ellipses for true 3D frustum silhouette
      let minTopIdx = 0, maxTopIdx = 0, minBotIdx = 0, maxBotIdx = 0;
      for (let i = 1; i < segs; i++) {
        if (topRing[i].p2.x < topRing[minTopIdx].p2.x) minTopIdx = i;
        if (topRing[i].p2.x > topRing[maxTopIdx].p2.x) maxTopIdx = i;
        if (botRing[i].p2.x < botRing[minBotIdx].p2.x) minBotIdx = i;
        if (botRing[i].p2.x > botRing[maxBotIdx].p2.x) maxBotIdx = i;
      }

      const drawEllipsePath = ring => {
        ctx.beginPath();
        ctx.moveTo(ring[0].p2.x, ring[0].p2.y);
        for (let i = 1; i < ring.length; i++) ctx.lineTo(ring[i].p2.x, ring[i].p2.y);
        ctx.closePath();
      };

      const botCenter2 = projectPoint(shadeBotC, camZ);
      const topCenter2 = projectPoint(shadeTopC, camZ);

      // Draw warm illuminated inner shade cavity when tilted/lifted!
      if (shadeVisibleUnderside || detach > 0.15) {
        drawEllipsePath(botRing);
        const innerR = Math.max(30, botCenter2.scale * shadeBotR);
        const inG = ctx.createRadialGradient(
          botCenter2.x, botCenter2.y, 4,
          botCenter2.x, botCenter2.y, innerR
        );
        if (light > 0.05) {
          inG.addColorStop(0, `rgba(255, 248, 224, ${(0.88 * light).toFixed(2)})`);
          inG.addColorStop(0.55, `rgba(232, 174, 80, ${(0.72 * light).toFixed(2)})`);
          inG.addColorStop(1, '#362714');
        } else {
          inG.addColorStop(0, '#2B251D');
          inG.addColorStop(1, '#14110E');
        }
        ctx.fillStyle = inG;
        ctx.fill();
      }

      // 3D Tapered Matte-Obsidian Cone Body
      const leftTop = topRing[minTopIdx].p2, rightTop = topRing[maxTopIdx].p2;
      const leftBot = botRing[minBotIdx].p2, rightBot = botRing[maxBotIdx].p2;
      const shBodyG = ctx.createLinearGradient(leftBot.x, leftBot.y, rightBot.x, rightBot.y);
      shBodyG.addColorStop(0, '#100E0C');
      shBodyG.addColorStop(0.28, '#2C2721');
      shBodyG.addColorStop(0.52, '#3B342B');
      shBodyG.addColorStop(0.84, '#1B1815');
      shBodyG.addColorStop(1, '#0C0B09');

      ctx.fillStyle = shBodyG;
      ctx.beginPath();
      ctx.moveTo(leftTop.x, leftTop.y);
      ctx.lineTo(rightTop.x, rightTop.y);
      // Trace front half of bottom ellipse smoothly from rightBot to leftBot
      for (let step = 0; step <= segs; step++) {
        const idx = (maxBotIdx + step) % segs;
        ctx.lineTo(botRing[idx].p2.x, botRing[idx].p2.y);
        if (idx === minBotIdx) break;
      }
      ctx.closePath();
      ctx.fill();

      // Soft warm specular crease down left side of shade
      ctx.strokeStyle = `rgba(255, 242, 212, ${(0.10 + light * 0.14).toFixed(2)})`;
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(lerp(leftTop.x, rightTop.x, 0.24), lerp(leftTop.y, rightTop.y, 0.24) + 4);
      ctx.lineTo(lerp(leftBot.x, rightBot.x, 0.20), lerp(leftBot.y, rightBot.y, 0.20) - 5);
      ctx.stroke();

      // Top cap + brass finial nut
      drawEllipsePath(topRing);
      const capG = ctx.createLinearGradient(leftTop.x, topCenter2.y, rightTop.x, topCenter2.y);
      capG.addColorStop(0, '#6B5129');
      capG.addColorStop(0.45, '#F2D79C');
      capG.addColorStop(1, '#4C381B');
      ctx.fillStyle = capG;
      ctx.fill();

      const finial2 = projectPoint(add3(shadeTopC, scale3(shadeAxisY, 0.045)), camZ);
      drawBrassJoint(finial2, Math.max(5.5, finial2.scale * 0.042), light);

      // Sleek brushed-gold bottom rim of shade (what the hand grips!)
      ctx.strokeStyle = '#EBC87E';
      ctx.lineWidth = Math.max(2.4, botCenter2.scale * 0.02);
      ctx.beginPath();
      let started = false;
      for (let step = 0; step <= segs; step++) {
        const idx = (maxBotIdx + step) % segs;
        if (!started) { ctx.moveTo(botRing[idx].p2.x, botRing[idx].p2.y); started = true; }
        else ctx.lineTo(botRing[idx].p2.x, botRing[idx].p2.y);
        if (idx === minBotIdx) break;
      }
      ctx.stroke();
    };

    // Depth-ordered drawing so torso, detached hat-shade, and articulated arm overlap accurately in 3D
    if (!armInFrontOfTorso) drawArm();
    drawSpine();
    drawShade();
    if (armInFrontOfTorso) drawArm();

    if (!done || !reduceMotion) {
      raf = requestAnimationFrame(drawFrame);
    }
  };

  raf = requestAnimationFrame(drawFrame);

  return () => {
    destroyed = true;
    cancelAnimationFrame(raf);
    ro?.disconnect();
    window.removeEventListener('resize', resize);
    window.removeEventListener('pointermove', onPointerMove);
  };
}
