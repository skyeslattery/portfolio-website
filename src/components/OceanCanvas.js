import React, { useEffect, useRef } from 'react';
import { updateFrost } from './Frost';
import { createGlyphRenderer } from './GlyphGL';

const BAYER4 = [
  [0 / 16, 8 / 16, 2 / 16, 10 / 16],
  [12 / 16, 4 / 16, 14 / 16, 6 / 16],
  [3 / 16, 11 / 16, 1 / 16, 9 / 16],
  [15 / 16, 7 / 16, 13 / 16, 5 / 16]
];

const GLYPHS = [' ', '.', ':', '-', '=', '+', '*', '#', '%', '@'];

const PALETTES = {
  light: {
    bg: '#f0ede6',
    gridDot: 'rgba(20, 19, 17, 0.068)',
    ink: ['#d4cfc5', '#a8a296', '#6e685f', '#36332e', '#141311'],
    slate: ['#cfd3d7', '#9ea4ac', '#626872', '#31353c', '#14171c'],
    taupe: ['#dad1c2', '#b6a894', '#7d6f5d', '#4a4033', '#221c15']
  },
  dark: {
    bg: '#09090a',
    gridDot: 'rgba(242, 237, 228, 0.055)',
    ink: ['#181819', '#343331', '#6b6964', '#b4afa6', '#f2ede4'],
    slate: ['#161617', '#2f2f31', '#5f6063', '#a2a3a6', '#e3e4e6'],
    taupe: ['#1b1916', '#3a342c', '#746a5c', '#b7aa96', '#efe4d2']
  }
};

const TAU = Math.PI * 2;
// Lands on every vsync at 60Hz and every other one at 120Hz.
const FRAME_MS = 14;
const MAX_WAKE = 360;
const PAL_INK = 0;
const PAL_SLATE = 1;
const PAL_TAUPE = 2;
const SWIRL_DIRS = [1, -1, 1, -1];
const PATH_CAP = 20;
const PATH_SAMPLE_DT = 0.1;
const POW072_N = 4096;
const POW072_LUT = new Float32Array(POW072_N + 1);
for (let i = 0; i <= POW072_N; i++) {
  POW072_LUT[i] = Math.pow(i / POW072_N, 0.72);
}

