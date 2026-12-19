// CAGE JAM main bootstrap: ties together scene, entities, audio, input, netcode & HUD.

import { ArenaScene } from './scene.js';
import { EntityManager } from './entities.js';
import { AudioEngine } from './audio.js';
import { InputController } from './input.js';
import { NetClient } from './net.js';
import { HudController } from './hud.js';

const INPUT_HZ = 30;
const INPUT_STEP_SEC = 1 / INPUT_HZ;
const MAX_INPUT_STEPS_PER_FRAME = 3;
const STATS_REFRESH_MS = 500;

const containerEl = document.getElementById('game-container');
const scene = new ArenaScene(containerEl);
const entities = new EntityManager(scene.scene);
const audio = new AudioEngine();

let myPlayerId = '';
let currentRoomState = null;
let hasJoinedRoom = false;
let lastKnownScore = [0, 0];
let pendingJoinPayload = null;
let lastLocalShotReleaseMs = 0;
let wasLocalShootHeld = false;

function greenBannerForShot(shotType) {
  switch (shotType) {
    case 'curler': return 'GREEN CURLER!';
    case 'trivela': return 'GREEN TRIVELA!';
    case 'chip': return 'GREEN CHIP!';
    default: return 'GREEN ROCKET!';
  }
}

function getTeamColorHex(team) {
  if (team === 0) return currentRoomState?.config?.style?.teamRedHex || '#ff3b30';
  if (team === 1) return currentRoomState?.config?.style?.teamBlueHex || '#007aff';
  return '#ffd60a';
}

function getPlayerName(id) {
  if (!id || !currentRoomState?.players) return '';
  const found = currentRoomState.players.find((p) => p.id === id);
  return found?.name || '';
}

function unlockAudioOnce() {
  audio.unlock();
}

window.addEventListener('pointerdown', unlockAudioOnce, { once: true, capture: true });
window.addEventListener('keydown', unlockAudioOnce, { once: true, capture: true });

const hud = new HudController({
  onAuthSubmit: async (passphrase) => {
    audio.unlock();
    hud.setAuthBusy(true);
    try {
      const res = await fetch('/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ passphrase }),
      });
      let data = {};
      try {
        data = await res.json();
      } catch {
        data = {};
      }
      if (!res.ok) {
        hud.setAuthError(data.error || data.message || 'Wrong passphrase. Try again!');
        return;
      }
      if (data.token) {
        net.setAuthToken(data.token);
      }
      hud.hideAuth();
      hud.showJoin();
      await net.connect();
    } catch {
      hud.setAuthError('Network error while checking passphrase.');
    } finally {
      hud.setAuthBusy(false);
    }
  },

  onJoinRoom: async (joinPayload) => {
    audio.unlock();
    pendingJoinPayload = joinPayload;
    if (!net.isConnected()) {
      const ok = await net.connect();
      if (!ok) {
        hud.setJoinError('Could not connect to game server.');
        return;
      }
    }
    net.sendJoin(joinPayload);
    pendingJoinPayload = null;
  },

  onLobbyAction: (action, value) => {
    audio.unlock();
    net.sendLobbyAction(action, value);
  },

  onMuteToggle: () => {
    audio.unlock();
    const muted = audio.toggleMute();
    hud.setMuted(muted);
  },
});

hud.setMuted(audio.isMuted());

const input = new InputController({
  onMuteToggle: () => {
    audio.unlock();
    const muted = audio.toggleMute();
    hud.setMuted(muted);
  },
  onLobbyToggle: () => {
    if (hasJoinedRoom) {
      hud.toggleLobby();
    }
  },
});

