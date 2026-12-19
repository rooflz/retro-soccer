import * as THREE from '../../vendor/three.module.js';
import {
  registerMapTheme,
  mergeGeometriesSimple,
  makeSegmentBox,
  createChamferedTurfGeometry,
  createGlassTexture,
  getPitchSegments,
  buildGoals,
  buildObstacles,
} from './registry.js';

function hexToRgba(hex, alpha) {
  try {
    const c = new THREE.Color(hex);
    const r = Math.round(c.r * 255);
    const g = Math.round(c.g * 255);
    const b = Math.round(c.b * 255);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  } catch {
    return `rgba(255, 255, 255, ${alpha})`;
  }
}

function createStadiumTurfTexture(pitch, visuals, teamRedHex, teamBlueHex) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  const L = pitch.halfLength;
  const HW = pitch.halfWidth;
  const B = Math.max(0, Math.min(pitch.cornerBevel || 0, L * 0.4, HW * 0.4));
  const G = pitch.goalHalfWidth;

  // Alternating crisp 10m stadium mowing stripes along pitch length (~18 stripes across 180m).
  const stripeCount = Math.max(12, Math.round((L * 2) / 10.0));
  const sw = W / stripeCount;
  for (let i = 0; i < stripeCount; i++) {
    ctx.fillStyle = i % 2 === 0 ? visuals.turfHex : visuals.stripeHex;
    ctx.fillRect(Math.floor(i * sw), 0, Math.ceil(sw) + 1, H);
  }

  // Subtle perpendicular cross-mow bands for authentic close-up turf texture.
  const crossBands = 10;
  const ch = H / crossBands;
  for (let j = 0; j < crossBands; j++) {
    if (j % 2 === 0) {
      ctx.fillStyle = 'rgba(255, 255, 240, 0.032)';
      ctx.fillRect(0, Math.floor(j * ch), W, Math.ceil(ch) + 1);
    }
  }

  // Gentle daylight sun sheen across the center pitch & slight edge grounding.
  const sheen = ctx.createRadialGradient(W * 0.5, H * 0.48, H * 0.08, W * 0.5, H * 0.5, W * 0.58);
  sheen.addColorStop(0, 'rgba(255, 252, 224, 0.13)');
  sheen.addColorStop(0.62, 'rgba(255, 255, 255, 0.0)');
  sheen.addColorStop(1, 'rgba(8, 32, 16, 0.16)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, W, H);

  // World meter -> canvas pixel helpers.
  const px = (x) => ((x + L) / (L * 2)) * W;
  const py = (z) => ((z + HW) / (HW * 2)) * H;
  const sx = (dx) => (dx / (L * 2)) * W;
  const sy = (dz) => (dz / (HW * 2)) * H;
  const inset = 0.28;

  // Scaled stadium pitch markings for 180m x 112m arena (clamped cleanly on compact custom pitches).
  const penBoxD = Math.min(26.0, L * 0.42);
  const penBoxHW = Math.min(HW - 3.0, Math.max(G + 5.0, Math.min(24.0, HW * 0.78)));
  const goalBoxD = Math.min(10.0, penBoxD * 0.42);
  const goalBoxHW = Math.min(penBoxHW - 3.0, Math.max(G + 2.0, Math.min(12.0, G + 4.0)));
  const penSpotDist = Math.min(18.0, penBoxD * 0.7);
  const circleR = Math.min(13.5, HW * 0.35, L * 0.22);

  // Subtle team goal-mouth tint inside each 6-yard goal box.
  ctx.fillStyle = hexToRgba(teamRedHex, 0.14);
  ctx.fillRect(px(-L), py(-goalBoxHW), sx(goalBoxD), sy(goalBoxHW * 2));
  ctx.fillStyle = hexToRgba(teamBlueHex, 0.14);
  ctx.fillRect(px(L - goalBoxD), py(-goalBoxHW), sx(goalBoxD), sy(goalBoxHW * 2));

  // Crisp bright white painted stadium lines.
  const lineW = 3.2;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)';
  ctx.lineWidth = lineW;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Perimeter touchlines & goal lines matching the chamfered rebound cage.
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

  // 9.15m center circle & center kickoff spot.
  ctx.save();
  ctx.translate(px(0), py(0));
  ctx.scale(sx(1), sy(1));
  ctx.lineWidth = lineW / sx(1);
  ctx.beginPath();
  ctx.arc(0, 0, circleR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
  ctx.beginPath();
  ctx.arc(0, 0, 0.62, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Penalty boxes (26m x 48m on 180m x 112m stadium).
  ctx.lineWidth = lineW;
  ctx.strokeRect(px(-L + inset), py(-penBoxHW), sx(penBoxD), sy(penBoxHW * 2));
  ctx.strokeRect(px(L - inset - penBoxD), py(-penBoxHW), sx(penBoxD), sy(penBoxHW * 2));

  // Goal boxes (10m x 24m on 180m x 112m stadium).
  ctx.strokeRect(px(-L + inset), py(-goalBoxHW), sx(goalBoxD), sy(goalBoxHW * 2));
  ctx.strokeRect(px(L - inset - goalBoxD), py(-goalBoxHW), sx(goalBoxD), sy(goalBoxHW * 2));

  // Penalty spots & penalty arcs.
  const arcCos = Math.max(-0.98, Math.min(0.98, (penBoxD - penSpotDist) / circleR));
  const arcHalfAng = Math.acos(arcCos);

  ctx.save();
  ctx.translate(px(-L + inset + penSpotDist), py(0));
  ctx.scale(sx(1), sy(1));
  ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
  ctx.beginPath();
  ctx.arc(0, 0, 0.52, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = lineW / sx(1);
  ctx.beginPath();
  ctx.arc(0, 0, circleR, -arcHalfAng, arcHalfAng);
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.translate(px(L - inset - penSpotDist), py(0));
  ctx.scale(sx(1), sy(1));
  ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
  ctx.beginPath();
  ctx.arc(0, 0, 0.52, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = lineW / sx(1);
  ctx.beginPath();
  ctx.arc(0, 0, circleR, Math.PI - arcHalfAng, Math.PI + arcHalfAng);
  ctx.stroke();
  ctx.restore();

  // Corner arcs hugging all 4 corners inside the chamfered cage.
  const cornerArcR = 2.2;
  const cornerSpecs = [
    { x: -L + inset, z: -HW + inset, sxSign: -1, szSign: -1, sharpStart: 0, sharpEnd: Math.PI * 0.5, bevStart: Math.PI, bevEnd: Math.PI * 1.5 },
    { x: L - inset, z: -HW + inset, sxSign: 1, szSign: -1, sharpStart: Math.PI * 0.5, sharpEnd: Math.PI, bevStart: Math.PI * 1.5, bevEnd: Math.PI * 2 },
    { x: L - inset, z: HW - inset, sxSign: 1, szSign: 1, sharpStart: Math.PI, sharpEnd: Math.PI * 1.5, bevStart: 0, bevEnd: Math.PI * 0.5 },
    { x: -L + inset, z: HW - inset, sxSign: -1, szSign: 1, sharpStart: Math.PI * 1.5, sharpEnd: Math.PI * 2, bevStart: Math.PI * 0.5, bevEnd: Math.PI },
  ];
  cornerSpecs.forEach((ca) => {
    ctx.save();
    if (B > 0.5) {
      const cx = ca.sxSign < 0 ? -L + B : L - B;
      const cz = ca.szSign < 0 ? -HW + B : HW - B;
      ctx.translate(px(cx), py(cz));
      ctx.scale(sx(1), sy(1));
      ctx.lineWidth = (lineW * 0.8) / sx(1);
      ctx.beginPath();
      // Keep arc safely inside the diagonal chamfer line (midpoint distance = B * 0.707).
      ctx.arc(0, 0, Math.max(0.35, Math.min(1.8, B * 0.62)), ca.bevStart, ca.bevEnd);
      ctx.stroke();
    } else {
      ctx.translate(px(ca.x), py(ca.z));
      ctx.scale(sx(1), sy(1));
      ctx.lineWidth = (lineW * 0.85) / sx(1);
      ctx.beginPath();
      ctx.arc(0, 0, cornerArcR, ca.sharpStart, ca.sharpEnd);
      ctx.stroke();
    }
    ctx.restore();
  });

  // Vivid team-colored inner goal-line accent stripes so both goals read instantly.
  ctx.lineWidth = 6.5;
  ctx.strokeStyle = teamRedHex;
  ctx.beginPath();
  ctx.moveTo(px(-L + inset), py(-G));
  ctx.lineTo(px(-L + inset), py(G));
  ctx.stroke();

  ctx.strokeStyle = teamBlueHex;
  ctx.beginPath();
  ctx.moveTo(px(L - inset), py(-G));
  ctx.lineTo(px(L - inset), py(G));
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function buildClassicStadium(mapDef, deps = {}) {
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

  // 1. Wide exterior stadium concourse apron (1 draw call).
  const apronGeom = new THREE.PlaneGeometry(L * 2 + 260, W * 2 + 220);
  apronGeom.rotateX(-Math.PI / 2);
  const apronMat = new THREE.MeshLambertMaterial({ color: visuals.apronHex });
  const apronMesh = new THREE.Mesh(apronGeom, apronMat);
  apronMesh.position.y = -0.10;
  arenaGroup.add(apronMesh);
  disposables.add(apronGeom);
  disposables.add(apronMat);

  // 2. Darker grass pitch surround track skirt outside the rebound cage (1 draw call).
  const skirtGeom = new THREE.PlaneGeometry(L * 2 + 34, W * 2 + 30);
  skirtGeom.rotateX(-Math.PI / 2);
  const skirtMat = new THREE.MeshLambertMaterial({ color: 0x206134 });
  const skirtMesh = new THREE.Mesh(skirtGeom, skirtMat);
  skirtMesh.position.y = -0.05;
  arenaGroup.add(skirtMesh);
  disposables.add(skirtGeom);
  disposables.add(skirtMat);

  // 3. Life-size chamfered grass pitch with 1024x512 markings texture (1 draw call).
  const turfGeom = createChamferedTurfGeometry(L, W, B);
  const turfTex = createStadiumTurfTexture(pitch, visuals, teamRedHex, teamBlueHex);
  const turfMat = new THREE.MeshLambertMaterial({ map: turfTex });
  const turfMesh = new THREE.Mesh(turfGeom, turfMat);
  arenaGroup.add(turfMesh);
  disposables.add(turfGeom);
  disposables.add(turfTex);
  disposables.add(turfMat);

  // Build perimeter wall segments (splitting North & South at x = 0 for team-colored dasher ribbons).
  const baseSegments = getPitchSegments(pitch);
  const splitSegments = [];
  for (const s of baseSegments) {
    if (s.x1 < -0.5 && s.x2 > 0.5) {
      splitSegments.push({ x1: s.x1, z1: s.z1, x2: 0, z2: (s.z1 + s.z2) * 0.5 });
      splitSegments.push({ x1: 0, z1: (s.z1 + s.z2) * 0.5, x2: s.x2, z2: s.z2 });
    } else if (s.x2 < -0.5 && s.x1 > 0.5) {
      splitSegments.push({ x1: s.x1, z1: s.z1, x2: 0, z2: (s.z1 + s.z2) * 0.5 });
      splitSegments.push({ x1: 0, z1: (s.z1 + s.z2) * 0.5, x2: s.x2, z2: s.z2 });
    } else {
      splitSegments.push(s);
    }
  }

  const kickH = Math.min(1.4, WH * 0.25);

  // 4. Lower solid dasher kickboard (1 draw call).
  const kickParts = baseSegments.map((s) => makeSegmentBox(s.x1, s.z1, s.x2, s.z2, 0, kickH, 0.42));
  const kickGeom = mergeGeometriesSimple(kickParts);
  kickParts.forEach((g) => g && g.dispose());
  const kickMat = new THREE.MeshLambertMaterial({ color: 0x162638 });
  arenaGroup.add(new THREE.Mesh(kickGeom, kickMat));
  disposables.add(kickGeom);
  disposables.add(kickMat);

  // 5-6. Team-colored dasher ribbon strips (Team 0 Red on -X half, Team 1 Blue on +X half; 2 draw calls).
  const redRibbonParts = [];
  const blueRibbonParts = [];
  for (const s of splitSegments) {
    const midX = (s.x1 + s.x2) * 0.5;
    const strip = makeSegmentBox(s.x1, s.z1, s.x2, s.z2, kickH * 0.34, kickH * 0.46, 0.48);
    if (!strip) continue;
    if (midX < 0) redRibbonParts.push(strip);
    else blueRibbonParts.push(strip);
  }
  const redRibbonGeom = mergeGeometriesSimple(redRibbonParts);
  redRibbonParts.forEach((g) => g && g.dispose());
  const redRibbonMat = new THREE.MeshBasicMaterial({ color: teamRedHex });
  arenaGroup.add(new THREE.Mesh(redRibbonGeom, redRibbonMat));
  disposables.add(redRibbonGeom);
  disposables.add(redRibbonMat);

  const blueRibbonGeom = mergeGeometriesSimple(blueRibbonParts);
  blueRibbonParts.forEach((g) => g && g.dispose());
  const blueRibbonMat = new THREE.MeshBasicMaterial({ color: teamBlueHex });
  arenaGroup.add(new THREE.Mesh(blueRibbonGeom, blueRibbonMat));
  disposables.add(blueRibbonGeom);
  disposables.add(blueRibbonMat);

  // 7. Full-height translucent rebound plexiglass walls with repeating 9m panel seams (1 draw call).
  const glassH = Math.max(0.6, WH - kickH);
  const glassParts = baseSegments.map((s) =>
    makeSegmentBox(s.x1, s.z1, s.x2, s.z2, kickH, glassH, 0.14, 1 / 9.0)
  );
  const glassGeom = mergeGeometriesSimple(glassParts);
  glassParts.forEach((g) => g && g.dispose());
  const glassMat = new THREE.MeshBasicMaterial({
    map: glassTex,
    color: 0xd0eeff,
    transparent: true,
    opacity: 0.21,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  arenaGroup.add(new THREE.Mesh(glassGeom, glassMat));
  disposables.add(glassGeom);
  disposables.add(glassMat);

  // 8. Bright stadium top rail (strobes dynamically on goals via ArenaScene; 1 draw call).
  const railParts = baseSegments.map((s) => makeSegmentBox(s.x1, s.z1, s.x2, s.z2, WH, 0.24, 0.30));
  const railGeom = mergeGeometriesSimple(railParts);
  railParts.forEach((g) => g && g.dispose());
  const baseNeonRailColor = new THREE.Color(visuals.railHex || '#ffffff');
  const neonRailMat = new THREE.MeshBasicMaterial({ color: baseNeonRailColor.clone() });
  arenaGroup.add(new THREE.Mesh(railGeom, neonRailMat));
  disposables.add(railGeom);
  disposables.add(neonRailMat);

  // 9. Instanced perimeter steel glass posts (1 draw call).
  const dummy = new THREE.Object3D();
  const postCoords = [];
  for (const s of baseSegments) {
    const len = Math.hypot(s.x2 - s.x1, s.z2 - s.z1);
    const steps = Math.max(1, Math.round(len / 9.0));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const px = s.x1 + (s.x2 - s.x1) * t;
      const pz = s.z1 + (s.z2 - s.z1) * t;
      let dup = false;
      for (let k = 0; k < postCoords.length; k++) {
        if (Math.hypot(postCoords[k].x - px, postCoords[k].z - pz) < 0.45) {
          dup = true;
          break;
        }
      }
      if (!dup) postCoords.push({ x: px, z: pz });
    }
  }
  const postH = WH + 0.28;
  const postGeom = new THREE.BoxGeometry(0.30, postH, 0.30);
  const postMat = new THREE.MeshLambertMaterial({ color: 0x455f7d });
  const postInst = new THREE.InstancedMesh(postGeom, postMat, postCoords.length);
  postCoords.forEach((p, idx) => {
    dummy.position.set(p.x, postH * 0.5, p.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    postInst.setMatrixAt(idx, dummy.matrix);
  });
  postInst.instanceMatrix.needsUpdate = true;
  arenaGroup.add(postInst);
  disposables.add(postGeom);
  disposables.add(postMat);

  // 10-17. Huge realistic 16.0m x 6.0m x 5.0m stadium goals (8 draw calls total).
  const { goalFrameMats, baseGoalFrameColors } = buildGoals(
    arenaGroup,
    pitch,
    { teamRedHex, teamBlueHex },
    deps.netTex || null,
    disposables
  );

  // 18-19. Four towering 46m stadium floodlight pylons (2 draw calls: poles + glowing lamp banks).
  const pylonHeight = 46.0;
  const pylonCorners = [
    { x: -L - 16.0, z: -W - 15.0 },
    { x: L + 16.0, z: -W - 15.0 },
    { x: -L - 16.0, z: W + 15.0 },
    { x: L + 16.0, z: W + 15.0 },
  ];
  const poleGeom = new THREE.CylinderGeometry(0.68, 1.4, pylonHeight, 8);
  const poleMat = new THREE.MeshLambertMaterial({ color: 0x4a5d73 });
  const poleInst = new THREE.InstancedMesh(poleGeom, poleMat, pylonCorners.length);

  const lampGeom = new THREE.BoxGeometry(13.5, 4.6, 2.0);
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xfffce8 });
  const lampInst = new THREE.InstancedMesh(lampGeom, lampMat, pylonCorners.length);

  pylonCorners.forEach((tc, idx) => {
    dummy.position.set(tc.x, pylonHeight * 0.5, tc.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poleInst.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(tc.x, pylonHeight + 0.8, tc.z);
    dummy.lookAt(0, 3.0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    lampInst.setMatrixAt(idx, dummy.matrix);
  });
  poleInst.instanceMatrix.needsUpdate = true;
  lampInst.instanceMatrix.needsUpdate = true;
  arenaGroup.add(poleInst);
  arenaGroup.add(lampInst);
  disposables.add(poleGeom);
  disposables.add(poleMat);
  disposables.add(lampGeom);
  disposables.add(lampMat);

  // 20. Tiered stadium grandstands on both long sides + end stands behind goals (1 draw call).
  // Kept set back cleanly so the third-person camera has unobstructed sightlines even along walls.
  const sideSpan = L * 1.98;
  const endSpan = W * 1.92;
  const standDefs = [
    // North long grandstand (3 rising tiers).
    { x: 0, y: 1.8, z: -W - 20.0, sx: sideSpan, sy: 3.6, sz: 9.5 },
    { x: 0, y: 4.1, z: -W - 29.0, sx: sideSpan, sy: 8.2, sz: 9.5 },
    { x: 0, y: 6.75, z: -W - 38.0, sx: sideSpan, sy: 13.5, sz: 9.5 },
    // South long grandstand (3 rising tiers).
    { x: 0, y: 1.8, z: W + 20.0, sx: sideSpan, sy: 3.6, sz: 9.5 },
    { x: 0, y: 4.1, z: W + 29.0, sx: sideSpan, sy: 8.2, sz: 9.5 },
    { x: 0, y: 6.75, z: W + 38.0, sx: sideSpan, sy: 13.5, sz: 9.5 },
    // West end stand behind Red goal (-X, 2 rising tiers).
    { x: -L - 24.0, y: 1.7, z: 0, sx: 9.5, sy: 3.4, sz: endSpan },
    { x: -L - 33.0, y: 4.0, z: 0, sx: 9.5, sy: 8.0, sz: endSpan },
    // East end stand behind Blue goal (+X, 2 rising tiers).
    { x: L + 24.0, y: 1.7, z: 0, sx: 9.5, sy: 3.4, sz: endSpan },
    { x: L + 33.0, y: 4.0, z: 0, sx: 9.5, sy: 8.0, sz: endSpan },
  ];
  const standGeom = new THREE.BoxGeometry(1, 1, 1);
  const standMat = new THREE.MeshLambertMaterial({ color: 0x223349 });
  const standInst = new THREE.InstancedMesh(standGeom, standMat, standDefs.length);
  standDefs.forEach((b, i) => {
    dummy.position.set(b.x, b.y, b.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(b.sx, b.sy, b.sz);
    dummy.updateMatrix();
    standInst.setMatrixAt(i, dummy.matrix);
  });
  standInst.instanceMatrix.needsUpdate = true;
  arenaGroup.add(standInst);
  disposables.add(standGeom);
  disposables.add(standMat);

  // 21. Open-air stadium back-wall awnings/roof canopies over the long stands (1 draw call).
  const canopyDefs = [
    { x: 0, y: 24.0, z: -W - 39.5, sx: sideSpan + 3.0, sy: 1.15, sz: 19.0, rx: 0.14 },
    { x: 0, y: 24.0, z: W + 39.5, sx: sideSpan + 3.0, sy: 1.15, sz: 19.0, rx: -0.14 },
    { x: 0, y: 18.8, z: -W - 43.0, sx: sideSpan + 3.0, sy: 11.2, sz: 1.4, rx: 0 },
    { x: 0, y: 18.8, z: W + 43.0, sx: sideSpan + 3.0, sy: 11.2, sz: 1.4, rx: 0 },
  ];
  const canopyGeom = new THREE.BoxGeometry(1, 1, 1);
  const canopyMat = new THREE.MeshLambertMaterial({ color: 0xe8eff6 });
  const canopyInst = new THREE.InstancedMesh(canopyGeom, canopyMat, canopyDefs.length);
  canopyDefs.forEach((c, i) => {
    dummy.position.set(c.x, c.y, c.z);
    dummy.rotation.set(c.rx, 0, 0);
    dummy.scale.set(c.sx, c.sy, c.sz);
    dummy.updateMatrix();
    canopyInst.setMatrixAt(i, dummy.matrix);
  });
  canopyInst.instanceMatrix.needsUpdate = true;
  arenaGroup.add(canopyInst);
  disposables.add(canopyGeom);
  disposables.add(canopyMat);

  // 22. ~144 colorful instanced low-poly crowd blocks distributed across all four stands (1 draw call).
  const fanEntries = [];
  const cRed = new THREE.Color(teamRedHex);
  const cBlue = new THREE.Color(teamBlueHex);
  const cGold = new THREE.Color('#ffd60a');
  const cWhite = new THREE.Color('#f8fafc');
  const cOrange = new THREE.Color('#ff7a18');
  const cCyan = new THREE.Color('#38e8ff');
  const neutralPalette = [cGold, cWhite, cOrange, cCyan];

  const pickFanColor = (x, idx) => {
    const mod = idx % 7;
    if (x < -16) return mod < 4 ? cRed : neutralPalette[idx % neutralPalette.length];
    if (x > 16) return mod < 4 ? cBlue : neutralPalette[idx % neutralPalette.length];
    return mod === 0 ? cRed : mod === 1 ? cBlue : neutralPalette[idx % neutralPalette.length];
  };

  // North & South stands: 2 rows x 22 = 44 per long stand (88 total) + 28 per end stand = 144 total.
  const fanBaseH = 2.3;
  for (const sideZ of [-1, 1]) {
    for (let row = 0; row < 2; row++) {
      const cols = 22;
      for (let col = 0; col < cols; col++) {
        const idx = fanEntries.length;
        const frac = col / (cols - 1);
        const fx = (frac - 0.5) * (sideSpan - 10.0) + (((idx * 17) % 5) - 2) * 0.85;
        const fz = sideZ * (W + (row === 0 ? 28.5 : 37.5) + (((idx * 11) % 3) - 1) * 1.4);
        const hScale = 0.92 + ((idx * 13) % 5) * 0.11;
        const fy = (row === 0 ? 8.2 : 13.5) + (fanBaseH * hScale) * 0.5;
        fanEntries.push({ x: fx, y: fy, z: fz, ry: (((idx * 7) % 5) - 2) * 0.14, h: hScale, c: pickFanColor(fx, idx) });
      }
    }
  }
  // West & East end stands: 2 rows x 14 = 28 per end stand (56 total).
  for (const sideX of [-1, 1]) {
    for (let row = 0; row < 2; row++) {
      const cols = 14;
      for (let col = 0; col < cols; col++) {
        const idx = fanEntries.length;
        const frac = col / (cols - 1);
        const fz = (frac - 0.5) * (endSpan - 8.0) + (((idx * 19) % 5) - 2) * 0.75;
        const fx = sideX * (L + (row === 0 ? 24.0 : 33.0) + (((idx * 13) % 3) - 1) * 1.4);
        const hScale = 0.92 + ((idx * 11) % 5) * 0.11;
        const fy = (row === 0 ? 3.4 : 8.0) + (fanBaseH * hScale) * 0.5;
        const color = (idx % 5 < 3)
          ? (sideX < 0 ? cRed : cBlue)
          : neutralPalette[idx % neutralPalette.length];
        fanEntries.push({ x: fx, y: fy, z: fz, ry: Math.PI * 0.5 + (((idx * 7) % 5) - 2) * 0.12, h: hScale, c: color });
      }
    }
  }

  const crowdGeom = new THREE.BoxGeometry(2.0, fanBaseH, 1.4);
  const crowdMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const crowdInst = new THREE.InstancedMesh(crowdGeom, crowdMat, fanEntries.length);
  for (let i = 0; i < fanEntries.length; i++) {
    const f = fanEntries[i];
    dummy.position.set(f.x, f.y, f.z);
    dummy.rotation.set(0, f.ry, 0);
    dummy.scale.set(1, f.h, 1);
    dummy.updateMatrix();
    crowdInst.setMatrixAt(i, dummy.matrix);
    crowdInst.setColorAt(i, f.c);
  }
  crowdInst.instanceMatrix.needsUpdate = true;
  if (crowdInst.instanceColor) crowdInst.instanceColor.needsUpdate = true;
  arenaGroup.add(crowdInst);
  disposables.add(crowdGeom);
  disposables.add(crowdMat);

  // Optional map obstacles (if custom JSON maps reuse the stadium theme with obstacles!).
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

registerMapTheme('stadium', buildClassicStadium);
