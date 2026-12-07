export const LYRIA_TRACKS = {
  menu_theme: {
    id: 'menu_theme',
    title: 'Resort Plaza Breeze (Lyria 3)',
    subtitle: 'Title & Club Select Theme',
    src: './assets/audio/menu_theme.mp3',
    loop: true,
    baseVolume: 0.42,
  },
  court_intro: {
    id: 'court_intro',
    title: 'Billiards Lounge Intro (Lyria 3)',
    subtitle: 'Rack Opening Fanfare',
    src: './assets/audio/court_intro.mp3',
    loop: false,
    baseVolume: 0.46,
  },
  match_rally: {
    id: 'match_rally',
    title: 'Sunny Club Groove (Lyria 3)',
    subtitle: 'Active Match Atmosphere',
    src: './assets/audio/match_rally.mp3',
    loop: true,
    baseVolume: 0.34,
  },
  victory_fanfare: {
    id: 'victory_fanfare',
    title: 'Club Champion Trophy (Lyria 3)',
    subtitle: 'Match Victory Celebration',
    src: './assets/audio/victory_fanfare.mp3',
    loop: false,
    baseVolume: 0.5,
  },
};

const STATE_TO_TRACK = {
  title: 'menu_theme',
  menu: 'menu_theme',
  intro: 'court_intro',
  start: 'court_intro',
  break: 'match_rally',
  aiming: 'match_rally',
  playing: 'match_rally',
  rally: 'match_rally',
  replay: 'match_rally',
  victory: 'victory_fanfare',
  win: 'victory_fanfare',
  match_over: 'victory_fanfare',
};

const TTS_CLIPS = {
  start: './assets/audio/tts/match_start.mp3',
  'nice shot!': './assets/audio/tts/call_nice_shot.mp3',
  'nice shot': './assets/audio/tts/call_nice_shot.mp3',
  replay: './assets/audio/tts/call_replay.mp3',
  'rack won!': './assets/audio/tts/game_won.mp3',
  'match victory!': './assets/audio/tts/game_set_match.mp3',
};

export class AudioEngine {
  constructor(opts = {}) {
    this.ctx = null;
    this.masterGain = null;
    this.sfxGain = null;
    this.reverbSend = null;
    this.muted = Boolean(opts.muted ?? false);
    this.musicVolume = Number(opts.musicVolume ?? 0.65);
    this.sfxVolume = Number(opts.sfxVolume ?? 0.85);
    this.audioElements = new Map();
    this.ttsAudioElements = new Map();
    this._activeVoiceAudio = null;
    this._voiceTimers = [];
    this.currentTrackId = null;
    this.desiredTrackId = 'menu_theme';
    this.unlocked = false;
    this.onTrackChange = typeof opts.onTrackChange === 'function' ? opts.onTrackChange : null;
    this._noiseBuffer = null;
    this._pinkNoiseBuffer = null;
    this._fadeTimers = new Map();
    this._lastClackAt = 0;

    this._preloadTracks();
    this._preloadTtsClips();
    this._attachAutoplayUnlock();
  }

  _preloadTracks() {
    for (const [id, info] of Object.entries(LYRIA_TRACKS)) {
      const el = new Audio();
      el.src = info.src;
      el.loop = info.loop;
      el.preload = 'auto';
      el.volume = 0;
      el.crossOrigin = 'anonymous';
      if (id === 'court_intro') {
        el.addEventListener('ended', () => {
          if (this.currentTrackId === 'court_intro') {
            this.playMusicForState('playing');
          }
        });
      }
      this.audioElements.set(id, el);
    }
  }

  _preloadTtsClips() {
    const urls = new Set(Object.values(TTS_CLIPS));
    for (const url of urls) {
      const el = new Audio();
      el.src = url;
      el.preload = 'auto';
      el.volume = Math.min(1, this.sfxVolume);
      this.ttsAudioElements.set(url, el);
    }
  }

  _attachAutoplayUnlock() {
    const fn = () => this.unlock();
    window.addEventListener('pointerdown', fn, { passive: true });
    window.addEventListener('keydown', fn, { passive: true });
    window.addEventListener('touchstart', fn, { passive: true });
  }

