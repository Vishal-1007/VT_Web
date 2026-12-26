/*
 * Vyntrix hero scene — a tiny, dependency-free 3D renderer on a 2D canvas.
 * 2×2×2 cube cluster (corner pointing down) spinning horizontally, a tilted
 * ring spinning the opposite way, a glowing platform and twinkling stars.
 * Interaction: the scene leans toward the cursor, hovering the cube spreads
 * it apart, and dragging spins it with inertia.
 */
(() => {
  const host = document.querySelector(".hero-visual");
  const canvas = document.querySelector("#hero-canvas");
  if (!host || !canvas || !canvas.getContext) return;

  const ctx = canvas.getContext("2d");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  // ---------- tiny vector helpers (all in-place on [x, y, z]) ----------
  const rotX = (p, a) => {
    const c = Math.cos(a), s = Math.sin(a), y = p[1], z = p[2];
    p[1] = y * c - z * s;
    p[2] = y * s + z * c;
    return p;
  };
  const rotY = (p, a) => {
    const c = Math.cos(a), s = Math.sin(a), x = p[0], z = p[2];
    p[0] = x * c + z * s;
    p[2] = -x * s + z * c;
    return p;
  };
  const rotZ = (p, a) => {
    const c = Math.cos(a), s = Math.sin(a), x = p[0], y = p[1];
    p[0] = x * c - y * s;
    p[1] = x * s + y * c;
    return p;
  };
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const norm = (v) => {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  };
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = (rate, dt) => 1 - Math.exp(-rate * dt);

  // ---------- scene constants (world units, scaled by `unit` on screen) ----------
  const CUBE = 56;
  const GAP = 7;
  const GAP_HOVER = 20;
  const CAMERA_DIST = 900;
  const CAMERA_PITCH = 0.32; // looking slightly down at the scene
  const ORIENT_Z = Math.atan(Math.SQRT2); // puts the cluster's body diagonal vertical
  const SPIN_SPEED = 0.45; // rad/s, cube
  const RING_SPEED = 0.7; // rad/s, ring (opposite direction)
  const RING_RADIUS = 158;
  const RING_TILT_X = 0.16;
  const RING_TILT_Z = -0.34;
  const PLATFORM_Y = 178;

  const LIGHT = norm([-0.45, -0.8, -0.55]);
  const HALF = norm([LIGHT[0], LIGHT[1], LIGHT[2] - 1]); // Blinn half-vector, viewer at -z

  // Unit cube: vertex i has bits (x, y, z); faces with outward normals.
  const CUBE_VERTS = Array.from({ length: 8 }, (_, i) => [
    i & 1 ? 0.5 : -0.5,
    i & 2 ? 0.5 : -0.5,
    i & 4 ? 0.5 : -0.5,
  ]);
  const CUBE_FACES = [
    { v: [1, 3, 7, 5], n: [1, 0, 0] },
    { v: [0, 4, 6, 2], n: [-1, 0, 0] },
    { v: [2, 6, 7, 3], n: [0, 1, 0] },
    { v: [0, 1, 5, 4], n: [0, -1, 0] },
    { v: [4, 5, 7, 6], n: [0, 0, 1] },
    { v: [0, 2, 3, 1], n: [0, 0, -1] },
  ];
  const CELLS = [];
  for (let i = 0; i < 8; i++) {
    CELLS.push([i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1]);
  }

  // Running-bond brick layout on a unit face (u, v in 0..1): 4 courses,
  // alternate courses offset by half a brick, with a thin mortar joint.
  const BRICK_ROWS = 4;
  const MORTAR = 0.022;
  const BRICKS = [];
  for (let row = 0; row < BRICK_ROWS; row++) {
    const v0 = row / BRICK_ROWS + MORTAR;
    const v1 = (row + 1) / BRICK_ROWS - MORTAR;
    const joints = row % 2 ? [0, 0.25, 0.75, 1] : [0, 0.5, 1];
    for (let j = 0; j < joints.length - 1; j++) {
      BRICKS.push([joints[j] + MORTAR, v0, joints[j + 1] - MORTAR, v1]);
    }
  }
  // Stable per-brick tone variation in -1..1.
  const brickTone = (a, b, c) => {
    const x = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
    return (x - Math.floor(x)) * 2 - 1;
  };

  // Seeded random so the layout is stable between resizes.
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

  const stars = Array.from({ length: 90 }, () => ({
    x: rand(),
    y: rand(),
    r: 0.4 + rand() * 1.3,
    base: 0.25 + rand() * 0.6,
    speed: 0.6 + rand() * 2.2,
    phase: rand() * Math.PI * 2,
    sparkle: rand() < 0.08,
  }));

  const motes = Array.from({ length: 30 }, () => ({
    radius: 105 + rand() * 120,
    angle: rand() * Math.PI * 2,
    y: -110 + rand() * 230,
    speed: (0.15 + rand() * 0.35) * (rand() < 0.5 ? 1 : -1),
    size: 0.6 + rand() * 1.4,
    phase: rand() * Math.PI * 2,
  }));

  // ---------- state ----------
  const state = {
    width: 0,
    height: 0,
    dpr: 1,
    unit: 1,
    cx: 0,
    cy: 0,
    time: 0,
    spin: 0.35,
    spinVel: SPIN_SPEED,
    ring: 0,
    yaw: 0,
    pitch: 0,
    targetYaw: 0,
    targetPitch: 0,
    hover: 0,
    hoverTarget: 0,
    dragging: false,
    dragX: 0,
    dragVel: 0,
    clusterX: 0,
    clusterY: 0,
    clusterR: 0,
    running: false,
    visible: true,
    last: 0,
  };

  // ---------- projection ----------
  // World → camera: lean (yaw/pitch from cursor) then fixed camera pitch.
  const toCamera = (p) => {
    rotY(p, state.yaw);
    rotX(p, CAMERA_PITCH + state.pitch);
    return p;
  };
  const project = (p) => {
    const k = CAMERA_DIST / (CAMERA_DIST + p[2]);
    return [state.cx + p[0] * k * state.unit, state.cy + p[1] * k * state.unit, p[2], k];
  };

  // Orient a cluster-local vector so a cube corner points straight down,
  // then apply the horizontal spin.
  const orient = (p, spin) => rotY(rotZ(rotY(p, Math.PI / 4), ORIENT_Z), spin);

  const circlePoints = (r, y, steps = 64, spin = 0) => {
    const pts = [];
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2 + spin;
      pts.push(project(toCamera([Math.cos(a) * r, y, Math.sin(a) * r])));
    }
    return pts;
  };
  const tracePoly = (pts) => {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
  };

  // ---------- drawing ----------
  function drawStars(t) {
    const { width: w, height: h } = state;
    for (const s of stars) {
      const tw = reduceMotion.matches ? 0.7 : 0.5 + 0.5 * Math.sin(t * s.speed + s.phase);
      const a = s.base * (0.2 + 0.8 * tw);
      const x = s.x * w;
      const y = s.y * h;
      ctx.fillStyle = `rgba(150, 205, 255, ${a})`;
      ctx.beginPath();
      ctx.arc(x, y, s.r, 0, Math.PI * 2);
      ctx.fill();
      if (s.sparkle) {
        const len = 3 + tw * 5;
        ctx.strokeStyle = `rgba(170, 220, 255, ${a * 0.7})`;
        ctx.lineWidth = 0.6;
        ctx.beginPath();
        ctx.moveTo(x - len, y);
        ctx.lineTo(x + len, y);
        ctx.moveTo(x, y - len);
        ctx.lineTo(x, y + len);
        ctx.stroke();
      }
    }
  }

  function drawFloor(t) {
    const y = PLATFORM_Y + 26;
    ctx.lineWidth = 1;
    // radial grid lines
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      const p1 = project(toCamera([Math.cos(a) * 140, y, Math.sin(a) * 140]));
      const p2 = project(toCamera([Math.cos(a) * 300, y, Math.sin(a) * 300]));
      const g = ctx.createLinearGradient(p1[0], p1[1], p2[0], p2[1]);
      g.addColorStop(0, "rgba(40, 130, 255, 0.22)");
      g.addColorStop(1, "rgba(40, 130, 255, 0)");
      ctx.strokeStyle = g;
      ctx.beginPath();
      ctx.moveTo(p1[0], p1[1]);
      ctx.lineTo(p2[0], p2[1]);
      ctx.stroke();
    }
    // concentric rings, the middle one with dashes drifting around
    [
      [175, 0.2, 0],
      [225, 0.14, 1],
      [280, 0.07, 0],
    ].forEach(([r, a, dashed]) => {
      const pts = circlePoints(r, y, 96, dashed ? t * 0.08 : 0);
      ctx.strokeStyle = `rgba(60, 150, 255, ${a})`;
      if (dashed) {
        ctx.beginPath();
        for (let i = 0; i < pts.length; i += 2) {
          const b = pts[(i + 1) % pts.length];
          ctx.moveTo(pts[i][0], pts[i][1]);
          ctx.lineTo(b[0], b[1]);
        }
        ctx.stroke();
      } else {
        tracePoly(pts);
        ctx.stroke();
      }
    });
  }

  // Strokes only the segments of a projected circle on the camera side
  // (front) or the far side (back) of the given depth.
  function strokeHalf(pts, zMid, front) {
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      if (front !== (a[2] + b[2]) / 2 < zMid) continue;
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
    }
    ctx.stroke();
  }

  // A machined metal disc: brushed side band, bevelled top rim and grooves.
  function drawTier(r, top, height, topFill, rim, grooves = []) {
    const topPts = circlePoints(r, top);
    const botPts = circlePoints(r, top + height);
    const zMid = project(toCamera([0, top, 0]))[2];
    let minI = 0, maxI = 0;
    topPts.forEach((p, i) => {
      if (p[0] < topPts[minI][0]) minI = i;
      if (p[0] > topPts[maxI][0]) maxI = i;
    });
    const left = topPts[minI][0];
    const right = topPts[maxI][0];

    // side band shaded like a lit cylinder: dark edges, sheen left of centre
    const side = ctx.createLinearGradient(left, 0, right, 0);
    side.addColorStop(0, "#02060f");
    side.addColorStop(0.18, "#0a1b3f");
    side.addColorStop(0.38, "#2a4f8c");
    side.addColorStop(0.46, "#16346c");
    side.addColorStop(0.72, "#0a1a3c");
    side.addColorStop(1, "#02050c");
    ctx.fillStyle = side;
    tracePoly(botPts);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(left, topPts[minI][1]);
    ctx.lineTo(right, topPts[maxI][1]);
    ctx.lineTo(botPts[maxI][0], botPts[maxI][1]);
    ctx.lineTo(botPts[minI][0], botPts[minI][1]);
    ctx.closePath();
    ctx.fill();

    // darker lower lip where the side meets the floor
    ctx.strokeStyle = "rgba(0, 0, 0, 0.55)";
    ctx.lineWidth = 2;
    strokeHalf(botPts, zMid, true);
    ctx.strokeStyle = rim;
    ctx.lineWidth = 1;
    strokeHalf(botPts, zMid, true);

    ctx.fillStyle = topFill;
    tracePoly(topPts);
    ctx.fill();

    // machined grooves on the top face
    for (const g of grooves) {
      const pts = circlePoints(g, top);
      ctx.strokeStyle = "rgba(0, 4, 16, 0.55)";
      ctx.lineWidth = 1.6;
      tracePoly(pts);
      ctx.stroke();
      ctx.strokeStyle = "rgba(120, 190, 255, 0.14)";
      ctx.lineWidth = 0.8;
      strokeHalf(pts, zMid, true);
    }

    // bevel: bright chamfer on the near edge, faint on the far edge
    ctx.strokeStyle = "rgba(90, 160, 255, 0.28)";
    ctx.lineWidth = 1;
    strokeHalf(topPts, zMid, false);
    ctx.strokeStyle = rim;
    ctx.lineWidth = 1.6;
    strokeHalf(topPts, zMid, true);
    ctx.strokeStyle = "rgba(220, 240, 255, 0.35)";
    ctx.lineWidth = 0.7;
    strokeHalf(topPts, zMid, true);
    return { topPts, zMid };
  }

  // Small LEDs set into the side of a tier, with a slow chase.
  function drawLeds(r, y, count, t) {
    const zMid = project(toCamera([0, y, 0]))[2];
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const p = project(toCamera([Math.cos(a) * r, y, Math.sin(a) * r]));
      if (p[2] > zMid - r * 0.15) continue; // only the side facing us
      const chase = reduceMotion.matches ? 0.6 : 0.5 + 0.5 * Math.sin(a * 4 - t * 3);
      const s = (0.9 + chase * 0.8) * p[3] * state.unit * 1.3;
      ctx.fillStyle = `rgba(70, 170, 255, ${0.12 + chase * 0.25})`;
      ctx.beginPath();
      ctx.ellipse(p[0], p[1], s * 4, s * 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(190, 235, 255, ${0.45 + chase * 0.55})`;
      ctx.beginPath();
      ctx.ellipse(p[0], p[1], s * 1.6, s * 0.8, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawPlatform(t) {
    const centre = project(toCamera([0, PLATFORM_Y - 12, 0]));
    const u = state.unit;

    // soft pool of light under the platform
    const pool = ctx.createRadialGradient(centre[0], centre[1], 0, centre[0], centre[1], 230 * u);
    pool.addColorStop(0, "rgba(20, 110, 255, 0.28)");
    pool.addColorStop(1, "rgba(20, 110, 255, 0)");
    ctx.fillStyle = pool;
    ctx.beginPath();
    ctx.ellipse(centre[0], centre[1] + 14 * u, 230 * u, 80 * u, 0, 0, Math.PI * 2);
    ctx.fill();

    // contact shadow grounding the base on the floor
    const base = project(toCamera([0, PLATFORM_Y + 18, 0]));
    const shadow = ctx.createRadialGradient(base[0], base[1], 0, base[0], base[1], 160 * u);
    shadow.addColorStop(0, "rgba(0, 2, 10, 0.75)");
    shadow.addColorStop(0.75, "rgba(0, 2, 10, 0.35)");
    shadow.addColorStop(1, "rgba(0, 2, 10, 0)");
    ctx.fillStyle = shadow;
    ctx.beginPath();
    ctx.ellipse(base[0], base[1] + 4 * u, 160 * u, 48 * u, 0, 0, Math.PI * 2);
    ctx.fill();

    const lowerTop = ctx.createRadialGradient(centre[0], centre[1] - 10 * u, 0, centre[0], centre[1], 140 * u);
    lowerTop.addColorStop(0, "#123068");
    lowerTop.addColorStop(0.7, "#0b1d46");
    lowerTop.addColorStop(1, "#071330");
    drawTier(135, PLATFORM_Y, 18, lowerTop, "rgba(80, 170, 255, 0.6)", [128, 104]);
    drawLeds(135.5, PLATFORM_Y + 9, 72, t);

    // rotating tick marks on the lower tier
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2 + t * 0.15;
      const p1 = project(toCamera([Math.cos(a) * 112, PLATFORM_Y, Math.sin(a) * 112]));
      const p2 = project(toCamera([Math.cos(a) * 124, PLATFORM_Y, Math.sin(a) * 124]));
      const lit = 0.5 + 0.5 * Math.sin(a * 3 - t * 2);
      ctx.strokeStyle = `rgba(80, 180, 255, ${0.15 + lit * 0.55})`;
      ctx.beginPath();
      ctx.moveTo(p1[0], p1[1]);
      ctx.lineTo(p2[0], p2[1]);
      ctx.stroke();
    }

    const topY = PLATFORM_Y - 12;
    const topFill = ctx.createRadialGradient(centre[0], centre[1], 0, centre[0], centre[1], 95 * u);
    topFill.addColorStop(0, "#1f6dff");
    topFill.addColorStop(0.55, "#0c2f86");
    topFill.addColorStop(1, "#081a48");
    drawTier(95, topY, 12, topFill, "rgba(120, 205, 255, 0.75)", [86, 48]);

    // glowing inner ring
    const glowPts = circlePoints(70, topY);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    tracePoly(glowPts);
    ctx.strokeStyle = "rgba(40, 140, 255, 0.35)";
    ctx.lineWidth = 7 * u;
    ctx.stroke();
    ctx.strokeStyle = "rgba(120, 220, 255, 0.95)";
    ctx.lineWidth = 2;
    ctx.stroke();
    const pulse = reduceMotion.matches ? 1 : 0.85 + 0.15 * Math.sin(t * 2.2);
    const spot = ctx.createRadialGradient(centre[0], centre[1], 0, centre[0], centre[1], 60 * u);
    spot.addColorStop(0, `rgba(190, 235, 255, ${0.9 * pulse})`);
    spot.addColorStop(0.25, `rgba(60, 150, 255, ${0.45 * pulse})`);
    spot.addColorStop(1, "rgba(30, 100, 255, 0)");
    ctx.fillStyle = spot;
    ctx.beginPath();
    ctx.ellipse(centre[0], centre[1], 60 * u, 22 * u, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return centre;
  }

  function drawBeam(from, to) {
    const u = state.unit;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const g = ctx.createLinearGradient(0, from[1], 0, to[1]);
    g.addColorStop(0, "rgba(90, 180, 255, 0.0)");
    g.addColorStop(0.35, "rgba(90, 180, 255, 0.18)");
    g.addColorStop(1, "rgba(90, 190, 255, 0.4)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(from[0] - 6 * u, from[1]);
    ctx.lineTo(from[0] + 6 * u, from[1]);
    ctx.lineTo(to[0] + 34 * u, to[1]);
    ctx.lineTo(to[0] - 34 * u, to[1]);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function buildRing() {
    const segs = [];
    const steps = 120;
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const p = [Math.cos(a) * RING_RADIUS, 0, Math.sin(a) * RING_RADIUS];
      rotY(p, state.ring);
      rotX(p, RING_TILT_X);
      rotZ(p, RING_TILT_Z);
      p[1] += bob() * 0.6;
      segs.push({ a, p: project(toCamera(p)) });
    }
    return segs;
  }

  function drawRing(segs, front) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.lineCap = "round";
    for (let i = 1; i < segs.length; i++) {
      const a = segs[i - 1].p;
      const b = segs[i].p;
      const z = (a[2] + b[2]) / 2;
      if (front !== z < 0) continue;
      // two bright "comet" arcs fixed to the ring make its spin readable
      const head = Math.pow(0.5 + 0.5 * Math.cos(segs[i].a * 2), 6);
      const depth = front ? 1 : 0.45;
      const alpha = (0.22 + 0.7 * head) * depth;
      ctx.strokeStyle = `rgba(${lerp(60, 170, head)}, ${lerp(140, 225, head)}, 255, ${alpha})`;
      ctx.lineWidth = (1.1 + head * 1.8) * a[3] * state.unit * 1.4;
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.stroke();
      if (head > 0.6 && front) {
        ctx.strokeStyle = `rgba(60, 150, 255, ${0.12 * head})`;
        ctx.lineWidth = 9 * state.unit;
        ctx.stroke();
      }
    }
    // beads riding on the ring
    for (let k = 0; k < 3; k++) {
      const idx = Math.round(((k / 3) * segs.length + 20) % (segs.length - 1));
      const p = segs[idx].p;
      if (front !== p[2] < 0) continue;
      const r = 2.2 * p[3] * state.unit * 1.4;
      const g = ctx.createRadialGradient(p[0], p[1], 0, p[0], p[1], r * 5);
      g.addColorStop(0, "rgba(220, 245, 255, 0.95)");
      g.addColorStop(0.3, "rgba(80, 170, 255, 0.5)");
      g.addColorStop(1, "rgba(40, 120, 255, 0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p[0], p[1], r * 5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawMotes(t, front) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const m of motes) {
      const a = m.angle + t * m.speed;
      const p = project(toCamera([Math.cos(a) * m.radius, m.y + bob() * 0.4, Math.sin(a) * m.radius]));
      if (front !== p[2] < 0) continue;
      const tw = reduceMotion.matches ? 0.7 : 0.5 + 0.5 * Math.sin(t * 2.4 + m.phase);
      const r = m.size * p[3] * state.unit * 1.3;
      ctx.fillStyle = `rgba(150, 215, 255, ${(0.25 + 0.65 * tw) * (front ? 1 : 0.55)})`;
      ctx.beginPath();
      ctx.arc(p[0], p[1], r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  const bob = () => (reduceMotion.matches ? 0 : Math.sin(state.time * 1.1) * 7);

  function drawCluster() {
    const gap = lerp(GAP, GAP_HOVER, state.hover);
    const step = (CUBE + gap) / 2;
    const yOff = bob();
    const cubes = [];
    let lowest = null;

    CELLS.forEach((cell, idx) => {
      const center = toCamera(
        (() => {
          const c = orient([cell[0] * step, cell[1] * step, cell[2] * step], state.spin);
          c[1] += yOff;
          return c;
        })(),
      );
      const verts = CUBE_VERTS.map((v) => {
        const p = orient([cell[0] * step + v[0] * CUBE, cell[1] * step + v[1] * CUBE, cell[2] * step + v[2] * CUBE], state.spin);
        p[1] += yOff;
        return toCamera(p);
      });
      const proj = verts.map(project);
      for (const p of proj) if (!lowest || p[1] > lowest[1]) lowest = p;
      cubes.push({ idx, z: center[2], verts, proj });
    });
    cubes.sort((a, b) => b.z - a.z);

    const glowBoost = state.hover;
    for (const cube of cubes) {
      CUBE_FACES.forEach((face, faceIdx) => {
        const n = toCamera(orient([...face.n], state.spin));
        const c = [0, 0, 0];
        face.v.forEach((i) => {
          c[0] += cube.verts[i][0] / 4;
          c[1] += cube.verts[i][1] / 4;
          c[2] += cube.verts[i][2] / 4;
        });
        // back-face cull against the camera at (0, 0, -D)
        if (dot(n, [c[0], c[1], c[2] + CAMERA_DIST]) >= 0) return;

        const diff = Math.max(0, dot(n, LIGHT));
        const spec = Math.pow(Math.max(0, dot(n, HALF)), 24);
        const rim = 1 - Math.abs(n[2]);
        const r = Math.min(255, lerp(6, 40, diff) + spec * 150 + rim * 10);
        const g = Math.min(255, lerp(22, 115, diff) + spec * 140 + rim * 30 + glowBoost * 15);
        const b = Math.min(255, lerp(78, 255, diff) + spec * 60 + rim * 40);

        const pts = face.v.map((i) => cube.proj[i]);
        let top = pts[0], bottom = pts[0];
        for (const p of pts) {
          if (p[1] < top[1]) top = p;
          if (p[1] > bottom[1]) bottom = p;
        }
        const grad = ctx.createLinearGradient(top[0], top[1], bottom[0], bottom[1]);
        grad.addColorStop(0, `rgb(${Math.min(255, r * 1.35 + 10)}, ${Math.min(255, g * 1.3 + 10)}, ${Math.min(255, b * 1.1 + 10)})`);
        grad.addColorStop(1, `rgb(${r * 0.55}, ${g * 0.6}, ${b * 0.7})`);

        // mortar: the recessed face behind the bricks
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < 4; i++) ctx.lineTo(pts[i][0], pts[i][1]);
        ctx.closePath();
        ctx.fillStyle = `rgb(${r * 0.22 + 4}, ${g * 0.25 + 8}, ${b * 0.32 + 14})`;
        ctx.fill();

        // face basis in camera space: P(u, v) = A + U*u + V*v
        const A = cube.verts[face.v[0]];
        const B = cube.verts[face.v[1]];
        const Dv = cube.verts[face.v[3]];
        const U = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
        const V = [Dv[0] - A[0], Dv[1] - A[1], Dv[2] - A[2]];
        const at = (u, v) => project([A[0] + U[0] * u + V[0] * v, A[1] + U[1] * u + V[1] * v, A[2] + U[2] * u + V[2] * v]);
        // how much each brick edge faces the light (for bevels)
        const lu = dot(norm(U), LIGHT);
        const lv = dot(norm(V), LIGHT);
        const edges = [
          { k: -lv, path: new Path2D() }, // v0 edge
          { k: lv, path: new Path2D() }, // v1 edge
          { k: -lu, path: new Path2D() }, // u0 edge
          { k: lu, path: new Path2D() }, // u1 edge
        ];

        BRICKS.forEach(([u0, v0, u1, v1], bi) => {
          const p00 = at(u0, v0), p10 = at(u1, v0), p11 = at(u1, v1), p01 = at(u0, v1);
          ctx.beginPath();
          ctx.moveTo(p00[0], p00[1]);
          ctx.lineTo(p10[0], p10[1]);
          ctx.lineTo(p11[0], p11[1]);
          ctx.lineTo(p01[0], p01[1]);
          ctx.closePath();
          ctx.fillStyle = grad;
          ctx.fill();
          const tone = brickTone(cube.idx, faceIdx, bi);
          ctx.fillStyle = tone > 0 ? `rgba(170, 215, 255, ${tone * 0.13})` : `rgba(0, 6, 30, ${-tone * 0.3})`;
          ctx.fill();
          edges[0].path.moveTo(p00[0], p00[1]); edges[0].path.lineTo(p10[0], p10[1]);
          edges[1].path.moveTo(p01[0], p01[1]); edges[1].path.lineTo(p11[0], p11[1]);
          edges[2].path.moveTo(p00[0], p00[1]); edges[2].path.lineTo(p01[0], p01[1]);
          edges[3].path.moveTo(p10[0], p10[1]); edges[3].path.lineTo(p11[0], p11[1]);
        });

        // bevelled brick edges: lit on the light side, shaded opposite
        ctx.lineWidth = 0.9;
        for (const e of edges) {
          if (Math.abs(e.k) < 0.05) continue;
          ctx.strokeStyle = e.k > 0
            ? `rgba(200, 235, 255, ${Math.min(0.55, e.k * 0.7)})`
            : `rgba(0, 4, 20, ${Math.min(0.6, -e.k * 0.8)})`;
          ctx.stroke(e.path);
        }

        // cube outline
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < 4; i++) ctx.lineTo(pts[i][0], pts[i][1]);
        ctx.closePath();
        ctx.strokeStyle = `rgba(140, 210, 255, ${0.3 + 0.45 * diff + 0.25 * glowBoost})`;
        ctx.lineWidth = 1.1;
        ctx.stroke();
      });
    }
    return lowest;
  }

  function render() {
    const { width: w, height: h, dpr, time: t } = state;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    drawStars(t);
    drawFloor(t);
    const platformTop = drawPlatform(t);

    const clusterCentre = project(toCamera([0, bob(), 0]));
    state.clusterX = clusterCentre[0];
    state.clusterY = clusterCentre[1];
    state.clusterR = 120 * state.unit;

    // halo behind the cluster
    const halo = ctx.createRadialGradient(clusterCentre[0], clusterCentre[1], 0, clusterCentre[0], clusterCentre[1], 190 * state.unit);
    halo.addColorStop(0, `rgba(30, 110, 255, ${0.32 + 0.12 * state.hover})`);
    halo.addColorStop(1, "rgba(30, 110, 255, 0)");
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, w, h);

    const ring = buildRing();
    drawRing(ring, false);
    drawMotes(t, false);
    const lowest = drawCluster();
    if (lowest) drawBeam(lowest, platformTop);
    drawRing(ring, true);
    drawMotes(t, true);
  }

  // ---------- loop ----------
  function frame(now) {
    if (!state.running) return;
    const dt = Math.min(0.05, (now - (state.last || now)) / 1000);
    state.last = now;
    const still = reduceMotion.matches;
    state.time += dt;

    if (!state.dragging) {
      const base = still ? 0 : SPIN_SPEED;
      state.spinVel += (base - state.spinVel) * ease(1.6, dt);
      state.spin += state.spinVel * dt;
    }
    if (!still) state.ring -= RING_SPEED * dt;
    state.yaw += (state.targetYaw - state.yaw) * ease(4, dt);
    state.pitch += (state.targetPitch - state.pitch) * ease(4, dt);
    state.hover += (state.hoverTarget - state.hover) * ease(6, dt);

    render();
    requestAnimationFrame(frame);
  }

  function start() {
    if (state.running || !state.visible || document.hidden) return;
    state.running = true;
    state.last = 0;
    requestAnimationFrame(frame);
  }
  const stop = () => (state.running = false);

  function resize() {
    const rect = host.getBoundingClientRect();
    state.width = rect.width;
    state.height = rect.height;
    state.dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(rect.width * state.dpr);
    canvas.height = Math.round(rect.height * state.dpr);
    state.unit = Math.min(rect.width / 640, rect.height / 520);
    state.cx = rect.width / 2;
    state.cy = rect.height * 0.4;
    render();
  }

  // ---------- interaction ----------
  host.addEventListener("pointermove", (e) => {
    const rect = host.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const nx = (x / rect.width) * 2 - 1;
    const ny = (y / rect.height) * 2 - 1;

    if (state.dragging) {
      const dx = e.clientX - state.dragX;
      state.dragX = e.clientX;
      const delta = dx * 0.012;
      state.spin += delta;
      state.dragVel = delta / (1 / 60);
      state.targetPitch = Math.max(-0.25, Math.min(0.3, ny * 0.25));
      return;
    }
    if (e.pointerType === "mouse") {
      state.targetYaw = nx * 0.35;
      state.targetPitch = ny * 0.14;
    }
    const over = Math.hypot(x - state.clusterX, y - state.clusterY) < state.clusterR;
    state.hoverTarget = over ? 1 : 0;
    host.classList.toggle("is-hovering-cube", over);
  });

  host.addEventListener("pointerleave", () => {
    if (state.dragging) return;
    state.targetYaw = 0;
    state.targetPitch = 0;
    state.hoverTarget = 0;
    host.classList.remove("is-hovering-cube");
  });

  host.addEventListener("pointerdown", (e) => {
    state.dragging = true;
    state.dragX = e.clientX;
    state.dragVel = 0;
    state.hoverTarget = 1;
    host.classList.add("is-dragging");
    host.setPointerCapture(e.pointerId);
    start();
  });

  const endDrag = (e) => {
    if (!state.dragging) return;
    state.dragging = false;
    state.spinVel = Math.max(-8, Math.min(8, state.dragVel));
    state.targetPitch = 0;
    if (e.pointerType !== "mouse") {
      state.hoverTarget = 0;
      state.targetYaw = 0;
    }
    host.classList.remove("is-dragging");
  };
  host.addEventListener("pointerup", endDrag);
  host.addEventListener("pointercancel", endDrag);

  // ---------- lifecycle ----------
  new ResizeObserver(resize).observe(host);
  new IntersectionObserver(([entry]) => {
    state.visible = entry.isIntersecting;
    state.visible ? start() : stop();
  }).observe(host);
  document.addEventListener("visibilitychange", () => (document.hidden ? stop() : start()));

  resize();
  start();
})();