const MANTA_STATIONS = new Float64Array([0, 0.18, 0.36, 0.54, 0.72, 0.88, 1.0]);
const MANTA_U_LEAD_BASE = new Float64Array(7);
const MANTA_U_TRAIL_BASE = new Float64Array(7);
for (let i = 0; i < 7; i++) {
  const v = MANTA_STATIONS[i];
  MANTA_U_LEAD_BASE[i] = 0.11 + 0.49 * Math.pow(v, 1.18);
  MANTA_U_TRAIL_BASE[i] = 0.94 - 0.30 * Math.sin(v * Math.PI * 0.52);
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function wrapAngle(a) {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
}

function smoothstep(t) {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

function palToId(pal) {
  if (typeof pal === 'number') return pal;
  return pal === 'slate' ? PAL_SLATE : pal === 'taupe' ? PAL_TAUPE : PAL_INK;
}

function getCellSize(width) {
  return Math.max(6, Math.min(10, Math.round(width / 142)));
}

function makeSpine(x, y, heading, count, segLengths) {
  const pts = [];
  let cx = x;
  let cy = y;
  for (let i = 0; i < count; i++) {
    pts.push({ x: cx, y: cy, angle: heading });
    if (i < count - 1) {
      const len = segLengths[i];
      cx -= Math.cos(heading) * len;
      cy -= Math.sin(heading) * len;
    }
  }
  return pts;
}

function dolphinRadius(len, u) {
  const rostrum = 0.017 * (1 - 0.52 * u);
  const bodyT = clamp((u - 0.08) / 0.92, 0, 1);
  const body = 0.082 * Math.sin(Math.pow(bodyT, 0.56) * Math.PI) * (1 - 0.52 * u);
  return Math.max(1.1, len * (rostrum + body));
}

function fishRadius(len, u) {
  const base = 0.030 * (1 - 0.52 * u);
  const swell = 0.132 * Math.sin(Math.pow(u, 0.54) * Math.PI) * (1 - 0.58 * u);
  return Math.max(1.2, len * (base + swell));
}

function slugRadius(len, u) {
  const base = 0.078 * (1 - 0.55 * u);
  const swell = 0.112 * Math.sin(Math.pow(u, 0.72) * Math.PI);
  return Math.max(1.4, len * (base + swell));
}

function createUnderwaterEngine() {
  let seed = 133742;
  function rand() {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  }

  const state = {
    initialized: false,
    width: 960,
    height: 600,
    minDim: 600,
    time: 0,
    creatures: []
  };

  const wakeX = new Float64Array(MAX_WAKE);
  const wakeY = new Float64Array(MAX_WAKE);
  const wakeVx = new Float64Array(MAX_WAKE);
  const wakeVy = new Float64Array(MAX_WAKE);
  const wakeAge = new Float64Array(MAX_WAKE);
  const wakeLife = new Float64Array(MAX_WAKE);
  const wakeWeight = new Float64Array(MAX_WAKE);
  const wakePal = new Array(MAX_WAKE);
  let wakeCount = 0;
  let wakeHead = 0;
  // Recent head positions per creature — used to push trailers off exact tracks.
  const pathX = [new Float64Array(PATH_CAP), new Float64Array(PATH_CAP), new Float64Array(PATH_CAP), new Float64Array(PATH_CAP)];
  const pathY = [new Float64Array(PATH_CAP), new Float64Array(PATH_CAP), new Float64Array(PATH_CAP), new Float64Array(PATH_CAP)];
  const pathLen = new Int32Array(4);
  const pathHead = new Int32Array(4);
  const pathAcc = new Float64Array(4);
  // Stable peel side for each ordered pair so trailers don't flip-flop back onto a track.
  const peelSide = new Int8Array(16);

  const mantaLeadX = new Float64Array(7);
  const mantaLeadY = new Float64Array(7);
  const mantaTrailX = new Float64Array(7);
  const mantaTrailY = new Float64Array(7);
  const mantaFlap = new Float64Array(7);
  const mantaTailX = new Float64Array(9);
  const mantaTailY = new Float64Array(9);

  const ptX = new Float64Array(24);
  const ptY = new Float64Array(24);
  const ptAng = new Float64Array(24);
  const ptNx = new Float64Array(24);
  const ptNy = new Float64Array(24);
  const skirtX = new Float64Array(16);
  const skirtY = new Float64Array(16);
  const skirtFade = new Float64Array(16);

  function syncCreatureRadii(m) {
    for (let c = 0; c < state.creatures.length; c++) {
      const cr = state.creatures[c];
      const n = cr.spine.length;
      if (cr.kind === 'manta') {
        if (!cr.discRadii) cr.discRadii = new Float64Array(8);
        if (!cr.tailRadii) cr.tailRadii = new Float64Array(9);
        for (let i = 0; i < 8; i++) {
          const u = i / 7;
          cr.discRadii[i] = (0.012 + 0.007 * Math.sin(u * Math.PI * 0.85) - 0.0065 * u) * m;
        }
        for (let i = 0; i < 9; i++) {
          const u = i / 8;
          cr.tailRadii[i] = Math.max(0.7, (0.0052 * (1 - 0.78 * u)) * m);
        }
        cr.tailRadii[0] = Math.max(0.8, 0.0052 * m);
      } else if (cr.kind === 'dolphin') {
        if (!cr.radii) cr.radii = new Float64Array(n);
        const len = cr.lengthFactor * m;
        for (let i = 0; i < n; i++) cr.radii[i] = dolphinRadius(len, i / (n - 1));
      } else if (cr.kind === 'slug') {
        if (!cr.radii) cr.radii = new Float64Array(n);
        if (!cr.skirtLat) cr.skirtLat = new Float64Array(n);
        const len = cr.lengthFactor * m;
        for (let i = 0; i < n; i++) {
          const u = i / (n - 1);
          cr.radii[i] = slugRadius(len, u);
          cr.skirtLat[i] = Math.sin(u * Math.PI);
        }
      } else {
        if (!cr.radii) cr.radii = new Float64Array(n);
        const len = cr.lengthFactor * m;
        for (let i = 0; i < n; i++) cr.radii[i] = fishRadius(len, i / (n - 1));
      }
    }
  }

  function createCreatures(w, h) {
    const m = Math.max(120, Math.min(w, h));
    state.minDim = m;

    const mantaDiscLen = 0.16 * m;
    const mantaTailLen = 0.165 * m;
    const mantaSegs = [];
    for (let i = 0; i < 7; i++) mantaSegs.push(mantaDiscLen / 7);
    for (let i = 0; i < 8; i++) mantaSegs.push(mantaTailLen / 8);

    const manta = {
      kind: 'manta',
      x: w * 0.22,
      y: h * 0.72,
      heading: -0.18,
      turnRate: 0,
      maxTurn: 0.96,
      baseSpeed: 0.068 * m,
      speed: 0.068 * m,
      radius: 0.13 * m,
      wanderAngle: -0.18,
      wanderTimer: 2.6,
      flapPhase: 0.4,
      swimPhase: 1.1,
      segLengths: mantaSegs,
      spine: makeSpine(w * 0.22, h * 0.72, -0.18, 16, mantaSegs),
      emitTimers: [0, 0, 0]
    };

    const dolphinLen = 0.255 * m;
    const dolphinSegs = [];
    for (let i = 0; i < 16; i++) dolphinSegs.push(dolphinLen / 16);

    const dolphin = {
      kind: 'dolphin',
      pal: 'slate',
      ridgePal: 'ink',
      lengthFactor: 0.255,
      x: w * 0.80,
      y: h * 0.24,
      heading: 2.95,
      turnRate: 0,
      maxTurn: 1.08,
      baseSpeed: 0.088 * m,
      speed: 0.088 * m,
      radius: 0.095 * m,
      wanderAngle: 2.95,
      wanderTimer: 2.2,
      swimPhase: 0.7,
      segLengths: dolphinSegs,
      spine: makeSpine(w * 0.80, h * 0.24, 2.95, 17, dolphinSegs),
      emitTimers: [0, 0]
    };

    const fishLen = 0.115 * m;
    const fishSegs = [];
    for (let i = 0; i < 9; i++) fishSegs.push(fishLen / 9);

    const fish = {
      kind: 'fish',
      pal: 'taupe',
      ridgePal: 'ink',
      lengthFactor: 0.115,
      x: w * 0.76,
      y: h * 0.74,
      heading: -1.38,
      turnRate: 0,
      maxTurn: 1.32,
      baseSpeed: 0.098 * m,
      speed: 0.098 * m,
      radius: 0.065 * m,
      wanderAngle: -1.38,
      wanderTimer: 1.8,
      swimPhase: 0.2,
      finPhase: 0.9,
      segLengths: fishSegs,
      spine: makeSpine(w * 0.76, h * 0.74, -1.38, 10, fishSegs),
      emitTimers: [0, 0, 0]
    };

    const slugLen = 0.135 * m;
    const slugSegs = [];
    for (let i = 0; i < 12; i++) slugSegs.push(slugLen / 12);

    const slug = {
      kind: 'slug',
      pal: 'taupe',
      ridgePal: 'slate',
      lengthFactor: 0.135,
      x: w * 0.20,
      y: h * 0.28,
      heading: 1.42,
      turnRate: 0,
      maxTurn: 1.05,
      baseSpeed: 0.058 * m,
      speed: 0.058 * m,
      radius: 0.072 * m,
      wanderAngle: 1.42,
      wanderTimer: 2.4,
      swimPhase: 2.1,
      segLengths: slugSegs,
      spine: makeSpine(w * 0.20, h * 0.28, 1.42, 13, slugSegs),
      emitTimers: [0, 0, 0]
    };

    state.creatures = [manta, dolphin, fish, slug];
    syncCreatureRadii(m);
  }

  function rescaleCreatures(newW, newH) {
    const oldW = state.width || newW;
    const oldH = state.height || newH;
    const sx = newW / Math.max(1, oldW);
    const sy = newH / Math.max(1, oldH);
    const m = Math.max(120, Math.min(newW, newH));
    state.minDim = m;

    for (let c = 0; c < state.creatures.length; c++) {
      const cr = state.creatures[c];
      cr.x *= sx;
      cr.y *= sy;
      for (let i = 0; i < cr.spine.length; i++) {
        cr.spine[i].x *= sx;
        cr.spine[i].y *= sy;
      }
      if (cr.kind === 'manta') {
        const disc = 0.16 * m;
        const tail = 0.165 * m;
        for (let i = 0; i < 7; i++) cr.segLengths[i] = disc / 7;
        for (let i = 7; i < 15; i++) cr.segLengths[i] = tail / 8;
        cr.baseSpeed = 0.068 * m;
        cr.radius = 0.13 * m;
      } else if (cr.kind === 'dolphin') {
        const len = cr.lengthFactor * m;
        for (let i = 0; i < 16; i++) cr.segLengths[i] = len / 16;
        cr.baseSpeed = 0.088 * m;
        cr.radius = 0.095 * m;
      } else if (cr.kind === 'slug') {
        const len = cr.lengthFactor * m;
        for (let i = 0; i < 12; i++) cr.segLengths[i] = len / 12;
        cr.baseSpeed = 0.058 * m;
        cr.radius = 0.072 * m;
      } else {
        const len = cr.lengthFactor * m;
        for (let i = 0; i < 9; i++) cr.segLengths[i] = len / 9;
        cr.baseSpeed = 0.098 * m;
        cr.radius = 0.065 * m;
      }
    }
    syncCreatureRadii(m);

    for (let i = 0; i < wakeCount; i++) {
      wakeX[i] *= sx;
      wakeY[i] *= sy;
    }

    state.width = newW;
    state.height = newH;
  }

  function spawnWake(x, y, vx, vy, weight, pal, life) {
    if (x < 0 || x > state.width || y < 0 || y > state.height) return;
    let idx;
    if (wakeCount < MAX_WAKE) {
      idx = wakeCount++;
    } else {
      idx = wakeHead;
      wakeHead = (wakeHead + 1) % MAX_WAKE;
    }
    wakeX[idx] = x;
    wakeY[idx] = y;
    wakeVx[idx] = vx;
    wakeVy[idx] = vy;
    wakeAge[idx] = 0;
    wakeLife[idx] = life;
    wakeWeight[idx] = weight < 0.12 ? 0.12 : weight > 0.30 ? 0.30 : weight;
    wakePal[idx] = pal;
  }

  function solveSpine(cr) {
    const spine = cr.spine;
    const segs = cr.segLengths;
    spine[0].x = cr.x;
    spine[0].y = cr.y;
    spine[0].angle = cr.heading;

    const maxBend = cr.kind === 'manta' ? 0.24 : cr.kind === 'dolphin' ? 0.22 : cr.kind === 'slug' ? 0.28 : 0.34;

    for (let i = 1; i < spine.length; i++) {
      const prev = spine[i - 1];
      const cur = spine[i];
      const dx = prev.x - cur.x;
      const dy = prev.y - cur.y;
      let a = Math.atan2(dy, dx);
      const diff = wrapAngle(a - prev.angle);
      if (Math.abs(diff) > maxBend) {
        a = prev.angle + Math.sign(diff) * maxBend;
      }
      const len = segs[i - 1];
      cur.x = prev.x - Math.cos(a) * len;
      cur.y = prev.y - Math.sin(a) * len;
      cur.angle = a;
    }
  }

  function updateCreatureSteering(cr, idx, dt) {
    const w = state.width;
    const h = state.height;
    const m = state.minDim;

    cr.wanderTimer -= dt;
    if (cr.wanderTimer <= 0) {
      const isSlug = cr.kind === 'slug';
      cr.wanderTimer = (isSlug ? 1.3 : 1.6) + rand() * (isSlug ? 1.8 : 2.2);
      const spread = isSlug ? 1.75 : 1.25;
      cr.wanderAngle = wrapAngle(cr.heading + (rand() - 0.5) * spread);
    }

    let steerX = Math.cos(cr.wanderAngle) * 0.85;
    let steerY = Math.sin(cr.wanderAngle) * 0.85;

    const marginX = Math.max(0.14 * m, w * 0.11);
    const marginY = Math.max(0.14 * m, h * 0.11);
    let edgePushX = 0;
    let edgePushY = 0;

    if (cr.x < marginX) {
      const t = (marginX - cr.x) / marginX;
      edgePushX += t * t * 2.6;
    } else if (cr.x > w - marginX) {
      const t = (cr.x - (w - marginX)) / marginX;
      edgePushX -= t * t * 2.6;
    }

    if (cr.y < marginY) {
      const t = (marginY - cr.y) / marginY;
      edgePushY += t * t * 2.6;
    } else if (cr.y > h - marginY) {
      const t = (cr.y - (h - marginY)) / marginY;
      edgePushY -= t * t * 2.6;
    }

    if (edgePushX !== 0 || edgePushY !== 0) {
      steerX += edgePushX;
      steerY += edgePushY;
      const cx = w * 0.5 - cr.x;
      const cy = h * 0.5 - cr.y;
      const cLen = Math.hypot(cx, cy) || 1;
      const swirlDir = SWIRL_DIRS[idx] || 1;
      steerX += (-cy / cLen) * 0.35 * swirlDir;
      steerY += (cx / cLen) * 0.35 * swirlDir;
    }

    const headX = cr.x;
    const headY = cr.y;
    const hCos = Math.cos(cr.heading);
    const hSin = Math.sin(cr.heading);
    const vx = hCos * cr.speed;
    const vy = hSin * cr.speed;
    const midIdx = Math.floor(cr.spine.length * 0.42);
    const midX = cr.spine[midIdx].x;
    const midY = cr.spine[midIdx].y;

    let avoidX = 0;
    let avoidY = 0;
    let maxUrgency = 0;

    function accumulateProbeAvoid(px, py, wProbe, minSep) {
      const dx = headX - px;
      const dy = headY - py;
      const dist = Math.hypot(dx, dy);
      const targetSep = minSep * wProbe * 1.35;
      if (dist < targetSep && dist > 0.001) {
        const u = smoothstep(1 - dist / targetSep);
        if (u > maxUrgency) maxUrgency = u;
        const strength = u * 3.8;
        const nx = dx / dist;
        const ny = dy / dist;
        avoidX += nx * strength;
        avoidY += ny * strength;
        const side = nx * -hSin + ny * hCos >= 0 ? 1 : -1;
        avoidX += -ny * side * strength * 0.65;
        avoidY += nx * side * strength * 0.65;
      }
      const mdx = midX - px;
      const mdy = midY - py;
      const mDist = Math.hypot(mdx, mdy);
      if (mDist < targetSep * 0.9 && mDist > 0.001) {
        const mStrength = smoothstep(1 - mDist / (targetSep * 0.9)) * 1.8;
        avoidX += (mdx / mDist) * mStrength;
        avoidY += (mdy / mDist) * mStrength;
      }
    }

    for (let j = 0; j < state.creatures.length; j++) {
      if (j === idx) continue;
      const other = state.creatures[j];
      const oMidIdx = Math.floor(other.spine.length * 0.45);
      const oTailIdx = Math.floor(other.spine.length * 0.78);
      const minSep = cr.radius + other.radius;
      const oCos = Math.cos(other.heading);
      const oSin = Math.sin(other.heading);
      const ovx = oCos * other.speed;
      const ovy = oSin * other.speed;

      const rx = other.x - headX;
      const ry = other.y - headY;
      const rvx = ovx - vx;
      const rvy = ovy - vy;
      const rvSq = rvx * rvx + rvy * rvy;
      if (rvSq > 1e-4) {
        const tCpa = clamp(-(rx * rvx + ry * rvy) / rvSq, 0, 2.8);
        const cpaDx = -(rx + rvx * tCpa);
        const cpaDy = -(ry + rvy * tCpa);
        const cpaDist = Math.hypot(cpaDx, cpaDy);
        const cpaClear = minSep * 1.48;
        if (cpaDist < cpaClear) {
          const timeFactor = 1 - (tCpa / 2.8) * 0.55;
          const urgency = smoothstep(1 - cpaDist / cpaClear) * timeFactor;
          if (urgency > maxUrgency) maxUrgency = urgency;
          const dirLen = cpaDist > 0.001 ? cpaDist : 1;
          const nx = cpaDist > 0.001 ? cpaDx / dirLen : -hSin;
          const ny = cpaDist > 0.001 ? cpaDy / dirLen : hCos;
          const cross = hCos * -ry - hSin * -rx;
          const bankSign = cross >= 0 ? 1 : -1;
          avoidX += (nx * 1.6 - hSin * bankSign * 1.35) * urgency * 2.2;
          avoidY += (ny * 1.6 + hCos * bankSign * 1.35) * urgency * 2.2;
        }
      }

      const pairSide = peelSide[idx * 4 + j];
      const headingDot = hCos * oCos + hSin * oSin;
      // Long drafting corridor behind the other creature's current body.
      const along = rx * oCos + ry * oSin;
      const perp = -rx * oSin + ry * oCos;
      const corridorLen = minSep * 6.5;
      const corridorHalf = minSep * 1.85;
      if (along > -minSep * 0.5 && along < corridorLen) {
        const lat = Math.abs(perp);
        if (lat < corridorHalf) {
          const alongU = 1 - clamp(along / corridorLen, 0, 1);
          const latU = smoothstep(1 - lat / corridorHalf);
          const draftU = alongU * latU * (0.4 + 0.6 * clamp(headingDot, 0, 1));
          if (draftU > 0.06) {
            if (draftU > maxUrgency) maxUrgency = draftU;
            avoidX += -oSin * pairSide * draftU * 4.2;
            avoidY += oCos * pairSide * draftU * 4.2;
            // Break lock-on: push wander toward a cross-track heading and briefly slow.
            if (draftU > 0.22 && headingDot > 0.4) {
              cr.wanderAngle = wrapAngle(other.heading + pairSide * (1.05 + rand() * 0.55));
              if (cr.wanderTimer > 0.4) cr.wanderTimer = 0.4;
              cr.speed = Math.min(cr.speed, cr.baseSpeed * (1 - draftU * 0.22));
            }
          }
        }
      }

      // Repel from the other creature's recent track, not just its live body.
      const hist = pathLen[j];
      if (hist > 0) {
        const trackHalf = minSep * 1.55;
        let bestD = trackHalf;
        let bestK = -1;
        for (let k = 0; k < hist; k++) {
          const ddx = headX - pathX[j][k];
          const ddy = headY - pathY[j][k];
          const d = Math.hypot(ddx, ddy);
          if (d < bestD) {
            bestD = d;
            bestK = k;
          }
        }
        if (bestK >= 0) {
          const uTrack = smoothstep(1 - bestD / trackHalf);
          if (uTrack > 0.04) {
            if (uTrack > maxUrgency) maxUrgency = uTrack;
            avoidX += -oSin * pairSide * uTrack * 3.2;
            avoidY += oCos * pairSide * uTrack * 3.2;
            const awayX = headX - pathX[j][bestK];
            const awayY = headY - pathY[j][bestK];
            const awayLen = Math.hypot(awayX, awayY) || 1;
            avoidX += (awayX / awayLen) * uTrack * 1.8;
            avoidY += (awayY / awayLen) * uTrack * 1.8;
          }
        }
      }

      accumulateProbeAvoid(other.x, other.y, 1.0, minSep);
      accumulateProbeAvoid(other.spine[oMidIdx].x, other.spine[oMidIdx].y, 0.95, minSep);
      accumulateProbeAvoid(other.spine[oTailIdx].x, other.spine[oTailIdx].y, 0.85, minSep);
    }

    steerX += avoidX;
    steerY += avoidY;

    const desiredAngle = Math.atan2(steerY, steerX);
    if (maxUrgency > 0.45 && cr.wanderTimer > 0.45) {
      cr.wanderTimer = 0.45;
    }
    const angleDelta = wrapAngle(desiredAngle - cr.heading);
    const turnLimit = cr.maxTurn * (1 + maxUrgency * 1.15);
    const desiredTurnRate = clamp(angleDelta * (2.2 + maxUrgency * 1.4), -turnLimit, turnLimit);
    const inertiaBlend = 1 - Math.exp(-(4.5 + maxUrgency * 3.0) * dt);
    cr.turnRate = lerp(cr.turnRate, desiredTurnRate, inertiaBlend);
    cr.turnRate = clamp(cr.turnRate, -turnLimit, turnLimit);
    cr.heading = wrapAngle(cr.heading + cr.turnRate * dt);

    const yieldScale = 1 - clamp(maxUrgency * 0.28, 0, 0.28);
    cr.speed = lerp(cr.speed, cr.baseSpeed * yieldScale, 1 - Math.exp(-3.0 * dt));

    cr.x += Math.cos(cr.heading) * cr.speed * dt;
    cr.y += Math.sin(cr.heading) * cr.speed * dt;
    cr.x = clamp(cr.x, -0.05 * m, w + 0.05 * m);
    cr.y = clamp(cr.y, -0.05 * m, h + 0.05 * m);

    pathAcc[idx] += dt;
    if (pathAcc[idx] >= PATH_SAMPLE_DT) {
      pathAcc[idx] = 0;
      let slot;
      if (pathLen[idx] < PATH_CAP) {
        slot = pathLen[idx]++;
      } else {
        slot = pathHead[idx];
        pathHead[idx] = (pathHead[idx] + 1) % PATH_CAP;
      }
      pathX[idx][slot] = cr.x;
      pathY[idx][slot] = cr.y;
    }

    solveSpine(cr);
  }

  function getMantaTipPositions(cr) {
    const m = state.minDim;
    const discLen = 0.16 * m;
    const halfSpan = 0.122 * m;
    const flap = Math.sin(cr.flapPhase - 1.45);
    const foreshorten = 0.91 + 0.09 * Math.cos(flap * 0.75);
    const lat = halfSpan * foreshorten;
    const lag = 0.045 * halfSpan * flap;
    const uTip = clamp(0.615 + lag / discLen, 0.4, 0.85);
    const idxF = uTip * 7;
    const i0 = Math.min(6, Math.floor(idxF));
    const f = idxF - i0;
    const a = cr.spine[i0];
    const b = cr.spine[i0 + 1];
    const cx = lerp(a.x, b.x, f);
    const cy = lerp(a.y, b.y, f);
    const ang = a.angle + wrapAngle(b.angle - a.angle) * f;
    const nx = -Math.sin(ang);
    const ny = Math.cos(ang);
    const tail = cr.spine[cr.spine.length - 1];
    const tNx = -Math.sin(tail.angle);
    const tNy = Math.cos(tail.angle);
    const tOff = 0.011 * m * Math.sin(cr.swimPhase - 3.8);
    return {
      left: { x: cx - nx * lat, y: cy - ny * lat, ang },
      right: { x: cx + nx * lat, y: cy + ny * lat, ang },
      tail: { x: tail.x + tNx * tOff, y: tail.y + tNy * tOff }
    };
  }

  function updateCreatureMotionAndWake(cr, dt) {
    const m = state.minDim;
    const bankBoost = Math.min(1, Math.abs(cr.turnRate) / Math.max(0.1, cr.maxTurn));
    const emitDt = dt * (1 + bankBoost * 0.55);
    const wakeWBoost = bankBoost * 0.04;

    if (cr.kind === 'manta') {
      cr.flapPhase += dt * (2.6 + 0.45 * (cr.speed / Math.max(1, cr.baseSpeed)));
      cr.swimPhase += dt * 2.9;
      const tips = getMantaTipPositions(cr);
      for (let i = 0; i < 3; i++) cr.emitTimers[i] -= emitDt;
      if (cr.emitTimers[0] <= 0) {
        cr.emitTimers[0] = 0.068 + rand() * 0.035;
        const drift = 4 + rand() * 7 + bankBoost * 6;
        const a = tips.left.ang + Math.PI;
        spawnWake(tips.left.x, tips.left.y, Math.cos(a) * drift, Math.sin(a) * drift, 0.14 + rand() * 0.10 + wakeWBoost, 'taupe', 1.05 + rand() * 0.45);
      }
      if (cr.emitTimers[1] <= 0) {
        cr.emitTimers[1] = 0.068 + rand() * 0.035;
        const drift = 4 + rand() * 7 + bankBoost * 6;
        const a = tips.right.ang + Math.PI;
        spawnWake(tips.right.x, tips.right.y, Math.cos(a) * drift, Math.sin(a) * drift, 0.14 + rand() * 0.10 + wakeWBoost, 'taupe', 1.05 + rand() * 0.45);
      }
      if (cr.emitTimers[2] <= 0) {
        cr.emitTimers[2] = 0.075 + rand() * 0.04;
        spawnWake(tips.tail.x, tips.tail.y, (rand() - 0.5) * 6, (rand() - 0.5) * 6, 0.12 + rand() * 0.08 + wakeWBoost * 0.6, 'slate', 0.95 + rand() * 0.45);
      }
    } else if (cr.kind === 'dolphin') {
      cr.swimPhase += dt * (4.1 + 0.7 * (cr.speed / Math.max(1, cr.baseSpeed)));
      cr.emitTimers[0] -= emitDt;
      cr.emitTimers[1] -= emitDt;
      const tail = cr.spine[cr.spine.length - 1];
      const flukeSpan = cr.lengthFactor * m * 0.135 * (0.86 + 0.14 * Math.cos(cr.swimPhase));
      const nx = -Math.sin(tail.angle);
      const ny = Math.cos(tail.angle);
      if (cr.emitTimers[0] <= 0) {
        cr.emitTimers[0] = 0.064 + rand() * 0.032;
        spawnWake(tail.x + nx * flukeSpan, tail.y + ny * flukeSpan, (rand() - 0.5) * 6, (rand() - 0.5) * 6, 0.13 + rand() * 0.08 + wakeWBoost, 'slate', 0.95 + rand() * 0.45);
      }
      if (cr.emitTimers[1] <= 0) {
        cr.emitTimers[1] = 0.068 + rand() * 0.034;
        spawnWake(tail.x - nx * flukeSpan, tail.y - ny * flukeSpan, (rand() - 0.5) * 6, (rand() - 0.5) * 6, 0.13 + rand() * 0.08 + wakeWBoost, 'taupe', 0.95 + rand() * 0.45);
      }
    } else if (cr.kind === 'slug') {
      cr.swimPhase += dt * (3.1 + 0.45 * (cr.speed / Math.max(1, cr.baseSpeed)));
      const len = cr.lengthFactor * m;
      const tail = cr.spine[12];
      const nx = -Math.sin(tail.angle);
      const ny = Math.cos(tail.angle);
      const tailOff = len * 0.033 * Math.sin(cr.swimPhase - 4.2);
      const tx = tail.x + nx * tailOff;
      const ty = tail.y + ny * tailOff;

      cr.emitTimers[0] -= emitDt;
      if (cr.emitTimers[0] <= 0) {
        cr.emitTimers[0] = 0.085 + rand() * 0.04;
        const back = tail.angle + Math.PI;
        spawnWake(tx, ty, Math.cos(back) * 4, Math.sin(back) * 4, 0.12 + rand() * 0.07 + wakeWBoost * 0.7, 'taupe', 1.0 + rand() * 0.45);
      }

      const mid = cr.spine[5];
      const mNx = -Math.sin(mid.angle);
      const mNy = Math.cos(mid.angle);
      const uMid = 5 / 12;
      const mOff = len * (0.005 + 0.028 * Math.pow(uMid, 1.1)) * Math.sin(cr.swimPhase - uMid * 4.2);
      const mx = mid.x + mNx * mOff;
      const my = mid.y + mNy * mOff;
      for (let side = -1; side <= 1; side += 2) {
        const ti = side < 0 ? 1 : 2;
        cr.emitTimers[ti] -= emitDt;
        if (cr.emitTimers[ti] <= 0) {
          cr.emitTimers[ti] = 0.13 + rand() * 0.05;
          const skirtR = slugRadius(len, uMid) * 1.12;
          spawnWake(mx + mNx * side * skirtR, my + mNy * side * skirtR, mNx * side * 3, mNy * side * 3, 0.12 + rand() * 0.06 + wakeWBoost * 0.5, 'taupe', 0.95 + rand() * 0.4);
        }
      }
    } else {
      cr.swimPhase += dt * (6.2 + 0.8 * (cr.speed / Math.max(1, cr.baseSpeed)));
      cr.finPhase += dt * 4.2;
      const len = cr.lengthFactor * m;
      const tail = cr.spine[cr.spine.length - 1];
      const nx = -Math.sin(tail.angle);
      const ny = Math.cos(tail.angle);
      const tailOff = len * 0.095 * Math.sin(cr.swimPhase - 4.4);
      const tx = tail.x + nx * tailOff;
      const ty = tail.y + ny * tailOff;

      cr.emitTimers[0] -= emitDt;
      if (cr.emitTimers[0] <= 0) {
        cr.emitTimers[0] = 0.062 + rand() * 0.032;
        const back = tail.angle + Math.PI;
        spawnWake(tx - Math.cos(tail.angle) * len * 0.14, ty - Math.sin(tail.angle) * len * 0.14, Math.cos(back) * 6, Math.sin(back) * 6, 0.12 + rand() * 0.08 + wakeWBoost, cr.pal, 0.90 + rand() * 0.4);
      }

      const sh = cr.spine[3];
      const shNx = -Math.sin(sh.angle);
      const shNy = Math.cos(sh.angle);
      const shOff = len * (0.005 + 0.09 * (3 / 9) * (3 / 9)) * Math.sin(cr.swimPhase - (3 / 9) * 4.4);
      const sx = sh.x + shNx * shOff;
      const sy = sh.y + shNy * shOff;

      for (let side = -1; side <= 1; side += 2) {
        const ti = side < 0 ? 1 : 2;
        cr.emitTimers[ti] -= emitDt;
        if (cr.emitTimers[ti] <= 0) {
          cr.emitTimers[ti] = 0.095 + rand() * 0.045;
          const finAng = sh.angle + side * (2.15 + 0.22 * Math.sin(cr.finPhase));
          const fx = sx + Math.cos(finAng) * len * 0.26;
          const fy = sy + Math.sin(finAng) * len * 0.26;
          spawnWake(fx, fy, Math.cos(finAng) * 5, Math.sin(finAng) * 5, 0.12 + rand() * 0.06 + wakeWBoost * 0.7, cr.pal, 0.85 + rand() * 0.35);
        }
      }
    }
  }

  function updateWake(dt) {
    const drag = Math.exp(-2.1 * dt);
    let write = 0;
    for (let i = 0; i < wakeCount; i++) {
      const age = wakeAge[i] + dt;
      if (age >= wakeLife[i]) continue;
      const vx = wakeVx[i] * drag;
      const vy = wakeVy[i] * drag;
      wakeX[write] = wakeX[i] + wakeVx[i] * dt;
      wakeY[write] = wakeY[i] + wakeVy[i] * dt;
      wakeVx[write] = vx;
      wakeVy[write] = vy;
      wakeAge[write] = age;
      wakeLife[write] = wakeLife[i];
      wakeWeight[write] = wakeWeight[i];
      wakePal[write] = wakePal[i];
      write++;
    }
    wakeCount = write;
    if (wakeHead >= write) wakeHead = 0;
  }

  function init(w, h) {
    state.width = w > 0 ? w : state.width;
    state.height = h > 0 ? h : state.height;
    state.time = 0;
    wakeCount = 0;
    wakeHead = 0;
    for (let i = 0; i < 4; i++) {
      pathLen[i] = 0;
      pathHead[i] = 0;
      pathAcc[i] = 0;
    }
    for (let i = 0; i < 4; i++) {
      for (let j = 0; j < 4; j++) {
        peelSide[i * 4 + j] = ((i + j) & 1) === 0 ? 1 : -1;
      }
    }
    createCreatures(state.width, state.height);
    state.initialized = true;
  }

  function update(dt, w, h) {
    const safeDt = clamp(dt, 0.001, 0.05);
    if (!state.initialized) {
      init(w, h);
    } else if (Math.abs(w - state.width) > 1 || Math.abs(h - state.height) > 1) {
      rescaleCreatures(w, h);
    }

    state.time += safeDt;

    for (let i = 0; i < state.creatures.length; i++) {
      updateCreatureSteering(state.creatures[i], i, safeDt);
      updateCreatureMotionAndWake(state.creatures[i], safeDt);
    }

    updateWake(safeDt);
  }

  function renderManta(api, cr) {
    const m = state.minDim;
    const discLen = 0.16 * m;
    const invDiscLen = 1 / discLen;
    const halfSpan = 0.122 * m;
    const spine = cr.spine;

    for (let side = -1; side <= 1; side += 2) {
      for (let sIdx = 0; sIdx < 7; sIdx++) {
        const v = MANTA_STATIONS[sIdx];
        const flap = Math.sin(cr.flapPhase - v * 1.45);
        const foreshorten = 0.91 + 0.09 * Math.cos(flap * 0.75);
        const lat = side * v * halfSpan * foreshorten;
        const lagNorm = 0.045 * halfSpan * v * flap * invDiscLen;

        const uLead = clamp(MANTA_U_LEAD_BASE[sIdx] + lagNorm, 0.05, 0.95);
        const uTrail = clamp(MANTA_U_TRAIL_BASE[sIdx] + lagNorm, uLead + 0.03, 0.98);

        let fIdx = uLead * 7;
        let i0 = fIdx >= 6 ? 6 : fIdx | 0;
        let t = fIdx - i0;
        let a = spine[i0];
        let b = spine[i0 + 1];
        let ang = a.angle + wrapAngle(b.angle - a.angle) * t;
        mantaLeadX[sIdx] = a.x + (b.x - a.x) * t - Math.sin(ang) * lat;
        mantaLeadY[sIdx] = a.y + (b.y - a.y) * t + Math.cos(ang) * lat;

        fIdx = uTrail * 7;
        i0 = fIdx >= 6 ? 6 : fIdx | 0;
        t = fIdx - i0;
        a = spine[i0];
        b = spine[i0 + 1];
        ang = a.angle + wrapAngle(b.angle - a.angle) * t;
        mantaTrailX[sIdx] = a.x + (b.x - a.x) * t - Math.sin(ang) * lat;
        mantaTrailY[sIdx] = a.y + (b.y - a.y) * t + Math.cos(ang) * lat;
        mantaFlap[sIdx] = flap;
      }

      for (let sIdx = 6; sIdx >= 0; sIdx--) {
        const v = MANTA_STATIONS[sIdx];
        const pal = v >= 0.54 ? 'taupe' : 'slate';
        const weight = clamp((v >= 0.54 ? 0.61 : 0.74) + 0.05 * mantaFlap[sIdx] - 0.06 * v, 0.55, 0.80);
        const dither = v >= 0.54 ? 0.46 : 0.35;
        const rL = Math.max(1.5, (0.015 - 0.010 * v) * m);
        const rT = Math.max(1.2, (0.011 - 0.008 * v) * m);
        const lx = mantaLeadX[sIdx];
        const ly = mantaLeadY[sIdx];
        const tx = mantaTrailX[sIdx];
        const ty = mantaTrailY[sIdx];
        api.stampCapsule(lx, ly, tx, ty, rL, rT, weight, pal, dither);

        if (sIdx < 6) {
          const vNext = MANTA_STATIONS[sIdx + 1];
          const midPal = v >= 0.5 ? 'taupe' : 'slate';
          const edgeW = clamp((v >= 0.5 ? 0.64 : 0.77) + 0.04 * mantaFlap[sIdx] - 0.05 * v, 0.55, 0.80);
          const rCur = Math.max(1.4, (0.015 - 0.0105 * v) * m);
          const rNext = Math.max(1.1, (0.015 - 0.0105 * vNext) * m);
          const nlx = mantaLeadX[sIdx + 1];
          const nly = mantaLeadY[sIdx + 1];
          const ntx = mantaTrailX[sIdx + 1];
          const nty = mantaTrailY[sIdx + 1];
          api.stampCapsule(lx, ly, nlx, nly, rCur, rNext, edgeW, midPal, 0.32);

          const midAx = lx + (tx - lx) * 0.48;
          const midAy = ly + (ty - ly) * 0.48;
          const midBx = nlx + (ntx - nlx) * 0.48;
          const midBy = nly + (nty - nly) * 0.48;
          api.stampCapsule(midAx, midAy, midBx, midBy, rCur * 1.1, rNext * 1.1, clamp(edgeW - 0.04, 0.55, 0.78), midPal, 0.42);
          api.stampCapsule(tx, ty, ntx, nty, rCur * 0.68, rNext * 0.68, clamp(edgeW - 0.06, 0.55, 0.76), midPal, 0.46);
        }
      }

      const head = spine[0];
      const hAng = head.angle;
      const hFx = Math.cos(hAng);
      const hFy = Math.sin(hAng);
      const hNx = -hFy;
      const hNy = hFx;
      const hornBx = head.x + hNx * side * 0.015 * m - hFx * 0.002 * m;
      const hornBy = head.y + hNy * side * 0.015 * m - hFy * 0.002 * m;
      const hornTx = head.x + hNx * side * 0.0115 * m + hFx * 0.019 * m;
      const hornTy = head.y + hNy * side * 0.0115 * m + hFy * 0.019 * m;
      api.stampCapsule(hornBx, hornBy, hornTx, hornTy, 0.0052 * m, 0.0028 * m, 0.80, 'slate', 0.24);
      api.stampCapsule(hornBx, hornBy, hornTx, hornTy, 0.0030 * m, 0.0018 * m, 0.88, 'ink', 0.18);
    }

    const headCenter = spine[0];
    const snoutNext = spine[1];
    api.stampCapsule(headCenter.x, headCenter.y, snoutNext.x, snoutNext.y, 0.0135 * m, 0.0175 * m, 0.84, 'slate', 0.26);

    const discRadii = cr.discRadii;
    for (let i = 0; i < 7; i++) {
      const r0 = discRadii[i];
      const r1 = discRadii[i + 1];
      api.stampCapsule(spine[i].x, spine[i].y, spine[i + 1].x, spine[i + 1].y, r0, r1, 0.88, 'slate', 0.24);
      api.stampCapsule(spine[i].x, spine[i].y, spine[i + 1].x, spine[i + 1].y, r0 * 0.62, r1 * 0.62, 0.94, 'ink', 0.16);
    }

    for (let i = 0; i < 9; i++) {
      const u = i / 8;
      const p = spine[i + 7];
      const off = 0.011 * m * u * Math.sin(cr.swimPhase - u * 3.8);
      mantaTailX[i] = p.x - Math.sin(p.angle) * off;
      mantaTailY[i] = p.y + Math.cos(p.angle) * off;
    }
    const tailRadii = cr.tailRadii;
    for (let i = 0; i < 8; i++) {
      const u0 = i / 8;
      const pal = u0 < 0.55 ? 'ink' : 'slate';
      const w = lerp(0.88, 0.64, u0);
      api.stampCapsule(mantaTailX[i], mantaTailY[i], mantaTailX[i + 1], mantaTailY[i + 1], tailRadii[i], tailRadii[i + 1], w, pal, 0.24);
    }
  }

  function renderDolphin(api, cr) {
    const m = state.minDim;
    const len = cr.lengthFactor * m;
    const spine = cr.spine;
    const n = spine.length;
    const radii = cr.radii;

    for (let i = 0; i < n; i++) {
      const u = i / (n - 1);
      const p = spine[i];
      const nx = -Math.sin(p.angle);
      const ny = Math.cos(p.angle);
      const amp = len * (0.002 + 0.014 * u * u);
      const off = amp * Math.sin(cr.swimPhase * 0.5 - u * 2.2);
      ptX[i] = p.x + nx * off;
      ptY[i] = p.y + ny * off;
      ptAng[i] = p.angle;
    }

    const shX = ptX[5];
    const shY = ptY[5];
    const shAng = ptAng[5];
    const shSinSwim = Math.sin(cr.swimPhase);
    for (let side = -1; side <= 1; side += 2) {
      const finAng = shAng + side * (2.12 + 0.08 * shSinSwim);
      const rootX = shX + Math.cos(shAng + side * 1.57) * len * 0.068;
      const rootY = shY + Math.sin(shAng + side * 1.57) * len * 0.068;
      const midX = rootX + Math.cos(finAng) * len * 0.11;
      const midY = rootY + Math.sin(finAng) * len * 0.11;
      const tipX = rootX + Math.cos(finAng + side * 0.24) * len * 0.21;
      const tipY = rootY + Math.sin(finAng + side * 0.24) * len * 0.21;
      api.stampCapsule(rootX, rootY, midX, midY, len * 0.028, len * 0.018, 0.68, cr.pal, 0.38);
      api.stampCapsule(midX, midY, tipX, tipY, len * 0.017, len * 0.005, 0.58, cr.pal, 0.44);
    }

    const tx = ptX[n - 1];
    const ty = ptY[n - 1];
    const tailDir = Math.atan2(ty - ptY[n - 2], tx - ptX[n - 2]);
    const beatScale = 0.86 + 0.14 * Math.cos(cr.swimPhase);
    for (let side = -1; side <= 1; side += 2) {
      const lobeAng = tailDir + side * (1.24 - 0.10 * shSinSwim);
      const midX = tx + Math.cos(lobeAng) * len * 0.092 * beatScale;
      const midY = ty + Math.sin(lobeAng) * len * 0.092 * beatScale;
      const tipX = tx + Math.cos(lobeAng - side * 0.22) * len * 0.175 * beatScale;
      const tipY = ty + Math.sin(lobeAng - side * 0.22) * len * 0.175 * beatScale;
      api.stampCapsule(tx, ty, midX, midY, len * 0.024, len * 0.016, 0.74, cr.pal, 0.34);
      api.stampCapsule(midX, midY, tipX, tipY, len * 0.015, len * 0.005, 0.62, cr.pal, 0.40);
    }

    for (let i = 0; i < n - 1; i++) {
      const u0 = i / (n - 1);
      api.stampCapsule(ptX[i], ptY[i], ptX[i + 1], ptY[i + 1], radii[i], radii[i + 1], lerp(0.84, 0.70, u0), cr.pal, 0.30);
    }

    for (let i = 1; i < n - 3; i++) {
      api.stampCapsule(ptX[i], ptY[i], ptX[i + 1], ptY[i + 1], radii[i] * 0.54, radii[i + 1] * 0.54, 0.90, cr.ridgePal, 0.22);
    }

    const tilt = clamp(cr.turnRate * 0.18, -0.22, 0.22);
    const dnx = -Math.sin(ptAng[7]) * tilt * len * 0.05;
    const dny = Math.cos(ptAng[7]) * tilt * len * 0.05;
    api.stampCapsule(ptX[6], ptY[6], ptX[7] + dnx, ptY[7] + dny, len * 0.018, len * 0.013, 0.96, cr.ridgePal, 0.16);
    api.stampCapsule(ptX[7] + dnx, ptY[7] + dny, ptX[9] + dnx * 1.4, ptY[9] + dny * 1.4, len * 0.012, len * 0.004, 0.92, cr.ridgePal, 0.20);

    api.stampDisc(ptX[0], ptY[0], radii[0] * 0.95, 0.88, cr.ridgePal, 0.20);
  }

  function renderFish(api, cr) {
    const m = state.minDim;
    const len = cr.lengthFactor * m;
    const spine = cr.spine;
    const n = spine.length;
    const radii = cr.radii;

    for (let i = 0; i < n; i++) {
      const u = i / (n - 1);
      const p = spine[i];
      const nx = -Math.sin(p.angle);
      const ny = Math.cos(p.angle);
      const amp = len * (0.005 + 0.090 * u * u);
      const off = amp * Math.sin(cr.swimPhase - u * 4.4);
      ptX[i] = p.x + nx * off;
      ptY[i] = p.y + ny * off;
      ptAng[i] = p.angle;
    }

    const shX = ptX[3];
    const shY = ptY[3];
    const shAng = ptAng[3];
    const sinFin = Math.sin(cr.finPhase);
    for (let side = -1; side <= 1; side += 2) {
      const finAng = shAng + side * (2.15 + 0.22 * sinFin);
      const rootX = shX + Math.cos(shAng + side * 1.57) * len * 0.095;
      const rootY = shY + Math.sin(shAng + side * 1.57) * len * 0.095;
      const midX = rootX + Math.cos(finAng) * len * 0.14;
      const midY = rootY + Math.sin(finAng) * len * 0.14;
      const tipX = rootX + Math.cos(finAng + side * 0.14) * len * 0.26;
      const tipY = rootY + Math.sin(finAng + side * 0.14) * len * 0.26;
      api.stampCapsule(rootX, rootY, midX, midY, len * 0.042, len * 0.030, 0.68, cr.pal, 0.38);
      api.stampCapsule(midX, midY, tipX, tipY, len * 0.028, len * 0.009, 0.60, cr.pal, 0.44);
    }

    const tx = ptX[n - 1];
    const ty = ptY[n - 1];
    const tailDir = Math.atan2(ty - ptY[n - 2], tx - ptX[n - 2]);
    for (let side = -1; side <= 1; side += 2) {
      const lobeAng = tailDir + side * 0.56;
      const midX = tx + Math.cos(lobeAng) * len * 0.13;
      const midY = ty + Math.sin(lobeAng) * len * 0.13;
      const tipX = tx + Math.cos(lobeAng - side * 0.06) * len * 0.25;
      const tipY = ty + Math.sin(lobeAng - side * 0.06) * len * 0.25;
      api.stampCapsule(tx, ty, midX, midY, len * 0.030, len * 0.020, 0.74, cr.pal, 0.34);
      api.stampCapsule(midX, midY, tipX, tipY, len * 0.019, len * 0.006, 0.64, cr.pal, 0.40);
    }

    for (let i = 0; i < n - 1; i++) {
      const u0 = i / (n - 1);
      api.stampCapsule(ptX[i], ptY[i], ptX[i + 1], ptY[i + 1], radii[i], radii[i + 1], lerp(0.84, 0.70, u0), cr.pal, 0.32);
    }

    for (let i = 0; i < n - 3; i++) {
      const u0 = i / (n - 1);
      api.stampCapsule(ptX[i], ptY[i], ptX[i + 1], ptY[i + 1], radii[i] * 0.52, radii[i + 1] * 0.52, lerp(0.86, 0.74, u0), cr.ridgePal, 0.22);
    }

    api.stampLine(ptX[2], ptY[2], ptX[6], ptY[6], Math.max(1.2, len * 0.022), 0.88, cr.ridgePal, 0.20);
  }

  function renderSlug(api, cr) {
    const m = state.minDim;
    const len = cr.lengthFactor * m;
    const spine = cr.spine;
    const n = spine.length;
    const radii = cr.radii;
    const skirtLat = cr.skirtLat;

    for (let i = 0; i < n; i++) {
      const u = i / (n - 1);
      const p = spine[i];
      const nx = -Math.sin(p.angle);
      const ny = Math.cos(p.angle);
      const amp = len * (0.005 + 0.028 * Math.pow(u, 1.1));
      const off = amp * Math.sin(cr.swimPhase - u * 4.2);
      ptX[i] = p.x + nx * off;
      ptY[i] = p.y + ny * off;
      ptAng[i] = p.angle;
      ptNx[i] = nx;
      ptNy[i] = ny;
    }

    for (let side = -1; side <= 1; side += 2) {
      const phaseOff = side < 0 ? 0.6 : 0;
      for (let i = 0; i < n; i++) {
        const u = i / (n - 1);
        const edgeFade = skirtLat[i];
        const ruffle = Math.sin(cr.swimPhase - u * 7.0 + phaseOff);
        const lat = radii[i] * (0.98 + 0.24 * ruffle * edgeFade);
        skirtX[i] = ptX[i] + ptNx[i] * side * lat;
        skirtY[i] = ptY[i] + ptNy[i] * side * lat;
        skirtFade[i] = edgeFade;
      }
      for (let i = 0; i < n - 1; i++) {
        const r0 = Math.max(1.0, len * (0.024 + 0.016 * skirtFade[i]));
        const r1 = Math.max(1.0, len * (0.024 + 0.016 * skirtFade[i + 1]));
        api.stampCapsule(skirtX[i], skirtY[i], skirtX[i + 1], skirtY[i + 1], r0, r1, 0.60, 'taupe', 0.46);
      }
    }

    for (let i = 0; i < n - 1; i++) {
      const u0 = i / (n - 1);
      api.stampCapsule(ptX[i], ptY[i], ptX[i + 1], ptY[i + 1], radii[i], radii[i + 1], lerp(0.76, 0.68, u0), 'taupe', 0.36);
    }

    for (let i = 1; i < n - 3; i++) {
      const u0 = i / (n - 1);
      api.stampCapsule(ptX[i], ptY[i], ptX[i + 1], ptY[i + 1], radii[i] * 0.66, radii[i + 1] * 0.66, lerp(0.78, 0.70, u0), 'slate', 0.32);
    }

    const headX = ptX[1];
    const headY = ptY[1];
    const hAng = ptAng[0];
    const fx = Math.cos(hAng);
    const fy = Math.sin(hAng);
    const hNx = -fy;
    const hNy = fx;
    for (let side = -1; side <= 1; side += 2) {
      const bx = headX + hNx * side * len * 0.048 + fx * len * 0.010;
      const by = headY + hNy * side * len * 0.048 + fy * len * 0.010;
      const mx = bx + hNx * side * len * 0.045 + fx * len * 0.065;
      const my = by + hNy * side * len * 0.045 + fy * len * 0.065;
      const tx = bx + hNx * side * len * 0.095 + fx * len * 0.125;
      const ty = by + hNy * side * len * 0.095 + fy * len * 0.125;
      api.stampCapsule(bx, by, mx, my, len * 0.023, len * 0.017, 0.86, 'taupe', 0.24);
      api.stampCapsule(mx, my, tx, ty, len * 0.017, len * 0.011, 0.88, 'taupe', 0.22);
      api.stampCapsule(bx, by, mx, my, len * 0.015, len * 0.011, 0.92, 'ink', 0.18);
      api.stampCapsule(mx, my, tx, ty, len * 0.011, len * 0.007, 0.94, 'ink', 0.16);
    }

    const gx = lerp(ptX[8], ptX[9], 0.64);
    const gy = lerp(ptY[8], ptY[9], 0.64);
    const gAng = ptAng[8] + wrapAngle(ptAng[9] - ptAng[8]) * 0.64;
    const fronds = [-2.15, -2.75, 2.75, 2.15];
    const frondSway = 0.10 * Math.sin(cr.swimPhase - 3.0);
    for (let f = 0; f < fronds.length; f++) {
      const fa = gAng + fronds[f] + frondSway;
      const fLen = len * (f === 1 || f === 2 ? 0.11 : 0.095);
      const ex = gx + Math.cos(fa) * fLen;
      const ey = gy + Math.sin(fa) * fLen;
      api.stampCapsule(gx, gy, ex, ey, len * 0.015, len * 0.006, 0.80, 'slate', 0.26);
      api.stampCapsule(gx, gy, ex, ey, len * 0.009, len * 0.004, 0.90, 'ink', 0.18);
    }
    api.stampDisc(gx, gy, len * 0.019, 0.88, 'ink', 0.20);
  }

  function renderWake(api) {
    for (let i = 0; i < wakeCount; i++) {
      const t = 1 - wakeAge[i] / wakeLife[i];
      if (t <= 0) continue;
      const val = wakeWeight[i] * Math.pow(t, 1.35);
      if (val >= 0.015) {
        api.stampPoint(wakeX[i], wakeY[i], val, wakePal[i]);
      }
    }
  }

  function render(api) {
    if (!state.initialized) {
      init(api.width, api.height);
    } else if (Math.abs(api.width - state.width) > 1 || Math.abs(api.height - state.height) > 1) {
      rescaleCreatures(api.width, api.height);
    }

    renderWake(api);

    for (let i = 0; i < state.creatures.length; i++) {
      const cr = state.creatures[i];
      if (cr.kind === 'manta') {
        renderManta(api, cr);
      } else if (cr.kind === 'dolphin') {
        renderDolphin(api, cr);
      } else if (cr.kind === 'slug') {
        renderSlug(api, cr);
      } else {
        renderFish(api, cr);
      }
    }
  }

  return { init, update, render };
}

export function OceanCanvas({ isDark }) {
  const bgGridRef = useRef(null);
  const canvasRef = useRef(null);
  const darkRef = useRef(isDark);
  const drawRef = useRef(null);
  const syncGridRef = useRef(null);

  darkRef.current = isDark;

  useEffect(() => {
    const canvas = canvasRef.current;
    const bgGridEl = bgGridRef.current;
    if (!canvas || !bgGridEl) return undefined;
    const params = new URLSearchParams(window.location.search);
    const glr = params.get('renderer') === '2d' ? null : createGlyphRenderer(canvas);
    const ctx = glr ? null : canvas.getContext('2d');
    if (!glr && !ctx) return undefined;
    let instData = new Float32Array(0);

    const engine = createUnderwaterEngine();
    let width = Math.max(300, Math.round(canvas.clientWidth || window.innerWidth || 1280));
    let height = Math.max(240, Math.round(canvas.clientHeight || window.innerHeight || 720));
    let dpr = Math.min(Math.round(window.devicePixelRatio || 1) || 1, 2);
    let hasSized = false;
    let engineInitialized = false;

    let gridCap = 0;
    let gridVal = new Float32Array(0);
    let gridPal = new Uint8Array(0);
    let activeCells = new Int32Array(0);
    let activeCount = 0;
    const buckets = new Array(15);
    const bucketLens = new Int32Array(15);

    let prevDirtyX = 0;
    let prevDirtyY = 0;
    let prevDirtyW = 0;
    let prevDirtyH = 0;
    let glyphCanvas = null;
    let glyphCtx = null;
    let glyphCacheKey = '';
    let glyphCellPx = 16;
    let glyphPadPx = 4;
    let glyphSlotPx = 24;
    let cachedFontKey = '';
    let bgGridKey = '';
    let glyphInk = null;
    let frostMap = null;
    let frostMapCtx = null;
    let frostImg = null;
    let frostCell = 8;
    let frostVersion = 0;

    let apiCols = 0;
    let apiRows = 0;
    let apiCell = 8;
    let apiEdgePad = 8 * 0.42;

    function ensureGridBuffers(cols, rows) {
      const total = cols * rows;
      if (total > gridCap) {
        gridCap = total;
        gridVal = new Float32Array(total);
        gridPal = new Uint8Array(total);
        activeCells = new Int32Array(total);
        for (let b = 0; b < 15; b++) {
          buckets[b] = new Int32Array(total);
        }
      }
    }

    function writeCell(gx, gy, val, palId) {
      if (gx < 0 || gx >= apiCols || gy < 0 || gy >= apiRows) return;
      const idx = gy * apiCols + gx;
      const cur = gridVal[idx];
      if (val > cur) {
        if (cur <= 0.08 && val > 0.08) {
          activeCells[activeCount++] = idx;
        }
        gridVal[idx] = val;
        gridPal[idx] = palId;
      } else if (palId !== gridPal[idx] && val >= (cur * 0.6 > 0.38 ? cur * 0.6 : 0.38)) {
        gridPal[idx] = palId;
      }
    }

    const renderApi = {
      width: 0,
      height: 0,
      cols: 0,
      rows: 0,
      cell: 8,
      stampPoint(x, y, val, pal = PAL_INK) {
        const gx = Math.floor(x / apiCell);
        const gy = Math.floor(y / apiCell);
        const v = val < 0 ? 0 : val > 1 ? 1 : val;
        writeCell(gx, gy, v, palToId(pal));
      },
      stampDisc(cx, cy, r, weight = 1, pal = PAL_INK, ditherAmt = 0.22) {
        const cell = apiCell;
        const rEdge = r + apiEdgePad;
        const rEdgeSq = rEdge * rEdge;
        const invREdge = 1 / rEdge;
        const ditherScale = ditherAmt * 0.85;
        const maxPossible = weight + 0.5 * ditherScale;
        const palId = palToId(pal);

        const pad = r + cell;
        const minC = Math.max(0, Math.floor((cx - pad) / cell));
        const maxC = Math.min(apiCols - 1, Math.ceil((cx + pad) / cell));
        const minR = Math.max(0, Math.floor((cy - pad) / cell));
        const maxR = Math.min(apiRows - 1, Math.ceil((cy + pad) / cell));
        const halfCell = cell * 0.5;

        for (let gy = minR; gy <= maxR; gy++) {
          const dy = gy * cell + halfCell - cy;
          const dySq = dy * dy;
          const rowOff = gy * apiCols;
          const bayerRow = BAYER4[gy & 3];
          for (let gx = minC; gx <= maxC; gx++) {
            const cIdx = rowOff + gx;
            if (gridVal[cIdx] >= maxPossible && gridPal[cIdx] === palId) continue;
            const dx = gx * cell + halfCell - cx;
            const dSq = dx * dx + dySq;
            if (dSq <= rEdgeSq) {
              const radial = Math.sqrt(dSq) * invREdge;
              const falloff = radial < 1 ? POW072_LUT[((1 - radial) * POW072_N + 0.5) | 0] : 0;
              const sample = falloff * weight + (bayerRow[gx & 3] - 0.5) * ditherScale;
              writeCell(gx, gy, sample < 0 ? 0 : sample > 1 ? 1 : sample, palId);
            }
          }
        }
      },
      stampCapsule(ax, ay, bx, by, rA, rB, weight = 1, pal = PAL_INK, ditherAmt = 0.22) {
        const cell = apiCell;
        const edgePad = apiEdgePad;
        const sx = bx - ax;
        const sy = by - ay;
        const lenSq = sx * sx + sy * sy;
        const invLenSq = lenSq >= 1e-6 ? 1 / lenSq : 0;
        const rDiff = rB - rA;
        const maxR = (rA > rB ? rA : rB) + edgePad;
        const maxRSq = maxR * maxR;
        const ditherScale = ditherAmt * 0.85;
        const maxPossible = weight + 0.5 * ditherScale;
        const palId = palToId(pal);

        const pad = (rA > rB ? rA : rB) + cell;
        const minC = Math.max(0, Math.floor(((ax < bx ? ax : bx) - pad) / cell));
        const maxC = Math.min(apiCols - 1, Math.ceil(((ax > bx ? ax : bx) + pad) / cell));
        const minR = Math.max(0, Math.floor(((ay < by ? ay : by) - pad) / cell));
        const maxRCell = Math.min(apiRows - 1, Math.ceil(((ay > by ? ay : by) + pad) / cell));
        const halfCell = cell * 0.5;

        for (let gy = minR; gy <= maxRCell; gy++) {
          const py = gy * cell + halfCell;
          const pyAy = py - ay;
          const rowOff = gy * apiCols;
          const bayerRow = BAYER4[gy & 3];
          for (let gx = minC; gx <= maxC; gx++) {
            const cIdx = rowOff + gx;
            if (gridVal[cIdx] >= maxPossible && gridPal[cIdx] === palId) continue;
            const px = gx * cell + halfCell;
            const pxAx = px - ax;
            let t = 0;
            let dSq;
            if (invLenSq > 0) {
              t = (pxAx * sx + pyAy * sy) * invLenSq;
              if (t < 0) t = 0;
              else if (t > 1) t = 1;
              const dx = pxAx - t * sx;
              const dy = pyAy - t * sy;
              dSq = dx * dx + dy * dy;
            } else {
              dSq = pxAx * pxAx + pyAy * pyAy;
            }
            if (dSq > maxRSq) continue;
            const rEdge = rA + rDiff * t + edgePad;
            if (dSq <= rEdge * rEdge) {
              const radial = Math.sqrt(dSq) / rEdge;
              const falloff = radial < 1 ? POW072_LUT[((1 - radial) * POW072_N + 0.5) | 0] : 0;
              const sample = falloff * weight + (bayerRow[gx & 3] - 0.5) * ditherScale;
              writeCell(gx, gy, sample < 0 ? 0 : sample > 1 ? 1 : sample, palId);
            }
          }
        }
      },
      stampLine(ax, ay, bx, by, thickness = 1.5, weight = 1, pal = PAL_INK, ditherAmt = 0.18) {
        this.stampCapsule(ax, ay, bx, by, thickness, thickness, weight, pal, ditherAmt);
      }
    };

    function syncBgGridStyle() {
      const theme = darkRef.current ? PALETTES.dark : PALETTES.light;
      const cell = getCellSize(width);
      const key = `${theme.bg}|${cell}|${dpr}`;
      if (bgGridKey === key) return;
      bgGridKey = key;
      const step = cell * 2;
      const dotPos = cell * 0.4 + 0.55;
      bgGridEl.style.backgroundColor = theme.bg;
      if (typeof document.createElement === 'function') {
        const tile = document.createElement('canvas');
        const tilePx = step * dpr;
        tile.width = tilePx;
        tile.height = tilePx;
        const tCtx = tile.getContext && tile.getContext('2d');
        if (tCtx) {
          tCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
          tCtx.fillStyle = theme.gridDot;
          tCtx.beginPath();
          tCtx.arc(dotPos, dotPos, 0.7, 0, TAU);
          tCtx.fill();
          if (glr) {
            glr.setBackground(tile, theme.bg);
            bgGridEl.style.display = 'none';
            return;
          }
          bgGridEl.style.backgroundImage = `url(${tile.toDataURL('image/png')})`;
          bgGridEl.style.backgroundRepeat = 'repeat';
          bgGridEl.style.backgroundSize = `${step}px ${step}px`;
          return;
        }
      }
      bgGridEl.style.backgroundImage = `radial-gradient(circle at ${dotPos}px ${dotPos}px, ${theme.gridDot} 0.65px, transparent 0.75px)`;
      bgGridEl.style.backgroundSize = `${step}px ${step}px`;
    }

    function ensureGlyphAtlas(theme, cell) {
      const key = `${theme.bg}|${dpr}|${cell}`;
      if (glyphCacheKey === key && glyphCanvas) return true;
      if ((ctx && typeof ctx.drawImage !== 'function') || typeof document.createElement !== 'function') return false;
      if (!glyphCanvas) {
        const c = document.createElement('canvas');
        if (!c || typeof c.getContext !== 'function') return false;
        const g = c.getContext('2d');
        if (!g) return false;
        glyphCanvas = c;
        glyphCtx = g;
      }
      const pad = 2;
      const slot = cell + pad * 2;
      const cellPx = cell * dpr;
      const padPx = pad * dpr;
      const slotPx = cellPx + padPx * 2;
      const glyphCount = GLYPHS.length - 1;
      const wPx = glyphCount * slotPx;
      const hPx = 15 * slotPx;
      if (glyphCanvas.width !== wPx || glyphCanvas.height !== hPx) {
        glyphCanvas.width = wPx;
        glyphCanvas.height = hPx;
      } else {
        glyphCtx.setTransform(1, 0, 0, 1, 0, 0);
        glyphCtx.clearRect(0, 0, wPx, hPx);
      }
      glyphCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      glyphCtx.font = `600 ${Math.ceil(cell * 1.28)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      glyphCtx.textAlign = 'center';
      glyphCtx.textBaseline = 'middle';
      const palRamps = [theme.ink, theme.slate, theme.taupe];
      const halfSlot = slot * 0.5;
      for (let b = 0; b < 15; b++) {
        const palId = (b / 5) | 0;
        const cIdx = b - palId * 5;
        glyphCtx.fillStyle = palRamps[palId][cIdx];
        const cy = b * slot + halfSlot;
        for (let gIdx = 1; gIdx <= glyphCount; gIdx++) {
          glyphCtx.fillText(GLYPHS[gIdx], (gIdx - 1) * slot + halfSlot, cy);
        }
      }
      glyphCellPx = cellPx;
      glyphPadPx = padPx;
      glyphSlotPx = slotPx;
      glyphCacheKey = key;
      if (glr) glr.markAtlasDirty();
      measureGlyphInk(glyphCount, slotPx, cellPx);
      return true;
    }

    // Average ink colour of every atlas glyph over one cell. Painting this as
    // one pixel per cell gives the box-blurred ocean the glass cards show.
    function measureGlyphInk(glyphCount, slotPx, cellPx) {
      glyphInk = null;
      let px;
      try {
        px = glyphCtx.getImageData(0, 0, glyphCanvas.width, glyphCanvas.height).data;
      } catch (err) {
        return;
      }
      const stride = glyphCanvas.width;
      const area = cellPx * cellPx;
      const ink = new Uint8ClampedArray(15 * (glyphCount + 1) * 4);
      for (let b = 0; b < 15; b++) {
        for (let g = 1; g <= glyphCount; g++) {
          let r = 0;
          let gr = 0;
          let bl = 0;
          let a = 0;
          const x0 = (g - 1) * slotPx;
          const y0 = b * slotPx;
          for (let y = y0; y < y0 + slotPx; y++) {
            let o = (y * stride + x0) * 4;
            for (let x = 0; x < slotPx; x++, o += 4) {
              const al = px[o + 3];
              if (al === 0) continue;
              r += px[o] * al;
              gr += px[o + 1] * al;
              bl += px[o + 2] * al;
              a += al;
            }
          }
          const o = (b * (glyphCount + 1) + g) * 4;
          if (a > 0) {
            ink[o] = r / a;
            ink[o + 1] = gr / a;
            ink[o + 2] = bl / a;
            ink[o + 3] = a / area;
          }
        }
      }
      glyphInk = ink;
    }

    function paintFrostMap(cols, rows, glyphMax) {
      if (!glyphInk || typeof document.createElement !== 'function') return false;
      if (!frostMap) {
        frostMap = document.createElement('canvas');
        frostMapCtx = frostMap.getContext('2d');
        if (!frostMapCtx) {
          frostMap = null;
          return false;
        }
      }
      if (frostMap.width !== cols || frostMap.height !== rows || !frostImg) {
        frostMap.width = cols;
        frostMap.height = rows;
        frostImg = frostMapCtx.createImageData(cols, rows);
      }
      const data = frostImg.data;
      data.fill(0);
      const stride = glyphMax + 1;
      for (let b = 0; b < 15; b++) {
        const len = bucketLens[b];
        const list = buckets[b];
        for (let i = 0; i < len; i++) {
          const idx = list[i];
          let gIdx = Math.ceil(gridVal[idx] * glyphMax);
          if (gIdx < 1) gIdx = 1;
          else if (gIdx > glyphMax) gIdx = glyphMax;
          const src = (b * stride + gIdx) * 4;
          const dst = idx * 4;
          data[dst] = glyphInk[src];
          data[dst + 1] = glyphInk[src + 1];
          data[dst + 2] = glyphInk[src + 2];
          data[dst + 3] = glyphInk[src + 3];
        }
      }
      frostMapCtx.putImageData(frostImg, 0, 0);
      frostVersion++;
      return true;
    }

    function syncFrost() {
      const theme = darkRef.current ? PALETTES.dark : PALETTES.light;
      updateFrost(frostMap, frostCell, theme.bg, frostVersion);
    }

    function draw() {
      const theme = darkRef.current ? PALETTES.dark : PALETTES.light;
      const cell = getCellSize(width);
      const cols = Math.ceil(width / cell);
      const rows = Math.ceil(height / cell);
      const total = cols * rows;

      ensureGridBuffers(cols, rows);
      gridVal.fill(0, 0, total);
      activeCount = 0;

      apiCols = cols;
      apiRows = rows;
      apiCell = cell;
      apiEdgePad = cell * 0.42;
      renderApi.width = width;
      renderApi.height = height;
      renderApi.cols = cols;
      renderApi.rows = rows;
      renderApi.cell = cell;

      engine.render(renderApi);

      const useAtlas = ensureGlyphAtlas(theme, cell);
      if (glr) {
        if (!useAtlas) return;
      } else if (useAtlas) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.imageSmoothingEnabled = false;
        if (prevDirtyW > 0 && prevDirtyH > 0) {
          ctx.clearRect(prevDirtyX * dpr, prevDirtyY * dpr, prevDirtyW * dpr, prevDirtyH * dpr);
        }
      } else {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        if (prevDirtyW > 0 && prevDirtyH > 0) {
          ctx.clearRect(prevDirtyX, prevDirtyY, prevDirtyW, prevDirtyH);
        }
        const fontKey = `ascii|${cell}`;
        if (cachedFontKey !== fontKey) {
          ctx.font = `600 ${Math.ceil(cell * 1.28)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          cachedFontKey = fontKey;
        }
      }

      bucketLens.fill(0);
      let minGx = cols;
      let maxGx = -1;
      let minGy = rows;
      let maxGy = -1;

      for (let i = 0; i < activeCount; i++) {
        const idx = activeCells[i];
        const val = gridVal[idx];
        if (val <= 0.08) continue;
        const gy = (idx / cols) | 0;
        const gx = idx - gy * cols;
        if (gx < minGx) minGx = gx;
        if (gx > maxGx) maxGx = gx;
        if (gy < minGy) minGy = gy;
        if (gy > maxGy) maxGy = gy;
        const palId = gridPal[idx];
        const rawIdx = (val * 5) | 0;
        const cIdx = rawIdx + 1 > 4 ? 4 : rawIdx + 1;
        const b = palId * 5 + cIdx;
        buckets[b][bucketLens[b]++] = idx;
      }

      if (maxGx >= minGx && maxGy >= minGy) {
        const pad = 4;
        const x0 = Math.max(0, minGx * cell - pad);
        const y0 = Math.max(0, minGy * cell - pad);
        const x1 = Math.min(width, (maxGx + 1) * cell + pad);
        const y1 = Math.min(height, (maxGy + 1) * cell + pad);
        prevDirtyX = x0;
        prevDirtyY = y0;
        prevDirtyW = x1 - x0;
        prevDirtyH = y1 - y0;
      } else {
        prevDirtyW = 0;
        prevDirtyH = 0;
      }

      const palRamps = [theme.ink, theme.slate, theme.taupe];
      const halfCell = cell * 0.5;
      const glyphMax = GLYPHS.length - 1;
      const cellPx = glyphCellPx;
      const padPx = glyphPadPx;
      const slotPx = glyphSlotPx;

      if (glr) {
        let n = 0;
        for (let b = 0; b < 15; b++) n += bucketLens[b];
        if (instData.length < n * 4) instData = new Float32Array(Math.max(n * 4, instData.length * 2));
        let o = 0;
        for (let b = 0; b < 15; b++) {
          const len = bucketLens[b];
          const list = buckets[b];
          const sy = b * slotPx;
          for (let i = 0; i < len; i++) {
            const idx = list[i];
            const gy = (idx / cols) | 0;
            const gx = idx - gy * cols;
            let gIdx = Math.ceil(gridVal[idx] * glyphMax);
            if (gIdx < 1) gIdx = 1;
            else if (gIdx > glyphMax) gIdx = glyphMax;
            instData[o++] = gx * cellPx - padPx;
            instData[o++] = gy * cellPx - padPx;
            instData[o++] = (gIdx - 1) * slotPx;
            instData[o++] = sy;
          }
        }
        glr.draw(glyphCanvas, instData, n, slotPx);
      }

      for (let b = 0; !glr && b < 15; b++) {
        const len = bucketLens[b];
        if (len === 0) continue;
        const list = buckets[b];
        if (useAtlas) {
          const sy = b * slotPx;
          for (let i = 0; i < len; i++) {
            const idx = list[i];
            const gy = (idx / cols) | 0;
            const gx = idx - gy * cols;
            let gIdx = Math.ceil(gridVal[idx] * glyphMax);
            if (gIdx < 1) gIdx = 1;
            else if (gIdx > glyphMax) gIdx = glyphMax;
            ctx.drawImage(
              glyphCanvas,
              (gIdx - 1) * slotPx,
              sy,
              slotPx,
              slotPx,
              gx * cellPx - padPx,
              gy * cellPx - padPx,
              slotPx,
              slotPx
            );
          }
        } else {
          const palId = (b / 5) | 0;
          const cIdx = b - palId * 5;
          ctx.fillStyle = palRamps[palId][cIdx];
          for (let i = 0; i < len; i++) {
            const idx = list[i];
            const gy = (idx / cols) | 0;
            const gx = idx - gy * cols;
            let gIdx = Math.ceil(gridVal[idx] * glyphMax);
            if (gIdx < 1) gIdx = 1;
            else if (gIdx > glyphMax) gIdx = glyphMax;
            ctx.fillText(GLYPHS[gIdx], gx * cell + halfCell, gy * cell + halfCell);
          }
        }
      }
      if (useAtlas && paintFrostMap(cols, rows, glyphMax)) {
        frostCell = cell;
        syncFrost();
      }
    }

    function resize() {
      const nextW = Math.max(300, Math.round(canvas.clientWidth || window.innerWidth || 1280));
      const nextH = Math.max(240, Math.round(canvas.clientHeight || window.innerHeight || 720));
      const nextDpr = Math.min(Math.round(window.devicePixelRatio || 1) || 1, 2);
      if (hasSized && nextW === width && Math.abs(nextH - height) <= 160 && nextDpr === dpr) {
        return;
      }
      hasSized = true;
      width = nextW;
      height = nextH;
      dpr = nextDpr;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      if (ctx) ctx.setTransform(1, 0, 0, 1, 0, 0);
      prevDirtyX = 0;
      prevDirtyY = 0;
      prevDirtyW = width;
      prevDirtyH = height;
      cachedFontKey = '';
      syncBgGridStyle();
      if (!engineInitialized) {
        engine.init(width, height);
        engineInitialized = true;
      }
    }

    drawRef.current = draw;
    syncGridRef.current = syncBgGridStyle;

    let last = performance.now();
    let rafId = 0;
    let fpsEl = null;
    let fpsStart = last;
    let fpsRaf = 0;
    let fpsSim = 0;
    if (params.has('fps')) {
      fpsEl = document.createElement('div');
      fpsEl.style.cssText =
        'position:fixed;left:8px;bottom:8px;z-index:99;font:11px ui-monospace,monospace;padding:4px 6px;border-radius:6px;background:rgba(0,0,0,.7);color:#fff;pointer-events:none';
      document.body.appendChild(fpsEl);
    }
    function loop(now) {
      if (document.hidden) {
        rafId = 0;
        return;
      }
      if (fpsEl) {
        fpsRaf++;
        if (now - fpsStart >= 1000) {
          const k = 1000 / (now - fpsStart);
          fpsEl.textContent = `${glr ? 'webgl2' : '2d'} · screen ${Math.round(fpsRaf * k)}fps · sim ${Math.round(fpsSim * k)}fps`;
          fpsStart = now;
          fpsRaf = 0;
          fpsSim = 0;
        }
      }
      const elapsed = now - last;
      if (elapsed < FRAME_MS) {
        rafId = requestAnimationFrame(loop);
        return;
      }
      const dt = Math.min(0.06, elapsed / 1000);
      last = now;
      engine.update(dt, width, height);
      fpsSim++;
      draw();
      rafId = requestAnimationFrame(loop);
    }

    function onVisibilityChange() {
      if (!document.hidden && !rafId) {
        last = performance.now();
        rafId = requestAnimationFrame(loop);
      }
    }

    resize();
    draw();
    rafId = requestAnimationFrame(loop);
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (fpsEl) fpsEl.remove();
      drawRef.current = null;
      syncGridRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (syncGridRef.current) syncGridRef.current();
    if (drawRef.current) drawRef.current();
  }, [isDark]);

  return (
    <>
      <div ref={bgGridRef} className="fixed top-0 left-0 ocean-layer z-0 pointer-events-none" />
      <canvas
        ref={canvasRef}
        className="fixed top-0 left-0 ocean-layer z-0 pointer-events-none"
        style={{ transform: 'translateZ(0)' }}
      />
    </>
  );
}
