import { SimEventType } from '../types';

const SOUND_PREF_KEY = 'dronlab_sound_enabled_v1';

/**
 * Zero-dependency Web Audio API procedural sound engine for DronLab.
 * Synthesizes rotor hum and physical robotics feedback with no external audio files.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private rotorOscA: OscillatorNode | null = null;
  private rotorOscB: OscillatorNode | null = null;
  private rotorFilter: BiquadFilterNode | null = null;
  private rotorGain: GainNode | null = null;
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
      this.masterGain.gain.setTargetAtTime(on ? 0.32 : 0, this.ctx.currentTime, 0.03);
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
      window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = 0.32;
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
   * Starts a subtle warm filtered dual-oscillator rotor hum while the drone executes a mission.
   */
  startRotor(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    if (!this.rotorOscA) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 260;
      filter.Q.value = 1.4;

      const gain = ctx.createGain();
      gain.gain.value = 0.0001;

      const oscA = ctx.createOscillator();
      oscA.type = 'sawtooth';
      oscA.frequency.value = 92;

      const oscB = ctx.createOscillator();
      oscB.type = 'triangle';
      oscB.frequency.value = 138;

      oscA.connect(filter);
      oscB.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterGain);

      oscA.start();
      oscB.start();

      this.rotorOscA = oscA;
      this.rotorOscB = oscB;
      this.rotorFilter = filter;
      this.rotorGain = gain;
    }

    this.rotorActive = true;
    const now = ctx.currentTime;
    this.rotorGain?.gain.setTargetAtTime(0.11, now, 0.08);
    this.rotorFilter?.frequency.setTargetAtTime(290, now, 0.08);
  }

  stopRotor(): void {
    if (!this.rotorActive || !this.ctx || !this.rotorGain) return;
    this.rotorActive = false;
    const now = this.ctx.currentTime;
    this.rotorGain.gain.setTargetAtTime(0.0001, now, 0.12);
    this.rotorOscA?.frequency.setTargetAtTime(84, now, 0.12);
    this.rotorOscB?.frequency.setTargetAtTime(126, now, 0.12);
  }

  private pulseRotor(freqA: number, freqB: number, filterHz: number, duration = 0.22): void {
    if (!this.ctx || !this.rotorOscA || !this.rotorOscB || !this.rotorFilter || !this.rotorActive) return;
    const now = this.ctx.currentTime;
    this.rotorOscA.frequency.setTargetAtTime(freqA, now, 0.04);
    this.rotorOscB.frequency.setTargetAtTime(freqB, now, 0.04);
    this.rotorFilter.frequency.setTargetAtTime(filterHz, now, 0.04);
    this.rotorOscA.frequency.setTargetAtTime(92, now + duration, 0.09);
    this.rotorOscB.frequency.setTargetAtTime(138, now + duration, 0.09);
    this.rotorFilter.frequency.setTargetAtTime(280, now + duration, 0.09);
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType = 'sine',
    volume = 0.22,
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
    gain.gain.linearRampToValueAtTime(volume, startAt + Math.min(0.015, duration * 0.25));
    gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(startAt);
    osc.stop(startAt + duration + 0.02);
  }

  private playNoiseBurst(duration: number, filterFreq: number, volume = 0.18): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / sampleCount);
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = filterFreq;
    filter.Q.value = 1.2;

    const gain = ctx.createGain();
    gain.gain.value = volume;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    src.start();
  }

  playUiClick(): void {
    this.playTone(540, 620, 0.045, 'triangle', 0.12);
  }

  playBlockSnap(): void {
    this.playTone(380, 520, 0.055, 'triangle', 0.14);
  }

  playEvent(type: SimEventType): void {
    if (!this.enabled) return;

    switch (type) {
      case 'move':
        this.pulseRotor(116, 174, 420, 0.2);
        this.playNoiseBurst(0.14, 420, 0.06);
        break;

      case 'turn':
        this.pulseRotor(104, 156, 350, 0.14);
        this.playTone(290, 350, 0.09, 'sine', 0.08);
        break;

      case 'pickup':
        this.playTone(420, 680, 0.12, 'triangle', 0.2);
        this.playTone(680, 880, 0.1, 'sine', 0.14, 0.08);
        break;

      case 'drop':
        this.playTone(640, 380, 0.12, 'triangle', 0.18);
        this.playTone(260, 220, 0.08, 'sine', 0.12, 0.09);
        break;

      case 'activate':
        this.playTone(320, 480, 0.07, 'square', 0.1);
        this.playTone(520, 780, 0.16, 'triangle', 0.18, 0.06);
        break;

      case 'charge':
        this.playTone(330, 440, 0.14, 'sine', 0.16, 0);
        this.playTone(440, 660, 0.16, 'sine', 0.18, 0.11);
        this.playTone(660, 880, 0.2, 'triangle', 0.16, 0.23);
        break;

      case 'wait':
        this.playTone(460, 440, 0.06, 'sine', 0.09);
        break;

      case 'scan':
        this.playTone(740, 1180, 0.18, 'sine', 0.16);
        this.playTone(1180, 920, 0.14, 'sine', 0.09, 0.12);
        break;

      case 'crash':
        this.stopRotor();
        this.playNoiseBurst(0.24, 240, 0.32);
        this.playTone(145, 58, 0.26, 'sawtooth', 0.24);
        break;

      case 'laser_hit':
        this.stopRotor();
        this.playTone(820, 120, 0.28, 'sawtooth', 0.22);
        this.playNoiseBurst(0.22, 1200, 0.22);
        break;

      case 'battery_empty':
        this.stopRotor();
        this.playTone(420, 120, 0.42, 'triangle', 0.2);
        break;

      case 'victory':
        this.stopRotor();
        this.playTone(523.25, 523.25, 0.16, 'triangle', 0.22, 0);
        this.playTone(659.25, 659.25, 0.16, 'triangle', 0.22, 0.12);
        this.playTone(783.99, 783.99, 0.24, 'triangle', 0.24, 0.24);
        this.playTone(1046.5, 1046.5, 0.34, 'sine', 0.2, 0.36);
        break;

      default:
        break;
    }
  }
}

export const soundEngine = new SoundEngine();
