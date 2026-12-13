// Shutter click and timer beeps, synthesised with Web Audio (no audio files).
// The AudioContext is created on the first user tap, as browsers require.

export function createSound() {
  let ctx = null;

  function context() {
    const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioCtx) return null;
    ctx ??= new AudioCtx();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }

  function tone(frequency, duration, volume = 0.12) {
    const c = context();
    if (!c) return;
    const t0 = c.currentTime;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(volume, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(gain).connect(c.destination);
    osc.start(t0);
    osc.stop(t0 + duration);
  }

  function shutter() {
    const c = context();
    if (!c) return;
    const length = Math.floor(c.sampleRate * 0.07);
    const buffer = c.createBuffer(1, length, c.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3;
    const source = c.createBufferSource();
    const gain = c.createGain();
    gain.gain.value = 0.4;
    source.buffer = buffer;
    source.connect(gain).connect(c.destination);
    source.start();
  }

  return {
    /** Call from a tap handler so later (timer) sounds are allowed to play. */
    unlock: () => void context(),
    beep: (last = false) => tone(last ? 1320 : 880, 0.12),
    shutter,
  };
}
