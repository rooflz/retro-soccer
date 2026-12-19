// WebSocket client, snapshot ring buffer, interpolation, and local movement prediction.

const DEFAULT_INTERP_MS = 65;
const MIN_INTERP_MS = 30;
const MAX_INTERP_MS = 200;
const MAX_SNAPSHOTS = 12;
const MAX_EXTRAP_MS = 80;
const MAX_PENDING_INPUTS = 60;
const HARD_SNAP_DIST = 4.5;
const ERROR_DECAY_RATE = 14.0;
const FIXED_INPUT_DT = 1 / 30;

function parseInterpDelayMs() {
  try {
    const raw = new URLSearchParams(window.location.search).get('interp');
    if (raw === null || raw.trim() === '') return DEFAULT_INTERP_MS;
    const val = Number(raw);
    if (!Number.isFinite(val)) return DEFAULT_INTERP_MS;
    return Math.min(MAX_INTERP_MS, Math.max(MIN_INTERP_MS, val));
  } catch {
    return DEFAULT_INTERP_MS;
  }
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpAngle(a, b, t) {
  let diff = (b - a) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

function clampToPitch(x, z, radius, cfg, mapPitch = null) {
  const pitch = mapPitch || cfg?.pitch;
  const halfLen = pitch?.halfLength ?? 90.0;
  const halfWid = pitch?.halfWidth ?? 56.0;
  const bevel = pitch?.cornerBevel ?? 5.0;
  const r = radius ?? 0.85;

  let cx = Math.min(halfLen - r, Math.max(-(halfLen - r), x));
  let cz = Math.min(halfWid - r, Math.max(-(halfWid - r), z));

  // Chamfered 45-degree corner constraint
  if (bevel > 0) {
    const limit = halfLen + halfWid - bevel - r * Math.SQRT2;
    const sx = cx >= 0 ? 1 : -1;
    const sz = cz >= 0 ? 1 : -1;
    const sum = Math.abs(cx) + Math.abs(cz);
    if (sum > limit) {
      const push = (sum - limit) * 0.5;
      cx -= sx * push;
      cz -= sz * push;
    }
  }

  return { x: cx, z: cz };
}

function lerpIfNumber(a, b, t) {
  if (typeof a === 'number' && typeof b === 'number' && Number.isFinite(a) && Number.isFinite(b)) {
    return lerp(a, b, t);
  }
  return b ?? a ?? 0;
}

function canPredictState(stateName) {
  // Defer local XZ prediction during RAGDOLL, STUNNED, SLIDING, BELLY_FLOP, etc.
  return stateName === 'NORMAL' || stateName === 'JOCKEY';
}

function stepPredictedMotion(state, input, dt, cfg, isOnFire, turboAvail, isJockeying = false, mapPitch = null, isCharging = false) {
  const playerCfg = cfg?.player;
  const accel = playerCfg?.accel ?? 65.0;
  const baseRun = playerCfg?.runSpeed ?? 12.5;
  const baseTurbo = playerCfg?.turboSpeed ?? 18.5;
  const friction = playerCfg?.friction ?? 0.84;
  const radius = playerCfg?.radius ?? 0.85;

  const fireMult = isOnFire ? 1.2 : 1.0;
  const jockeyMult = isJockeying ? 0.74 : 1.0;
  const usingTurbo = !isJockeying && !isCharging && Boolean(input.turbo) && (isOnFire || turboAvail > 1.0);
  const maxSpeed = isCharging
    ? baseRun * 0.82 * fireMult
    : (usingTurbo ? baseTurbo : baseRun) * fireMult * jockeyMult;

  const dx = input.dx || 0;
  const dz = input.dz || 0;
  const mag = Math.hypot(dx, dz);

  if (mag > 0.001) {
    state.vx += dx * accel * dt;
    state.vz += dz * accel * dt;
    const spd = Math.hypot(state.vx, state.vz);
    if (spd > maxSpeed) {
      const scale = maxSpeed / spd;
      state.vx *= scale;
      state.vz *= scale;
    }
  } else {
    const damp = Math.pow(friction, dt * 30);
    state.vx *= damp;
    state.vz *= damp;
    if (Math.hypot(state.vx, state.vz) < 0.05) {
      state.vx = 0;
      state.vz = 0;
    }
  }

  const next = clampToPitch(state.x + state.vx * dt, state.z + state.vz * dt, radius, cfg, mapPitch);
  state.x = next.x;
  state.z = next.z;
}

export class NetClient {
  constructor(callbacks = {}) {
    this.interpDelayMs = parseInterpDelayMs();
    this.authToken = '';
    this.ws = null;
    this._connectPromise = null;

    this.playerId = '';
    this.roomCode = '';
    this.seq = 0;
    this.snapshots = [];
    this.pendingInputs = [];

    this.latestConfig = null;
    this.latestMapPitch = null;
    this.latestPhase = 'WARMUP';
    this.latestLocalState = 'NORMAL';
    this.latestLocalFire = false;
    this.latestLocalTurbo = 100;
    this.latestLocalCharging = false;
    this._lastInterpTimeMs = 0;

    // Local prediction & reconciliation state
    this.pred = {
      initialized: false,
      x: 0,
      z: 0,
      vx: 0,
      vz: 0,
      errorX: 0,
      errorZ: 0,
    };

    // Callbacks (can be passed in constructor or assigned as properties)
    this.onOpen = callbacks.onOpen || null;
    this.onWelcome = callbacks.onWelcome || null;
    this.onRoomState = callbacks.onRoomState || null;
    this.onSnapshot = callbacks.onSnapshot || null;
    this.onEvent = callbacks.onEvent || null;
    this.onError = callbacks.onError || null;
    this.onDisconnect = callbacks.onDisconnect || null;
  }

  setAuthToken(token) {
    this.authToken = typeof token === 'string' ? token : '';
  }

  setLocalPlayerId(id) {
    const nextId = typeof id === 'string' ? id : '';
    if (this.playerId === nextId) return;
    this.playerId = nextId;
    this.pendingInputs = [];
    this.pred.initialized = false;
    this.pred.errorX = 0;
    this.pred.errorZ = 0;
  }

  isConnected() {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  connect() {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return this._connectPromise || Promise.resolve();
    }

    this._closeSocketSilently();

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    let url = `${proto}//${window.location.host}/ws`;
    if (this.authToken) {
      url += `?token=${encodeURIComponent(this.authToken)}`;
    }

    this._connectPromise = new Promise((resolve) => {
      const ws = new WebSocket(url);
      this.ws = ws;
      let opened = false;

      ws.addEventListener('open', () => {
        if (this.ws !== ws) return;
        opened = true;
        this.onOpen?.();
        resolve(true);
      });

      ws.addEventListener('message', (ev) => {
        if (this.ws !== ws) return;
        this._handleMessage(ev.data);
      });

      ws.addEventListener('error', () => {
        if (this.ws !== ws) return;
        if (!opened) {
          resolve(false);
        }
      });

      ws.addEventListener('close', (ev) => {
        if (this.ws !== ws) return;
        this.ws = null;
        this._connectPromise = null;
        if (!opened) {
          resolve(false);
        }
        this.onDisconnect?.(ev);
      });
    });

    return this._connectPromise;
  }

  _closeSocketSilently() {
    if (!this.ws) return;
    const old = this.ws;
    this.ws = null;
    this._connectPromise = null;
    try {
      old.close();
    } catch {
      // Ignore close errors during reconnect
    }
  }

  _send(payload) {
    if (!this.isConnected()) return false;
    try {
      this.ws.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  sendJoin({ code = '', name = '', hat = 'none', teamPref = -1 }) {
    return this._send({
      type: 'join',
      code: String(code || '').trim().toUpperCase(),
      name: String(name || '').trim(),
      hat: hat || 'none',
      teamPref: Number.isInteger(teamPref) ? teamPref : -1,
    });
  }

  sendLobbyAction(action, value) {
    const msg = { type: 'lobby_action', action };
    if (value !== undefined) {
      msg.value = value;
    }
    return this._send(msg);
  }

  sendInput(frame, dtSec = FIXED_INPUT_DT, isCharging = false) {
    if (!this.isConnected() || !this.playerId) return false;

    const seq = (this.seq + 1) >>> 0;
    this.seq = seq === 0 ? 1 : seq;

    const dt = Number.isFinite(dtSec) && dtSec > 0 ? Math.min(dtSec, 0.08) : FIXED_INPUT_DT;
    const dx = frame.dx || 0;
    const dz = frame.dz || 0;
    const turbo = Boolean(frame.turbo);
    const jockeyHeld = Boolean(frame.jockeyHeld);

    const ok = this._send({
      type: 'input',
      seq: this.seq,
      dx,
      dz,
      turbo,
      shootPressed: Boolean(frame.shootPressed),
      shootHeld: Boolean(frame.shootHeld),
      shootReleased: Boolean(frame.shootReleased),
      chargeTime: Number.isFinite(frame.chargeTime) ? Number(frame.chargeTime.toFixed(3)) : 0,
      shotType: typeof frame.shotType === 'string' && frame.shotType ? frame.shotType : 'power',
      aimYaw: Number.isFinite(frame.aimYaw) ? Number(frame.aimYaw.toFixed(4)) : 0,
      aimPitch: Number.isFinite(frame.aimPitch) ? Number(frame.aimPitch.toFixed(4)) : 0,
      hasLookAim: Boolean(frame.hasLookAim),
      curveDir: Number.isFinite(frame.curveDir) ? Math.max(-5, Math.min(5, Math.round(frame.curveDir))) : 0,
      jumpPressed: Boolean(frame.jumpPressed),
      lobPressed: Boolean(frame.lobPressed),
      lobHeld: Boolean(frame.lobHeld),
      lobReleased: Boolean(frame.lobReleased),
      passPressed: Boolean(frame.passPressed),
      tauntPressed: Boolean(frame.tauntPressed),
      jukePressed: Boolean(frame.jukePressed),
      flickPressed: Boolean(frame.flickPressed),
      slidePressed: Boolean(frame.slidePressed),
      ragdollPressed: Boolean(frame.ragdollPressed),
      switchPressed: Boolean(frame.switchPressed),
      cancelPressed: Boolean(frame.cancelPressed),
      jockeyHeld,
    });

    if (ok && this._canPredictLocal()) {
      const isJockeying = this.latestLocalState === 'JOCKEY';
      const charging = Boolean(
        isCharging ||
        frame.isCharging ||
        (this.latestLocalCharging && (frame.shootHeld || frame.lobHeld))
      );
      this.pendingInputs.push({
        seq: this.seq,
        dt,
        dx,
        dz,
        turbo,
        jockeyHeld,
        isCharging: charging,
      });
      if (this.pendingInputs.length > MAX_PENDING_INPUTS) {
        this.pendingInputs.splice(0, this.pendingInputs.length - MAX_PENDING_INPUTS);
      }

      if (this.pred.initialized) {
        stepPredictedMotion(
          this.pred,
          { dx, dz, turbo },
          dt,
          this.latestConfig,
          this.latestLocalFire,
          this.latestLocalTurbo,
          isJockeying,
          this.latestMapPitch,
          charging
        );
      }
    }

    return ok;
  }

  _canPredictLocal() {
    return (
      canPredictState(this.latestLocalState) &&
      this.latestPhase !== 'COUNTDOWN' &&
      this.latestPhase !== 'POSTMATCH'
    );
  }

  _handleMessage(raw) {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (!msg || typeof msg.type !== 'string') return;

    switch (msg.type) {
      case 'welcome':
        this.playerId = msg.playerId || '';
        this.roomCode = msg.roomCode || '';
        this.snapshots = [];
        this.pendingInputs = [];
        this.pred.initialized = false;
        this.pred.errorX = 0;
        this.pred.errorZ = 0;
        this.onWelcome?.(msg);
        break;

      case 'room_state':
        this.roomCode = msg.code || this.roomCode;
        this.latestPhase = msg.phase || this.latestPhase;
        if (msg.config) {
          this.latestConfig = msg.config;
        }
        if (msg.map?.pitch) {
          this.latestMapPitch = msg.map.pitch;
        } else if (msg.config?.pitch) {
          this.latestMapPitch = msg.config.pitch;
        }
        if (this.latestPhase === 'COUNTDOWN' || this.latestPhase === 'POSTMATCH') {
          this.pendingInputs = [];
          this.pred.errorX = 0;
          this.pred.errorZ = 0;
        }
        this.onRoomState?.(msg);
        break;

      case 'snapshot':
        this._pushSnapshot(msg);
        this.onSnapshot?.(msg);
        break;

      case 'event':
        this.onEvent?.(msg);
        break;

      case 'error':
        this.onError?.(msg);
        break;

      default:
        break;
    }
  }

  _pushSnapshot(snap) {
    const receivedAt = performance.now();
    this.snapshots.push({
      t: snap.t ?? 0,
      clock: snap.clock ?? 0,
      score: Array.isArray(snap.score) ? [snap.score[0] ?? 0, snap.score[1] ?? 0] : [0, 0],
      ball: snap.ball || { x: 0, y: 0.34, z: 0, vx: 0, vy: 0, vz: 0, owner: '', mega: false, fire: false, radius: 0.34, spinY: 0, shotType: 'power', perfect: false },
      players: Array.isArray(snap.players) ? snap.players : [],
      goalies: Array.isArray(snap.goalies) ? snap.goalies : [],
      receivedAt,
    });

    if (this.snapshots.length > MAX_SNAPSHOTS) {
      this.snapshots.splice(0, this.snapshots.length - MAX_SNAPSHOTS);
    }

    this._reconcileLocalPlayer(snap);
  }

  _reconcileLocalPlayer(snap) {
    if (!this.playerId || !Array.isArray(snap.players)) return;
    const auth = snap.players.find((p) => p.id === this.playerId);
    if (!auth) return;

    this.latestLocalState = auth.state || 'NORMAL';
    this.latestLocalFire = Boolean(auth.fire);
    this.latestLocalTurbo = auth.turbo ?? 100;
    this.latestLocalCharging = (Number(auth.charge) || 0) > 0;

    // Discard inputs acknowledged by server (uint32 wrap-safe)
    const ackSeq = auth.ackSeq >>> 0;
    if (ackSeq > 0 && this.pendingInputs.length > 0) {
      this.pendingInputs = this.pendingInputs.filter((inp) => {
        const diff = (inp.seq - ackSeq) | 0;
        return diff > 0;
      });
    }

    // If non-NORMAL state or frozen phase, snap cleanly to server state
    if (!this._canPredictLocal()) {
      this.pendingInputs = [];
      this.pred.initialized = true;
      this.pred.x = auth.x;
      this.pred.z = auth.z;
      this.pred.vx = auth.vx || 0;
      this.pred.vz = auth.vz || 0;
      this.pred.errorX = 0;
      this.pred.errorZ = 0;
      return;
    }

    if (!this.pred.initialized) {
      this.pred.initialized = true;
      this.pred.x = auth.x;
      this.pred.z = auth.z;
      this.pred.vx = auth.vx || 0;
      this.pred.vz = auth.vz || 0;
      this.pred.errorX = 0;
      this.pred.errorZ = 0;
      return;
    }

    const prevVisualX = this.pred.x + this.pred.errorX;
    const prevVisualZ = this.pred.z + this.pred.errorZ;

    // Replay unacknowledged inputs on top of authoritative server position
    const rec = {
      x: auth.x,
      z: auth.z,
      vx: auth.vx || 0,
      vz: auth.vz || 0,
    };
    const isJockeying = this.latestLocalState === 'JOCKEY';
    for (let i = 0; i < this.pendingInputs.length; i++) {
      const inp = this.pendingInputs[i];
      stepPredictedMotion(
        rec,
        inp,
        inp.dt,
        this.latestConfig,
        this.latestLocalFire,
        this.latestLocalTurbo,
        isJockeying,
        this.latestMapPitch,
        Boolean(inp.isCharging)
      );
    }

    const errX = prevVisualX - rec.x;
    const errZ = prevVisualZ - rec.z;
    const errDist = Math.hypot(errX, errZ);

    this.pred.x = rec.x;
    this.pred.z = rec.z;
    this.pred.vx = rec.vx;
    this.pred.vz = rec.vz;

    if (errDist > HARD_SNAP_DIST) {
      this.pred.errorX = 0;
      this.pred.errorZ = 0;
    } else {
      this.pred.errorX = errX;
      this.pred.errorZ = errZ;
    }
  }

  /**
   * Produces an interpolated render state at (nowMs - interpDelayMs), with
   * gentle clamped extrapolation (<= 80ms) on late packets and smooth local
   * prediction reconciliation for the local player.
   */
  getInterpolatedState(nowMs, localConfig = null) {
    if (localConfig) {
      this.latestConfig = localConfig;
    }

    const count = this.snapshots.length;
    if (count === 0) return null;

    const dtSec = this._lastInterpTimeMs > 0
      ? Math.min(0.1, Math.max(0, (nowMs - this._lastInterpTimeMs) / 1000))
      : 1 / 60;
    this._lastInterpTimeMs = nowMs;

    // Exponentially decay reconciliation offset every frame
    if (this.pred.errorX !== 0 || this.pred.errorZ !== 0) {
      const decay = Math.exp(-ERROR_DECAY_RATE * dtSec);
      this.pred.errorX *= decay;
      this.pred.errorZ *= decay;
      if (Math.hypot(this.pred.errorX, this.pred.errorZ) < 0.004) {
        this.pred.errorX = 0;
        this.pred.errorZ = 0;
      }
    }

    const renderTime = nowMs - this.interpDelayMs;
    const oldest = this.snapshots[0];
    const newest = this.snapshots[count - 1];

    let result;

    if (renderTime <= oldest.receivedAt) {
      result = this._cloneSnapshot(oldest);
    } else if (renderTime >= newest.receivedAt) {
      const extrapSec = Math.min(MAX_EXTRAP_MS, renderTime - newest.receivedAt) / 1000;
      result = this._extrapolateSnapshot(newest, extrapSec);
    } else {
      let s0 = oldest;
      let s1 = newest;
      for (let i = count - 1; i >= 1; i--) {
        if (this.snapshots[i - 1].receivedAt <= renderTime) {
          s0 = this.snapshots[i - 1];
          s1 = this.snapshots[i];
          break;
        }
      }
      const span = Math.max(1, s1.receivedAt - s0.receivedAt);
      const alpha = Math.min(1, Math.max(0, (renderTime - s0.receivedAt) / span));
      result = this._interpolateSnapshots(s0, s1, alpha);
    }

    // Substitute smoothly predicted local player position when in NORMAL or JOCKEY play
    if (this.playerId && this.pred.initialized && this._canPredictLocal()) {
      for (let i = 0; i < result.players.length; i++) {
        const p = result.players[i];
        if (p.id === this.playerId && canPredictState(p.state)) {
          p.x = this.pred.x + this.pred.errorX;
          p.z = this.pred.z + this.pred.errorZ;
          break;
        }
      }
    }

    return result;
  }

  _cloneSnapshot(s) {
    return {
      t: s.t,
      clock: s.clock,
      score: [s.score[0], s.score[1]],
      ball: { ...s.ball },
      players: s.players.map((p) => ({ ...p })),
      goalies: s.goalies.map((g) => ({ ...g })),
    };
  }

  _extrapolateSnapshot(s, extrapSec) {
    const cfg = this.latestConfig;
    const mapPitch = this.latestMapPitch;
    const ballR = s.ball.radius ?? cfg?.dribbleAndShot?.ballRadius ?? 0.34;
    const playerR = cfg?.player?.radius ?? 0.85;
    const goalieR = cfg?.goalie?.radius ?? 1.0;

    const ballPos = clampToPitch(
      s.ball.x + (s.ball.vx || 0) * extrapSec,
      s.ball.z + (s.ball.vz || 0) * extrapSec,
      ballR,
      cfg,
      mapPitch
    );

    const ball = {
      ...s.ball,
      x: ballPos.x,
      y: Math.max(ballR, s.ball.y + (s.ball.vy || 0) * extrapSec),
      z: ballPos.z,
    };

    const players = s.players.map((p) => {
      const clamped = clampToPitch(
        p.x + (p.vx || 0) * extrapSec,
        p.z + (p.vz || 0) * extrapSec,
        playerR,
        cfg,
        mapPitch
      );
      return {
        ...p,
        x: clamped.x,
        y: Math.max(0, (p.y ?? 0) + (p.vy || 0) * extrapSec),
        z: clamped.z,
      };
    });

    const goalies = s.goalies.map((g) => {
      const clamped = clampToPitch(
        g.x + (g.vx || 0) * extrapSec,
        g.z + (g.vz || 0) * extrapSec,
        goalieR,
        cfg,
        mapPitch
      );
      return {
        ...g,
        x: clamped.x,
        z: clamped.z,
      };
    });

    return {
      t: s.t,
      clock: s.clock,
      score: [s.score[0], s.score[1]],
      ball,
      players,
      goalies,
    };
  }

  _interpolateSnapshots(s0, s1, alpha) {
    const b0 = s0.ball;
    const b1 = s1.ball;
    const ball = {
      ...b1,
      x: lerp(b0.x, b1.x, alpha),
      y: lerp(b0.y, b1.y, alpha),
      z: lerp(b0.z, b1.z, alpha),
      spinY: lerp(b0.spinY ?? 0, b1.spinY ?? 0, alpha),
      shotType: b1.shotType || 'power',
      perfect: Boolean(b1.perfect),
    };

    const p0Map = new Map();
    for (let i = 0; i < s0.players.length; i++) {
      p0Map.set(s0.players[i].id, s0.players[i]);
    }

    const players = s1.players.map((p1) => {
      const p0 = p0Map.get(p1.id);
      if (!p0) return { ...p1 };

      // Avoid smearing across large teleports (e.g. kickoff reset)
      if (Math.hypot(p1.x - p0.x, p1.z - p0.z) > HARD_SNAP_DIST) {
        return { ...p1 };
      }

      return {
        ...p1,
        x: lerp(p0.x, p1.x, alpha),
        y: lerp(p0.y ?? 0, p1.y ?? 0, alpha),
        z: lerp(p0.z, p1.z, alpha),
        vy: lerp(p0.vy ?? 0, p1.vy ?? 0, alpha),
        rot: lerpAngle(p0.rot || 0, p1.rot || 0, alpha),
        turbo: lerp(p0.turbo ?? p1.turbo, p1.turbo ?? 0, alpha),
        super: lerp(p0.super ?? p1.super, p1.super ?? 0, alpha),
        ragdoll: lerpIfNumber(p0.ragdoll, p1.ragdoll, alpha),
        ragdollSpin: lerpIfNumber(p0.ragdollSpin, p1.ragdollSpin, alpha),
        curveDir: p1.curveDir ?? 0,
        aimYaw: (Number.isFinite(p0.aimYaw) && Number.isFinite(p1.aimYaw))
          ? lerpAngle(p0.aimYaw, p1.aimYaw, alpha)
          : (p1.aimYaw ?? p0.aimYaw ?? 0),
        aimPitch: lerpIfNumber(p0.aimPitch, p1.aimPitch, alpha),
        aimZ: lerp(p0.aimZ ?? p1.aimZ ?? 0, p1.aimZ ?? 0, alpha),
        shotType: p1.shotType || 'power',
      };
    });

    const g0Map = new Map();
    for (let i = 0; i < s0.goalies.length; i++) {
      g0Map.set(s0.goalies[i].team, s0.goalies[i]);
    }

    const goalies = s1.goalies.map((g1) => {
      const g0 = g0Map.get(g1.team);
      if (!g0) return { ...g1 };
      if (Math.hypot(g1.x - g0.x, g1.z - g0.z) > HARD_SNAP_DIST) {
        return { ...g1 };
      }
      return {
        ...g1,
        x: lerp(g0.x, g1.x, alpha),
        z: lerp(g0.z, g1.z, alpha),
        stamina: lerp(g0.stamina ?? g1.stamina, g1.stamina ?? 0, alpha),
        diving: g1.diving ?? 0,
      };
    });

    return {
      t: s1.t,
      clock: lerp(s0.clock, s1.clock, alpha),
      score: [s1.score[0], s1.score[1]],
      ball,
      players,
      goalies,
    };
  }
}
