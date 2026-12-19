// Chromebook keyboard-safe input handler for CAGE JAM.

const DEFAULT_MAX_CHARGE_SEC = 0.78; // 0.72s base charge + red overcharge tip
const DEFAULT_AIM_SWEEP_SPEED = 2.4;
const MAX_AIM_Z = 1.2;
const PREVENT_DEFAULT_CODES = new Set([
  'Space',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Tab',
]);

function isTypingElement(el) {
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(el.isContentEditable);
}

export class InputController {
  /**
   * @param {Function | { onMuteToggle?: Function, onLobbyToggle?: Function }} [options]
   */
  constructor(options = {}) {
    if (typeof options === 'function') {
      this.onMuteToggle = options;
      this.onLobbyToggle = null;
    } else {
      this.onMuteToggle = options.onMuteToggle || null;
      this.onLobbyToggle = options.onLobbyToggle || null;
    }

    this.heldKeys = new Set();

    // Dynamic server-synced shot tuning (falls back to contract defaults)
    this.maxChargeSec = DEFAULT_MAX_CHARGE_SEC;
    this.aimSweepSpeed = DEFAULT_AIM_SWEEP_SPEED;

    // Shoot / shove edge, charge & aim state
    this.shootHeld = false;
    this.shootPressed = false;
    this.shootReleased = false;
    this.chargeTime = 0;
    this.releasedChargeTime = 0;
    this.shootDownAtMs = 0;
    this.activeShotKey = '';
    this.activeShotType = 'power';
    this.releasedShotType = 'power';
    this.aimZ = 0;
    this.releasedAimZ = 0;

    // One-shot action flags & held defensive modifier
    this.passPressed = false;
    this.tauntPressed = false;
    this.jukePressed = false;
    this.flickPressed = false;
    this.slidePressed = false;
    this.jockeyHeld = false;

    this._onKeyDown = (e) => this._handleKeyDown(e);
    this._onKeyUp = (e) => this._handleKeyUp(e);
    this._onClear = () => this.clearHeld();
    this._onVisibilityChange = () => {
      if (document.hidden) this.clearHeld();
    };
    this._onFocusIn = (e) => {
      if (isTypingElement(e.target)) this.clearHeld();
    };

    window.addEventListener('keydown', this._onKeyDown, { passive: false });
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onClear);
    document.addEventListener('visibilitychange', this._onVisibilityChange);
    document.addEventListener('focusin', this._onFocusIn);
  }

  setShotConfig(dribbleAndShot) {
    if (!dribbleAndShot || typeof dribbleAndShot !== 'object') return;
    const baseCharge = dribbleAndShot.shotChargeTimeSec;
    if (Number.isFinite(baseCharge) && baseCharge > 0.2) {
      this.maxChargeSec = Math.max(baseCharge + 0.06, baseCharge * 1.08);
    }
    const sweep = dribbleAndShot.goalAimSweepSpeed;
    if (Number.isFinite(sweep) && sweep > 0.2) {
      this.aimSweepSpeed = sweep;
    }
  }

  clearHeld() {
    this.heldKeys.clear();
    this.shootHeld = false;
    this.shootPressed = false;
    this.shootReleased = false;
    this.chargeTime = 0;
    this.releasedChargeTime = 0;
    this.shootDownAtMs = 0;
    this.activeShotKey = '';
    this.activeShotType = 'power';
    this.releasedShotType = 'power';
    this.aimZ = 0;
    this.releasedAimZ = 0;
    this.passPressed = false;
    this.tauntPressed = false;
    this.jukePressed = false;
    this.flickPressed = false;
    this.slidePressed = false;
    this.jockeyHeld = false;
  }

  _beginShotCharge(code, shotType) {
    this.shootPressed = true;
    this.shootHeld = true;
    this.chargeTime = 0;
    this.releasedChargeTime = 0;
    this.shootDownAtMs = performance.now();
    this.activeShotKey = code;
    this.activeShotType = shotType;
    this.releasedShotType = shotType;
    this.aimZ = 0;
    this.releasedAimZ = 0;
  }

  _handleKeyDown(e) {
    if (isTypingElement(document.activeElement) || isTypingElement(e.target)) {
      return;
    }

    const code = e.code;

    if (PREVENT_DEFAULT_CODES.has(code)) {
      e.preventDefault();
    }

    // Immediate mute toggle (one-shot)
    if (code === 'KeyM') {
      if (!e.repeat && typeof this.onMuteToggle === 'function') {
        this.onMuteToggle();
      }
      return;
    }

    // Optional warmup lobby drawer toggle (one-shot)
    if (code === 'Tab') {
      if (!e.repeat && typeof this.onLobbyToggle === 'function') {
        this.onLobbyToggle();
      }
      return;
    }

    // Respect browser shortcuts like Ctrl+R / Cmd+R / Ctrl+C / Ctrl+F / Ctrl+V
    if ((e.ctrlKey || e.metaKey || e.altKey) && (code === 'KeyR' || code === 'KeyC' || code === 'KeyF' || code === 'KeyV')) {
      return;
    }

    this.heldKeys.add(code);

    if (code === 'Space') {
      if (!e.repeat && !this.shootHeld) {
        const shiftHeld = e.shiftKey || this.heldKeys.has('ShiftLeft') || this.heldKeys.has('ShiftRight');
        const shotType = this.heldKeys.has('KeyC')
          ? 'trivela'
          : (shiftHeld ? 'curler' : 'power');
        this._beginShotCharge('Space', shotType);
      }
    } else if (code === 'KeyC') {
      if (!e.repeat) {
        this.slidePressed = true;
        if (!this.shootHeld) {
          this._beginShotCharge('KeyC', 'trivela');
        } else if (this.activeShotKey === 'Space' && this.chargeTime < 0.14) {
          // Allow forgiving Space+C press order for Trivela
          this.activeShotType = 'trivela';
        }
      }
    } else if (code === 'KeyR') {
      if (!e.repeat && !this.shootHeld) {
        this._beginShotCharge('KeyR', 'chip');
      }
    } else if (code === 'KeyF') {
      if (!e.repeat) {
        const shiftHeld = e.shiftKey || this.heldKeys.has('ShiftLeft') || this.heldKeys.has('ShiftRight');
        if (shiftHeld) {
          this.flickPressed = true;
        } else {
          this.jukePressed = true;
        }
      }
    } else if (code === 'KeyV') {
      if (!e.repeat) {
        this.flickPressed = true;
      }
    } else if (code === 'KeyE') {
      if (!e.repeat) {
        this.passPressed = true;
      }
    } else if (code === 'KeyQ') {
      if (!e.repeat) {
        this.tauntPressed = true;
      }
    }
  }

  _handleKeyUp(e) {
    const code = e.code;
    this.heldKeys.delete(code);

    if (isTypingElement(document.activeElement)) {
      return;
    }

    if (this.shootHeld && code === this.activeShotKey) {
      const elapsedSec = this.shootDownAtMs > 0
        ? (performance.now() - this.shootDownAtMs) / 1000
        : this.chargeTime;
      this.releasedChargeTime = Math.min(this.maxChargeSec, Math.max(this.chargeTime, elapsedSec));
      this.releasedShotType = this.activeShotType;
      this.releasedAimZ = this.aimZ;
      this.shootHeld = false;
      this.shootReleased = true;
      this.shootDownAtMs = 0;
      this.activeShotKey = '';
    }
  }

  /**
   * Samples current input state, advances held charge timer & aimZ sweep by dt,
   * and clears one-shot rising/falling edge flags.
   * @param {number} dt Seconds elapsed since last sample
   */
  sampleAndConsume(dt) {
    const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;

    let rawDx = 0;
    let rawDz = 0;
    if (this.heldKeys.has('KeyW') || this.heldKeys.has('ArrowUp')) rawDz -= 1;
    if (this.heldKeys.has('KeyS') || this.heldKeys.has('ArrowDown')) rawDz += 1;
    if (this.heldKeys.has('KeyA') || this.heldKeys.has('ArrowLeft')) rawDx -= 1;
    if (this.heldKeys.has('KeyD') || this.heldKeys.has('ArrowRight')) rawDx += 1;

    let dx = rawDx;
    let dz = rawDz;
    const mag = Math.hypot(dx, dz);
    if (mag > 0) {
      dx /= mag;
      dz /= mag;
    }

    const turbo = this.heldKeys.has('ShiftLeft') || this.heldKeys.has('ShiftRight');
    const jockeyHeld = this.heldKeys.has('KeyR');
    this.jockeyHeld = jockeyHeld;

    if (this.shootHeld) {
      this.chargeTime = Math.min(this.maxChargeSec, this.chargeTime + safeDt);
      if (rawDz !== 0) {
        this.aimZ = Math.max(-MAX_AIM_Z, Math.min(MAX_AIM_Z, this.aimZ + rawDz * this.aimSweepSpeed * safeDt));
      }
    }

    const frame = {
      dx,
      dz,
      turbo,
      shootPressed: this.shootPressed,
      shootHeld: this.shootHeld,
      shootReleased: this.shootReleased,
      chargeTime: this.shootReleased
        ? this.releasedChargeTime
        : (this.shootHeld ? this.chargeTime : 0),
      shotType: this.shootReleased
        ? this.releasedShotType
        : (this.shootHeld ? this.activeShotType : 'power'),
      aimZ: this.shootReleased
        ? this.releasedAimZ
        : (this.shootHeld ? this.aimZ : 0),
      hasAim: this.shootHeld || this.shootReleased,
      passPressed: this.passPressed,
      tauntPressed: this.tauntPressed,
      jukePressed: this.jukePressed,
      flickPressed: this.flickPressed,
      slidePressed: this.slidePressed,
      jockeyHeld,
    };

    // Reset one-shot edge flags after sampling
    this.shootPressed = false;
    this.shootReleased = false;
    this.passPressed = false;
    this.tauntPressed = false;
    this.jukePressed = false;
    this.flickPressed = false;
    this.slidePressed = false;
    if (!this.shootHeld) {
      this.chargeTime = 0;
      this.releasedChargeTime = 0;
      this.activeShotType = 'power';
      this.releasedShotType = 'power';
      this.aimZ = 0;
      this.releasedAimZ = 0;
    }

    return frame;
  }

  destroy() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('blur', this._onClear);
    document.removeEventListener('visibilitychange', this._onVisibilityChange);
    document.removeEventListener('focusin', this._onFocusIn);
  }
}