  _ensureContext() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 1;
      this.masterGain.connect(this.ctx.destination);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.sfxVolume;
      this.sfxGain.connect(this.masterGain);

      const delay = this.ctx.createDelay(0.4);
      delay.delayTime.value = 0.068;
      const fb = this.ctx.createGain();
      fb.gain.value = 0.2;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 3400;

      this.reverbSend = this.ctx.createGain();
      this.reverbSend.gain.value = 0.2;
      this.reverbSend.connect(delay);
      delay.connect(lp);
      lp.connect(fb);
      fb.connect(delay);
      lp.connect(this.masterGain);

      this._buildNoiseBuffers();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  _buildNoiseBuffers() {
    if (!this.ctx) return;
    const sr = this.ctx.sampleRate;
    const len = sr * 1.5;
    this._noiseBuffer = this.ctx.createBuffer(1, len, sr);
    const data = this._noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    this._pinkNoiseBuffer = this.ctx.createBuffer(1, len, sr);
    const pink = this._pinkNoiseBuffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.96900 * b2 + w * 0.1538520;
      b3 = 0.86650 * b3 + w * 0.3104856;
      b4 = 0.55000 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.0168980;
      pink[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.045;
      b6 = w * 0.115926;
    }
  }

  unlock() {
    this._ensureContext();
    this.unlocked = true;
    if (this.desiredTrackId && !this.muted) {
      const el = this.audioElements.get(this.currentTrackId || this.desiredTrackId);
      if (!el || el.paused) {
        this._crossfadeToTrack(this.desiredTrackId);
      }
    }
  }

  playMusicForState(state) {
    const key = String(state || 'playing').toLowerCase().trim();
    const trackId = STATE_TO_TRACK[key] || 'match_rally';
    this.desiredTrackId = trackId;
    if (this.currentTrackId === trackId) {
      const el = this.audioElements.get(trackId);
      if (el && el.paused && !this.muted) el.play().catch(() => {});
      return this.getCurrentTrackInfo();
    }
    this._crossfadeToTrack(trackId);
    return this.getCurrentTrackInfo();
  }

  _crossfadeToTrack(trackId) {
    const prevId = this.currentTrackId;
    this.currentTrackId = trackId;
    if (prevId && prevId !== trackId) {
      const prevEl = this.audioElements.get(prevId);
      if (prevEl) this._fadeAudio(prevEl, 0, 420, true);
    }
    const nextEl = this.audioElements.get(trackId);
    const info = LYRIA_TRACKS[trackId];
    if (nextEl && info) {
      const targetVol = this.muted ? 0 : Math.min(1, info.baseVolume * this.musicVolume);
      if (!info.loop) {
        try { nextEl.currentTime = 0; } catch {}
      }
      nextEl.play().then(() => this._fadeAudio(nextEl, targetVol, 480, false)).catch(() => {});
    }
    const cur = this.getCurrentTrackInfo();
    if (this.onTrackChange) this.onTrackChange(cur);
  }

  _fadeAudio(el, targetVol, durationMs, pauseOnZero = false) {
    if (this._fadeTimers.has(el)) clearInterval(this._fadeTimers.get(el));
    const steps = 12;
    const stepMs = Math.max(16, Math.floor(durationMs / steps));
    const startVol = el.volume;
    let i = 0;
    const timer = setInterval(() => {
      i++;
      const t = i / steps;
      el.volume = Math.max(0, Math.min(1, startVol + (targetVol - startVol) * t));
      if (i >= steps) {
        clearInterval(timer);
        this._fadeTimers.delete(el);
        el.volume = Math.max(0, Math.min(1, targetVol));
        if (pauseOnZero && targetVol <= 0.001) el.pause();
      }
    }, stepMs);
    this._fadeTimers.set(el, timer);
  }

