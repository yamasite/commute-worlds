// Minimal WebAudio SFX for game feel.
class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;

  unlock(): void {
    this.ensure();
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
  }

  private ensure(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    this.ctx = new Ctor();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(this.ctx.destination);
    return this.ctx;
  }

  private tone(freq: number, dur: number, type: OscillatorType = 'triangle', gain = 0.12, glideTo?: number): void {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (glideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, glideTo), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private noise(dur: number, freq = 1200, gain = 0.15): void {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(f).connect(g).connect(this.master);
    src.start();
  }

  punch(): void {
    this.noise(0.12, 900, 0.18);
    this.tone(200, 0.1, 'square', 0.08, 90);
  }
  pop(): void {
    this.tone(620, 0.09, 'square', 0.1, 220);
    this.noise(0.06, 1800, 0.1);
  }
  hit(): void {
    this.tone(160, 0.16, 'sawtooth', 0.12, 70);
  }
  coin(): void {
    this.tone(880, 0.08, 'sine', 0.1);
    this.tone(1320, 0.12, 'sine', 0.1);
  }
  honk(): void {
    this.tone(392, 0.18, 'square', 0.1);
    this.tone(330, 0.18, 'square', 0.08);
  }
  plant(): void {
    this.tone(330, 0.1, 'sine', 0.09, 440);
  }
  chime(): void {
    [523, 659, 784].forEach((f, i) => setTimeout(() => this.tone(f, 0.18, 'triangle', 0.1), i * 80));
  }
  travel(): void {
    this.tone(330, 0.16, 'sine', 0.1, 660);
    this.tone(660, 0.2, 'sine', 0.08, 990);
  }
  escape(): void {
    [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => this.tone(f, 0.24, 'triangle', 0.12), i * 90));
  }
}

export const sfx = new Sfx();
