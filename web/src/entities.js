import * as THREE from '../vendor/three.module.js';

const MAX_PARTICLES = 420;
const MAX_SHADOWS = 16;
const MAX_STUN_STARS = 24; // Up to 8 stunned entities * 3 stars each.
const MAX_SHOCKWAVES = 8;
const MAX_JOCKEY_RINGS = 8;
const PREVIEW_DOT_COUNT = 10;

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
  power: { label: 'POWER', greenLabel: 'GREEN ROCKET!', color: '#f8fafc', altColor: '#ffe600' },
  curler: { label: 'CURLER', greenLabel: 'GREEN CURLER!', color: '#00e5ff', altColor: '#7dd3fc' },
  trivela: { label: 'TRIVELA', greenLabel: 'GREEN TRIVELA!', color: '#ff4fd8', altColor: '#ff7a18' },
  chip: { label: 'CHIP', greenLabel: 'GREEN CHIP!', color: '#eaff00', altColor: '#a3e635' },
};

function getShotMeta(shotType) {
  return SHOT_META[shotType] || SHOT_META.power;
}

function getGreenBannerText(shotType, isMega = false) {
  if (isMega) return 'MEGA GREEN!';
  return getShotMeta(shotType).greenLabel;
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
  // Pivoted at waist (y = 0 inside spinePivot at world y = 0.78); neck meets headGroup at y = 0.68.
  const darkTrim = shadeHex(teamHex, 0.7);
  const brightAccent = '#f8fafc';
  const shortsHex = '#182032';
  const skinHex = '#f5c29b';
  return mergeColoredParts([
    // Pelvis / athletic shorts waist block
    makePart(new THREE.BoxGeometry(0.56, 0.19, 0.34), shortsHex, 0, -0.02, 0),
    makePart(new THREE.BoxGeometry(0.58, 0.055, 0.36), brightAccent, 0, 0.075, 0),
    // Tapered athletic core & waist
    makePart(new THREE.CylinderGeometry(0.265, 0.235, 0.2, 8), teamHex, 0, 0.18, 0, 0, 0, 0, 1.08, 1, 0.78),
    // Broad V-tapered upper chest
    makePart(new THREE.CylinderGeometry(0.355, 0.265, 0.34, 8), teamHex, 0, 0.37, 0, 0, 0, 0, 1.08, 1, 0.76),
    // Crisp contrasting chest jam band + darker bottom trim + back jersey patch
    makePart(new THREE.BoxGeometry(0.68, 0.09, 0.44), brightAccent, 0, 0.365, 0.005),
    makePart(new THREE.BoxGeometry(0.69, 0.036, 0.45), darkTrim, 0, 0.3, 0.005),
    makePart(new THREE.BoxGeometry(0.2, 0.22, 0.04), brightAccent, 0, 0.37, -0.225),
    // Rounded jersey shoulder sleeve caps so shoulder-pivoted arms never leave seams
    makePart(new THREE.SphereGeometry(0.142, 7, 5), teamHex, -0.345, 0.46, 0, 0, 0, 0, 1.05, 0.94, 0.92),
    makePart(new THREE.SphereGeometry(0.142, 7, 5), teamHex, 0.345, 0.46, 0, 0, 0, 0, 1.05, 0.94, 0.92),
    // Contrasting white V-neck collar + rim
    makePart(new THREE.CylinderGeometry(0.145, 0.175, 0.06, 8), brightAccent, 0, 0.535, 0.01, 0, 0, 0, 1.08, 1, 0.88),
    makePart(new THREE.BoxGeometry(0.11, 0.13, 0.07), brightAccent, 0, 0.485, 0.215, 0.16, 0, Math.PI * 0.25),
    // Skin neck connecting cleanly into headGroup
    makePart(new THREE.CylinderGeometry(0.102, 0.12, 0.15, 7), skinHex, 0, 0.605, 0.01),
  ]);
}

function buildPlayerArmGeometry(teamHex) {
  // Pivoted at shoulder top (y = 0) going downward: sleeve + cuff + bicep + bent forearm + fist!
  const skinHex = '#f5c29b';
  const brightAccent = '#f8fafc';
  return mergeColoredParts([
    // Short jersey sleeve + white cuff
    makePart(new THREE.CylinderGeometry(0.104, 0.092, 0.2, 7), teamHex, 0, -0.09, 0),
    makePart(new THREE.CylinderGeometry(0.098, 0.094, 0.04, 7), brightAccent, 0, -0.19, 0),
    // Bare athletic upper arm & elbow joint
    makePart(new THREE.CylinderGeometry(0.08, 0.07, 0.15, 7), skinHex, 0, -0.265, 0),
    makePart(new THREE.SphereGeometry(0.072, 6, 5), skinHex, 0, -0.335, 0.005),
    // Bent athletic forearm angled forward (+Z) like a sprinter
    makePart(new THREE.CylinderGeometry(0.068, 0.056, 0.23, 7), skinHex, 0, -0.425, 0.06, -0.5, 0, 0),
    // Sporty team wristband
    makePart(new THREE.CylinderGeometry(0.064, 0.062, 0.045, 7), teamHex, 0, -0.485, 0.095, -0.5, 0, 0),
    // Stylized low-poly hand/fist
    makePart(new THREE.SphereGeometry(0.076, 6, 5), skinHex, 0, -0.535, 0.125, -0.35, 0, 0, 0.85, 0.92, 1.12),
  ]);
}

function buildPlayerLegGeometry(teamHex) {
  // Pivoted at hip top (y = 0) reaching exact cleat sole at y = -0.78!
  const shortsHex = '#182032';
  const skinHex = '#f5c29b';
  const brightAccent = '#f8fafc';
  const soleHex = '#111827';
  const cleatStripe = '#ffe600';
  return mergeColoredParts([
    // Shorts thigh cuff + subtle team bottom trim
    makePart(new THREE.CylinderGeometry(0.132, 0.122, 0.2, 7), shortsHex, 0, -0.1, 0),
    makePart(new THREE.CylinderGeometry(0.126, 0.124, 0.036, 7), teamHex, 0, -0.185, 0),
    // Bare athletic thigh + sculpted knee bump
    makePart(new THREE.CylinderGeometry(0.1, 0.088, 0.22, 7), skinHex, 0, -0.3, 0),
    makePart(new THREE.SphereGeometry(0.086, 6, 5), skinHex, 0, -0.405, 0.018),
    // Tall team-accented striped soccer sock
    makePart(new THREE.CylinderGeometry(0.094, 0.072, 0.255, 7), teamHex, 0, -0.535, -0.008),
    makePart(new THREE.CylinderGeometry(0.096, 0.093, 0.036, 7), brightAccent, 0, -0.445, -0.008),
    makePart(new THREE.CylinderGeometry(0.09, 0.086, 0.03, 7), brightAccent, 0, -0.505, -0.008),
    // Angled low-poly soccer cleat (sole bottom sits flush at y = -0.78)
    makePart(new THREE.BoxGeometry(0.156, 0.115, 0.29), brightAccent, 0, -0.692, 0.055),
    makePart(new THREE.BoxGeometry(0.146, 0.082, 0.145), teamHex, 0, -0.708, 0.185, 0.08, 0, 0),
    makePart(new THREE.BoxGeometry(0.096, 0.038, 0.155), cleatStripe, 0, -0.635, 0.095, 0.26, 0, 0),
    makePart(new THREE.BoxGeometry(0.164, 0.045, 0.34), soleHex, 0, -0.7575, 0.072),
  ]);
}

function buildGoalieTorsoGeometry(teamHex) {
  // Padded keeper jersey inside spinePivot at y = 0.82 (headGroup at y = 0.74).
  const padHex = '#111827';
  const hiHex = '#ffe600';
  const skinHex = '#f5c29b';
  return mergeColoredParts([
    // Keeper pants waist / hips
    makePart(new THREE.BoxGeometry(0.68, 0.22, 0.44), padHex, 0, -0.02, 0),
    makePart(new THREE.BoxGeometry(0.7, 0.06, 0.46), hiHex, 0, 0.095, 0),
    // Broad padded keeper torso
    makePart(new THREE.CylinderGeometry(0.34, 0.29, 0.22, 8), teamHex, 0, 0.2, 0, 0, 0, 0, 1.16, 1, 0.84),
    makePart(new THREE.CylinderGeometry(0.45, 0.34, 0.39, 8), teamHex, 0, 0.42, 0, 0, 0, 0, 1.16, 1, 0.8),
    // Bold chest shield / chevron stripe
    makePart(new THREE.BoxGeometry(0.64, 0.2, 0.5), padHex, 0, 0.42, 0.02),
    makePart(new THREE.BoxGeometry(0.66, 0.075, 0.52), hiHex, 0, 0.44, 0.025),
    // Chunky shoulder armor pads
    makePart(new THREE.SphereGeometry(0.185, 7, 5), padHex, -0.45, 0.52, 0, 0, 0, 0, 1.08, 0.94, 0.95),
    makePart(new THREE.SphereGeometry(0.185, 7, 5), padHex, 0.45, 0.52, 0, 0, 0, 0, 1.08, 0.94, 0.95),
    // Collar + neck
    makePart(new THREE.CylinderGeometry(0.18, 0.21, 0.07, 8), '#f8fafc', 0, 0.61, 0.01),
    makePart(new THREE.CylinderGeometry(0.12, 0.135, 0.12, 7), skinHex, 0, 0.675, 0.01),
  ]);
}

