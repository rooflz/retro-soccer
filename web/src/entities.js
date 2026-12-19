import * as THREE from '../vendor/three.module.js';
import { PlayerRagdoll } from './ragdoll.js';

const MAX_PARTICLES = 420;
const MAX_SHADOWS = 24;
const MAX_STUN_STARS = 24; // Up to 8 stunned entities * 3 stars each.
const MAX_SHOCKWAVES = 8;
const MAX_JOCKEY_RINGS = 12;
const PREVIEW_DOT_COUNT = 12;
const PREVIEW_STEP_DT = 0.055;

const RAINBOW_COLORS = [
  '#ff3b30',
  '#ff7a18',
  '#ffe600',
  '#00ff66',
  '#00e5ff',
  '#ff2bd6',
];

const DEFAULT_RED_HEX = '#ff3b30';
const DEFAULT_BLUE_HEX = '#007aff';

const SHOT_META = {
  power: { label: 'POWER', color: '#f8fafc', altColor: '#ffd60a' },
  curler: { label: 'CURVE L', color: '#38bdf8', altColor: '#7dd3fc' },
  trivela: { label: 'CURVE R', color: '#f472b6', altColor: '#f9a8d4' },
  chip: { label: 'LOB', color: '#fde047', altColor: '#fef08a' },
  lob: { label: 'LOB', color: '#fde047', altColor: '#fef08a' },
};

function getShotMeta(shotType) {
  return SHOT_META[shotType] || SHOT_META.power;
}

const CONFETTI_COLORS = [
  '#ff3b30',
  '#007aff',
  '#ffd60a',
  '#38e8ff',
  '#34c759',
  '#ff7a18',
  '#ffffff',
  '#ff4fd8',
];

function createToonGradientMap() {
  // 4x1 power-of-two RGBA DataTexture for crisp cel-shaded arcade bands on all GPUs.
  const data = new Uint8Array([
    105, 105, 105, 255,
    175, 175, 175, 255,
    228, 228, 228, 255,
    255, 255, 255, 255,
  ]);
  const tex = new THREE.DataTexture(data, 4, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function mergeColoredParts(parts) {
  const normalized = [];
  let totalVerts = 0;
  const tmpColor = new THREE.Color();

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part || !part.geom) continue;
    const g = part.geom.index ? part.geom.toNonIndexed() : part.geom.clone();
    part.geom.dispose();
    if (!g.getAttribute('normal')) {
      g.computeVertexNormals();
    }
    const pos = g.getAttribute('position');
    if (!pos || pos.count === 0) {
      g.dispose();
      continue;
    }
    tmpColor.set(part.color);
    normalized.push({ g, r: tmpColor.r, gr: tmpColor.g, b: tmpColor.b, count: pos.count });
    totalVerts += pos.count;
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);

  let offset = 0;
  for (let i = 0; i < normalized.length; i++) {
    const item = normalized[i];
    const pos = item.g.getAttribute('position');
    const norm = item.g.getAttribute('normal');
    positions.set(pos.array, offset * 3);
    normals.set(norm.array, offset * 3);
    for (let v = 0; v < item.count; v++) {
      const idx = (offset + v) * 3;
      colors[idx] = item.r;
      colors[idx + 1] = item.gr;
      colors[idx + 2] = item.b;
    }
    offset += item.count;
    item.g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return merged;
}

function makePart(geom, color, tx = 0, ty = 0, tz = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  if (sx !== 1 || sy !== 1 || sz !== 1) geom.scale(sx, sy, sz);
  if (rx !== 0) geom.rotateX(rx);
  if (ry !== 0) geom.rotateY(ry);
  if (rz !== 0) geom.rotateZ(rz);
  if (tx !== 0 || ty !== 0 || tz !== 0) geom.translate(tx, ty, tz);
  return { geom, color };
}

function buildHatGeometries() {
  const hats = {};

  // 1. traffic_cone: orange cone + white reflective band + square base
  hats.traffic_cone = mergeColoredParts([
    makePart(new THREE.BoxGeometry(0.56, 0.08, 0.56), '#ff6200', 0, 0.04, 0),
    makePart(new THREE.ConeGeometry(0.24, 0.62, 8), '#ff6200', 0, 0.36, 0),
    makePart(new THREE.CylinderGeometry(0.118, 0.172, 0.14, 8), '#f8fafc', 0, 0.34, 0),
  ]);

  // 2. crown: gold band + 4 pyramid spikes + red front gem
  const crownParts = [
    makePart(new THREE.CylinderGeometry(0.32, 0.29, 0.2, 8), '#ffd60a', 0, 0.1, 0),
    makePart(new THREE.OctahedronGeometry(0.085, 0), '#ff2238', 0, 0.12, 0.32),
  ];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    crownParts.push(
      makePart(
        new THREE.ConeGeometry(0.095, 0.23, 4),
        '#ffbe0b',
        Math.sin(a) * 0.24,
        0.29,
        Math.cos(a) * 0.24
      )
    );
  }
  hats.crown = mergeColoredParts(crownParts);

  // 3. shark_fin: angled dark-grey fin
  hats.shark_fin = mergeColoredParts([
    makePart(new THREE.ConeGeometry(0.26, 0.64, 4), '#56657a', 0, 0.28, -0.05, -0.34, 0, 0, 0.28, 1.0, 1.0),
    makePart(new THREE.BoxGeometry(0.06, 0.38, 0.22), '#334155', 0, 0.21, -0.14, -0.46, 0, 0),
  ]);

  // 4. toaster: chrome box + dark slots + 2 popping tan toast slices
  hats.toaster = mergeColoredParts([
    makePart(new THREE.BoxGeometry(0.56, 0.36, 0.42), '#cbd5e1', 0, 0.18, 0),
    makePart(new THREE.BoxGeometry(0.4, 0.04, 0.07), '#1f2937', 0, 0.365, -0.08),
    makePart(new THREE.BoxGeometry(0.4, 0.04, 0.07), '#1f2937', 0, 0.365, 0.08),
    makePart(new THREE.BoxGeometry(0.34, 0.24, 0.05), '#d99a4e', 0, 0.45, -0.08, -0.06, 0, 0.08),
    makePart(new THREE.BoxGeometry(0.34, 0.22, 0.05), '#c9853b', 0, 0.44, 0.08, 0.07, 0, -0.08),
  ]);

  // 5. top_hat: tall black cylinder + wide brim + red ribbon band
  hats.top_hat = mergeColoredParts([
    makePart(new THREE.CylinderGeometry(0.44, 0.44, 0.065, 10), '#151922', 0, 0.032, 0),
    makePart(new THREE.CylinderGeometry(0.27, 0.24, 0.56, 10), '#181e29', 0, 0.32, 0),
    makePart(new THREE.CylinderGeometry(0.26, 0.25, 0.11, 10), '#ef4444', 0, 0.14, 0),
  ]);

  // 6. rubber_duck: bright yellow body + smaller head + orange beak facing +Z
  hats.rubber_duck = mergeColoredParts([
    makePart(new THREE.SphereGeometry(0.24, 8, 6), '#ffe600', 0, 0.15, -0.05, 0, 0, 0, 0.96, 0.78, 1.18),
    makePart(new THREE.SphereGeometry(0.165, 8, 6), '#ffea00', 0, 0.34, 0.16),
    makePart(new THREE.ConeGeometry(0.08, 0.2, 6), '#ff7a00', 0, 0.32, 0.36, Math.PI * 0.5, 0, 0),
  ]);

  return hats;
}

function buildSoccerBallGeometry() {
  // Mathematical low-poly soccer ball: 12 dark pentagon patches around the base icosahedron vertices.
  const base = new THREE.IcosahedronGeometry(1, 0);
  const bPos = base.getAttribute('position');
  const centers = [];
  const tmp = new THREE.Vector3();
  for (let i = 0; i < bPos.count; i++) {
    tmp.fromBufferAttribute(bPos, i).normalize();
    let exists = false;
    for (let k = 0; k < centers.length; k++) {
      if (centers[k].distanceToSquared(tmp) < 0.01) {
        exists = true;
        break;
      }
    }
    if (!exists) centers.push(tmp.clone());
  }
  base.dispose();

  const raw = new THREE.IcosahedronGeometry(1, 2);
  const geom = raw.index ? raw.toNonIndexed() : raw;
  if (raw !== geom) raw.dispose();
  geom.computeVertexNormals();

  const pos = geom.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  const dark = new THREE.Color('#1c222e');
  const light = new THREE.Color('#f8fafc');
  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const c = new THREE.Vector3();

  for (let i = 0; i < pos.count; i += 3) {
    v0.fromBufferAttribute(pos, i);
    v1.fromBufferAttribute(pos, i + 1);
    v2.fromBufferAttribute(pos, i + 2);
    c.copy(v0).add(v1).add(v2).normalize();

    let isPatch = false;
    for (let k = 0; k < centers.length; k++) {
      if (c.dot(centers[k]) >= 0.96) {
        isPatch = true;
        break;
      }
    }
    const col = isPatch ? dark : light;
    for (let j = 0; j < 3; j++) {
      const idx = (i + j) * 3;
      colors[idx] = col.r;
      colors[idx + 1] = col.g;
      colors[idx + 2] = col.b;
    }
  }
  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geom;
}

function shadeHex(hex, factor) {
  const c = new THREE.Color(hex);
  if (factor >= 1) {
    c.lerp(new THREE.Color('#ffffff'), Math.min(1, factor - 1));
  } else {
    c.multiplyScalar(Math.max(0, factor));
  }
  return `#${c.getHexString()}`;
}

function buildPlayerTorsoGeometry(teamHex) {
  // Pivoted at waist (y = 0 inside spinePivot at world y = 1.15); taller sleek athletic jersey (0.78m); neck meets headGroup at y = 0.94.
  const darkTrim = shadeHex(teamHex, 0.7);
  const brightAccent = '#f8fafc';
  const shortsHex = '#182032';
  const skinHex = '#f5c29b';
  return mergeColoredParts([
    // Trim pelvis / athletic shorts waist block
    makePart(new THREE.BoxGeometry(0.42, 0.19, 0.26), shortsHex, 0, -0.02, 0),
    makePart(new THREE.BoxGeometry(0.44, 0.048, 0.28), brightAccent, 0, 0.072, 0),
    // Tapered sleek lower jersey (0.42m waist width, 0.28m depth)
    makePart(new THREE.CylinderGeometry(0.22, 0.195, 0.32, 8), teamHex, 0, 0.24, 0, 0, 0, 0, 1.06, 1, 0.68),
    // Sleek V-tapered upper chest (0.56m shoulder width, 0.29m depth)
    makePart(new THREE.CylinderGeometry(0.275, 0.22, 0.40, 8), teamHex, 0, 0.56, 0, 0, 0, 0, 1.04, 1, 0.68),
    // Crisp contrasting chest jersey stripe + darker trim + back jersey patch
    makePart(new THREE.BoxGeometry(0.54, 0.095, 0.31), brightAccent, 0, 0.52, 0.004),
    makePart(new THREE.BoxGeometry(0.55, 0.032, 0.32), darkTrim, 0, 0.46, 0.004),
    makePart(new THREE.BoxGeometry(0.17, 0.25, 0.035), brightAccent, 0, 0.52, -0.158),
    // Rounded shoulder sleeve caps connecting smoothly to shoulder-pivoted arms at (±0.35, 0.70, 0)
    makePart(new THREE.SphereGeometry(0.115, 7, 5), teamHex, -0.325, 0.70, 0, 0, 0, 0, 1.05, 0.94, 0.92),
    makePart(new THREE.SphereGeometry(0.115, 7, 5), teamHex, 0.325, 0.70, 0, 0, 0, 0, 1.05, 0.94, 0.92),
    // Crisp white V-neck collar + rim
    makePart(new THREE.CylinderGeometry(0.118, 0.145, 0.06, 8), brightAccent, 0, 0.765, 0.008, 0, 0, 0, 1.06, 1, 0.86),
    makePart(new THREE.BoxGeometry(0.09, 0.11, 0.055), brightAccent, 0, 0.72, 0.152, 0.16, 0, Math.PI * 0.25),
    // Slender athletic neck connecting cleanly into headGroup at y = 0.94
    makePart(new THREE.CylinderGeometry(0.082, 0.10, 0.17, 7), skinHex, 0, 0.855, 0.008),
  ]);
}

function buildPlayerArmGeometry(teamHex) {
  // Pivoted at shoulder top (y = 0) going downward 0.86m: jersey sleeve + elbow bend + slender athletic forearm + hand!
  const skinHex = '#f5c29b';
  const brightAccent = '#f8fafc';
  return mergeColoredParts([
    // Jersey sleeve + white cuff
    makePart(new THREE.CylinderGeometry(0.088, 0.078, 0.23, 7), teamHex, 0, -0.115, 0),
    makePart(new THREE.CylinderGeometry(0.084, 0.080, 0.036, 7), brightAccent, 0, -0.225, 0),
    // Slender bare upper arm & elbow joint
    makePart(new THREE.CylinderGeometry(0.068, 0.058, 0.23, 7), skinHex, 0, -0.34, 0),
    makePart(new THREE.SphereGeometry(0.060, 6, 5), skinHex, 0, -0.455, 0.008),
    // Long athletic bent forearm angled forward (+Z)
    makePart(new THREE.CylinderGeometry(0.056, 0.046, 0.33, 7), skinHex, 0, -0.60, 0.068, -0.42, 0, 0),
    // Sporty team wristband
    makePart(new THREE.CylinderGeometry(0.052, 0.050, 0.05, 7), teamHex, 0, -0.715, 0.12, -0.42, 0, 0),
    // Stylized low-poly hand/fist reaching y = -0.86
    makePart(new THREE.SphereGeometry(0.066, 6, 5), skinHex, 0, -0.79, 0.155, -0.32, 0, 0, 0.84, 0.96, 1.15),
  ]);
}

function buildPlayerLegGeometry(teamHex) {
  // Pivoted at hip top (y = 0) reaching exact cleat sole at y = -1.15!
  const shortsHex = '#182032';
  const skinHex = '#f5c29b';
  const brightAccent = '#f8fafc';
  const soleHex = '#111827';
  const cleatStripe = '#ffe600';
  return mergeColoredParts([
    // Trim shorts cuff (0 -> -0.26)
    makePart(new THREE.CylinderGeometry(0.120, 0.110, 0.26, 7), shortsHex, 0, -0.13, 0),
    makePart(new THREE.CylinderGeometry(0.114, 0.112, 0.036, 7), teamHex, 0, -0.242, 0),
    // Slender athletic thigh + sculpted knee (-0.26 -> -0.60)
    makePart(new THREE.CylinderGeometry(0.092, 0.078, 0.34, 7), skinHex, 0, -0.43, 0),
    makePart(new THREE.SphereGeometry(0.078, 6, 5), skinHex, 0, -0.60, 0.016),
    // Tall striped soccer sock (-0.60 -> -1.00)
    makePart(new THREE.CylinderGeometry(0.086, 0.064, 0.40, 7), teamHex, 0, -0.80, -0.006),
    makePart(new THREE.CylinderGeometry(0.088, 0.084, 0.036, 7), brightAccent, 0, -0.65, -0.006),
    makePart(new THREE.CylinderGeometry(0.082, 0.078, 0.032, 7), brightAccent, 0, -0.72, -0.006),
    // Sculpted low-poly soccer cleat (-1.00 -> -1.15 flush sole)
    makePart(new THREE.BoxGeometry(0.152, 0.105, 0.28), brightAccent, 0, -1.0525, 0.055),
    makePart(new THREE.BoxGeometry(0.142, 0.078, 0.14), teamHex, 0, -1.066, 0.18, 0.06, 0, 0),
    makePart(new THREE.BoxGeometry(0.092, 0.032, 0.15), cleatStripe, 0, -1.005, 0.095, 0.24, 0, 0),
    makePart(new THREE.BoxGeometry(0.160, 0.045, 0.33), soleHex, 0, -1.1275, 0.072),
  ]);
}

function buildGoalieTorsoGeometry(teamHex) {
  // Imposing padded keeper jersey (0.86m tall) inside spinePivot at world y = 1.28 (head at y = 1.04).
  const padHex = '#111827';
  const hiHex = '#ffe600';
  const skinHex = '#f5c29b';
  return mergeColoredParts([
    // Keeper pants waist / hips
    makePart(new THREE.BoxGeometry(0.62, 0.22, 0.38), padHex, 0, -0.02, 0),
    makePart(new THREE.BoxGeometry(0.64, 0.056, 0.40), hiHex, 0, 0.10, 0),
    // Tall broad padded keeper torso
    makePart(new THREE.CylinderGeometry(0.30, 0.25, 0.34, 8), teamHex, 0, 0.28, 0, 0, 0, 0, 1.12, 1, 0.76),
    makePart(new THREE.CylinderGeometry(0.39, 0.30, 0.44, 8), teamHex, 0, 0.64, 0, 0, 0, 0, 1.12, 1, 0.74),
    // Bold chest shield / chevron stripe
    makePart(new THREE.BoxGeometry(0.58, 0.24, 0.42), padHex, 0, 0.59, 0.018),
    makePart(new THREE.BoxGeometry(0.60, 0.085, 0.44), hiHex, 0, 0.61, 0.022),
    // Chunky shoulder armor pads at (±0.44, 0.78, 0)
    makePart(new THREE.SphereGeometry(0.165, 7, 5), padHex, -0.44, 0.78, 0, 0, 0, 0, 1.06, 0.94, 0.94),
    makePart(new THREE.SphereGeometry(0.165, 7, 5), padHex, 0.44, 0.78, 0, 0, 0, 0, 1.06, 0.94, 0.94),
    // Collar + slender neck up to head at y = 1.04
    makePart(new THREE.CylinderGeometry(0.16, 0.19, 0.07, 8), '#f8fafc', 0, 0.87, 0.01),
    makePart(new THREE.CylinderGeometry(0.108, 0.125, 0.17, 7), skinHex, 0, 0.96, 0.01),
  ]);
}

function buildGoalieArmGeometry(teamHex) {
  // Pivoted at keeper shoulder (y = 0) going downward 0.96m, ending in chunky neon/white goalie gloves!
  const gloveWhite = '#f8fafc';
  const gloveNeon = '#00ff66';
  const padHex = '#111827';
  return mergeColoredParts([
    // Long padded keeper sleeve (0 -> -0.34)
    makePart(new THREE.CylinderGeometry(0.112, 0.098, 0.34, 7), teamHex, 0, -0.17, 0),
    makePart(new THREE.SphereGeometry(0.095, 6, 5), padHex, 0, -0.35, 0.01),
    // Forearm angled forward (-0.36 -> -0.64)
    makePart(new THREE.CylinderGeometry(0.092, 0.078, 0.30, 7), teamHex, 0, -0.50, 0.065, -0.45, 0, 0),
    // Thick Velcro glove wrist strap
    makePart(new THREE.BoxGeometry(0.20, 0.095, 0.18), padHex, 0, -0.65, 0.12, -0.38, 0, 0),
    // Chunky oversized goalkeeper glove reaching y = -0.96
    makePart(new THREE.BoxGeometry(0.32, 0.34, 0.13), gloveNeon, 0, -0.78, 0.12, -0.28, 0, 0),
    makePart(new THREE.BoxGeometry(0.30, 0.32, 0.12), gloveWhite, 0, -0.78, 0.22, -0.28, 0, 0),
    makePart(new THREE.BoxGeometry(0.31, 0.08, 0.20), gloveWhite, 0, -0.92, 0.16, -0.22, 0, 0),
  ]);
}