const net = new NetClient({
  onOpen: () => {
    if (pendingJoinPayload) {
      net.sendJoin(pendingJoinPayload);
      pendingJoinPayload = null;
    }
  },

  onWelcome: (msg) => {
    myPlayerId = msg.playerId || '';
    hasJoinedRoom = true;
    entities.clear();
    input.clearHeld();
    hud.hideJoin();
    hud.showInGame();
    hud.showToast(`Joined room ${msg.roomCode}!`);
  },

  onRoomState: (roomState) => {
    const isInitialJoin = currentRoomState === null;
    currentRoomState = roomState;

    if (roomState.config) {
      scene.applyConfig(roomState.config);
      input.setShotConfig(roomState.config?.dribbleAndShot);
      const pitchScale = roomState.config?.mutator?.audioPitchScale;
      audio.setPitchScale(Number.isFinite(pitchScale) && pitchScale > 0 ? pitchScale : 1.0);
    }

    entities.applyRoomState(roomState);
    hud.applyRoomState(roomState, myPlayerId, isInitialJoin);
  },

  onEvent: (ev) => {
    handleGameEvent(ev);
  },

  onError: (msg) => {
    const text = msg?.message || 'Server error';
    if (!hasJoinedRoom) {
      hud.setJoinError(text);
    } else {
      hud.showToast(text, true, 3000);
    }
  },

  onDisconnect: () => {
    if (hasJoinedRoom) {
      hud.showToast('Disconnected from server. Refresh to rejoin.', true, 4500);
    }
  },
});

