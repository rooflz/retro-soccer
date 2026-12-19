// Third-person mouse-pan + pointer-lock + keyboard-safe input handler for CAGE JAM / Ragdoll Soccer 3D.

const DEFAULT_MAX_CHARGE_SEC = 0.72;
const MIN_CURVE_STEP = -5;
const MAX_CURVE_STEP = 5;
const CURVE_HOLD_INITIAL_DELAY_SEC = 0.26;
const CURVE_HOLD_REPEAT_SEC = 0.14;
const MOUSE_YAW_SENS = 0.0028;
const MOUSE_PITCH_SENS = 0.0022;
const ARROW_YAW_SPEED = 2.2;
const ARROW_PITCH_SPEED = 1.1;
const MIN_CAM_PITCH = -0.35;
const MAX_CAM_PITCH = 0.55;
const DEFAULT_CAM_PITCH = 0.08;
const DEFAULT_CAM_DIST = 14.5;
const MIN_CAM_DIST = 7.0;
const MAX_CAM_DIST = 28.0;
const CAM_ZOOM_STEP = 1.25;
const POINTER_LOCK_FALLBACK_MS = 120;
const RMB_DRAG_PAN_THRESHOLD = 5;
const RMB_LOB_MAX_DRAG = 6;

const PREVENT_DEFAULT_CODES = new Set([
  'Space',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Tab',
]);

