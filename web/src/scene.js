import * as THREE from '../vendor/three.module.js';

const DEFAULT_CFG = {
  halfLength: 24.0,
  halfWidth: 14.0,
  cornerBevel: 4.0,
  goalHalfWidth: 4.5,
  goalHeight: 3.8,
  goalDepth: 2.5,
  arenaFloorHex: '#2e8b57',
  arenaStripeHex: '#267849',
  teamRedHex: '#ff3b30',
  teamBlueHex: '#007aff',
};

function mergeGeometriesSimple(geoms) {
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

function makeSegmentBox(x1, z1, x2, z2, yBottom, height, thickness) {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len = Math.hypot(dx, dz);
  if (len < 0.001) return null;
  const box = new THREE.BoxGeometry(len, height, thickness);
  // Rotate local +X axis along (dx, 0, dz): rotation.y = -atan2(dz, dx).
  const angle = -Math.atan2(dz, dx);
  box.rotateY(angle);
  box.translate((x1 + x2) * 0.5, yBottom + height * 0.5, (z1 + z2) * 0.5);
  return box;
}

function makeWorldBox(cx, cy, cz, sx, sy, sz) {
  const box = new THREE.BoxGeometry(sx, sy, sz);
  box.translate(cx, cy, cz);
  return box;
}

function createTurfTexture(cfg) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;

  // Alternating mowing stripes.
  const stripeCount = 12;
  const sw = W / stripeCount;
  for (let i = 0; i < stripeCount; i++) {
    ctx.fillStyle = i % 2 === 0 ? cfg.arenaFloorHex : cfg.arenaStripeHex;
    ctx.fillRect(Math.floor(i * sw), 0, Math.ceil(sw) + 1, H);
  }

  // Subtle bright arcade radial center sheen so the field pops against the twilight stadium.
  const sheen = ctx.createRadialGradient(W * 0.5, H * 0.5, H * 0.08, W * 0.5, H * 0.5, W * 0.56);
  sheen.addColorStop(0, 'rgba(255, 255, 220, 0.14)');
  sheen.addColorStop(0.65, 'rgba(255, 255, 255, 0.0)');
  sheen.addColorStop(1, 'rgba(0, 18, 12, 0.20)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, W, H);

  // Convert world coordinates to canvas pixels.
  const px = (x) => ((x + cfg.halfLength) / (cfg.halfLength * 2)) * W;
  const py = (z) => ((z + cfg.halfWidth) / (cfg.halfWidth * 2)) * H;
  const sx = (dx) => (dx / (cfg.halfLength * 2)) * W;
  const sy = (dz) => (dz / (cfg.halfWidth * 2)) * H;

  const L = cfg.halfLength;
  const HW = cfg.halfWidth;
  const B = cfg.cornerBevel;
  const inset = 0.35;

  // Subtle team-tinted goal creases.
  ctx.fillStyle = 'rgba(255, 59, 48, 0.18)';
  ctx.fillRect(px(-L), py(-cfg.goalHalfWidth - 1.4), sx(4.8), sy((cfg.goalHalfWidth + 1.4) * 2));
  ctx.fillStyle = 'rgba(0, 122, 255, 0.18)';
  ctx.fillRect(px(L - 4.8), py(-cfg.goalHalfWidth - 1.4), sx(4.8), sy((cfg.goalHalfWidth + 1.4) * 2));

  // Crisp white arcade court lines.
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.lineWidth = 4;
  ctx.lineJoin = 'round';

  // Chamfered perimeter border.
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

  // Halfway line.
  ctx.beginPath();
  ctx.moveTo(px(0), py(-HW + inset));
  ctx.lineTo(px(0), py(HW - inset));
  ctx.stroke();

  // Center circle & kickoff emblem ring.
  ctx.save();
  ctx.translate(px(0), py(0));
  ctx.scale(sx(1), sy(1));
  ctx.lineWidth = 0.34;
  ctx.beginPath();
  ctx.arc(0, 0, 4.4, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.beginPath();
  ctx.arc(0, 0, 0.65, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Penalty boxes.
  const boxW = 6.2;
  const boxHalfH = cfg.goalHalfWidth + 3.2;
  ctx.lineWidth = 3.5;
  ctx.strokeRect(px(-L + inset), py(-boxHalfH), sx(boxW), sy(boxHalfH * 2));
  ctx.strokeRect(px(L - inset - boxW), py(-boxHalfH), sx(boxW), sy(boxHalfH * 2));

  // Team-colored inner goal line stripes.
  ctx.lineWidth = 6;
  ctx.strokeStyle = cfg.teamRedHex;
  ctx.beginPath();
  ctx.moveTo(px(-L + 0.25), py(-cfg.goalHalfWidth));
  ctx.lineTo(px(-L + 0.25), py(cfg.goalHalfWidth));
  ctx.stroke();

  ctx.strokeStyle = cfg.teamBlueHex;
  ctx.beginPath();
  ctx.moveTo(px(L - 0.25), py(-cfg.goalHalfWidth));
  ctx.lineTo(px(L - 0.25), py(cfg.goalHalfWidth));
  ctx.stroke();

  // Penalty arcs.
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.88)';
  ctx.lineWidth = 3.2;
  ctx.save();
  ctx.translate(px(-L + boxW), py(0));
  ctx.scale(sx(1), sy(1));
  ctx.lineWidth = 0.3;
  ctx.beginPath();
  ctx.arc(0, 0, 3.0, -Math.PI * 0.48, Math.PI * 0.48);
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.translate(px(L - boxW), py(0));
  ctx.scale(sx(1), sy(1));
  ctx.lineWidth = 0.3;
  ctx.beginPath();
  ctx.arc(0, 0, 3.0, Math.PI * 0.52, Math.PI * 1.48);
  ctx.stroke();
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 2;
  tex.needsUpdate = true;
  return tex;
}

function createGlassTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 128, 64);

  // Subtle icy tint gradient stronger near bottom/top edges.
  const g = ctx.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0, 'rgba(180, 235, 255, 0.46)');
  g.addColorStop(0.2, 'rgba(165, 225, 255, 0.16)');
  g.addColorStop(0.8, 'rgba(165, 225, 255, 0.14)');
  g.addColorStop(1, 'rgba(190, 240, 255, 0.38)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 64);

  // Faint diagonal cage sheen + panel seam lines.
  ctx.strokeStyle = 'rgba(220, 248, 255, 0.35)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, 126, 62);
  ctx.beginPath();
  ctx.moveTo(22, 64);
  ctx.lineTo(54, 0);
  ctx.moveTo(82, 64);
  ctx.lineTo(106, 0);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 3;
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createNetTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 64, 64);

  ctx.strokeStyle = 'rgba(245, 250, 255, 0.85)';
  ctx.lineWidth = 3.5;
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
  ctx.strokeStyle = 'rgba(215, 235, 255, 0.45)';
  ctx.lineWidth = 2;
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildConfigSignature(cfg) {
  return [
    cfg.halfLength,
    cfg.halfWidth,
    cfg.cornerBevel,
    cfg.goalHalfWidth,
    cfg.goalHeight,
    cfg.arenaFloorHex,
    cfg.arenaStripeHex,
    cfg.teamRedHex,
    cfg.teamBlueHex,
  ].join('|');
}

