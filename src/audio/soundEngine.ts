import { SimEventType } from '../types';

const SOUND_PREF_KEY = 'dronlab_sound_enabled_v1';

/**
 * Procedural quadcopter Web Audio synthesizer (zero external audio files).
 * Models 4 detuned brushless rotors, blade-pass flutter, turbulent prop-wash airflow,
 * iconic BLHeli/DJI-style ESC arming tones, and mechanical robotics actuators.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  // Continuous 4-rotor quadcopter bed
  private motorOscs: OscillatorNode[] = [];
  private motorFilter: BiquadFilterNode | null = null;
  private motorGain: GainNode | null = null;
  private propWashSource: AudioBufferSourceNode | null = null;
  private propWashFilter: BiquadFilterNode | null = null;
  private propWashGain: GainNode | null = null;
  private flutterLfo: OscillatorNode | null = null;
  private flutterGain: GainNode | null = null;

  private enabled = true;
  private rotorActive = false;

  constructor() {
    try {
      const saved = window.localStorage?.getItem(SOUND_PREF_KEY);
      if (saved === '0') this.enabled = false;
    } catch {
      // Ignore storage access errors
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    try {
      window.localStorage?.setItem(SOUND_PREF_KEY, on ? '1' : '0');
    } catch {
      // Ignore storage access errors
    }
    if (!on) {
      this.stopRotor();
    }
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(on ? 0.34 : 0, this.ctx.currentTime, 0.03);
    }
  }

  toggle(): boolean {
    this.setEnabled(!this.enabled);
    if (this.enabled) {
      this.playUiClick();
    }
    return this.enabled;
  }

  private ensureContext(): AudioContext | null {
    if (!this.enabled || typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = 0.34;
        this.masterGain.connect(this.ctx.destination);
      } catch {
        return null;
      }
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  /**
   * Generates a 2-second smooth pink-weighted noise loop for realistic turbulent prop wash.
   */
  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const out = buf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      out[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.14) * 1.4));
    }
    this.noiseBuffer = buf;
    return buf;
  }

  private initRotorGraph(ctx: AudioContext): void {
    if (this.motorOscs.length > 0 || !this.masterGain) return;

    // 1. Brushless 4-motor harmonic bank (slightly detuned like real quad props)
    const motorFilter = ctx.createBiquadFilter();
    motorFilter.type = 'bandpass';
    motorFilter.frequency.value = 340;
    motorFilter.Q.value = 0.9;

    const motorGain = ctx.createGain();
    motorGain.gain.value = 0.0001;

    // Blade-pass amplitude flutter (~42 Hz subtle micro-drone shimmer)
    const flutterLfo = ctx.createOscillator();
    flutterLfo.type = 'sine';
    flutterLfo.frequency.value = 42;
    const flutterGain = ctx.createGain();
    flutterGain.gain.value = 0.015;
    flutterLfo.connect(flutterGain);
    flutterGain.connect(motorGain.gain);
    flutterLfo.start();

    const baseFreqs = [152, 158.5, 306, 319];
    const oscs: OscillatorNode[] = [];
    baseFreqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx < 2 ? 'triangle' : 'sawtooth';
      osc.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.value = idx < 2 ? 0.28 : 0.11;
      osc.connect(g);
      g.connect(motorFilter);
      osc.start();
      oscs.push(osc);
    });

    motorFilter.connect(motorGain);
    motorGain.connect(this.masterGain);

    // 2. Turbulent prop-wash air rush loop
    const washSrc = ctx.createBufferSource();
    washSrc.buffer = this.getNoiseBuffer(ctx);
    washSrc.loop = true;

    const washFilter = ctx.createBiquadFilter();
    washFilter.type = 'bandpass';
    washFilter.frequency.value = 620;
    washFilter.Q.value = 0.7;

    const washGain = ctx.createGain();
    washGain.gain.value = 0.0001;

    washSrc.connect(washFilter);
    washFilter.connect(washGain);
    washGain.connect(this.masterGain);
    washSrc.start();

    this.motorOscs = oscs;
    this.motorFilter = motorFilter;
    this.motorGain = motorGain;
    this.propWashSource = washSrc;
    this.propWashFilter = washFilter;
    this.propWashGain = washGain;
    this.flutterLfo = flutterLfo;
    this.flutterGain = flutterGain;
  }

  /**
   * Iconic 3-tone brushless ESC motor-arming chirp (BLHeli / DJI style) + rotor spool-up.
   */
  startRotor(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    this.initRotorGraph(ctx);

    if (!this.rotorActive) {
      // Crisp brushless motor arming tones
      this.playTone(1174.66, 1174.66, 0.055, 'sine', 0.13, 0);
      this.playTone(1479.98, 1479.98, 0.055, 'sine', 0.14, 0.06);
      this.playTone(1760.0, 1760.0, 0.075, 'sine', 0.15, 0.12);
    }

    this.rotorActive = true;
    const now = ctx.currentTime;
    const idleFreqs = [152, 158.5, 306, 319];
    this.motorOscs.forEach((osc, i) => {
      osc.frequency.setTargetAtTime(idleFreqs[i], now, 0.09);
    });
    this.motorFilter?.frequency.setTargetAtTime(360, now, 0.08);
    this.motorGain?.gain.setTargetAtTime(0.11, now + 0.06, 0.09);
    this.propWashFilter?.frequency.setTargetAtTime(640, now, 0.09);
    this.propWashGain?.gain.setTargetAtTime(0.085, now + 0.06, 0.09);
    this.flutterLfo?.frequency.setTargetAtTime(42, now, 0.08);
    if (this.flutterGain) this.flutterGain.gain.setTargetAtTime(0.016, now, 0.08);
  }

  stopRotor(): void {
    if (!this.rotorActive || !this.ctx) return;
    this.rotorActive = false;
    const now = this.ctx.currentTime;
    // Realistic motor spin-down pitch drop
    const spinDownFreqs = [88, 91, 176, 182];
    this.motorOscs.forEach((osc, i) => {
      osc.frequency.setTargetAtTime(spinDownFreqs[i], now, 0.14);
    });
    this.motorGain?.gain.setTargetAtTime(0.0001, now, 0.14);
    this.propWashGain?.gain.setTargetAtTime(0.0001, now, 0.12);
    this.flutterLfo?.frequency.setTargetAtTime(22, now, 0.14);
    if (this.flutterGain) this.flutterGain.gain.setTargetAtTime(0.0001, now, 0.1);
  }

  private surgeRotors(ratio: number, washHz: number, duration: number, asym = false): void {
    if (!this.ctx || !this.rotorActive || this.motorOscs.length < 4) return;
    const now = this.ctx.currentTime;
    const base = [152, 158.5, 306, 319];
    this.motorOscs.forEach((osc, i) => {
      // Asymmetric differential thrust during yaw turns (CW motors vs CCW motors)
      const mult = asym ? (i % 2 === 0 ? ratio : 2 - ratio * 0.94) : ratio;
      osc.frequency.setTargetAtTime(base[i] * mult, now, 0.04);
      osc.frequency.setTargetAtTime(base[i], now + duration, 0.09);
    });
    this.motorFilter?.frequency.setTargetAtTime(360 * ratio, now, 0.04);
    this.motorFilter?.frequency.setTargetAtTime(360, now + duration, 0.1);
    this.propWashFilter?.frequency.setTargetAtTime(washHz, now, 0.04);
    this.propWashFilter?.frequency.setTargetAtTime(640, now + duration, 0.1);
    this.propWashGain?.gain.setTargetAtTime(0.14, now, 0.04);
    this.propWashGain?.gain.setTargetAtTime(0.085, now + duration, 0.1);
    this.flutterLfo?.frequency.setTargetAtTime(42 * ratio, now, 0.05);
    this.flutterLfo?.frequency.setTargetAtTime(42, now + duration, 0.1);
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType = 'sine',
    volume = 0.2,
    delay = 0
  ): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    const startAt = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, startAt);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), startAt + duration);
    }

    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.linearRampToValueAtTime(volume, startAt + Math.min(0.012, duration * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(startAt);
    osc.stop(startAt + duration + 0.02);
  }

  private playAirBurst(duration: number, startHz: number, endHz: number, volume = 0.14): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.4;
    const now = ctx.currentTime;
    filter.frequency.setValueAtTime(startHz, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(60, endHz), now + duration);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + duration * 0.2);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + duration + 0.02);
  }

  playUiClick(): void {
    // Crisp tactile hardware switch tick
    this.playTone(920, 620, 0.032, 'triangle', 0.1);
  }

  playBlockSnap(): void {
    // Mechanical snap-fit click
    this.playTone(460, 720, 0.04, 'triangle', 0.12);
    this.playAirBurst(0.028, 1600, 900, 0.05);
  }

  playLaserWarning(): void {
    if (!this.enabled) return;
    this.playTone(860, 980, 0.055, 'triangle', 0.08);
  }

  playLowBatteryWarning(): void {
    if (!this.enabled) return;
    this.playTone(1480, 1480, 0.045, 'square', 0.06, 0);
    this.playTone(1480, 1480, 0.045, 'square', 0.06, 0.08);
  }

  playEvent(type: SimEventType): void {
    if (!this.enabled) return;
    // Reference propWashSource cleanly to keep graph active
    void this.propWashSource;

    switch (type) {
      case 'move':
        // Authentic quadcopter forward pitch thrust + brief air whoosh
        this.surgeRotors(1.3, 1080, 0.22, false);
        this.playAirBurst(0.18, 520, 980, 0.09);
        break;

      case 'wind_push':
        // Strong aerodynamic crosswind gust whoosh
        this.surgeRotors(1.38, 1340, 0.24, true);
        this.playAirBurst(0.28, 360, 1420, 0.17);
        break;

      case 'turn':
        // Asymmetric counter-rotating yaw torque whine
        this.surgeRotors(1.18, 860, 0.15, true);
        this.playTone(340, 420, 0.08, 'triangle', 0.055);
        break;

      case 'pickup':
        // Winch servo zip + magnetic clamp lock
        this.surgeRotors(1.22, 820, 0.18, false);
        this.playTone(280, 620, 0.11, 'sawtooth', 0.07);
        this.playTone(980, 1280, 0.055, 'sine', 0.13, 0.1);
        break;

      case 'drop':
        // Magnetic latch release + soft descent
        this.surgeRotors(0.92, 540, 0.15, false);
        this.playTone(680, 320, 0.09, 'triangle', 0.11);
        this.playAirBurst(0.08, 1100, 420, 0.07);
        break;

      case 'activate':
        // Mechanical relay clack + hydraulic barrier retract whirr
        this.playTone(1350, 760, 0.035, 'square', 0.09);
        this.playTone(210, 125, 0.24, 'sawtooth', 0.09, 0.04);
        this.playTone(880, 1180, 0.07, 'sine', 0.11, 0.16);
        break;

      case 'gate_close':
        // Heavy timed gate lock slam
        this.playTone(290, 88, 0.22, 'sawtooth', 0.14);
        this.playTone(640, 420, 0.06, 'square', 0.08, 0.05);
        break;

      case 'charge':
        // Inductive power-coil resonance sweep + telemetry full pip
        this.playTone(180, 540, 0.34, 'sine', 0.13);
        this.playTone(360, 1080, 0.34, 'triangle', 0.07, 0.04);
        this.playTone(1320, 1320, 0.06, 'sine', 0.13, 0.34);
        break;

      case 'wait':
        // Steady hover stabilization pulse
        this.surgeRotors(0.95, 580, 0.14, false);
        this.playTone(660, 620, 0.04, 'sine', 0.055);
        break;

      case 'scan':
        // Optical LiDAR laser sweep chirp + echo return
        this.playTone(1650, 2450, 0.11, 'sine', 0.11);
        this.playTone(2100, 1480, 0.12, 'sine', 0.07, 0.11);
        break;

      case 'turbo_move':
        // High-thrust twin-tile brushless surge + crisp airflow whoosh
        this.surgeRotors(1.56, 1520, 0.28, false);
        this.playAirBurst(0.24, 620, 1680, 0.16);
        this.playTone(320, 740, 0.16, 'triangle', 0.08);
        break;

      case 'pulse_scan':
        // Wide 3x3 LiDAR harmonic ring sweep
        this.playTone(980, 2680, 0.18, 'sine', 0.12);
        this.playTone(1480, 880, 0.2, 'triangle', 0.08, 0.12);
        break;

      case 'magnet_pull':
        // Electromagnetic tractor hum + crisp cargo clamp snap
        this.surgeRotors(1.26, 920, 0.22, true);
        this.playTone(220, 560, 0.16, 'sawtooth', 0.08);
        this.playTone(1120, 1460, 0.06, 'sine', 0.13, 0.14);
        break;

      case 'solar_charge':
        // Bright photovoltaic resonance chord
        this.playTone(440, 880, 0.24, 'sine', 0.11);
        this.playTone(659.25, 1318.5, 0.26, 'triangle', 0.08, 0.05);
        break;

      case 'sensor_fault':
        // Brief telemetry static chirp
        this.playTone(1420, 620, 0.055, 'square', 0.07);
        this.playTone(980, 1520, 0.045, 'triangle', 0.05, 0.05);
        break;

      case 'cargo_damaged':
        // Crisp glass/ceramic shatter + rotor halt
        this.stopRotor();
        this.playAirBurst(0.18, 3600, 1100, 0.24);
        this.playTone(2400, 820, 0.14, 'triangle', 0.15);
        this.playTone(1750, 540, 0.16, 'sawtooth', 0.12, 0.04);
        break;

      case 'crash':
        // Prop-guard impact thud + rapid rotor stall
        this.stopRotor();
        this.playAirBurst(0.24, 620, 120, 0.34);
        this.playTone(155, 48, 0.26, 'sawtooth', 0.22);
        this.playTone(420, 140, 0.16, 'triangle', 0.14, 0.04);
        break;

      case 'laser_hit':
        // High-voltage arc snap + ESC fault alarm
        this.stopRotor();
        this.playAirBurst(0.22, 2400, 480, 0.26);
        this.playTone(940, 160, 0.24, 'sawtooth', 0.2);
        this.playTone(720, 540, 0.08, 'square', 0.09, 0.16);
        break;

      case 'battery_empty':
        // Authentic LiPo low-voltage double alarm + brushless power-down
        this.stopRotor();
        this.playTone(1680, 1680, 0.065, 'square', 0.11, 0);
        this.playTone(1680, 1680, 0.065, 'square', 0.11, 0.1);
        this.playTone(340, 95, 0.36, 'triangle', 0.16, 0.18);
        break;

      case 'victory':
        // RTH touchdown + clean telemetry mission-complete telemetry triad
        this.stopRotor();
        this.playTone(880, 880, 0.07, 'sine', 0.15, 0.04);
        this.playTone(1108.73, 1108.73, 0.07, 'sine', 0.15, 0.12);
        this.playTone(1318.51, 1318.51, 0.16, 'sine', 0.17, 0.2);
        this.playTone(1760.0, 1760.0, 0.24, 'triangle', 0.14, 0.31);
        break;

      default:
        break;
    }
  }
}

export const soundEngine = new SoundEngine();
