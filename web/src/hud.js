// Arcade HUD, Join Modal, Playable Warmup Lobby Drawer, Auth Gate & Post-Match Modal.

export const RANDOM_NAMES = [
  'TurboPickle',
  'ShoveLord',
  'LagWizard',
  'BonkKing',
  'GoalieBane',
  'SlideTackle',
  'BigHeadBob',
  'MegaYeet',
  'BlitzCat',
  'NoChill',
];

export const HATS = [
  { id: 'none', icon: '🙂', label: 'None' },
  { id: 'traffic_cone', icon: '🚧', label: 'Cone' },
  { id: 'crown', icon: '👑', label: 'Crown' },
  { id: 'shark_fin', icon: '🦈', label: 'Shark' },
  { id: 'toaster', icon: '🍞', label: 'Toaster' },
  { id: 'top_hat', icon: '🎩', label: 'Top Hat' },
  { id: 'rubber_duck', icon: '🦆', label: 'Duck' },
];

export const MUTATORS = [
  { id: 'classic', name: 'Classic Cage', desc: 'Standard balanced arcade chaos.' },
  { id: 'big_head', name: 'Big Head Mode', desc: '2.6x head scale and squeaky high-pitched SFX.' },
  { id: 'bumper_cars', name: 'Bumper Cars', desc: '2.2x shove knockback, half cooldown, longer stuns.' },
  { id: 'moon_ball', name: 'Moon Ball', desc: 'Low gravity, 1.5x ball size, and extra bouncy walls.' },
  { id: 'ice_rink', name: 'Ice Rink', desc: 'Ultra-low turf friction for chaotic drifting.' },
  { id: 'giant_beach_ball', name: 'Giant Beach Ball', desc: 'Massive 2.4x ball, floaty shots, and huge bounce.' },
  { id: 'blitz_chaos', name: 'Blitz Chaos', desc: 'Friendly fire ON, 2x Spear Dive distance, rapid shoves.' },
];

const HAT_MAP = new Map(HATS.map((h) => [h.id, h]));
const MUTATOR_MAP = new Map(MUTATORS.map((m) => [m.id, m]));
const DEFAULT_SHOT_CHARGE_SEC = 0.72;
const SHOT_TYPE_LABELS = {
  power: 'POWER',
  curler: 'CURLER',
  trivela: 'TRIVELA',
  chip: 'LOB',
  lob: 'LOB',
};

function lerpPowerColor(ratio) {
  // Smoothly warms crisp white (#ffffff) into bright gold (#ffd60a) above 80% power.
  if (ratio <= 0.8) return '#ffffff';
  const k = Math.max(0, Math.min(1, (ratio - 0.8) / 0.2));
  const r = 255;
  const g = Math.round(255 + (214 - 255) * k);
  const b = Math.round(255 + (10 - 255) * k);
  return `rgb(${r}, ${g}, ${b})`;
}

function resolveShotBarStyle(ratio, curveDir, isLob, isMegaReady) {
  if (isLob) {
    return { background: '#fde047', shadow: '0 0 8px rgba(253, 224, 71, 0.55)', isMega: false };
  }
  if (curveDir < 0) {
    return { background: '#38bdf8', shadow: '0 0 8px rgba(56, 189, 248, 0.6)', isMega: false };
  }
  if (curveDir > 0) {
    return { background: '#f472b6', shadow: '0 0 8px rgba(244, 114, 182, 0.6)', isMega: false };
  }
  if (isMegaReady && ratio >= 0.7) {
    return {
      background: 'linear-gradient(90deg, #ff8c00 0%, #ffd60a 100%)',
      shadow: '0 0 10px rgba(255, 168, 0, 0.75)',
      isMega: true,
    };
  }
  const color = lerpPowerColor(ratio);
  return {
    background: color,
    shadow: ratio > 0.8 ? '0 0 8px rgba(255, 214, 10, 0.55)' : '0 0 5px rgba(255, 255, 255, 0.45)',
    isMega: false,
  };
}

function sanitizeNickname(raw) {
  return String(raw || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 10);
}

function sanitizeRoomCode(raw) {
  return String(raw || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 4);
}

