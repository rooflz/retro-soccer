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
const DEFAULT_AWFUL_EARLY_END = 0.24;
const DEFAULT_GREEN_START = 0.64;
const DEFAULT_GREEN_END = 0.88;
const DEFAULT_OVERCHARGE = 0.94;
const SHOT_TYPE_LABELS = {
  power: 'POWER',
  curler: 'CURLER',
  trivela: 'TRIVELA',
  chip: 'CHIP',
};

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

    this._bannerTimer = null;
    this._countdownTimer = null;
    this._toastTimer = null;
    this._flashTimer = null;
    this._shotFlash = { untilMs: 0, quality: '', shotType: 'power', label: '' };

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
      mutatorPill: document.getElementById('mutator-pill'),
      bossBadge: document.getElementById('boss-badge'),

      chargeWrap: document.getElementById('charge-wrap'),
      chargeTypeBadge: document.getElementById('charge-type-badge'),
      chargeLabel: document.getElementById('charge-label'),
      chargePct: document.getElementById('charge-pct'),
      chargeAwfulEarlyBand: document.getElementById('charge-awful-early-band'),
      chargeYellowEarlyBand: document.getElementById('charge-yellow-early-band'),
      chargeGreenBand: document.getElementById('charge-green-band'),
      chargeYellowLateBand: document.getElementById('charge-yellow-late-band'),
      chargeLateBand: document.getElementById('charge-late-band'),
      chargeFill: document.getElementById('charge-fill'),
      chargeNeedle: document.getElementById('charge-needle'),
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
      lobbyPlayers: document.getElementById('lobby-players'),
      lobbyTeamRed: document.getElementById('lobby-team-red'),
      lobbyTeamBlue: document.getElementById('lobby-team-blue'),
      lobbyHats: document.getElementById('lobby-hats'),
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
    const mutId = roomState.mutator || roomState.config?.mutator?.id || 'classic';
    const mutMeta = MUTATOR_MAP.get(mutId);
    const mutName = roomState.config?.mutator?.name || mutMeta?.name || 'Classic Cage';
    this.el.mutatorPill.textContent = mutName.toUpperCase();

    const players = Array.isArray(roomState.players) ? roomState.players : [];
    const anyBoss = players.some((p) => p.isBoss);
    this.el.bossBadge.classList.toggle('hidden', !anyBoss);

    // Update Lobby Drawer contents
    this.el.lobbyRoomCode.textContent = this.currentRoomCode || '----';
    this.el.lobbyCount.textContent = `(${players.length}/4)`;

    // Player list (XSS-safe textContent)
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
      ? 'Share code or drive around solo in Warmup!'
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

  notifyShotFeedback(quality, shotTypeOrLabel = '', maybeLabel = '') {
    const isShotType = Boolean(SHOT_TYPE_LABELS[shotTypeOrLabel]);
    const shotType = isShotType ? shotTypeOrLabel : 'power';
    const label = maybeLabel || (isShotType ? '' : shotTypeOrLabel);
    const now = performance.now();
    const greenActive = this._shotFlash.quality === 'green' && now < this._shotFlash.untilMs;
    const blunderActive = (this._shotFlash.quality === 'blunder' || this._shotFlash.quality === 'late') && now < this._shotFlash.untilMs;

    if (quality === 'green') {
      this._shotFlash = {
        untilMs: now + 680,
        quality: 'green',
        shotType,
        label: label || 'GREEN!',
      };
    } else if ((quality === 'blunder' || quality === 'late') && !greenActive) {
      this._shotFlash = {
        untilMs: now + 680,
        quality: 'blunder',
        shotType,
        label: label || (quality === 'late' ? 'LATE!' : 'WHIFF!'),
      };
    } else if (quality === 'yellow' && !greenActive && !blunderActive) {
      this._shotFlash = {
        untilMs: now + 520,
        quality: 'yellow',
        shotType,
        label: label || 'EARLY',
      };
    }
  }

  updateSnapshot(
    interpState,
    localPlayerId,
    inputShootHeld,
    inputChargeSec,
    roomConfig,
    inputShotType = 'power',
    inputAimZ = 0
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
    const isMegaReady = superVal >= 100;
    this.el.superCard.classList.toggle('mega-ready', isMegaReady);
    this.el.superLabel.textContent = isMegaReady ? 'MEGA READY!' : 'SUPER';
    this.el.superValue.textContent = `${Math.round(superVal)}%`;

    // Shot charge bar with 4-zone NBA 2K timing bands (Red / Yellow / Green / Yellow / Red)
    const ds = roomConfig?.dribbleAndShot;
    const maxChargeSec = Number.isFinite(ds?.shotChargeTimeSec) && ds.shotChargeTimeSec > 0.1
      ? ds.shotChargeTimeSec
      : DEFAULT_SHOT_CHARGE_SEC;
    const awfulEarlyEnd = Number.isFinite(ds?.awfulEarlyEnd) ? ds.awfulEarlyEnd : DEFAULT_AWFUL_EARLY_END;
    const greenStart = Number.isFinite(ds?.greenZoneStart) ? ds.greenZoneStart : DEFAULT_GREEN_START;
    const greenEnd = Number.isFinite(ds?.greenZoneEnd) ? ds.greenZoneEnd : DEFAULT_GREEN_END;
    const overcharge = Number.isFinite(ds?.overchargeThreshold) ? ds.overchargeThreshold : DEFAULT_OVERCHARGE;

    if (this.el.chargeAwfulEarlyBand) {
      this.el.chargeAwfulEarlyBand.style.left = '0%';
      this.el.chargeAwfulEarlyBand.style.width = `${Math.max(2, awfulEarlyEnd * 100).toFixed(1)}%`;
    }
    if (this.el.chargeYellowEarlyBand) {
      this.el.chargeYellowEarlyBand.style.left = `${(awfulEarlyEnd * 100).toFixed(1)}%`;
      this.el.chargeYellowEarlyBand.style.width = `${Math.max(0, (greenStart - awfulEarlyEnd) * 100).toFixed(1)}%`;
    }
    if (this.el.chargeGreenBand) {
      this.el.chargeGreenBand.style.left = `${(greenStart * 100).toFixed(1)}%`;
      this.el.chargeGreenBand.style.width = `${Math.max(2, (greenEnd - greenStart) * 100).toFixed(1)}%`;
    }
    if (this.el.chargeYellowLateBand) {
      this.el.chargeYellowLateBand.style.left = `${(greenEnd * 100).toFixed(1)}%`;
      this.el.chargeYellowLateBand.style.width = `${Math.max(0, (overcharge - greenEnd) * 100).toFixed(1)}%`;
    }
    if (this.el.chargeLateBand) {
      this.el.chargeLateBand.style.left = `${(overcharge * 100).toFixed(1)}%`;
      this.el.chargeLateBand.style.width = `${Math.max(2, (1 - overcharge) * 100).toFixed(1)}%`;
    }

    const ownsBall = Boolean(interpState.ball && interpState.ball.owner === localPlayerId);
    const chargeSec = inputShootHeld ? (inputChargeSec || 0) : (localPlayer.charge || 0);
    const isCharging = ownsBall && (inputShootHeld || chargeSec > 0.02);
    const nowMs = performance.now();
    const isFlashing = !isCharging && nowMs < this._shotFlash.untilMs;

    this.el.chargeWrap.classList.toggle('hidden', !isCharging && !isFlashing);
    if (isFlashing) {
      const f = this._shotFlash;
      const isGreen = f.quality === 'green';
      const isYellow = f.quality === 'yellow';
      const cls = isGreen ? 'flash-green' : (isYellow ? 'flash-yellow' : 'flash-blunder');
      this.el.chargeWrap.className = `charge-wrap ${cls}`;
      this.el.chargeFill.style.width = '100%';
      this.el.chargeNeedle.style.left = isGreen
        ? `${(((greenStart + greenEnd) * 0.5) * 100).toFixed(1)}%`
        : isYellow
          ? `${(((f.label === 'SLIGHT LATE' ? (greenEnd + overcharge) : (awfulEarlyEnd + greenStart)) * 0.5) * 100).toFixed(1)}%`
          : '98%';
      this.el.chargePct.textContent = isGreen ? '✓' : (isYellow ? '~' : '✕');
      if (this.el.chargeTypeBadge) {
        const badgeType = isGreen ? 'type-green' : (isYellow ? 'type-yellow' : 'type-blunder');
        const badgeText = isGreen ? 'GREEN!' : (isYellow ? (f.label || 'EARLY') : (f.label || 'WHIFF!'));
        this.el.chargeTypeBadge.className = `shot-badge ${badgeType}`;
        this.el.chargeTypeBadge.textContent = badgeText;
      }
      this.el.chargeLabel.textContent = isGreen
        ? (f.label || 'PERFECT RELEASE!')
        : isYellow
          ? (f.label === 'SLIGHT LATE' ? 'SO CLOSE — SLIGHT LATE' : 'ALMOST GREEN!')
          : (f.label || 'COMEDY BLUNDER!');
      return;
    }

    if (isCharging) {
      const shotType = SHOT_TYPE_LABELS[inputShotType] ? inputShotType : (SHOT_TYPE_LABELS[localPlayer.shotType] ? localPlayer.shotType : 'power');
      const ratio = Math.max(0, Math.min(1, chargeSec / maxChargeSec));
      const inAwfulEarly = ratio < awfulEarlyEnd;
      const inGreen = ratio >= greenStart && ratio <= greenEnd;
      const isLate = ratio >= overcharge;
      const inYellow = !inAwfulEarly && !inGreen && !isLate;
      const isMegaActive = isMegaReady && shotType === 'power';
      const pct = Math.round(ratio * 100);

      this.el.chargeWrap.className = `charge-wrap type-${shotType}`
        + (inAwfulEarly ? ' in-danger' : '')
        + (inYellow ? ' in-yellow' : '')
        + (inGreen ? ' in-green' : '')
        + (isLate ? ' flash-late' : '')
        + (isMegaActive && inGreen ? ' mega' : '');
      this.el.chargeFill.style.width = `${(ratio * 100).toFixed(1)}%`;
      this.el.chargeNeedle.style.left = `${(ratio * 100).toFixed(1)}%`;
      this.el.chargePct.textContent = `${pct}%`;

      if (this.el.chargeTypeBadge) {
        const badgeCls = isMegaActive ? 'type-mega' : `type-${shotType}`;
        this.el.chargeTypeBadge.className = `shot-badge ${badgeCls}`;
        this.el.chargeTypeBadge.textContent = isMegaActive ? 'MEGA!' : (SHOT_TYPE_LABELS[shotType] || 'POWER');
      }

      if (isLate) {
        this.el.chargeLabel.textContent = 'TOO LATE — DANGER!';
      } else if (inAwfulEarly) {
        this.el.chargeLabel.textContent = 'HOLD! TOO EARLY!';
      } else if (inGreen && isMegaActive) {
        this.el.chargeLabel.textContent = '🔥 RELEASE MEGA!';
      } else if (inGreen) {
        this.el.chargeLabel.textContent = 'RELEASE GREEN!';
      } else if (ratio > greenEnd) {
        this.el.chargeLabel.textContent = 'SLIGHT LATE · RELEASE!';
      } else if (inputAimZ < -0.25) {
        this.el.chargeLabel.textContent = '▲ TOP CORNER';
      } else if (inputAimZ > 0.25) {
        this.el.chargeLabel.textContent = '▼ LOW CORNER';
      } else {
        this.el.chargeLabel.textContent = 'PUSH INTO GREEN!';
      }
    }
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
