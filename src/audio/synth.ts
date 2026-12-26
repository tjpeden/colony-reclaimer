// Procedural Web Audio API sound engine — zero external files needed.
const PENTATONIC_RATIOS = [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3, 2, 9 / 4, 5 / 2, 3, 10 / 3, 4];

export class SoundSynth {
  private ctx: AudioContext | null = null;
  private beamOsc: OscillatorNode | null = null;
  private beamSub: OscillatorNode | null = null;
  private beamGain: GainNode | null = null;
  private snapCombo = 0;
  private lastSnapTime = 0;
  private launchNodes: AudioNode[] = [];
  private launchStoppers: Array<() => void> = [];

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  public setBeamActive(active: boolean, intensity = 0.5): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;

    if (active) {
      if (!this.beamOsc || !this.beamGain || !this.beamSub) {
        const osc = this.ctx.createOscillator();
        const sub = this.ctx.createOscillator();
        const filter = this.ctx.createBiquadFilter();
        const gain = this.ctx.createGain();

        osc.type = 'sawtooth';
        sub.type = 'triangle';
        filter.type = 'lowpass';
        filter.frequency.value = 900;
        gain.gain.value = 0.0001;

        osc.connect(filter);
        sub.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);

        osc.start();
        sub.start();
        this.beamOsc = osc;
        this.beamSub = sub;
        this.beamGain = gain;
      }
      const baseFreq = 110 + intensity * 140;
      this.beamOsc.frequency.setTargetAtTime(baseFreq, now, 0.04);
      this.beamSub.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.04);
      this.beamGain.gain.setTargetAtTime(0.055, now, 0.05);
    } else if (this.beamGain) {
      this.beamGain.gain.setTargetAtTime(0.0001, now, 0.05);
    }
  }

  public playShatter(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;

    // Crunchy low thump + filtered noise burst
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(175, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.18);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.22);

    // Metallic crystalline sparkle
    const chime = this.ctx.createOscillator();
    const cGain = this.ctx.createGain();
    chime.type = 'sine';
    chime.frequency.setValueAtTime(620 + Math.random() * 260, now);
    chime.frequency.exponentialRampToValueAtTime(280, now + 0.12);
    cGain.gain.setValueAtTime(0.07, now);
    cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    chime.connect(cGain);
    cGain.connect(this.ctx.destination);
    chime.start(now);
    chime.stop(now + 0.15);
  }

  public playPickup(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    const startFreq = 420 + Math.random() * 90;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(startFreq * 1.48, now + 0.08);
    gain.gain.setValueAtTime(0.055, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  public playFeedHopper(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(300, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.09);
    gain.gain.setValueAtTime(0.07, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  public playPrintBrick(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(440, now + 0.08);
    gain.gain.setValueAtTime(0.045, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  public playBrickSnap(isGlass = false): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (now - this.lastSnapTime < 0.65) {
      this.snapCombo = Math.min(PENTATONIC_RATIOS.length - 1, this.snapCombo + 1);
    } else {
      this.snapCombo = 0;
    }
    this.lastSnapTime = now;

    const base = isGlass ? 392 : 261.63;
    const freq = base * PENTATONIC_RATIOS[this.snapCombo];

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = isGlass ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 1.02, now + 0.12);

    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.15);

    // Crisp mechanical click transient
    const click = this.ctx.createOscillator();
    const clickGain = this.ctx.createGain();
    click.type = 'square';
    click.frequency.setValueAtTime(isGlass ? 1600 : 950, now);
    clickGain.gain.setValueAtTime(0.025, now);
    clickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.025);
    click.connect(clickGain);
    clickGain.connect(this.ctx.destination);
    click.start(now);
    click.stop(now + 0.03);
  }

  public playBuildingComplete(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [261.63, 329.63, 392.0, 523.25, 659.25];
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const start = now + idx * 0.07;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.1, start + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.9);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(start);
      osc.stop(start + 0.95);
    });
  }

  public playUpgrade(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    [330, 440, 660].forEach((freq, i) => {
      if (!this.ctx) return;
      const t = now + i * 0.06;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.09, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.26);
    });
  }

  public playDropItem(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(170, now + 0.09);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  public playFilterClick(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(720, now);
    osc.frequency.exponentialRampToValueAtTime(980, now + 0.04);
    gain.gain.setValueAtTime(0.04, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  public playMassLaunch(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.14);
    gain.gain.setValueAtTime(0.055, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  public playCountdownBeep(isIgnition = false): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = isIgnition ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(isIgnition ? 880 : 587.33, now);
    if (isIgnition) {
      osc.frequency.exponentialRampToValueAtTime(1174.66, now + 0.25);
    }
    const dur = isIgnition ? 0.34 : 0.16;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(isIgnition ? 0.14 : 0.09, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.03);
  }

  public startStarshipLiftoff(): void {
    if (!this.ctx) return;
    this.stopStarshipLiftoff();
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const duration = 6.2;

    // 1. Synthesized rocket exhaust roar (low-passed white noise buffer)
    const bufferLen = Math.floor(ctx.sampleRate * duration);
    const noiseBuf = ctx.createBuffer(1, bufferLen, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufferLen; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuf;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(160, now);
    filter.frequency.exponentialRampToValueAtTime(980, now + 2.4);
    filter.frequency.exponentialRampToValueAtTime(340, now + duration);

    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.001, now);
    noiseGain.gain.linearRampToValueAtTime(0.16, now + 0.6);
    noiseGain.gain.setValueAtTime(0.16, now + 4.2);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(ctx.destination);

    // 2. Deep sub-bass thruster turbine rumble
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sawtooth';
    sub.frequency.setValueAtTime(42, now);
    sub.frequency.exponentialRampToValueAtTime(96, now + 3.2);
    sub.frequency.exponentialRampToValueAtTime(54, now + duration);

    const subFilter = ctx.createBiquadFilter();
    subFilter.type = 'lowpass';
    subFilter.frequency.value = 180;

    subGain.gain.setValueAtTime(0.001, now);
    subGain.gain.linearRampToValueAtTime(0.12, now + 0.5);
    subGain.gain.setValueAtTime(0.11, now + 4.0);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    sub.connect(subFilter);
    subFilter.connect(subGain);
    subGain.connect(ctx.destination);

    noise.start(now);
    noise.stop(now + duration + 0.05);
    sub.start(now);
    sub.stop(now + duration + 0.05);

    this.launchNodes = [noise, filter, noiseGain, sub, subFilter, subGain];
    this.launchStoppers = [
      () => {
        try {
          noise.stop();
        } catch {
          // Already stopped
        }
      },
      () => {
        try {
          sub.stop();
        } catch {
          // Already stopped
        }
      },
    ];
  }

  public stopStarshipLiftoff(): void {
    for (const stop of this.launchStoppers) stop();
    for (const node of this.launchNodes) {
      try {
        node.disconnect();
      } catch {
        // Ignore
      }
    }
    this.launchStoppers = [];
    this.launchNodes = [];
  }

  public playVictoryFanfare(): void {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    // Triumphant sci-fi rising chord arpeggio (C major 9 -> G -> C5 -> E5 -> G5 -> C6)
    const melody: Array<{ freq: number; delay: number; dur: number; vol: number }> = [
      { freq: 261.63, delay: 0.0, dur: 1.4, vol: 0.1 },
      { freq: 329.63, delay: 0.11, dur: 1.4, vol: 0.09 },
      { freq: 392.0, delay: 0.22, dur: 1.5, vol: 0.1 },
      { freq: 523.25, delay: 0.34, dur: 1.8, vol: 0.11 },
      { freq: 587.33, delay: 0.48, dur: 1.5, vol: 0.08 },
      { freq: 659.25, delay: 0.62, dur: 2.0, vol: 0.11 },
      { freq: 783.99, delay: 0.78, dur: 2.2, vol: 0.12 },
      { freq: 1046.5, delay: 0.96, dur: 2.5, vol: 0.11 },
    ];
    for (const n of melody) {
      const t = now + n.delay;
      const osc = ctx.createOscillator();
      const harmonic = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      harmonic.type = 'sine';
      osc.frequency.setValueAtTime(n.freq, t);
      harmonic.frequency.setValueAtTime(n.freq * 2, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(n.vol, t + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.001, t + n.dur);
      osc.connect(gain);
      harmonic.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      harmonic.start(t);
      osc.stop(t + n.dur + 0.05);
      harmonic.stop(t + n.dur + 0.05);
    }
  }
}