function formatClock(clockSec, phase) {
  if (phase === 'WARMUP') return 'WARMUP';
  if (phase === 'OVERTIME') return 'OT!';
  if (phase === 'POSTMATCH') return 'FINAL';
  const clamped = Math.max(0, Math.ceil(Number.isFinite(clockSec) ? clockSec : 0));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function copyTextFallback(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  document.body.removeChild(ta);
  return ok;
}

export class HudController {
  constructor(callbacks = {}) {
    this.onAuthSubmit = callbacks.onAuthSubmit || null;
    this.onJoinRoom = callbacks.onJoinRoom || null;
    this.onLobbyAction = callbacks.onLobbyAction || null;
    this.onMuteToggle = callbacks.onMuteToggle || null;

    this.selectedJoinHat = 'none';
    this.selectedJoinTeam = -1;
    this.currentRoomCode = '';
    this.currentPhase = 'WARMUP';
    this.lobbyOpen = false;
    this.lastRoomState = null;
    this.lastPlayerId = '';
    this.lastScore = [0, 0];
    this._lastAwards = null;
    this._mapsList = [];
    this._mapsKey = '';

    this._bannerTimer = null;
    this._countdownTimer = null;
    this._toastTimer = null;
    this._flashTimer = null;

    this._cacheElements();
    this._buildStaticPickers();
    this._bindEvents();
    this._applyQueryDefaults();
  }

  _cacheElements() {
    this.el = {
      fps: document.getElementById('fps-counter'),
      drawCalls: document.getElementById('drawcalls-counter'),
      btnMute: document.getElementById('btn-mute'),

      hud: document.getElementById('hud'),
      scoreRed: document.getElementById('score-red'),
      scoreBlue: document.getElementById('score-blue'),
      phaseBadge: document.getElementById('phase-badge'),
      clock: document.getElementById('match-clock'),
      roomPill: document.getElementById('room-pill'),
      mapPill: document.getElementById('map-pill'),
      mutatorPill: document.getElementById('mutator-pill'),
      bossBadge: document.getElementById('boss-badge'),

      crosshair: document.getElementById('crosshair'),
      crosshairPower: document.getElementById('crosshair-power'),
      crosshairPowerFill: document.getElementById('crosshair-power-fill'),
      curveLeftInd: document.getElementById('curve-left-ind'),
      curveRightInd: document.getElementById('curve-right-ind'),
      curveLeftChevs: Array.from(document.querySelectorAll('#curve-left-ind .curve-chev')),
      curveRightChevs: Array.from(document.querySelectorAll('#curve-right-ind .curve-chev')),
      lockHint: document.getElementById('lock-hint'),

      chargeWrap: document.getElementById('charge-wrap'),
      chargeTypeBadge: document.getElementById('charge-type-badge'),
      chargeLabel: document.getElementById('charge-label'),
      chargePct: document.getElementById('charge-pct'),
      chargeFill: document.getElementById('charge-fill'),
      turboFill: document.getElementById('turbo-fill'),
      turboValue: document.getElementById('turbo-value'),
      superCard: document.getElementById('super-card'),
      superLabel: document.getElementById('super-label'),
      superFill: document.getElementById('super-fill'),
      superValue: document.getElementById('super-value'),

      countdown: document.getElementById('countdown-display'),
      bannerWrap: document.getElementById('event-banner-wrap'),
      bannerText: document.getElementById('event-banner'),
      bannerSub: document.getElementById('event-subtext'),
      screenFlash: document.getElementById('screen-flash'),

      lobbyToggle: document.getElementById('lobby-toggle'),
      lobbyDrawer: document.getElementById('lobby-drawer'),
      lobbyRoomCode: document.getElementById('lobby-room-code'),
      btnCopyLink: document.getElementById('btn-copy-link'),
      btnCloseLobby: document.getElementById('btn-close-lobby'),
      lobbyCount: document.getElementById('lobby-count'),
      btnAddBotRed: document.getElementById('btn-add-bot-red'),
      btnAddBotBlue: document.getElementById('btn-add-bot-blue'),
      btnRemoveBot: document.getElementById('btn-remove-bot'),
      lobbyPlayers: document.getElementById('lobby-players'),
      lobbyTeamRed: document.getElementById('lobby-team-red'),
      lobbyTeamBlue: document.getElementById('lobby-team-blue'),
      lobbyHats: document.getElementById('lobby-hats'),
      lobbyMap: document.getElementById('lobby-map'),
      lobbyMapDesc: document.getElementById('lobby-map-desc'),
      lobbyMutatorSelect: document.getElementById('lobby-mutator-select'),
      lobbyMutatorDesc: document.getElementById('lobby-mutator-desc'),
      btnBossToggle: document.getElementById('btn-boss-toggle'),
      btnReady: document.getElementById('btn-ready'),
      btnStartMatch: document.getElementById('btn-start-match'),
      lobbyHint: document.getElementById('lobby-hint'),

      joinOverlay: document.getElementById('join-overlay'),
      joinName: document.getElementById('join-name'),
      btnRandomName: document.getElementById('btn-random-name'),
      joinHats: document.getElementById('join-hats'),
      joinTeamPref: document.getElementById('join-team-pref'),
      btnCreateRoom: document.getElementById('btn-create-room'),
      joinRoomCode: document.getElementById('join-room-code'),
      btnJoinRoom: document.getElementById('btn-join-room'),
      joinError: document.getElementById('join-error'),

      postmatchOverlay: document.getElementById('postmatch-overlay'),
      postmatchWinner: document.getElementById('postmatch-winner'),
      postmatchScore: document.getElementById('postmatch-score'),
      postmatchMutator: document.getElementById('postmatch-mutator'),
      postmatchAwards: document.getElementById('postmatch-awards'),
      btnRematch: document.getElementById('btn-rematch'),
      btnRoulette: document.getElementById('btn-roulette'),
      btnBackLobby: document.getElementById('btn-back-lobby'),

      authOverlay: document.getElementById('auth-overlay'),
      authForm: document.getElementById('auth-form'),
      authPassphrase: document.getElementById('auth-passphrase'),
      authSubmit: document.getElementById('btn-auth-submit'),
      authError: document.getElementById('auth-error'),

      toast: document.getElementById('toast'),
    };
  }

  _buildStaticPickers() {
    // Join hats
    this._joinHatButtons = new Map();
    for (const hat of HATS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hat-btn' + (hat.id === this.selectedJoinHat ? ' active' : '');
      btn.dataset.hat = hat.id;

      const emoji = document.createElement('span');
      emoji.className = 'hat-emoji';
      emoji.textContent = hat.icon;
      const label = document.createElement('span');
      label.textContent = hat.label;

      btn.append(emoji, label);
      btn.addEventListener('click', () => {
        this.selectedJoinHat = hat.id;
        this._syncHatButtons(this._joinHatButtons, hat.id);
        btn.blur();
      });
      this.el.joinHats.appendChild(btn);
      this._joinHatButtons.set(hat.id, btn);
    }

    // Lobby hats
    this._lobbyHatButtons = new Map();
    for (const hat of HATS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hat-btn';
      btn.dataset.hat = hat.id;

      const emoji = document.createElement('span');
      emoji.className = 'hat-emoji';
      emoji.textContent = hat.icon;
      const label = document.createElement('span');
      label.textContent = hat.label;

      btn.append(emoji, label);
      btn.addEventListener('click', () => {
        this.onLobbyAction?.('hat', hat.id);
        btn.blur();
      });
      this.el.lobbyHats.appendChild(btn);
      this._lobbyHatButtons.set(hat.id, btn);
    }

    // Mutators dropdown
    for (const mut of MUTATORS) {
      const opt = document.createElement('option');
      opt.value = mut.id;
      opt.textContent = mut.name;
      this.el.lobbyMutatorSelect.appendChild(opt);
    }
    this.el.lobbyMutatorDesc.textContent = MUTATORS[0].desc;
  }

  _syncHatButtons(btnMap, activeHat) {
    for (const [id, btn] of btnMap.entries()) {
      btn.classList.toggle('active', id === activeHat);
    }
  }

  _applyQueryDefaults() {
    try {
      const params = new URLSearchParams(window.location.search);
      const room = sanitizeRoomCode(params.get('room'));
      if (room) {
        this.el.joinRoomCode.value = room;
      }
    } catch {
      // Ignore query parse failures
    }
    // Start with a fun random name ready to play in 1 click
    this.pickRandomName();
  }

  pickRandomName() {
    const pick = RANDOM_NAMES[Math.floor(Math.random() * RANDOM_NAMES.length)];
    this.el.joinName.value = pick;
    return pick;
  }

  _bindEvents() {
    this.el.btnMute.addEventListener('click', () => {
      this.onMuteToggle?.();
      this.el.btnMute.blur();
    });

    // Auth form
    this.el.authForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const pass = this.el.authPassphrase.value;
      if (!pass) return;
      this.setAuthError('');
      this.onAuthSubmit?.(pass);
    });

    // Join modal
    this.el.joinName.addEventListener('input', () => {
      const cleaned = sanitizeNickname(this.el.joinName.value);
      if (this.el.joinName.value !== cleaned) {
        this.el.joinName.value = cleaned;
      }
    });

    this.el.joinRoomCode.addEventListener('input', () => {
      const cleaned = sanitizeRoomCode(this.el.joinRoomCode.value);
      if (this.el.joinRoomCode.value !== cleaned) {
        this.el.joinRoomCode.value = cleaned;
      }
    });

    this.el.joinRoomCode.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        this._submitJoin(false);
      }
    });

    this.el.joinName.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const hasCode = sanitizeRoomCode(this.el.joinRoomCode.value).length === 4;
        this._submitJoin(!hasCode);
      }
    });

    this.el.btnRandomName.addEventListener('click', () => {
      this.pickRandomName();
      this.el.btnRandomName.blur();
    });

    const teamPrefBtns = this.el.joinTeamPref.querySelectorAll('.seg-btn');
    teamPrefBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        teamPrefBtns.forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.selectedJoinTeam = Number(btn.dataset.team);
        btn.blur();
      });
    });

    this.el.btnCreateRoom.addEventListener('click', () => {
      this._submitJoin(true);
      this.el.btnCreateRoom.blur();
    });

    this.el.btnJoinRoom.addEventListener('click', () => {
      this._submitJoin(false);
      this.el.btnJoinRoom.blur();
    });

    // Lobby drawer controls
    this.el.lobbyToggle.addEventListener('click', () => {
      this.toggleLobby();
      this.el.lobbyToggle.blur();
    });

    this.el.btnCloseLobby.addEventListener('click', () => {
      this.setLobbyOpen(false);
      this.el.btnCloseLobby.blur();
    });

    this.el.btnAddBotRed?.addEventListener('click', () => {
      this.onLobbyAction?.('add_bot', 0);
      this.el.btnAddBotRed.blur();
    });

    this.el.btnAddBotBlue?.addEventListener('click', () => {
      this.onLobbyAction?.('add_bot', 1);
      this.el.btnAddBotBlue.blur();
    });

    this.el.btnRemoveBot?.addEventListener('click', () => {
      this.onLobbyAction?.('remove_bot', '');
      this.el.btnRemoveBot.blur();
    });

    this.el.btnCopyLink.addEventListener('click', async () => {
      await this._copyRoomLink();
      this.el.btnCopyLink.blur();
    });

    this.el.lobbyTeamRed.addEventListener('click', () => {
      this.onLobbyAction?.('team', 0);
      this.el.lobbyTeamRed.blur();
    });

    this.el.lobbyTeamBlue.addEventListener('click', () => {
      this.onLobbyAction?.('team', 1);
      this.el.lobbyTeamBlue.blur();
    });

    this.el.lobbyMap.addEventListener('change', () => {
      const id = this.el.lobbyMap.value;
      const meta = this._mapsList.find((m) => m.id === id);
      if (meta) {
        this.el.lobbyMapDesc.textContent = meta.description || '';
      }
      this.onLobbyAction?.('map', id);
      this.el.lobbyMap.blur();
    });

    this.el.lobbyMutatorSelect.addEventListener('change', () => {
      const id = this.el.lobbyMutatorSelect.value;
      const meta = MUTATOR_MAP.get(id);
      if (meta) {
        this.el.lobbyMutatorDesc.textContent = meta.desc;
      }
      this.onLobbyAction?.('mutator', id);
      this.el.lobbyMutatorSelect.blur();
    });

    this.el.btnBossToggle.addEventListener('click', () => {
      const next = !(this.lastRoomState?.bossEnabled ?? true);
      this.onLobbyAction?.('boss_toggle', next);
      this.el.btnBossToggle.blur();
    });

    this.el.btnReady.addEventListener('click', () => {
      const me = this.lastRoomState?.players?.find((p) => p.id === this.lastPlayerId);
      this.onLobbyAction?.('ready', !(me?.ready ?? false));
      this.el.btnReady.blur();
    });

    this.el.btnStartMatch.addEventListener('click', () => {
      this.onLobbyAction?.('start');
      this.el.btnStartMatch.blur();
    });

    // Post-match buttons
    this.el.btnRematch.addEventListener('click', () => {
      this.onLobbyAction?.('rematch');
      this.el.btnRematch.blur();
    });

    this.el.btnRoulette.addEventListener('click', () => {
      this.onLobbyAction?.('roulette_rematch');
      this.el.btnRoulette.blur();
    });

    this.el.btnBackLobby.addEventListener('click', () => {
      this.setLobbyOpen(true);
      this.el.btnBackLobby.blur();
    });
  }

  _submitJoin(isCreate) {
    this.setJoinError('');
    let name = this.el.joinName.value.trim();
    if (!name) {
      name = this.pickRandomName();
    } else {
      // Allow preset names cleanly if untouched; otherwise alphanumeric max 10
      if (!RANDOM_NAMES.includes(name)) {
        name = sanitizeNickname(name);
      }
    }

    const code = isCreate ? '' : sanitizeRoomCode(this.el.joinRoomCode.value);
    if (!isCreate && code.length !== 4) {
      this.setJoinError('Enter a 4-letter room code to join!');
      return;
    }

    this.onJoinRoom?.({
      code,
      name,
      hat: this.selectedJoinHat,
      teamPref: this.selectedJoinTeam,
    });
  }

  async _copyRoomLink() {
    if (!this.currentRoomCode) return;
    const url = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(this.currentRoomCode)}`;
    let copied = false;
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(url);
        copied = true;
      } catch {
        copied = false;
      }
    }
    if (!copied) {
      copied = copyTextFallback(url);
    }
    if (copied) {
      this.showToast(`Copied invite link for ${this.currentRoomCode}!`);
      this.el.btnCopyLink.textContent = 'Copied!';
      setTimeout(() => {
        this.el.btnCopyLink.textContent = 'Copy Link';
      }, 1400);
    } else {
      this.showToast(`Room Code: ${this.currentRoomCode} (share ?room=${this.currentRoomCode})`);
    }
  }

  // Screen visibility controls
  showAuth() {
    this.el.authOverlay.classList.remove('hidden');
    this.el.joinOverlay.classList.add('hidden');
    this.el.hud.classList.add('hidden');
    this.el.lobbyDrawer.classList.add('hidden');
    this.el.lobbyToggle.classList.add('hidden');
    this.el.postmatchOverlay.classList.add('hidden');
    setTimeout(() => this.el.authPassphrase.focus(), 40);
  }

  hideAuth() {
    this.el.authOverlay.classList.add('hidden');
    this.setAuthError('');
  }

  setAuthError(message) {
    if (!message) {
      this.el.authError.classList.add('hidden');
      this.el.authError.textContent = '';
    } else {
      this.el.authError.textContent = message;
      this.el.authError.classList.remove('hidden');
    }
  }

  setAuthBusy(busy) {
    this.el.authSubmit.disabled = busy;
    this.el.authSubmit.textContent = busy ? 'CHECKING...' : 'UNLOCK CAGE';
  }

  showJoin() {
    this.el.joinOverlay.classList.remove('hidden');
    this.el.hud.classList.add('hidden');
    this.el.lobbyDrawer.classList.add('hidden');
    this.el.lobbyToggle.classList.add('hidden');
    this.el.postmatchOverlay.classList.add('hidden');
  }

  hideJoin() {
    this.el.joinOverlay.classList.add('hidden');
    this.setJoinError('');
  }

  setJoinError(message) {
    if (!message) {
      this.el.joinError.classList.add('hidden');
      this.el.joinError.textContent = '';
    } else {
      this.el.joinError.textContent = message;
      this.el.joinError.classList.remove('hidden');
    }
  }

  showInGame() {
    this.el.joinOverlay.classList.add('hidden');
    this.el.authOverlay.classList.add('hidden');
    this.el.hud.classList.remove('hidden');
  }

  isBlockingUiOpen() {
    return (
      !this.el.authOverlay.classList.contains('hidden') ||
      !this.el.joinOverlay.classList.contains('hidden') ||
      !this.el.postmatchOverlay.classList.contains('hidden')
    );
  }

  closeLobby() {
    this.setLobbyOpen(false);
  }

  updateCrosshair(curveDir = 0, isLocked = false, isCharging = false, powerRatio = 0, isMegaReady = false, shotType = 'power') {
    const inGame = !this.el.hud.classList.contains('hidden') && !this.isBlockingUiOpen();
    const charging = inGame && Boolean(isCharging);
    const spin = Number.isFinite(curveDir) ? Math.max(-5, Math.min(5, Math.round(curveDir))) : 0;
    const leftLevel = Math.max(0, -spin);
    const rightLevel = Math.max(0, spin);
    if (this.el.crosshair) {
      this.el.crosshair.classList.toggle('hidden', !inGame);
      this.el.crosshair.classList.toggle('charging', charging);
    }
    if (this.el.crosshairPower && this.el.crosshairPowerFill) {
      this.el.crosshairPower.classList.toggle('hidden', !charging);
      if (charging) {
        const ratio = Math.max(0, Math.min(1, Number.isFinite(powerRatio) ? powerRatio : 0));
        const isLob = shotType === 'lob' || shotType === 'chip';
        const style = resolveShotBarStyle(ratio, spin, isLob, Boolean(isMegaReady));
        this.el.crosshairPowerFill.style.width = `${(ratio * 100).toFixed(1)}%`;
        this.el.crosshairPowerFill.style.background = style.background;
        this.el.crosshairPowerFill.style.boxShadow = style.shadow;
        this.el.crosshairPower.classList.toggle('is-mega', style.isMega);
      } else {
        this.el.crosshairPowerFill.style.width = '0%';
        this.el.crosshairPower.classList.remove('is-mega');
      }
    }
    if (this.el.curveLeftInd) {
      this.el.curveLeftInd.classList.toggle('active', leftLevel > 0);
    }
    if (this.el.curveLeftChevs) {
      const n = this.el.curveLeftChevs.length;
      for (let i = 0; i < n; i++) {
        // Light inner-to-outer (index n-1 closest to reticle = step 1, index 0 next to Q = step 5)
        this.el.curveLeftChevs[i].classList.toggle('lit', (n - 1 - i) < leftLevel);
      }
    }
    if (this.el.curveRightInd) {
      this.el.curveRightInd.classList.toggle('active', rightLevel > 0);
    }
    if (this.el.curveRightChevs) {
      const n = this.el.curveRightChevs.length;
      for (let i = 0; i < n; i++) {
        // Light inner-to-outer (index 0 closest to reticle = step 1, index n-1 next to E = step 5)
        this.el.curveRightChevs[i].classList.toggle('lit', i < rightLevel);
      }
    }
    if (this.el.lockHint) {
      this.el.lockHint.classList.toggle('hidden', !inGame || Boolean(isLocked));
    }
  }

  setLobbyOpen(open) {
    this.lobbyOpen = Boolean(open);
    if (this.lobbyOpen) {
      this.el.lobbyDrawer.classList.remove('hidden');
      this.el.lobbyToggle.classList.add('hidden');
    } else {
      this.el.lobbyDrawer.classList.add('hidden');
      const allowToggle = this.currentPhase === 'WARMUP' || this.currentPhase === 'POSTMATCH';
      this.el.lobbyToggle.classList.toggle('hidden', !allowToggle);
    }
  }

  toggleLobby() {
    if (this.currentPhase !== 'WARMUP' && this.currentPhase !== 'POSTMATCH') return;
    this.setLobbyOpen(!this.lobbyOpen);
  }

  setMuted(muted) {
    this.el.btnMute.textContent = muted ? '[M] MUTED' : '[M] SFX ON';
    this.el.btnMute.classList.toggle('muted', Boolean(muted));
  }

  updateStats(fps, drawCalls) {
    this.el.fps.textContent = `${fps} FPS`;
    this.el.drawCalls.textContent = `${drawCalls} DC`;
  }

  applyRoomState(roomState, myPlayerId, isInitialJoin = false) {
    const prevPhase = this.currentPhase;
    this.lastRoomState = roomState;
    this.lastPlayerId = myPlayerId || this.lastPlayerId;
    this.currentRoomCode = roomState.code || this.currentRoomCode;
    this.currentPhase = roomState.phase || 'WARMUP';

    this.showInGame();

    // Update top pills
    this.el.roomPill.textContent = `CODE: ${this.currentRoomCode || '----'}`;

    // Populate map selector dynamically from roomState.maps
    const maps = Array.isArray(roomState.maps) ? roomState.maps : [];
    const activeMapId = roomState.map?.id || roomState.mapId || (maps[0]?.id ?? '');
    if (maps.length > 0) {
      const mapsKey = maps.map((m) => `${m.id}:${m.name}`).join('|');
      if (mapsKey !== this._mapsKey) {
        this._mapsKey = mapsKey;
        this._mapsList = maps;
        this.el.lobbyMap.textContent = '';
        for (const m of maps) {
          const opt = document.createElement('option');
          opt.value = m.id;
          opt.textContent = m.name || m.id;
          this.el.lobbyMap.appendChild(opt);
        }
      }
    } else if (roomState.map?.id && this._mapsList.length === 0) {
      this._mapsList = [{
        id: roomState.map.id,
        name: roomState.map.name || roomState.map.id,
        description: roomState.map.description || '',
      }];
      this._mapsKey = `${roomState.map.id}:${roomState.map.name || ''}`;
      this.el.lobbyMap.textContent = '';
      const opt = document.createElement('option');
      opt.value = roomState.map.id;
      opt.textContent = roomState.map.name || roomState.map.id;
      this.el.lobbyMap.appendChild(opt);
    }

    const activeMapMeta = this._mapsList.find((m) => m.id === activeMapId);
    const mapName = roomState.map?.name || activeMapMeta?.name || activeMapId || 'Classic Cage';
    if (this.el.mapPill) {
      this.el.mapPill.textContent = mapName.toUpperCase();
    }
    if (activeMapId && document.activeElement !== this.el.lobbyMap) {
      this.el.lobbyMap.value = activeMapId;
    }
    if (this.el.lobbyMapDesc) {
      this.el.lobbyMapDesc.textContent = roomState.map?.description || activeMapMeta?.description || '';
    }

    const mutId = roomState.mutator || roomState.config?.mutator?.id || 'classic';
    const mutMeta = MUTATOR_MAP.get(mutId);
    const mutName = roomState.config?.mutator?.name || mutMeta?.name || 'Classic Cage';
    this.el.mutatorPill.textContent = mutName.toUpperCase();

    const players = Array.isArray(roomState.players) ? roomState.players : [];
    const anyBoss = players.some((p) => p.isBoss);
    this.el.bossBadge.classList.toggle('hidden', !anyBoss);

    // Update Lobby Drawer contents
    this.el.lobbyRoomCode.textContent = this.currentRoomCode || '----';
    const maxPlayers = roomState.maxPlayers || roomState.config?.maxPlayers || 8;
    this.el.lobbyCount.textContent = `(${players.length}/${maxPlayers})`;

    // Player list (XSS-safe textContent)
    const hasBots = players.some((p) => Boolean(p.isBot));
    if (this.el.btnRemoveBot) {
      this.el.btnRemoveBot.disabled = !hasBots;
    }

    this.el.lobbyPlayers.textContent = '';
    for (const p of players) {
      const row = document.createElement('div');
      row.className = `player-row team-${p.team}` + (p.id === this.lastPlayerId ? ' is-me' : '');

      const left = document.createElement('div');
      left.className = 'player-row-left';

      const hatIcon = document.createElement('span');
      hatIcon.className = 'player-hat-icon';
      hatIcon.textContent = HAT_MAP.get(p.hat)?.icon || '🙂';

      const nameEl = document.createElement('span');
      nameEl.className = 'player-name';
      nameEl.textContent = p.name || 'Player';

      left.append(hatIcon, nameEl);

      const badges = document.createElement('div');
      badges.className = 'player-badges';
      if (p.isBot) {
        const b = document.createElement('span');
        b.className = 'badge-chip bot';
        b.textContent = 'BOT';
        badges.appendChild(b);
      }
      if (p.isBoss) {
        const b = document.createElement('span');
        b.className = 'badge-chip boss';
        b.textContent = '👑 BOSS';
        badges.appendChild(b);
      }
      if (p.isHost) {
        const b = document.createElement('span');
        b.className = 'badge-chip host';
        b.textContent = 'HOST';
        badges.appendChild(b);
      }
      if (p.ready) {
        const b = document.createElement('span');
        b.className = 'badge-chip ready';
        b.textContent = 'READY';
        badges.appendChild(b);
      }
      if (p.isBot) {
        const rm = document.createElement('button');
        rm.type = 'button';
        rm.className = 'bot-remove-btn';
        rm.title = `Remove ${p.name || 'Bot'}`;
        rm.textContent = '×';
        rm.addEventListener('click', () => {
          this.onLobbyAction?.('remove_bot', p.id);
          rm.blur();
        });
        badges.appendChild(rm);
      }

      row.append(left, badges);
      this.el.lobbyPlayers.appendChild(row);
    }

    const me = players.find((p) => p.id === this.lastPlayerId);
    this.el.lobbyTeamRed.classList.toggle('active', me?.team === 0);
    this.el.lobbyTeamBlue.classList.toggle('active', me?.team === 1);
    this._syncHatButtons(this._lobbyHatButtons, me?.hat || 'none');

    if (document.activeElement !== this.el.lobbyMutatorSelect) {
      this.el.lobbyMutatorSelect.value = mutId;
    }
    this.el.lobbyMutatorDesc.textContent = roomState.config?.mutator?.description || mutMeta?.desc || '';

    const bossOn = Boolean(roomState.bossEnabled);
    this.el.btnBossToggle.classList.toggle('active', bossOn);
    this.el.btnBossToggle.textContent = bossOn ? '👑 BOSS MODE: ON' : '👑 BOSS MODE: OFF';

    const amReady = Boolean(me?.ready);
    this.el.btnReady.classList.toggle('active', amReady);
    this.el.btnReady.textContent = amReady ? '✓ READY!' : 'READY UP';

    const hasExplicitHost = players.some((p) => p.isHost);
    const amHost = Boolean(me?.isHost) || !hasExplicitHost;
    this.el.btnStartMatch.classList.toggle('is-host', amHost);
    this.el.btnStartMatch.disabled = !amHost;
    this.el.btnStartMatch.textContent = amHost ? 'START MATCH' : 'WAITING FOR HOST';

    this.el.lobbyHint.textContent = players.length < 2
      ? 'Use + AI RED / + AI BLUE or share code!'
      : (amHost ? 'Hit START MATCH when ready!' : 'Practice shoves while host starts!');

    // Phase-based drawer & overlay transitions
    if (this.currentPhase === 'WARMUP') {
      this.hidePostMatch();
      if (isInitialJoin || prevPhase !== 'WARMUP') {
        this.setLobbyOpen(true);
      } else {
        this.setLobbyOpen(this.lobbyOpen);
      }
    } else if (this.currentPhase === 'POSTMATCH') {
      this.showPostMatch(this._lastAwards ? { awards: this._lastAwards } : null, this.lastScore, roomState);
    } else {
      this._lastAwards = null;
      this.hidePostMatch();
      this.setLobbyOpen(false);
    }
  }

  notifyShotFeedback() {
    // Timing-meter popups removed in favor of pure monotonic Hold-for-Power.
  }

  updateSnapshot(
    interpState,
    localPlayerId,
    inputShootHeld,
    inputChargeSec,
    roomConfig,
    inputShotType = 'power',
    inputCurveDir = 0,
    canKick = false
  ) {
    if (!interpState) return;

    const score = Array.isArray(interpState.score) ? interpState.score : [0, 0];
    this.lastScore = [score[0] ?? 0, score[1] ?? 0];
    this.el.scoreRed.textContent = String(this.lastScore[0]);
    this.el.scoreBlue.textContent = String(this.lastScore[1]);

    const phase = this.currentPhase;
    const phaseText = phase === 'GOAL' ? 'GOAL!' : (phase === 'COUNTDOWN' ? 'KICKOFF' : phase);
    this.el.phaseBadge.textContent = phaseText;
    this.el.clock.textContent = formatClock(interpState.clock, phase);
    this.el.clock.classList.toggle('overtime', phase === 'OVERTIME');
    this.el.clock.classList.toggle(
      'urgent',
      phase === 'PLAYING' && Number.isFinite(interpState.clock) && interpState.clock <= 10 && interpState.clock > 0
    );

    // Local player gauges
    const localPlayer = interpState.players?.find((p) => p.id === localPlayerId);
    if (!localPlayer) return;

    const turboMax = roomConfig?.player?.turboMax ?? 100;
    const turboVal = Math.max(0, Math.min(turboMax, localPlayer.turbo ?? turboMax));
    const turboPct = turboMax > 0 ? (turboVal / turboMax) * 100 : 0;
    this.el.turboFill.style.width = `${turboPct.toFixed(1)}%`;
    this.el.turboValue.textContent = String(Math.round(turboVal));

    const superVal = Math.max(0, Math.min(100, localPlayer.super ?? 0));
    this.el.superFill.style.width = `${superVal.toFixed(1)}%`;
    const isMegaReady = superVal >= 99.5;
    this.el.superCard.classList.toggle('mega-ready', isMegaReady);
    this.el.superLabel.textContent = isMegaReady ? 'MEGA READY!' : 'SUPER';
    this.el.superValue.textContent = `${Math.round(superVal)}%`;

    // Clean monotonic Hold-for-Power bar (0% -> 100%)
    const ds = roomConfig?.dribbleAndShot;
    const maxChargeSec = Number.isFinite(ds?.shotChargeTimeSec) && ds.shotChargeTimeSec > 0.1
      ? ds.shotChargeTimeSec
      : DEFAULT_SHOT_CHARGE_SEC;

    const ownsBall = Boolean(interpState.ball && interpState.ball.owner === localPlayerId);
    const chargeSec = inputShootHeld ? (inputChargeSec || 0) : (localPlayer.charge || 0);
    const isCharging = (Boolean(inputShootHeld) && Boolean(canKick)) || (!inputShootHeld && ownsBall && chargeSec > 0.02);

    this.el.chargeWrap.classList.toggle('hidden', !isCharging);
    if (!isCharging) return;

    const shotType = SHOT_TYPE_LABELS[inputShotType]
      ? inputShotType
      : (SHOT_TYPE_LABELS[localPlayer.shotType] ? localPlayer.shotType : 'power');
    const isLob = shotType === 'lob' || shotType === 'chip';
    const rawCurve = inputShootHeld
      ? (Number.isFinite(inputCurveDir) ? inputCurveDir : 0)
      : (Number.isFinite(localPlayer.curveDir) ? localPlayer.curveDir : 0);
    const curveDir = Math.max(-5, Math.min(5, Math.round(rawCurve)));
    const ratio = Math.max(0, Math.min(1, chargeSec / maxChargeSec));
    const pct = Math.round(ratio * 100);
    const barStyle = resolveShotBarStyle(ratio, curveDir, isLob, isMegaReady);

    let wrapCls = 'type-power';
    let badgeCls = 'type-power';
    let badgeText = 'POWER';
    let labelText = 'SHOT POWER';

    if (barStyle.isMega) {
      wrapCls = 'mega';
      badgeCls = 'type-mega';
      badgeText = 'MEGA!';
      labelText = 'MEGA SHOT!';
    } else if (isLob) {
      wrapCls = 'type-lob';
      badgeCls = 'type-lob';
      badgeText = 'LOB';
      labelText = 'SHOT POWER';
    } else if (curveDir < 0) {
      wrapCls = 'type-curler';
      badgeCls = 'type-curler';
      badgeText = `CURVE L${Math.abs(curveDir)}`;
      labelText = 'SHOT POWER';
    } else if (curveDir > 0) {
      wrapCls = 'type-trivela';
      badgeCls = 'type-trivela';
      badgeText = `CURVE R${curveDir}`;
      labelText = 'SHOT POWER';
    }

    this.el.chargeWrap.className = `charge-wrap ${wrapCls}`;
    this.el.chargeFill.style.width = `${(ratio * 100).toFixed(1)}%`;
    this.el.chargeFill.style.background = barStyle.background;
    this.el.chargeFill.style.boxShadow = barStyle.shadow;
    this.el.chargePct.textContent = `${pct}%`;

    if (this.el.chargeTypeBadge) {
      this.el.chargeTypeBadge.className = `shot-badge ${badgeCls}`;
      this.el.chargeTypeBadge.textContent = badgeText;
    }
    this.el.chargeLabel.textContent = labelText;
  }

  triggerScreenFlash(mode = 'banger') {
    const el = this.el.screenFlash;
    if (!el) return;
    if (this._flashTimer) {
      clearTimeout(this._flashTimer);
      this._flashTimer = null;
    }
    el.className = 'screen-flash';
    void el.offsetWidth;
    el.classList.add(mode === 'mega' ? 'flash-mega' : 'flash-banger');
    this._flashTimer = setTimeout(() => {
      el.className = 'screen-flash';
      this._flashTimer = null;
    }, 480);
  }

  showBanner(text, subtext = '', tone = 'gold', durationMs = 1500) {
    if (this._bannerTimer) {
      clearTimeout(this._bannerTimer);
      this._bannerTimer = null;
    }

    this.el.bannerText.textContent = text;
    this.el.bannerText.className = `event-banner tone-${tone}`;

    if (subtext) {
      this.el.bannerSub.textContent = subtext;
      this.el.bannerSub.classList.toggle('sub-banger', tone === 'banger');
      this.el.bannerSub.classList.remove('hidden');
    } else {
      this.el.bannerSub.classList.remove('sub-banger');
      this.el.bannerSub.classList.add('hidden');
    }

    this.el.bannerWrap.classList.remove('hidden', 'pop');
    void this.el.bannerWrap.offsetWidth;
    this.el.bannerWrap.classList.add('pop');

    this._bannerTimer = setTimeout(() => {
      this.el.bannerWrap.classList.add('hidden');
      this._bannerTimer = null;
    }, durationMs);
  }

  showCountdown(text, isGo = false) {
    if (this._countdownTimer) {
      clearTimeout(this._countdownTimer);
      this._countdownTimer = null;
    }

    this.el.countdown.textContent = text;
    this.el.countdown.className = 'countdown-display' + (isGo ? ' go' : '');
    void this.el.countdown.offsetWidth;
    this.el.countdown.classList.add('pop');

    this._countdownTimer = setTimeout(() => {
      this.el.countdown.classList.add('hidden');
      this._countdownTimer = null;
    }, isGo ? 700 : 850);
  }

  showPostMatch(eventMsg, score = this.lastScore, roomState = this.lastRoomState) {
    this.setLobbyOpen(false);
    this.el.postmatchOverlay.classList.remove('hidden');

    const finalScore = Array.isArray(eventMsg?.score) ? eventMsg.score : score;
    const red = finalScore?.[0] ?? 0;
    const blue = finalScore?.[1] ?? 0;

    let winnerTeam = eventMsg?.winnerTeam;
    if (winnerTeam === undefined || winnerTeam === null) {
      winnerTeam = red > blue ? 0 : (blue > red ? 1 : -1);
    }

    if (winnerTeam === 0) {
      this.el.postmatchWinner.textContent = 'RED TEAM WINS!';
      this.el.postmatchWinner.className = 'winner-headline team-0';
    } else if (winnerTeam === 1) {
      this.el.postmatchWinner.textContent = 'BLUE TEAM WINS!';
      this.el.postmatchWinner.className = 'winner-headline team-1';
    } else {
      this.el.postmatchWinner.textContent = 'DRAW!';
      this.el.postmatchWinner.className = 'winner-headline draw';
    }

    this.el.postmatchScore.textContent = '';
    const rSpan = document.createElement('span');
    rSpan.className = 'red-text';
    rSpan.textContent = String(red);
    const dash = document.createElement('span');
    dash.className = 'dash';
    dash.textContent = '–';
    const bSpan = document.createElement('span');
    bSpan.className = 'blue-text';
    bSpan.textContent = String(blue);
    this.el.postmatchScore.append(rSpan, dash, bSpan);

    const mutId = roomState?.mutator || roomState?.config?.mutator?.id || 'classic';
    const mutName = roomState?.config?.mutator?.name || MUTATOR_MAP.get(mutId)?.name || 'Classic Cage';
    this.el.postmatchMutator.textContent = mutName.toUpperCase();

    if (Array.isArray(eventMsg?.awards)) {
      this._lastAwards = eventMsg.awards;
    }

    this.el.postmatchAwards.textContent = '';
    const awards = Array.isArray(this._lastAwards) ? this._lastAwards : [];
    for (const award of awards) {
      const card = document.createElement('div');
      card.className = `award-card team-${award.team ?? 0}`;

      const title = document.createElement('div');
      title.className = 'award-title';
      title.textContent = award.title || 'AWARD';

      const player = document.createElement('div');
      player.className = 'award-player';
      player.textContent = award.playerName || 'Player';

      const stat = document.createElement('div');
      stat.className = 'award-stat';
      stat.textContent = award.statLine || '';

      card.append(title, player, stat);
      this.el.postmatchAwards.appendChild(card);
    }
  }

  hidePostMatch() {
    this.el.postmatchOverlay.classList.add('hidden');
  }

  showToast(message, isError = false, durationMs = 2400) {
    if (this._toastTimer) {
      clearTimeout(this._toastTimer);
      this._toastTimer = null;
    }
    this.el.toast.textContent = message;
    this.el.toast.classList.toggle('error', Boolean(isError));
    this.el.toast.classList.remove('hidden');

    this._toastTimer = setTimeout(() => {
      this.el.toast.classList.add('hidden');
      this._toastTimer = null;
    }, durationMs);
  }
}
