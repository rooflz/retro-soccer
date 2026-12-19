import * as THREE from '../../vendor/three.module.js';

export const DEFAULT_MAP_DEF = {
  id: 'stadium_classic',
  name: 'Classic Ragdoll Stadium',
  description: 'Massive 180m x 112m open-air stadium with high rebound glass, towering floodlights, and grandstands.',
  theme: 'stadium',
  pitch: {
    halfLength: 90.0,
    halfWidth: 56.0,
    cornerBevel: 5.0,
    goalHalfWidth: 8.0,
    goalHeight: 6.0,
    goalDepth: 5.0,
    wallBounce: 0.78,
    wallHeight: 6.0,
    hasRoof: false,
  },
  physics: {
    gravityMult: 1.0,
    frictionMult: 1.0,
    ballBounceMult: 1.0,
  },
  obstacles: [],
  spawnPoints: {
    team0: [[-20.0, 0.0], [-36.0, -18.0], [-36.0, 18.0], [-56.0, 0.0]],
    team1: [[20.0, 0.0], [36.0, 18.0], [36.0, -18.0], [56.0, 0.0]],
  },
  visuals: {
    skyHex: '#4fa8f5',
    fogHex: '#7cc0fa',
    turfHex: '#2e964b',
    stripeHex: '#268240',
    apronHex: '#1c2836',
    railHex: '#ffffff',
    ambientIntensity: 0.95,
    sunColorHex: '#fff6dc',
    sunIntensity: 1.15,
  },
};

// Store theme map on the hoisted function object to avoid ESM circular-import TDZ.
function ensureThemeMap() {
  if (!registerMapTheme._themes) {
    registerMapTheme._themes = new Map();
  }
  return registerMapTheme._themes;
}

export function registerMapTheme(themeName, builderFn) {
  if (!themeName || typeof builderFn !== 'function') return;
  ensureThemeMap().set(String(themeName).trim().toLowerCase(), builderFn);
}

export function getRegisteredMapThemes() {
  return Array.from(ensureThemeMap().keys());
}

export function normalizeMapDef(mapDef) {
  const src = mapDef && typeof mapDef === 'object' ? mapDef : {};
  const srcPitch = src.pitch && typeof src.pitch === 'object' ? src.pitch : {};
  const srcPhysics = src.physics && typeof src.physics === 'object' ? src.physics : {};
  const srcVisuals = src.visuals && typeof src.visuals === 'object' ? src.visuals : {};
  const srcSpawns = src.spawnPoints && typeof src.spawnPoints === 'object' ? src.spawnPoints : {};

  const num = (v, fallback, min = -Infinity) =>
    Number.isFinite(v) && v >= min ? v : fallback;
  const hex = (v, fallback) =>
    typeof v === 'string' && v.trim() ? v.trim() : fallback;

  return {
    id: typeof src.id === 'string' && src.id.trim() ? src.id.trim() : DEFAULT_MAP_DEF.id,
    name: typeof src.name === 'string' && src.name.trim() ? src.name.trim() : DEFAULT_MAP_DEF.name,
    description: typeof src.description === 'string' ? src.description : DEFAULT_MAP_DEF.description,
    theme: typeof src.theme === 'string' && src.theme.trim() ? src.theme.trim().toLowerCase() : DEFAULT_MAP_DEF.theme,
    pitch: {
      halfLength: num(srcPitch.halfLength, DEFAULT_MAP_DEF.pitch.halfLength, 6),
      halfWidth: num(srcPitch.halfWidth, DEFAULT_MAP_DEF.pitch.halfWidth, 5),
      cornerBevel: num(srcPitch.cornerBevel, DEFAULT_MAP_DEF.pitch.cornerBevel, 0),
      goalHalfWidth: num(srcPitch.goalHalfWidth, DEFAULT_MAP_DEF.pitch.goalHalfWidth, 1.5),
      goalHeight: num(srcPitch.goalHeight, DEFAULT_MAP_DEF.pitch.goalHeight, 1.5),
      goalDepth: num(srcPitch.goalDepth, DEFAULT_MAP_DEF.pitch.goalDepth, 1.2),
      wallBounce: num(srcPitch.wallBounce, DEFAULT_MAP_DEF.pitch.wallBounce, 0),
      wallHeight: num(srcPitch.wallHeight, DEFAULT_MAP_DEF.pitch.wallHeight, 1.0),
      hasRoof: Boolean(srcPitch.hasRoof),
    },
    physics: {
      gravityMult: num(srcPhysics.gravityMult, DEFAULT_MAP_DEF.physics.gravityMult, 0.05),
      frictionMult: num(srcPhysics.frictionMult, DEFAULT_MAP_DEF.physics.frictionMult, 0.01),
      ballBounceMult: num(srcPhysics.ballBounceMult, DEFAULT_MAP_DEF.physics.ballBounceMult, 0.05),
    },
    obstacles: Array.isArray(src.obstacles) ? src.obstacles.slice() : [],
    spawnPoints: {
      team0: Array.isArray(srcSpawns.team0) ? srcSpawns.team0 : DEFAULT_MAP_DEF.spawnPoints.team0,
      team1: Array.isArray(srcSpawns.team1) ? srcSpawns.team1 : DEFAULT_MAP_DEF.spawnPoints.team1,
    },
    visuals: {
      skyHex: hex(srcVisuals.skyHex, DEFAULT_MAP_DEF.visuals.skyHex),
      fogHex: hex(srcVisuals.fogHex, DEFAULT_MAP_DEF.visuals.fogHex),
      turfHex: hex(srcVisuals.turfHex, DEFAULT_MAP_DEF.visuals.turfHex),
      stripeHex: hex(srcVisuals.stripeHex, DEFAULT_MAP_DEF.visuals.stripeHex),
      apronHex: hex(srcVisuals.apronHex, DEFAULT_MAP_DEF.visuals.apronHex),
      railHex: hex(srcVisuals.railHex, DEFAULT_MAP_DEF.visuals.railHex),
      ambientIntensity: num(srcVisuals.ambientIntensity, DEFAULT_MAP_DEF.visuals.ambientIntensity, 0),
      sunColorHex: hex(srcVisuals.sunColorHex, DEFAULT_MAP_DEF.visuals.sunColorHex),
      sunIntensity: num(srcVisuals.sunIntensity, DEFAULT_MAP_DEF.visuals.sunIntensity, 0),
    },
  };
}

