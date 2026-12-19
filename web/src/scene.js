import * as THREE from '../vendor/three.module.js';
import {
  DEFAULT_MAP_DEF,
  buildMapScene,
  normalizeMapDef,
  createGlassTexture,
  createNetTexture,
} from './maps/registry.js';

const DEFAULT_TEAM_COLORS = {
  teamRedHex: '#ff3b30',
  teamBlueHex: '#007aff',
};

const CAM_PITCH_MIN = -0.35;
const CAM_PITCH_MAX = 0.55;
const CAM_DIST_MIN = 7.0;
const CAM_DIST_MAX = 28.0;
const CAM_DIST_DEFAULT = 14.5;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function buildMapSignature(mapDef, teamColors) {
  return JSON.stringify([
    mapDef.id,
    mapDef.theme,
    mapDef.pitch,
    mapDef.visuals,
    mapDef.obstacles,
    teamColors.teamRedHex,
    teamColors.teamBlueHex,
  ]);
}

export class ArenaScene {
  constructor(containerEl) {
    this.container = containerEl || document.body;
    const width = this.container.clientWidth || window.innerWidth || 1280;
    const height = Math.max(1, this.container.clientHeight || window.innerHeight || 720);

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
    this.scene.background = new THREE.Color(DEFAULT_MAP_DEF.visuals.skyHex);
    this.scene.fog = new THREE.Fog(DEFAULT_MAP_DEF.visuals.fogHex, 130, 420);

    // Third-person immersive FOV with extended far plane for 180m x 112m stadiums.
    this.camera = new THREE.PerspectiveCamera(58, width / height, 0.25, 550);

    // Exactly 1 HemisphereLight + 1 DirectionalLight for Chromebook performance.
    this._hemiLight = new THREE.HemisphereLight(
      0xe6f4ff,
      0x274d33,
      DEFAULT_MAP_DEF.visuals.ambientIntensity
    );
    this._hemiLight.position.set(0, 60, 0);
    this.scene.add(this._hemiLight);

    this._sunLight = new THREE.DirectionalLight(
      DEFAULT_MAP_DEF.visuals.sunColorHex,
      DEFAULT_MAP_DEF.visuals.sunIntensity
    );
    this._sunLight.position.set(28, 56, 34);
    this.scene.add(this._sunLight);

    this.arenaGroup = new THREE.Group();
    this.scene.add(this.arenaGroup);

    // Shared static textures reused across map rebuilds.
    this._glassTex = createGlassTexture();
    this._netTex = createNetTexture();

    this._mapDef = normalizeMapDef(DEFAULT_MAP_DEF);
    this._hasExplicitMap = false;
    this._teamColors = { ...DEFAULT_TEAM_COLORS };
    this._currentMapHandle = null;
    this._mapSig = '';

    // Third-person mouse-pan orbit state (instant 1-to-1 response on yaw/pitch/dist).
    this._camYaw = Math.PI * 0.5;
    this._camPitch = 0.04;
    this._camDist = CAM_DIST_DEFAULT;
    this._hasPlayerAnchor = false;
    this._anchorPos = new THREE.Vector3(0, 0, 0);
    this._switchGlideTimer = 0;
    this._joinOrbitAngle = 0.45;

    // Camera juice & slow-mo state.
    this.trauma = 0;
    this.hitStopTimer = 0;
    this.megaZoomTimer = 0;
    this.megaZoomDuration = 0.3;
    this.megaZoomTarget = new THREE.Vector3(0, 1.4, 0);
    this._bangerZoomActive = false;
    this._camBasePos = new THREE.Vector3(0, 26, 48);
    this._lookTarget = new THREE.Vector3(0, 1.5, 0);
    this._finalCamPos = new THREE.Vector3();
    this._finalLookPos = new THREE.Vector3();
    this._shakePhase = 0;
    this._aspect = width / height;

    // Arena dynamic goal-light strobe state & pre-allocated colors (zero GC).
    this.neonRailMat = null;
    this.goalFrameMats = [null, null];
    this._baseNeonRailColor = new THREE.Color(DEFAULT_MAP_DEF.visuals.railHex);
    this._baseGoalFrameColors = [new THREE.Color('#f4f7fb'), new THREE.Color('#f4f7fb')];
    this._strobeTimer = 0;
    this._strobeDuration = 0;
    this._strobeHz = 14;
    this._strobeGoalIdx = -1; // -1 = rail only, 0 = red (-X), 1 = blue (+X), 2 = both
    this._strobeIsBanger = false;
    this._strobeTeamColor = new THREE.Color('#ffd60a');
    this._strobeGoldColor = new THREE.Color('#ffe600');
    this._strobeWhiteColor = new THREE.Color('#ffffff');
    this._strobeEmissiveTmp = new THREE.Color(0x000000);

    // Build initial Classic Ragdoll Stadium immediately so Join screen looks alive.
    this._applyAtmosphere(this._mapDef.visuals);
    this._rebuildMap();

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

  _applyAtmosphere(visuals) {
    if (!visuals) return;
    try {
      this.scene.background.set(visuals.skyHex || DEFAULT_MAP_DEF.visuals.skyHex);
    } catch {
      this.scene.background.set(DEFAULT_MAP_DEF.visuals.skyHex);
    }
    try {
      this.scene.fog.color.set(visuals.fogHex || DEFAULT_MAP_DEF.visuals.fogHex);
    } catch {
      this.scene.fog.color.set(DEFAULT_MAP_DEF.visuals.fogHex);
    }
    this.scene.fog.near = 130;
    this.scene.fog.far = 420;

    this._hemiLight.intensity = Number.isFinite(visuals.ambientIntensity)
      ? visuals.ambientIntensity
      : DEFAULT_MAP_DEF.visuals.ambientIntensity;

    try {
      this._sunLight.color.set(visuals.sunColorHex || DEFAULT_MAP_DEF.visuals.sunColorHex);
    } catch {
      this._sunLight.color.set(DEFAULT_MAP_DEF.visuals.sunColorHex);
    }
    this._sunLight.intensity = Number.isFinite(visuals.sunIntensity)
      ? visuals.sunIntensity
      : DEFAULT_MAP_DEF.visuals.sunIntensity;
  }

  _disposeCurrentMap() {
    if (this._currentMapHandle) {
      if (this._currentMapHandle.arenaGroup && this._currentMapHandle.arenaGroup.parent === this.arenaGroup) {
        this.arenaGroup.remove(this._currentMapHandle.arenaGroup);
      }
      if (typeof this._currentMapHandle.dispose === 'function') {
        this._currentMapHandle.dispose();
      }
      this._currentMapHandle = null;
    }
    this.arenaGroup.clear();
    this.neonRailMat = null;
    this.goalFrameMats = [null, null];
  }

  _rebuildMap() {
    this._disposeCurrentMap();
    this._strobeTimer = 0;

    const built = buildMapScene(this._mapDef, {
      teamRedHex: this._teamColors.teamRedHex,
      teamBlueHex: this._teamColors.teamBlueHex,
      netTex: this._netTex,
      glassTex: this._glassTex,
    });

    this._currentMapHandle = built;
    this.arenaGroup.add(built.arenaGroup);
    this.neonRailMat = built.neonRailMat || null;
    this.goalFrameMats = Array.isArray(built.goalFrameMats) ? built.goalFrameMats : [null, null];

    if (built.baseNeonRailColor) {
      this._baseNeonRailColor.copy(built.baseNeonRailColor);
    } else {
      this._baseNeonRailColor.set(this._mapDef.visuals.railHex || '#ffffff');
    }

    if (Array.isArray(built.baseGoalFrameColors)) {
      if (built.baseGoalFrameColors[0]) this._baseGoalFrameColors[0].copy(built.baseGoalFrameColors[0]);
      if (built.baseGoalFrameColors[1]) this._baseGoalFrameColors[1].copy(built.baseGoalFrameColors[1]);
    } else {
      this._baseGoalFrameColors[0].set('#f4f7fb');
      this._baseGoalFrameColors[1].set('#f4f7fb');
    }

    this._mapSig = buildMapSignature(this._mapDef, this._teamColors);
  }

  _extractTeamColors(config) {
    if (!config || typeof config !== 'object' || !config.style) return;
    const style = config.style;
    if (typeof style.teamRedHex === 'string' && style.teamRedHex.trim()) {
      this._teamColors.teamRedHex = style.teamRedHex.trim();
    }
    if (typeof style.teamBlueHex === 'string' && style.teamBlueHex.trim()) {
      this._teamColors.teamBlueHex = style.teamBlueHex.trim();
    }
  }

  applyMap(mapDef, config) {
    this._extractTeamColors(config);
    const mergedSource = mapDef && typeof mapDef === 'object' ? mapDef : DEFAULT_MAP_DEF;
    const nextMap = normalizeMapDef(mergedSource);

    // If mapDef omitted pitch dimensions but config.pitch is present, inherit them cleanly.
    if (config && config.pitch && (!mapDef || !mapDef.pitch)) {
      const p = config.pitch;
      if (Number.isFinite(p.halfLength) && p.halfLength >= 6) nextMap.pitch.halfLength = p.halfLength;
      if (Number.isFinite(p.halfWidth) && p.halfWidth >= 5) nextMap.pitch.halfWidth = p.halfWidth;
      if (Number.isFinite(p.cornerBevel) && p.cornerBevel >= 0) nextMap.pitch.cornerBevel = p.cornerBevel;
      if (Number.isFinite(p.goalHalfWidth) && p.goalHalfWidth >= 1.5) nextMap.pitch.goalHalfWidth = p.goalHalfWidth;
      if (Number.isFinite(p.goalHeight) && p.goalHeight >= 1.5) nextMap.pitch.goalHeight = p.goalHeight;
      if (Number.isFinite(p.goalDepth) && p.goalDepth >= 1.2) nextMap.pitch.goalDepth = p.goalDepth;
    }

    this._hasExplicitMap = true;
    this._applyAtmosphere(nextMap.visuals);

    const sig = buildMapSignature(nextMap, this._teamColors);
    if (sig === this._mapSig) return;
    this._mapDef = nextMap;
    this._rebuildMap();
  }

  applyConfig(config) {
    if (!config || typeof config !== 'object') return;
    this._extractTeamColors(config);

    // Before applyMap() is called, allow config.pitch to drive pitch dims cleanly.
    if (!this._hasExplicitMap && config.pitch && typeof config.pitch === 'object') {
      const p = config.pitch;
      const nextPitch = { ...this._mapDef.pitch };
      if (Number.isFinite(p.halfLength) && p.halfLength >= 6) nextPitch.halfLength = p.halfLength;
      if (Number.isFinite(p.halfWidth) && p.halfWidth >= 5) nextPitch.halfWidth = p.halfWidth;
      if (Number.isFinite(p.cornerBevel) && p.cornerBevel >= 0) nextPitch.cornerBevel = p.cornerBevel;
      if (Number.isFinite(p.goalHalfWidth) && p.goalHalfWidth >= 1.5) nextPitch.goalHalfWidth = p.goalHalfWidth;
      if (Number.isFinite(p.goalHeight) && p.goalHeight >= 1.5) nextPitch.goalHeight = p.goalHeight;
      if (Number.isFinite(p.goalDepth) && p.goalDepth >= 1.2) nextPitch.goalDepth = p.goalDepth;
      this._mapDef = { ...this._mapDef, pitch: nextPitch };
    }

    const sig = buildMapSignature(this._mapDef, this._teamColors);
    if (sig === this._mapSig) return;
    this._rebuildMap();
  }

  setCameraOrbit(yaw, pitch, dist) {
    if (Number.isFinite(yaw)) {
      this._camYaw = yaw;
    }
    if (Number.isFinite(pitch)) {
      this._camPitch = clamp(pitch, CAM_PITCH_MIN, CAM_PITCH_MAX);
    }
    if (Number.isFinite(dist)) {
      this._camDist = clamp(dist, CAM_DIST_MIN, CAM_DIST_MAX);
    }
  }

  getCameraOrbit() {
    return {
      yaw: this._camYaw,
      pitch: this._camPitch,
      dist: this._camDist,
    };
  }

  triggerControlSwitch(durationSec = 0.55) {
    const dur = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0.55;
    this._switchGlideTimer = Math.max(this._switchGlideTimer, dur);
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
    this.megaZoomTarget.set(Number.isFinite(x) ? x : 0, 1.35, Number.isFinite(z) ? z : 0);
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
    const gh = this._mapDef.pitch.goalHeight || 4.6;
    // Dramatic 115ms impact freeze-frame when the net ripples.
    this.triggerHitStop(115);
    // Slow-mo camera zoom (0.72s, simDt = dt * 0.35) focused toward the scored goal.
    this.megaZoomDuration = 0.72;
    this.megaZoomTimer = 0.72;
    this._bangerZoomActive = true;
    this.megaZoomTarget.set(gx, Math.max(1.2, gh * 0.42), gz * 0.5);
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

    let effectiveDt = safeDt;
    let isHitStop = false;
    if (this.hitStopTimer > 0) {
      this.hitStopTimer = Math.max(0, this.hitStopTimer - safeDt);
      effectiveDt = 0;
      isHitStop = true;
    }

    const hasLocalPlayer =
      localPlayerPos &&
      Number.isFinite(localPlayerPos.x) &&
      Number.isFinite(localPlayerPos.z);

    if (hasLocalPlayer) {
      const px = localPlayerPos.x;
      const py = Number.isFinite(localPlayerPos.y) ? localPlayerPos.y : 0;
      const pz = localPlayerPos.z;

      if (!isHitStop) {
        if (this._switchGlideTimer > 0) {
          this._switchGlideTimer = Math.max(0, this._switchGlideTimer - safeDt);
        }
        const jumpDistSq =
          (px - this._anchorPos.x) ** 2 +
          (py - this._anchorPos.y) ** 2 +
          (pz - this._anchorPos.z) ** 2;
        if (!this._hasPlayerAnchor || (this._switchGlideTimer <= 0 && jumpDistSq > 64.0)) {
          this._anchorPos.set(px, py, pz);
          this._hasPlayerAnchor = true;
        } else {
          // Glide dramatically onto newly switched AI teammate; otherwise snappy follow.
          const followRate = this._switchGlideTimer > 0 ? 8.5 : 24.0;
          const posAlpha = 1.0 - Math.exp(-safeDt * followRate);
          this._anchorPos.x += (px - this._anchorPos.x) * posAlpha;
          this._anchorPos.y += (py - this._anchorPos.y) * posAlpha;
          this._anchorPos.z += (pz - this._anchorPos.z) * posAlpha;
          if (this._switchGlideTimer > 0 && jumpDistSq < 0.08) {
            this._switchGlideTimer = 0;
          }
        }
      }

      const ax = this._anchorPos.x;
      const ay = this._anchorPos.y;
      const az = this._anchorPos.z;

      // Exact universal third-person mouse-pan orbit math (1-to-1 instant yaw/pitch/dist).
      const sinYaw = Math.sin(this._camYaw);
      const cosYaw = Math.cos(this._camYaw);
      const camElev = Math.max(0.05, 0.28 - this._camPitch * 0.65);
      const cosElev = Math.cos(camElev);
      const sinElev = Math.sin(camElev);
      const cosPitch = Math.cos(this._camPitch);
      const sinPitch = Math.sin(this._camPitch);

      const camX = ax - sinYaw * this._camDist * cosElev;
      const camZ = az - cosYaw * this._camDist * cosElev;
      const camY = Math.max(1.4, ay + 2.85 + sinElev * this._camDist);

      const lookDist = 20.0;
      const lookX = ax + sinYaw * lookDist * cosPitch;
      const lookY = Math.max(0.8, ay + 2.35 + sinPitch * lookDist);
      const lookZ = az + cosYaw * lookDist * cosPitch;

      this._camBasePos.set(camX, camY, camZ);
      this._lookTarget.set(lookX, lookY, lookZ);
    } else {
      // Join-screen / spectator panoramic orbit gently flying over the 180m x 112m stadium.
      this._hasPlayerAnchor = false;
      this._switchGlideTimer = 0;
      if (!isHitStop) {
        this._joinOrbitAngle += safeDt * 0.14;
      }
      const L = this._mapDef.pitch.halfLength || 90.0;
      const W = this._mapDef.pitch.halfWidth || 56.0;
      const radiusX = Math.max(64.0, L * 1.12);
      const radiusZ = Math.max(48.0, W * 1.38);
      const orbitY = Math.max(32.0, Math.min(54.0, W * 0.88));

      this._camBasePos.set(
        Math.cos(this._joinOrbitAngle) * radiusX,
        orbitY,
        Math.sin(this._joinOrbitAngle) * radiusZ
      );
      const bx = ballPos && Number.isFinite(ballPos.x) ? ballPos.x * 0.12 : 0;
      const bz = ballPos && Number.isFinite(ballPos.z) ? ballPos.z * 0.12 : 0;
      this._lookTarget.set(bx, 1.5, bz);
    }

    this._finalCamPos.copy(this._camBasePos);
    this._finalLookPos.copy(this._lookTarget);

    // Slow-mo zoom toward goal or mega-shot target, then glide right back behind player.
    if (!isHitStop && this.megaZoomTimer > 0) {
      this.megaZoomTimer = Math.max(0, this.megaZoomTimer - safeDt);
      const t = 1.0 - this.megaZoomTimer / Math.max(0.05, this.megaZoomDuration);
      const zoomWeight = Math.sin(Math.min(1, t) * Math.PI);
      const lookBlend = this._bangerZoomActive ? 0.88 * zoomWeight : 0.65 * zoomWeight;
      const posBlend = this._bangerZoomActive ? 0.58 * zoomWeight : 0.36 * zoomWeight;

      this._finalLookPos.lerp(this.megaZoomTarget, lookBlend);

      // Pull toward target along the current viewing direction so any camera yaw frames cleanly.
      let dx = this._camBasePos.x - this.megaZoomTarget.x;
      let dz = this._camBasePos.z - this.megaZoomTarget.z;
      const horizLen = Math.hypot(dx, dz);
      if (horizLen < 0.01) {
        dx = -Math.sin(this._camYaw);
        dz = -Math.cos(this._camYaw);
      } else {
        dx /= horizLen;
        dz /= horizLen;
      }
      const focusDist = this._bangerZoomActive ? 19.0 : 21.0;
      const focusY = this._bangerZoomActive ? 8.4 : 9.8;
      const targetCamX = this.megaZoomTarget.x + dx * focusDist;
      const targetCamZ = this.megaZoomTarget.z + dz * focusDist;

      this._finalCamPos.set(
        THREE.MathUtils.lerp(this._camBasePos.x, targetCamX, posBlend),
        THREE.MathUtils.lerp(this._camBasePos.y, focusY, posBlend),
        THREE.MathUtils.lerp(this._camBasePos.z, targetCamZ, posBlend)
      );

      effectiveDt = safeDt * 0.35;
      if (this.megaZoomTimer <= 0) {
        this._bangerZoomActive = false;
      }
    }

    // Quadratic trauma decay camera shake (still vibrates during hit-stop for punchy impact).
    this.trauma = Math.max(0, this.trauma - safeDt * 1.9);
    const shakeMag = this.trauma * this.trauma;
    const sx = shakeMag * (Math.sin(this._shakePhase * 1.13) + Math.cos(this._shakePhase * 2.31) * 0.4) * 0.72;
    const sy = shakeMag * Math.sin(this._shakePhase * 1.79) * 0.48;
    const sz = shakeMag * Math.cos(this._shakePhase * 1.47) * 0.48;
    const roll = shakeMag * Math.sin(this._shakePhase * 1.61) * 0.025;

    this.camera.position.set(
      this._finalCamPos.x + sx,
      Math.max(1.0, this._finalCamPos.y + sy),
      this._finalCamPos.z + sz
    );
    this.camera.lookAt(
      this._finalLookPos.x + sx * 0.3,
      this._finalLookPos.y + sy * 0.22,
      this._finalLookPos.z
    );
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
    this._disposeCurrentMap();
    if (this._glassTex) this._glassTex.dispose();
    if (this._netTex) this._netTex.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement && this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