  getCurrentTrackInfo() {
    const id = this.currentTrackId || this.desiredTrackId || 'menu_theme';
    return {
      ...(LYRIA_TRACKS[id] || LYRIA_TRACKS.menu_theme),
      muted: this.muted,
      musicVolume: this.musicVolume,
    };
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setValueAtTime(this.muted ? 0 : 1, this.ctx.currentTime);
    }
    const id = this.currentTrackId || this.desiredTrackId;
    const el = this.audioElements.get(id);
    const info = LYRIA_TRACKS[id];
    if (el && info) {
      if (this.muted) {
        el.volume = 0;
      } else {
        el.volume = Math.min(1, info.baseVolume * this.musicVolume);
        if (el.paused) el.play().catch(() => {});
      }
    }
    return this.muted;
  }

  toggleMute() {
    return this.setMuted(!this.muted);
  }

  // --- Procedural Billiards Acoustics ---

  playCueStrike(power = 0.65, englishMag = 0) {
    if (this.muted) return;
    const ctx = this._ensureContext();
    if (!ctx || !this._noiseBuffer) return;
    const now = ctx.currentTime;
    const p = Math.max(0.15, Math.min(1.2, Number(power || 0.6)));

    // 1. Crisp leather-tip impact pop
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(240 + p * 120, now);
    osc.frequency.exponentialRampToValueAtTime(74, now + 0.055);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.001, now);
    og.gain.linearRampToValueAtTime(0.24 * p, now + 0.003);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(og).connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.065);

    // 2. Phenolic tap click + subtle chalk crispness
    const noise = ctx.createBufferSource();
    noise.buffer = this._noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1950 + englishMag * 700, now);
    bp.Q.setValueAtTime(2.6, now);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.001, now);
    ng.gain.linearRampToValueAtTime(0.16 * p, now + 0.002);
    ng.gain.exponentialRampToValueAtTime(0.001, now + 0.028);
    noise.connect(bp).connect(ng).connect(this.sfxGain);
    if (this.reverbSend) ng.connect(this.reverbSend);
    noise.start(now, Math.random() * 0.4, 0.035);
  }

  playBallCollision(impactSpeed = 1.5) {
    if (this.muted) return;
    const perfNow = performance.now();
    if (perfNow - this._lastClackAt < 18) return;
    this._lastClackAt = perfNow;

    const ctx = this._ensureContext();
    if (!ctx || !this._noiseBuffer) return;
    const now = ctx.currentTime;
    const intensity = Math.max(0.08, Math.min(1.0, impactSpeed / 4.2));

    // Authentic high-Q phenolic billiard ball clack (two resonant partials + sharp impulse)
    const freqs = [2450 + Math.random() * 280, 4850 + Math.random() * 420];
    for (let i = 0; i < freqs.length; i++) {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freqs[i], now);
      osc.frequency.exponentialRampToValueAtTime(freqs[i] * 0.92, now + 0.022);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime((i === 0 ? 0.16 : 0.09) * intensity, now + 0.0015);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.026);
      osc.connect(gain).connect(this.sfxGain);
      if (this.reverbSend) gain.connect(this.reverbSend);
      osc.start(now);
      osc.stop(now + 0.03);
    }

    const click = ctx.createBufferSource();
    click.buffer = this._noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(3200, now);
    hp.Q.setValueAtTime(1.8, now);
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.001, now);
    cg.gain.linearRampToValueAtTime(0.22 * intensity, now + 0.001);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.015);
    click.connect(hp).connect(cg).connect(this.sfxGain);
    click.start(now, Math.random() * 0.5, 0.02);
  }

  playRailThud(impactSpeed = 1.2) {
    if (this.muted) return;
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const intensity = Math.max(0.08, Math.min(1.0, impactSpeed / 4.0));

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(125, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.08);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.18 * intensity, now + 0.004);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.085);
    osc.connect(g).connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  playPocketDrop(isScratch = false) {
    if (this.muted) return;
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 1. Leather pocket thud & rattle
    [0, 0.065, 0.13].forEach((offset, idx) => {
      const t = now + offset;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(185 - idx * 35, t);
      osc.frequency.exponentialRampToValueAtTime(58, t + 0.075);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.14 - idx * 0.03, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
      osc.connect(g).connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.09);
    });

    // 2. Cheerful Wii sparkle chime on legal sink, or soft low tone on scratch
    const notes = isScratch ? [311.13, 233.08] : [523.25, 659.25, 783.99];
    notes.forEach((freq, idx) => {
      const t = now + 0.04 + idx * 0.055;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.065, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0008, t + 0.24);
      osc.connect(g).connect(this.sfxGain);
      if (this.reverbSend) g.connect(this.reverbSend);
      osc.start(t);
      osc.stop(t + 0.26);
    });
  }

  playFoulBuzzer() {
    if (this.muted) return;
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [330, 246.94].forEach((freq, idx) => {
      const t = now + idx * 0.11;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.12, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      osc.connect(g).connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.18);
    });
  }

  playCrowdReaction(kind = 'cheer') {
    if (this.muted) return;
    const ctx = this._ensureContext();
    if (!ctx || !this._pinkNoiseBuffer) return;
    const now = ctx.currentTime;
    const k = String(kind || 'cheer').toLowerCase();

    if (k === 'gasp' || k === 'ooh') {
      const src = ctx.createBufferSource();
      src.buffer = this._pinkNoiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.setValueAtTime(2.4, now);
      bp.frequency.setValueAtTime(720, now);
      bp.frequency.exponentialRampToValueAtTime(390, now + 0.5);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.08, now + 0.07);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.52);
      src.connect(bp).connect(g).connect(this.sfxGain);
      src.start(now, 0, 0.56);
      return;
    }

    const dur = k === 'polite_clap' ? 0.78 : 1.15;
    const claps = k === 'polite_clap' ? 8 : 14;
    for (let i = 0; i < claps; i++) {
      const t = now + 0.03 + (i / claps) * (dur * 0.75) + Math.random() * 0.03;
      const src = ctx.createBufferSource();
      src.buffer = this._noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1450 + Math.random() * 800, t);
      bp.Q.setValueAtTime(1.9, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.035, t + 0.003);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.025);
      src.connect(bp).connect(g).connect(this.sfxGain);
      src.start(t, Math.random() * 0.6, 0.03);
    }
  }

  announceCallout(text, { delayMs = 0, playChime = true } = {}) {
    if (this.muted || !text) return;
    const msg = String(text).trim();
    const ctx = this._ensureContext();
    if (ctx && playChime) {
      const base = ctx.currentTime + delayMs / 1000;
      const notes = /win|victory|nice|great|8-ball/i.test(msg)
        ? [587.33, 739.99, 880]
        : [523.25, 659.25];
      notes.forEach((f, idx) => {
        const t = base + idx * 0.06;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, t);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.055, t + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0008, t + 0.22);
        osc.connect(g).connect(this.sfxGain);
        if (this.reverbSend) g.connect(this.reverbSend);
        osc.start(t);
        osc.stop(t + 0.24);
      });
    }
    this.playVoiceCallout(msg, { delayMs });
  }

  playVoiceCallout(text, { delayMs = 0 } = {}) {
    if (this.muted || !text) return;
    const key = String(text).trim().toLowerCase();
    const clipUrl = TTS_CLIPS[key];
    const run = () => {
      if (this.muted) return;
      if (clipUrl) {
        try {
          if (this._activeVoiceAudio && !this._activeVoiceAudio.paused) {
            this._activeVoiceAudio.pause();
            this._activeVoiceAudio.currentTime = 0;
          }
          let el = this.ttsAudioElements.get(clipUrl);
          if (!el) {
            el = new Audio(clipUrl);
            this.ttsAudioElements.set(clipUrl, el);
          }
          el.currentTime = 0;
          el.volume = Math.min(1, this.sfxVolume * 0.95);
          this._activeVoiceAudio = el;
          el.play().catch(() => {});
          return;
        } catch {}
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
          const u = new SpeechSynthesisUtterance(String(text).replace(/!/g, ''));
          u.rate = 1.05;
          u.pitch = 1.04;
          u.volume = Math.min(1, this.sfxVolume * 0.88);
          window.speechSynthesis.speak(u);
        } catch {}
      }
    };
    if (delayMs > 0) {
      const id = setTimeout(run, delayMs);
      this._voiceTimers.push(id);
    } else {
      run();
    }
  }

  playUiClick() {
    if (this.muted) return;
    const ctx = this._ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(680, now);
    osc.frequency.exponentialRampToValueAtTime(920, now + 0.045);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.05, now + 0.004);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(g).connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.055);
  }
}

export default AudioEngine;