export function mergeGeometriesSimple(geoms) {
  const normalized = [];
  let totalVerts = 0;
  let allHaveUv = true;

  for (let i = 0; i < geoms.length; i++) {
    const g = geoms[i];
    if (!g) continue;
    const ng = g.index ? g.toNonIndexed() : g.clone();
    if (!ng.getAttribute('normal')) {
      ng.computeVertexNormals();
    }
    if (!ng.getAttribute('uv')) {
      allHaveUv = false;
    }
    const pos = ng.getAttribute('position');
    if (pos && pos.count > 0) {
      normalized.push(ng);
      totalVerts += pos.count;
    } else {
      ng.dispose();
    }
  }

  if (normalized.length === 0 || totalVerts === 0) {
    return new THREE.BufferGeometry();
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = allHaveUv ? new Float32Array(totalVerts * 2) : null;

  let vOffset = 0;
  for (let i = 0; i < normalized.length; i++) {
    const ng = normalized[i];
    const pos = ng.getAttribute('position');
    const norm = ng.getAttribute('normal');
    const uv = ng.getAttribute('uv');
    positions.set(pos.array, vOffset * 3);
    normals.set(norm.array, vOffset * 3);
    if (uvs && uv) {
      uvs.set(uv.array, vOffset * 2);
    }
    vOffset += pos.count;
    ng.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  if (uvs) {
    merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  }
  return merged;
}

export function makeSegmentBox(x1, z1, x2, z2, yBottom, height, thickness, uvRepeatPerMeter = 0) {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len = Math.hypot(dx, dz);
  if (len < 0.001) return null;
  const box = new THREE.BoxGeometry(len, height, thickness);
  if (uvRepeatPerMeter > 0) {
    const uv = box.getAttribute('uv');
    if (uv) {
      const tileU = Math.max(1, len * uvRepeatPerMeter);
      for (let i = 0; i < uv.count; i++) {
        uv.setX(i, uv.getX(i) * tileU);
      }
      uv.needsUpdate = true;
    }
  }
  // Rotate local +X axis along (dx, 0, dz): rotation.y = -atan2(dz, dx).
  box.rotateY(-Math.atan2(dz, dx));
  box.translate((x1 + x2) * 0.5, yBottom + height * 0.5, (z1 + z2) * 0.5);
  return box;
}

export function makeWorldBox(cx, cy, cz, sx, sy, sz) {
  const box = new THREE.BoxGeometry(sx, sy, sz);
  box.translate(cx, cy, cz);
  return box;
}

const _segUp = new THREE.Vector3(0, 1, 0);
const _segDir = new THREE.Vector3();
const _segQuat = new THREE.Quaternion();

function makeSegmentCylinder(x1, y1, z1, x2, y2, z2, rTop, rBot = rTop, radialSegs = 8) {
  _segDir.set(x2 - x1, y2 - y1, z2 - z1);
  const len = _segDir.length();
  if (len < 0.001) return null;
  const cyl = new THREE.CylinderGeometry(rTop, rBot, len, radialSegs, 1, false);
  _segDir.multiplyScalar(1 / len);
  _segQuat.setFromUnitVectors(_segUp, _segDir);
  cyl.applyQuaternion(_segQuat);
  cyl.translate((x1 + x2) * 0.5, (y1 + y2) * 0.5, (z1 + z2) * 0.5);
  return cyl;
}

function makeQuadGeometry(p0, p1, p2, p3, uMax = 1, vMax = 1) {
  const geom = new THREE.BufferGeometry();
  const positions = new Float32Array([
    p0[0], p0[1], p0[2],
    p1[0], p1[1], p1[2],
    p2[0], p2[1], p2[2],
    p0[0], p0[1], p0[2],
    p2[0], p2[1], p2[2],
    p3[0], p3[1], p3[2],
  ]);
  const uvs = new Float32Array([
    0, 0,
    uMax, 0,
    uMax, vMax,
    0, 0,
    uMax, vMax,
    0, vMax,
  ]);
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.computeVertexNormals();
  return geom;
}

export function createNetTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 64, 64);

  // Subtle dark shadow mesh line so net reads clearly against bright daytime sky.
  ctx.strokeStyle = 'rgba(20, 32, 48, 0.35)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(0, 32);
  ctx.lineTo(32, 0);
  ctx.lineTo(64, 32);
  ctx.lineTo(32, 64);
  ctx.closePath();
  ctx.stroke();

  // Crisp bright stadium cord diamonds.
  ctx.strokeStyle = 'rgba(248, 252, 255, 0.92)';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(0, 32);
  ctx.lineTo(32, 0);
  ctx.lineTo(64, 32);
  ctx.lineTo(32, 64);
  ctx.closePath();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(64, 64);
  ctx.moveTo(64, 0);
  ctx.lineTo(0, 64);
  ctx.strokeStyle = 'rgba(220, 238, 255, 0.42)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createGlassTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);

  const g = ctx.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, 'rgba(225, 246, 255, 0.42)');
  g.addColorStop(0.14, 'rgba(195, 234, 255, 0.14)');
  g.addColorStop(0.84, 'rgba(195, 234, 255, 0.14)');
  g.addColorStop(1, 'rgba(225, 246, 255, 0.34)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);

  // Subtle vertical panel seam lines & horizontal tension strip.
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, 125, 125);

  ctx.beginPath();
  ctx.moveTo(0, 64);
  ctx.lineTo(128, 64);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Faint diagonal plexiglass reflection streak.
  ctx.beginPath();
  ctx.moveTo(26, 128);
  ctx.lineTo(68, 0);
  ctx.moveTo(86, 128);
  ctx.lineTo(116, 0);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
  ctx.lineWidth = 5;
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createChamferedTurfGeometry(halfLength, halfWidth, cornerBevel) {
  const L = halfLength;
  const W = halfWidth;
  const B = Math.max(0, Math.min(cornerBevel, L * 0.4, W * 0.4));

  const shape = new THREE.Shape();
  shape.moveTo(-L + B, -W);
  shape.lineTo(L - B, -W);
  shape.lineTo(L, -W + B);
  shape.lineTo(L, W - B);
  shape.lineTo(L - B, W);
  shape.lineTo(-L + B, W);
  shape.lineTo(-L, W - B);
  shape.lineTo(-L, -W + B);
  shape.closePath();

  const geom = new THREE.ShapeGeometry(shape, 1);
  geom.rotateX(-Math.PI / 2);
  const posAttr = geom.getAttribute('position');
  const uvArr = new Float32Array(posAttr.count * 2);
  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vz = posAttr.getZ(i);
    uvArr[i * 2] = (vx + L) / (L * 2);
    // CanvasTexture uses flipY=true: v=1 is top of canvas (z = -W).
    uvArr[i * 2 + 1] = 1.0 - (vz + W) / (W * 2);
  }
  geom.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
  return geom;
}