function handleGameEvent(ev) {
  if (!ev || !ev.event) return;

  entities.handleEvent(ev);

  switch (ev.event) {
    case 'shove_hit': {
      audio.play('shove_hit');
      scene.triggerHitStop(60);
      scene.triggerShake(0.45);
      if (ev.victimId === myPlayerId) {
        hud.showBanner('BONKED!', getPlayerName(ev.attackerId), 'orange', 900);
      } else if (ev.attackerId === myPlayerId) {
        hud.showBanner('BONK!', getPlayerName(ev.victimId), 'gold', 850);
      }
      break;
    }

    case 'dive_whiff': {
      audio.play('dive_whiff');
      if (ev.playerId === myPlayerId) {
        scene.triggerShake(0.2);
        hud.showBanner('WHIFF!', '', 'orange', 750);
      }
      break;
    }

    case 'bowling_strike': {
      audio.play('bowling_strike');
      scene.triggerHitStop(60);
      scene.triggerShake(0.65);
      hud.showBanner('STRIKE!', 'HUMAN BOWLING!', 'gold', 1500);
      break;
    }

    case 'post_hit': {
      audio.play('post_hit');
      scene.triggerShake(0.32);
      hud.showBanner('CLANG!!', '', 'gold', 650);
      break;
    }

    case 'goal_scored': {
      if (Array.isArray(ev.score)) {
        lastKnownScore = [ev.score[0] ?? 0, ev.score[1] ?? 0];
      }
      const scorerName = getPlayerName(ev.scorerId);
      const tColor = getTeamColorHex(ev.team);

      if (!ev.isOwnGoal && (ev.isBanger || ev.isMega)) {
        audio.play('banger_goal');
        const halfLen = currentRoomState?.config?.pitch?.halfLength || 24;
        const defaultGx = ev.team === 0 ? halfLen : (ev.team === 1 ? -halfLen : 0);
        const gx = Number.isFinite(ev.x) && Math.abs(ev.x) > 1 ? ev.x : defaultGx;
        const gz = Number.isFinite(ev.z) ? ev.z : 0;
        scene.triggerBangerGoal(gx, gz, tColor);
        hud.triggerScreenFlash('banger');
        const tag = ev.bangerTag || (ev.isMega ? 'MEGA GOAL' : 'BANGER');
        const headline = ev.bannerText || (ev.isMega ? 'MEGA BANGER!!' : 'WHAT A BANGER!!');
        let sub = '';
        if (Number.isFinite(ev.shotDist) && ev.shotDist >= 6) {
          const distStr = `${Math.round(ev.shotDist)}m`;
          sub = scorerName ? `${scorerName} • ${distStr} ${tag}` : `${distStr} ${tag}`;
        } else {
          sub = scorerName ? `${scorerName} • ${tag}` : tag;
        }
        hud.showBanner(headline, sub, 'banger', 2700);
      } else {
        audio.play('goal_scored');
        scene.triggerShake(0.85);
        scene.triggerGoalFlash(tColor, Number.isFinite(ev.x) ? ev.x : null);
        const tone = ev.isOwnGoal ? 'orange' : (ev.team === 0 ? 'red' : 'blue');
        const fallbackText = ev.isOwnGoal ? 'OWN GOAL?!' : 'BOOMSHAKALAKA!';
        const sub = scorerName
          ? (ev.isOwnGoal ? `${scorerName} (OWN GOAL)` : scorerName)
          : (ev.isOwnGoal ? 'OOPS!' : '');
        hud.showBanner(ev.bannerText || fallbackText, sub, tone, 2300);
      }
      break;
    }

    case 'late_hit': {
      audio.play('late_hit');
      scene.triggerHitStop(60);
      scene.triggerShake(0.55);
      const atkName = getPlayerName(ev.attackerId);
      const vicName = getPlayerName(ev.victimId);
      const label = ev.bannerText || (Math.random() < 0.5 ? 'LATE HIT!' : 'UNNECESSARY ROUGHNESS!');
      const sub = atkName && vicName ? `${atkName} → ${vicName}` : '';
      hud.showBanner(label, sub, 'orange', 1600);
      break;
    }

    case 'goalie_blasted': {
      audio.play('goalie_blasted');
      scene.triggerHitStop(70);
      scene.triggerShake(0.65);
      hud.showBanner('KEEPER CRUSHED!', getPlayerName(ev.attackerId), 'orange', 1400);
      break;
    }

    case 'keeper_revenge': {
      audio.play('keeper_revenge');
      scene.triggerHitStop(65);
      scene.triggerShake(0.7);
      hud.showBanner('KEEPER SAYS NO!', getPlayerName(ev.victimId), 'red', 1600);
      break;
    }

    case 'on_fire': {
      audio.play('on_fire');
      scene.triggerShake(0.4);
      hud.showBanner("HE'S ON FIRE!", getPlayerName(ev.playerId), 'fire', 1800);
      break;
    }

    case 'mega_shot': {
      audio.play('mega_shot');
      const ballPos = entities.getBallPosition();
      const hasCoords = Number.isFinite(ev.x) && Number.isFinite(ev.z) && (ev.x !== 0 || ev.z !== 0);
      const zx = hasCoords ? ev.x : (ballPos?.x ?? 0);
      const zz = hasCoords ? ev.z : (ballPos?.z ?? 0);
      scene.triggerMegaZoom(zx, zz, 0.3);
      scene.triggerShake(0.7);
      hud.triggerScreenFlash('mega');
      hud.showBanner('MEGA SHOT!', getPlayerName(ev.playerId), 'fire', 1400);
      break;
    }

    case 'taunt': {
      audio.play('taunt');
      if (ev.isStomp) {
        scene.triggerShake(0.35);
        if (ev.playerId === myPlayerId || ev.victimId === myPlayerId) {
          hud.showBanner(ev.phrase || 'STAY DOWN!', getPlayerName(ev.playerId), 'gold', 1000);
        }
      }
      break;
    }

    case 'match_end': {
      audio.play('whistle');
      if (Array.isArray(ev.score)) {
        lastKnownScore = [ev.score[0] ?? 0, ev.score[1] ?? 0];
      }
      hud.showPostMatch(ev, lastKnownScore, currentRoomState);
      break;
    }

    case 'boss_mode': {
      audio.play('boss_mode');
      scene.triggerShake(0.55);
      const bossName = getPlayerName(ev.playerId);
      hud.showBanner('BOSS MODE!', bossName ? `${bossName} VS ALL` : '2V1 SHOWDOWN', 'gold', 2200);
      break;
    }

    case 'perfect_shot': {
      audio.play('perfect_shot');
      scene.triggerHitStop(35);
      scene.triggerShake(0.32);
      const banner = ev.bannerText || greenBannerForShot(ev.shotType);
      hud.showBanner(banner, getPlayerName(ev.playerId), 'green', 1100);
      if (ev.playerId === myPlayerId || (!ev.playerId && performance.now() - lastLocalShotReleaseMs < 450)) {
        hud.notifyShotFeedback('green', ev.shotType || 'power', banner);
      }
      break;
    }

    case 'goalie_save': {
      audio.play('goalie_save');
      scene.triggerShake(0.36);
      const teamLabel = ev.team === 0 ? 'RED KEEPER' : (ev.team === 1 ? 'BLUE KEEPER' : '');
      hud.showBanner(ev.bannerText || 'SAVED!', teamLabel, 'cyan', 1000);
      break;
    }

    case 'shot_blunder': {
      const blunderType = ev.blunderType || 'whiff';
      audio.play(`blunder_${blunderType}`);
      const fallbackBanner =
        blunderType === 'shank' ? 'ROW Z!!' : (blunderType === 'trickle' ? 'SCUFFED IT!!' : 'SWING & A MISS!!');
      const banner = ev.bannerText || fallbackBanner;
      const shortBadge =
        blunderType === 'shank' ? 'SHANK!' : (blunderType === 'trickle' ? 'SCUFFED!' : 'WHIFF!');
      const isLocalBlunder = ev.playerId === myPlayerId || (!ev.playerId && performance.now() - lastLocalShotReleaseMs < 450);
      if (isLocalBlunder) {
        hud.notifyShotFeedback('blunder', shortBadge);
        scene.triggerShake(0.28);
      }
      hud.showBanner(banner, getPlayerName(ev.playerId), 'blunder', 1200);
      break;
    }

    case 'kick': {
      const shotType = ev.shotType || 'power';
      const quality = ev.quality || '';
      if (shotType === 'curler') {
        audio.play('shot_curler');
      } else if (shotType === 'trivela') {
        audio.play('shot_trivela');
      } else if (shotType === 'chip') {
        audio.play('shot_chip');
      } else if (quality === 'late') {
        audio.play('shot_late');
      } else {
        audio.play('kick');
      }
      scene.triggerShake(quality === 'green' ? 0.28 : 0.15);
      const isLocalKick = ev.playerId === myPlayerId || (!ev.playerId && performance.now() - lastLocalShotReleaseMs < 450);
      if (isLocalKick) {
        if (quality === 'green') {
          hud.notifyShotFeedback('green', shotType, greenBannerForShot(shotType));
        } else if (quality === 'late') {
          hud.notifyShotFeedback('blunder', 'LATE!');
        } else if (quality === 'early' || quality === 'late_yellow') {
          hud.notifyShotFeedback('yellow', quality === 'late_yellow' ? 'SLIGHT LATE' : 'YELLOW');
        }
      }
      break;
    }

    case 'pass': {
      audio.play('pass');
      break;
    }

    case 'juke': {
      audio.play('juke');
      break;
    }

    case 'ankle_breaker': {
      audio.play('ankle_breaker');
      scene.triggerHitStop(55);
      scene.triggerShake(0.5);
      const atkName = getPlayerName(ev.attackerId);
      const vicName = getPlayerName(ev.victimId);
      const sub = atkName && vicName ? `${atkName} → ${vicName}` : (vicName || atkName);
      hud.showBanner(ev.bannerText || 'ANKLES BROKEN!', sub, 'gold', 1500);
      break;
    }

    case 'rainbow_flick': {
      audio.play('rainbow_flick');
      if (ev.playerId === myPlayerId) {
        hud.showBanner(ev.bannerText || 'RAINBOW FLICK!', '', 'cyan', 950);
      }
      break;
    }

    case 'slide_tackle': {
      audio.play('slide_tackle');
      break;
    }

    case 'clutch_block': {
      audio.play('clutch_block');
      scene.triggerHitStop(55);
      scene.triggerShake(0.45);
      hud.showBanner(ev.bannerText || 'CLUTCH BLOCK!', getPlayerName(ev.playerId), 'cyan', 1300);
      break;
    }

    case 'intercept': {
      audio.play('intercept');
      scene.triggerShake(0.3);
      hud.showBanner(ev.bannerText || 'READ LIKE A BOOK!', getPlayerName(ev.playerId), 'cyan', 1200);
      break;
    }

    case 'countdown': {
      if (ev.countdown > 0) {
        audio.play('countdown_beep');
        hud.showCountdown(String(ev.countdown), false);
      } else {
        audio.play('countdown_go');
        hud.showCountdown('GO!', true);
      }
      break;
    }

    default:
      break;
  }
}

