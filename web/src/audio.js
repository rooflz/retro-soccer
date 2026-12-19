// Web Audio SFX engine for CAGE JAM.
// Loads optional custom .mp3 overrides from /sfx/sounds.json and seamlessly
// falls back to procedural arcade Web Audio synthesis with a strict voice cap
// to prevent audio crackling on low-spec Chromebooks.

const DEFAULT_EVENTS = {
  shove_hit: {
    volume: 0.85,
    synth: { type: 'bonk', freq: 210, endFreq: 85, duration: 0.16, gain: 0.55 },
  },
  dive_whiff: {
    volume: 0.8,
    synth: { type: 'slide_whistle', freq: 680, endFreq: 140, duration: 0.38, gain: 0.4 },
  },
  bowling_strike: {
    volume: 0.9,
    synth: { type: 'strike', freq: 880, endFreq: 220, duration: 0.34, gain: 0.55 },
  },
  goal_scored: {
    volume: 0.95,
    synth: { type: 'airhorn', freq: 370, endFreq: 365, duration: 0.9, gain: 0.5 },
  },
  late_hit: {
    volume: 0.85,
    synth: { type: 'whistle', freq: 2650, endFreq: 2950, duration: 0.42, gain: 0.38 },
  },
  goalie_blasted: {
    volume: 0.9,
    synth: { type: 'crash', freq: 150, endFreq: 45, duration: 0.45, gain: 0.6 },
  },
  keeper_revenge: {
    volume: 0.95,
    synth: { type: 'revenge', freq: 120, endFreq: 52, duration: 0.5, gain: 0.65 },
  },
  on_fire: {
    volume: 0.9,
    synth: { type: 'ignite', freq: 280, endFreq: 920, duration: 0.55, gain: 0.45 },
  },
  mega_shot: {
    volume: 1.0,
    synth: { type: 'thunder', freq: 110, endFreq: 32, duration: 0.65, gain: 0.7 },
  },
  taunt: {
    volume: 0.8,
    synth: { type: 'horn', freq: 520, endFreq: 660, duration: 0.28, gain: 0.42 },
  },
  kick: {
    volume: 0.75,
    synth: { type: 'thump', freq: 180, endFreq: 60, duration: 0.11, gain: 0.45 },
  },
  pass: {
    volume: 0.65,
    synth: { type: 'thump', freq: 260, endFreq: 110, duration: 0.08, gain: 0.32 },
  },
  bounce: {
    volume: 0.55,
    synth: { type: 'bounce', freq: 320, endFreq: 180, duration: 0.07, gain: 0.25 },
  },
  whistle: {
    volume: 0.75,
    synth: { type: 'whistle', freq: 2800, endFreq: 2700, duration: 0.32, gain: 0.32 },
  },
  countdown_beep: {
    volume: 0.7,
    synth: { type: 'beep', freq: 523.25, endFreq: 523.25, duration: 0.14, gain: 0.35 },
  },
  countdown_go: {
    volume: 0.85,
    synth: { type: 'beep', freq: 1046.5, endFreq: 1046.5, duration: 0.28, gain: 0.45 },
  },
  boss_mode: {
    volume: 0.95,
    synth: { type: 'fanfare', freq: 220, endFreq: 440, duration: 0.7, gain: 0.5 },
  },
  perfect_shot: {
    volume: 0.95,
    synth: { type: 'green_chime', freq: 1046.5, endFreq: 2093.0, duration: 0.62, gain: 0.58 },
  },
  shot_curler: {
    volume: 0.85,
    synth: { type: 'curler_whip', freq: 240, endFreq: 92, duration: 0.24, gain: 0.52 },
  },
  shot_trivela: {
    volume: 0.88,
    synth: { type: 'trivela_whip', freq: 420, endFreq: 1480, duration: 0.25, gain: 0.54 },
  },
  shot_chip: {
    volume: 0.82,
    synth: { type: 'chip_pop', freq: 250, endFreq: 620, duration: 0.18, gain: 0.46 },
  },
  shot_late: {
    volume: 0.75,
    synth: { type: 'late_thud', freq: 135, endFreq: 58, duration: 0.16, gain: 0.48 },
  },
  goalie_save: {
    volume: 0.9,
    synth: { type: 'glove_save', freq: 195, endFreq: 68, duration: 0.22, gain: 0.6 },
  },
  banger_goal: {
    volume: 1.0,
    synth: { type: 'banger', freq: 261.63, endFreq: 523.25, duration: 1.15, gain: 0.72 },
  },
  post_hit: {
    volume: 0.92,
    synth: { type: 'post_clang', freq: 620, endFreq: 1340, duration: 0.48, gain: 0.68 },
  },
  juke: {
    volume: 0.82,
    synth: { type: 'whoosh', freq: 1950, endFreq: 2650, duration: 0.16, gain: 0.46 },
  },
  ankle_breaker: {
    volume: 0.96,
    synth: { type: 'crowd_ooh', freq: 420, endFreq: 290, duration: 0.72, gain: 0.65 },
  },
  rainbow_flick: {
    volume: 0.88,
    synth: { type: 'rainbow', freq: 523.25, endFreq: 1567.98, duration: 0.42, gain: 0.48 },
  },
  slide_tackle: {
    volume: 0.85,
    synth: { type: 'turf_slide', freq: 1400, endFreq: 420, duration: 0.34, gain: 0.52 },
  },
  clutch_block: {
    volume: 0.92,
    synth: { type: 'block', freq: 180, endFreq: 55, duration: 0.34, gain: 0.62 },
  },
  intercept: {
    volume: 0.85,
    synth: { type: 'intercept', freq: 360, endFreq: 1320, duration: 0.18, gain: 0.48 },
  },
  blunder_whiff: {
    volume: 0.9,
    synth: { type: 'blunder_whiff', freq: 780, endFreq: 145, duration: 0.56, gain: 0.62 },
  },
  blunder_shank: {
    volume: 0.9,
    synth: { type: 'blunder_shank', freq: 280, endFreq: 520, duration: 0.66, gain: 0.6 },
  },
  blunder_trickle: {
    volume: 0.85,
    synth: { type: 'blunder_trickle', freq: 240, endFreq: 95, duration: 0.34, gain: 0.52 },
  },
  ragdoll: {
    volume: 0.88,
    synth: { type: 'ragdoll_flop', freq: 175, endFreq: 52, duration: 0.34, gain: 0.56 },
  },
  jump: {
    volume: 0.78,
    synth: { type: 'jump_hop', freq: 240, endFreq: 560, duration: 0.17, gain: 0.44 },
  },
  header: {
    volume: 0.88,
    synth: { type: 'header_thump', freq: 290, endFreq: 95, duration: 0.14, gain: 0.58 },
  },
};