export function getPitchSegments(pitch) {
  const L = pitch.halfLength;
  const W = pitch.halfWidth;
  const B = Math.max(0, Math.min(pitch.cornerBevel || 0, L * 0.4, W * 0.4));
  const G = Math.min(pitch.goalHalfWidth, W - B - 0.5);
  const segs = [
    { x1: -L + B, z1: -W, x2: L - B, z2: -W }, // North
    { x1: L - B, z1: -W, x2: L, z2: -W + B },  // NE bevel
    { x1: L, z1: -W + B, x2: L, z2: -G },      // East-N
    { x1: L, z1: G, x2: L, z2: W - B },        // East-S
    { x1: L, z1: W - B, x2: L - B, z2: W },    // SE bevel
    { x1: L - B, z1: W, x2: -L + B, z2: W },   // South
    { x1: -L + B, z1: W, x2: -L, z2: W - B },  // SW bevel
    { x1: -L, z1: W - B, x2: -L, z2: G },      // West-S
    { x1: -L, z1: -G, x2: -L, z2: -W + B },    // West-N
    { x1: -L, z1: -W + B, x2: -L + B, z2: -W }, // NW bevel
  ];
  return segs.filter((s) => Math.hypot(s.x2 - s.x1, s.z2 - s.z1) > 0.05);
}

function trackDisposable(disposables, item) {
  if (disposables && typeof disposables.add === 'function' && item) {
    disposables.add(item);
  }
  return item;
}

