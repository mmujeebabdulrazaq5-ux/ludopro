/** Soft background music made live with Web Audio (no audio files): a slow Am - F - C - G loop. */
class MusicEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private timer: number | null = null;
  private nextTime = 0;
  private step = 0;
  private wanted = false;
  private unlock: (() => void) | null = null;
  private onVis: (() => void) | null = null;

  private readonly chords = [
    [220.0, 261.63, 329.63],   // Am
    [174.61, 220.0, 261.63],   // F
    [261.63, 329.63, 392.0],   // C
    [196.0, 246.94, 293.66]    // G
  ];

  private ensure(): AudioContext | null {
    if (!this.ctx) {
      const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
      const Ctor = w.AudioContext || w.webkitAudioContext;
      if (!Ctor) return null;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.55;
      this.master.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  setEnabled(on: boolean) {
    this.wanted = on;
    if (on) this.start(); else this.stop();
  }

  private start() {
    if (this.timer !== null) return;
    const ctx = this.ensure();
    if (!ctx) return;
    // phones only allow sound after a tap: resume on the first touch if needed
    const resume = () => { void ctx.resume().catch(() => undefined); };
    resume();
    if (ctx.state !== 'running' && !this.unlock) {
      this.unlock = () => { resume(); if (this.unlock) { document.removeEventListener('pointerdown', this.unlock); this.unlock = null; } };
      document.addEventListener('pointerdown', this.unlock);
    }
    this.onVis = () => { if (document.hidden) void ctx.suspend().catch(() => undefined); else if (this.wanted) resume(); };
    document.addEventListener('visibilitychange', this.onVis);
    this.nextTime = ctx.currentTime + 0.15;
    this.timer = window.setInterval(() => this.schedule(), 250);
  }

  private stop() {
    if (this.timer !== null) { window.clearInterval(this.timer); this.timer = null; }
    if (this.unlock) { document.removeEventListener('pointerdown', this.unlock); this.unlock = null; }
    if (this.onVis) { document.removeEventListener('visibilitychange', this.onVis); this.onVis = null; }
    if (this.ctx && this.master) {
      const now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setTargetAtTime(0.0001, now, 0.15);        // fade out
      window.setTimeout(() => { if (!this.wanted && this.ctx) void this.ctx.suspend().catch(() => undefined); }, 600);
    }
  }

  private note(freq: number, when: number, dur: number, gain: number, type: OscillatorType) {
    if (!this.ctx || !this.master) return;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(gain, when + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    o.connect(g); g.connect(this.master);
    o.start(when); o.stop(when + dur + 0.05);
  }

  private schedule() {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    if (this.master.gain.value < 0.3) this.master.gain.setTargetAtTime(0.55, ctx.currentTime, 0.1);
    const stepLen = 0.5;
    while (this.nextTime < ctx.currentTime + 1.2) {
      const chord = this.chords[Math.floor(this.step / 8) % this.chords.length];
      const pattern = [0, 1, 2, 1, 2, 1, 0, 1];
      const idx = pattern[this.step % 8];
      this.note(chord[idx] * 2, this.nextTime, 0.7, 0.05, 'triangle');          // arpeggio
      if (this.step % 8 === 0) {
        this.note(chord[0] / 2, this.nextTime, 3.6, 0.09, 'sine');              // bass
        chord.forEach(f => this.note(f, this.nextTime, 3.6, 0.025, 'sine'));    // soft pad
      }
      this.nextTime += stepLen;
      this.step += 1;
    }
  }
}

export const music = new MusicEngine();
