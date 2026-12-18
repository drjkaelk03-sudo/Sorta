let audioCtx = null;

function ensureAudioContext() {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (AudioContextClass) {
      audioCtx = new AudioContextClass();
    }
  }
  if (audioCtx && (audioCtx.state === 'suspended' || audioCtx.state === 'interrupted')) {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export const initAudio = () => {
  try {
    const ctx = ensureAudioContext();
    if (!ctx) return;

    // Unlock iOS WebKit audio inside a user gesture with a silent 1-sample buffer
    const buffer = ctx.createBuffer(1, 1, 22050);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.start(0);
  } catch {
    // Audio unavailable or blocked by browser policy
  }
};

export const playAudio = (type, isMuted) => {
  if (isMuted) return;
  try {
    const ctx = ensureAudioContext();
    if (!ctx) return;

    const time = ctx.currentTime;
    if (type === 'suspense_hum') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(40, time);
      osc.frequency.linearRampToValueAtTime(70, time + 1.8);
      gain.gain.setValueAtTime(0, time);
      gain.gain.linearRampToValueAtTime(0.4, time + 0.6);
      gain.gain.linearRampToValueAtTime(0, time + 2.0);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(time);
      osc.stop(time + 2.0);
    } else if (type === 'thud_dissonant') {
      [100, 106].forEach((freq) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(freq, time);
        osc.frequency.exponentialRampToValueAtTime(30, time + 0.3);
        gain.gain.setValueAtTime(0.2, time);
        gain.gain.exponentialRampToValueAtTime(0.01, time + 0.3);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(time);
        osc.stop(time + 0.3);
      });
    }
  } catch {
    // Ignore playback errors on restricted devices
  }
};

export const playWinNote = (index, isMuted) => {
  if (isMuted) return;
  try {
    const ctx = ensureAudioContext();
    if (!ctx) return;

    const time = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(440 + index * 110, time);
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(0.3, time + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.01, time + 0.3);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(time);
    osc.stop(time + 0.3);
  } catch {
    // Ignore playback errors on restricted devices
  }
};

export const triggerHaptic = (type) => {
  try {
    if (typeof window !== 'undefined' && window.navigator && window.navigator.vibrate) {
      if (type === 'suspense') window.navigator.vibrate(50);
      if (type === 'success') window.navigator.vibrate([30, 50, 30, 50, 100]);
      if (type === 'error') window.navigator.vibrate([100, 30, 100]);
    }
  } catch {
    // Ignore unsupported vibration API errors
  }
};