function clampFreq(hz, sampleRate) {
  const maxHz = Math.max(4000, (sampleRate || 48000) * 0.42);
  if (!Number.isFinite(hz) || hz < 20) return 20;
  return Math.min(hz, maxHz);
}

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.muted = false;
    this.pitchScale = 1.0;
    this.maxVoices = 10;
    this.activeVoices = 0;
    this.manifest = null;
    this.buffers = new Map();
    this.loadStarted = false;
    this.noiseBuffer = null;
    this.pinkNoiseBuffer = null;
    this._lastPlayMs = new Map();
  }

  unlock() {
    try {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.muted ? 0 : 0.72;
        this.masterGain.connect(this.ctx.destination);
        this.noiseBuffer = this._createNoiseBuffer(this.ctx);
        this.pinkNoiseBuffer = this._createPinkNoiseBuffer(this.ctx);
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      if (!this.loadStarted) {
        this.loadStarted = true;
        this._loadManifest().catch(() => {});
      }
    } catch {
      // Safe no-op if Web Audio is blocked or unavailable.
    }
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.masterGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(this.muted ? 0 : 0.72, now);
    }
  }

  isMuted() {
    return this.muted;
  }

  setPitchScale(scale) {
    if (Number.isFinite(scale) && scale > 0) {
      this.pitchScale = Math.max(0.4, Math.min(2.5, scale));
    } else {
      this.pitchScale = 1.0;
    }
  }

  play(eventName, opts = {}) {
    if (this.muted || !this.ctx || !this.masterGain) return;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    // Light anti-spam gate for high-frequency bounce pops so wall slides never choke voices.
    if (eventName === 'bounce') {
      const nowMs = performance.now();
      const prev = this._lastPlayMs.get(eventName) || 0;
      if (nowMs - prev < 55) return;
      this._lastPlayMs.set(eventName, nowMs);
    }

    const isPriority = eventName === 'banger_goal' || eventName === 'goal_scored' || eventName === 'post_hit';
    if (this.activeVoices >= (isPriority ? this.maxVoices + 2 : this.maxVoices)) return;

    const manifestEntry = this.manifest && this.manifest.events ? this.manifest.events[eventName] : null;
    const entry = manifestEntry || DEFAULT_EVENTS[eventName] || null;
    const optVol = Number.isFinite(opts.volume) ? opts.volume : 1.0;
    const optPitch = Number.isFinite(opts.pitch) && opts.pitch > 0 ? opts.pitch : 1.0;
    const pitch = Math.max(0.35, Math.min(2.8, this.pitchScale * optPitch));

    const customBuffer = this.buffers.get(eventName);
    if (customBuffer) {
      const volume = Math.max(0, Math.min(1.5, ((entry && entry.volume) || 0.85) * optVol));
      this._playBuffer(customBuffer, volume, pitch);
      return;
    }

    const synth = (entry && entry.synth) || DEFAULT_EVENTS.kick.synth;
    const synthGain = Math.max(0.02, Math.min(1.0, (synth.gain || 0.45) * optVol));
    this._playSynth(synth, synthGain, pitch);
  }

  async _loadManifest() {
    let data = null;
    try {
      const res = await fetch('/sfx/sounds.json', { cache: 'no-cache' });
      if (!res.ok) return;
      data = await res.json();
    } catch {
      return;
    }
    if (!data || !data.events || typeof data.events !== 'object') return;
    this.manifest = data;

    const ctx = this.ctx;
    if (!ctx) return;

    const entries = Object.entries(data.events);
    await Promise.all(
      entries.map(async ([eventName, cfg]) => {
        if (!cfg || !cfg.file || typeof cfg.file !== 'string') return;
        const safeFile = cfg.file.replace(/^\/+/, '');
        try {
          const res = await fetch(`/sfx/${safeFile}`, { cache: 'force-cache' });
          if (!res.ok) return;
          const arrayBuf = await res.arrayBuffer();
          if (!arrayBuf || arrayBuf.byteLength === 0) return;
          const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
          if (decoded) {
            this.buffers.set(eventName, decoded);
          }
        } catch {
          // Missing or undecodable optional override: silently keep synth fallback.
        }
      })
    );
  }

  _createNoiseBuffer(ctx) {
    const length = Math.floor(ctx.sampleRate * 1.0);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  _createPinkNoiseBuffer(ctx) {
    // 1.3s warm pink-ish noise buffer (Paul Kellet's filter) for realistic stadium crowd roar.
    const length = Math.floor(ctx.sampleRate * 1.3);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11));
      b6 = white * 0.115926;
    }
    return buffer;
  }

  _acquireVoice(releaseAfterSec) {
    this.activeVoices++;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    };
    const ms = Math.max(50, Math.ceil(releaseAfterSec * 1000) + 80);
    setTimeout(release, ms);
    return release;
  }

  _playBuffer(buffer, volume, pitch) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.setValueAtTime(pitch, ctx.currentTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, ctx.currentTime);

    src.connect(gain);
    gain.connect(this.masterGain);

    const release = this._acquireVoice(buffer.duration / Math.max(0.25, pitch));
    src.onended = release;
    src.start(ctx.currentTime);
  }

  _playNoise(now, duration, gainVal, filterType, startFreq, endFreq, q = 1.0, dest = this.masterGain, buffer = this.noiseBuffer, startOffset = null) {
    if (!buffer) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.setValueAtTime(q, now);
    filter.frequency.setValueAtTime(clampFreq(startFreq, ctx.sampleRate), now);
    if (endFreq && endFreq !== startFreq) {
      filter.frequency.exponentialRampToValueAtTime(
        clampFreq(endFreq, ctx.sampleRate),
        now + Math.max(0.02, duration)
      );
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(Math.max(0.001, gainVal), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + Math.max(0.02, duration));

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest || this.masterGain);
    const offset = startOffset !== null ? startOffset : Math.random() * 0.4;
    src.start(now, offset);
    src.stop(now + duration + 0.02);
  }

  _playOsc(type, now, duration, startFreq, endFreq, gainVal, attack = 0.006, expFreq = true, dest = this.masterGain) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    osc.type = type;
    const f0 = clampFreq(startFreq, ctx.sampleRate);
    const f1 = clampFreq(endFreq, ctx.sampleRate);
    osc.frequency.setValueAtTime(f0, now);
    if (f1 !== f0) {
      if (expFreq && f0 > 0 && f1 > 0) {
        osc.frequency.exponentialRampToValueAtTime(f1, now + Math.max(0.02, duration));
      } else {
        osc.frequency.linearRampToValueAtTime(f1, now + Math.max(0.02, duration));
      }
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(Math.max(0.002, gainVal), now + attack);
    gain.gain.exponentialRampToValueAtTime(0.001, now + Math.max(attack + 0.01, duration));

    osc.connect(gain);
    gain.connect(dest || this.masterGain);
    osc.start(now);
    osc.stop(now + duration + 0.02);
    return osc;
  }

  _playSynth(synth, gainVal, pitch) {
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const type = synth.type || 'thump';
    const dur = Math.max(0.04, synth.duration || 0.2);
    const f0 = (synth.freq || 220) * pitch;
    const f1 = (synth.endFreq || synth.freq || 110) * pitch;
    const release = this._acquireVoice(dur + 0.12);

    let primaryOsc = null;

    switch (type) {
      case 'bonk': {
        primaryOsc = this._playOsc('triangle', now, dur, f0, f1, gainVal, 0.004);
        this._playOsc('sine', now, dur * 0.7, f0 * 2.1, f1 * 1.4, gainVal * 0.45, 0.003);
        this._playNoise(now, 0.035, gainVal * 0.35, 'bandpass', 1400 * pitch, 650 * pitch, 2.2);
        break;
      }
      case 'slide_whistle': {
        const whistleDur = dur * 0.78;
        primaryOsc = this._playOsc('sine', now, whistleDur, f0, f1, gainVal * 0.75, 0.015);
        // Subtle wobble vibrato for cartoon comedic slide.
        const lfo = ctx.createOscillator();
        const lfoGain = ctx.createGain();
        lfo.frequency.setValueAtTime(14, now);
        lfoGain.gain.setValueAtTime(18 * pitch, now);
        lfo.connect(lfoGain);
        lfoGain.connect(primaryOsc.frequency);
        lfo.start(now);
        lfo.stop(now + whistleDur + 0.02);
        // Belly-flop turf thud at the end of the slide.
        const thudAt = now + dur * 0.68;
        this._playOsc('sine', thudAt, 0.12, 120 * pitch, 42 * pitch, gainVal * 0.9, 0.005);
        this._playNoise(thudAt, 0.09, gainVal * 0.4, 'lowpass', 700, 180, 0.9);
        break;
      }
      case 'strike': {
        // Bowling pin scatter cluster.
        const mults = [1.0, 1.33, 1.72, 0.79];
        mults.forEach((m, i) => {
          const t = now + i * 0.032;
          const osc = this._playOsc(
            i % 2 === 0 ? 'triangle' : 'square',
            t,
            dur * (0.45 + i * 0.08),
            f0 * m,
            f1 * m * 0.85,
            gainVal * (0.45 - i * 0.06),
            0.003
          );
          if (i === mults.length - 1) primaryOsc = osc;
        });
        this._playNoise(now, dur * 0.8, gainVal * 0.55, 'highpass', 1800, 900, 0.8);
        break;
      }
      case 'airhorn': {
        // Classic multi-detuned stadium/MLG airhorn double-blast.
        const ratios = [1.0, 1.008, 0.992, 1.498];
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(clampFreq(2400 * pitch, ctx.sampleRate), now);
        filter.Q.setValueAtTime(2.5, now);

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.001, now);
        // Quick jab then long stadium blast.
        env.gain.linearRampToValueAtTime(gainVal * 0.42, now + 0.015);
        env.gain.setValueAtTime(gainVal * 0.38, now + 0.12);
        env.gain.linearRampToValueAtTime(0.02, now + 0.15);
        env.gain.linearRampToValueAtTime(gainVal * 0.5, now + 0.18);
        env.gain.setValueAtTime(gainVal * 0.45, now + dur * 0.78);
        env.gain.exponentialRampToValueAtTime(0.001, now + dur);

        filter.connect(env);
        env.connect(this.masterGain);

        ratios.forEach((r, idx) => {
          const osc = ctx.createOscillator();
          osc.type = 'sawtooth';
          const sFreq = clampFreq(f0 * r, ctx.sampleRate);
          const eFreq = clampFreq(f1 * r, ctx.sampleRate);
          osc.frequency.setValueAtTime(sFreq, now);
          osc.frequency.linearRampToValueAtTime(eFreq, now + dur);
          osc.connect(filter);
          osc.start(now);
          osc.stop(now + dur + 0.03);
          if (idx === 0) primaryOsc = osc;
        });
        break;
      }
      case 'whistle': {
        // Pea referee whistle via rapid FM trill.
        primaryOsc = ctx.createOscillator();
        primaryOsc.type = 'sine';
        const sFreq = clampFreq(f0, ctx.sampleRate);
        const eFreq = clampFreq(f1, ctx.sampleRate);
        primaryOsc.frequency.setValueAtTime(sFreq, now);
        primaryOsc.frequency.linearRampToValueAtTime(eFreq, now + dur * 0.35);
        primaryOsc.frequency.linearRampToValueAtTime(sFreq * 0.96, now + dur);

        const pea = ctx.createOscillator();
        const peaGain = ctx.createGain();
        pea.type = 'triangle';
        pea.frequency.setValueAtTime(34, now);
        peaGain.gain.setValueAtTime(Math.min(260, 175 * pitch), now);
        pea.connect(peaGain);
        peaGain.connect(primaryOsc.frequency);

        const env = ctx.createGain();
        env.gain.setValueAtTime(0.001, now);
        env.gain.linearRampToValueAtTime(gainVal * 0.85, now + 0.015);
        env.gain.setValueAtTime(gainVal * 0.78, now + dur * 0.82);
        env.gain.exponentialRampToValueAtTime(0.001, now + dur);

        primaryOsc.connect(env);
        env.connect(this.masterGain);
        primaryOsc.start(now);
        pea.start(now);
        primaryOsc.stop(now + dur + 0.02);
        pea.stop(now + dur + 0.02);
        this._playNoise(now, dur * 0.9, gainVal * 0.16, 'bandpass', f0, f1, 4.0);
        break;
      }
      case 'crash': {
        primaryOsc = this._playOsc('sine', now, dur, f0, f1, gainVal * 0.95, 0.004);
        this._playOsc('square', now, dur * 0.45, f0 * 1.9, f1 * 0.9, gainVal * 0.32, 0.004);
        this._playNoise(now, dur, gainVal * 0.65, 'lowpass', 2600, 260, 1.2);
        break;
      }
      case 'revenge': {
        // Heavy boss boom + menacing detuned brass stab.
        primaryOsc = this._playOsc('sine', now, dur, f0, f1, gainVal, 0.004);
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(clampFreq(1300 * pitch, ctx.sampleRate), now);
        filter.frequency.exponentialRampToValueAtTime(clampFreq(240 * pitch, ctx.sampleRate), now + dur);
        filter.Q.setValueAtTime(3.2, now);
        const brassEnv = ctx.createGain();
        brassEnv.gain.setValueAtTime(0.001, now);
        brassEnv.gain.linearRampToValueAtTime(gainVal * 0.5, now + 0.02);
        brassEnv.gain.exponentialRampToValueAtTime(0.001, now + dur);
        filter.connect(brassEnv);
        brassEnv.connect(this.masterGain);

        [0.99, 1.01, 1.5].forEach((r) => {
          const osc = ctx.createOscillator();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(clampFreq(f0 * r, ctx.sampleRate), now);
          osc.frequency.exponentialRampToValueAtTime(clampFreq(f1 * r, ctx.sampleRate), now + dur);
          osc.connect(filter);
          osc.start(now);
          osc.stop(now + dur + 0.02);
        });
        this._playNoise(now, dur * 0.55, gainVal * 0.38, 'lowpass', 1800, 320, 1.0);
        break;
      }
      case 'ignite': {
        // Rising flame swoosh + bright ignition chord.
        this._playNoise(now, dur, gainVal * 0.62, 'bandpass', 420 * pitch, 3600 * pitch, 1.6);
        primaryOsc = this._playOsc('sawtooth', now, dur * 0.85, f0, f1, gainVal * 0.34, 0.04);
        this._playOsc('triangle', now + 0.06, dur * 0.8, f0 * 1.25, f1 * 1.25, gainVal * 0.32, 0.04);
        this._playOsc('triangle', now + 0.12, dur * 0.72, f0 * 1.5, f1 * 1.5, gainVal * 0.28, 0.04);
        break;
      }
      case 'thunder': {
        // MEGA SHOT cracking thunder + deep sub impact.
        this._playNoise(now, dur * 0.95, gainVal * 0.8, 'lowpass', 4800, 190, 0.8);
        this._playNoise(now, 0.14, gainVal * 0.65, 'highpass', 1900, 800, 0.7);
        primaryOsc = this._playOsc('sine', now, dur, f0, f1, gainVal * 1.0, 0.004);
        this._playOsc('sawtooth', now, dur * 0.32, f0 * 2.0, f1 * 0.8, gainVal * 0.35, 0.004);
        break;
      }
      case 'horn': {
        // Playful 2-note comic taunt horn.
        const mid = now + dur * 0.44;
        this._playOsc('sawtooth', now, dur * 0.4, f0, f0 * 1.03, gainVal * 0.45, 0.01);
        primaryOsc = this._playOsc('sawtooth', mid, dur * 0.56, f1, f1 * 0.98, gainVal * 0.48, 0.01);
        this._playOsc('square', now, dur * 0.4, f0 * 0.5, f0 * 0.5, gainVal * 0.2, 0.01);
        this._playOsc('square', mid, dur * 0.56, f1 * 0.5, f1 * 0.5, gainVal * 0.2, 0.01);
        break;
      }
      case 'bounce': {
        primaryOsc = this._playOsc('triangle', now, dur, f0, f1, gainVal * 0.9, 0.003);
        break;
      }
      case 'beep': {
        primaryOsc = this._playOsc('square', now, dur, f0, f1, gainVal * 0.48, 0.005);
        this._playOsc('sine', now, dur, f0, f1, gainVal * 0.52, 0.005);
        break;
      }
      case 'fanfare': {
        // 3-note Boss Mode brass fanfare.
        const notes = [1.0, 1.25, 1.5, 2.0];
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(clampFreq(2200 * pitch, ctx.sampleRate), now);
        filter.Q.setValueAtTime(1.6, now);
        filter.connect(this.masterGain);

        notes.forEach((ratio, idx) => {
          const start = now + idx * 0.13;
          const nd = idx === notes.length - 1 ? dur - idx * 0.13 + 0.12 : 0.14;
          const noteGain = ctx.createGain();
          noteGain.gain.setValueAtTime(0.001, start);
          noteGain.gain.linearRampToValueAtTime(gainVal * 0.42, start + 0.014);
          noteGain.gain.exponentialRampToValueAtTime(0.001, start + nd);
          noteGain.connect(filter);

          const osc = ctx.createOscillator();
          osc.type = 'sawtooth';
          const nFreq = clampFreq(f0 * ratio, ctx.sampleRate);
          osc.frequency.setValueAtTime(nFreq, start);
          osc.connect(noteGain);
          osc.start(start);
          osc.stop(start + nd + 0.02);
          if (idx === notes.length - 1) primaryOsc = osc;
        });
        break;
      }
      case 'green_chime': {
        // Iconic NBA 2K-style glassy neon-green major-9th harmonic bell splash!
        const chimeMults = [1.0, 1.25, 1.5, 1.875, 2.25];
        // Tiny crisp crystalline attack snap
        this._playNoise(now, 0.045, gainVal * 0.34, 'bandpass', 5200 * pitch, 2800 * pitch, 2.4);
        chimeMults.forEach((m, idx) => {
          const start = now + idx * 0.022;
          const nd = Math.max(0.28, dur - idx * 0.04);
          const vol = gainVal * (idx === 0 ? 0.5 : 0.42 - idx * 0.05);
          const osc = this._playOsc('sine', start, nd, f0 * m, f0 * m * 1.003, vol, 0.004);
          // Delicate glassy shimmer overtone
          if (idx <= 2) {
            this._playOsc('triangle', start, nd * 0.65, f0 * m * 2.0, f0 * m * 2.0, vol * 0.24, 0.003);
          }
          if (idx === chimeMults.length - 1) primaryOsc = osc;
        });
        break;
      }
      case 'curler_whip': {
        // Inside-foot hollow whip + rising airy curl swoosh
        primaryOsc = this._playOsc('sine', now, dur * 0.7, f0, f1, gainVal * 0.85, 0.003);
        this._playOsc('triangle', now + 0.01, dur * 0.85, f0 * 1.85, f0 * 2.6, gainVal * 0.28, 0.012);
        this._playNoise(now, dur, gainVal * 0.52, 'bandpass', 850 * pitch, 3400 * pitch, 2.6);
        break;
      }
      case 'trivela_whip': {
        // Sharp snapping boot-whip + late-breaking swerve whistle
        this._playNoise(now, 0.06, gainVal * 0.55, 'highpass', 1800 * pitch, 950 * pitch, 1.2);
        this._playNoise(now + 0.02, dur * 0.9, gainVal * 0.48, 'bandpass', 1200 * pitch, 4200 * pitch, 3.2);
        primaryOsc = this._playOsc('triangle', now, dur, f0, f1, gainVal * 0.44, 0.008);
        this._playOsc('sine', now, dur * 0.45, 220 * pitch, 82 * pitch, gainVal * 0.82, 0.003);
        break;
      }
      case 'chip_pop': {
        // Soft buoyant scoop boop-pop
        primaryOsc = this._playOsc('sine', now, dur, f0, f1, gainVal * 0.85, 0.005);
        this._playOsc('triangle', now + 0.01, dur * 0.7, f0 * 1.5, f1 * 1.25, gainVal * 0.34, 0.006);
        this._playNoise(now, dur * 0.65, gainVal * 0.22, 'bandpass', 950 * pitch, 2200 * pitch, 1.8);
        break;
      }
      case 'late_thud': {
        // Slightly flat, dull overcharge thud
        primaryOsc = this._playOsc('triangle', now, dur, f0, f1, gainVal * 0.85, 0.006);
        this._playOsc('sine', now, dur * 0.85, f0 * 0.93, f1 * 0.88, gainVal * 0.55, 0.006);
        this._playNoise(now, dur * 0.6, gainVal * 0.34, 'lowpass', 520 * pitch, 180 * pitch, 0.9);
        break;
      }
      case 'glove_save': {
        // Punchy leather glove-slap + firm rebound thump
        this._playNoise(now, 0.075, gainVal * 0.78, 'bandpass', 1650 * pitch, 520 * pitch, 1.3);
        primaryOsc = this._playOsc('sine', now, dur, f0, f1, gainVal * 0.92, 0.003);
        this._playOsc('square', now, 0.06, f0 * 1.4, f1 * 0.9, gainVal * 0.28, 0.003);
        break;
      }
      case 'banger': {
        // Grouped shared bus so the entire layered stadium explosion counts as 1 clean voice and never clips!
        const bus = ctx.createGain();
        bus.gain.setValueAtTime(Math.min(0.88, gainVal * 1.15), now);
        bus.connect(this.masterGain);

        // (1) Deep punchy sub-bass drop (95Hz -> 32Hz) + octave punch for small Chromebook speakers.
        primaryOsc = this._playOsc('sine', now, 0.6, 95 * pitch, 32 * pitch, 0.92, 0.004, true, bus);
        this._playOsc('triangle', now, 0.34, 190 * pitch, 64 * pitch, 0.42, 0.004, true, bus);

        // (2) Multi-detuned stadium airhorn double-blast.
        const hornFilter = ctx.createBiquadFilter();
        hornFilter.type = 'lowpass';
        hornFilter.frequency.setValueAtTime(clampFreq(2600 * pitch, ctx.sampleRate), now);
        hornFilter.Q.setValueAtTime(2.2, now);

        const hornEnv = ctx.createGain();
        hornEnv.gain.setValueAtTime(0.001, now);
        hornEnv.gain.linearRampToValueAtTime(0.32, now + 0.015);
        hornEnv.gain.setValueAtTime(0.28, now + 0.11);
        hornEnv.gain.linearRampToValueAtTime(0.02, now + 0.14);
        hornEnv.gain.linearRampToValueAtTime(0.38, now + 0.17);
        hornEnv.gain.setValueAtTime(0.32, now + 0.62);
        hornEnv.gain.exponentialRampToValueAtTime(0.001, now + 0.88);

        hornFilter.connect(hornEnv);
        hornEnv.connect(bus);

        [1.0, 1.009, 0.991, 1.498].forEach((r) => {
          const osc = ctx.createOscillator();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(clampFreq(370 * pitch * r, ctx.sampleRate), now);
          osc.frequency.linearRampToValueAtTime(clampFreq(364 * pitch * r, ctx.sampleRate), now + 0.88);
          osc.connect(hornFilter);
          osc.start(now);
          osc.stop(now + 0.9);
        });

        // (3) Bandpass-filtered pink-noise CROWD ROAR SWELL (0.9s+ envelope!).
        const roarBuf = this.pinkNoiseBuffer || this.noiseBuffer;
        if (roarBuf) {
          const roarSrc = ctx.createBufferSource();
          roarSrc.buffer = roarBuf;

          const lowCrowd = ctx.createBiquadFilter();
          lowCrowd.type = 'bandpass';
          lowCrowd.Q.setValueAtTime(0.85, now);
          lowCrowd.frequency.setValueAtTime(clampFreq(540 * pitch, ctx.sampleRate), now);
          lowCrowd.frequency.exponentialRampToValueAtTime(clampFreq(860 * pitch, ctx.sampleRate), now + 0.35);
          lowCrowd.frequency.exponentialRampToValueAtTime(clampFreq(620 * pitch, ctx.sampleRate), now + 1.05);

          const highCheer = ctx.createBiquadFilter();
          highCheer.type = 'bandpass';
          highCheer.Q.setValueAtTime(1.1, now);
          highCheer.frequency.setValueAtTime(clampFreq(1350 * pitch, ctx.sampleRate), now);
          highCheer.frequency.exponentialRampToValueAtTime(clampFreq(2350 * pitch, ctx.sampleRate), now + 0.42);
          highCheer.frequency.exponentialRampToValueAtTime(clampFreq(1500 * pitch, ctx.sampleRate), now + 1.05);

          const roarEnv = ctx.createGain();
          roarEnv.gain.setValueAtTime(0.001, now);
          roarEnv.gain.linearRampToValueAtTime(0.55, now + 0.22);
          roarEnv.gain.setValueAtTime(0.5, now + 0.56);
          roarEnv.gain.exponentialRampToValueAtTime(0.001, now + 1.08);

          const highGain = ctx.createGain();
          highGain.gain.setValueAtTime(0.55, now);

          roarSrc.connect(lowCrowd);
          roarSrc.connect(highCheer);
          lowCrowd.connect(roarEnv);
          highCheer.connect(highGain);
          highGain.connect(roarEnv);
          roarEnv.connect(bus);

          roarSrc.start(now, 0);
          roarSrc.stop(now + 1.12);
        }

        // (4) Bright triumphant 3-note brass fanfare chord (C - E - G blooming into a sustained triad).
        const brassFilter = ctx.createBiquadFilter();
        brassFilter.type = 'lowpass';
        brassFilter.frequency.setValueAtTime(clampFreq(2900 * pitch, ctx.sampleRate), now);
        brassFilter.Q.setValueAtTime(1.4, now);
        brassFilter.connect(bus);

        [1.0, 1.25, 1.5].forEach((ratio, idx) => {
          const start = now + 0.08 + idx * 0.1;
          const nd = Math.max(0.45, 0.92 - idx * 0.08);
          const nGain = ctx.createGain();
          nGain.gain.setValueAtTime(0.001, start);
          nGain.gain.linearRampToValueAtTime(0.24, start + 0.018);
          nGain.gain.setValueAtTime(0.2, start + nd * 0.55);
          nGain.gain.exponentialRampToValueAtTime(0.001, start + nd);
          nGain.connect(brassFilter);

          const osc = ctx.createOscillator();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(clampFreq(f0 * 2.0 * ratio, ctx.sampleRate), start);
          osc.connect(nGain);
          osc.start(start);
          osc.stop(start + nd + 0.03);
          if (idx === 2) {
            primaryOsc = osc;
          }
        });
        break;
      }
      case 'post_clang': {
        // Resonant iron goalpost DING-CLANG! with 3 inharmonic metallic partials + impact transient.
        const bus = ctx.createGain();
        bus.gain.setValueAtTime(Math.min(0.9, gainVal * 1.05), now);
        bus.connect(this.masterGain);

        // Crisp steel impact transient + dull hollow post thump.
        this._playNoise(now, 0.035, 0.58, 'bandpass', 3800 * pitch, 1400 * pitch, 2.2, bus);
        this._playOsc('sine', now, 0.065, 195 * pitch, 92 * pitch, 0.62, 0.002, true, bus);

        // 3 inharmonic metallic partials (620Hz, 1340Hz, 2190Hz scaled by pitchScale).
        primaryOsc = this._playOsc('sine', now, Math.max(0.44, dur), 620 * pitch, 616 * pitch, 0.52, 0.002, false, bus);
        this._playOsc('triangle', now, 0.28, 620 * pitch, 617 * pitch, 0.18, 0.002, false, bus);
        this._playOsc('sine', now, 0.36, 1340 * pitch, 1334 * pitch, 0.4, 0.002, false, bus);
        this._playOsc('sine', now, 0.23, 2190 * pitch, 2180 * pitch, 0.28, 0.002, false, bus);
        break;
      }
      case 'whoosh': {
        // Snappy sneaker-squeak chirp + crisp lateral cut air whoosh.
        const bus = ctx.createGain();
        bus.gain.setValueAtTime(Math.min(0.92, gainVal * 1.05), now);
        bus.connect(this.masterGain);

        primaryOsc = this._playOsc('sine', now, Math.min(0.085, dur * 0.55), f0, f1, 0.36, 0.004, true, bus);
        this._playOsc('triangle', now + 0.015, Math.min(0.075, dur * 0.45), f1 * 0.92, f0 * 0.72, 0.18, 0.004, true, bus);
        this._playNoise(now, dur, 0.62, 'bandpass', 520 * pitch, 3100 * pitch, 2.0, bus);
        break;
      }
      case 'crowd_ooh': {
        // Unmistakable arcade "OOOOOOH!!" crowd gasp + crunchy ankle-snap transient!
        const bus = ctx.createGain();
        bus.gain.setValueAtTime(Math.min(0.94, gainVal * 1.15), now);
        bus.connect(this.masterGain);

        // Sharp snap-pop transient right on the ankle break.
        this._playNoise(now, 0.048, 0.78, 'highpass', 2200 * pitch, 950 * pitch, 1.1, bus);
        primaryOsc = this._playOsc('triangle', now, 0.09, 320 * pitch, 92 * pitch, 0.58, 0.002, true, bus);

        // Formant-filtered pink noise "OOOOOH!!" swell swooning downward.
        const roarBuf = this.pinkNoiseBuffer || this.noiseBuffer;
        if (roarBuf) {
          const src = ctx.createBufferSource();
          src.buffer = roarBuf;

          const fLow = ctx.createBiquadFilter();
          fLow.type = 'bandpass';
          fLow.Q.setValueAtTime(3.6, now);
          fLow.frequency.setValueAtTime(clampFreq(f0 * 1.14, ctx.sampleRate), now);
          fLow.frequency.exponentialRampToValueAtTime(clampFreq(f1 * 1.05, ctx.sampleRate), now + dur * 0.9);

          const fMid = ctx.createBiquadFilter();
          fMid.type = 'bandpass';
          fMid.Q.setValueAtTime(3.1, now);
          fMid.frequency.setValueAtTime(clampFreq(f0 * 2.45, ctx.sampleRate), now);
          fMid.frequency.exponentialRampToValueAtTime(clampFreq(f1 * 2.15, ctx.sampleRate), now + dur * 0.9);

          const fAir = ctx.createBiquadFilter();
          fAir.type = 'bandpass';
          fAir.Q.setValueAtTime(1.8, now);
          fAir.frequency.setValueAtTime(clampFreq(1680 * pitch, ctx.sampleRate), now);
          fAir.frequency.exponentialRampToValueAtTime(clampFreq(980 * pitch, ctx.sampleRate), now + dur * 0.9);

          const midGain = ctx.createGain();
          midGain.gain.setValueAtTime(0.68, now);
          const airGain = ctx.createGain();
          airGain.gain.setValueAtTime(0.28, now);

          const env = ctx.createGain();
          env.gain.setValueAtTime(0.001, now);
          env.gain.linearRampToValueAtTime(0.88, now + 0.11);
          env.gain.setValueAtTime(0.76, now + dur * 0.45);
          env.gain.exponentialRampToValueAtTime(0.001, now + dur);

          src.connect(fLow);
          src.connect(fMid);
          src.connect(fAir);
          fLow.connect(env);
          fMid.connect(midGain);
          midGain.connect(env);
          fAir.connect(airGain);
          airGain.connect(env);
          env.connect(bus);

          src.start(now, 0.05);
          src.stop(now + dur + 0.03);
        }
        break;
      }
      case 'rainbow': {
        // Playful flick pop + sparkling rising rainbow arpeggio chime!
        const bus = ctx.createGain();
        bus.gain.setValueAtTime(Math.min(0.92, gainVal * 1.1), now);
        bus.connect(this.masterGain);

        this._playOsc('sine', now, 0.09, 260 * pitch, 620 * pitch, 0.56, 0.004, true, bus);
        this._playNoise(now, 0.07, 0.25, 'bandpass', 1400 * pitch, 3400 * pitch, 2.2, bus);

        const steps = [1.0, 1.25, 1.5, 2.0, 2.5, 3.0];
        steps.forEach((mult, idx) => {
          const start = now + 0.028 + idx * 0.04;
          const nd = Math.max(0.16, dur - idx * 0.03);
          const osc = this._playOsc(
            idx % 2 === 0 ? 'sine' : 'triangle',
            start,
            nd,
            f0 * mult,
            f0 * mult * 1.01,
            0.34 - idx * 0.03,
            0.004,
            false,
            bus
          );
          if (idx === steps.length - 1) primaryOsc = osc;
        });
        break;
      }
      case 'turf_slide': {
        // Textured grass/turf slide hiss + gritty cleat scrape + turf contact thump.
        const bus = ctx.createGain();
        bus.gain.setValueAtTime(Math.min(0.92, gainVal * 1.1), now);
        bus.connect(this.masterGain);

        const buf = this.pinkNoiseBuffer || this.noiseBuffer;
        this._playNoise(now, dur, 0.72, 'bandpass', f0, f1, 1.1, bus, buf, 0.12);
        this._playNoise(now, dur * 0.85, 0.42, 'highpass', 2600 * pitch, 1100 * pitch, 0.9, bus);
        primaryOsc = this._playOsc('sine', now, 0.11, 125 * pitch, 48 * pitch, 0.58, 0.004, true, bus);
        break;
      }
      case 'block': {
        // Solid punchy body/shin thwack + heroic metallic chime!
        const bus = ctx.createGain();
        bus.gain.setValueAtTime(Math.min(0.94, gainVal * 1.1), now);
        bus.connect(this.masterGain);

        this._playOsc('sine', now, 0.14, f0, f1, 0.85, 0.003, true, bus);
        this._playNoise(now, 0.065, 0.68, 'bandpass', 1900 * pitch, 540 * pitch, 1.4, bus);

        // Heroic ringing brass/bell confirmation chime.
        primaryOsc = this._playOsc('sine', now + 0.012, dur, 880 * pitch, 876 * pitch, 0.36, 0.003, false, bus);
        this._playOsc('triangle', now + 0.025, dur * 0.85, 1318.5 * pitch, 1315 * pitch, 0.28, 0.003, false, bus);
        this._playOsc('sine', now + 0.032, dur * 0.65, 1760 * pitch, 1756 * pitch, 0.2, 0.003, false, bus);
        break;
      }
      case 'intercept': {
        // Crisp snappy "yoink/zip" synth!
        const bus = ctx.createGain();
        bus.gain.setValueAtTime(Math.min(0.92, gainVal * 1.1), now);
        bus.connect(this.masterGain);

        this._playOsc('triangle', now, Math.min(0.11, dur * 0.65), f0, f1, 0.62, 0.003, true, bus);
        primaryOsc = this._playOsc('sine', now + 0.05, Math.max(0.12, dur * 0.72), 1180 * pitch, 1560 * pitch, 0.38, 0.003, true, bus);
        this._playNoise(now, 0.075, 0.34, 'bandpass', 1200 * pitch, 3900 * pitch, 2.3, bus);
        break;
      }
      case 'blunder_whiff': {
        // Big comical air-swing WHOOOSH + classic descending slide-whistle + rubbery faceplant SPLAT!
        const bus = ctx.createGain();
        bus.gain.setValueAtTime(Math.min(0.94, gainVal * 1.1), now);
        bus.connect(this.masterGain);

        // Air-swing whoosh rushing past empty air.
        this._playNoise(now, 0.16, 0.62, 'bandpass', 380 * pitch, 2900 * pitch, 1.8, bus);
        this._playNoise(now + 0.1, 0.18, 0.45, 'bandpass', 2400 * pitch, 460 * pitch, 1.6, bus);

        // Classic descending slide whistle with playful wobble.
        const whistleDur = dur * 0.72;
        const whistleOsc = this._playOsc('sine', now + 0.03, whistleDur, f0, f1, 0.68, 0.012, true, bus);
        const lfo = ctx.createOscillator();
        const lfoGain = ctx.createGain();
        lfo.frequency.setValueAtTime(16, now + 0.03);
        lfoGain.gain.setValueAtTime(24 * pitch, now + 0.03);
        lfo.connect(lfoGain);
        lfoGain.connect(whistleOsc.frequency);
        lfo.start(now + 0.03);
        lfo.stop(now + 0.05 + whistleDur);

        // Low rubbery faceplant SPLAT!
        const splatAt = now + dur * 0.64;
        primaryOsc = this._playOsc('sine', splatAt, 0.2, 138 * pitch, 44 * pitch, 0.9, 0.004, true, bus);
        this._playOsc('triangle', splatAt, 0.13, 210 * pitch, 62 * pitch, 0.42, 0.004, true, bus);
        this._playNoise(splatAt, 0.14, 0.56, 'bandpass', 920 * pitch, 210 * pitch, 2.1, bus);
        break;
      }
      case 'blunder_shank': {
        // Springy cartoon BOING! + cheeky sad horn wah-wah!
        const bus = ctx.createGain();
        bus.gain.setValueAtTime(Math.min(0.92, gainVal * 1.1), now);
        bus.connect(this.masterGain);

        // Cartoon spring BOING with rapid frequency wobble.
        const boing = this._playOsc('triangle', now, 0.24, f0, f1 * 0.86, 0.62, 0.005, true, bus);
        const springLfo = ctx.createOscillator();
        const springGain = ctx.createGain();
        springLfo.frequency.setValueAtTime(28, now);
        springGain.gain.setValueAtTime(68 * pitch, now);
        springGain.gain.exponentialRampToValueAtTime(4 * pitch, now + 0.23);
        springLfo.connect(springGain);
        springGain.connect(boing.frequency);
        springLfo.start(now);
        springLfo.stop(now + 0.26);
        this._playNoise(now, 0.055, 0.34, 'highpass', 1700 * pitch, 700 * pitch, 1.2, bus);

        // Cheeky muted sad trombone "wah-wah".
        const wahFilter = ctx.createBiquadFilter();
        wahFilter.type = 'lowpass';
        wahFilter.frequency.setValueAtTime(clampFreq(1150 * pitch, ctx.sampleRate), now + 0.18);
        wahFilter.Q.setValueAtTime(3.0, now + 0.18);
        wahFilter.connect(bus);

        this._playOsc('sawtooth', now + 0.19, 0.19, 349.23 * pitch, 329.63 * pitch, 0.36, 0.02, false, wahFilter);
        primaryOsc = this._playOsc('sawtooth', now + 0.39, Math.max(0.26, dur - 0.36), 311.13 * pitch, 246.94 * pitch, 0.4, 0.02, false, wahFilter);
        const droopLfo = ctx.createOscillator();
        const droopGain = ctx.createGain();
        droopLfo.frequency.setValueAtTime(6.5, now + 0.39);
        droopGain.gain.setValueAtTime(7 * pitch, now + 0.39);
        droopLfo.connect(droopGain);
        droopGain.connect(primaryOsc.frequency);
        droopLfo.start(now + 0.39);
        droopLfo.stop(now + dur + 0.08);
        break;
      }
      case 'blunder_trickle': {
        // Tiny sad rubber pffft-squeak!
        const bus = ctx.createGain();
        bus.gain.setValueAtTime(Math.min(0.92, gainVal * 1.1), now);
        bus.connect(this.masterGain);

        // Deflated "pffft" puff.
        this._playNoise(now, 0.14, 0.56, 'bandpass', 1050 * pitch, 310 * pitch, 2.6, bus);
        // Comedic rubber squeak sliding down.
        this._playOsc('sine', now + 0.03, 0.16, 640 * pitch, 220 * pitch, 0.45, 0.006, true, bus);
        // Limp little boot scuff thud.
        primaryOsc = this._playOsc('triangle', now + 0.01, Math.max(0.18, dur * 0.68), f0, f1, 0.5, 0.005, true, bus);
        break;
      }
      case 'ragdoll_flop': {
        // Comical floppy rubbery thud + secondary turf bounce + quick tumble rustle!
        const bus = ctx.createGain();
        bus.gain.setValueAtTime(Math.min(0.94, gainVal * 1.1), now);
        bus.connect(this.masterGain);

        const bodyOsc = this._playOsc('sine', now, 0.17, f0, f1, 0.78, 0.004, true, bus);
        const wobLfo = ctx.createOscillator();
        const wobGain = ctx.createGain();
        wobLfo.frequency.setValueAtTime(22, now);
        wobGain.gain.setValueAtTime(26 * pitch, now);
        wobGain.gain.exponentialRampToValueAtTime(3 * pitch, now + 0.16);
        wobLfo.connect(wobGain);
        wobGain.connect(bodyOsc.frequency);
        wobLfo.start(now);
        wobLfo.stop(now + 0.19);

        // Soft rubbery harmonic slap + grass tumble rustle.
        this._playOsc('triangle', now + 0.005, 0.11, f0 * 1.45, f1 * 1.15, 0.36, 0.004, true, bus);
        this._playNoise(now, dur * 0.72, 0.44, 'lowpass', 1100 * pitch, 260 * pitch, 1.3, bus);
        // Secondary floppy bounce thump.
        primaryOsc = this._playOsc('sine', now + 0.13, Math.max(0.16, dur - 0.12), f0 * 0.72, f1 * 0.85, 0.48, 0.005, true, bus);
        this._playNoise(now + 0.13, 0.12, 0.28, 'bandpass', 720 * pitch, 240 * pitch, 1.5, bus);
        break;
      }
      case 'jump_hop': {
        // Crisp light athletic upward boing-whoosh!
        const bus = ctx.createGain();
        bus.gain.setValueAtTime(Math.min(0.92, gainVal * 1.05), now);
        bus.connect(this.masterGain);

        primaryOsc = this._playOsc('sine', now, dur, f0, f1, 0.68, 0.006, true, bus);
        this._playOsc('triangle', now + 0.01, dur * 0.78, f0 * 1.5, f1 * 1.35, 0.26, 0.006, true, bus);
        this._playNoise(now, dur * 0.85, 0.26, 'bandpass', 580 * pitch, 2300 * pitch, 1.9, bus);
        break;
      }
      case 'header_thump': {
        // Punchy hollow mid-frequency head-ball THOK!
        const bus = ctx.createGain();
        bus.gain.setValueAtTime(Math.min(0.94, gainVal * 1.1), now);
        bus.connect(this.masterGain);

        primaryOsc = this._playOsc('triangle', now, dur, f0, f1, 0.85, 0.002, true, bus);
        this._playOsc('sine', now, dur * 0.82, f0 * 0.86, f1 * 0.78, 0.72, 0.002, true, bus);
        this._playNoise(now, 0.06, 0.56, 'bandpass', 1250 * pitch, 480 * pitch, 2.0, bus);
        break;
      }
      case 'thump':
      default: {
        primaryOsc = this._playOsc('sine', now, dur, f0, f1, gainVal, 0.003);
        this._playNoise(now, Math.min(0.04, dur * 0.5), gainVal * 0.25, 'bandpass', 600 * pitch, 250 * pitch, 1.5);
        break;
      }
    }

    if (primaryOsc) {
      primaryOsc.onended = release;
    }
  }
}