function buildGoalieArmGeometry(teamHex) {
  // Pivoted at keeper shoulder (y = 0) going downward, ending in chunky neon/white goalie gloves!
  const gloveWhite = '#f8fafc';
  const gloveNeon = '#00ff66';
  const padHex = '#111827';
  return mergeColoredParts([
    // Long padded keeper sleeve + forearm
    makePart(new THREE.CylinderGeometry(0.125, 0.11, 0.28, 7), teamHex, 0, -0.12, 0),
    makePart(new THREE.SphereGeometry(0.105, 6, 5), padHex, 0, -0.27, 0.01),
    makePart(new THREE.CylinderGeometry(0.1, 0.088, 0.22, 7), teamHex, 0, -0.37, 0.06, -0.52, 0, 0),
    // Thick Velcro glove wrist strap
    makePart(new THREE.BoxGeometry(0.22, 0.1, 0.2), padHex, 0, -0.46, 0.12, -0.4, 0, 0),
    // Chunky oversized goalkeeper glove (white palm facing +Z, neon backhand!)
    makePart(new THREE.BoxGeometry(0.32, 0.34, 0.13), gloveNeon, 0, -0.57, 0.11, -0.3, 0, 0),
    makePart(new THREE.BoxGeometry(0.3, 0.32, 0.12), gloveWhite, 0, -0.57, 0.21, -0.3, 0, 0),
    // Stylized rounded top fingertip cuff
    makePart(new THREE.BoxGeometry(0.31, 0.08, 0.2), gloveWhite, 0, -0.71, 0.15, -0.25, 0, 0),
  ]);
}

function buildGoalieLegGeometry(teamHex) {
  // Sturdy keeper pants + knee pad + striped sock + wide cleat (sole at y = -0.82).
  const pantsHex = '#151c2c';
  const hiHex = '#ffe600';
  const soleHex = '#0f172a';
  return mergeColoredParts([
    makePart(new THREE.CylinderGeometry(0.16, 0.145, 0.38, 7), pantsHex, 0, -0.18, 0),
    makePart(new THREE.SphereGeometry(0.125, 6, 5), '#334155', 0, -0.38, 0.035),
    makePart(new THREE.CylinderGeometry(0.125, 0.095, 0.28, 7), teamHex, 0, -0.53, -0.01),
    makePart(new THREE.CylinderGeometry(0.126, 0.118, 0.05, 7), hiHex, 0, -0.45, -0.01),
    makePart(new THREE.BoxGeometry(0.2, 0.13, 0.34), '#f8fafc', 0, -0.72, 0.07),
    makePart(new THREE.BoxGeometry(0.19, 0.09, 0.16), teamHex, 0, -0.735, 0.21),
    makePart(new THREE.BoxGeometry(0.21, 0.05, 0.39), soleHex, 0, -0.795, 0.085),
  ]);
}