const SHORTCUT_GUARD_CODES = new Set([
  'KeyR',
  'KeyC',
  'KeyF',
  'KeyV',
  'KeyX',
  'KeyT',
  'KeyG',
  'KeyQ',
  'KeyE',
  'KeyZ',
]);

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function wrapAngle(rad) {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function isTypingElement(el) {
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(el.isContentEditable);
}

export class InputController {
  /**
   * @param {Function | {
   *   canvasEl?: HTMLElement | null,
   *   onMuteToggle?: Function,
   *   onLobbyToggle?: Function,
   *   onPointerLockChange?: Function,
   * }} [options]
   */
  constructor(options = {}) {
    if (typeof options === 'function') {
      this.canvasEl = null;
      this.onMuteToggle = options;
      this.onLobbyToggle = null;
      this.onPointerLockChange = null;
      this.onCanvasClick = null;
    } else {
      this.canvasEl = options.canvasEl || null;
      this.onMuteToggle = options.onMuteToggle || null;
      this.onLobbyToggle = options.onLobbyToggle || null;
      this.onPointerLockChange = options.onPointerLockChange || null;
      this.onCanvasClick = options.onCanvasClick || null;
    }

    this.heldKeys = new Set();

    // Third-person camera orbit state (matches ArenaScene contract)
    this.camYaw = Math.PI / 2;
    this.camPitch = DEFAULT_CAM_PITCH;
    this.camDist = DEFAULT_CAM_DIST;
    this.isPointerLocked = false;
    this.pointerLockEnabled = false;
    this._everPointerLocked = false;
    this._lastLockErrorMs = 0;
    this._lockPendingSinceMs = 0;
    this._lockFallbackActive = false;
    this._lockFallbackTimer = null;
    this._lastMoveEvent = null;

    // Mouse / drag tracking
    this._lmbDown = false;
    this._rmbDown = false;
    this._rmbWasDrag = false;
    this._rmbDragDist = 0;
    this._rmbLastX = 0;
    this._rmbLastY = 0;

    // Dynamic server-synced shot tuning
    this.maxChargeSec = DEFAULT_MAX_CHARGE_SEC;

    // Charge state (shared timer for primary LMB shot & RMB/Digit2 lob)
    this.shootPressed = false;
    this.shootHeld = false;
    this.shootReleased = false;
    this.lobPressed = false;
    this.lobHeld = false;
    this.lobReleased = false;
    this.chargeTime = 0;
    this.releasedChargeTime = 0;
    this._chargeDownAtMs = 0;
    this.activeChargeSource = '';
    this.activeShotType = 'power';
    this.releasedShotType = 'power';

    // Latched 5-step curve spin state (-5 max left via Q, 0 straight, +5 max right via E)
    this.curveDir = 0;
    this.releasedCurveDir = 0;
    this._resetSpinAfterSample = false;
    this._curveHoldKey = '';
    this._curveHoldTimer = 0;

    // One-shot action flags & held defensive modifier
    this.jumpPressed = false;
    this.slidePressed = false;
    this.jukePressed = false;
    this.ragdollPressed = false;
    this.switchPressed = false;
    this.cancelPressed = false;
    this.jockeyHeld = false;
    this.tauntPressed = false;
    this._rUsedAsCancel = false;

    this._onKeyDown = (e) => this._handleKeyDown(e);
    this._onKeyUp = (e) => this._handleKeyUp(e);
    this._onMouseDown = (e) => this._handleMouseDown(e);
    this._onMouseUp = (e) => this._handleMouseUp(e);
    this._onMouseMove = (e) => this._handleMouseMove(e);
    this._onWheel = (e) => this._handleWheel(e);
    this._onContextMenu = (e) => this._handleContextMenu(e);
    this._onPointerLockChange = () => this._handlePointerLockChange();
    this._onPointerLockError = () => this._handlePointerLockError();
    this._onClear = () => this.clearHeld();
    this._onVisibilityChange = () => {
      if (document.hidden) this.clearHeld();
    };
    this._onFocusIn = (e) => {
      if (isTypingElement(e.target)) this.clearHeld();
    };

    window.addEventListener('keydown', this._onKeyDown, { passive: false });
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('mouseup', this._onMouseUp);
    window.addEventListener('mousemove', this._onMouseMove);
    document.addEventListener('mousemove', this._onMouseMove);
    window.addEventListener('blur', this._onClear);
    document.addEventListener('pointerlockchange', this._onPointerLockChange);
    document.addEventListener('pointerlockerror', this._onPointerLockError);
    document.addEventListener('visibilitychange', this._onVisibilityChange);
    document.addEventListener('focusin', this._onFocusIn);

    if (this.canvasEl) {
      this._bindCanvas(this.canvasEl);
    }
  }

  _bindCanvas(el) {
    el.addEventListener('mousedown', this._onMouseDown);
    el.addEventListener('wheel', this._onWheel, { passive: false });
    el.addEventListener('contextmenu', this._onContextMenu);
  }

  _unbindCanvas(el) {
    el.removeEventListener('mousedown', this._onMouseDown);
    el.removeEventListener('wheel', this._onWheel);
    el.removeEventListener('contextmenu', this._onContextMenu);
  }

  setCanvas(canvasEl) {
    if (this.canvasEl === canvasEl) return;
    if (this.canvasEl) {
      this._unbindCanvas(this.canvasEl);
    }
    this.canvasEl = canvasEl || null;
    if (this.canvasEl) {
      this._bindCanvas(this.canvasEl);
    }
  }

  setPointerLockEnabled(enabled) {
    const next = Boolean(enabled);
    if (this.pointerLockEnabled === next) return;
    this.pointerLockEnabled = next;
    if (!next && this.isPointerLocked) {
      try {
        document.exitPointerLock?.();
      } catch {
        // Ignore exitPointerLock failures
      }
    }
    if (!next) {
      this._lmbDown = false;
      this._rmbDown = false;
      this._rmbWasDrag = false;
      this._rmbDragDist = 0;
      this._cancelLocalCharge(false);
    }
  }

  /**
   * Snaps camera yaw behind the player facing the opponent's goal.
   * Team 0 (Red, attacking +X): +PI/2. Team 1 (Blue, attacking -X): -PI/2.
   * @param {number} team
   */
  setDefaultFacingForTeam(team) {
    this.camYaw = team === 1 ? -Math.PI / 2 : Math.PI / 2;
    this.camPitch = DEFAULT_CAM_PITCH;
  }

  setShotConfig(dribbleAndShot) {
    if (!dribbleAndShot || typeof dribbleAndShot !== 'object') return;
    const baseCharge = dribbleAndShot.shotChargeTimeSec;
    if (Number.isFinite(baseCharge) && baseCharge > 0.2) {
      this.maxChargeSec = baseCharge;
    }
  }

  _syncActiveShotType() {
    if (this.lobHeld) {
      this.activeShotType = 'lob';
    } else if (this.shootHeld) {
      this.activeShotType = this.curveDir !== 0 ? 'curler' : 'power';
    } else {
      this.activeShotType = 'power';
    }
  }

  _stepCurveDir(delta) {
    this.curveDir = clamp(this.curveDir + delta, MIN_CURVE_STEP, MAX_CURVE_STEP);
    this._syncActiveShotType();
  }

  resetSpin() {
    this.curveDir = 0;
    this.releasedCurveDir = 0;
    this._resetSpinAfterSample = false;
    this._curveHoldKey = '';
    this._curveHoldTimer = 0;
    this._syncActiveShotType();
  }

  _beginShootCharge(source) {
    this.shootPressed = true;
    this.shootHeld = true;
    this.shootReleased = false;
    this.lobPressed = false;
    this.lobHeld = false;
    this.lobReleased = false;
    this.chargeTime = 0;
    this.releasedChargeTime = 0;
    this._chargeDownAtMs = performance.now();
    this.activeChargeSource = source;
    this.activeShotType = this.curveDir !== 0 ? 'curler' : 'power';
    this.releasedShotType = this.activeShotType;
  }

  _beginLobCharge(source) {
    this.lobPressed = true;
    this.lobHeld = true;
    this.lobReleased = false;
    this.shootPressed = false;
    this.shootHeld = false;
    this.shootReleased = false;
    this.chargeTime = 0;
    this.releasedChargeTime = 0;
    this._chargeDownAtMs = performance.now();
    this.activeChargeSource = source;
    this.activeShotType = 'lob';
    this.releasedShotType = 'lob';
  }

  _cancelLocalCharge(emitCancel = true) {
    const wasCharging = this.shootHeld || this.lobHeld || this.shootPressed || this.lobPressed;
    this.shootPressed = false;
    this.shootHeld = false;
    this.shootReleased = false;
    this.lobPressed = false;
    this.lobHeld = false;
    this.lobReleased = false;
    this.chargeTime = 0;
    this.releasedChargeTime = 0;
    this._chargeDownAtMs = 0;
    this.activeChargeSource = '';
    this.activeShotType = 'power';
    this.releasedShotType = 'power';
    this.resetSpin();
    if (emitCancel && wasCharging) {
      this.cancelPressed = true;
    }
  }

  _finishShootCharge() {
    const elapsedSec = this._chargeDownAtMs > 0
      ? (performance.now() - this._chargeDownAtMs) / 1000
      : this.chargeTime;
    this.releasedCurveDir = this.curveDir;
    this._resetSpinAfterSample = true;
    this.releasedChargeTime = Math.min(this.maxChargeSec, Math.max(this.chargeTime, elapsedSec));
    this.releasedShotType = this.releasedCurveDir !== 0 ? 'curler' : 'power';
    this.shootHeld = false;
    this.shootReleased = true;
    this._chargeDownAtMs = 0;
    this.activeChargeSource = '';
  }

  _finishLobCharge() {
    const elapsedSec = this._chargeDownAtMs > 0
      ? (performance.now() - this._chargeDownAtMs) / 1000
      : this.chargeTime;
    this.releasedCurveDir = this.curveDir;
    this._resetSpinAfterSample = true;
    this.releasedChargeTime = Math.min(this.maxChargeSec, Math.max(this.chargeTime, elapsedSec));
    this.releasedShotType = 'lob';
    this.lobHeld = false;
    this.lobReleased = true;
    this._chargeDownAtMs = 0;
    this.activeChargeSource = '';
  }

  _clearLockFallbackTimer() {
    if (this._lockFallbackTimer !== null) {
      clearTimeout(this._lockFallbackTimer);
      this._lockFallbackTimer = null;
    }
  }

  _markLockFallback() {
    this._clearLockFallbackTimer();
    this._lockPendingSinceMs = 0;
    this._lockFallbackActive = true;
    this._lastLockErrorMs = performance.now();
  }

  _requestPointerLockSafely() {
    if (!this.canvasEl || typeof this.canvasEl.requestPointerLock !== 'function') {
      this._markLockFallback();
      return false;
    }
    try {
      const maybePromise = this.canvasEl.requestPointerLock();
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => {
          if (!this.isPointerLocked) this._markLockFallback();
        });
      }
      this._lockPendingSinceMs = performance.now();
      this._clearLockFallbackTimer();
      this._lockFallbackTimer = setTimeout(() => {
        this._lockFallbackTimer = null;
        if (!this.isPointerLocked) {
          this._lockFallbackActive = true;
          this._lockPendingSinceMs = 0;
        }
      }, POINTER_LOCK_FALLBACK_MS);
      return true;
    } catch {
      this._markLockFallback();
      return false;
    }
  }

  _handlePointerLockChange() {
    const locked = Boolean(this.canvasEl && document.pointerLockElement === this.canvasEl);
    this.isPointerLocked = locked;
    this._clearLockFallbackTimer();
    this._lockPendingSinceMs = 0;
    if (locked) {
      this._everPointerLocked = true;
      this._lockFallbackActive = false;
    } else {
      this._lockFallbackActive = false;
      // Drop any stuck mouse-button state on ESC unlock without firing a shot
      this._lmbDown = false;
      this._rmbDown = false;
      this._rmbWasDrag = false;
      this._rmbDragDist = 0;
      if (this.activeChargeSource === 'lmb' || this.activeChargeSource === 'rmb') {
        this._cancelLocalCharge(false);
      }
    }
    if (typeof this.onPointerLockChange === 'function') {
      this.onPointerLockChange(locked);
    }
  }

  _handlePointerLockError() {
    if (!this.isPointerLocked) {
      this._markLockFallback();
    }
  }

  _handleMouseDown(e) {
    if (!this.pointerLockEnabled) return;
    if (isTypingElement(document.activeElement)) return;

    if (typeof this.onCanvasClick === 'function') {
      this.onCanvasClick(e);
    }

    if (e.button === 0) {
      this._lmbDown = true;

      if (!this.isPointerLocked) {
        const now = performance.now();
        if (this._lockPendingSinceMs > 0 && (now - this._lockPendingSinceMs) >= POINTER_LOCK_FALLBACK_MS) {
          this._lockFallbackActive = true;
          this._lockPendingSinceMs = 0;
          this._clearLockFallbackTimer();
        }
        if (!this._lockFallbackActive) {
          const requested = this._requestPointerLockSafely();
          if (requested) {
            // Keep first click acquiring Pointer Lock; falls back to shooting after 120ms or error.
            return;
          }
        }
      }

      if (!this.shootHeld && !this.lobHeld) {
        this._beginShootCharge('lmb');
      }
    } else if (e.button === 2) {
      e.preventDefault();
      this._rmbDown = true;
      this._rmbWasDrag = false;
      this._rmbDragDist = 0;
      this._rmbLastX = e.clientX;
      this._rmbLastY = e.clientY;

      if (!this.shootHeld && !this.lobHeld) {
        this._beginLobCharge('rmb');
      }
    }
  }

  _handleMouseUp(e) {
    if (e.button === 0) {
      this._lmbDown = false;
      if (this.shootHeld && this.activeChargeSource === 'lmb') {
        this._finishShootCharge();
      }
    } else if (e.button === 2) {
      const wasDrag = this._rmbWasDrag || this._rmbDragDist >= RMB_LOB_MAX_DRAG;
      this._rmbDown = false;
      this._rmbWasDrag = false;
      this._rmbDragDist = 0;

      if (this.lobHeld && this.activeChargeSource === 'rmb') {
        if (wasDrag) {
          this._cancelLocalCharge(true);
        } else {
          this._finishLobCharge();
        }
      }
    }
  }

  _handleMouseMove(e) {
    if (!this.pointerLockEnabled) return;
    if (this._lastMoveEvent === e) return;
    this._lastMoveEvent = e;

    if (this.isPointerLocked) {
      const mx = Number.isFinite(e.movementX) ? e.movementX : 0;
      const my = Number.isFinite(e.movementY) ? e.movementY : 0;
      this.camYaw = wrapAngle(this.camYaw - mx * MOUSE_YAW_SENS);
      this.camPitch = clamp(this.camPitch - my * MOUSE_PITCH_SENS, MIN_CAM_PITCH, MAX_CAM_PITCH);
      return;
    }

    if (this._rmbDown) {
      const dx = e.clientX - this._rmbLastX;
      const dy = e.clientY - this._rmbLastY;
      this._rmbLastX = e.clientX;
      this._rmbLastY = e.clientY;
      this._rmbDragDist += Math.hypot(dx, dy);

      if (this._rmbDragDist > RMB_DRAG_PAN_THRESHOLD) {
        if (!this._rmbWasDrag) {
          this._rmbWasDrag = true;
          if (this.lobHeld && this.activeChargeSource === 'rmb') {
            this._cancelLocalCharge(true);
          }
        }
        this.camYaw = wrapAngle(this.camYaw - dx * MOUSE_YAW_SENS);
        this.camPitch = clamp(this.camPitch - dy * MOUSE_PITCH_SENS, MIN_CAM_PITCH, MAX_CAM_PITCH);
      }
    }
  }

  _handleWheel(e) {
    if (!this.pointerLockEnabled) return;
    e.preventDefault();
    const dir = Math.sign(e.deltaY);
    if (dir !== 0) {
      this.camDist = clamp(this.camDist + dir * CAM_ZOOM_STEP, MIN_CAM_DIST, MAX_CAM_DIST);
    }
  }

  _handleContextMenu(e) {
    e.preventDefault();
  }

  clearHeld() {
    this.heldKeys.clear();
    this._lmbDown = false;
    this._rmbDown = false;
    this._rmbWasDrag = false;
    this._rmbDragDist = 0;
    this.shootPressed = false;
    this.shootHeld = false;
    this.shootReleased = false;
    this.lobPressed = false;
    this.lobHeld = false;
    this.lobReleased = false;
    this.chargeTime = 0;
    this.releasedChargeTime = 0;
    this._chargeDownAtMs = 0;
    this.activeChargeSource = '';
    this.activeShotType = 'power';
    this.releasedShotType = 'power';
    this.resetSpin();
    this.jumpPressed = false;
    this.slidePressed = false;
    this.jukePressed = false;
    this.ragdollPressed = false;
    this.switchPressed = false;
    this.cancelPressed = false;
    this.jockeyHeld = false;
    this.tauntPressed = false;
    this._rUsedAsCancel = false;
  }

  _handleKeyDown(e) {
    if (isTypingElement(document.activeElement) || isTypingElement(e.target)) {
      return;
    }

    const code = e.code;

    if (PREVENT_DEFAULT_CODES.has(code)) {
      e.preventDefault();
    }

    if (code === 'KeyM') {
      if (!e.repeat && typeof this.onMuteToggle === 'function') {
        this.onMuteToggle();
      }
      return;
    }

    if (code === 'Tab') {
      if (!e.repeat && typeof this.onLobbyToggle === 'function') {
        this.onLobbyToggle();
      }
      return;
    }

    // Respect browser shortcuts like Ctrl+R / Cmd+T / Ctrl+Q / Alt+F
    if ((e.ctrlKey || e.metaKey || e.altKey) && SHORTCUT_GUARD_CODES.has(code)) {
      return;
    }

    this.heldKeys.add(code);

    if (code === 'KeyQ' || code === 'KeyE') {
      if (!e.repeat) {
        this._stepCurveDir(code === 'KeyQ' ? -1 : 1);
        this._curveHoldKey = code;
        this._curveHoldTimer = CURVE_HOLD_INITIAL_DELAY_SEC;
      }
    } else if (code === 'Space') {
      if (!e.repeat) {
        this.jumpPressed = true;
      }
    } else if (code === 'Digit2') {
      if (!e.repeat && !this.shootHeld && !this.lobHeld) {
        this._beginLobCharge('Digit2');
      }
    } else if (code === 'KeyX' || code === 'KeyC') {
      if (!e.repeat) {
        this.slidePressed = true;
      }
    } else if (code === 'KeyF') {
      if (!e.repeat) {
        this.jukePressed = true;
      }
    } else if (code === 'KeyG') {
      if (!e.repeat) {
        this.ragdollPressed = true;
      }
    } else if (code === 'KeyZ' || code === 'Digit1') {
      if (!e.repeat) {
        this.switchPressed = true;
      }
    } else if (code === 'KeyR') {
      if (!e.repeat) {
        if (this.shootHeld || this.lobHeld) {
          this._rUsedAsCancel = true;
          this._cancelLocalCharge(true);
        } else {
          this._rUsedAsCancel = false;
        }
      }
    } else if (code === 'KeyT') {
      if (!e.repeat) {
        this.tauntPressed = true;
      }
    }
  }

  _handleKeyUp(e) {
    const code = e.code;
    this.heldKeys.delete(code);

    if (code === 'KeyQ' || code === 'KeyE') {
      if (this._curveHoldKey === code) {
        const otherKey = code === 'KeyQ' ? 'KeyE' : 'KeyQ';
        if (this.heldKeys.has(otherKey)) {
          this._curveHoldKey = otherKey;
          this._curveHoldTimer = CURVE_HOLD_INITIAL_DELAY_SEC;
        } else {
          this._curveHoldKey = '';
          this._curveHoldTimer = 0;
        }
      }
    }

    if (code === 'KeyR') {
      this._rUsedAsCancel = false;
    }

    if (isTypingElement(document.activeElement)) {
      return;
    }

    if (code === 'Digit2' && this.lobHeld && this.activeChargeSource === 'Digit2') {
      this._finishLobCharge();
    }
  }

  /**
   * Samples current input state, advances held charge timer & arrow-key camera pan by dt,
   * and clears one-shot rising/falling edge flags.
   * @param {number} dt Seconds elapsed since last sample
   */
  sampleAndConsume(dt) {
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;

    // Chromebook trackpad arrow-key camera pan fallback
    if (this.heldKeys.has('ArrowLeft')) {
      this.camYaw = wrapAngle(this.camYaw + ARROW_YAW_SPEED * safeDt);
    }
    if (this.heldKeys.has('ArrowRight')) {
      this.camYaw = wrapAngle(this.camYaw - ARROW_YAW_SPEED * safeDt);
    }
    if (this.heldKeys.has('ArrowUp')) {
      this.camPitch = clamp(this.camPitch + ARROW_PITCH_SPEED * safeDt, MIN_CAM_PITCH, MAX_CAM_PITCH);
    }
    if (this.heldKeys.has('ArrowDown')) {
      this.camPitch = clamp(this.camPitch - ARROW_PITCH_SPEED * safeDt, MIN_CAM_PITCH, MAX_CAM_PITCH);
    }

    // Camera-relative WASD using universal forward/right XZ basis
    const forwardInput = (this.heldKeys.has('KeyW') ? 1 : 0) - (this.heldKeys.has('KeyS') ? 1 : 0);
    const strafeInput = (this.heldKeys.has('KeyD') ? 1 : 0) - (this.heldKeys.has('KeyA') ? 1 : 0);

    const sinY = Math.sin(this.camYaw);
    const cosY = Math.cos(this.camYaw);
    let dx = forwardInput * sinY + strafeInput * (-cosY);
    let dz = forwardInput * cosY + strafeInput * sinY;
    const mag = Math.hypot(dx, dz);
    if (mag > 1) {
      dx /= mag;
      dz /= mag;
    }

    const turbo = this.heldKeys.has('ShiftLeft') || this.heldKeys.has('ShiftRight');
    const isReleasing = this.shootReleased || this.lobReleased;

    // Optional hold-to-ramp comfort for Q/E spin dial (0.26s initial delay, 0.14s repeat)
    if (
      !isReleasing &&
      (this._curveHoldKey === 'KeyQ' || this._curveHoldKey === 'KeyE') &&
      this.heldKeys.has(this._curveHoldKey)
    ) {
      this._curveHoldTimer -= safeDt;
      if (this._curveHoldTimer <= 0) {
        this._stepCurveDir(this._curveHoldKey === 'KeyQ' ? -1 : 1);
        this._curveHoldTimer += CURVE_HOLD_REPEAT_SEC;
        if (this._curveHoldTimer <= 0) {
          this._curveHoldTimer = CURVE_HOLD_REPEAT_SEC;
        }
      }
    }

    const curveDir = isReleasing ? this.releasedCurveDir : this.curveDir;

    const charging = this.shootHeld || this.lobHeld;
    if (charging) {
      this.chargeTime = Math.min(this.maxChargeSec, this.chargeTime + safeDt);
    }
    this._syncActiveShotType();

    const jockeyHeld = this.heldKeys.has('KeyR') && !this._rUsedAsCancel && !charging;
    this.jockeyHeld = jockeyHeld;

    const isLobFrame = this.lobHeld || this.lobReleased;
    const isShootFrame = this.shootHeld || this.shootReleased;
    let shotType = 'power';
    if (isLobFrame) {
      shotType = 'lob';
    } else if (this.shootReleased) {
      shotType = this.releasedShotType;
    } else if (isShootFrame) {
      shotType = curveDir !== 0 ? 'curler' : 'power';
    }

    const chargeTime = (this.shootReleased || this.lobReleased)
      ? this.releasedChargeTime
      : (charging ? this.chargeTime : 0);

    const frame = {
      dx,
      dz,
      turbo,
      shootPressed: this.shootPressed,
      shootHeld: this.shootHeld,
      shootReleased: this.shootReleased,
      chargeTime,
      shotType,
      aimYaw: this.camYaw,
      aimPitch: this.camPitch,
      hasLookAim: true,
      curveDir,
      jumpPressed: this.jumpPressed,
      lobPressed: this.lobPressed,
      lobHeld: this.lobHeld,
      lobReleased: this.lobReleased,
      slidePressed: this.slidePressed,
      jukePressed: this.jukePressed,
      ragdollPressed: this.ragdollPressed,
      switchPressed: this.switchPressed,
      cancelPressed: this.cancelPressed,
      jockeyHeld,
      tauntPressed: this.tauntPressed,
    };

    // Reset one-shot edge flags after sampling
    this.shootPressed = false;
    this.shootReleased = false;
    this.lobPressed = false;
    this.lobReleased = false;
    this.jumpPressed = false;
    this.slidePressed = false;
    this.jukePressed = false;
    this.ragdollPressed = false;
    this.switchPressed = false;
    this.cancelPressed = false;
    this.tauntPressed = false;
    if (!this.shootHeld && !this.lobHeld) {
      this.chargeTime = 0;
      this.releasedChargeTime = 0;
      this.activeShotType = 'power';
      this.releasedShotType = 'power';
    }
    if (this._resetSpinAfterSample) {
      this.curveDir = 0;
      this.releasedCurveDir = 0;
      this._resetSpinAfterSample = false;
      this._curveHoldKey = '';
      this._curveHoldTimer = 0;
    }

    return frame;
  }

  destroy() {
    this._clearLockFallbackTimer();
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('mouseup', this._onMouseUp);
    window.removeEventListener('mousemove', this._onMouseMove);
    document.removeEventListener('mousemove', this._onMouseMove);
    window.removeEventListener('blur', this._onClear);
    document.removeEventListener('pointerlockchange', this._onPointerLockChange);
    document.removeEventListener('pointerlockerror', this._onPointerLockError);
    document.removeEventListener('visibilitychange', this._onVisibilityChange);
    document.removeEventListener('focusin', this._onFocusIn);
    if (this.canvasEl) {
      this._unbindCanvas(this.canvasEl);
    }
  }
}