async function bootAuthAndConnect() {
  let authEnabled = false;
  let authenticated = true;

  try {
    const res = await fetch('/api/auth/status', { credentials: 'same-origin' });
    if (res.ok) {
      const data = await res.json();
      authEnabled = Boolean(data.authEnabled);
      authenticated = Boolean(data.authenticated);
    }
  } catch {
    // Allow local dev without auth status endpoint
    authEnabled = false;
    authenticated = true;
  }

  if (authEnabled && !authenticated) {
    hud.showAuth();
  } else {
    hud.hideAuth();
    hud.showJoin();
    net.connect();
  }
}

// Main render + fixed 30 Hz input loop
let lastFrameMs = performance.now();
let inputAccum = 0;
let fpsFrames = 0;
let fpsElapsedMs = 0;

function tick(nowMs) {
  requestAnimationFrame(tick);

  const rawDt = (nowMs - lastFrameMs) / 1000;
  lastFrameMs = nowMs;
  const frameDt = Math.min(0.05, Math.max(0, rawDt));

  // Fixed 30 Hz input sending when joined
  if (hasJoinedRoom && myPlayerId) {
    inputAccum += frameDt;
    let steps = 0;
    while (inputAccum >= INPUT_STEP_SEC && steps < MAX_INPUT_STEPS_PER_FRAME) {
      inputAccum -= INPUT_STEP_SEC;
      steps++;
      const frame = input.sampleAndConsume(INPUT_STEP_SEC);
      net.sendInput(frame, INPUT_STEP_SEC);
    }
    if (inputAccum > INPUT_STEP_SEC * MAX_INPUT_STEPS_PER_FRAME) {
      inputAccum = 0;
    }
  } else {
    inputAccum = 0;
  }

  // Interpolate latest snapshot stream
  const interpState = net.getInterpolatedState(nowMs, currentRoomState?.config || null);
  if (interpState && Array.isArray(interpState.score)) {
    lastKnownScore = [interpState.score[0] ?? 0, interpState.score[1] ?? 0];
  }

  // Compute camera focus targets from live entity state
  const localPos = myPlayerId
    ? (entities.getPlayerPosition(myPlayerId) ||
       (() => {
         const p = interpState?.players?.find((pl) => pl.id === myPlayerId);
         return p ? { x: p.x, z: p.z } : null;
       })())
    : null;
  const ballPos = interpState?.ball
    ? { x: interpState.ball.x, y: interpState.ball.y, z: interpState.ball.z }
    : entities.getBallPosition();

  // Advance scene camera/hit-stop/mega-zoom & entities
  if (wasLocalShootHeld && !input.shootHeld) {
    lastLocalShotReleaseMs = nowMs;
  }
  wasLocalShootHeld = input.shootHeld;

  const phase = currentRoomState?.phase || 'WARMUP';
  const simDt = scene.update(frameDt, ballPos, localPos);
  if (interpState) {
    entities.setLocalChargePreview({
      shootHeld: input.shootHeld,
      chargeTime: input.chargeTime,
      shotType: input.activeShotType,
      aimZ: input.aimZ,
      config: currentRoomState?.config || null,
    });
    entities.update(simDt, interpState, myPlayerId, phase);
    hud.updateSnapshot(
      interpState,
      myPlayerId,
      input.shootHeld,
      input.chargeTime,
      currentRoomState?.config || null,
      input.activeShotType,
      input.aimZ
    );
  }

  scene.render();

  // Refresh FPS & Draw Calls twice per second
  fpsFrames++;
  fpsElapsedMs += Math.max(0, rawDt * 1000);
  if (fpsElapsedMs >= STATS_REFRESH_MS) {
    const fps = Math.round((fpsFrames * 1000) / fpsElapsedMs);
    const drawCalls = typeof scene.getDrawCalls === 'function' ? scene.getDrawCalls() : 0;
    hud.updateStats(fps, drawCalls);
    fpsFrames = 0;
    fpsElapsedMs = 0;
  }
}

bootAuthAndConnect();
requestAnimationFrame(tick);