function buildPlayerHeadGeometry() {
  // Sculpted stylized low-poly soccer head + jaw/chin + nose + ears + sporty hair swoop + eyes & angled brows (+Z forward).
  const skinHex = '#f5c29b';
  const earHex = '#eab48d';
  const hairDark = '#241a15';
  const hairSwoop = '#3b291f';
  return mergeColoredParts([
    // Main sculpted cranium & tapered athletic jaw/chin
    makePart(new THREE.SphereGeometry(0.32, 10, 8), skinHex, 0, 0.04, 0, 0, 0, 0, 0.95, 1.03, 1.02),
    makePart(new THREE.BoxGeometry(0.34, 0.19, 0.26), skinHex, 0, -0.14, 0.07, 0.16, 0, 0),
    // Nose bridge facing +Z
    makePart(new THREE.ConeGeometry(0.056, 0.12, 4), '#e5a882', 0, -0.005, 0.335, Math.PI * 0.45, 0, 0),
    // Left & right ears
    makePart(new THREE.SphereGeometry(0.075, 6, 5), earHex, -0.3, 0.01, -0.02, 0, 0, 0, 0.52, 1.0, 0.78),
    makePart(new THREE.SphereGeometry(0.075, 6, 5), earHex, 0.3, 0.01, -0.02, 0, 0, 0, 0.52, 1.0, 0.78),
    // Sporty hair cap + tapered back + dynamic swept front quiff
    makePart(new THREE.SphereGeometry(0.335, 9, 6), hairDark, 0, 0.175, -0.035, 0, 0, 0, 0.97, 0.74, 1.04),
    makePart(new THREE.BoxGeometry(0.46, 0.24, 0.22), hairDark, 0, 0.055, -0.23),
    makePart(new THREE.BoxGeometry(0.37, 0.13, 0.24), hairSwoop, 0.03, 0.295, 0.19, -0.3, 0, -0.18),
    makePart(new THREE.BoxGeometry(0.18, 0.09, 0.14), hairSwoop, -0.12, 0.27, 0.23, -0.26, 0, 0.2),
    // Expressive eyes (white sclera + dark pupils)
    makePart(new THREE.BoxGeometry(0.11, 0.1, 0.04), '#f8fafc', -0.115, 0.05, 0.295),
    makePart(new THREE.BoxGeometry(0.11, 0.1, 0.04), '#f8fafc', 0.115, 0.05, 0.295),
    makePart(new THREE.BoxGeometry(0.062, 0.076, 0.046), '#0f172a', -0.11, 0.045, 0.312),
    makePart(new THREE.BoxGeometry(0.062, 0.076, 0.046), '#0f172a', 0.11, 0.045, 0.312),
    // Determined angled brows
    makePart(new THREE.BoxGeometry(0.14, 0.04, 0.046), '#1d1511', -0.12, 0.138, 0.308, 0, 0, -0.22),
    makePart(new THREE.BoxGeometry(0.14, 0.04, 0.046), '#1d1511', 0.12, 0.138, 0.308, 0, 0, 0.22),
    // Determined grin/mouth
    makePart(new THREE.BoxGeometry(0.13, 0.03, 0.036), '#b86852', 0, -0.105, 0.268),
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

function drawShotMeter(canvas, params) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  ctx.clearRect(0, 0, W, H);

  const {
    ratio = 0,
    shotType = 'power',
    isMegaReady = false,
    awfulEarlyEnd = 0.24,
    greenStart = 0.64,
    greenEnd = 0.88,
    overcharge = 0.94,
    aimZ = 0,
    flashMode = '',
    flashLabel = '',
    flashSub = '',
    pulsePhase = 0,
  } = params;

  const meta = getShotMeta(shotType);
  const clamped = Math.max(0, Math.min(1, ratio));
  const inAwfulEarly = clamped < awfulEarlyEnd;
  const inGreen = clamped >= greenStart && clamped <= greenEnd;
  const isLate = clamped >= overcharge;
  const isLateYellow = clamped > greenEnd && clamped < overcharge;
  const isMegaActive = isMegaReady && shotType === 'power';
  const isBlunderFlash = flashMode === 'blunder' || flashMode === 'late';

  // Curved NBA 2K side-bracket arc on the left hugging the shooter, opening right for badges.
  const cx = 148;
  const cy = 128;
  const r = 88;
  const a0 = (112 * Math.PI) / 180; // bottom (0%)
  const a1 = (248 * Math.PI) / 180; // top (100%)
  const angAt = (t) => a0 + (a1 - a0) * Math.max(0, Math.min(1, t));

  ctx.save();
  ctx.lineCap = 'round';

  // Outer glow ring during flashes, sweet spot, or danger zones.
  if (flashMode === 'green') {
    ctx.beginPath();
    ctx.arc(cx, cy, r, a0, a1, false);
    ctx.strokeStyle = 'rgba(0, 255, 102, 0.58)';
    ctx.lineWidth = 50;
    ctx.stroke();
  } else if (flashMode === 'yellow') {
    ctx.beginPath();
    ctx.arc(cx, cy, r, a0, a1, false);
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.45)';
    ctx.lineWidth = 46;
    ctx.stroke();
  } else if (isBlunderFlash) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, a0, a1, false);
    ctx.strokeStyle = pulsePhase > 0 ? 'rgba(255, 42, 42, 0.62)' : 'rgba(217, 38, 38, 0.38)';
    ctx.lineWidth = 50;
    ctx.stroke();
  } else if (inGreen) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, angAt(greenStart), angAt(greenEnd), false);
    ctx.strokeStyle = isMegaActive ? 'rgba(255, 230, 0, 0.58)' : 'rgba(0, 255, 102, 0.48)';
    ctx.lineWidth = 44;
    ctx.stroke();
  } else if (isLate || inAwfulEarly) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, a0, a1, false);
    ctx.strokeStyle = pulsePhase > 0 ? 'rgba(255, 42, 42, 0.42)' : 'rgba(217, 38, 38, 0.24)';
    ctx.lineWidth = 44;
    ctx.stroke();
  }

  // Thick dark navy arc outline backdrop.
  ctx.beginPath();
  ctx.arc(cx, cy, r, a0, a1, false);
  ctx.strokeStyle = 'rgba(7, 12, 24, 0.95)';
  ctx.lineWidth = 38;
  ctx.stroke();

  // Translucent inner track.
  ctx.beginPath();
  ctx.arc(cx, cy, r, a0, a1, false);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 24;
  ctx.stroke();

  if (flashMode === 'green') {
    // Blinding neon-green full arc splash!
    ctx.beginPath();
    ctx.arc(cx, cy, r, a0, a1, false);
    ctx.strokeStyle = '#00ff66';
    ctx.lineWidth = 26;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, r, a0, a1, false);
    ctx.strokeStyle = '#eafff3';
    ctx.lineWidth = 9;
    ctx.stroke();
  } else if (flashMode === 'yellow') {
    // Crisp amber yellow arc flash!
    ctx.beginPath();
    ctx.arc(cx, cy, r, a0, a1, false);
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 26;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, r, a0, a1, false);
    ctx.strokeStyle = '#fef9c3';
    ctx.lineWidth = 7;
    ctx.stroke();
  } else if (isBlunderFlash) {
    // Flashing red blunder splash!
    ctx.beginPath();
    ctx.arc(cx, cy, r, a0, a1, false);
    ctx.strokeStyle = pulsePhase > 0 ? '#ff2a2a' : '#b91c1c';
    ctx.lineWidth = 28;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, r, a0, a1, false);
    ctx.strokeStyle = '#fecaca';
    ctx.lineWidth = 6;
    ctx.stroke();
  } else {
    ctx.lineCap = 'butt';

    const aeA = angAt(awfulEarlyEnd);
    const gStartA = angAt(greenStart);
    const gEndA = angAt(greenEnd);
    const ocA = angAt(overcharge);

    // Band 1 (0% .. awfulEarlyEnd): Dark Red (Awful Early danger!)
    ctx.beginPath();
    ctx.arc(cx, cy, r, a0, aeA, false);
    ctx.strokeStyle = inAwfulEarly && pulsePhase > 0 ? '#ff2a2a' : '#d92626';
    ctx.lineWidth = inAwfulEarly ? 26 : 23;
    ctx.stroke();

    // Band 2 (awfulEarlyEnd .. greenStart): Amber/Yellow (Early Yellow)
    if (greenStart > awfulEarlyEnd) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, aeA, gStartA, false);
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = (!inAwfulEarly && !inGreen && !isLateYellow && !isLate) ? 25 : 22;
      ctx.stroke();
    }

    // Band 3 (greenStart .. greenEnd): BLAZING NEON GREEN sweet spot (gold/green flash for Mega Power!)
    ctx.beginPath();
    ctx.arc(cx, cy, r, gStartA, gEndA, false);
    ctx.strokeStyle = isMegaActive ? (pulsePhase > 0 ? '#ffe600' : '#00ff66') : '#00ff66';
    ctx.lineWidth = inGreen ? 29 : 25;
    ctx.stroke();

    if (inGreen) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, gStartA, gEndA, false);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
      ctx.lineWidth = 8;
      ctx.stroke();
    }

    // Band 4 (greenEnd .. overcharge): Amber/Yellow (Late Yellow sliver!)
    if (overcharge > greenEnd) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, gEndA, ocA, false);
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = isLateYellow ? 26 : 22;
      ctx.stroke();
    }

    // Band 5 (overcharge .. 100%): Flashing Bright Red (Awful Late danger!)
    ctx.beginPath();
    ctx.arc(cx, cy, r, ocA, a1, false);
    ctx.strokeStyle = pulsePhase > 0 || isLate ? '#ff2a2a' : '#ff6b6b';
    ctx.lineWidth = isLate ? 29 : 24;
    ctx.stroke();

    // Subtle dark dividers at awfulEarlyEnd & overcharge.
    [awfulEarlyEnd, overcharge].forEach((tVal) => {
      const ang = angAt(tVal);
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      ctx.beginPath();
      ctx.moveTo(cx + ca * (r - 14), cy + sa * (r - 14));
      ctx.lineTo(cx + ca * (r + 14), cy + sa * (r + 14));
      ctx.strokeStyle = '#070c18';
      ctx.lineWidth = 3;
      ctx.stroke();
    });

    // Crisp white boundary ticks framing the Green sweet spot.
    [greenStart, greenEnd].forEach((tVal) => {
      const ang = angAt(tVal);
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      ctx.beginPath();
      ctx.moveTo(cx + ca * (r - 18), cy + sa * (r - 18));
      ctx.lineTo(cx + ca * (r + 18), cy + sa * (r + 18));
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4.2;
      ctx.stroke();
    });

    // Live animated needle pointer.
    const na = angAt(clamped);
    const nca = Math.cos(na);
    const nsa = Math.sin(na);
    const needleColor = (isLate || inAwfulEarly) ? '#ff2a2a' : inGreen ? '#00ff66' : '#fef08a';

    // Dark-outlined radial bar across arc.
    ctx.beginPath();
    ctx.moveTo(cx + nca * (r - 22), cy + nsa * (r - 22));
    ctx.lineTo(cx + nca * (r + 22), cy + nsa * (r + 22));
    ctx.strokeStyle = '#070c18';
    ctx.lineWidth = 10;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(cx + nca * (r - 19), cy + nsa * (r - 19));
    ctx.lineTo(cx + nca * (r + 19), cy + nsa * (r + 19));
    ctx.strokeStyle = needleColor;
    ctx.lineWidth = 5;
    ctx.stroke();

    // Outward pointer dot on the inner cavity side.
    ctx.beginPath();
    ctx.arc(cx + nca * (r - 24), cy + nsa * (r - 24), 6.5, 0, Math.PI * 2);
    ctx.fillStyle = needleColor;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#070c18';
    ctx.stroke();
  }

  ctx.restore();

  // Right-side badge / popping release label inside the open crescent cavity.
  const bx = 178;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (flashMode === 'green') {
    const headline = flashLabel || 'GREEN!';
    ctx.font = '900 40px Impact, "Arial Black", system-ui, sans-serif';
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#052e16';
    ctx.strokeText(headline, bx - 6, 118);
    ctx.fillStyle = '#00ff66';
    ctx.fillText(headline, bx - 6, 118);

    if (flashSub) {
      const subText = flashSub.slice(0, 16);
      ctx.font = '900 13px system-ui, sans-serif';
      const subW = Math.min(156, Math.max(96, ctx.measureText(subText).width + 20));
      ctx.fillStyle = 'rgba(5, 46, 22, 0.92)';
      roundRect(ctx, bx - 6 - subW * 0.5, 144, subW, 28, 9);
      ctx.fill();
      ctx.strokeStyle = '#00ff66';
      ctx.lineWidth = 2.5;
      roundRect(ctx, bx - 6 - subW * 0.5, 144, subW, 28, 9);
      ctx.stroke();
      ctx.fillStyle = '#eafff3';
      ctx.fillText(subText, bx - 6, 159);
    }
    return;
  }

  if (isBlunderFlash) {
    const headline = flashLabel || 'WHIFF!';
    ctx.font = '900 36px Impact, "Arial Black", system-ui, sans-serif';
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#450a0a';
    ctx.strokeText(headline, bx - 6, 118);
    ctx.fillStyle = pulsePhase > 0 ? '#ffe600' : '#ff3b30';
    ctx.fillText(headline, bx - 6, 118);
    const subText = (flashSub || 'AWFUL RELEASE').slice(0, 16);
    ctx.font = '900 13px system-ui, sans-serif';
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#070c18';
    ctx.strokeText(subText, bx - 6, 150);
    ctx.fillStyle = '#fecaca';
    ctx.fillText(subText, bx - 6, 150);
    return;
  }

  if (flashMode === 'yellow' || flashMode === 'early') {
    const headline = flashLabel || 'EARLY';
    ctx.font = '900 30px Impact, "Arial Black", system-ui, sans-serif';
    ctx.lineWidth = 7;
    ctx.strokeStyle = '#422006';
    ctx.strokeText(headline, bx - 6, 120);
    ctx.fillStyle = '#facc15';
    ctx.fillText(headline, bx - 6, 120);
    const subText = (flashSub || 'ALMOST GREEN!').slice(0, 16);
    ctx.font = '900 12.5px system-ui, sans-serif';
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#070c18';
    ctx.strokeText(subText, bx - 6, 150);
    ctx.fillStyle = '#fef9c3';
    ctx.fillText(subText, bx - 6, 150);
    return;
  }

  // Active charging strike badge.
  const badgeText = isMegaActive ? 'MEGA!' : meta.label;
  const badgeBorder = isMegaActive
    ? '#ffe600'
    : inGreen
      ? '#00ff66'
      : (isLate || inAwfulEarly)
        ? '#ff2a2a'
        : '#facc15';
  const pillW = 122;
  const pillH = 38;
  const pillX = bx - 8 - pillW * 0.5;
  const pillY = 104;

  ctx.fillStyle = 'rgba(7, 12, 24, 0.92)';
  roundRect(ctx, pillX, pillY, pillW, pillH, 11);
  ctx.fill();
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = badgeBorder;
  roundRect(ctx, pillX, pillY, pillW, pillH, 11);
  ctx.stroke();

  ctx.font = '900 22px Impact, "Arial Black", system-ui, sans-serif';
  ctx.fillStyle = isMegaActive ? '#ffe600' : (inGreen ? '#00ff66' : meta.color);
  ctx.fillText(badgeText, pillX + pillW * 0.5, pillY + pillH * 0.5 + 1);

  // Subtle status / aim corner indicator underneath the badge.
  ctx.font = '900 14px system-ui, sans-serif';
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#070c18';
  if (inGreen) {
    ctx.strokeText('RELEASE!', pillX + pillW * 0.5, 159);
    ctx.fillStyle = '#00ff66';
    ctx.fillText('RELEASE!', pillX + pillW * 0.5, 159);
  } else if (isLate) {
    ctx.strokeText('TOO LATE!', pillX + pillW * 0.5, 159);
    ctx.fillStyle = '#ff2a2a';
    ctx.fillText('TOO LATE!', pillX + pillW * 0.5, 159);
  } else if (inAwfulEarly) {
    ctx.strokeText('TOO EARLY!', pillX + pillW * 0.5, 159);
    ctx.fillStyle = '#ff5555';
    ctx.fillText('TOO EARLY!', pillX + pillW * 0.5, 159);
  } else if (isLateYellow) {
    ctx.strokeText('SLIGHT LATE', pillX + pillW * 0.5, 159);
    ctx.fillStyle = '#facc15';
    ctx.fillText('SLIGHT LATE', pillX + pillW * 0.5, 159);
  } else {
    const aimArrow = aimZ < -0.18 ? '▲ UP' : aimZ > 0.18 ? '▼ DN' : '↑↓ AIM';
    ctx.strokeText(aimArrow, pillX + pillW * 0.5, 159);
    ctx.fillStyle = '#fde047';
    ctx.fillText(aimArrow, pillX + pillW * 0.5, 159);
  }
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
    this.pitchHalfLength = 24.0;
    this.goalHalfWidth = 4.5;
    this.goalHeight = 3.8;
    this.defaultBallRadius = 0.6;
    this.goalieMaxStamina = 100.0;
    this.runSpeed = 12.5;
    this.shotChargeTimeSec = 0.72;
    this.awfulEarlyEnd = 0.24;
    this.greenZoneStart = 0.64;
    this.greenZoneEnd = 0.88;
    this.overchargeThreshold = 0.94;
    this.curlerSpin = 22.0;
    this.trivelaSpin = 27.0;
    this.greenCurveBonus = 1.65;
    this.chipArcVel = 14.2;
    this.goalAimSweepSpeed = 2.4;

    this._time = 0;
    this._localPlayerId = '';
    this._localPreview = {
      shootHeld: false,
      chargeTime: 0,
      shotType: 'power',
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
    this._meterFlash = {
      timer: 0,
      maxTimer: 0.7,
      mode: '',
      label: '',
      sub: '',
      shotType: 'power',
      x: 0,
      z: 0,
    };
    this._lastMeterSig = '';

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
      chargeRing: new THREE.RingGeometry(1.18, 1.48, 24),
      jockeyRing: new THREE.RingGeometry(1.74, 1.96, 28),
      goalTargetRing: new THREE.RingGeometry(0.56, 0.86, 24),
      previewDot: new THREE.SphereGeometry(0.21, 8, 6),
      shockwave: new THREE.RingGeometry(0.72, 1.0, 28),
      shadow: new THREE.CircleGeometry(1, 14),
      star: new THREE.OctahedronGeometry(0.18, 0),
      particle: new THREE.BoxGeometry(1, 1, 1),
      hats: buildHatGeometries(),
    };
    this._geoms.localRing.rotateX(-Math.PI / 2);
    this._geoms.chargeRing.rotateX(-Math.PI / 2);
    this._geoms.jockeyRing.rotateX(-Math.PI / 2);
    this._geoms.goalTargetRing.rotateY(Math.PI / 2);
    this._geoms.shadow.rotateX(-Math.PI / 2);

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
      goalTargetRing: new THREE.MeshBasicMaterial({
        color: 0x00ff66,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthTest: false,
        depthWrite: false,
      }),
      localRing: new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
      chargeRing: new THREE.MeshBasicMaterial({
        color: 0xffd60a,
        transparent: true,
        opacity: 0.85,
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

    // Local player ring & charge ring (reused singletons).
    this.localRing = new THREE.Mesh(this._geoms.localRing, this._mats.localRing);
    this.localRing.position.y = 0.04;
    this.localRing.visible = false;
    this.group.add(this.localRing);

    this.chargeRing = new THREE.Mesh(this._geoms.chargeRing, this._mats.chargeRing);
    this.chargeRing.position.y = 0.05;
    this.chargeRing.visible = false;
    this.group.add(this.chargeRing);

    // Prevalent NBA 2K-style 3D Curved Arc Shot Meter Sprite (1 draw call when visible).
    this._shotMeterCanvas = document.createElement('canvas');
    this._shotMeterCanvas.width = 256;
    this._shotMeterCanvas.height = 256;
    this._shotMeterTex = new THREE.CanvasTexture(this._shotMeterCanvas);
    this._shotMeterTex.colorSpace = THREE.SRGBColorSpace;
    this._shotMeterMat = new THREE.SpriteMaterial({
      map: this._shotMeterTex,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    this._shotMeterSprite = new THREE.Sprite(this._shotMeterMat);
    this._shotMeterSprite.scale.set(2.9, 2.9, 1);
    this._shotMeterSprite.renderOrder = 25;
    this._shotMeterSprite.visible = false;
    this.group.add(this._shotMeterSprite);

    // Live curved trajectory preview dots (1 InstancedMesh draw call when visible).
    this._previewDotsMesh = new THREE.InstancedMesh(
      this._geoms.previewDot,
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.92,
        depthTest: false,
        depthWrite: false,
      }),
      PREVIEW_DOT_COUNT
    );
    this._previewDotsMesh.frustumCulled = false;
    this._previewDotsMesh.renderOrder = 14;
    this._previewDotsMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this._previewDotsMesh.visible = false;
    this._previewDotsMesh.count = 0;
    this.group.add(this._previewDotsMesh);

    // Glowing goal-line target ring (1 draw call when visible).
    this._goalTargetRing = new THREE.Mesh(this._geoms.goalTargetRing, this._mats.goalTargetRing);
    this._goalTargetRing.renderOrder = 15;
    this._goalTargetRing.visible = false;
    this.group.add(this._goalTargetRing);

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

    // Pre-initialize instanceColor buffer for trajectory preview dots (1 draw call).
    for (let i = 0; i < PREVIEW_DOT_COUNT; i++) {
      this._previewDotsMesh.setMatrixAt(i, this._dummy.matrix);
      this._previewDotsMesh.setColorAt(i, this._tmpColor.setHex(0xffffff));
    }
    this._previewDotsMesh.instanceMatrix.needsUpdate = true;
    if (this._previewDotsMesh.instanceColor) this._previewDotsMesh.instanceColor.needsUpdate = true;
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

    // Articulated upper body pivoted at waist (y = 0.78) for sprint lean, twist, wind-up & idle breathing!
    const spinePivot = new THREE.Group();
    spinePivot.position.set(0, 0.78, 0);
    bodyPivot.add(spinePivot);

    // 1 merged vertex-colored torso mesh (chest + collar + stripe + shoulder caps + shorts waist + neck).
    const torso = new THREE.Mesh(this._geoms.torsoTeam[team], this._mats.actor);
    spinePivot.add(torso);

    // Shoulder-pivoted arms (1 merged mesh each: sleeve + cuff + forearm + hand).
    const leftArmPivot = new THREE.Group();
    leftArmPivot.position.set(-0.37, 0.46, 0);
    const leftArm = new THREE.Mesh(this._geoms.armTeam[team], this._mats.actor);
    leftArmPivot.add(leftArm);
    spinePivot.add(leftArmPivot);

    const rightArmPivot = new THREE.Group();
    rightArmPivot.position.set(0.37, 0.46, 0);
    const rightArm = new THREE.Mesh(this._geoms.armTeam[team], this._mats.actor);
    rightArmPivot.add(rightArm);
    spinePivot.add(rightArmPivot);

    // Expressive sculpted soccer head inside spinePivot.
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.68, 0);
    const headMesh = new THREE.Mesh(this._geoms.head, this._mats.head);
    headGroup.add(headMesh);
    spinePivot.add(headGroup);

    // Hat mesh (swapped cleanly without allocating geometry!).
    const hatMesh = new THREE.Mesh(this._geoms.hats.traffic_cone, this._mats.hat);
    hatMesh.position.y = 0.36;
    hatMesh.visible = false;
    headGroup.add(hatMesh);

    // Hip-pivoted full legs (1 merged mesh each: shorts cuff + thigh/knee + striped sock + cleat reaching sole y = -0.78!).
    const leftLegPivot = new THREE.Group();
    leftLegPivot.position.set(-0.17, 0.78, 0);
    const leftLeg = new THREE.Mesh(this._geoms.legTeam[team], this._mats.actor);
    leftLegPivot.add(leftLeg);
    bodyPivot.add(leftLegPivot);

    const rightLegPivot = new THREE.Group();
    rightLegPivot.position.set(0.17, 0.78, 0);
    const rightLeg = new THREE.Mesh(this._geoms.legTeam[team], this._mats.actor);
    rightLegPivot.add(rightLeg);
    bodyPivot.add(rightLegPivot);

    // Boss Mode floating golden crown (stays upright above headGroup).
    const bossCrown = new THREE.Mesh(this._geoms.hats.crown, this._mats.bossCrown);
    bossCrown.scale.set(1.32, 1.32, 1.32);
    bossCrown.position.y = 2.25;
    bossCrown.visible = false;
    root.add(bossCrown);

    // Floating name tag sprite.
    const nameCanvas = makeNameplateCanvas(info.name, teamHex, info.isBoss);
    const nameTex = new THREE.CanvasTexture(nameCanvas);
    nameTex.colorSpace = THREE.SRGBColorSpace;
    const nameMat = new THREE.SpriteMaterial({ map: nameTex, transparent: true, depthTest: false });
    const nameSprite = new THREE.Sprite(nameMat);
    nameSprite.scale.set(3.2, 0.8, 1);
    nameSprite.position.set(0, 2.55, 0);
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
    bubbleSprite.position.set(0, 3.65, 0);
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
      z: 0,
      rot: 0,
      prevRot: 0,
      rotInit: false,
      smoothRoll: 0,
      headYaw: 0,
      stridePhase: Math.random() * Math.PI * 2,
      kickAnimTimer: 0,
      kickStyle: 'power',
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
      prevTurbo: 100,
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
    spinePivot.position.set(0, 0.82, 0);
    bodyPivot.add(spinePivot);

    const torso = new THREE.Mesh(this._geoms.goalieTorsoTeam[t], bodyMat);
    spinePivot.add(torso);

    const leftArmPivot = new THREE.Group();
    leftArmPivot.position.set(-0.49, 0.52, 0);
    const leftArm = new THREE.Mesh(this._geoms.goalieArmTeam[t], bodyMat);
    leftArmPivot.add(leftArm);
    spinePivot.add(leftArmPivot);

    const rightArmPivot = new THREE.Group();
    rightArmPivot.position.set(0.49, 0.52, 0);
    const rightArm = new THREE.Mesh(this._geoms.goalieArmTeam[t], bodyMat);
    rightArmPivot.add(rightArm);
    spinePivot.add(rightArmPivot);

    const head = new THREE.Mesh(this._geoms.goalieHead, this._mats.head);
    head.position.set(0, 0.78, 0);
    spinePivot.add(head);

    const leftLegPivot = new THREE.Group();
    leftLegPivot.position.set(-0.22, 0.82, 0);
    const leftLeg = new THREE.Mesh(this._geoms.goalieLegTeam[t], bodyMat);
    leftLegPivot.add(leftLeg);
    bodyPivot.add(leftLegPivot);

    const rightLegPivot = new THREE.Group();
    rightLegPivot.position.set(0.22, 0.82, 0);
    const rightLeg = new THREE.Mesh(this._geoms.goalieLegTeam[t], bodyMat);
    rightLegPivot.add(rightLeg);
    bodyPivot.add(rightLegPivot);

    // Floating stamina / KO / RAGE bar sprite.
    const barCanvas = document.createElement('canvas');
    barCanvas.width = 128;
    barCanvas.height = 36;
    drawStaminaBar(barCanvas, 1.0, false, false);
    const barTex = new THREE.CanvasTexture(barCanvas);
    barTex.colorSpace = THREE.SRGBColorSpace;
    const barMat = new THREE.SpriteMaterial({ map: barTex, transparent: true, depthTest: false });
    const barSprite = new THREE.Sprite(barMat);
    barSprite.scale.set(2.3, 0.65, 1);
    barSprite.position.set(0, 2.75, 0);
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
      x: t === 0 ? -22.5 : 22.5,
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
        if (Number.isFinite(ds.shotChargeTimeSec) && ds.shotChargeTimeSec > 0.1) {
          this.shotChargeTimeSec = ds.shotChargeTimeSec;
        }
        if (Number.isFinite(ds.awfulEarlyEnd) && ds.awfulEarlyEnd >= 0 && ds.awfulEarlyEnd < 1) {
          this.awfulEarlyEnd = ds.awfulEarlyEnd;
        }
        if (Number.isFinite(ds.greenZoneStart) && ds.greenZoneStart >= 0 && ds.greenZoneStart < 1) {
          this.greenZoneStart = ds.greenZoneStart;
        }
        if (Number.isFinite(ds.greenZoneEnd) && ds.greenZoneEnd > this.greenZoneStart && ds.greenZoneEnd <= 1) {
          this.greenZoneEnd = ds.greenZoneEnd;
        }
        if (Number.isFinite(ds.overchargeThreshold) && ds.overchargeThreshold > 0 && ds.overchargeThreshold <= 1) {
          this.overchargeThreshold = ds.overchargeThreshold;
        }
        if (Number.isFinite(ds.curlerSpin)) this.curlerSpin = ds.curlerSpin;
        if (Number.isFinite(ds.trivelaSpin)) this.trivelaSpin = ds.trivelaSpin;
        if (Number.isFinite(ds.greenCurveBonus) && ds.greenCurveBonus > 0) this.greenCurveBonus = ds.greenCurveBonus;
        if (Number.isFinite(ds.chipArcVel)) this.chipArcVel = ds.chipArcVel;
        if (Number.isFinite(ds.goalAimSweepSpeed)) this.goalAimSweepSpeed = ds.goalAimSweepSpeed;
      }
      if (cfg.goalie && Number.isFinite(cfg.goalie.maxStamina) && cfg.goalie.maxStamina > 0) {
        this.goalieMaxStamina = cfg.goalie.maxStamina;
      }
      if (cfg.player && Number.isFinite(cfg.player.runSpeed) && cfg.player.runSpeed > 0) {
        this.runSpeed = cfg.player.runSpeed;
      }
    }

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
    const held = Boolean(preview.shootHeld);
    const chargeTime = Number.isFinite(preview.chargeTime) ? preview.chargeTime : 0;
    const shotType = typeof preview.shotType === 'string' && SHOT_META[preview.shotType] ? preview.shotType : 'power';
    const aimZ = Number.isFinite(preview.aimZ) ? preview.aimZ : 0;

    if (this._prevLocalShootHeld && !held) {
      const localRig = this._localPlayerId ? this.players.get(this._localPlayerId) : null;
      this._lastLocalRelease = {
        time: this._time,
        shotType: this._localPreview.shotType || 'power',
        ratio: Math.min(1, this._localPreview.chargeTime / Math.max(0.1, this.shotChargeTimeSec)),
        x: localRig ? localRig.x : this._ballPos.x,
        z: localRig ? localRig.z : this._ballPos.z,
      };
    }
    this._prevLocalShootHeld = held;

    this._localPreview.shootHeld = held;
    this._localPreview.chargeTime = chargeTime;
    this._localPreview.shotType = shotType;
    this._localPreview.aimZ = aimZ;
  }

  _triggerMeterFlash(mode, shotType, label, sub, duration, x, z) {
    this._meterFlash.timer = duration;
    this._meterFlash.maxTimer = duration;
    this._meterFlash.mode = mode;
    this._meterFlash.shotType = shotType || 'power';
    this._meterFlash.label = label;
    this._meterFlash.sub = sub;
    this._meterFlash.x = Number.isFinite(x) ? x : this._ballPos.x;
    this._meterFlash.z = Number.isFinite(z) ? z : this._ballPos.z;
    this._lastMeterSig = '';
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
        if (attacker) attacker.shoveAnim = 0.26;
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
        if (ev.playerId && ev.playerId === this._localPlayerId) {
          this._triggerMeterFlash('green', 'power', 'GREEN!', 'MEGA ROCKET!', 0.72, bx, bz);
        }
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
        this._spawnShockwave(px, pz, '#00ff66', 7.4, 0.48);
        this._emitBurst(px, 0.45, pz, 30, 4, 15, ['#00ff66', '#4ade80', '#ffe600', '#ffffff'], 0.3, 0.58, 11, 10.5, 0);
        const isLocal = (ev.playerId && ev.playerId === this._localPlayerId) ||
          (!ev.playerId && this._time - this._lastLocalRelease.time < 0.45);
        if (isLocal) {
          const st = ev.shotType || this._lastLocalRelease.shotType || 'power';
          const sub = ev.bannerText || getGreenBannerText(st);
          this._triggerMeterFlash('green', st, 'GREEN!', sub, 0.72, px, pz);
        }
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
        const blunderType = ev.blunderType || 'whiff';
        const st = ev.shotType || 'power';
        const shooter = this.players.get(ev.playerId);
        if (shooter) {
          shooter.blunderAnimTimer = 0.65;
          shooter.blunderType = blunderType;
          shooter.bubbleTimer = 1.5;
          drawSpeechBubble(shooter.bubbleCanvas, ev.phrase || 'WHOA!!', true);
          shooter.bubbleTex.needsUpdate = true;
          shooter.bubbleSprite.visible = true;
        }
        const actorPos = this._resolveActorPos(ev.playerId);
        const bx = Number.isFinite(ev.x) && (ev.x !== 0 || ev.z !== 0) ? ev.x : (actorPos?.x ?? this._ballPos.x);
        const bz = Number.isFinite(ev.z) && (ev.x !== 0 || ev.z !== 0) ? ev.z : (actorPos?.z ?? this._ballPos.z);

        if (blunderType === 'whiff') {
          // Big dust cloud puff + bright spinning cartoon star sparks!
          this._emitBurst(bx, 0.25, bz, 18, 2.2, 8.2, ['#c8b58a', '#e5e7eb', '#9eb878'], 0.38, 0.56, 2.5, 3.2, 2);
          this._emitBurst(bx, 1.0, bz, 12, 3.5, 11.5, ['#ffe600', '#ff7a18', '#ffffff'], 0.28, 0.52, 10, 7.2, 0);
          this._spawnShockwave(bx, bz, '#ff7a18', 4.6, 0.36);
        } else if (blunderType === 'shank') {
          // Wild red-orange scuff sparks spraying off the boot!
          this._emitBurst(bx, 0.55, bz, 22, 4.5, 15.5, ['#ff2a2a', '#ff6b00', '#ffe600', '#ffffff'], 0.28, 0.44, 13, 6.2, 0);
          this._spawnShockwave(bx, bz, '#ff2a2a', 5.2, 0.34);
        } else {
          // Comedic tiny puff of 6 dust cubes for a trickle/scuff!
          this._emitBurst(bx, 0.2, bz, 6, 1.0, 3.8, ['#c8b58a', '#d1d5db', '#e5e7eb'], 0.28, 0.46, 3.5, 2.2, 2);
        }

        const isLocal = (ev.playerId && ev.playerId === this._localPlayerId) ||
          (!ev.playerId && this._time - this._lastLocalRelease.time < 0.45);
        if (isLocal) {
          const shortLabel = blunderType === 'shank' ? 'SHANK!' : (blunderType === 'trickle' ? 'SCUFFED!' : 'WHIFF!');
          this._triggerMeterFlash('blunder', st, shortLabel, ev.bannerText || 'AWFUL RELEASE', 0.68, bx, bz);
        }
        break;
      }
      case 'kick': {
        const st = ev.shotType || 'power';
        const q = ev.quality || '';
        const kicker = this.players.get(ev.playerId);
        if (kicker) {
          kicker.kickAnimTimer = 0.3;
          kicker.kickStyle = st;
        }
        const isLocal = (ev.playerId && ev.playerId === this._localPlayerId) ||
          (!ev.playerId && this._time - this._lastLocalRelease.time < 0.45);
        const meta = getShotMeta(st);
        const kx = Number.isFinite(ev.x) && (ev.x !== 0 || ev.z !== 0) ? ev.x : this._ballPos.x;
        const kz = Number.isFinite(ev.z) && (ev.x !== 0 || ev.z !== 0) ? ev.z : this._ballPos.z;
        if (st !== 'power' || q === 'green') {
          const colors = q === 'green'
            ? ['#00ff66', meta.color, '#ffe600', '#ffffff']
            : [meta.color, meta.altColor, '#ffffff'];
          this._emitBurst(kx, 0.55, kz, q === 'green' ? 18 : 10, 3, 11, colors, 0.24, 0.32, 6, 4.5, 0);
        }
        if (isLocal) {
          if (q === 'green' && !(this._meterFlash.timer > 0.2 && this._meterFlash.mode === 'green')) {
            this._triggerMeterFlash('green', st, 'GREEN!', getGreenBannerText(st), 0.7, kx, kz);
          } else if (q === 'late' && this._meterFlash.mode !== 'green') {
            this._triggerMeterFlash('blunder', st, 'LATE!', 'OVERCHARGED', 0.58, kx, kz);
          } else if (q === 'late_yellow' && !(this._meterFlash.timer > 0.1 && (this._meterFlash.mode === 'green' || this._meterFlash.mode === 'blunder'))) {
            this._triggerMeterFlash('yellow', st, 'SLIGHT LATE', 'SO CLOSE!', 0.48, kx, kz);
          } else if (q === 'early' && !(this._meterFlash.timer > 0.1 && (this._meterFlash.mode === 'green' || this._meterFlash.mode === 'blunder'))) {
            this._triggerMeterFlash('yellow', st, 'EARLY', 'ALMOST GREEN!', 0.48, kx, kz);
          }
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

        if (!ev.isOwnGoal && (ev.isBanger || ev.isMega)) {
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
    let chargeActive = false;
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
      const pz = Number.isFinite(sp.z) ? sp.z : 0;
      const pvx = Number.isFinite(sp.vx) ? sp.vx : 0;
      const pvz = Number.isFinite(sp.vz) ? sp.vz : 0;
      const rot = Number.isFinite(sp.rot) ? sp.rot : 0;
      const speed = Math.hypot(pvx, pvz);
      const pState = sp.state || 'NORMAL';

      rig.x = px;
      rig.z = pz;
      rig.rot = rot;
      if (pState !== rig.prevState) {
        rig.prevState = pState;
        rig.stateTime = 0;
      } else {
        rig.stateTime += safeDt;
      }
      rig.state = pState;
      rig.stun = Number.isFinite(sp.stun) ? sp.stun : 0;
      rig.fire = Boolean(sp.fire);

      // Boss Mode rig scaling & Big Head Mode head scaling (headGroup lives inside spinePivot at y=0.78).
      const baseScale = rig.isBoss ? this.bossScale : 1.0;
      rig.root.scale.setScalar(baseScale);
      rig.headGroup.scale.setScalar(this.headScale);

      const headOffsetY = 0.68 + (this.headScale - 1.0) * 0.34;
      rig.headGroup.position.y = headOffsetY;
      const topY = 0.78 + headOffsetY + 0.52 * this.headScale;
      if (rig.isBoss) {
        rig.bossCrown.visible = true;
        rig.bossCrown.position.y = topY + 0.38 + Math.sin(this._time * 4.5 + i) * 0.1;
        rig.bossCrown.rotation.y += safeDt * 2.4;
      } else {
        rig.bossCrown.visible = false;
      }
      rig.nameSprite.position.y = rig.isBoss ? topY + 1.24 : topY + 0.56;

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
      const targetBank = pState === 'NORMAL'
        ? Math.max(-0.4, Math.min(0.4, -yawVel * 0.048 * Math.min(1, speed / 4.0)))
        : 0;
      rig.smoothRoll += (targetBank - rig.smoothRoll) * (1 - Math.exp(-safeDt * 12));

      // Advance procedural action timers.
      if (rig.kickAnimTimer > 0) rig.kickAnimTimer = Math.max(0, rig.kickAnimTimer - safeDt);
      if (rig.blunderAnimTimer > 0) rig.blunderAnimTimer = Math.max(0, rig.blunderAnimTimer - safeDt);
      if (rig.shoveAnim > 0) rig.shoveAnim = Math.max(0, rig.shoveAnim - safeDt);

      // Compute shot-charging state (0ms local prediction when owning the ball!).
      const isLocalCharge = localPlayerId && sp.id === localPlayerId && this._localPreview.shootHeld && Boolean(ball && ball.owner === localPlayerId);
      const activeChargeSec = isLocalCharge ? this._localPreview.chargeTime : (Number.isFinite(sp.charge) ? sp.charge : 0);
      const isChargingShot = pState === 'NORMAL' && activeChargeSec > 0.02;
      const chargeRatio = Math.max(0, Math.min(1, activeChargeSec / Math.max(0.1, this.shotChargeTimeSec)));
      const activeShotType = isLocalCharge ? this._localPreview.shotType : (sp.shotType || 'power');

      // Reset articulated hierarchy baseline cleanly each frame.
      let hopY = 0;
      let pitchX = 0;
      let spinY = 0;
      let rollZ = 0;
      let bodyScaleY = 1.0;

      rig.spinePivot.position.set(0, 0.78, 0);
      rig.spinePivot.rotation.set(0, 0, 0);
      rig.spinePivot.scale.set(1, 1, 1);
      rig.leftLegPivot.position.set(-0.17, 0.78, 0);
      rig.rightLegPivot.position.set(0.17, 0.78, 0);
      rig.leftLegPivot.rotation.set(0, 0, 0);
      rig.rightLegPivot.rotation.set(0, 0, 0);
      rig.leftArmPivot.position.set(-0.37, 0.46, 0);
      rig.rightArmPivot.position.set(0.37, 0.46, 0);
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
      } else if (pState === 'BELLY_FLOP') {
        pitchX = Math.PI * 0.5;
        hopY = 0.24;
        rollZ = Math.sin(this._time * 28 + i) * 0.14;
        if (rig.blunderAnimTimer > 0 && rig.blunderType === 'whiff') {
          // Wild Charlie Brown whiff topple: spin + kick both legs helplessly in the air!
          const flail = Math.sin(this._time * 36 + i);
          rollZ += flail * 0.25;
          spinY += (1.0 - rig.blunderAnimTimer / 0.65) * Math.PI * 0.85;
          rig.leftLegPivot.rotation.x = 0.45 + flail * 0.72;
          rig.rightLegPivot.rotation.x = 0.45 - flail * 0.72;
          rig.leftArmPivot.rotation.set(-1.35 + flail * 0.6, 0, -0.85);
          rig.rightArmPivot.rotation.set(-1.35 - flail * 0.6, 0, 0.85);
        } else {
          rig.leftArmPivot.rotation.set(-1.1, 0, -0.75);
          rig.rightArmPivot.rotation.set(-1.1, 0, 0.75);
          rig.leftLegPivot.rotation.x = 0.22;
          rig.rightLegPivot.rotation.x = 0.12;
        }
      } else if (pState === 'STUNNED') {
        rig.spinePivot.rotation.x = -0.34;
        rig.spinePivot.rotation.z = Math.sin(this._time * 16 + i) * 0.24;
        rollZ = Math.sin(this._time * 10 + i) * 0.1;
        rig.leftArmPivot.rotation.set(0.2, 0, -0.55 + Math.sin(this._time * 14) * 0.18);
        rig.rightArmPivot.rotation.set(0.2, 0, 0.55 - Math.sin(this._time * 14) * 0.18);
        rig.leftLegPivot.rotation.z = -0.14;
        rig.rightLegPivot.rotation.z = 0.14;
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
        hopY = Number.isFinite(sp.y) && sp.y > 0.1 ? sp.y : Math.max(0, Math.sin(hFrac * Math.PI)) * 1.15;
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
          rig.spinePivot.rotation.x = (rig.kickStyle === 'chip' ? -0.18 : 0.26) * whip;
          rig.leftArmPivot.rotation.set(0.85 * whip, 0, -0.58);
          rig.rightArmPivot.rotation.set(-0.52 * whip, 0, 0.36);
          hopY += whip * 0.1;
        } else if (isChargingShot) {
          // Dramatic shot charging wind-up tailored per shot type!
          rig.leftLegPivot.rotation.x = -0.42;
          rig.rightLegPivot.rotation.x = 0.35 + chargeRatio * 1.15;
          if (activeShotType === 'curler') {
            rig.spinePivot.rotation.y = -0.55;
            rig.spinePivot.rotation.z = -0.16;
            rig.spinePivot.rotation.x = 0.12 + chargeRatio * 0.12;
          } else if (activeShotType === 'trivela') {
            rig.spinePivot.rotation.y = 0.45;
            rig.spinePivot.rotation.z = 0.24;
            rig.spinePivot.rotation.x = 0.1 + chargeRatio * 0.1;
          } else if (activeShotType === 'chip') {
            rig.spinePivot.rotation.y = -0.22;
            rig.spinePivot.rotation.x = -0.18 - chargeRatio * 0.14;
          } else {
            rig.spinePivot.rotation.y = -0.35;
            rig.spinePivot.rotation.x = 0.12 + chargeRatio * 0.18;
          }
          rig.leftArmPivot.rotation.set(-0.35, 0, -0.84);
          rig.rightArmPivot.rotation.set(0.42, 0, 0.72);
          hopY -= 0.05 * chargeRatio;
        } else if (speed < 0.8) {
          // Idle: gentle athletic ready bounce, breathing chest pulse, subtle sway & ball glance!
          const bounce = Math.sin(this._time * 4.5 + i);
          const breath = Math.sin(this._time * 2.4 + i);
          rig.spinePivot.position.y = 0.78 + bounce * 0.025;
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

      rig.root.position.set(px, 0, pz);
      rig.root.rotation.set(0, rot, 0);
      rig.bodyPivot.position.set(0, hopY, 0);
      rig.bodyPivot.rotation.set(pitchX, spinY, rollZ);
      rig.bodyPivot.scale.set(1, bodyScaleY, 1);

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

      // Shadow decal under player.
      if (shadowIdx < MAX_SHADOWS) {
        let s = 0.88;
        if (pState === 'DIVING' || pState === 'BELLY_FLOP' || pState === 'SLIDING') {
          s = 1.12;
        } else if (pState === 'HURDLING') {
          s = Math.max(0.5, 0.88 - hopY * 0.22);
        } else if (pState === 'SLIDE_RECOVER') {
          s = 0.98;
        } else if (pState === 'JOCKEY') {
          s = 0.96;
        }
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

      // Orbiting stun stars for STUNNED, BELLY_FLOP, or whiff-blunder players.
      if ((pState === 'STUNNED' || pState === 'BELLY_FLOP' || (rig.blunderAnimTimer > 0 && rig.blunderType === 'whiff')) && starIdx + 3 <= MAX_STUN_STARS) {
        const starBaseY = (pState === 'BELLY_FLOP' ? 0.95 : topY + 0.25) * baseScale;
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

      // Shot charge / MEGA READY ring under charging ball carrier.
      if (Number.isFinite(sp.charge) && sp.charge > 0.04) {
        chargeActive = true;
        this.chargeRing.visible = true;
        this.chargeRing.position.set(px, 0.055, pz);
        const isLocalCharging = localPlayerId && sp.id === localPlayerId && this._localPreview.shootHeld;
        const chargeSec = isLocalCharging ? this._localPreview.chargeTime : sp.charge;
        const ratio = Math.min(1.0, chargeSec / Math.max(0.1, this.shotChargeTimeSec));
        const inAwfulEarly = ratio < this.awfulEarlyEnd;
        const inGreen = ratio >= this.greenZoneStart && ratio <= this.greenZoneEnd;
        const isLate = ratio >= this.overchargeThreshold;
        const shotType = isLocalCharging ? this._localPreview.shotType : (sp.shotType || 'power');
        const isMegaReady = sp.super >= 99.5 && inGreen && shotType === 'power';
        const cScale = (0.95 + ratio * 0.42) * baseScale;
        this.chargeRing.scale.setScalar(cScale);
        this._mats.chargeRing.color.set(
          (isLate || inAwfulEarly)
            ? '#ff2a2a'
            : isMegaReady
              ? '#ffe600'
              : inGreen
                ? '#00ff66'
                : '#facc15'
        );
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
    if (!chargeActive) this.chargeRing.visible = false;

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

      const gx = Number.isFinite(sg.x) ? sg.x : team === 0 ? -22.5 : 22.5;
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

      // Reset articulated goalie limb baselines.
      g.spinePivot.position.set(0, 0.82, 0);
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
            this._dummy.position.set(gx + Math.cos(ang) * 0.9, 1.35 + Math.sin(this._time * 10 + s) * 0.08, gz + Math.sin(ang) * 0.9);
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
            1.7 + Math.random() * 0.3,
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
        g.spinePivot.position.y = 0.82 + readyBob;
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
    if (this._meterFlash.timer > 0) {
      this._meterFlash.timer = Math.max(0, this._meterFlash.timer - safeDt);
    }

    const localRig = localPlayerId ? this.players.get(localPlayerId) : null;
    const localSnap = localPlayerId ? snapPlayers.find((p) => p && p.id === localPlayerId) : null;
    const ownsBall = Boolean(ball && localPlayerId && ball.owner === localPlayerId);
    const localHeld = this._localPreview.shootHeld;
    const serverCharge = Number.isFinite(localSnap?.charge) ? localSnap.charge : 0;
    const isCharging = ownsBall && (localHeld || serverCharge > 0.04);

    if (!isCharging && this._meterFlash.timer <= 0) {
      this._shotMeterSprite.visible = false;
      this._previewDotsMesh.visible = false;
      this._previewDotsMesh.count = 0;
      this._goalTargetRing.visible = false;
      this._lastMeterSig = '';
      return;
    }

    const baseScale = localRig && localRig.isBoss ? this.bossScale : 1.0;

    if (isCharging && localRig) {
      const chargeSec = localHeld ? this._localPreview.chargeTime : serverCharge;
      const ratio = Math.max(0, Math.min(1, chargeSec / Math.max(0.1, this.shotChargeTimeSec)));
      const shotType = localHeld ? this._localPreview.shotType : (localSnap?.shotType || 'power');
      const aimZ = localHeld ? this._localPreview.aimZ : (localSnap?.aimZ || 0);
      const isMegaReady = Boolean(localSnap && localSnap.super >= 99.5);
      const inAwfulEarly = ratio < this.awfulEarlyEnd;
      const inGreen = ratio >= this.greenZoneStart && ratio <= this.greenZoneEnd;
      const isLate = ratio >= this.overchargeThreshold;
      const inDanger = inAwfulEarly || isLate;
      const pulsePhase = Math.sin(this._time * 24) >= 0 ? 1 : 0;

      // Update ground charge ring with zero latency too.
      this.chargeRing.visible = true;
      this.chargeRing.position.set(localRig.x, 0.055, localRig.z);
      this.chargeRing.scale.setScalar((0.95 + ratio * 0.42) * baseScale);
      this._mats.chargeRing.color.set(
        inDanger ? '#ff2a2a' : (isMegaReady && inGreen && shotType === 'power') ? '#ffe600' : inGreen ? '#00ff66' : '#facc15'
      );

      // Position prominent NBA 2K curved arc sprite beside and above shooter.
      this._shotMeterSprite.visible = true;
      this._shotMeterSprite.position.set(localRig.x + 1.45, 2.35 * baseScale, localRig.z);
      const meterScale = 2.9 * baseScale * (inGreen ? 1.05 + Math.sin(this._time * 22) * 0.04 : 1.0);
      this._shotMeterSprite.scale.set(meterScale, meterScale, 1);

      const aimBucket = aimZ < -0.18 ? -1 : aimZ > 0.18 ? 1 : 0;
      const meterSig = `chg|${Math.round(ratio * 100)}|${shotType}|${isMegaReady ? 1 : 0}|${pulsePhase}|${aimBucket}|${this.awfulEarlyEnd}|${this.greenZoneStart}|${this.greenZoneEnd}|${this.overchargeThreshold}`;
      if (meterSig !== this._lastMeterSig) {
        this._lastMeterSig = meterSig;
        drawShotMeter(this._shotMeterCanvas, {
          ratio,
          shotType,
          isMegaReady,
          awfulEarlyEnd: this.awfulEarlyEnd,
          greenStart: this.greenZoneStart,
          greenEnd: this.greenZoneEnd,
          overcharge: this.overchargeThreshold,
          aimZ,
          flashMode: '',
          pulsePhase,
        });
        this._shotMeterTex.needsUpdate = true;
      }

      // Compute curved trajectory preview dots & goal-line target ring.
      const team = localRig.team === 1 ? 1 : 0;
      const attackDir = team === 0 ? 1 : -1;
      const goalX = attackDir * this.pitchHalfLength;
      const maxTargetZ = Math.max(1.2, this.goalHalfWidth - 0.7);
      const targetZ = Math.max(-maxTargetZ, Math.min(maxTargetZ, (aimZ / 1.2) * maxTargetZ));
      const targetY = shotType === 'chip' ? 0.65 : 1.55;

      const startX = ball && Number.isFinite(ball.x) ? ball.x : localRig.x + attackDir * 0.7;
      const startZ = ball && Number.isFinite(ball.z) ? ball.z : localRig.z;
      const startY = ball && Number.isFinite(ball.y) ? Math.max(0.55, ball.y) : 0.6;

      const dx = goalX - startX;
      const dz = targetZ - startZ;
      const dist = Math.max(2.0, Math.hypot(dx, dz));
      // Perpendicular pointing in XZ plane.
      let nx = -dz / dist;
      let nz = dx / dist;
      const outsideSign = targetZ >= 0 ? 1 : -1;
      // Ensure (nx, nz) points toward the chosen outside corner side in Z.
      if (nz * outsideSign < 0) {
        nx = -nx;
        nz = -nz;
      }
      const amp = Math.min(4.8, Math.max(1.4, dist * 0.23));

      // Quadratic Bezier control point matching curler / trivela physics shapes.
      let ctrlX = startX + dx * 0.5;
      let ctrlZ = startZ + dz * 0.5;
      if (shotType === 'curler') {
        ctrlX = startX + dx * 0.35 + nx * amp * 1.25;
        ctrlZ = startZ + dz * 0.35 + nz * amp * 1.25;
      } else if (shotType === 'trivela') {
        ctrlX = startX + dx * 0.7 - nx * amp * 1.35;
        ctrlZ = startZ + dz * 0.7 - nz * amp * 1.35;
      }

      const meta = getShotMeta(shotType);
      const greenPulse = inGreen ? (1.0 + Math.sin(this._time * 28) * 0.24) : 1.0;

      for (let i = 0; i < PREVIEW_DOT_COUNT; i++) {
        const t = (i + 1) / PREVIEW_DOT_COUNT;
        const omt = 1 - t;
        let px;
        let pz;
        let py;

        if (shotType === 'curler' || shotType === 'trivela') {
          px = omt * omt * startX + 2 * omt * t * ctrlX + t * t * goalX;
          pz = omt * omt * startZ + 2 * omt * t * ctrlZ + t * t * targetZ;
          py = startY * omt + targetY * t + Math.sin(t * Math.PI) * 0.85;
        } else if (shotType === 'chip') {
          px = startX + dx * t;
          pz = startZ + dz * t;
          py = startY * omt + 0.55 * t + Math.sin(t * Math.PI) * 3.85;
        } else {
          px = startX + dx * t;
          pz = startZ + dz * t;
          py = startY * omt + targetY * t + Math.sin(t * Math.PI) * 0.4;
        }

        const dotSize = (0.72 + t * 0.45) * greenPulse;
        const jx = inDanger ? Math.sin(this._time * 62 + i * 2.7) * 0.14 : 0;
        const jy = inDanger ? Math.cos(this._time * 54 + i * 3.1) * 0.1 : 0;
        const jz = inDanger ? Math.sin(this._time * 58 + i * 1.9) * 0.18 : 0;
        this._dummy.position.set(px + jx, py + jy, pz + jz);
        this._dummy.rotation.set(0, 0, 0);
        this._dummy.scale.setScalar(dotSize);
        this._dummy.updateMatrix();
        this._previewDotsMesh.setMatrixAt(i, this._dummy.matrix);

        if (inDanger) {
          this._tmpColor.set(pulsePhase > 0 ? '#ff2a2a' : '#ff7a7a');
        } else if (inGreen) {
          this._tmpColor.set(isMegaReady && shotType === 'power' && i % 2 === 0 ? '#ffe600' : '#00ff66');
        } else {
          // Early or Late Yellow timing window: amber/yellow warning dots.
          this._tmpColor.set(i % 2 === 0 ? '#facc15' : '#fde047');
        }
        this._previewDotsMesh.setColorAt(i, this._tmpColor);
      }
      this._previewDotsMesh.count = PREVIEW_DOT_COUNT;
      this._previewDotsMesh.visible = true;
      this._previewDotsMesh.instanceMatrix.needsUpdate = true;
      if (this._previewDotsMesh.instanceColor) this._previewDotsMesh.instanceColor.needsUpdate = true;

      // Glowing target ring at the goal line.
      this._goalTargetRing.visible = true;
      const ringJitZ = inDanger ? Math.sin(this._time * 55) * 0.2 : 0;
      this._goalTargetRing.position.set(goalX, targetY, targetZ + ringJitZ);
      const ringPulse = (inGreen ? 1.18 + Math.sin(this._time * 28) * 0.16 : 0.95 + Math.sin(this._time * 10) * 0.06);
      this._goalTargetRing.scale.setScalar(ringPulse);
      this._mats.goalTargetRing.color.set(
        inDanger ? '#ff2a2a' : inGreen ? '#00ff66' : '#facc15'
      );
      return;
    }

    // Post-release flash linger (GREEN! / YELLOW / WHIFF! / SHANK! / SCUFFED!) — hide preview dots & target ring.
    this._previewDotsMesh.visible = false;
    this._previewDotsMesh.count = 0;
    this._goalTargetRing.visible = false;

    const fx = localRig ? localRig.x : this._meterFlash.x;
    const fz = localRig ? localRig.z : this._meterFlash.z;
    const elapsed = this._meterFlash.maxTimer - this._meterFlash.timer;
    const isBlunderMode = this._meterFlash.mode === 'blunder' || this._meterFlash.mode === 'late';
    const flashPulse = Math.sin(this._time * 28) >= 0 ? 1 : 0;
    const shakeX = isBlunderMode ? Math.sin(this._time * 68) * 0.12 : 0;
    const pop = elapsed < 0.12
      ? 0.85 + (elapsed / 0.12) * 0.39
      : elapsed < 0.24
        ? 1.24 - ((elapsed - 0.12) / 0.12) * 0.19
        : 1.05;
    const scale = 2.9 * baseScale * (this._meterFlash.mode === 'green' || isBlunderMode ? pop : 1.0);
    this._shotMeterSprite.visible = true;
    this._shotMeterSprite.position.set(fx + 1.45 + shakeX, 2.35 * baseScale, fz);
    this._shotMeterSprite.scale.set(scale, scale, 1);

    const flashSig = `flash|${this._meterFlash.mode}|${this._meterFlash.label}|${this._meterFlash.sub}|${isBlunderMode ? flashPulse : 0}`;
    if (flashSig !== this._lastMeterSig) {
      this._lastMeterSig = flashSig;
      drawShotMeter(this._shotMeterCanvas, {
        ratio: 1,
        shotType: this._meterFlash.shotType,
        isMegaReady: false,
        awfulEarlyEnd: this.awfulEarlyEnd,
        greenStart: this.greenZoneStart,
        greenEnd: this.greenZoneEnd,
        overcharge: this.overchargeThreshold,
        aimZ: 0,
        flashMode: this._meterFlash.mode,
        flashLabel: this._meterFlash.label,
        flashSub: this._meterFlash.sub,
        pulsePhase: flashPulse,
      });
      this._shotMeterTex.needsUpdate = true;
    }
  }

  getBallPosition() {
    return { x: this._ballPos.x, y: this._ballPos.y, z: this._ballPos.z };
  }

  getPlayerPosition(id) {
    const rig = this.players.get(id);
    if (!rig) return null;
    return { x: rig.x, z: rig.z };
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
    this.chargeRing.visible = false;
    this._shotMeterSprite.visible = false;
    this._previewDotsMesh.visible = false;
    this._previewDotsMesh.count = 0;
    this._goalTargetRing.visible = false;
    this._meterFlash.timer = 0;
    this._lastMeterSig = '';
    this._supersonicAccum = 0.04;
    this._localPreview.shootHeld = false;
    this._localPreview.chargeTime = 0;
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
