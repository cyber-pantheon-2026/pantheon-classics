import type { BgmSlot } from '../types/classics';

class ParlorAudioSystem {
  private ctx: AudioContext | null = null;
  private muted = false;
  private sfxVolume = 0.65;
  private bgmMuted = false;
  private bgmVolume = 0.4;
  private manifestTracks: Record<string, string> | null = null;
  private manifestPromise: Promise<Record<string, string>> | null = null;
  private currentBgmSlot: BgmSlot | null = null;
  private htmlAudio: HTMLAudioElement | null = null;
  private bgmSeq = 0;

  private ensureCtx(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      try {
        this.ctx = new Ctx();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public unlock(): void {
    this.ensureCtx();
    if (this.htmlAudio && this.htmlAudio.paused && !this.muted && !this.bgmMuted) {
      void this.htmlAudio.play().catch(() => {});
    }
  }

  public applySettings(opts: {
    muted?: boolean;
    sfxVolume?: number;
    bgmMuted?: boolean;
    bgmVolume?: number;
  }): void {
    if (opts.muted !== undefined) this.muted = opts.muted;
    if (opts.sfxVolume !== undefined) this.sfxVolume = Math.max(0, Math.min(1, opts.sfxVolume));
    if (opts.bgmMuted !== undefined) this.bgmMuted = opts.bgmMuted;
    if (opts.bgmVolume !== undefined) this.bgmVolume = Math.max(0, Math.min(1, opts.bgmVolume));
    if (this.htmlAudio) {
      this.htmlAudio.muted = this.muted || this.bgmMuted;
      this.htmlAudio.volume = this.bgmVolume;
    }
  }

  private async loadManifest(): Promise<Record<string, string>> {
    if (this.manifestTracks !== null) return this.manifestTracks;
    if (this.manifestPromise) return this.manifestPromise;
    this.manifestPromise = fetch('./audio/bgm/manifest.json', { cache: 'no-cache' })
      .then((res) => (res.ok ? res.json() : {}))
      .then((json: { tracks?: Record<string, string> }) => {
        this.manifestTracks = json?.tracks ?? {};
        return this.manifestTracks;
      })
      .catch(() => {
        this.manifestTracks = {};
        return {};
      });
    return this.manifestPromise;
  }

  public async playBgm(slot: BgmSlot): Promise<void> {
    if (this.currentBgmSlot === slot && this.htmlAudio && !this.htmlAudio.paused) return;
    this.currentBgmSlot = slot;
    const seq = ++this.bgmSeq;
    const tracks = await this.loadManifest();
    if (seq !== this.bgmSeq) return;
    const file = tracks[slot];
    if (this.htmlAudio) {
      this.htmlAudio.pause();
      this.htmlAudio = null;
    }
    if (!file || typeof Audio === 'undefined') return;
    const url = file.startsWith('./') || file.startsWith('/') ? file : `./audio/bgm/${file}`;
    try {
      const audio = new Audio(url);
      audio.loop = true;
      audio.muted = this.muted || this.bgmMuted;
      audio.volume = this.bgmVolume;
      this.htmlAudio = audio;
      void audio.play().catch(() => {});
    } catch {
      // ignore audio init error
    }
  }

  private tone(
    freq: number,
    duration: number,
    type: OscillatorType = 'triangle',
    gainScale = 0.25,
    freqEnd?: number,
    delay = 0,
  ): void {
    if (this.muted || this.sfxVolume <= 0) return;
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (freqEnd !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(25, freqEnd), t0 + duration);
    }
    const peak = Math.max(0.0001, gainScale * this.sfxVolume);
    g.gain.setValueAtTime(peak, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.01);
  }

  private noiseBurst(duration: number, bandpassHz: number, gainScale = 0.22, delay = 0): void {
    if (this.muted || this.sfxVolume <= 0) return;
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const t0 = ctx.currentTime + delay;
    const len = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(bandpassHz, t0);
    filter.Q.setValueAtTime(1.8, t0);

    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.max(0.0001, gainScale * this.sfxVolume), t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);

    src.connect(filter);
    filter.connect(g);
    g.connect(ctx.destination);
    src.start(t0);
    src.stop(t0 + duration + 0.01);
  }

  public playUiClick(): void {
    this.tone(720, 0.05, 'sine', 0.14, 960);
  }

  /** Crisp wooden stone placement (Gomoku, Chess, Reversi, Mancala, Mahjong) */
  public playWoodPiece(): void {
    this.tone(240, 0.055, 'triangle', 0.3, 115);
    this.noiseBurst(0.035, 1400, 0.18);
  }

  /** Crisp card flip / deal snap */
  public playCardFlip(): void {
    this.noiseBurst(0.05, 2400, 0.2);
    this.tone(520, 0.04, 'sine', 0.1, 780);
  }

  /** Card slide / play onto felt table */
  public playCardSlide(): void {
    this.noiseBurst(0.07, 1700, 0.16);
    this.tone(360, 0.05, 'triangle', 0.12, 460);
  }

  /** Rattling dice roll */
  public playDiceRoll(): void {
    for (let i = 0; i < 4; i++) {
      this.tone(420 + i * 95, 0.04, 'square', 0.1, 280, i * 0.045);
      this.noiseBurst(0.03, 2100 + i * 350, 0.14, i * 0.045);
    }
  }

  /** Crisp billiard ball or air-hockey clack */
  public playBilliardClack(intensity = 1): void {
    const k = Math.max(0.25, Math.min(1.2, intensity));
    this.tone(1480, 0.045, 'sine', 0.28 * k, 640);
    this.noiseBurst(0.025, 3600, 0.24 * k);
  }

  /** Bowling pins scatter clatter */
  public playBowlingPins(count = 5): void {
    const hits = Math.max(1, Math.min(6, Math.ceil(count / 2)));
    for (let i = 0; i < hits; i++) {
      this.tone(620 + (i % 3) * 140, 0.09, 'triangle', 0.22, 260, i * 0.04);
      this.noiseBurst(0.06, 2200, 0.2, i * 0.04);
    }
  }

  /** Dart board thud */
  public playDartThud(isBull = false): void {
    this.tone(165, 0.075, 'sine', 0.32, 65);
    this.noiseBurst(0.04, 950, 0.2);
    if (isBull) {
      this.tone(880, 0.18, 'triangle', 0.22, 1320, 0.05);
    }
  }

  /** Starlight fishing splash & chime */
  public playFishSplash(): void {
    this.noiseBurst(0.18, 900, 0.24);
    this.tone(540, 0.12, 'sine', 0.18, 860, 0.05);
  }

  public playWin(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, idx) => this.tone(f, 0.24, 'triangle', 0.22, f * 1.01, idx * 0.09));
  }

  public playLose(): void {
    const notes = [392, 349.23, 311.13, 261.63];
    notes.forEach((f, idx) => this.tone(f, 0.22, 'sine', 0.18, f * 0.98, idx * 0.1));
  }

  public playAlert(): void {
    this.tone(880, 0.09, 'sine', 0.22, 1175);
    this.tone(1175, 0.12, 'sine', 0.2, 1320, 0.08);
  }
}

export const parlorAudio = new ParlorAudioSystem();