export function buildGoals(group, pitch, colors = {}, netTex = null, disposables = null) {
  const L = pitch.halfLength;
  const G = pitch.goalHalfWidth;
  const GH = pitch.goalHeight;
  const GD = pitch.goalDepth;
  const teamColors = [
    colors.teamRedHex || '#ff3b30',
    colors.teamBlueHex || '#007aff',
  ];

  let ownedNetTex = netTex;
  if (!ownedNetTex) {
    ownedNetTex = createNetTexture();
    trackDisposable(disposables, ownedNetTex);
  }

  const goalFrameMats = [null, null];
  const baseGoalFrameColors = [new THREE.Color('#f4f7fb'), new THREE.Color('#f4f7fb')];
  const postRadius = Math.max(0.14, Math.min(0.28, GH * 0.04));
  const topBackDepth = GD * 0.78;
  const netTile = 0.65; // Crisp diamond mesh scaled for larger 16m x 6m stadium goals.

  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? -1 : 1;
    const teamHex = teamColors[i];
    const frontX = side * L;
    const topBackX = side * (L + topBackDepth);
    const botBackX = side * (L + GD);
    const midTopX = (frontX + topBackX) * 0.5;
    const midBotX = (frontX + botBackX) * 0.5;

    // 1. White tubular stadium posts, crossbar, top depth rails, rear ground rails & diagonal stanchions.
    const frameParts = [
      // Front vertical posts & crossbar.
      makeSegmentCylinder(frontX, 0, -G, frontX, GH + postRadius * 0.4, -G, postRadius, postRadius, 10),
      makeSegmentCylinder(frontX, 0, G, frontX, GH + postRadius * 0.4, G, postRadius, postRadius, 10),
      makeSegmentCylinder(frontX, GH, -G - postRadius * 0.5, frontX, GH, G + postRadius * 0.5, postRadius, postRadius, 10),
      // Top side depth bars & back top bar.
      makeSegmentCylinder(frontX, GH, -G, topBackX, GH, -G, postRadius * 0.65, postRadius * 0.65, 8),
      makeSegmentCylinder(frontX, GH, G, topBackX, GH, G, postRadius * 0.65, postRadius * 0.65, 8),
      makeSegmentCylinder(topBackX, GH, -G, topBackX, GH, G, postRadius * 0.6, postRadius * 0.6, 8),
      // Diagonal back stanchions supporting the upper frame down to the ground.
      makeSegmentCylinder(topBackX, GH, -G, botBackX, 0.12, -G, postRadius * 0.6, postRadius * 0.6, 8),
      makeSegmentCylinder(topBackX, GH, G, botBackX, 0.12, G, postRadius * 0.6, postRadius * 0.6, 8),
      // Ground perimeter bars (sides + back).
      makeSegmentCylinder(frontX, 0.1, -G, botBackX, 0.1, -G, postRadius * 0.58, postRadius * 0.58, 6),
      makeSegmentCylinder(frontX, 0.1, G, botBackX, 0.1, G, postRadius * 0.58, postRadius * 0.58, 6),
      makeSegmentCylinder(botBackX, 0.1, -G, botBackX, 0.1, G, postRadius * 0.58, postRadius * 0.58, 6),
      // Secondary internal diagonal brace for authentic stadium look.
      makeSegmentCylinder(midTopX, GH, -G, botBackX, 0.12, -G, postRadius * 0.34, postRadius * 0.34, 6),
      makeSegmentCylinder(midTopX, GH, G, botBackX, 0.12, G, postRadius * 0.34, postRadius * 0.34, 6),
    ];
    const frameGeom = mergeGeometriesSimple(frameParts);
    frameParts.forEach((g) => g && g.dispose());
    const frameMat = new THREE.MeshLambertMaterial({ color: baseGoalFrameColors[i] });
    goalFrameMats[i] = frameMat;
    const frameMesh = new THREE.Mesh(frameGeom, frameMat);
    group.add(frameMesh);
    trackDisposable(disposables, frameGeom);
    trackDisposable(disposables, frameMat);

    // 2. Team-colored base post sleeves + rear tension corner caps (instant side readability from 60m).
    const collarH = Math.min(0.95, GH * 0.22);
    const accentParts = [
      makeSegmentCylinder(frontX, 0, -G, frontX, collarH, -G, postRadius * 1.18, postRadius * 1.24, 10),
      makeSegmentCylinder(frontX, 0, G, frontX, collarH, G, postRadius * 1.18, postRadius * 1.24, 10),
      makeSegmentCylinder(frontX, GH, -G * 0.88, frontX, GH, -G * 0.58, postRadius * 1.09, postRadius * 1.09, 10),
      makeSegmentCylinder(frontX, GH, G * 0.58, frontX, GH, G * 0.88, postRadius * 1.09, postRadius * 1.09, 10),
      makeWorldBox(botBackX, 0.22, -G, 0.42, 0.44, 0.42),
      makeWorldBox(botBackX, 0.22, G, 0.42, 0.44, 0.42),
      makeWorldBox(topBackX, GH, 0, 0.22, 0.22, G * 2 + 0.12),
    ];
    const accentGeom = mergeGeometriesSimple(accentParts);
    accentParts.forEach((g) => g && g.dispose());
    const accentMat = new THREE.MeshLambertMaterial({ color: teamHex });
    const accentMesh = new THREE.Mesh(accentGeom, accentMat);
    group.add(accentMesh);
    trackDisposable(disposables, accentGeom);
    trackDisposable(disposables, accentMat);

    // 3. Diamond-mesh translucent sloped stadium net (back + roof + both sides).
    const slopeLen = Math.hypot(botBackX - topBackX, GH);
    const netW = G * 2;
    const netParts = [
      // Sloped back net.
      makeQuadGeometry(
        [botBackX, 0, -G],
        [botBackX, 0, G],
        [topBackX, GH, G],
        [topBackX, GH, -G],
        netW * netTile,
        slopeLen * netTile
      ),
      // Top roof net.
      makeQuadGeometry(
        [frontX, GH, -G],
        [frontX, GH, G],
        [topBackX, GH, G],
        [topBackX, GH, -G],
        netW * netTile,
        topBackDepth * netTile
      ),
      // North side net (z = -G).
      makeQuadGeometry(
        [frontX, 0, -G],
        [botBackX, 0, -G],
        [topBackX, GH, -G],
        [frontX, GH, -G],
        GD * netTile,
        GH * netTile
      ),
      // South side net (z = +G).
      makeQuadGeometry(
        [frontX, 0, G],
        [botBackX, 0, G],
        [topBackX, GH, G],
        [frontX, GH, G],
        GD * netTile,
        GH * netTile
      ),
    ];
    const netGeom = mergeGeometriesSimple(netParts);
    netParts.forEach((g) => g && g.dispose());
    const netMat = new THREE.MeshBasicMaterial({
      map: ownedNetTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0.44,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const netMesh = new THREE.Mesh(netGeom, netMat);
    group.add(netMesh);
    trackDisposable(disposables, netGeom);
    trackDisposable(disposables, netMat);

    // 4. Subtle team-colored goal-floor mat inside the net footprint.
    const matGeom = new THREE.PlaneGeometry(GD + 0.35, G * 2);
    matGeom.rotateX(-Math.PI / 2);
    const matMat = new THREE.MeshBasicMaterial({
      color: teamHex,
      transparent: true,
      opacity: 0.30,
      depthWrite: false,
    });
    const matMesh = new THREE.Mesh(matGeom, matMat);
    matMesh.position.set(midBotX, 0.02, 0);
    group.add(matMesh);
    trackDisposable(disposables, matGeom);
    trackDisposable(disposables, matMat);
  }

  return { goalFrameMats, baseGoalFrameColors };
}

export function buildObstacles(group, obstacles, disposables = null) {
  if (!Array.isArray(obstacles) || obstacles.length === 0) return;

  const cylItems = [];
  const bumperItems = [];
  const boxItems = [];

  for (let i = 0; i < obstacles.length; i++) {
    const o = obstacles[i];
    if (!o || typeof o !== 'object') continue;
    const type = String(o.type || o.kind || 'cylinder').trim().toLowerCase();
    if (type === 'bumper') {
      bumperItems.push(o);
    } else if (type === 'box' || type === 'rect' || type === 'wall' || type === 'block') {
      boxItems.push(o);
    } else {
      cylItems.push(o);
    }
  }

  const dummy = new THREE.Object3D();
  const colorTmp = new THREE.Color();

  // Cylinders: sturdy pillar + subtle cap band (2 draw calls max).
  if (cylItems.length > 0) {
    const bodyGeom = new THREE.CylinderGeometry(1, 1, 1, 18);
    const bodyMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const bodyInst = new THREE.InstancedMesh(bodyGeom, bodyMat, cylItems.length);

    const capGeom = new THREE.CylinderGeometry(1.04, 1.04, 0.16, 18);
    const capMat = new THREE.MeshBasicMaterial({ color: 0xd8e8f8 });
    const capInst = new THREE.InstancedMesh(capGeom, capMat, cylItems.length);

    cylItems.forEach((o, idx) => {
      const x = Number.isFinite(o.x) ? o.x : 0;
      const z = Number.isFinite(o.z) ? o.z : 0;
      const yBase = Number.isFinite(o.y) ? o.y : 0;
      const r = Number.isFinite(o.radius) ? o.radius : (Number.isFinite(o.r) ? o.r : 1.6);
      const h = Number.isFinite(o.height) ? o.height : (Number.isFinite(o.h) ? o.h : 2.8);

      dummy.position.set(x, yBase + h * 0.5, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(r, h, r);
      dummy.updateMatrix();
      bodyInst.setMatrixAt(idx, dummy.matrix);

      try {
        colorTmp.set(o.colorHex || o.color || '#4a627d');
      } catch {
        colorTmp.set('#4a627d');
      }
      bodyInst.setColorAt(idx, colorTmp);

      dummy.position.set(x, yBase + h - 0.08, z);
      dummy.scale.set(r, 1, r);
      dummy.updateMatrix();
      capInst.setMatrixAt(idx, dummy.matrix);
    });
    bodyInst.instanceMatrix.needsUpdate = true;
    if (bodyInst.instanceColor) bodyInst.instanceColor.needsUpdate = true;
    capInst.instanceMatrix.needsUpdate = true;
    group.add(bodyInst);
    group.add(capInst);
    trackDisposable(disposables, bodyGeom);
    trackDisposable(disposables, bodyMat);
    trackDisposable(disposables, capGeom);
    trackDisposable(disposables, capMat);
  }

  // Bumpers: dark metallic core + bright glowing neon ring & top pad (3 draw calls max).
  if (bumperItems.length > 0) {
    const coreGeom = new THREE.CylinderGeometry(0.92, 1.0, 1, 20);
    const coreMat = new THREE.MeshLambertMaterial({ color: 0x1d293b });
    const coreInst = new THREE.InstancedMesh(coreGeom, coreMat, bumperItems.length);

    const ringGeom = new THREE.TorusGeometry(0.98, 0.14, 10, 24);
    ringGeom.rotateX(Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const ringInst = new THREE.InstancedMesh(ringGeom, ringMat, bumperItems.length);

    const topGeom = new THREE.CylinderGeometry(0.68, 0.72, 0.14, 18);
    const topMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const topInst = new THREE.InstancedMesh(topGeom, topMat, bumperItems.length);

    bumperItems.forEach((o, idx) => {
      const x = Number.isFinite(o.x) ? o.x : 0;
      const z = Number.isFinite(o.z) ? o.z : 0;
      const yBase = Number.isFinite(o.y) ? o.y : 0;
      const r = Number.isFinite(o.radius) ? o.radius : (Number.isFinite(o.r) ? o.r : 2.0);
      const h = Number.isFinite(o.height) ? o.height : (Number.isFinite(o.h) ? o.h : 1.35);

      try {
        colorTmp.set(o.colorHex || o.color || '#ff4fd8');
      } catch {
        colorTmp.set('#ff4fd8');
      }

      dummy.position.set(x, yBase + h * 0.5, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(r, h, r);
      dummy.updateMatrix();
      coreInst.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(x, yBase + h * 0.56, z);
      dummy.scale.set(r, Math.max(0.85, r * 0.65), r);
      dummy.updateMatrix();
      ringInst.setMatrixAt(idx, dummy.matrix);
      ringInst.setColorAt(idx, colorTmp);

      dummy.position.set(x, yBase + h + 0.05, z);
      dummy.scale.set(r, 1, r);
      dummy.updateMatrix();
      topInst.setMatrixAt(idx, dummy.matrix);
      topInst.setColorAt(idx, colorTmp);
    });
    coreInst.instanceMatrix.needsUpdate = true;
    ringInst.instanceMatrix.needsUpdate = true;
    if (ringInst.instanceColor) ringInst.instanceColor.needsUpdate = true;
    topInst.instanceMatrix.needsUpdate = true;
    if (topInst.instanceColor) topInst.instanceColor.needsUpdate = true;
    group.add(coreInst);
    group.add(ringInst);
    group.add(topInst);
    trackDisposable(disposables, coreGeom);
    trackDisposable(disposables, coreMat);
    trackDisposable(disposables, ringGeom);
    trackDisposable(disposables, ringMat);
    trackDisposable(disposables, topGeom);
    trackDisposable(disposables, topMat);
  }

  // Boxes: instanced rectangular blocks (2 draw calls max).
  if (boxItems.length > 0) {
    const boxGeom = new THREE.BoxGeometry(1, 1, 1);
    const boxMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const boxInst = new THREE.InstancedMesh(boxGeom, boxMat, boxItems.length);

    const trimGeom = new THREE.BoxGeometry(1.03, 0.14, 1.03);
    const trimMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const trimInst = new THREE.InstancedMesh(trimGeom, trimMat, boxItems.length);
    const whiteTmp = new THREE.Color(0xffffff);
    const trimTmp = new THREE.Color();

    boxItems.forEach((o, idx) => {
      const x = Number.isFinite(o.x) ? o.x : 0;
      const z = Number.isFinite(o.z) ? o.z : 0;
      const yBase = Number.isFinite(o.y) ? o.y : 0;
      const sx = Number.isFinite(o.width) ? o.width
        : (Number.isFinite(o.sx) ? o.sx
          : (Number.isFinite(o.halfW) ? o.halfW * 2
            : (Number.isFinite(o.halfLength) ? o.halfLength * 2 : 3.2)));
      const sz = Number.isFinite(o.depth) ? o.depth
        : (Number.isFinite(o.sz) ? o.sz
          : (Number.isFinite(o.halfD) ? o.halfD * 2
            : (Number.isFinite(o.halfWidth) ? o.halfWidth * 2 : 3.2)));
      const sy = Number.isFinite(o.height) ? o.height : (Number.isFinite(o.sy) ? o.sy : 2.2);
      const rotY = Number.isFinite(o.rotY) ? o.rotY
        : (Number.isFinite(o.yaw) ? o.yaw : (Number.isFinite(o.angle) ? o.angle : 0));

      try {
        colorTmp.set(o.colorHex || o.color || '#3d5573');
      } catch {
        colorTmp.set('#3d5573');
      }

      dummy.position.set(x, yBase + sy * 0.5, z);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      boxInst.setMatrixAt(idx, dummy.matrix);
      boxInst.setColorAt(idx, colorTmp);

      dummy.position.set(x, yBase + sy - 0.05, z);
      dummy.scale.set(sx, 1, sz);
      dummy.updateMatrix();
      trimInst.setMatrixAt(idx, dummy.matrix);
      trimTmp.copy(colorTmp).lerp(whiteTmp, 0.55);
      trimInst.setColorAt(idx, trimTmp);
    });
    boxInst.instanceMatrix.needsUpdate = true;
    if (boxInst.instanceColor) boxInst.instanceColor.needsUpdate = true;
    trimInst.instanceMatrix.needsUpdate = true;
    if (trimInst.instanceColor) trimInst.instanceColor.needsUpdate = true;
    group.add(boxInst);
    group.add(trimInst);
    trackDisposable(disposables, boxGeom);
    trackDisposable(disposables, boxMat);
    trackDisposable(disposables, trimGeom);
    trackDisposable(disposables, trimMat);
  }
}

function createGenericTurfTexture(pitch, visuals, colors) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  const L = pitch.halfLength;
  const HW = pitch.halfWidth;
  const B = Math.max(0, Math.min(pitch.cornerBevel || 0, L * 0.4, HW * 0.4));

  const stripeCount = Math.max(8, Math.round((L * 2) / 10));
  const sw = W / stripeCount;
  for (let i = 0; i < stripeCount; i++) {
    ctx.fillStyle = i % 2 === 0 ? visuals.turfHex : visuals.stripeHex;
    ctx.fillRect(Math.floor(i * sw), 0, Math.ceil(sw) + 1, H);
  }

  const px = (x) => ((x + L) / (L * 2)) * W;
  const py = (z) => ((z + HW) / (HW * 2)) * H;
  const sx = (dx) => (dx / (L * 2)) * W;
  const sy = (dz) => (dz / (HW * 2)) * H;
  const inset = Math.min(0.45, Math.max(0.2, L * 0.008));

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.90)';
  ctx.lineWidth = 4;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(px(-L + B), py(-HW + inset));
  ctx.lineTo(px(L - B), py(-HW + inset));
  ctx.lineTo(px(L - inset), py(-HW + B));
  ctx.lineTo(px(L - inset), py(HW - B));
  ctx.lineTo(px(L - B), py(HW - inset));
  ctx.lineTo(px(-L + B), py(HW - inset));
  ctx.lineTo(px(-L + inset), py(HW - B));
  ctx.lineTo(px(-L + inset), py(-HW + B));
  ctx.closePath();
  ctx.stroke();

  // Halfway line & center circle.
  ctx.beginPath();
  ctx.moveTo(px(0), py(-HW + inset));
  ctx.lineTo(px(0), py(HW - inset));
  ctx.stroke();

  const centerR = Math.min(9.15, HW * 0.34, L * 0.22);
  ctx.save();
  ctx.translate(px(0), py(0));
  ctx.scale(sx(1), sy(1));
  ctx.lineWidth = 0.28;
  ctx.beginPath();
  ctx.arc(0, 0, centerR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(0.35, centerR * 0.06), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Scaled penalty boxes.
  const boxD = Math.min(16.5, L * 0.38);
  const boxHalfW = Math.min(HW - 1.5, Math.max(pitch.goalHalfWidth + 3.0, Math.min(20.15, HW * 0.72)));
  ctx.lineWidth = 3.5;
  ctx.strokeRect(px(-L + inset), py(-boxHalfW), sx(boxD), sy(boxHalfW * 2));
  ctx.strokeRect(px(L - inset - boxD), py(-boxHalfW), sx(boxD), sy(boxHalfW * 2));

  // Team goal line accents.
  ctx.lineWidth = 6;
  ctx.strokeStyle = colors.teamRedHex || '#ff3b30';
  ctx.beginPath();
  ctx.moveTo(px(-L + inset), py(-pitch.goalHalfWidth));
  ctx.lineTo(px(-L + inset), py(pitch.goalHalfWidth));
  ctx.stroke();
  ctx.strokeStyle = colors.teamBlueHex || '#007aff';
  ctx.beginPath();
  ctx.moveTo(px(L - inset), py(-pitch.goalHalfWidth));
  ctx.lineTo(px(L - inset), py(pitch.goalHalfWidth));
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function buildGenericMapScene(mapDef, deps = {}) {
  const arenaGroup = new THREE.Group();
  const disposables = new Set();
  const pitch = mapDef.pitch;
  const visuals = mapDef.visuals;
  const L = pitch.halfLength;
  const W = pitch.halfWidth;
  const B = Math.max(0, Math.min(pitch.cornerBevel || 0, L * 0.4, W * 0.4));
  const WH = pitch.wallHeight;
  const teamRedHex = deps.teamRedHex || '#ff3b30';
  const teamBlueHex = deps.teamBlueHex || '#007aff';

  let ownedGlass = false;
  const glassTex = deps.glassTex || (() => {
    ownedGlass = true;
    return createGlassTexture();
  })();
  if (ownedGlass) disposables.add(glassTex);

  // Apron.
  const apronGeom = new THREE.PlaneGeometry(L * 2 + 120, W * 2 + 100);
  apronGeom.rotateX(-Math.PI / 2);
  const apronMat = new THREE.MeshLambertMaterial({ color: visuals.apronHex });
  const apronMesh = new THREE.Mesh(apronGeom, apronMat);
  apronMesh.position.y = -0.06;
  arenaGroup.add(apronMesh);
  disposables.add(apronGeom);
  disposables.add(apronMat);

  // Turf.
  const turfGeom = createChamferedTurfGeometry(L, W, B);
  const turfTex = createGenericTurfTexture(pitch, visuals, { teamRedHex, teamBlueHex });
  const turfMat = new THREE.MeshLambertMaterial({ map: turfTex });
  const turfMesh = new THREE.Mesh(turfGeom, turfMat);
  arenaGroup.add(turfMesh);
  disposables.add(turfGeom);
  disposables.add(turfTex);
  disposables.add(turfMat);

  // Perimeter dasher kickboard + translucent rebound glass + neon top rail.
  const segments = getPitchSegments(pitch);
  const kickH = Math.min(1.0, WH * 0.25);

  const kickParts = segments.map((s) => makeSegmentBox(s.x1, s.z1, s.x2, s.z2, 0, kickH, 0.36));
  const kickGeom = mergeGeometriesSimple(kickParts);
  kickParts.forEach((g) => g && g.dispose());
  const kickMat = new THREE.MeshLambertMaterial({ color: 0x1c2f47 });
  arenaGroup.add(new THREE.Mesh(kickGeom, kickMat));
  disposables.add(kickGeom);
  disposables.add(kickMat);

  const glassH = Math.max(0.5, WH - kickH);
  const glassParts = segments.map((s) => makeSegmentBox(s.x1, s.z1, s.x2, s.z2, kickH, glassH, 0.12, 1 / 4.5));
  const glassGeom = mergeGeometriesSimple(glassParts);
  glassParts.forEach((g) => g && g.dispose());
  const glassMat = new THREE.MeshBasicMaterial({
    map: glassTex,
    color: 0xcbeeff,
    transparent: true,
    opacity: 0.20,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  arenaGroup.add(new THREE.Mesh(glassGeom, glassMat));
  disposables.add(glassGeom);
  disposables.add(glassMat);

  const railParts = segments.map((s) => makeSegmentBox(s.x1, s.z1, s.x2, s.z2, WH, 0.22, 0.28));
  const railGeom = mergeGeometriesSimple(railParts);
  railParts.forEach((g) => g && g.dispose());
  const baseNeonRailColor = new THREE.Color(visuals.railHex || '#38e8ff');
  const neonRailMat = new THREE.MeshBasicMaterial({ color: baseNeonRailColor.clone() });
  arenaGroup.add(new THREE.Mesh(railGeom, neonRailMat));
  disposables.add(railGeom);
  disposables.add(neonRailMat);

  // Instanced wall posts.
  const postCoords = [];
  for (const s of segments) {
    const len = Math.hypot(s.x2 - s.x1, s.z2 - s.z1);
    const steps = Math.max(1, Math.round(len / 5.0));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const px = s.x1 + (s.x2 - s.x1) * t;
      const pz = s.z1 + (s.z2 - s.z1) * t;
      let dup = false;
      for (let k = 0; k < postCoords.length; k++) {
        if (Math.hypot(postCoords[k].x - px, postCoords[k].z - pz) < 0.4) {
          dup = true;
          break;
        }
      }
      if (!dup) postCoords.push({ x: px, z: pz });
    }
  }
  const postGeom = new THREE.BoxGeometry(0.32, WH + 0.24, 0.32);
  const postMat = new THREE.MeshLambertMaterial({ color: 0x3b526e });
  const postInst = new THREE.InstancedMesh(postGeom, postMat, postCoords.length);
  const dummy = new THREE.Object3D();
  postCoords.forEach((p, idx) => {
    dummy.position.set(p.x, (WH + 0.24) * 0.5, p.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    postInst.setMatrixAt(idx, dummy.matrix);
  });
  postInst.instanceMatrix.needsUpdate = true;
  arenaGroup.add(postInst);
  disposables.add(postGeom);
  disposables.add(postMat);

  // Optional translucent ceiling grid if hasRoof is true.
  if (pitch.hasRoof) {
    const roofGeom = new THREE.PlaneGeometry(L * 2, W * 2, 12, 8);
    roofGeom.rotateX(Math.PI / 2);
    const roofMat = new THREE.MeshBasicMaterial({
      color: 0xdff2ff,
      wireframe: true,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
    });
    const roofMesh = new THREE.Mesh(roofGeom, roofMat);
    roofMesh.position.y = Math.max(WH + 4.0, pitch.goalHeight + 5.5);
    arenaGroup.add(roofMesh);
    disposables.add(roofGeom);
    disposables.add(roofMat);
  }

  // Goals & obstacles.
  const { goalFrameMats, baseGoalFrameColors } = buildGoals(
    arenaGroup,
    pitch,
    { teamRedHex, teamBlueHex },
    deps.netTex || null,
    disposables
  );
  buildObstacles(arenaGroup, mapDef.obstacles, disposables);

  return {
    arenaGroup,
    neonRailMat,
    goalFrameMats,
    baseNeonRailColor,
    baseGoalFrameColors,
    dispose() {
      disposables.forEach((d) => {
        if (d && typeof d.dispose === 'function') d.dispose();
      });
      disposables.clear();
      arenaGroup.clear();
    },
  };
}

export function buildMapScene(mapDef, deps = {}) {
  const normalized = normalizeMapDef(mapDef);
  const builder = ensureThemeMap().get(normalized.theme) || buildGenericMapScene;
  return builder(normalized, deps);
}

// Auto-register built-in themes.
import './stadium_classic.js';