export class ArenaScene {
  constructor(containerEl) {
    this.container = containerEl || document.body;
    const width = this.container.clientWidth || window.innerWidth || 1280;
    const height = this.container.clientHeight || window.innerHeight || 720;

    // Chromebook 60 FPS guardrail: cap DPR at 1.5 and disable AA at higher DPR.
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.renderer = new THREE.WebGLRenderer({
      antialias: dpr < 1.5,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height, false);
    this.renderer.shadowMap.enabled = false;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;

    const canvas = this.renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    this.container.appendChild(canvas);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#0c1730');
    this.scene.fog = new THREE.Fog('#0c1730', 68, 130);

    this.camera = new THREE.PerspectiveCamera(45, width / Math.max(1, height), 0.5, 220);

    // Exactly 1 HemisphereLight + 1 DirectionalLight for Chromebook performance.
    const hemi = new THREE.HemisphereLight(0xdaf0ff, 0x1c3b2c, 1.25);
    hemi.position.set(0, 40, 0);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff4dd, 1.2);
    sun.position.set(14, 34, 24);
    this.scene.add(sun);

    this.arenaGroup = new THREE.Group();
    this.scene.add(this.arenaGroup);

    // Shared static textures for glass walls & goal nets.
    this._glassTex = createGlassTexture();
    this._netTex = createNetTexture();
    this._turfTex = null;

    this._cfg = { ...DEFAULT_CFG };
    this._configSig = buildConfigSignature(this._cfg);

    // Camera state & juice timers.
    this.trauma = 0;
    this.hitStopTimer = 0;
    this.megaZoomTimer = 0;
    this.megaZoomDuration = 0.3;
    this.megaZoomTarget = new THREE.Vector3(0, 0.8, 0);
    this._bangerZoomActive = false;
    this._lookTarget = new THREE.Vector3(0, 0, 0.8);
    this._desiredLook = new THREE.Vector3(0, 0, 0.8);
    this._camBasePos = new THREE.Vector3(0, 25.0, 33.5);
    this._desiredCamPos = new THREE.Vector3(0, 25.0, 33.5);
    this._shakePhase = 0;
    this._aspect = width / Math.max(1, height);

    // Arena dynamic light-strobe references & pre-allocated colors (zero GC).
    this.neonRailMat = null;
    this.goalFrameMats = [null, null];
    this._baseNeonRailColor = new THREE.Color(0x38e8ff);
    this._baseGoalFrameColors = [new THREE.Color(DEFAULT_CFG.teamRedHex), new THREE.Color(DEFAULT_CFG.teamBlueHex)];
    this._strobeTimer = 0;
    this._strobeDuration = 0;
    this._strobeHz = 14;
    this._strobeGoalIdx = -1; // -1 = none/rail only, 0 = red left, 1 = blue right, 2 = both
    this._strobeIsBanger = false;
    this._strobeTeamColor = new THREE.Color('#ffd60a');
    this._strobeGoldColor = new THREE.Color('#ffe600');
    this._strobeWhiteColor = new THREE.Color('#ffffff');
    this._strobeEmissiveTmp = new THREE.Color(0x000000);

    // Initial build with default pitch dims & colors.
    this._rebuildArena();

    this._onResize = () => this._handleResize();
    window.addEventListener('resize', this._onResize);
    this._handleResize();
  }