function buildGoalieLegGeometry(teamHex) {
  // Tall keeper pants + knee pad + striped sock + wide cleat (sole exact flush at y = -1.28).
  const pantsHex = '#151c2c';
  const hiHex = '#ffe600';
  const soleHex = '#0f172a';
  return mergeColoredParts([
    makePart(new THREE.CylinderGeometry(0.145, 0.128, 0.58, 7), pantsHex, 0, -0.29, 0),
    makePart(new THREE.SphereGeometry(0.115, 6, 5), '#334155', 0, -0.60, 0.032),
    makePart(new THREE.CylinderGeometry(0.115, 0.086, 0.51, 7), teamHex, 0, -0.855, -0.008),
    makePart(new THREE.CylinderGeometry(0.118, 0.110, 0.05, 7), hiHex, 0, -0.70, -0.008),
    makePart(new THREE.BoxGeometry(0.19, 0.125, 0.33), '#f8fafc', 0, -1.175, 0.07),
    makePart(new THREE.BoxGeometry(0.18, 0.088, 0.15), teamHex, 0, -1.19, 0.21),
    makePart(new THREE.BoxGeometry(0.20, 0.05, 0.38), soleHex, 0, -1.255, 0.085),
  ]);
}

function buildPlayerHeadGeometry() {
  // Clean athletic ~0.42m sculpted head + jaw, hair, brows, eyes -> total player height ~2.45m (+Z forward).
  const skinHex = '#f5c29b';
  const earHex = '#eab48d';
  const hairDark = '#241a15';
  const hairSwoop = '#3b291f';
  return mergeColoredParts([
    // Sculpted cranium & tapered athletic jaw/chin
    makePart(new THREE.SphereGeometry(0.24, 10, 8), skinHex, 0, 0.08, 0, 0, 0, 0, 0.92, 1.03, 1.0),
    makePart(new THREE.BoxGeometry(0.25, 0.145, 0.20), skinHex, 0, -0.07, 0.055, 0.16, 0, 0),
    // Nose bridge facing +Z
    makePart(new THREE.ConeGeometry(0.044, 0.095, 4), '#e5a882', 0, 0.045, 0.25, Math.PI * 0.45, 0, 0),
    // Left & right ears
    makePart(new THREE.SphereGeometry(0.058, 6, 5), earHex, -0.22, 0.06, -0.015, 0, 0, 0, 0.52, 1.0, 0.78),
    makePart(new THREE.SphereGeometry(0.058, 6, 5), earHex, 0.22, 0.06, -0.015, 0, 0, 0, 0.52, 1.0, 0.78),
    // Sporty hair cap + tapered back + dynamic swept front quiff (top ~0.35m)
    makePart(new THREE.SphereGeometry(0.25, 9, 6), hairDark, 0, 0.19, -0.025, 0, 0, 0, 0.96, 0.72, 1.03),
    makePart(new THREE.BoxGeometry(0.35, 0.18, 0.17), hairDark, 0, 0.095, -0.17),
    makePart(new THREE.BoxGeometry(0.28, 0.10, 0.19), hairSwoop, 0.02, 0.285, 0.14, -0.28, 0, -0.16),
    makePart(new THREE.BoxGeometry(0.14, 0.07, 0.11), hairSwoop, -0.09, 0.265, 0.17, -0.24, 0, 0.18),
    // Expressive eyes (white sclera + dark pupils)
    makePart(new THREE.BoxGeometry(0.088, 0.078, 0.032), '#f8fafc', -0.086, 0.09, 0.22),
    makePart(new THREE.BoxGeometry(0.088, 0.078, 0.032), '#f8fafc', 0.086, 0.09, 0.22),
    makePart(new THREE.BoxGeometry(0.048, 0.060, 0.036), '#0f172a', -0.082, 0.086, 0.232),
    makePart(new THREE.BoxGeometry(0.048, 0.060, 0.036), '#0f172a', 0.082, 0.086, 0.232),
    // Determined angled brows
    makePart(new THREE.BoxGeometry(0.11, 0.032, 0.038), '#1d1511', -0.09, 0.155, 0.232, 0, 0, -0.22),
    makePart(new THREE.BoxGeometry(0.11, 0.032, 0.038), '#1d1511', 0.09, 0.155, 0.232, 0, 0, 0.22),
    // Determined grin/mouth
    makePart(new THREE.BoxGeometry(0.10, 0.025, 0.03), '#b86852', 0, -0.035, 0.205),
  ]);
}

function buildGoalieHeadGeometry() {
  // Expressive sculpted keeper helmet + crest ridge + visor + glowing eyes + chin guard (+Z forward).
  return mergeColoredParts([
    makePart(new THREE.SphereGeometry(0.39, 9, 7), '#e2e8f0', 0, 0.04, -0.02, 0, 0, 0, 0.96, 0.98, 1.06),
    // Bold helmet crest mohawk ridge
    makePart(new THREE.BoxGeometry(0.14, 0.14, 0.62), '#00ff66', 0, 0.38, -0.04, -0.08, 0, 0),
    // Side ear guards
    makePart(new THREE.BoxGeometry(0.12, 0.28, 0.28), '#334155', -0.37, 0.02, -0.02),
    makePart(new THREE.BoxGeometry(0.12, 0.28, 0.28), '#334155', 0.37, 0.02, -0.02),
    // Dark recessed visor + glowing golden keeper eyes
    makePart(new THREE.BoxGeometry(0.56, 0.2, 0.18), '#0f172a', 0, 0.07, 0.3),
    makePart(new THREE.BoxGeometry(0.14, 0.09, 0.06), '#ffd60a', -0.15, 0.07, 0.385, 0, 0, -0.12),
    makePart(new THREE.BoxGeometry(0.14, 0.09, 0.06), '#ffd60a', 0.15, 0.07, 0.385, 0, 0, 0.12),
    // Protective chin guard / face grille bar
    makePart(new THREE.BoxGeometry(0.46, 0.13, 0.22), '#cbd5e1', 0, -0.16, 0.24),
    makePart(new THREE.BoxGeometry(0.34, 0.04, 0.05), '#1e293b', 0, -0.11, 0.36),
    makePart(new THREE.BoxGeometry(0.34, 0.04, 0.05), '#1e293b', 0, -0.18, 0.35),
  ]);
}

function makeNameplateCanvas(name, teamHex, isBoss) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  drawNameplate(canvas, name, teamHex, isBoss);
  return canvas;
}

function drawNameplate(canvas, name, teamHex, isBoss) {
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const label = isBoss ? `★ ${name || 'BOSS'}` : (name || 'PLAYER');

  ctx.font = '900 28px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const tw = Math.min(228, ctx.measureText(label).width + 30);
  const x = (canvas.width - tw) * 0.5;
  const y = 10;
  const h = 44;

  // Pill backdrop.
  ctx.fillStyle = 'rgba(10, 18, 34, 0.78)';
  roundRect(ctx, x, y, tw, h, 14);
  ctx.fill();

  ctx.lineWidth = 4;
  ctx.strokeStyle = isBoss ? '#ffd60a' : teamHex;
  roundRect(ctx, x, y, tw, h, 14);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 5;
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
  ctx.strokeText(label, canvas.width * 0.5, y + h * 0.5 + 1);
  ctx.fillStyle = isBoss ? '#ffe866' : '#ffffff';
  ctx.fillText(label, canvas.width * 0.5, y + h * 0.5 + 1);
}

function drawSpeechBubble(canvas, phrase, isStomp) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  const text = (phrase || 'COOKED!').toUpperCase().slice(0, 14);
  ctx.font = '900 32px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const tw = Math.min(W - 24, Math.max(120, ctx.measureText(text).width + 36));
  const x = (W - tw) * 0.5;
  const y = 8;
  const h = 62;

  ctx.fillStyle = isStomp ? '#ffe600' : '#ffffff';
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 6;
  roundRect(ctx, x, y, tw, h, 18);
  ctx.fill();
  ctx.stroke();

  // Comic speech tail.
  ctx.beginPath();
  ctx.moveTo(W * 0.5 - 12, y + h - 2);
  ctx.lineTo(W * 0.5, H - 4);
  ctx.lineTo(W * 0.5 + 12, y + h - 2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Clean seam inside tail.
  ctx.fillStyle = isStomp ? '#ffe600' : '#ffffff';
  ctx.fillRect(W * 0.5 - 10, y + h - 6, 20, 8);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = isStomp ? '#c8102e' : '#0f172a';
  ctx.fillText(text, W * 0.5, y + h * 0.5 + 1);
}

function drawStaminaBar(canvas, ratio, isRage, isStunned) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  if (isStunned) {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    roundRect(ctx, 8, 6, W - 16, H - 12, 8);
    ctx.fill();
    ctx.strokeStyle = '#ffd60a';
    ctx.lineWidth = 3;
    roundRect(ctx, 8, 6, W - 16, H - 12, 8);
    ctx.stroke();
    ctx.fillStyle = '#ffd60a';
    ctx.font = '900 18px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('KO!', W * 0.5, H * 0.5 + 1);
    return;
  }

  if (isRage) {
    ctx.fillStyle = '#ff1e1e';
    roundRect(ctx, 4, 4, W - 8, H - 8, 8);
    ctx.fill();
    ctx.strokeStyle = '#fff59d';
    ctx.lineWidth = 4;
    roundRect(ctx, 4, 4, W - 8, H - 8, 8);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 19px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('RAGE!', W * 0.5, H * 0.5 + 1);
    return;
  }

  const clamped = Math.max(0, Math.min(1, ratio));
  ctx.fillStyle = 'rgba(10, 18, 34, 0.82)';
  roundRect(ctx, 4, 8, W - 8, H - 16, 7);
  ctx.fill();

  const innerW = (W - 16) * clamped;
  if (innerW > 2) {
    ctx.fillStyle = clamped > 0.55 ? '#34d399' : clamped > 0.25 ? '#facc15' : '#ef4444';
    roundRect(ctx, 8, 12, innerW, H - 24, 5);
    ctx.fill();
  }

  ctx.strokeStyle = 'rgba(255,255,255,0.8)';
  ctx.lineWidth = 2.5;
  roundRect(ctx, 4, 8, W - 8, H - 16, 7);
  ctx.stroke();
}

function roundRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export class EntityManager {
  constructor(threeScene) {
    this.scene = threeScene;
    this.group = new THREE.Group();
    this.scene.add(this.group);

    this.teamRedHex = DEFAULT_RED_HEX;
    this.teamBlueHex = DEFAULT_BLUE_HEX;
    this.headScale = 1.0;
    this.bossScale = 1.35;
    this.pitchHalfLength = 90.0;
    this.pitchHalfWidth = 56.0;
    this.pitchCornerBevel = 5.0;
    this.pitchWallHeight = 6.0;
    this.goalHalfWidth = 8.0;
    this.goalHeight = 6.0;
    this.defaultBallRadius = 0.34;
    this.goalieMaxStamina = 100.0;
    this.runSpeed = 12.5;
    this.playerGravity = 28.0;
    this.ragdollBounce = 0.52;
    this.ballGravity = 24.0;
    this.mapGravityMult = 1.0;
    this.mapObstacles = [];
    this._ragdollBounds = {
      halfLength: this.pitchHalfLength,
      halfWidth: this.pitchHalfWidth,
      cornerBevel: this.pitchCornerBevel,
      wallHeight: this.pitchWallHeight,
    };
    this._ragdollSeed = 1;
    this.minShotSpeed = 30.0;
    this.maxShotSpeed = 57.0;
    this.megaShotSpeed = 78.0;
    this.shotChargeTimeSec = 0.72;
    this.curlerSpin = 10.5;
    this.trivelaSpin = 12.5;
    this.curveSpinStrength = 22.5;
    this.chipArcVel = 14.2;
    this.lobSpeedMult = 0.65;
    this.lobMinUpVel = 11.5;
    this.goalAimSweepSpeed = 2.4;

    this._time = 0;
    this._localPlayerId = '';
    this._localPreview = {
      active: false,
      shootHeld: false,
      chargeTime: 0,
      shotType: 'power',
      aimYaw: null,
      aimPitch: 0,
      curveDir: 0,
      isLob: false,
      canKick: null,
      superMeter: null,
      aimZ: 0,
    };
    this._prevLocalShootHeld = false;
    this._lastLocalRelease = {
      time: -10,
      shotType: 'power',
      ratio: 0,
      x: 0,
      z: 0,
    };

    // Shared toon gradient map & geometries (reused across every player, hat, and goalie).
    this._gradientMap = createToonGradientMap();
    this._teamGeomHex = ['', ''];
    this._geoms = {
      torsoTeam: [null, null],
      armTeam: [null, null],
      legTeam: [null, null],
      goalieTorsoTeam: [null, null],
      goalieArmTeam: [null, null],
      goalieLegTeam: [null, null],
      head: buildPlayerHeadGeometry(),
      goalieHead: buildGoalieHeadGeometry(),
      ball: buildSoccerBallGeometry(),
      ballAura: new THREE.IcosahedronGeometry(1.38, 0),
      localRing: new THREE.RingGeometry(0.96, 1.24, 24),
      jockeyRing: new THREE.RingGeometry(1.74, 1.96, 28),
      previewDot: new THREE.SphereGeometry(1.0, 10, 8),
      shockwave: new THREE.RingGeometry(0.72, 1.0, 28),
      shadow: new THREE.CircleGeometry(1, 14),
      star: new THREE.OctahedronGeometry(0.18, 0),
      particle: new THREE.BoxGeometry(1, 1, 1),
      hats: buildHatGeometries(),
    };
    this._geoms.localRing.rotateX(-Math.PI / 2);
    this._geoms.jockeyRing.rotateX(-Math.PI / 2);
    this._geoms.shadow.rotateX(-Math.PI / 2);

    this._previewDotAlphaArr = new Float32Array(PREVIEW_DOT_COUNT);
    this._previewDotAlphaAttr = new THREE.InstancedBufferAttribute(this._previewDotAlphaArr, 1);
    this._previewDotAlphaAttr.setUsage(THREE.DynamicDrawUsage);
    this._geoms.previewDot.setAttribute('aAlpha', this._previewDotAlphaAttr);

    // Shared materials (MeshToonMaterial / MeshLambertMaterial / MeshBasicMaterial only).
    this._mats = {
      hat: new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: this._gradientMap }),
      head: new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: this._gradientMap }),
      actor: new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: this._gradientMap }),
      bossCrown: new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: this._gradientMap }),
      ball: new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: this._gradientMap }),
      ballAuraFire: new THREE.MeshBasicMaterial({
        color: 0xff6b00,
        transparent: true,
        opacity: 0.45,
        wireframe: false,
      }),
      ballAuraMega: new THREE.MeshBasicMaterial({
        color: 0xffe66d,
        transparent: true,
        opacity: 0.52,
        wireframe: false,
      }),
      ballAuraGreen: new THREE.MeshBasicMaterial({
        color: 0x00ff66,
        transparent: true,
        opacity: 0.48,
        wireframe: false,
      }),
      localRing: new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    };

    // Player & goalie registries.
    this.roster = new Map(); // id -> { id, name, team, hat, isBoss }
    this.players = new Map(); // id -> rig
    this.goalies = new Map(); // team (0 | 1) -> rig

    // Build initial cached team-colored articulated geometries (rebuilt if room hex changes).
    this._rebuildTeamGeometries();

    // Ball rig.
    this.ballMesh = new THREE.Mesh(this._geoms.ball, this._mats.ball);
    this.ballMesh.position.set(0, this.defaultBallRadius, 0);
    this.ballAura = new THREE.Mesh(this._geoms.ballAura, this._mats.ballAuraFire);
    this.ballAura.visible = false;
    this.ballMesh.add(this.ballAura);
    this.group.add(this.ballMesh);
    this._ballPos = { x: 0, y: this.defaultBallRadius, z: 0 };
    this._ballRadius = this.defaultBallRadius;
    this._prevBallPos = { x: 0, z: 0 };
    this._ballRollAxis = new THREE.Vector3();
    this._ballRollQuat = new THREE.Quaternion();

    // Local player ring (reused singleton).
    this.localRing = new THREE.Mesh(this._geoms.localRing, this._mats.localRing);
    this.localRing.position.y = 0.04;
    this.localRing.visible = false;
    this.group.add(this.localRing);

    // Sleek 12-dot curved trajectory preview with per-dot alpha taper (1 InstancedMesh draw call).
    this._previewDotUniforms = {
      uColor: { value: new THREE.Color('#ffffff') },
    };
    this._previewDotMat = new THREE.ShaderMaterial({
      uniforms: this._previewDotUniforms,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      vertexShader: `
        attribute float aAlpha;
        varying float vAlpha;
        void main() {
          vAlpha = aAlpha;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        varying float vAlpha;
        void main() {
          gl_FragColor = vec4(uColor, vAlpha);
          #include <colorspace_fragment>
        }
      `,
    });
    this._previewDotsMesh = new THREE.InstancedMesh(
      this._geoms.previewDot,
      this._previewDotMat,
      PREVIEW_DOT_COUNT
    );
    this._previewDotsMesh.frustumCulled = false;
    this._previewDotsMesh.renderOrder = 14;
    this._previewDotsMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this._previewDotsMesh.visible = false;
    this._previewDotsMesh.count = 0;
    this.group.add(this._previewDotsMesh);

    // Instanced shadow decals (1 single draw call for all players, goalies, and ball!).
    this._shadowMesh = new THREE.InstancedMesh(
      this._geoms.shadow,
      new THREE.MeshBasicMaterial({
        color: 0x050a14,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
      }),
      MAX_SHADOWS
    );
    this._shadowMesh.frustumCulled = false;
    this._shadowMesh.count = 0;
    this._shadowMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this._shadowMesh);

    // Instanced cyan jockey intercept rings (0 draw calls idle, 1 draw call for all jockeying players!).
    this._jockeyRingMesh = new THREE.InstancedMesh(
      this._geoms.jockeyRing,
      new THREE.MeshBasicMaterial({
        color: 0x00e5ff,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
      MAX_JOCKEY_RINGS
    );
    this._jockeyRingMesh.frustumCulled = false;
    this._jockeyRingMesh.count = 0;
    this._jockeyRingMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this._jockeyRingMesh);

    // Instanced orbiting stun stars (1 single draw call for all stunned entities!).
    this._starMesh = new THREE.InstancedMesh(
      this._geoms.star,
      new THREE.MeshBasicMaterial({ color: 0xffe600 }),
      MAX_STUN_STARS
    );
    this._starMesh.frustumCulled = false;
    this._starMesh.count = 0;
    this._starMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this._starMesh);

    // Instanced low-poly VFX particle pool (1 single draw call for trails, flames, dust, steam & confetti!).
    this._particlesMesh = new THREE.InstancedMesh(
      this._geoms.particle,
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      MAX_PARTICLES
    );
    this._particlesMesh.frustumCulled = false;
    this._particlesMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this._particlesMesh.count = MAX_PARTICLES;
    this.group.add(this._particlesMesh);

    // Zero-GC particle SoA arrays.
    this._pActive = new Uint8Array(MAX_PARTICLES);
    this._px = new Float32Array(MAX_PARTICLES);
    this._py = new Float32Array(MAX_PARTICLES);
    this._pz = new Float32Array(MAX_PARTICLES);
    this._pvx = new Float32Array(MAX_PARTICLES);
    this._pvy = new Float32Array(MAX_PARTICLES);
    this._pvz = new Float32Array(MAX_PARTICLES);
    this._prx = new Float32Array(MAX_PARTICLES);
    this._pry = new Float32Array(MAX_PARTICLES);
    this._prz = new Float32Array(MAX_PARTICLES);
    this._pvrx = new Float32Array(MAX_PARTICLES);
    this._pvry = new Float32Array(MAX_PARTICLES);
    this._pvrz = new Float32Array(MAX_PARTICLES);
    this._psize = new Float32Array(MAX_PARTICLES);
    this._plife = new Float32Array(MAX_PARTICLES);
    this._pmaxLife = new Float32Array(MAX_PARTICLES);
    this._pgrav = new Float32Array(MAX_PARTICLES);
    this._pdrag = new Float32Array(MAX_PARTICLES);
    this._pkind = new Uint8Array(MAX_PARTICLES); // 0=spark/flame, 1=confetti, 2=puff/steam, 3=firework ember
    this._pCursor = 0;

    // Reusable shockwave rings (hidden when inactive).
    this._shockwaves = [];
    for (let i = 0; i < MAX_SHOCKWAVES; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this._geoms.shockwave, mat);
      mesh.visible = false;
      mesh.position.y = 0.08;
      this.group.add(mesh);
      this._shockwaves.push({
        mesh,
        mat,
        life: 0,
        delay: 0,
        maxLife: 0.45,
        startScale: 0.5,
        maxScale: 8,
        baseOpacity: 0.85,
      });
    }

    // Pre-allocated scratch helpers (zero per-frame GC).
    this._dummy = new THREE.Object3D();
    this._tmpColor = new THREE.Color();
    this._emitAccum = 0;
    this._supersonicAccum = 0.04;

    // Hide all unused particle slots initially.
    this._dummy.scale.set(0, 0, 0);
    this._dummy.position.set(0, -50, 0);
    this._dummy.updateMatrix();
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this._particlesMesh.setMatrixAt(i, this._dummy.matrix);
      this._particlesMesh.setColorAt(i, this._tmpColor.setHex(0xffffff));
    }
    this._particlesMesh.instanceMatrix.needsUpdate = true;
    if (this._particlesMesh.instanceColor) this._particlesMesh.instanceColor.needsUpdate = true;

    // Pre-initialize per-dot alpha buffer for trajectory preview dots (1 draw call).
    for (let i = 0; i < PREVIEW_DOT_COUNT; i++) {
      this._previewDotsMesh.setMatrixAt(i, this._dummy.matrix);
      this._previewDotAlphaArr[i] = 0;
    }
    this._previewDotsMesh.instanceMatrix.needsUpdate = true;
    this._previewDotAlphaAttr.needsUpdate = true;
  }

  _teamHex(team) {
    return team === 1 ? this.teamBlueHex : this.teamRedHex;
  }

  _rebuildTeamGeometries() {
    for (let t = 0; t <= 1; t++) {
      const hex = this._teamHex(t);
      if (this._teamGeomHex[t] === hex && this._geoms.torsoTeam[t]) continue;

      const oldTorso = this._geoms.torsoTeam[t];
      const oldArm = this._geoms.armTeam[t];
      const oldLeg = this._geoms.legTeam[t];
      const oldGTorso = this._geoms.goalieTorsoTeam[t];
      const oldGArm = this._geoms.goalieArmTeam[t];
      const oldGLeg = this._geoms.goalieLegTeam[t];

      this._geoms.torsoTeam[t] = buildPlayerTorsoGeometry(hex);
      this._geoms.armTeam[t] = buildPlayerArmGeometry(hex);
      this._geoms.legTeam[t] = buildPlayerLegGeometry(hex);
      this._geoms.goalieTorsoTeam[t] = buildGoalieTorsoGeometry(hex);
      this._geoms.goalieArmTeam[t] = buildGoalieArmGeometry(hex);
      this._geoms.goalieLegTeam[t] = buildGoalieLegGeometry(hex);
      this._teamGeomHex[t] = hex;

      // Swap live rigs before disposing old geometries so there is zero flicker.
      for (const rig of this.players.values()) {
        if (rig.team === t) {
          rig.torso.geometry = this._geoms.torsoTeam[t];
          rig.leftArm.geometry = this._geoms.armTeam[t];
          rig.rightArm.geometry = this._geoms.armTeam[t];
          rig.leftLeg.geometry = this._geoms.legTeam[t];
          rig.rightLeg.geometry = this._geoms.legTeam[t];
        }
      }
      for (const g of this.goalies.values()) {
        if (g.team === t) {
          g.torso.geometry = this._geoms.goalieTorsoTeam[t];
          g.leftArm.geometry = this._geoms.goalieArmTeam[t];
          g.rightArm.geometry = this._geoms.goalieArmTeam[t];
          g.leftLeg.geometry = this._geoms.goalieLegTeam[t];
          g.rightLeg.geometry = this._geoms.goalieLegTeam[t];
        }
      }

      if (oldTorso) oldTorso.dispose();
      if (oldArm) oldArm.dispose();
      if (oldLeg) oldLeg.dispose();
      if (oldGTorso) oldGTorso.dispose();
      if (oldGArm) oldGArm.dispose();
      if (oldGLeg) oldGLeg.dispose();
    }
  }

  _createPlayerRig(id, info) {
    const team = info.team === 1 ? 1 : 0;
    const teamHex = this._teamHex(team);

    const root = new THREE.Group();
    const bodyPivot = new THREE.Group();
    root.add(bodyPivot);

    // Articulated upper body pivoted at waist (y = 1.15) for tall lanky ~2.45m Ragdoll Soccer rig!
    const spinePivot = new THREE.Group();
    spinePivot.position.set(0, 1.15, 0);
    bodyPivot.add(spinePivot);

    // 1 merged vertex-colored torso mesh (sleek athletic jersey + collar + stripe + shoulder caps + shorts waist + neck).
    const torso = new THREE.Mesh(this._geoms.torsoTeam[team], this._mats.actor);
    spinePivot.add(torso);

    // Shoulder-pivoted arms (1 merged mesh each: 0.86m slender athletic arm at (±0.35, 0.70, 0)).
    const leftArmPivot = new THREE.Group();
    leftArmPivot.position.set(-0.35, 0.70, 0);
    const leftArm = new THREE.Mesh(this._geoms.armTeam[team], this._mats.actor);
    leftArmPivot.add(leftArm);
    spinePivot.add(leftArmPivot);

    const rightArmPivot = new THREE.Group();
    rightArmPivot.position.set(0.35, 0.70, 0);
    const rightArm = new THREE.Mesh(this._geoms.armTeam[team], this._mats.actor);
    rightArmPivot.add(rightArm);
    spinePivot.add(rightArmPivot);

    // Clean athletic sculpted soccer head inside spinePivot at (0, 0.94, 0) -> top ~2.45m.
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.94, 0);
    const headMesh = new THREE.Mesh(this._geoms.head, this._mats.head);
    headGroup.add(headMesh);
    spinePivot.add(headGroup);

    // Hat mesh (swapped cleanly without allocating geometry!).
    const hatMesh = new THREE.Mesh(this._geoms.hats.traffic_cone, this._mats.hat);
    hatMesh.position.y = 0.34;
    hatMesh.visible = false;
    headGroup.add(hatMesh);

    // Hip-pivoted long athletic legs (1.15m from hip y = 1.15 down to cleat sole y = 0).
    const leftLegPivot = new THREE.Group();
    leftLegPivot.position.set(-0.18, 1.15, 0);
    const leftLeg = new THREE.Mesh(this._geoms.legTeam[team], this._mats.actor);
    leftLegPivot.add(leftLeg);
    bodyPivot.add(leftLegPivot);

    const rightLegPivot = new THREE.Group();
    rightLegPivot.position.set(0.18, 1.15, 0);
    const rightLeg = new THREE.Mesh(this._geoms.legTeam[team], this._mats.actor);
    rightLegPivot.add(rightLeg);
    bodyPivot.add(rightLegPivot);

    // Boss Mode floating golden crown (stays upright above headGroup).
    const bossCrown = new THREE.Mesh(this._geoms.hats.crown, this._mats.bossCrown);
    bossCrown.scale.set(1.32, 1.32, 1.32);
    bossCrown.position.y = 2.81;
    bossCrown.visible = false;
    root.add(bossCrown);

    // Floating name tag sprite raised cleanly above the 2.45m player.
    const nameCanvas = makeNameplateCanvas(info.name, teamHex, info.isBoss);
    const nameTex = new THREE.CanvasTexture(nameCanvas);
    nameTex.colorSpace = THREE.SRGBColorSpace;
    const nameMat = new THREE.SpriteMaterial({ map: nameTex, transparent: true, depthTest: false });
    const nameSprite = new THREE.Sprite(nameMat);
    nameSprite.scale.set(3.2, 0.8, 1);
    nameSprite.position.set(0, 2.95, 0);
    nameSprite.visible = id !== this._localPlayerId;
    root.add(nameSprite);

    // Comic taunt / blunder speech bubble sprite (hidden until event).
    const bubbleCanvas = document.createElement('canvas');
    bubbleCanvas.width = 256;
    bubbleCanvas.height = 96;
    const bubbleTex = new THREE.CanvasTexture(bubbleCanvas);
    bubbleTex.colorSpace = THREE.SRGBColorSpace;
    const bubbleMat = new THREE.SpriteMaterial({ map: bubbleTex, transparent: true, depthTest: false });
    const bubbleSprite = new THREE.Sprite(bubbleMat);
    bubbleSprite.scale.set(3.8, 1.42, 1);
    bubbleSprite.position.set(0, 3.95, 0);
    bubbleSprite.visible = false;
    root.add(bubbleSprite);

    this.group.add(root);

    const rig = {
      id,
      root,
      bodyPivot,
      spinePivot,
      torso,
      leftArmPivot,
      rightArmPivot,
      leftArm,
      rightArm,
      leftLegPivot,
      rightLegPivot,
      leftLeg,
      rightLeg,
      headGroup,
      hatMesh,
      bossCrown,
      nameCanvas,
      nameTex,
      nameMat,
      nameSprite,
      bubbleCanvas,
      bubbleTex,
      bubbleMat,
      bubbleSprite,
      // Cached visual state to avoid redundant texture redraws.
      name: info.name || 'PLAYER',
      team,
      hat: 'none',
      isBoss: Boolean(info.isBoss),
      // Animation timers & live procedural state.
      x: 0,
      y: 0,
      z: 0,
      vy: 0,
      rot: 0,
      prevRot: 0,
      rotInit: false,
      smoothRoll: 0,
      headYaw: 0,
      stridePhase: Math.random() * Math.PI * 2,
      kickAnimTimer: 0,
      kickStyle: 'power',
      headerAnimTimer: 0,
      blunderAnimTimer: 0,
      blunderType: 'whiff',
      shoveAnim: 0,
      tauntTimer: 0,
      tauntIsStomp: false,
      bubbleTimer: 0,
      state: 'NORMAL',
      prevState: 'NORMAL',
      stateTime: 0,
      stun: 0,
      fire: false,
      isRagdoll: false,
      aimYaw: 0,
      aimPitch: 0,
      curveDir: 0,
      prevTurbo: 100,
      ragdoll: new PlayerRagdoll(this._ragdollSeed++),
    };

    this._applyPlayerHat(rig, info.hat || 'none');
    return rig;
  }

  _applyPlayerHat(rig, hatId) {
    const key = hatId && this._geoms.hats[hatId] ? hatId : 'none';
    rig.hat = key;
    if (key === 'none') {
      rig.hatMesh.visible = false;
    } else {
      rig.hatMesh.geometry = this._geoms.hats[key];
      rig.hatMesh.visible = true;
    }
  }

  _refreshPlayerLook(rig, info) {
    const nextTeam = info.team === 1 ? 1 : 0;
    const nextName = info.name || rig.name || 'PLAYER';
    const nextBoss = Boolean(info.isBoss);
    const nextHat = info.hat || 'none';
    const teamHex = this._teamHex(nextTeam);

    const needsTeamSwap = nextTeam !== rig.team;
    const needsNameRedraw =
      nextName !== rig.name || nextTeam !== rig.team || nextBoss !== rig.isBoss || rig._lastTeamHex !== teamHex;

    rig.team = nextTeam;
    rig.name = nextName;
    rig.isBoss = nextBoss;
    rig._lastTeamHex = teamHex;
    if (needsTeamSwap) {
      rig.torso.geometry = this._geoms.torsoTeam[nextTeam];
      rig.leftArm.geometry = this._geoms.armTeam[nextTeam];
      rig.rightArm.geometry = this._geoms.armTeam[nextTeam];
      rig.leftLeg.geometry = this._geoms.legTeam[nextTeam];
      rig.rightLeg.geometry = this._geoms.legTeam[nextTeam];
    }
    rig.bossCrown.visible = nextBoss;
    if (nextHat !== rig.hat) {
      this._applyPlayerHat(rig, nextHat);
    }
    if (needsNameRedraw) {
      drawNameplate(rig.nameCanvas, nextName, teamHex, nextBoss);
      rig.nameTex.needsUpdate = true;
    }
  }

  _disposePlayerRig(rig) {
    this.group.remove(rig.root);
    rig.nameTex.dispose();
    rig.nameMat.dispose();
    rig.bubbleTex.dispose();
    rig.bubbleMat.dispose();
  }

  _createGoalieRig(team) {
    const t = team === 1 ? 1 : 0;

    const root = new THREE.Group();
    const bodyPivot = new THREE.Group();
    root.add(bodyPivot);

    // Per-goalie material lets RAGE mode tint the entire articulated keeper fiery crimson.
    const bodyMat = new THREE.MeshToonMaterial({
      color: 0xffffff,
      vertexColors: true,
      gradientMap: this._gradientMap,
    });

    const spinePivot = new THREE.Group();
    spinePivot.position.set(0, 1.28, 0);
    bodyPivot.add(spinePivot);

    const torso = new THREE.Mesh(this._geoms.goalieTorsoTeam[t], bodyMat);
    spinePivot.add(torso);

    const leftArmPivot = new THREE.Group();
    leftArmPivot.position.set(-0.48, 0.78, 0);
    const leftArm = new THREE.Mesh(this._geoms.goalieArmTeam[t], bodyMat);
    leftArmPivot.add(leftArm);
    spinePivot.add(leftArmPivot);

    const rightArmPivot = new THREE.Group();
    rightArmPivot.position.set(0.48, 0.78, 0);
    const rightArm = new THREE.Mesh(this._geoms.goalieArmTeam[t], bodyMat);
    rightArmPivot.add(rightArm);
    spinePivot.add(rightArmPivot);

    const head = new THREE.Mesh(this._geoms.goalieHead, this._mats.head);
    head.position.set(0, 1.04, 0);
    spinePivot.add(head);

    const leftLegPivot = new THREE.Group();
    leftLegPivot.position.set(-0.22, 1.28, 0);
    const leftLeg = new THREE.Mesh(this._geoms.goalieLegTeam[t], bodyMat);
    leftLegPivot.add(leftLeg);
    bodyPivot.add(leftLegPivot);

    const rightLegPivot = new THREE.Group();
    rightLegPivot.position.set(0.22, 1.28, 0);
    const rightLeg = new THREE.Mesh(this._geoms.goalieLegTeam[t], bodyMat);
    rightLegPivot.add(rightLeg);
    bodyPivot.add(rightLegPivot);

    // Floating stamina / KO / RAGE bar sprite raised cleanly above the 2.75m keeper.
    const barCanvas = document.createElement('canvas');
    barCanvas.width = 128;
    barCanvas.height = 36;
    drawStaminaBar(barCanvas, 1.0, false, false);
    const barTex = new THREE.CanvasTexture(barCanvas);
    barTex.colorSpace = THREE.SRGBColorSpace;
    const barMat = new THREE.SpriteMaterial({ map: barTex, transparent: true, depthTest: false });
    const barSprite = new THREE.Sprite(barMat);
    barSprite.scale.set(2.3, 0.65, 1);
    barSprite.position.set(0, 3.35, 0);
    root.add(barSprite);

    this.group.add(root);

    return {
      team: t,
      root,
      bodyPivot,
      spinePivot,
      torso,
      bodyMat,
      leftArmPivot,
      rightArmPivot,
      leftArm,
      rightArm,
      leftLegPivot,
      rightLegPivot,
      leftLeg,
      rightLeg,
      barCanvas,
      barTex,
      barMat,
      barSprite,
      x: t === 0 ? -this.pitchHalfLength + 2.0 : this.pitchHalfLength - 2.0,
      z: 0,
      prevZ: 0,
      shufflePhase: 0,
      state: 'NORMAL',
      stun: 0,
      stamina: this.goalieMaxStamina,
      spinAngle: 0,
      diveAnim: 0,
      _lastBarSig: '',
    };
  }

  _disposeGoalieRig(rig) {
    this.group.remove(rig.root);
    rig.bodyMat.dispose();
    rig.barTex.dispose();
    rig.barMat.dispose();
  }

  applyRoomState(roomState) {
    if (!roomState || typeof roomState !== 'object') return;

    const cfg = roomState.config;
    if (cfg && typeof cfg === 'object') {
      if (cfg.style) {
        if (typeof cfg.style.teamRedHex === 'string' && cfg.style.teamRedHex) {
          this.teamRedHex = cfg.style.teamRedHex;
        }
        if (typeof cfg.style.teamBlueHex === 'string' && cfg.style.teamBlueHex) {
          this.teamBlueHex = cfg.style.teamBlueHex;
        }
      }
      if (cfg.mutator && Number.isFinite(cfg.mutator.headScale) && cfg.mutator.headScale > 0) {
        this.headScale = cfg.mutator.headScale;
      }
      if (cfg.bossMode && Number.isFinite(cfg.bossMode.scale) && cfg.bossMode.scale > 0) {
        this.bossScale = cfg.bossMode.scale;
      }
      if (cfg.pitch && Number.isFinite(cfg.pitch.halfLength) && cfg.pitch.halfLength > 0) {
        this.pitchHalfLength = cfg.pitch.halfLength;
      }
      if (cfg.pitch && Number.isFinite(cfg.pitch.halfWidth) && cfg.pitch.halfWidth > 0) {
        this.pitchHalfWidth = cfg.pitch.halfWidth;
      }
      if (cfg.pitch && Number.isFinite(cfg.pitch.cornerBevel) && cfg.pitch.cornerBevel >= 0) {
        this.pitchCornerBevel = cfg.pitch.cornerBevel;
      }
      if (cfg.pitch && Number.isFinite(cfg.pitch.goalHalfWidth) && cfg.pitch.goalHalfWidth > 0) {
        this.goalHalfWidth = cfg.pitch.goalHalfWidth;
      }
      if (cfg.pitch && Number.isFinite(cfg.pitch.goalHeight) && cfg.pitch.goalHeight > 0) {
        this.goalHeight = cfg.pitch.goalHeight;
      }
      if (cfg.dribbleAndShot) {
        const ds = cfg.dribbleAndShot;
        if (Number.isFinite(ds.ballRadius) && ds.ballRadius > 0) {
          this.defaultBallRadius = ds.ballRadius;
        }
        if (Number.isFinite(ds.ballGravity) && ds.ballGravity > 0) {
          this.ballGravity = ds.ballGravity;
        }
        if (Number.isFinite(ds.minShotSpeed) && ds.minShotSpeed > 0) {
          this.minShotSpeed = ds.minShotSpeed;
        }
        if (Number.isFinite(ds.maxShotSpeed) && ds.maxShotSpeed > 0) {
          this.maxShotSpeed = ds.maxShotSpeed;
        }
        if (Number.isFinite(ds.megaShotSpeed) && ds.megaShotSpeed > 0) {
          this.megaShotSpeed = ds.megaShotSpeed;
        }
        if (Number.isFinite(ds.shotChargeTimeSec) && ds.shotChargeTimeSec > 0.1) {
          this.shotChargeTimeSec = ds.shotChargeTimeSec;
        }
        if (Number.isFinite(ds.curlerSpin)) this.curlerSpin = ds.curlerSpin;
        if (Number.isFinite(ds.trivelaSpin)) this.trivelaSpin = ds.trivelaSpin;
        if (Number.isFinite(ds.curveSpinStrength)) this.curveSpinStrength = ds.curveSpinStrength;
        if (Number.isFinite(ds.chipArcVel)) this.chipArcVel = ds.chipArcVel;
        if (Number.isFinite(ds.lobSpeedMult) && ds.lobSpeedMult > 0) this.lobSpeedMult = ds.lobSpeedMult;
        if (Number.isFinite(ds.lobMinUpVel) && ds.lobMinUpVel > 0) this.lobMinUpVel = ds.lobMinUpVel;
        if (Number.isFinite(ds.goalAimSweepSpeed)) this.goalAimSweepSpeed = ds.goalAimSweepSpeed;
      }
      if (cfg.goalie && Number.isFinite(cfg.goalie.maxStamina) && cfg.goalie.maxStamina > 0) {
        this.goalieMaxStamina = cfg.goalie.maxStamina;
      }
      if (cfg.player && Number.isFinite(cfg.player.runSpeed) && cfg.player.runSpeed > 0) {
        this.runSpeed = cfg.player.runSpeed;
      }
      if (cfg.player && Number.isFinite(cfg.player.gravity) && cfg.player.gravity > 0) {
        this.playerGravity = cfg.player.gravity;
      }
      if (cfg.player && Number.isFinite(cfg.player.ragdollBounce) && cfg.player.ragdollBounce >= 0) {
        this.ragdollBounce = cfg.player.ragdollBounce;
      }
    }

    // Sync active map pitch bounds, physics multipliers & obstacles (overrides config.pitch).
    const activeMap = roomState.map;
    if (activeMap && typeof activeMap === 'object') {
      const mp = activeMap.pitch;
      if (mp && typeof mp === 'object') {
        if (Number.isFinite(mp.halfLength) && mp.halfLength > 0) this.pitchHalfLength = mp.halfLength;
        if (Number.isFinite(mp.halfWidth) && mp.halfWidth > 0) this.pitchHalfWidth = mp.halfWidth;
        if (Number.isFinite(mp.cornerBevel) && mp.cornerBevel >= 0) this.pitchCornerBevel = mp.cornerBevel;
        if (Number.isFinite(mp.goalHalfWidth) && mp.goalHalfWidth > 0) this.goalHalfWidth = mp.goalHalfWidth;
        if (Number.isFinite(mp.goalHeight) && mp.goalHeight > 0) this.goalHeight = mp.goalHeight;
        if (Number.isFinite(mp.wallHeight) && mp.wallHeight > 0) this.pitchWallHeight = mp.wallHeight;
      }
      if (activeMap.physics && Number.isFinite(activeMap.physics.gravityMult) && activeMap.physics.gravityMult > 0) {
        this.mapGravityMult = activeMap.physics.gravityMult;
      } else {
        this.mapGravityMult = 1.0;
      }
      this.mapObstacles = Array.isArray(activeMap.obstacles) ? activeMap.obstacles : [];
    } else {
      this.mapGravityMult = 1.0;
      this.mapObstacles = [];
    }

    this._ragdollBounds.halfLength = this.pitchHalfLength;
    this._ragdollBounds.halfWidth = this.pitchHalfWidth;
    this._ragdollBounds.cornerBevel = this.pitchCornerBevel;
    this._ragdollBounds.wallHeight = this.pitchWallHeight;

    const activeIds = new Set();
    const list = Array.isArray(roomState.players) ? roomState.players : [];
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      if (!p || !p.id) continue;
      activeIds.add(p.id);
      this.roster.set(p.id, {
        id: p.id,
        name: p.name || 'PLAYER',
        team: p.team === 1 ? 1 : 0,
        hat: p.hat || 'none',
        isBoss: Boolean(p.isBoss),
      });
      let rig = this.players.get(p.id);
      if (!rig) {
        rig = this._createPlayerRig(p.id, this.roster.get(p.id));
        this.players.set(p.id, rig);
      } else {
        this._refreshPlayerLook(rig, this.roster.get(p.id));
      }
    }

    // Remove departed players cleanly.
    for (const [id, rig] of this.players.entries()) {
      if (!activeIds.has(id)) {
        this._disposePlayerRig(rig);
        this.players.delete(id);
        this.roster.delete(id);
      }
    }

    // Rebuild cached vertex-colored team geometries if room colors changed.
    this._rebuildTeamGeometries();

    // Refresh goalie material tint if not raging.
    for (const rig of this.goalies.values()) {
      if (rig.state !== 'RAGE') {
        rig.bodyMat.color.setHex(0xffffff);
      }
    }
  }

  _spawnParticle(x, y, z, vx, vy, vz, size, life, gravity, drag, colorHex, kind = 0) {
    const i = this._pCursor;
    this._pCursor = (this._pCursor + 1) % MAX_PARTICLES;

    this._pActive[i] = 1;
    this._px[i] = x;
    this._py[i] = y;
    this._pz[i] = z;
    this._pvx[i] = vx;
    this._pvy[i] = vy;
    this._pvz[i] = vz;
    this._prx[i] = Math.random() * Math.PI * 2;
    this._pry[i] = Math.random() * Math.PI * 2;
    this._prz[i] = Math.random() * Math.PI * 2;
    this._pvrx[i] = (Math.random() - 0.5) * (kind === 1 ? 11 : 6);
    this._pvry[i] = (Math.random() - 0.5) * (kind === 1 ? 11 : 6);
    this._pvrz[i] = (Math.random() - 0.5) * (kind === 1 ? 11 : 6);
    this._psize[i] = size;
    this._plife[i] = life;
    this._pmaxLife[i] = life;
    this._pgrav[i] = gravity;
    this._pdrag[i] = drag;
    this._pkind[i] = kind;

    this._tmpColor.set(colorHex);
    this._particlesMesh.setColorAt(i, this._tmpColor);
    if (this._particlesMesh.instanceColor) {
      this._particlesMesh.instanceColor.needsUpdate = true;
    }
  }

  _emitBurst(x, y, z, count, speedMin, speedMax, colors, size, life, gravity = 16, upward = 4, kind = 0) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = speedMin + Math.random() * (speedMax - speedMin);
      const col = colors[i % colors.length];
      this._spawnParticle(
        x + (Math.random() - 0.5) * 0.4,
        y + (Math.random() - 0.5) * 0.3,
        z + (Math.random() - 0.5) * 0.4,
        Math.cos(a) * spd,
        upward * (0.4 + Math.random() * 0.9),
        Math.sin(a) * spd,
        size * (0.75 + Math.random() * 0.65),
        life * (0.7 + Math.random() * 0.5),
        gravity,
        kind === 1 ? 0.96 : 0.92,
        col,
        kind
      );
    }
  }

  _spawnShockwave(x, z, colorHex, maxScale = 7.5, duration = 0.42, opts = null) {
    let slot = this._shockwaves[0];
    for (let i = 0; i < this._shockwaves.length; i++) {
      if (this._shockwaves[i].life <= 0 && this._shockwaves[i].delay <= 0) {
        slot = this._shockwaves[i];
        break;
      }
    }
    const y = opts && Number.isFinite(opts.y) ? opts.y : 0.1;
    const delay = opts && Number.isFinite(opts.delay) && opts.delay > 0 ? opts.delay : 0;
    const startScale = opts && Number.isFinite(opts.startScale) ? opts.startScale : 0.5;
    const opacity = opts && Number.isFinite(opts.opacity) ? opts.opacity : 0.9;
    const flat = opts && opts.flat === false ? false : true;

    slot.mesh.position.set(x, y, z);
    if (!flat && opts && (Math.abs(opts.dirX || 0) > 0.01 || Math.abs(opts.dirY || 0) > 0.01 || Math.abs(opts.dirZ || 0) > 0.01)) {
      slot.mesh.lookAt(x + (opts.dirX || 0), y + (opts.dirY || 0), z + (opts.dirZ || 0));
    } else {
      slot.mesh.rotation.set(-Math.PI / 2, 0, 0);
    }
    slot.mesh.scale.set(startScale, startScale, startScale);
    slot.mat.color.set(colorHex);
    slot.mat.opacity = delay > 0 ? 0 : opacity;
    slot.mesh.visible = delay <= 0;
    slot.startScale = startScale;
    slot.maxScale = maxScale;
    slot.maxLife = duration;
    slot.life = duration;
    slot.delay = delay;
    slot.baseOpacity = opacity;
  }

  setLocalChargePreview(preview) {
    if (!preview || typeof preview !== 'object') return;
    const active = typeof preview.active === 'boolean'
      ? preview.active
      : Boolean(preview.shootHeld);
    const chargeTime = Number.isFinite(preview.chargeTime) ? preview.chargeTime : 0;
    const rawType = typeof preview.shotType === 'string' && SHOT_META[preview.shotType] ? preview.shotType : 'power';
    const isLob = typeof preview.isLob === 'boolean'
      ? preview.isLob
      : (rawType === 'lob' || rawType === 'chip');
    const shotType = isLob && rawType === 'power' ? 'lob' : rawType;
    const aimYaw = Number.isFinite(preview.aimYaw) ? preview.aimYaw : null;
    const aimPitch = Number.isFinite(preview.aimPitch) ? Math.max(-0.35, Math.min(0.55, preview.aimPitch)) : 0;
    const curveDir = Number.isFinite(preview.curveDir)
      ? Math.max(-5, Math.min(5, Math.round(preview.curveDir)))
      : 0;
    const canKick = typeof preview.canKick === 'boolean' ? preview.canKick : null;
    const superMeter = Number.isFinite(preview.superMeter) ? preview.superMeter : null;
    const aimZ = Number.isFinite(preview.aimZ) ? preview.aimZ : 0;

    if (this._prevLocalShootHeld && !active) {
      const localRig = this._localPlayerId ? this.players.get(this._localPlayerId) : null;
      this._lastLocalRelease = {
        time: this._time,
        shotType: this._localPreview.shotType || 'power',
        ratio: Math.min(1, this._localPreview.chargeTime / Math.max(0.1, this.shotChargeTimeSec)),
        x: localRig ? localRig.x : this._ballPos.x,
        z: localRig ? localRig.z : this._ballPos.z,
      };
    }
    this._prevLocalShootHeld = active;

    this._localPreview.active = active;
    this._localPreview.shootHeld = active;
    this._localPreview.chargeTime = chargeTime;
    this._localPreview.shotType = shotType;
    this._localPreview.aimYaw = aimYaw;
    this._localPreview.aimPitch = aimPitch;
    this._localPreview.curveDir = curveDir;
    this._localPreview.isLob = isLob;
    this._localPreview.canKick = canKick;
    this._localPreview.superMeter = superMeter;
    this._localPreview.aimZ = aimZ;
  }

  _resolveActorPos(id) {
    if (!id) return null;
    const p = this.players.get(id);
    if (!p) return null;
    return { x: p.x, z: p.z };
  }

  handleEvent(ev) {
    if (!ev || typeof ev !== 'object') return;
    const type = ev.event;
    if (!type) return;

    switch (type) {
      case 'shove_hit': {
        const attacker = this.players.get(ev.attackerId);
        const victim = this.players.get(ev.victimId);
        if (attacker) attacker.shoveAnim = 0.26;
        if (victim && victim.ragdoll) {
          let dirX = attacker ? Math.sin(attacker.rot || 0) : 0;
          let dirZ = attacker ? Math.cos(attacker.rot || 0) : 1;
          if (attacker) {
            const dx = victim.x - attacker.x;
            const dz = victim.z - attacker.z;
            const d = Math.hypot(dx, dz);
            if (d > 0.15) {
              dirX = dx / d;
              dirZ = dz / d;
            }
          }
          victim.ragdoll.applyImpulse(dirX * 14.0, 12.0, dirZ * 14.0, 16.0, -1);
        }
        const pos =
          Number.isFinite(ev.x) && Number.isFinite(ev.z) && (ev.x !== 0 || ev.z !== 0)
            ? { x: ev.x, z: ev.z }
            : this._resolveActorPos(ev.victimId) || this._resolveActorPos(ev.attackerId);
        if (pos) {
          this._emitBurst(pos.x, 1.0, pos.z, 18, 4, 13, ['#ffe600', '#ff7a18', '#ffffff'], 0.28, 0.36, 14, 5, 0);
          this._spawnShockwave(pos.x, pos.z, '#ffe600', 4.2, 0.26);
        }
        break;
      }
      case 'ragdoll': {
        const targetId = ev.playerId || ev.victimId;
        const rig = this.players.get(targetId);
        const pos =
          Number.isFinite(ev.x) && Number.isFinite(ev.z) && (ev.x !== 0 || ev.z !== 0)
            ? { x: ev.x, z: ev.z }
            : this._resolveActorPos(targetId);
        const py = Number.isFinite(ev.y) && ev.y > 0 ? ev.y : (rig ? Math.max(0.35, rig.y + 0.35) : 0.45);
        if (pos) {
          this._emitBurst(
            pos.x,
            py,
            pos.z,
            16,
            2.5,
            8.5,
            ['#c8b58a', '#e5e7eb', '#9eb878', '#ffe600'],
            0.34,
            0.52,
            5.0,
            3.6,
            2
          );
          this._spawnShockwave(pos.x, pos.z, '#f8fafc', 3.8, 0.28);
        }
        if (rig && rig.ragdoll) {
          const impRot = rig.rot || 0;
          rig.ragdoll.applyImpulse(
            Math.sin(impRot) * 12.5,
            12.0,
            Math.cos(impRot) * 12.5,
            17.5,
            -1
          );
        }
        break;
      }
      case 'header': {
        const rig = this.players.get(ev.playerId);
        const pos =
          Number.isFinite(ev.x) && Number.isFinite(ev.z) && (ev.x !== 0 || ev.z !== 0)
            ? { x: ev.x, z: ev.z }
            : this._resolveActorPos(ev.playerId);
        const hy = Number.isFinite(ev.y) && ev.y > 0.2 ? ev.y : (rig ? Math.max(2.4, rig.y + 2.25) : 2.4);
        if (pos) {
          this._emitBurst(
            pos.x,
            hy,
            pos.z,
            24,
            4.5,
            15.0,
            ['#ffffff', '#fff3b0', '#ffe600', '#38e8ff'],
            0.24,
            0.38,
            9.0,
            6.0,
            0
          );
          this._spawnShockwave(pos.x, pos.z, '#ffe600', 4.4, 0.28, {
            y: hy,
            startScale: 0.4,
            opacity: 0.92,
          });
        }
        if (rig) {
          rig.headerAnimTimer = 0.28;
          if (rig.ragdoll) {
            rig.ragdoll.applyImpulse(0, -1.5, 4.5, 0, 2);
          }
        }
        break;
      }
      case 'dive_whiff': {
        const pos = this._resolveActorPos(ev.playerId);
        if (pos) {
          this._emitBurst(pos.x, 0.22, pos.z, 16, 2, 7, ['#c8b58a', '#9eb878', '#e5e7eb'], 0.36, 0.48, 3, 2.6, 2);
        }
        break;
      }
      case 'juke': {
        const rig = this.players.get(ev.playerId);
        const pos =
          Number.isFinite(ev.x) && Number.isFinite(ev.z) && (ev.x !== 0 || ev.z !== 0)
            ? { x: ev.x, z: ev.z }
            : this._resolveActorPos(ev.playerId);
        if (pos) {
          const rot = rig ? rig.rot : 0;
          const backX = -Math.sin(rot);
          const backZ = -Math.cos(rot);
          const sideX = Math.cos(rot);
          const sideZ = -Math.sin(rot);
          const jukeColors = ['#ffffff', '#00e5ff', '#67e8f9'];
          for (let i = 0; i < 12; i++) {
            const spd = 5.0 + Math.random() * 7.5;
            const spread = (Math.random() - 0.5) * 1.25;
            const dx = backX + sideX * spread;
            const dz = backZ + sideZ * spread;
            const len = Math.max(0.01, Math.hypot(dx, dz));
            this._spawnParticle(
              pos.x + (Math.random() - 0.5) * 0.35,
              0.24 + Math.random() * 0.28,
              pos.z + (Math.random() - 0.5) * 0.35,
              (dx / len) * spd,
              1.6 + Math.random() * 3.0,
              (dz / len) * spd,
              0.22 + Math.random() * 0.08,
              0.28 + Math.random() * 0.14,
              9,
              0.91,
              jukeColors[i % jukeColors.length],
              0
            );
          }
        }
        break;
      }
      case 'ankle_breaker': {
        const attacker = this.players.get(ev.attackerId);
        if (attacker) {
          attacker.bubbleTimer = 1.5;
          drawSpeechBubble(attacker.bubbleCanvas, 'ANKLES!', true);
          attacker.bubbleTex.needsUpdate = true;
          attacker.bubbleSprite.visible = true;
        }
        const pos =
          Number.isFinite(ev.x) && Number.isFinite(ev.z) && (ev.x !== 0 || ev.z !== 0)
            ? { x: ev.x, z: ev.z }
            : this._resolveActorPos(ev.victimId) || this._resolveActorPos(ev.attackerId);
        if (pos) {
          this._emitBurst(
            pos.x,
            0.95,
            pos.z,
            24,
            5,
            17,
            ['#ffe600', '#ff2bd6', '#00e5ff', '#ffffff'],
            0.3,
            0.48,
            12,
            7.2,
            0
          );
          this._spawnShockwave(pos.x, pos.z, '#ffe600', 6.4, 0.42);
        }
        break;
      }
      case 'rainbow_flick': {
        const rig = this.players.get(ev.playerId);
        const pos =
          Number.isFinite(ev.x) && Number.isFinite(ev.z) && (ev.x !== 0 || ev.z !== 0)
            ? { x: ev.x, z: ev.z }
            : this._resolveActorPos(ev.playerId);
        if (pos) {
          const rot = rig ? rig.rot : 0;
          const dirX = Math.sin(rot);
          const dirZ = Math.cos(rot);
          const sideX = Math.cos(rot);
          const sideZ = -Math.sin(rot);
          for (let i = 0; i < 18; i++) {
            const frac = i / 17;
            const arcAngle = frac * Math.PI;
            const spreadBack = (0.5 - frac) * 1.4;
            const arcLift = Math.sin(arcAngle) * 1.5;
            const jitterSide = (Math.random() - 0.5) * 0.55;
            this._spawnParticle(
              pos.x + dirX * spreadBack + sideX * jitterSide,
              0.6 + arcLift,
              pos.z + dirZ * spreadBack + sideZ * jitterSide,
              dirX * (2.5 + frac * 5.0) + sideX * (Math.random() - 0.5) * 2.2,
              4.2 + Math.sin(arcAngle) * 5.5 + Math.random() * 1.2,
              dirZ * (2.5 + frac * 5.0) + sideZ * (Math.random() - 0.5) * 2.2,
              0.24 + Math.random() * 0.08,
              0.48 + Math.random() * 0.22,
              11,
              0.94,
              RAINBOW_COLORS[i % RAINBOW_COLORS.length],
              0
            );
          }
        }
        break;
      }
      case 'slide_tackle': {
        const pos =
          Number.isFinite(ev.x) && Number.isFinite(ev.z) && (ev.x !== 0 || ev.z !== 0)
            ? { x: ev.x, z: ev.z }
            : this._resolveActorPos(ev.playerId);
        if (pos) {
          this._emitBurst(
            pos.x,
            0.22,
            pos.z,
            14,
            3.5,
            10.5,
            ['#4d9e38', '#86b569', '#c8b58a', '#ffffff'],
            0.26,
            0.38,
            13,
            4.2,
            0
          );
        }
        break;
      }
      case 'clutch_block': {
        const pos =
          Number.isFinite(ev.x) && Number.isFinite(ev.z) && (ev.x !== 0 || ev.z !== 0)
            ? { x: ev.x, z: ev.z }
            : this._resolveActorPos(ev.playerId);
        if (pos) {
          this._emitBurst(
            pos.x,
            1.0,
            pos.z,
            20,
            5.5,
            16,
            ['#ffffff', '#00e5ff', '#67e8f9', '#ffe600'],
            0.3,
            0.4,
            11,
            6.2,
            0
          );
          this._spawnShockwave(pos.x, pos.z, '#00e5ff', 5.8, 0.36);
        }
        break;
      }
      case 'intercept': {
        const pos =
          Number.isFinite(ev.x) && Number.isFinite(ev.z) && (ev.x !== 0 || ev.z !== 0)
            ? { x: ev.x, z: ev.z }
            : this._resolveActorPos(ev.playerId) || this._resolveActorPos(ev.victimId);
        if (pos) {
          this._emitBurst(
            pos.x,
            0.9,
            pos.z,
            18,
            4.5,
            14,
            ['#00b4ff', '#00e5ff', '#ffe600', '#ffffff'],
            0.28,
            0.38,
            10,
            5.8,
            0
          );
          this._spawnShockwave(pos.x, pos.z, '#00e5ff', 5.0, 0.34);
        }
        break;
      }
      case 'bowling_strike': {
        const pos =
          this._resolveActorPos(ev.victimId) ||
          (Number.isFinite(ev.x) && Number.isFinite(ev.z) ? { x: ev.x, z: ev.z } : null);
        if (pos) {
          this._emitBurst(pos.x, 1.1, pos.z, 26, 6, 18, ['#38e8ff', '#ffe600', '#ffffff', '#ff3b30'], 0.32, 0.48, 12, 7, 0);
          this._spawnShockwave(pos.x, pos.z, '#38e8ff', 6.0, 0.36);
        }
        break;
      }
      case 'late_hit': {
        const attacker = this.players.get(ev.attackerId);
        if (attacker) attacker.shoveAnim = 0.28;
        const pos = this._resolveActorPos(ev.victimId) || this._resolveActorPos(ev.attackerId);
        if (pos) {
          this._emitBurst(pos.x, 1.05, pos.z, 24, 5, 16, ['#ff3b30', '#ffe600', '#ffffff'], 0.32, 0.45, 13, 6.5, 0);
          this._spawnShockwave(pos.x, pos.z, '#ff3b30', 5.2, 0.34);
        }
        break;
      }
      case 'goalie_blasted': {
        const attacker = this.players.get(ev.attackerId);
        if (attacker) attacker.shoveAnim = 0.26;
        const hasTeam = ev.team !== undefined && ev.team !== null;
        const g = hasTeam ? this.goalies.get(ev.team) : null;
        const gx = g ? g.x : hasTeam && ev.team === 0 ? -this.pitchHalfLength + 1.5 : this.pitchHalfLength - 1.5;
        const gz = g ? g.z : 0;
        const tColor = hasTeam ? this._teamHex(ev.team) : '#ff3b30';
        this._emitBurst(gx, 1.2, gz, 34, 6, 20, [tColor, '#ffe600', '#ffffff', '#ff7a18'], 0.36, 0.62, 16, 8, 0);
        this._spawnShockwave(gx, gz, '#ffe600', 7.2, 0.42);
        break;
      }
      case 'keeper_revenge': {
        const hasTeam = ev.team !== undefined && ev.team !== null;
        const g = hasTeam ? this.goalies.get(ev.team) : null;
        const gx = g ? g.x : hasTeam && ev.team === 0 ? -this.pitchHalfLength + 1.5 : this.pitchHalfLength - 1.5;
        const gz = g ? g.z : 0;
        const victim = this.players.get(ev.victimId);
        if (victim && victim.ragdoll) {
          const dx = victim.x - gx;
          const dz = victim.z - gz;
          const d = Math.hypot(dx, dz);
          const dirX = d > 0.15 ? dx / d : (hasTeam && ev.team === 1 ? -1 : 1);
          const dirZ = d > 0.15 ? dz / d : 0;
          victim.ragdoll.applyImpulse(dirX * 19.0, 15.0, dirZ * 19.0, 20.0, -1);
        }
        this._emitBurst(gx, 1.1, gz, 36, 7, 22, ['#ff1e1e', '#ff7a18', '#ffd60a', '#ffffff'], 0.38, 0.56, 8, 6.5, 2);
        this._spawnShockwave(gx, gz, '#ff1e1e', 8.5, 0.46);
        break;
      }
      case 'on_fire': {
        const pos = this._resolveActorPos(ev.playerId);
        if (pos) {
          this._emitBurst(pos.x, 0.8, pos.z, 30, 3, 10, ['#ff4500', '#ff8c00', '#ffd60a', '#fff5b8'], 0.34, 0.58, -4, 9.5, 0);
          this._spawnShockwave(pos.x, pos.z, '#ff6b00', 5.8, 0.38);
        }
        break;
      }
      case 'mega_shot': {
        const kicker = this.players.get(ev.playerId);
        if (kicker) {
          kicker.kickAnimTimer = 0.3;
          kicker.kickStyle = 'power';
        }
        const bx = this._ballPos.x;
        const by = Math.max(0.8, this._ballPos.y);
        const bz = this._ballPos.z;
        this._emitBurst(bx, by, bz, 36, 6, 22, ['#fff8b8', '#ffe600', '#ff6b00', '#38e8ff'], 0.34, 0.5, 6, 6, 0);
        this._spawnShockwave(bx, bz, '#ffe600', 8.2, 0.42);
        break;
      }
      case 'perfect_shot': {
        const kicker = this.players.get(ev.playerId);
        if (kicker) {
          kicker.kickAnimTimer = 0.3;
          kicker.kickStyle = ev.shotType || 'power';
        }
        const actorPos = this._resolveActorPos(ev.playerId);
        const px = Number.isFinite(ev.x) && (ev.x !== 0 || ev.z !== 0) ? ev.x : (actorPos?.x ?? this._ballPos.x);
        const pz = Number.isFinite(ev.z) && (ev.x !== 0 || ev.z !== 0) ? ev.z : (actorPos?.z ?? this._ballPos.z);
        this._emitBurst(px, 0.45, pz, 16, 3, 11, ['#ffd60a', '#ffffff'], 0.24, 0.36, 8, 5.5, 0);
        break;
      }
      case 'pass': {
        const passer = this.players.get(ev.playerId);
        if (passer) {
          passer.kickAnimTimer = 0.3;
          passer.kickStyle = 'pass';
        }
        break;
      }
      case 'shot_blunder': {
        const kicker = this.players.get(ev.playerId);
        if (kicker) {
          kicker.kickAnimTimer = 0.3;
          kicker.kickStyle = ev.shotType || 'power';
        }
        break;
      }
      case 'kick': {
        const st = ev.shotType || 'power';
        const kicker = this.players.get(ev.playerId);
        if (kicker) {
          kicker.kickAnimTimer = 0.3;
          kicker.kickStyle = st;
        }
        const meta = getShotMeta(st);
        const kx = Number.isFinite(ev.x) && (ev.x !== 0 || ev.z !== 0) ? ev.x : this._ballPos.x;
        const kz = Number.isFinite(ev.z) && (ev.x !== 0 || ev.z !== 0) ? ev.z : this._ballPos.z;
        if (st !== 'power') {
          this._emitBurst(kx, 0.55, kz, 10, 3, 10, [meta.color, meta.altColor, '#ffffff'], 0.22, 0.3, 6, 4.2, 0);
        }
        break;
      }
      case 'goalie_save': {
        const hasTeam = ev.team !== undefined && ev.team !== null;
        const g = hasTeam ? this.goalies.get(ev.team) : null;
        const gx = Number.isFinite(ev.x) && (ev.x !== 0 || ev.z !== 0)
          ? ev.x
          : (g ? g.x : (hasTeam && ev.team === 0 ? -this.pitchHalfLength + 1.5 : this.pitchHalfLength - 1.5));
        const gz = Number.isFinite(ev.z) && (ev.x !== 0 || ev.z !== 0) ? ev.z : (g ? g.z : 0);
        this._emitBurst(gx, 1.25, gz, 26, 5, 17, ['#ffffff', '#ffe600', '#e0f2fe', '#94a3b8'], 0.3, 0.42, 12, 6.5, 0);
        this._spawnShockwave(gx, gz, '#ffffff', 5.2, 0.32);
        break;
      }
      case 'taunt': {
        const rig = this.players.get(ev.playerId);
        if (rig) {
          rig.tauntTimer = 0.5;
          rig.tauntIsStomp = Boolean(ev.isStomp);
          rig.bubbleTimer = 1.5;
          drawSpeechBubble(rig.bubbleCanvas, ev.phrase || (ev.isStomp ? 'STAY DOWN!' : 'COOKED!'), rig.tauntIsStomp);
          rig.bubbleTex.needsUpdate = true;
          rig.bubbleSprite.visible = true;
          this._emitBurst(
            rig.x,
            1.6,
            rig.z,
            12,
            2,
            7,
            rig.tauntIsStomp ? ['#ffe600', '#ff3b30', '#ffffff'] : [this._teamHex(rig.team), '#ffe600', '#ffffff'],
            0.22,
            0.42,
            8,
            5,
            0
          );
        }
        break;
      }
      case 'post_hit': {
        const defaultX = ev.team === 0 ? -this.pitchHalfLength : (ev.team === 1 ? this.pitchHalfLength : 0);
        const px = Number.isFinite(ev.x) ? ev.x : defaultX;
        const pz = Number.isFinite(ev.z) ? ev.z : 0;
        const py = Number.isFinite(ev.y) && ev.y > 0.2 ? ev.y : 1.5;
        const outDirX = px >= 0 ? -1 : 1;
        const sparkColors = ['#ffffff', '#fff3b0', '#ffd60a', '#ffaa00'];
        // Directional shower of 22 bright white-gold welding sparks rebounding off the iron post.
        for (let i = 0; i < 22; i++) {
          const spreadZ = (Math.random() - 0.5) * 1.9;
          const speed = 7 + Math.random() * 15;
          const dx = outDirX * (0.45 + Math.random() * 0.75);
          const len = Math.max(0.01, Math.hypot(dx, spreadZ));
          this._spawnParticle(
            px + (Math.random() - 0.5) * 0.2,
            py + (Math.random() - 0.5) * 0.25,
            pz + (Math.random() - 0.5) * 0.2,
            (dx / len) * speed,
            3.0 + Math.random() * 8.5,
            (spreadZ / len) * speed,
            0.18 + Math.random() * 0.1,
            0.3 + Math.random() * 0.22,
            18,
            0.93,
            sparkColors[i % sparkColors.length],
            0
          );
        }
        // Quick crisp white shockwave ring right at the post impact.
        this._spawnShockwave(px, pz, '#ffffff', 3.6, 0.24, {
          y: py,
          startScale: 0.35,
          opacity: 0.95,
          flat: false,
          dirX: outDirX,
          dirY: 0.55,
          dirZ: 0.35,
        });
        break;
      }
      case 'goal_scored': {
        const hasTeam = ev.team !== undefined && ev.team !== null;
        // Team 0 (Red) attacks +X (Blue's net); Team 1 (Blue) attacks -X (Red's net).
        const defaultX = hasTeam ? (ev.team === 0 ? this.pitchHalfLength : -this.pitchHalfLength) : 0;
        const gx = Number.isFinite(ev.x) && Math.abs(ev.x) > 1 ? ev.x : defaultX;
        const gz = Number.isFinite(ev.z) ? ev.z : 0;
        const teamHex = hasTeam ? this._teamHex(ev.team) : '#ffe600';
        const isBigGoal = !ev.isOwnGoal && (ev.isBanger || ev.isMega);

        // Goal shockwave blasts nearby players into dramatic tumbling ragdolls!
        let shockIdx = 0;
        for (const rig of this.players.values()) {
          if (!rig.ragdoll) continue;
          const dx = rig.x - gx;
          const dz = rig.z - gz;
          const d = Math.hypot(dx, dz);
          if (d < 45.0) {
            const falloff = Math.max(0.28, 1.0 - d / 48.0);
            const dirX = d > 0.2 ? dx / d : (gx >= 0 ? -1 : 1);
            const dirZ = d > 0.2 ? dz / d : 0;
            const hPow = (isBigGoal ? 22.0 : 16.0) * falloff;
            const vPow = (isBigGoal ? 16.0 : 11.5) * falloff;
            const spinDir = shockIdx % 2 === 0 ? 1 : -1;
            rig.ragdoll.applyImpulse(dirX * hPow, vPow, dirZ * hPow, spinDir * 18.0 * falloff, -1);
          }
          shockIdx++;
        }

        if (isBigGoal) {
          const bangerConfetti = [
            teamHex,
            '#ffe600',
            '#00ff66',
            '#00f5ff',
            '#ff2bd6',
            '#ffffff',
            '#ff7a18',
          ];
          // 160 neon/gold/team confetti cubes erupting from the net mouth!
          this._emitBurst(gx, 1.8, gz, 160, 6, 28, bangerConfetti, 0.36, 2.55, 10.5, 18.0, 1);

          // 24 high-flying gold/cyan/magenta firework embers arcing across the stadium!
          const fwColors = ['#ffe600', '#00f5ff', '#ff2bd6', '#ffffff'];
          const inwardDir = gx >= 0 ? -1 : 1;
          for (let i = 0; i < 24; i++) {
            const fanX = inwardDir * (4.0 + Math.random() * 12.5);
            const fanZ = (Math.random() - 0.5) * 20.0;
            const vy = 14.0 + Math.random() * 8.0; // vy = 14..22
            this._spawnParticle(
              gx + (Math.random() - 0.5) * 0.6,
              1.6 + Math.random() * 0.6,
              gz + (Math.random() - 0.5) * 1.4,
              fanX,
              vy,
              fanZ,
              0.44 + Math.random() * 0.16,
              1.5 + Math.random() * 0.65,
              13.5,
              0.97,
              fwColors[i % fwColors.length],
              3
            );
          }

          // Punchy white-gold net flash sparks.
          this._emitBurst(gx, 1.35, gz, 24, 9, 30, ['#ffffff', '#ffe600', '#00ff66'], 0.42, 0.52, 4, 9.0, 0);

          // 3 staggered expanding shockwave rings (giant neon gold, team color, crisp white).
          this._spawnShockwave(gx, gz, '#ffe600', 18.5, 0.72, { delay: 0.0, opacity: 0.96 });
          this._spawnShockwave(gx, gz, teamHex, 16.5, 0.68, { delay: 0.11, opacity: 0.92 });
          this._spawnShockwave(gx, gz, '#ffffff', 21.0, 0.8, { delay: 0.22, opacity: 0.9 });
        } else {
          this._emitBurst(gx, 1.8, gz, 75, 5, 22, CONFETTI_COLORS, 0.34, 2.0, 11.5, 15.5, 1);
          this._emitBurst(gx, 1.3, gz, 20, 7, 24, ['#ffffff', '#ffe600', '#ff6b00'], 0.38, 0.48, 4, 7.5, 0);
          this._spawnShockwave(gx, gz, teamHex, 13.5, 0.62);
        }
        break;
      }
      default:
        break;
    }
  }

  update(dt, state, localPlayerId, phase) {
    const safeDt = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.1);
    this._time += safeDt;
    this._emitAccum += safeDt;
    const emitTick = this._emitAccum >= 0.032; // ~30 Hz particle emission cap
    if (emitTick) this._emitAccum = 0;

    let shadowIdx = 0;
    let starIdx = 0;
    let jockeyIdx = 0;

    // 1. Update Ball.
    this._localPlayerId = localPlayerId || '';
    const ball = state && state.ball ? state.ball : null;
    if (ball) {
      const bRadius = Number.isFinite(ball.radius) && ball.radius > 0 ? ball.radius : this.defaultBallRadius;
      this._ballRadius = bRadius;
      const bx = Number.isFinite(ball.x) ? ball.x : 0;
      const by = Number.isFinite(ball.y) ? ball.y : bRadius;
      const bz = Number.isFinite(ball.z) ? ball.z : 0;

      const dx = bx - this._prevBallPos.x;
      const dz = bz - this._prevBallPos.z;
      this._prevBallPos.x = bx;
      this._prevBallPos.z = bz;
      this._ballPos.x = bx;
      this._ballPos.y = by;
      this._ballPos.z = bz;

      this.ballMesh.visible = phase !== 'GOAL';
      this.ballMesh.position.set(bx, by, bz);
      this.ballMesh.scale.setScalar(bRadius);

      // Physical rolling rotation driven by displacement/velocity.
      const dist = Math.hypot(dx, dz);
      if (dist > 0.002 && dist < 8) {
        this._ballRollAxis.set(dz / dist, 0, -dx / dist);
        this._ballRollQuat.setFromAxisAngle(this._ballRollAxis, dist / Math.max(0.25, bRadius));
        this.ballMesh.quaternion.premultiply(this._ballRollQuat);
      } else if (Number.isFinite(ball.vx) && Number.isFinite(ball.vz)) {
        const vLen = Math.hypot(ball.vx, ball.vz);
        if (vLen > 0.2) {
          this._ballRollAxis.set(ball.vz / vLen, 0, -ball.vx / vLen);
          this._ballRollQuat.setFromAxisAngle(this._ballRollAxis, (vLen * safeDt) / Math.max(0.25, bRadius));
          this.ballMesh.quaternion.premultiply(this._ballRollQuat);
        }
      }

      // Fire / Mega Shot / Perfect Shot glowing aura + strike-specific trails.
      const ballSpeed = Math.hypot(ball.vx || 0, ball.vz || 0);
      const ballShotType = typeof ball.shotType === 'string' ? ball.shotType : 'power';
      const isBallPerfect = Boolean(ball.perfect);
      const ballInFlight = !ball.owner && ballSpeed > 4.0;

      if (this.ballMesh.visible && (ball.mega || ball.fire || isBallPerfect)) {
        this.ballAura.visible = true;
        this.ballAura.material = ball.mega
          ? this._mats.ballAuraMega
          : (ball.fire ? this._mats.ballAuraFire : this._mats.ballAuraGreen);
        const pulse = (ball.mega ? 1.18 : isBallPerfect ? 1.1 : 1.04) + Math.sin(this._time * 24) * 0.1;
        this.ballAura.scale.setScalar(pulse);
        this.ballAura.rotation.y += safeDt * 12;
        this.ballAura.rotation.x += safeDt * 7;

        if (emitTick) {
          const cols = ball.mega
            ? ['#fff8c4', '#ffe600', '#38e8ff', '#ff7a18']
            : isBallPerfect
              ? ['#00ff66', '#86efac', '#ffe600', '#ffffff']
              : ['#ff4500', '#ff8c00', '#ffe600'];
          const count = ball.mega ? 3 : 2;
          for (let k = 0; k < count; k++) {
            this._spawnParticle(
              bx + (Math.random() - 0.5) * bRadius * 0.9,
              by + (Math.random() - 0.5) * bRadius * 0.7,
              bz + (Math.random() - 0.5) * bRadius * 0.9,
              (Math.random() - 0.5) * 2.5,
              1.5 + Math.random() * 2.8,
              (Math.random() - 0.5) * 2.5,
              bRadius * (ball.mega ? 0.42 : 0.34),
              ball.mega ? 0.36 : 0.28,
              -2,
              0.9,
              cols[(k + Math.floor(Math.random() * cols.length)) % cols.length],
              0
            );
          }
        }
      } else {
        this.ballAura.visible = false;
      }

      // Supersonic speed-rings on green / mega shots tearing across the pitch!
      if (this.ballMesh.visible && !ball.owner && (isBallPerfect || ball.mega) && ballSpeed > 18) {
        this._supersonicAccum += safeDt;
        if (this._supersonicAccum >= 0.075) {
          this._supersonicAccum = 0;
          const ringColor = ball.mega
            ? (Math.sin(this._time * 30) >= 0 ? '#ffe600' : '#00f5ff')
            : '#00ff66';
          const vx = ball.vx || 0;
          const vy = ball.vy || 0;
          const vz = ball.vz || 0;
          this._spawnShockwave(bx, bz, ringColor, bRadius * 4.4, 0.28, {
            y: by,
            startScale: bRadius * 0.85,
            opacity: 0.92,
            flat: false,
            dirX: vx,
            dirY: vy,
            dirZ: vz,
          });
          // Small radial burst of emerald/gold supersonic streak sparks.
          this._emitBurst(
            bx,
            by,
            bz,
            5,
            3.5,
            9.5,
            ball.mega ? ['#ffe600', '#00f5ff', '#ffffff'] : ['#00ff66', '#ffe600', '#eafff3'],
            bRadius * 0.26,
            0.24,
            1.5,
            2.2,
            0
          );
        }
      } else {
        this._supersonicAccum = 0.04;
      }

      // Distinctive strike-specific ball flight trails.
      if (this.ballMesh.visible && emitTick && ballInFlight && ballShotType !== 'power') {
        if (ballShotType === 'curler') {
          const swirlZ = Math.sin(this._time * 26) * 2.2;
          this._spawnParticle(
            bx + (Math.random() - 0.5) * 0.25,
            by + (Math.random() - 0.5) * 0.25,
            bz + Math.cos(this._time * 26) * bRadius * 0.75,
            (Math.random() - 0.5) * 1.2,
            0.8 + Math.random() * 1.2,
            swirlZ,
            bRadius * 0.33,
            0.34,
            1.5,
            0.92,
            Math.random() < 0.65 ? '#00e5ff' : '#e0f2fe',
            0
          );
          this._spawnParticle(
            bx,
            by,
            bz - Math.cos(this._time * 26) * bRadius * 0.6,
            (Math.random() - 0.5) * 0.8,
            0.6,
            -swirlZ * 0.8,
            bRadius * 0.25,
            0.28,
            1.0,
            0.9,
            '#38bdf8',
            0
          );
        } else if (ballShotType === 'trivela') {
          const whip = Math.sin(this._time * 32) * 3.0;
          this._spawnParticle(
            bx + (Math.random() - 0.5) * 0.3,
            by + (Math.random() - 0.5) * 0.25,
            bz + (Math.random() - 0.5) * 0.3,
            (Math.random() - 0.5) * 1.4,
            0.9 + Math.random() * 1.4,
            whip,
            bRadius * 0.35,
            0.34,
            1.2,
            0.92,
            Math.random() < 0.5 ? '#ff4fd8' : '#ff6b00',
            0
          );
          this._spawnParticle(
            bx,
            by + 0.1,
            bz,
            0,
            1.2,
            -whip * 0.7,
            bRadius * 0.24,
            0.24,
            0.5,
            0.9,
            '#ffd60a',
            0
          );
        } else if (ballShotType === 'chip') {
          this._spawnParticle(
            bx + (Math.random() - 0.5) * 0.4,
            by - bRadius * 0.25,
            bz + (Math.random() - 0.5) * 0.4,
            (Math.random() - 0.5) * 1.1,
            -0.6 + Math.random() * 1.4,
            (Math.random() - 0.5) * 1.1,
            bRadius * 0.28,
            0.42,
            2.5,
            0.92,
            Math.random() < 0.55 ? '#fff8c4' : '#eaff00',
            0
          );
        }
      }

      // Ball height-scaled flat shadow decal.
      if (this.ballMesh.visible && shadowIdx < MAX_SHADOWS) {
        const heightAbove = Math.max(0, by - bRadius);
        const sScale = Math.max(0.28, bRadius * 1.15 * (1.0 - heightAbove * 0.095));
        this._dummy.position.set(bx, 0.025, bz);
        this._dummy.rotation.set(0, 0, 0);
        this._dummy.scale.set(sScale, 1, sScale);
        this._dummy.updateMatrix();
        this._shadowMesh.setMatrixAt(shadowIdx++, this._dummy.matrix);
      }
    }

    // 2. Update Players.
    let localFound = false;
    const snapPlayers = state && Array.isArray(state.players) ? state.players : [];

    for (let i = 0; i < snapPlayers.length; i++) {
      const sp = snapPlayers[i];
      if (!sp || !sp.id) continue;

      let rig = this.players.get(sp.id);
      if (!rig) {
        const info = this.roster.get(sp.id) || { id: sp.id, name: sp.id, team: i % 2, hat: 'none', isBoss: false };
        rig = this._createPlayerRig(sp.id, info);
        this.players.set(sp.id, rig);
      }

      const px = Number.isFinite(sp.x) ? sp.x : 0;
      const py = Number.isFinite(sp.y) ? Math.max(0, sp.y) : 0;
      const pz = Number.isFinite(sp.z) ? sp.z : 0;
      const pvx = Number.isFinite(sp.vx) ? sp.vx : 0;
      const pvy = Number.isFinite(sp.vy) ? sp.vy : 0;
      const pvz = Number.isFinite(sp.vz) ? sp.vz : 0;
      const rot = Number.isFinite(sp.rot) ? sp.rot : 0;
      const speed = Math.hypot(pvx, pvz);
      const pState = sp.state || 'NORMAL';
      const ragdollFlag = Boolean(sp.ragdoll);
      const ragdollSpin = Number.isFinite(sp.ragdollSpin) ? sp.ragdollSpin : 0;
      const isFloppy = ragdollFlag || pState === 'RAGDOLL' || pState === 'STUNNED' || pState === 'BELLY_FLOP';

      rig.x = px;
      rig.y = py;
      rig.z = pz;
      rig.vy = pvy;
      rig.rot = rot;
      rig.isRagdoll = isFloppy;
      rig.aimYaw = Number.isFinite(sp.aimYaw) ? sp.aimYaw : rot;
      rig.aimPitch = Number.isFinite(sp.aimPitch) ? sp.aimPitch : 0;
      rig.curveDir = Number.isFinite(sp.curveDir)
        ? Math.max(-5, Math.min(5, Math.round(sp.curveDir)))
        : 0;
      if (pState !== rig.prevState) {
        rig.prevState = pState;
        rig.stateTime = 0;
      } else {
        rig.stateTime += safeDt;
      }
      rig.state = pState;
      rig.stun = Number.isFinite(sp.stun) ? sp.stun : 0;
      rig.fire = Boolean(sp.fire);

      // Boss Mode rig scaling & Big Head Mode head scaling (headGroup lives inside spinePivot at y=1.15).
      const baseScale = rig.isBoss ? this.bossScale : 1.0;
      rig.root.scale.setScalar(baseScale);
      rig.headGroup.scale.setScalar(this.headScale);

      const headOffsetY = 0.94 + (this.headScale - 1.0) * 0.28;
      rig.headGroup.position.y = headOffsetY;
      const topY = 1.15 + headOffsetY + 0.36 * this.headScale;
      if (rig.isBoss) {
        rig.bossCrown.visible = true;
        rig.bossCrown.position.y = topY + 0.36 + Math.sin(this._time * 4.5 + i) * 0.1;
        rig.bossCrown.rotation.y += safeDt * 2.4;
      } else {
        rig.bossCrown.visible = false;
      }
      const isLocal = Boolean(localPlayerId && sp.id === localPlayerId);
      rig.nameSprite.visible = !isLocal;
      rig.nameSprite.position.y = rig.isBoss ? topY + 1.05 : topY + 0.50;

      // Trigger fallback taunt spin if snapshot reports active taunt timer.
      if (sp.taunt > 0 && rig.tauntTimer <= 0) {
        rig.tauntTimer = Math.min(0.5, sp.taunt);
      }

      // Compute smooth angular turn velocity for athletic banking roll.
      let dRot = 0;
      if (rig.rotInit) {
        dRot = rot - rig.prevRot;
        while (dRot > Math.PI) dRot -= Math.PI * 2;
        while (dRot < -Math.PI) dRot += Math.PI * 2;
      } else {
        rig.rotInit = true;
      }
      rig.prevRot = rot;
      const yawVel = safeDt > 0.001 ? Math.max(-10, Math.min(10, dRot / safeDt)) : 0;
      const targetBank = pState === 'NORMAL' && !isFloppy
        ? Math.max(-0.4, Math.min(0.4, -yawVel * 0.048 * Math.min(1, speed / 4.0)))
        : 0;
      rig.smoothRoll += (targetBank - rig.smoothRoll) * (1 - Math.exp(-safeDt * 12));

      // Advance procedural action timers.
      if (rig.kickAnimTimer > 0) rig.kickAnimTimer = Math.max(0, rig.kickAnimTimer - safeDt);
      if (rig.headerAnimTimer > 0) rig.headerAnimTimer = Math.max(0, rig.headerAnimTimer - safeDt);
      if (rig.blunderAnimTimer > 0) rig.blunderAnimTimer = Math.max(0, rig.blunderAnimTimer - safeDt);
      if (rig.shoveAnim > 0) rig.shoveAnim = Math.max(0, rig.shoveAnim - safeDt);

      // Compute shot-charging state (0ms local prediction when active and allowed to kick!).
      const isLocalPreviewActive = localPlayerId && sp.id === localPlayerId && this._localPreview.active && (
        this._localPreview.canKick === null
          ? Boolean(ball && ball.owner === localPlayerId)
          : Boolean(this._localPreview.canKick)
      );
      const activeChargeSec = isLocalPreviewActive ? this._localPreview.chargeTime : (Number.isFinite(sp.charge) ? sp.charge : 0);
      const isChargingShot = pState === 'NORMAL' && !isFloppy && activeChargeSec > 0.02;
      const chargeRatio = Math.max(0, Math.min(1, activeChargeSec / Math.max(0.1, this.shotChargeTimeSec)));
      const activeShotType = isLocalPreviewActive ? this._localPreview.shotType : (sp.shotType || 'power');

      // Reset articulated hierarchy baseline cleanly each frame.
      let hopY = 0;
      let pitchX = 0;
      let spinY = 0;
      let rollZ = 0;
      let bodyScaleY = 1.0;

      rig.root.position.set(px, py, pz);
      rig.root.rotation.set(0, rot, 0);

      if (isFloppy && rig.ragdoll) {
        // Full 6-bone Verlet floppy ragdoll mode!
        rig.ragdoll.stepFloppy(safeDt, rig, {
          x: px,
          y: py,
          z: pz,
          vx: pvx,
          vy: pvy,
          vz: pvz,
          rot,
          ragdollSpin,
          isBoss: rig.isBoss,
          bossScale: baseScale,
          headScale: this.headScale,
          bounds: this._ragdollBounds,
          obstacles: this.mapObstacles,
          gravity: this.playerGravity * this.mapGravityMult,
          bounce: this.ragdollBounce,
        });
        // Keep floating nameplate / crown upright above the tumbling body without clipping underground.
        const tumbleTopY = Math.max(1.85, rig.bodyPivot.position.y + 1.35 + 0.35 * this.headScale);
        if (rig.isBoss) {
          rig.bossCrown.position.y = tumbleTopY + 0.35;
        }
        rig.nameSprite.position.y = rig.isBoss ? tumbleTopY + 1.05 : tumbleTopY + 0.55;
      } else {
        rig.spinePivot.position.set(0, 1.15, 0);
        rig.spinePivot.rotation.set(0, 0, 0);
        rig.spinePivot.scale.set(1, 1, 1);
        rig.leftLegPivot.position.set(-0.18, 1.15, 0);
        rig.rightLegPivot.position.set(0.18, 1.15, 0);
        rig.leftLegPivot.rotation.set(0, 0, 0);
        rig.rightLegPivot.rotation.set(0, 0, 0);
        rig.leftArmPivot.position.set(-0.35, 0.70, 0);
        rig.rightArmPivot.position.set(0.35, 0.70, 0);
        rig.leftArmPivot.rotation.set(0, 0, 0);
        rig.rightArmPivot.rotation.set(0, 0, 0);
        let targetHeadYaw = 0;

        if (rig.tauntTimer > 0) {
          rig.tauntTimer = Math.max(0, rig.tauntTimer - safeDt);
          const t = 1.0 - rig.tauntTimer / 0.5;
          if (rig.tauntIsStomp) {
            hopY = Math.sin(t * Math.PI) * 2.2;
            pitchX = Math.sin(t * Math.PI * 2) * 0.35;
            rig.leftLegPivot.rotation.x = -0.65 * Math.sin(t * Math.PI);
            rig.rightLegPivot.rotation.x = 0.45 * Math.sin(t * Math.PI);
            rig.leftArmPivot.rotation.z = -1.25;
            rig.rightArmPivot.rotation.z = 1.25;
          } else {
            hopY = Math.sin(t * Math.PI) * 1.45;
            spinY = t * Math.PI * 2;
            pitchX = -t * Math.PI * 2;
            rig.leftArmPivot.rotation.z = -0.95;
            rig.rightArmPivot.rotation.z = 0.95;
          }
        }

        if (pState === 'DIVING') {
          pitchX = Math.PI * 0.5;
          hopY = 0.65;
          rig.leftArmPivot.rotation.x = -Math.PI * 0.92;
          rig.rightArmPivot.rotation.x = -Math.PI * 0.92;
          rig.leftArmPivot.rotation.z = -0.22;
          rig.rightArmPivot.rotation.z = 0.22;
          rig.leftLegPivot.rotation.x = 0.28;
          rig.rightLegPivot.rotation.x = 0.14;
        } else if (pState === 'JUKING') {
          // Sharp sideways body banking lean + rapid hip step-over scissor blur.
          const latVel = pvx * Math.cos(rot) - pvz * Math.sin(rot);
          rollZ = Math.abs(latVel) > 0.2
            ? Math.max(-0.52, Math.min(0.52, -latVel * 0.045))
            : Math.sin(this._time * 32 + i) * 0.36;
          rig.spinePivot.rotation.x = 0.28;
          rig.spinePivot.rotation.y = Math.sin(this._time * 30 + i) * 0.28;
          bodyScaleY = 0.94;
          const step = this._time * 36 + i * 2;
          rig.leftLegPivot.rotation.set(-Math.cos(step) * 0.58, 0, -0.16 + Math.sin(step) * 0.28);
          rig.rightLegPivot.rotation.set(Math.cos(step) * 0.58, 0, 0.16 - Math.sin(step) * 0.28);
          rig.leftArmPivot.rotation.set(-0.32, 0, -0.82);
          rig.rightArmPivot.rotation.set(-0.32, 0, 0.82);
        } else if (pState === 'HURDLING') {
          // Parabolic hurdle leap (~1.1m peak) with knees tucked sharply to clear sliding defenders.
          const hFrac = Math.min(1.0, rig.stateTime / 0.48);
          hopY = py > 0.1 ? 0 : Math.max(0, Math.sin(hFrac * Math.PI)) * 1.15;
          rig.spinePivot.rotation.x = 0.36 - hFrac * 0.22;
          rig.leftLegPivot.rotation.set(-1.18, 0, -0.12);
          rig.rightLegPivot.rotation.set(-0.92, 0, 0.12);
          rig.leftArmPivot.rotation.set(0.68, 0, -0.58);
          rig.rightArmPivot.rotation.set(-0.62, 0, 0.58);
        } else if (pState === 'SLIDING') {
          // Boots-first low horizontal turf slide tackle (right leg extended ahead skimming turf).
          hopY = 0.34;
          pitchX = -1.2;
          rollZ = Math.sin(this._time * 35 + i) * 0.05;
          rig.rightLegPivot.rotation.set(-0.22, 0, 0.06);
          rig.leftLegPivot.rotation.set(-1.05, 0, 0.22);
          rig.leftArmPivot.rotation.set(0.75, 0, -0.85);
          rig.rightArmPivot.rotation.set(-0.35, 0, 0.88);
        } else if (pState === 'SLIDE_RECOVER') {
          // Low seated skid recovering smoothly upright.
          const rec = Math.min(1.0, rig.stateTime / 0.38);
          hopY = 0.26 * (1 - rec * 0.65);
          pitchX = -0.78 * (1 - rec * 0.82);
          rig.leftLegPivot.rotation.x = -0.68 * (1 - rec * 0.6);
          rig.rightLegPivot.rotation.x = -0.52 * (1 - rec * 0.6);
          rig.leftArmPivot.rotation.set(0.65, 0, -0.45);
          rig.rightArmPivot.rotation.set(0.65, 0, 0.45);
        } else if (pState === 'JOCKEY') {
          // Compact athletic defensive crouch facing the ball, wide legs & low ready arms.
          bodyScaleY = 0.86;
          rig.spinePivot.rotation.x = 0.24;
          const shuf = Math.sin(this._time * 14 + i) * Math.min(1, speed / 7);
          hopY = Math.abs(shuf) * 0.05;
          rig.leftLegPivot.rotation.set(-0.18 + shuf * 0.26, 0, -0.24);
          rig.rightLegPivot.rotation.set(-0.18 - shuf * 0.26, 0, 0.24);
          rig.leftArmPivot.rotation.set(-0.42, 0, -0.86);
          rig.rightArmPivot.rotation.set(-0.42, 0, 0.86);
        } else {
          // NORMAL state — expressive layered athletic soccer animations!
          if (rig.blunderAnimTimer > 0) {
            const bT = 1.0 - rig.blunderAnimTimer / 0.65;
            if (rig.blunderType === 'whiff') {
              // Huge Charlie Brown over-swing missing the ball completely!
              const swing = Math.sin(Math.min(1, bT * 1.45) * Math.PI * 0.85);
              rig.rightLegPivot.rotation.x = -2.0 * swing;
              rig.leftLegPivot.rotation.x = 0.35 * swing;
              spinY += bT * Math.PI * 2.15;
              rig.spinePivot.rotation.x = -0.48 * swing;
              rig.leftArmPivot.rotation.set(-1.75 * swing, 0, -0.95);
              rig.rightArmPivot.rotation.set(-1.55 * swing, 0, 0.95);
              hopY += Math.sin(Math.min(1, bT * 1.4) * Math.PI) * 0.52;
            } else if (rig.blunderType === 'shank') {
              // Jerks backward windmilling both arms frantically!
              const recoil = Math.max(0, 1.0 - bT * 0.55);
              rig.spinePivot.rotation.x = -0.55 * recoil;
              rig.spinePivot.rotation.z = Math.sin(this._time * 24) * 0.16;
              rig.leftArmPivot.rotation.set(this._time * 26, 0, -0.82);
              rig.rightArmPivot.rotation.set(-this._time * 26, 0, 0.82);
              rig.leftLegPivot.rotation.x = -0.25;
              rig.rightLegPivot.rotation.x = -0.85 * recoil;
              hopY += Math.abs(Math.sin(bT * Math.PI * 2)) * 0.16;
            } else {
              // 'trickle': awkward knock-kneed crisscrossing stumble forward!
              const stumble = Math.sin(this._time * 28 + i);
              rig.spinePivot.rotation.x = 0.38;
              rig.spinePivot.rotation.z = stumble * 0.18;
              rig.leftLegPivot.rotation.set(stumble * 0.42, 0, 0.24 + stumble * 0.14);
              rig.rightLegPivot.rotation.set(-stumble * 0.42, 0, -0.24 - stumble * 0.14);
              rig.leftArmPivot.rotation.set(-0.6 + stumble * 0.35, 0, -0.78);
              rig.rightArmPivot.rotation.set(-0.6 - stumble * 0.35, 0, 0.78);
              hopY += Math.abs(stumble) * 0.08;
            }
          } else if (rig.kickAnimTimer > 0) {
            // Sharp follow-through whip!
            const kT = 1.0 - rig.kickAnimTimer / 0.3;
            const whip = Math.sin(Math.min(1, kT * 1.45) * Math.PI) * (1.0 - kT * 0.22);
            rig.leftLegPivot.rotation.x = -0.35 * whip;
            rig.rightLegPivot.rotation.x = (rig.kickStyle === 'pass' ? -0.95 : -1.45) * whip;
            if (rig.kickStyle === 'curler') {
              rig.rightLegPivot.rotation.y = -0.38 * whip;
            } else if (rig.kickStyle === 'trivela') {
              rig.rightLegPivot.rotation.y = 0.44 * whip;
              rig.spinePivot.rotation.z = -0.24 * whip;
            }
            rig.spinePivot.rotation.y = 0.45 * whip;
            rig.spinePivot.rotation.x = (rig.kickStyle === 'chip' || rig.kickStyle === 'lob' ? -0.18 : 0.26) * whip;
            rig.leftArmPivot.rotation.set(0.85 * whip, 0, -0.58);
            rig.rightArmPivot.rotation.set(-0.52 * whip, 0, 0.36);
            hopY += whip * 0.1;
          } else if (isChargingShot) {
            // Dramatic shot charging wind-up tailored per shot type!
            rig.leftLegPivot.rotation.x = -0.42;
            rig.rightLegPivot.rotation.x = 0.35 + chargeRatio * 1.15;
            if (activeShotType === 'curler' || rig.curveDir < 0) {
              rig.spinePivot.rotation.y = -0.55;
              rig.spinePivot.rotation.z = -0.16;
              rig.spinePivot.rotation.x = 0.12 + chargeRatio * 0.12;
            } else if (activeShotType === 'trivela' || rig.curveDir > 0) {
              rig.spinePivot.rotation.y = 0.45;
              rig.spinePivot.rotation.z = 0.24;
              rig.spinePivot.rotation.x = 0.1 + chargeRatio * 0.1;
            } else if (activeShotType === 'chip' || activeShotType === 'lob') {
              rig.spinePivot.rotation.y = -0.22;
              rig.spinePivot.rotation.x = -0.18 - chargeRatio * 0.14;
            } else {
              rig.spinePivot.rotation.y = -0.35;
              rig.spinePivot.rotation.x = 0.12 + chargeRatio * 0.18;
            }
            rig.leftArmPivot.rotation.set(-0.35, 0, -0.84);
            rig.rightArmPivot.rotation.set(0.42, 0, 0.72);
            hopY -= 0.05 * chargeRatio;
          } else if (py > 0.1) {
            // Athletic jump / aerial header stance: knees tucked & arms lifted for balance!
            const rise = Math.max(-1, Math.min(1, pvy / 10.5));
            rig.spinePivot.rotation.x = 0.14 - rise * 0.22;
            rig.leftLegPivot.rotation.set(-0.68 - Math.max(0, rise) * 0.24, 0, -0.14);
            rig.rightLegPivot.rotation.set(-0.36 - Math.max(0, rise) * 0.18, 0, 0.14);
            rig.leftArmPivot.rotation.set(-0.95 - Math.max(0, rise) * 0.35, 0, -0.68);
            rig.rightArmPivot.rotation.set(-0.95 - Math.max(0, rise) * 0.35, 0, 0.68);
          } else if (speed < 0.8) {
            // Idle: gentle athletic ready bounce, breathing chest pulse, subtle sway & ball glance!
            const bounce = Math.sin(this._time * 4.5 + i);
            const breath = Math.sin(this._time * 2.4 + i);
            rig.spinePivot.position.y = 1.15 + bounce * 0.03;
            rig.spinePivot.scale.set(1 + breath * 0.02, 1 + breath * 0.025, 1 + breath * 0.02);
            rig.spinePivot.rotation.z = Math.sin(this._time * 2.0 + i) * 0.032;
            rig.spinePivot.rotation.x = 0.04;
            rig.leftLegPivot.rotation.z = -0.06;
            rig.rightLegPivot.rotation.z = 0.06;
            rig.leftArmPivot.rotation.set(0.06, 0, -0.18 + breath * 0.03);
            rig.rightArmPivot.rotation.set(-0.04, 0, 0.18 - breath * 0.03);

            // Head glances naturally toward the ball.
            const bdx = this._ballPos.x - px;
            const bdz = this._ballPos.z - pz;
            if (bdx * bdx + bdz * bdz > 0.25) {
              let relAng = Math.atan2(bdx, bdz) - rot;
              while (relAng > Math.PI) relAng -= Math.PI * 2;
              while (relAng < -Math.PI) relAng += Math.PI * 2;
              targetHeadYaw = Math.max(-0.55, Math.min(0.55, relAng));
            }
          } else {
            // Full athletic running & sprinting stride!
            const speedRatio = Math.min(1.3, speed / Math.max(1, this.runSpeed));
            const strideRate = Math.min(20, 4.5 + speed * 1.15);
            rig.stridePhase += safeDt * strideRate;
            const legAmp = Math.min(0.95, speedRatio * 0.78);
            const armAmp = Math.min(0.85, legAmp * 0.96);
            const s = Math.sin(rig.stridePhase);

            rig.leftLegPivot.rotation.x = s * legAmp;
            rig.rightLegPivot.rotation.x = -s * legAmp;
            rig.spinePivot.rotation.x = 0.1 + Math.min(1.15, speedRatio) * 0.28;
            rig.spinePivot.rotation.y = -s * 0.18 * Math.min(1.1, speedRatio);
            rig.leftArmPivot.rotation.x = -s * armAmp;
            rig.rightArmPivot.rotation.x = s * armAmp;
            rig.leftArmPivot.rotation.z = -0.16;
            rig.rightArmPivot.rotation.z = 0.16;
            if (rig.tauntTimer <= 0) {
              hopY += Math.abs(s) * 0.14 * Math.min(1.1, speedRatio);
            }
            rollZ += rig.smoothRoll;
          }

          // Crisp aerial header nod whip!
          if (rig.headerAnimTimer > 0) {
            const hT = 1.0 - rig.headerAnimTimer / 0.28;
            const nod = Math.sin(hT * Math.PI);
            rig.spinePivot.rotation.x += nod * 0.42;
            rig.headGroup.rotation.x = nod * 0.55;
            rig.leftArmPivot.rotation.set(0.45 * nod, 0, -0.78);
            rig.rightArmPivot.rotation.set(0.45 * nod, 0, 0.78);
          } else {
            rig.headGroup.rotation.x = 0;
          }
          rig.headGroup.rotation.z = 0;

          // Crisp two-arm shove punch overlay when shoving.
          if (rig.shoveAnim > 0) {
            const punch = Math.sin((rig.shoveAnim / 0.26) * Math.PI);
            rig.spinePivot.rotation.x = Math.max(rig.spinePivot.rotation.x, 0.34 * punch);
            rig.leftArmPivot.rotation.set(-Math.PI * 0.56 * punch, 0, -0.18);
            rig.rightArmPivot.rotation.set(-Math.PI * 0.56 * punch, 0, 0.18);
          }
        }

        // Smooth head glance interpolation.
        rig.headYaw += (targetHeadYaw - rig.headYaw) * (1 - Math.exp(-safeDt * 8));
        rig.headGroup.rotation.y = rig.headYaw;

        rig.bodyPivot.position.set(0, hopY, 0);
        rig.bodyPivot.rotation.set(pitchX, spinY, rollZ);
        rig.bodyPivot.scale.set(1, bodyScaleY, 1);

        // Layer active-ragdoll secondary wobble & smooth 0.28s scramble get-up blend!
        if (rig.ragdoll) {
          rig.ragdoll.stepActive(safeDt, rig, pvx, pvy, pvz, yawVel, this.headScale);
        }
      }

      // Update comic taunt speech bubble lifecycle.
      if (rig.bubbleTimer > 0) {
        rig.bubbleTimer = Math.max(0, rig.bubbleTimer - safeDt);
        rig.bubbleSprite.visible = rig.bubbleTimer > 0;
        const popT = 1.5 - rig.bubbleTimer;
        const popScale = popT < 0.14 ? 0.5 + (popT / 0.14) * 0.65 : popT < 0.24 ? 1.15 - ((popT - 0.14) / 0.1) * 0.15 : 1.0;
        rig.bubbleSprite.scale.set(3.8 * popScale, 1.42 * popScale, 1);
        rig.bubbleSprite.position.y = rig.nameSprite.position.y + 0.98 + Math.sin(this._time * 8) * 0.05;
        rig.bubbleMat.opacity = rig.bubbleTimer < 0.28 ? rig.bubbleTimer / 0.28 : 1.0;
      }

      // Shadow decal under player (scales smaller as jump / ragdoll height increases!).
      if (shadowIdx < MAX_SHADOWS) {
        let s = 0.88;
        if (pState === 'DIVING' || pState === 'BELLY_FLOP' || pState === 'SLIDING' || isFloppy) {
          s = 1.12;
        } else if (pState === 'SLIDE_RECOVER') {
          s = 0.98;
        } else if (pState === 'JOCKEY') {
          s = 0.96;
        }
        const airHeight = Math.max(0, py + hopY);
        s *= Math.max(0.32, 1.0 - airHeight * 0.13);
        s *= baseScale;
        this._dummy.position.set(px, 0.028, pz);
        this._dummy.rotation.set(0, 0, 0);
        this._dummy.scale.set(s, 1, s);
        this._dummy.updateMatrix();
        this._shadowMesh.setMatrixAt(shadowIdx++, this._dummy.matrix);
      }

      // Cyan glowing intercept ring (radius 1.85m) for defensive JOCKEY crouch.
      if (pState === 'JOCKEY' && jockeyIdx < MAX_JOCKEY_RINGS) {
        const jPulse = 1.0 + Math.sin(this._time * 10 + i) * 0.025;
        this._dummy.position.set(px, 0.06, pz);
        this._dummy.rotation.set(0, 0, 0);
        this._dummy.scale.set(jPulse, 1, jPulse);
        this._dummy.updateMatrix();
        this._jockeyRingMesh.setMatrixAt(jockeyIdx++, this._dummy.matrix);
      }

      // Orbiting stun stars for STUNNED, BELLY_FLOP, RAGDOLL, or whiff-blunder players.
      if ((pState === 'STUNNED' || pState === 'BELLY_FLOP' || (pState === 'RAGDOLL' && rig.stun > 0.1) || (rig.blunderAnimTimer > 0 && rig.blunderType === 'whiff')) && starIdx + 3 <= MAX_STUN_STARS) {
        const starBaseY = py + (pState === 'BELLY_FLOP' || pState === 'RAGDOLL' ? 0.95 : topY + 0.25) * baseScale;
        for (let s = 0; s < 3; s++) {
          const ang = this._time * 6.5 + (s / 3) * Math.PI * 2;
          this._dummy.position.set(
            px + Math.cos(ang) * 0.72 * baseScale,
            starBaseY + Math.sin(this._time * 10 + s) * 0.08,
            pz + Math.sin(ang) * 0.72 * baseScale
          );
          this._dummy.rotation.set(this._time * 5, ang, 0);
          this._dummy.scale.setScalar(0.95);
          this._dummy.updateMatrix();
          this._starMesh.setMatrixAt(starIdx++, this._dummy.matrix);
        }
      }

      // Local player indicator ring.
      if (localPlayerId && sp.id === localPlayerId) {
        localFound = true;
        this.localRing.visible = true;
        this.localRing.position.set(px, 0.04, pz);
        const pulse = (1.0 + Math.sin(this._time * 7.5) * 0.06) * baseScale;
        this.localRing.scale.setScalar(pulse);
        this._mats.localRing.color.set(rig.isBoss ? '#ffe600' : '#ffffff');
      }

      // Particle trails: turbo sparks, On Fire flames, belly-flop turf dust, skill moves.
      if (emitTick) {
        const isTurbo = (Number.isFinite(sp.turbo) && sp.turbo < rig.prevTurbo - 0.15) || speed > this.runSpeed + 1.2 || pState === 'DIVING';
        if (pState === 'SLIDING') {
          // Continuous flying green/tan turf & white cleat sparks from the sliding boots.
          const bx = px + Math.sin(rot) * 0.45;
          const bz = pz + Math.cos(rot) * 0.45;
          for (let k = 0; k < 2; k++) {
            this._spawnParticle(
              bx + (Math.random() - 0.5) * 0.5,
              0.14 + Math.random() * 0.12,
              bz + (Math.random() - 0.5) * 0.5,
              -pvx * 0.25 + (Math.random() - 0.5) * 3.2,
              2.2 + Math.random() * 2.8,
              -pvz * 0.25 + (Math.random() - 0.5) * 3.2,
              0.24 + Math.random() * 0.1,
              0.36,
              13,
              0.92,
              k === 0 ? '#5f9a3d' : '#c8b58a',
              2
            );
          }
          this._spawnParticle(
            bx + (Math.random() - 0.5) * 0.3,
            0.18,
            bz + (Math.random() - 0.5) * 0.3,
            -pvx * 0.18 + (Math.random() - 0.5) * 4.5,
            2.4 + Math.random() * 2.6,
            -pvz * 0.18 + (Math.random() - 0.5) * 4.5,
            0.18,
            0.24,
            10,
            0.9,
            '#ffffff',
            0
          );
        } else if (pState === 'SLIDE_RECOVER') {
          this._spawnParticle(
            px + (Math.random() - 0.5) * 0.65,
            0.16,
            pz + (Math.random() - 0.5) * 0.65,
            (Math.random() - 0.5) * 1.8,
            1.1 + Math.random() * 1.2,
            (Math.random() - 0.5) * 1.8,
            0.28,
            0.38,
            2.5,
            0.9,
            Math.random() < 0.5 ? '#c8b58a' : '#cbd5e1',
            2
          );
        } else if (pState === 'JUKING') {
          for (let k = 0; k < 2; k++) {
            this._spawnParticle(
              px - Math.sin(rot) * 0.4 + (Math.random() - 0.5) * 0.4,
              0.22 + Math.random() * 0.2,
              pz - Math.cos(rot) * 0.4 + (Math.random() - 0.5) * 0.4,
              -pvx * 0.22 + (Math.random() - 0.5) * 2.8,
              1.4 + Math.random() * 1.8,
              -pvz * 0.22 + (Math.random() - 0.5) * 2.8,
              0.22,
              0.26,
              4,
              0.9,
              k === 0 ? '#00e5ff' : '#ffffff',
              0
            );
          }
        } else if (pState === 'HURDLING') {
          this._spawnParticle(
            px + (Math.random() - 0.5) * 0.45,
            hopY + 0.35 + Math.random() * 0.3,
            pz + (Math.random() - 0.5) * 0.45,
            (Math.random() - 0.5) * 1.8,
            0.8 + Math.random() * 1.4,
            (Math.random() - 0.5) * 1.8,
            0.22,
            0.34,
            5,
            0.93,
            RAINBOW_COLORS[Math.floor(this._time * 24 + i) % RAINBOW_COLORS.length],
            0
          );
        } else if (pState === 'BELLY_FLOP' && speed > 1.0) {
          this._spawnParticle(
            px + (Math.random() - 0.5) * 0.7,
            0.18,
            pz + (Math.random() - 0.5) * 0.7,
            (Math.random() - 0.5) * 2.0,
            1.4 + Math.random() * 1.6,
            (Math.random() - 0.5) * 2.0,
            0.34,
            0.42,
            2,
            0.9,
            Math.random() < 0.5 ? '#c8b58a' : '#86b569',
            2
          );
        } else if (isTurbo && speed > 2.5) {
          this._spawnParticle(
            px - Math.sin(rot) * 0.5 + (Math.random() - 0.5) * 0.35,
            0.28 + Math.random() * 0.25,
            pz - Math.cos(rot) * 0.5 + (Math.random() - 0.5) * 0.35,
            -pvx * 0.15 + (Math.random() - 0.5) * 1.6,
            1.2 + Math.random() * 1.8,
            -pvz * 0.15 + (Math.random() - 0.5) * 1.6,
            0.22,
            0.26,
            2,
            0.9,
            pState === 'DIVING' ? '#ffe600' : '#38e8ff',
            0
          );
        }
        if (rig.fire) {
          this._spawnParticle(
            px + (Math.random() - 0.5) * 0.85,
            0.6 + Math.random() * 1.1,
            pz + (Math.random() - 0.5) * 0.85,
            (Math.random() - 0.5) * 1.8,
            3.2 + Math.random() * 3.0,
            (Math.random() - 0.5) * 1.8,
            0.3,
            0.36,
            -4,
            0.92,
            Math.random() < 0.5 ? '#ff5400' : '#ffe600',
            0
          );
        }
      }
      rig.prevTurbo = Number.isFinite(sp.turbo) ? sp.turbo : rig.prevTurbo;
    }

    if (!localFound) this.localRing.visible = false;

    // 3. Update AI Goalies.
    const snapGoalies = state && Array.isArray(state.goalies) ? state.goalies : [];
    for (let i = 0; i < snapGoalies.length; i++) {
      const sg = snapGoalies[i];
      if (!sg) continue;
      const team = sg.team === 1 ? 1 : 0;
      let g = this.goalies.get(team);
      if (!g) {
        g = this._createGoalieRig(team);
        this.goalies.set(team, g);
      }

      const gx = Number.isFinite(sg.x) ? sg.x : team === 0 ? -this.pitchHalfLength + 2.0 : this.pitchHalfLength - 2.0;
      const gz = Number.isFinite(sg.z) ? sg.z : 0;
      const gState = sg.state || 'NORMAL';
      const stamina = Number.isFinite(sg.stamina) ? sg.stamina : this.goalieMaxStamina;

      const latStep = gz - g.prevZ;
      g.prevZ = gz;
      g.x = gx;
      g.z = gz;
      g.state = gState;
      g.stun = Number.isFinite(sg.stun) ? sg.stun : 0;
      g.stamina = stamina;

      // Reset articulated goalie limb baselines (2.75m tall keeper rig).
      g.spinePivot.position.set(0, 1.28, 0);
      g.spinePivot.rotation.set(0, 0, 0);
      g.leftArmPivot.rotation.set(0, 0, 0);
      g.rightArmPivot.rotation.set(0, 0, 0);
      g.leftLegPivot.rotation.set(0, 0, 0);
      g.rightLegPivot.rotation.set(0, 0, 0);

      // Team 0 faces +X (+PI/2), Team 1 faces -X (-PI/2).
      const facing = team === 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      g.root.position.set(gx, 0, gz);
      g.root.rotation.set(0, facing, 0);

      if (gState === 'STUNNED') {
        g.spinAngle += safeDt * 11.0;
        g.bodyPivot.position.set(0, 0.48, 0);
        g.bodyPivot.rotation.set(-Math.PI * 0.5, 0, g.spinAngle);
        g.bodyPivot.scale.setScalar(1.0);
        g.bodyMat.color.setHex(0xffffff);
        g.bodyMat.emissive.setHex(0x000000);
        g.leftArmPivot.rotation.set(-0.5, 0, -1.05);
        g.rightArmPivot.rotation.set(-0.5, 0, 1.05);
        g.leftLegPivot.rotation.z = -0.22;
        g.rightLegPivot.rotation.z = 0.22;

        if (starIdx + 3 <= MAX_STUN_STARS) {
          for (let s = 0; s < 3; s++) {
            const ang = this._time * 6.5 + (s / 3) * Math.PI * 2;
            this._dummy.position.set(gx + Math.cos(ang) * 0.9, 1.8 + Math.sin(this._time * 10 + s) * 0.08, gz + Math.sin(ang) * 0.9);
            this._dummy.rotation.set(this._time * 5, ang, 0);
            this._dummy.scale.setScalar(1.08);
            this._dummy.updateMatrix();
            this._starMesh.setMatrixAt(starIdx++, this._dummy.matrix);
          }
        }
      } else if (gState === 'RAGE') {
        g.spinAngle = 0;
        const pulse = 1.0 + Math.sin(this._time * 22) * 0.08;
        g.bodyPivot.position.set(0, 0, 0);
        g.bodyPivot.rotation.set(0, 0, 0);
        g.bodyPivot.scale.setScalar(pulse);
        g.bodyMat.color.setHex(0xff5555);
        g.bodyMat.emissive.setHex(0xaa1111);
        g.spinePivot.rotation.x = 0.14;
        g.leftArmPivot.rotation.set(-1.1 + Math.sin(this._time * 24) * 0.45, 0, -0.78);
        g.rightArmPivot.rotation.set(-1.1 - Math.sin(this._time * 24) * 0.45, 0, 0.78);
        g.leftLegPivot.rotation.z = -0.18;
        g.rightLegPivot.rotation.z = 0.18;

        if (emitTick) {
          this._spawnParticle(
            gx + (Math.random() - 0.5) * 1.1,
            2.35 + Math.random() * 0.35,
            gz + (Math.random() - 0.5) * 1.1,
            (Math.random() - 0.5) * 2.2,
            3.6 + Math.random() * 2.4,
            (Math.random() - 0.5) * 2.2,
            0.34,
            0.46,
            -3.5,
            0.94,
            Math.random() < 0.45 ? '#ff2a2a' : '#f1f5f9',
            2
          );
        }
      } else {
        g.spinAngle = 0;
        const diveDir = sg.diving === -1 ? -1 : (sg.diving === 1 ? 1 : 0);
        const lerpAlpha = 1 - Math.exp(-safeDt * 18);
        g.diveAnim += (diveDir - g.diveAnim) * lerpAlpha;
        if (Math.abs(g.diveAnim) < 0.02 && diveDir === 0) g.diveAnim = 0;

        // Team 0 faces +X (+PI/2) so positive Z tilt leans toward world +Z; Team 1 faces -X (-PI/2) opposite.
        const diveTilt = (team === 0 ? 1 : -1) * g.diveAnim * 1.12;
        const absDive = Math.abs(g.diveAnim);
        const latSpeed = safeDt > 0.001 ? Math.abs(latStep / safeDt) : 0;
        g.shufflePhase += safeDt * Math.min(16, latSpeed * 1.4);
        const shufAmp = Math.min(0.42, latSpeed * 0.04) * (1 - absDive);
        const readyBob = Math.sin(this._time * 5.2 + team * 2) * 0.04 * (1 - absDive);

        g.bodyPivot.position.set(0, absDive * 0.58, 0);
        g.bodyPivot.rotation.set(0, 0, diveTilt);
        g.bodyPivot.scale.setScalar(1.0);
        g.bodyMat.color.setHex(0xffffff);
        g.bodyMat.emissive.setHex(0x000000);
        g.spinePivot.position.y = 1.28 + readyBob;
        g.spinePivot.rotation.x = 0.14 * (1 - absDive);
        g.leftLegPivot.rotation.set(-0.08 * (1 - absDive), 0, -0.18 + Math.sin(g.shufflePhase) * shufAmp);
        g.rightLegPivot.rotation.set(-0.08 * (1 - absDive), 0, 0.18 - Math.sin(g.shufflePhase) * shufAmp);
        // Poised wide keeper stance, reaching overhead smoothly during lateral dives!
        g.leftArmPivot.rotation.set(-0.68 - absDive * 1.45, 0, -0.78 - absDive * 0.35 + readyBob * 1.5);
        g.rightArmPivot.rotation.set(-0.68 - absDive * 1.45, 0, 0.78 + absDive * 0.35 - readyBob * 1.5);
      }

      // Redraw goalie stamina sprite only when meaningfully changed.
      const ratio = Math.max(0, Math.min(1, stamina / Math.max(1, this.goalieMaxStamina)));
      const bucket = Math.round(ratio * 50);
      const barSig = `${gState}|${bucket}`;
      if (barSig !== g._lastBarSig) {
        g._lastBarSig = barSig;
        drawStaminaBar(g.barCanvas, ratio, gState === 'RAGE', gState === 'STUNNED');
        g.barTex.needsUpdate = true;
      }

      if (shadowIdx < MAX_SHADOWS) {
        this._dummy.position.set(gx, 0.028, gz);
        this._dummy.rotation.set(0, 0, 0);
        this._dummy.scale.set(1.18, 1, 1.18);
        this._dummy.updateMatrix();
        this._shadowMesh.setMatrixAt(shadowIdx++, this._dummy.matrix);
      }
    }

    // Commit instanced shadow decals, jockey intercept rings & stun stars.
    this._shadowMesh.count = shadowIdx;
    this._shadowMesh.instanceMatrix.needsUpdate = true;
    this._jockeyRingMesh.count = jockeyIdx;
    if (jockeyIdx > 0) {
      this._jockeyRingMesh.instanceMatrix.needsUpdate = true;
    }
    this._starMesh.count = starIdx;
    this._starMesh.instanceMatrix.needsUpdate = true;

    // 3b. Update NBA 2K 3D shot meter & live curved trajectory preview (0ms local latency).
    this._updateShotMeterAndPreview(safeDt, ball, snapPlayers, localPlayerId);

    // 4. Update shockwave rings (supports staggered delay & custom startScale).
    for (let i = 0; i < this._shockwaves.length; i++) {
      const sw = this._shockwaves[i];
      if (sw.delay > 0) {
        sw.delay = Math.max(0, sw.delay - safeDt);
        if (sw.delay > 0) continue;
        sw.mesh.visible = true;
        sw.mat.opacity = sw.baseOpacity;
      }
      if (sw.life <= 0) continue;
      sw.life = Math.max(0, sw.life - safeDt);
      if (sw.life <= 0) {
        sw.mesh.visible = false;
        continue;
      }
      const p = 1.0 - sw.life / Math.max(0.05, sw.maxLife);
      const sc = sw.startScale + p * (sw.maxScale - sw.startScale);
      sw.mesh.scale.set(sc, sc, sc);
      sw.mat.opacity = (1.0 - p) * sw.baseOpacity;
    }

    // 5. Update instanced particle pool (zero GC).
    let anyMatrixDirty = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (!this._pActive[i]) continue;
      anyMatrixDirty = true;
      this._plife[i] -= safeDt;
      if (this._plife[i] <= 0) {
        this._pActive[i] = 0;
        this._dummy.position.set(0, -50, 0);
        this._dummy.scale.set(0, 0, 0);
        this._dummy.updateMatrix();
        this._particlesMesh.setMatrixAt(i, this._dummy.matrix);
        continue;
      }

      const kind = this._pkind[i];
      const dragPow = Math.pow(this._pdrag[i], safeDt * 30);
      this._pvx[i] *= dragPow;
      this._pvz[i] *= dragPow;
      this._pvy[i] -= this._pgrav[i] * safeDt;

      // Confetti flutters sideways as it drifts down.
      if (kind === 1) {
        this._pvx[i] += Math.sin(this._time * 9 + i) * 3.5 * safeDt;
        if (this._pvy[i] < -5.5) this._pvy[i] = -5.5;
      }

      this._px[i] += this._pvx[i] * safeDt;
      this._py[i] += this._pvy[i] * safeDt;
      this._pz[i] += this._pvz[i] * safeDt;

      if (this._py[i] < 0.08) {
        this._py[i] = 0.08;
        if (kind === 1) {
          this._pvy[i] = Math.abs(this._pvy[i]) * 0.25;
          this._pvx[i] *= 0.6;
          this._pvz[i] *= 0.6;
        } else {
          this._pvy[i] = Math.abs(this._pvy[i]) * 0.4;
        }
      }

      this._prx[i] += this._pvrx[i] * safeDt;
      this._pry[i] += this._pvry[i] * safeDt;
      this._prz[i] += this._pvrz[i] * safeDt;

      const frac = Math.max(0, this._plife[i] / Math.max(0.05, this._pmaxLife[i]));
      let sc = this._psize[i];
      if (kind === 1) {
        // Flat confetti rectangles!
        this._dummy.scale.set(sc * 1.15, sc * 0.22, sc * 0.85);
      } else if (kind === 2) {
        // Puffs grow then shrink gently.
        const puffScale = sc * (frac > 0.7 ? (1 - frac) / 0.3 * 0.7 + 0.5 : frac / 0.7 * 1.15);
        this._dummy.scale.setScalar(Math.max(0.01, puffScale));
      } else if (kind === 3) {
        // Firework embers sparkle bright while arcing high across the stadium, then pop away.
        const twinkle = 0.8 + Math.sin(this._time * 32 + i * 2.1) * 0.32;
        const fade = frac < 0.35 ? frac / 0.35 : 1.0;
        this._dummy.scale.setScalar(Math.max(0.01, sc * twinkle * fade));
      } else {
        this._dummy.scale.setScalar(Math.max(0.01, sc * frac));
      }

      this._dummy.position.set(this._px[i], this._py[i], this._pz[i]);
      this._dummy.rotation.set(this._prx[i], this._pry[i], this._prz[i]);
      this._dummy.updateMatrix();
      this._particlesMesh.setMatrixAt(i, this._dummy.matrix);
    }

    if (anyMatrixDirty) {
      this._particlesMesh.instanceMatrix.needsUpdate = true;
    }
  }

  _updateShotMeterAndPreview(safeDt, ball, snapPlayers, localPlayerId) {
    const localRig = localPlayerId ? this.players.get(localPlayerId) : null;
    const localSnap = localPlayerId ? snapPlayers.find((p) => p && p.id === localPlayerId) : null;
    const ownsBall = Boolean(ball && localPlayerId && ball.owner === localPlayerId);
    const localHeld = this._localPreview.active;
    const canKick = this._localPreview.canKick === null ? ownsBall : Boolean(this._localPreview.canKick);
    const isCharging = Boolean(localRig && localHeld && canKick);

    if (!isCharging) {
      this._previewDotsMesh.visible = false;
      this._previewDotsMesh.count = 0;
      return;
    }

    const chargeSec = this._localPreview.chargeTime;
    const t = Math.max(0, Math.min(1, chargeSec / Math.max(0.1, this.shotChargeTimeSec)));
    const shotType = this._localPreview.shotType || 'power';
    const isLob = Boolean(this._localPreview.isLob || shotType === 'lob' || shotType === 'chip');
    const curveDir = this._localPreview.curveDir;
    const superVal = Number.isFinite(this._localPreview.superMeter)
      ? this._localPreview.superMeter
      : (Number.isFinite(localSnap?.super) ? localSnap.super : 0);
    const isMegaReady = superVal >= 99.5;

    // Clean crisp trajectory color (no red warning jitter, no green/yellow strobe).
    if (isLob) {
      this._previewDotUniforms.uColor.value.set('#fde047');
    } else if (curveDir < 0) {
      this._previewDotUniforms.uColor.value.set('#38bdf8');
    } else if (curveDir > 0) {
      this._previewDotUniforms.uColor.value.set('#f472b6');
    } else if (isMegaReady && t >= 0.7) {
      const mk = Math.min(1, (t - 0.7) / 0.3);
      this._previewDotUniforms.uColor.value.set('#ff8c00').lerp(this._tmpColor.set('#ffd60a'), mk);
    } else if (t > 0.8) {
      const wk = Math.min(1, (t - 0.8) / 0.2);
      this._previewDotUniforms.uColor.value.set('#ffffff').lerp(this._tmpColor.set('#ffd60a'), wk);
    } else {
      this._previewDotUniforms.uColor.value.set('#ffffff');
    }

    const startX = ball && Number.isFinite(ball.x) ? ball.x : localRig.x + Math.sin(localRig.rot) * 0.9;
    const startZ = ball && Number.isFinite(ball.z) ? ball.z : localRig.z + Math.cos(localRig.rot) * 0.9;
    const startY = ball && Number.isFinite(ball.y) ? Math.max(this._ballRadius, ball.y) : this._ballRadius;
    const hasLookAim = Number.isFinite(this._localPreview.aimYaw);

    let dotsPlaced = 0;

    if (hasLookAim) {
      // Exact monotonic Hold-for-Power + aimPitch + Q/E curve physics preview.
      const aimYaw = this._localPreview.aimYaw;
      const aimPitch = this._localPreview.aimPitch;
      const fx = Math.sin(aimYaw);
      const fz = Math.cos(aimYaw);

      const minBase = this.minShotSpeed * 0.72;
      const baseSpeed = minBase + (this.maxShotSpeed - minBase) * Math.pow(t, 0.85);
      const speed = isLob ? baseSpeed * this.lobSpeedMult : baseSpeed;
      const hSpeed = isLob ? speed : speed * Math.cos(Math.max(0, aimPitch) * 0.55);
      let vx = fx * hSpeed;
      let vz = fz * hSpeed;
      let vy;
      let spinDip = 0;
      if (isLob) {
        vy = Math.max(8.5, Math.min(16.5, this.lobMinUpVel * (0.72 + 0.35 * t) + Math.max(0, aimPitch) * 7.0));
        spinDip = -2.5;
      } else if (aimPitch < -0.05) {
        vy = Math.max(0.8, Math.min(3.8, 1.8 + 1.8 * t + aimPitch * 4.5));
      } else if (aimPitch <= 0) {
        vy = 3.2 + 2.8 * t;
      } else {
        vy = Math.max(1.0, Math.min(15.0, 3.2 + 2.8 * t + aimPitch * 18.0));
      }

      // Magnus convention: perp = (-dirZ, dirX) points RIGHT; -5..-1 (Q) curves left, +1..+5 (E) curves right.
      const curveFrac = Math.min(1, Math.abs(curveDir) / 5.0);
      let spinY = curveDir !== 0
        ? Math.sign(curveDir) * this.curveSpinStrength * curveFrac * (0.45 + 0.65 * t)
        : 0;
      const grav = this.ballGravity * this.mapGravityMult;
      const ballR = Math.max(0.28, this._ballRadius);

      let px = startX;
      let py = startY;
      let pz = startZ;
      let hitGoal = false;

      for (let i = 0; i < PREVIEW_DOT_COUNT; i++) {
        if (hitGoal) break;

        const hSpd = Math.hypot(vx, vz);
        if (hSpd > 4.0 && Math.abs(spinY) > 1e-4) {
          const dirX = vx / hSpd;
          const dirZ = vz / hSpd;
          const perpX = -dirZ;
          const perpZ = dirX;
          const aMag = spinY * (hSpd / 45.0);
          vx += aMag * perpX * PREVIEW_STEP_DT;
          vz += aMag * perpZ * PREVIEW_STEP_DT;
          const newSpd = Math.hypot(vx, vz);
          if (newSpd > 1e-4) {
            const scale = hSpd / newSpd;
            vx *= scale;
            vz *= scale;
          }
          spinY *= Math.pow(0.96, PREVIEW_STEP_DT * 30.0);
        }

        px += vx * PREVIEW_STEP_DT;
        pz += vz * PREVIEW_STEP_DT;
        const dip = (isLob && vy > 0) ? spinDip : 0;
        vy -= (grav + dip) * PREVIEW_STEP_DT;
        py += vy * PREVIEW_STEP_DT;

        if (py < ballR) {
          py = ballR;
          vy = Math.abs(vy) * 0.55;
          spinY *= 0.5;
          spinDip = 0;
        }
        if (Math.abs(px) >= this.pitchHalfLength) {
          px = Math.sign(px) * this.pitchHalfLength;
          hitGoal = true;
        } else if (Math.abs(pz) >= this.pitchHalfWidth) {
          pz = Math.sign(pz) * this.pitchHalfWidth;
          vz = -vz * 0.6;
        }

        const u = PREVIEW_DOT_COUNT > 1 ? i / (PREVIEW_DOT_COUNT - 1) : 0;
        const dotRadius = 0.14 - 0.08 * u;
        const dotAlpha = 0.86 - 0.68 * Math.pow(u, 0.9);
        this._dummy.position.set(px, py, pz);
        this._dummy.rotation.set(0, 0, 0);
        this._dummy.scale.setScalar(dotRadius);
        this._dummy.updateMatrix();
        this._previewDotsMesh.setMatrixAt(dotsPlaced, this._dummy.matrix);
        this._previewDotAlphaArr[dotsPlaced] = dotAlpha;
        dotsPlaced++;
      }
    } else {
      // Minimal forward arc fallback when aimYaw is omitted.
      const dirX = Math.sin(localRig.rot);
      const dirZ = Math.cos(localRig.rot);
      const maxReach = 12.0 + t * 18.0;
      const arcPeak = isLob ? 4.2 : (0.9 + t * 1.4);
      for (let i = 0; i < PREVIEW_DOT_COUNT; i++) {
        const u = PREVIEW_DOT_COUNT > 1 ? i / (PREVIEW_DOT_COUNT - 1) : 0;
        const frac = (i + 1) / PREVIEW_DOT_COUNT;
        const px = startX + dirX * maxReach * frac;
        const pz = startZ + dirZ * maxReach * frac;
        const py = startY * (1 - frac) + 0.6 * frac + Math.sin(frac * Math.PI) * arcPeak;
        const dotRadius = 0.14 - 0.08 * u;
        const dotAlpha = 0.86 - 0.68 * Math.pow(u, 0.9);
        this._dummy.position.set(px, py, pz);
        this._dummy.rotation.set(0, 0, 0);
        this._dummy.scale.setScalar(dotRadius);
        this._dummy.updateMatrix();
        this._previewDotsMesh.setMatrixAt(dotsPlaced, this._dummy.matrix);
        this._previewDotAlphaArr[dotsPlaced] = dotAlpha;
        dotsPlaced++;
      }
    }

    this._previewDotsMesh.count = dotsPlaced;
    this._previewDotsMesh.visible = dotsPlaced > 0;
    this._previewDotsMesh.instanceMatrix.needsUpdate = true;
    this._previewDotAlphaAttr.needsUpdate = true;
  }

  getBallPosition() {
    return { x: this._ballPos.x, y: this._ballPos.y, z: this._ballPos.z };
  }

  getPlayerPosition(id) {
    const rig = this.players.get(id);
    if (!rig) return null;
    return { x: rig.x, y: rig.y, z: rig.z };
  }

  clear() {
    for (const rig of this.players.values()) {
      this._disposePlayerRig(rig);
    }
    this.players.clear();
    this.roster.clear();

    for (const g of this.goalies.values()) {
      this._disposeGoalieRig(g);
    }
    this.goalies.clear();

    this.localRing.visible = false;
    this._previewDotsMesh.visible = false;
    this._previewDotsMesh.count = 0;
    this._supersonicAccum = 0.04;
    this._localPreview.active = false;
    this._localPreview.shootHeld = false;
    this._localPreview.chargeTime = 0;
    this._localPreview.aimYaw = null;
    this._localPreview.aimPitch = 0;
    this._localPreview.curveDir = 0;
    this._localPreview.isLob = false;
    this._localPreview.canKick = null;
    this._localPreview.superMeter = null;
    this._localPreview.aimZ = 0;
    this.ballAura.visible = false;
    this.ballMesh.visible = true;
    this._ballPos = { x: 0, y: this.defaultBallRadius, z: 0 };
    this._prevBallPos = { x: 0, z: 0 };
    this.ballMesh.position.set(0, this.defaultBallRadius, 0);
    this.ballMesh.scale.setScalar(this.defaultBallRadius);

    this._shadowMesh.count = 0;
    this._shadowMesh.instanceMatrix.needsUpdate = true;
    this._jockeyRingMesh.count = 0;
    this._jockeyRingMesh.instanceMatrix.needsUpdate = true;
    this._starMesh.count = 0;
    this._starMesh.instanceMatrix.needsUpdate = true;

    this._dummy.position.set(0, -50, 0);
    this._dummy.scale.set(0, 0, 0);
    this._dummy.updateMatrix();
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this._pActive[i] = 0;
      this._plife[i] = 0;
      this._particlesMesh.setMatrixAt(i, this._dummy.matrix);
    }
    this._particlesMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < this._shockwaves.length; i++) {
      this._shockwaves[i].life = 0;
      this._shockwaves[i].delay = 0;
      this._shockwaves[i].mesh.visible = false;
    }
  }
}