  _handleResize() {
    const width = this.container.clientWidth || window.innerWidth || 1280;
    const height = Math.max(1, this.container.clientHeight || window.innerHeight || 720);
    this._aspect = width / height;
    this.camera.aspect = this._aspect;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  _disposeArenaGroup() {
    const mats = new Set();
    const geoms = new Set();
    this.arenaGroup.traverse((obj) => {
      if (obj.geometry) geoms.add(obj.geometry);
      if (obj.material) {
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => mats.add(m));
        } else {
          mats.add(obj.material);
        }
      }
    });
    geoms.forEach((g) => g.dispose());
    mats.forEach((m) => m.dispose());
    if (this._turfTex) {
      this._turfTex.dispose();
      this._turfTex = null;
    }
    this.arenaGroup.clear();
    this.neonRailMat = null;
    this.goalFrameMats = [null, null];
  }

  _rebuildArena() {
    this._disposeArenaGroup();
    this._strobeTimer = 0;
    const cfg = this._cfg;
    this._baseNeonRailColor.setHex(0x38e8ff);
    this._baseGoalFrameColors[0].set(cfg.teamRedHex);
    this._baseGoalFrameColors[1].set(cfg.teamBlueHex);
    const L = cfg.halfLength;
    const W = cfg.halfWidth;
    const B = cfg.cornerBevel;
    const G = cfg.goalHalfWidth;
    const GH = cfg.goalHeight;
    const GD = cfg.goalDepth;

    // 1. Exterior dark slate arena apron (1 draw call).
    const apronGeom = new THREE.PlaneGeometry(L * 2 + 90, W * 2 + 70);
    apronGeom.rotateX(-Math.PI / 2);
    const apronMat = new THREE.MeshLambertMaterial({ color: 0x132038 });
    const apron = new THREE.Mesh(apronGeom, apronMat);
    apron.position.y = -0.06;
    this.arenaGroup.add(apron);

    // 2. Chamfered arcade turf mesh (1 draw call).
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

    const turfGeom = new THREE.ShapeGeometry(shape, 1);
    turfGeom.rotateX(-Math.PI / 2);
    const posAttr = turfGeom.getAttribute('position');
    const uvArr = new Float32Array(posAttr.count * 2);
    for (let i = 0; i < posAttr.count; i++) {
      const vx = posAttr.getX(i);
      const vz = posAttr.getZ(i);
      uvArr[i * 2] = (vx + L) / (L * 2);
      // CanvasTexture has flipY=true: v=1 is top of canvas (-W).
      uvArr[i * 2 + 1] = 1.0 - (vz + W) / (W * 2);
    }
    turfGeom.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));

    this._turfTex = createTurfTexture(cfg);
    const turfMat = new THREE.MeshLambertMaterial({ map: this._turfTex });
    const turfMesh = new THREE.Mesh(turfGeom, turfMat);
    turfMesh.position.y = 0;
    this.arenaGroup.add(turfMesh);

    // Cage wall segments skipping goal mouths Z in [-G, G].
    // South wall (Z = +W) uses a sleek lower height so broadcast camera sightlines stay open.
    const segments = [
      { x1: -L + B, z1: -W, x2: L - B, z2: -W, h: 2.55 }, // North
      { x1: L - B, z1: -W, x2: L, z2: -W + B, h: 2.55 },  // NE bevel
      { x1: L, z1: -W + B, x2: L, z2: -G, h: 2.55 },      // East-N
      { x1: L, z1: G, x2: L, z2: W - B, h: 2.55 },        // East-S
      { x1: L, z1: W - B, x2: L - B, z2: W, h: 1.5 },     // SE bevel (tapering nicely)
      { x1: L - B, z1: W, x2: -L + B, z2: W, h: 0.95 },   // South (camera-side dasher)
      { x1: -L + B, z1: W, x2: -L, z2: W - B, h: 1.5 },   // SW bevel
      { x1: -L, z1: W - B, x2: -L, z2: G, h: 2.55 },      // West-S
      { x1: -L, z1: -G, x2: -L, z2: -W + B, h: 2.55 },    // West-N
      { x1: -L, z1: -W + B, x2: -L + B, z2: -W, h: 2.55 }, // NW bevel
    ];

    // 3. Kickboard curb (1 draw call).
    const kickGeoms = segments.map((s) => makeSegmentBox(s.x1, s.z1, s.x2, s.z2, 0, 0.48, 0.34));
    const kickMesh = new THREE.Mesh(
      mergeGeometriesSimple(kickGeoms),
      new THREE.MeshToonMaterial({ color: 0x1e3554 })
    );
    this.arenaGroup.add(kickMesh);

    // 4. Translucent plexiglass cage walls (1 draw call).
    const glassGeoms = segments.map((s) =>
      makeSegmentBox(s.x1, s.z1, s.x2, s.z2, 0.48, Math.max(0.35, s.h - 0.48), 0.1)
    );
    const glassMesh = new THREE.Mesh(
      mergeGeometriesSimple(glassGeoms),
      new THREE.MeshBasicMaterial({
        map: this._glassTex,
        color: 0xaee8ff,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    this.arenaGroup.add(glassMesh);

    // 5. Glowing cyan neon top rail (1 draw call).
    const railGeoms = segments.map((s) => makeSegmentBox(s.x1, s.z1, s.x2, s.z2, s.h, 0.16, 0.24));
    this.neonRailMat = new THREE.MeshBasicMaterial({ color: 0x38e8ff });
    const railMesh = new THREE.Mesh(mergeGeometriesSimple(railGeoms), this.neonRailMat);
    this.arenaGroup.add(railMesh);

    // 6. Barrier posts around the chamfered cage via InstancedMesh (1 draw call).
    const postCoords = [];
    for (const s of segments) {
      const len = Math.hypot(s.x2 - s.x1, s.z2 - s.z1);
      const steps = Math.max(1, Math.round(len / 5.5));
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const px = s.x1 + (s.x2 - s.x1) * t;
        const pz = s.z1 + (s.z2 - s.z1) * t;
        // Skip near-duplicate corner vertices.
        let dup = false;
        for (let k = 0; k < postCoords.length; k++) {
          if (Math.hypot(postCoords[k].x - px, postCoords[k].z - pz) < 0.35) {
            dup = true;
            if (s.h > postCoords[k].h) postCoords[k].h = s.h;
            break;
          }
        }
        if (!dup) postCoords.push({ x: px, z: pz, h: s.h });
      }
    }
    const postGeom = new THREE.BoxGeometry(0.32, 1.0, 0.32);
    const postMat = new THREE.MeshToonMaterial({ color: 0x2f4d73 });
    const postMesh = new THREE.InstancedMesh(postGeom, postMat, postCoords.length);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < postCoords.length; i++) {
      const p = postCoords[i];
      const ph = p.h + 0.18;
      dummy.position.set(p.x, ph * 0.5, p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, ph, 1);
      dummy.updateMatrix();
      postMesh.setMatrixAt(i, dummy.matrix);
    }
    postMesh.instanceMatrix.needsUpdate = true;
    this.arenaGroup.add(postMesh);

    // 7. Four corner stadium light towers (2 draw calls: poles + bright lamp heads).
    const towerCorners = [
      { x: -L - 1.6, z: -W - 2.2 },
      { x: L + 1.6, z: -W - 2.2 },
      { x: -L - 1.8, z: W + 2.0 },
      { x: L + 1.8, z: W + 2.0 },
    ];
    const poleGeom = new THREE.CylinderGeometry(0.28, 0.48, 16.5, 6);
    const poleMat = new THREE.MeshLambertMaterial({ color: 0x3b4d68 });
    const poles = new THREE.InstancedMesh(poleGeom, poleMat, towerCorners.length);

    const lampGeom = new THREE.BoxGeometry(4.2, 1.35, 0.8);
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xfff8dc });
    const lamps = new THREE.InstancedMesh(lampGeom, lampMat, towerCorners.length);

    towerCorners.forEach((tc, idx) => {
      dummy.position.set(tc.x, 8.1, tc.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poles.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(tc.x, 16.4, tc.z);
      dummy.lookAt(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      lamps.setMatrixAt(idx, dummy.matrix);
    });
    poles.instanceMatrix.needsUpdate = true;
    lamps.instanceMatrix.needsUpdate = true;
    this.arenaGroup.add(poles);
    this.arenaGroup.add(lamps);

    // 8. Low-poly stadium bleachers behind the north sideline & wings (1 draw call).
    const bleacherData = [
      { x: 0, y: 1.4, z: -W - 4.4, sx: L * 1.78, sy: 2.8, sz: 4.8 },
      { x: 0, y: 3.4, z: -W - 7.8, sx: L * 1.92, sy: 3.6, sz: 4.6 },
      { x: -L - 5.2, y: 1.3, z: -W * 0.55, sx: 4.2, sy: 2.6, sz: 7.4 },
      { x: -L - 5.2, y: 1.3, z: W * 0.55, sx: 4.2, sy: 2.6, sz: 7.4 },
      { x: L + 5.2, y: 1.3, z: -W * 0.55, sx: 4.2, sy: 2.6, sz: 7.4 },
      { x: L + 5.2, y: 1.3, z: W * 0.55, sx: 4.2, sy: 2.6, sz: 7.4 },
    ];
    const bleacherMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshLambertMaterial({ color: 0x1b2b4a }),
      bleacherData.length
    );
    bleacherData.forEach((b, i) => {
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(b.sx, b.sy, b.sz);
      dummy.updateMatrix();
      bleacherMesh.setMatrixAt(i, dummy.matrix);
    });
    bleacherMesh.instanceMatrix.needsUpdate = true;
    this.arenaGroup.add(bleacherMesh);

    // 9. Colorful low-poly crowd blocks on the north bleachers (1 draw call).
    const crowdCount = 72;
    const crowdMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.95, 1.1, 0.7),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      crowdCount
    );
    const fanPalette = [
      new THREE.Color(cfg.teamRedHex),
      new THREE.Color(cfg.teamBlueHex),
      new THREE.Color('#ffd60a'),
      new THREE.Color('#f8fafc'),
      new THREE.Color('#ff7a18'),
      new THREE.Color('#38e8ff'),
    ];
    for (let i = 0; i < crowdCount; i++) {
      const row = i % 2;
      const col = Math.floor(i / 2);
      const frac = col / (crowdCount / 2 - 1);
      const cx = (frac - 0.5) * L * 1.68 + ((row * 0.65) - 0.3);
      const cz = -W - (row === 0 ? 3.5 : 6.9) + ((i * 7) % 5) * 0.14;
      const cy = row === 0 ? 3.3 : 5.65;
      // Split palette so left stands lean Red and right stands lean Blue!
      const color =
        frac < 0.42
          ? (i % 3 === 0 ? fanPalette[2] : i % 4 === 0 ? fanPalette[3] : fanPalette[0])
          : frac > 0.58
            ? (i % 3 === 0 ? fanPalette[5] : i % 4 === 0 ? fanPalette[3] : fanPalette[1])
            : fanPalette[i % fanPalette.length];
      dummy.position.set(cx, cy, cz);
      dummy.rotation.set(0, ((i % 3) - 1) * 0.12, 0);
      dummy.scale.set(1, 0.85 + ((i * 13) % 5) * 0.11, 1);
      dummy.updateMatrix();
      crowdMesh.setMatrixAt(i, dummy.matrix);
      crowdMesh.setColorAt(i, color);
    }
    crowdMesh.instanceMatrix.needsUpdate = true;
    if (crowdMesh.instanceColor) crowdMesh.instanceColor.needsUpdate = true;
    this.arenaGroup.add(crowdMesh);

    // 10. Two chunky low-poly 3D goals (Team 0 Red at -L, Team 1 Blue at +L).
    this._buildGoal(-1, L, G, GH, GD, cfg.teamRedHex);
    this._buildGoal(1, L, G, GH, GD, cfg.teamBlueHex);
  }

  _buildGoal(side, L, G, GH, GD, hexColor) {
    // side = -1 (Red left goal at -L extending to -L-GD), +1 (Blue right goal at +L extending to +L+GD)
    const frontX = side * L;
    const backX = side * (L + GD);
    const midX = (frontX + backX) * 0.5;
    const postThick = 0.36;

    // Goal frame (1 draw call per goal).
    const frameParts = [
      makeWorldBox(frontX, GH * 0.5, -G, postThick, GH, postThick),             // Front north post
      makeWorldBox(frontX, GH * 0.5, G, postThick, GH, postThick),              // Front south post
      makeWorldBox(frontX, GH + postThick * 0.4, 0, postThick, postThick, G * 2 + postThick), // Crossbar
      makeWorldBox(backX, GH * 0.5, -G, postThick * 0.72, GH, postThick * 0.72), // Back north post
      makeWorldBox(backX, GH * 0.5, G, postThick * 0.72, GH, postThick * 0.72),  // Back south post
      makeWorldBox(backX, GH + postThick * 0.3, 0, postThick * 0.72, postThick * 0.72, G * 2 + postThick * 0.7), // Back top bar
      makeWorldBox(midX, GH + postThick * 0.3, -G, GD, postThick * 0.72, postThick * 0.72), // Top side bar N
      makeWorldBox(midX, GH + postThick * 0.3, G, GD, postThick * 0.72, postThick * 0.72),  // Top side bar S
      makeWorldBox(midX, 0.14, -G, GD, 0.28, 0.28), // Bottom rail N
      makeWorldBox(midX, 0.14, G, GD, 0.28, 0.28),  // Bottom rail S
      makeWorldBox(backX, 0.14, 0, 0.28, 0.28, G * 2 + 0.28), // Bottom back rail
    ];
    const frameMat = new THREE.MeshToonMaterial({ color: hexColor });
    this.goalFrameMats[side < 0 ? 0 : 1] = frameMat;
    const frameMesh = new THREE.Mesh(
      mergeGeometriesSimple(frameParts),
      frameMat
    );
    this.arenaGroup.add(frameMesh);

    // Goal net panels: back + left + right + roof (1 draw call per goal).
    const backNet = new THREE.PlaneGeometry(G * 2, GH);
    backNet.rotateY(side < 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
    backNet.translate(backX, GH * 0.5, 0);

    const northNet = new THREE.PlaneGeometry(GD, GH);
    northNet.translate(midX, GH * 0.5, -G);

    const southNet = new THREE.PlaneGeometry(GD, GH);
    southNet.rotateY(Math.PI);
    southNet.translate(midX, GH * 0.5, G);

    const roofNet = new THREE.PlaneGeometry(GD, G * 2);
    roofNet.rotateX(-Math.PI * 0.5);
    roofNet.translate(midX, GH, 0);

    const netMesh = new THREE.Mesh(
      mergeGeometriesSimple([backNet, northNet, southNet, roofNet]),
      new THREE.MeshBasicMaterial({
        map: this._netTex,
        color: 0xffffff,
        transparent: true,
        opacity: 0.42,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.arenaGroup.add(netMesh);

    // Subtle colored goal-floor mat (1 draw call per goal).
    const matGeom = new THREE.PlaneGeometry(GD + 0.4, G * 2);
    matGeom.rotateX(-Math.PI * 0.5);
    const matMesh = new THREE.Mesh(
      matGeom,
      new THREE.MeshBasicMaterial({
        color: hexColor,
        transparent: true,
        opacity: 0.28,
      })
    );
    matMesh.position.set(midX, 0.015, 0);
    this.arenaGroup.add(matMesh);
  }

  applyConfig(config) {
    if (!config || typeof config !== 'object') return;
    const style = config.style || {};
    const pitch = config.pitch || {};

    const next = {
      halfLength: Number.isFinite(pitch.halfLength) && pitch.halfLength > 4 ? pitch.halfLength : this._cfg.halfLength,
      halfWidth: Number.isFinite(pitch.halfWidth) && pitch.halfWidth > 4 ? pitch.halfWidth : this._cfg.halfWidth,
      cornerBevel: Number.isFinite(pitch.cornerBevel) && pitch.cornerBevel >= 0 ? pitch.cornerBevel : this._cfg.cornerBevel,
      goalHalfWidth:
        Number.isFinite(pitch.goalHalfWidth) && pitch.goalHalfWidth > 1 ? pitch.goalHalfWidth : this._cfg.goalHalfWidth,
      goalHeight: Number.isFinite(pitch.goalHeight) && pitch.goalHeight > 1 ? pitch.goalHeight : this._cfg.goalHeight,
      goalDepth: this._cfg.goalDepth,
      arenaFloorHex: typeof style.arenaFloorHex === 'string' && style.arenaFloorHex ? style.arenaFloorHex : this._cfg.arenaFloorHex,
      arenaStripeHex:
        typeof style.arenaStripeHex === 'string' && style.arenaStripeHex ? style.arenaStripeHex : this._cfg.arenaStripeHex,
      teamRedHex: typeof style.teamRedHex === 'string' && style.teamRedHex ? style.teamRedHex : this._cfg.teamRedHex,
      teamBlueHex: typeof style.teamBlueHex === 'string' && style.teamBlueHex ? style.teamBlueHex : this._cfg.teamBlueHex,
    };

    const sig = buildConfigSignature(next);
    if (sig === this._configSig) return;
    this._cfg = next;
    this._configSig = sig;
    this._rebuildArena();
  }

  triggerShake(trauma) {
    if (!Number.isFinite(trauma) || trauma <= 0) return;
    this.trauma = Math.min(1.0, this.trauma + trauma);
  }

  triggerHitStop(ms) {
    if (!Number.isFinite(ms) || ms <= 0) return;
    const sec = Math.min(0.25, ms / 1000);
    this.hitStopTimer = Math.max(this.hitStopTimer, sec);
  }

  triggerMegaZoom(x, z, durationSec = 0.3) {
    const dur = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0.3;
    this.megaZoomDuration = Math.max(0.05, dur);
    this.megaZoomTimer = this.megaZoomDuration;
    this._bangerZoomActive = false;
    this.megaZoomTarget.set(Number.isFinite(x) ? x : 0, 0.9, Number.isFinite(z) ? z : 0);
  }

  _startGoalStrobe(durationSec, teamColorHex = '#ffd60a', goalX = null, isBanger = false) {
    const dur = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0.7;
    this._strobeDuration = dur;
    this._strobeTimer = dur;
    this._strobeHz = isBanger ? 14 : 10;
    this._strobeIsBanger = Boolean(isBanger);
    try {
      this._strobeTeamColor.set(teamColorHex || '#ffd60a');
    } catch {
      this._strobeTeamColor.set('#ffd60a');
    }
    if (Number.isFinite(goalX) && Math.abs(goalX) > 1) {
      this._strobeGoalIdx = goalX < 0 ? 0 : 1;
    } else if (isBanger) {
      this._strobeGoalIdx = 2;
    } else {
      this._strobeGoalIdx = -1;
    }
  }

  _restoreArenaLightColors() {
    if (this.neonRailMat) {
      this.neonRailMat.color.copy(this._baseNeonRailColor);
    }
    for (let i = 0; i < 2; i++) {
      const mat = this.goalFrameMats[i];
      if (!mat) continue;
      mat.color.copy(this._baseGoalFrameColors[i]);
      if (mat.emissive) mat.emissive.setHex(0x000000);
    }
  }

  triggerGoalFlash(teamColorHex = '#ffd60a', goalX = null) {
    this._startGoalStrobe(0.7, teamColorHex, goalX, false);
  }

  triggerBangerGoal(goalX, goalZ, teamColorHex = '#ffd60a') {
    const gx = Number.isFinite(goalX) ? goalX : 0;
    const gz = Number.isFinite(goalZ) ? goalZ : 0;
    // Dramatic 115ms impact freeze-frame when the net ripples!
    this.triggerHitStop(115);
    // Slow-mo camera zoom (0.72s, simDt = dt * 0.35) focused smoothly toward the scored goal.
    this.megaZoomDuration = 0.72;
    this.megaZoomTimer = 0.72;
    this._bangerZoomActive = true;
    this.megaZoomTarget.set(gx * 0.65, 1.1, gz * 0.4);
    // Heavy camera shake.
    this.triggerShake(1.0);
    // 1.4s Stadium Goal-Light Strobe at ~14 Hz.
    this._startGoalStrobe(1.4, teamColorHex, gx, true);
  }

  update(dt, ballPos, localPlayerPos) {
    const safeDt = Math.min(Math.max(Number.isFinite(dt) ? dt : 0, 0), 0.1);
    this._shakePhase += safeDt * 58.0;

    // Stadium Goal-Light Strobe runs in real time so lights pop immediately on impact.
    if (this._strobeTimer > 0) {
      this._strobeTimer = Math.max(0, this._strobeTimer - safeDt);
      if (this._strobeTimer <= 0) {
        this._restoreArenaLightColors();
      } else {
        const elapsed = this._strobeDuration - this._strobeTimer;
        const step = Math.floor(elapsed * this._strobeHz);
        const col = this._strobeIsBanger
          ? (step % 3 === 0 ? this._strobeGoldColor : step % 3 === 1 ? this._strobeTeamColor : this._strobeWhiteColor)
          : (step % 2 === 0 ? this._strobeTeamColor : this._strobeWhiteColor);

        if (this.neonRailMat) {
          this.neonRailMat.color.copy(col);
        }
        const emissiveScale = this._strobeIsBanger ? 0.55 : 0.28;
        this._strobeEmissiveTmp.copy(col).multiplyScalar(emissiveScale);
        for (let i = 0; i < 2; i++) {
          const mat = this.goalFrameMats[i];
          if (!mat) continue;
          if (this._strobeGoalIdx === 2 || this._strobeGoalIdx === i) {
            mat.color.copy(col);
            if (mat.emissive) mat.emissive.copy(this._strobeEmissiveTmp);
          } else {
            mat.color.copy(this._baseGoalFrameColors[i]);
            if (mat.emissive) mat.emissive.setHex(0x000000);
          }
        }
      }
    }

    // Smooth camera tracking bias toward midpoint of ball & local player.
    const bx = ballPos && Number.isFinite(ballPos.x) ? ballPos.x : 0;
    const bz = ballPos && Number.isFinite(ballPos.z) ? ballPos.z : 0;
    const px = localPlayerPos && Number.isFinite(localPlayerPos.x) ? localPlayerPos.x : bx;
    const pz = localPlayerPos && Number.isFinite(localPlayerPos.z) ? localPlayerPos.z : bz;

    // Keep both goals cleanly readable on 16:9 Chromebooks while giving lively broadcast drift.
    const aspectScale = this._aspect < 1.68 ? Math.min(1.45, 1.68 / Math.max(0.85, this._aspect)) : 1.0;
    const pitchScale = Math.max(this._cfg.halfLength / 24.0, this._cfg.halfWidth / 14.0);
    const distScale = aspectScale * Math.max(0.85, pitchScale);

    const focusX = Math.max(-5.5, Math.min(5.5, bx * 0.19 + px * 0.08));
    const focusZ = Math.max(-2.6, Math.min(2.6, bz * 0.16 + pz * 0.08));

    this._desiredLook.set(focusX, 0.2, 0.8 + focusZ * 0.6);
    this._desiredCamPos.set(
      focusX * 0.72,
      25.2 * distScale,
      (33.8 + focusZ * 0.35) * distScale
    );

    let effectiveDt = safeDt;
    let isHitStop = false;

    if (this.hitStopTimer > 0) {
      this.hitStopTimer = Math.max(0, this.hitStopTimer - safeDt);
      effectiveDt = 0;
      isHitStop = true;
    } else if (this.megaZoomTimer > 0) {
      this.megaZoomTimer = Math.max(0, this.megaZoomTimer - safeDt);
      const t = 1.0 - this.megaZoomTimer / Math.max(0.05, this.megaZoomDuration);
      // Fast punch-in, graceful ease-out.
      const zoomWeight = Math.sin(Math.min(1, t) * Math.PI);
      if (this._bangerZoomActive) {
        this._desiredLook.lerp(this.megaZoomTarget, 0.8 * zoomWeight + 0.18);
        this._desiredCamPos.set(
          THREE.MathUtils.lerp(this._desiredCamPos.x, this.megaZoomTarget.x * 0.82, 0.74 * zoomWeight + 0.18),
          THREE.MathUtils.lerp(this._desiredCamPos.y, 11.4, 0.78 * zoomWeight + 0.18),
          THREE.MathUtils.lerp(this._desiredCamPos.z, this.megaZoomTarget.z + 14.8, 0.78 * zoomWeight + 0.18)
        );
      } else {
        this._desiredLook.lerp(this.megaZoomTarget, 0.68 * zoomWeight + 0.15);
        this._desiredCamPos.set(
          THREE.MathUtils.lerp(this._desiredCamPos.x, this.megaZoomTarget.x * 0.9, 0.62 * zoomWeight + 0.12),
          THREE.MathUtils.lerp(this._desiredCamPos.y, 14.2, 0.68 * zoomWeight + 0.12),
          THREE.MathUtils.lerp(this._desiredCamPos.z, this.megaZoomTarget.z + 17.5, 0.68 * zoomWeight + 0.12)
        );
      }
      effectiveDt = safeDt * 0.35;
      if (this.megaZoomTimer <= 0) {
        this._bangerZoomActive = false;
      }
    }

    const followAlpha = isHitStop ? 0.0 : 1.0 - Math.exp(-safeDt * (this.megaZoomTimer > 0 ? 12.0 : 5.5));
    this._lookTarget.lerp(this._desiredLook, followAlpha);
    this._camBasePos.lerp(this._desiredCamPos, followAlpha);

    // Quadratic trauma decay camera shake (still vibrates during hit-stop for punchy impact!).
    this.trauma = Math.max(0, this.trauma - safeDt * 1.9);
    const shakeMag = this.trauma * this.trauma;
    const sx = shakeMag * (Math.sin(this._shakePhase * 1.13) + Math.cos(this._shakePhase * 2.31) * 0.4) * 0.85;
    const sy = shakeMag * Math.sin(this._shakePhase * 1.79) * 0.55;
    const sz = shakeMag * Math.cos(this._shakePhase * 1.47) * 0.55;
    const roll = shakeMag * Math.sin(this._shakePhase * 1.61) * 0.028;

    this.camera.position.set(this._camBasePos.x + sx, this._camBasePos.y + sy, this._camBasePos.z + sz);
    this.camera.lookAt(this._lookTarget.x + sx * 0.35, this._lookTarget.y + sy * 0.25, this._lookTarget.z);
    if (roll !== 0) {
      this.camera.rotateZ(roll);
    }

    return effectiveDt;
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }

  getDrawCalls() {
    return this.renderer.info.render.calls;
  }

  dispose() {
    window.removeEventListener('resize', this._onResize);
    this._disposeArenaGroup();
    if (this._glassTex) this._glassTex.dispose();
    if (this._netTex) this._netTex.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement && this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
