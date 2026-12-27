'use strict';
// Nyckelharpa: the Swedish keyed fiddle, modelled (no recordings). Keys push small wooden pegs against the strings, so
// notes are clean and without vibrato, and twelve sympathetic strings, one for each note of the scale, ring along
// under the bow and go on ringing when it stops. That halo is the sound of the instrument.
// Each note is made once: a bowed tone with bow noise and a key click, through the resonances of the body, feeding the
// twelve strings. What the strings do after the bow lifts is kept apart (ring) and played when the note is let go.
L.nyckel = (() => {
  const SR = 44100, TAU = Math.PI * 2, HOLD = 3, RING = 2.2, LO = 49, HI = 92, hz = p => 440 * 2 ** ((p - 69) / 12);
  // body resonances: [Hz, Q, dB]
  const BODY = [[270, 3, 5], [470, 3.5, 4], [950, 2.5, 3.5], [1750, 2, -3], [2700, 2, 6], [6500, 0.8, -7]];
  function peak(x, [f, Q, db]) {
    const A = 10 ** (db / 40), w = TAU * f / SR, al = Math.sin(w) / (2 * Q), c = -2 * Math.cos(w), a0 = 1 + al / A;
    const b0 = (1 + al * A) / a0, b1 = c / a0, b2 = (1 - al * A) / a0, a2 = (1 - al / A) / a0;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) { const v = x[i], y = b0 * v + b1 * x1 + b2 * x2 - b1 * y1 - a2 * y2; x2 = x1; x1 = v; y2 = y1; y1 = y; x[i] = y; }
  }
  // the same note is the same every time, on every computer
  const random = seed => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2147483648 - 1; };

  function make(p) {
    const f = hz(p), rnd = random(p * 7919), n = Math.floor(SR * HOLD), all = Math.floor(SR * (HOLD + RING)), x = new Float32Array(all);
    // one turn of the bowed string, dull (as the bow bites) and bright (once it has hold)
    const T = 2048, dull = new Float32Array(T + 1), bright = new Float32Array(T + 1);
    for (let h = 1; h * f < 11000 && h <= 60; h++) {
      const bow = 0.35 + 0.65 * Math.abs(Math.sin(Math.PI * h * 0.13)), a = bow / h, b = bow / h ** 1.9;
      for (let i = 0; i <= T; i++) { const s = Math.sin(TAU * h * i / T); bright[i] += a * s; dull[i] += b * s; }
    }
    let ph = 0, drift = 0, amp = 0, hiss = 0, low = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      if (i % 64 === 0) { drift = drift * 0.985 + rnd() * 0.0003; amp = amp * 0.98 + rnd() * 0.012; } // an arm is never quite even
      ph += f / SR * (1 + drift); if (ph >= 1) ph -= 1;
      const u = ph * T, k = Math.floor(u), fr = u - k, on = 1 - Math.exp(-t / 0.022), br = 0.25 + 0.75 * (1 - Math.exp(-t / 0.09));
      const d = dull[k] + (dull[k + 1] - dull[k]) * fr, b = bright[k] + (bright[k + 1] - bright[k]) * fr;
      // rosin: noise that comes with each slip of the string, more of it as the bow starts
      const w = rnd(); hiss += 0.45 * (w - hiss); low += 0.08 * (hiss - low);
      x[i] = (d + (b - d) * br) * on * (1 + amp) + (hiss - low) * (0.05 + 0.22 * Math.exp(-t / 0.05)) * (1.3 - ph) * on;
      if (t < 0.03) x[i] += (hiss * 0.5 + Math.sin(TAU * 1150 * t) * 0.35) * Math.exp(-t / 0.005); // the key
    }
    const off = Math.floor(SR * 0.03); for (let i = 1; i <= off; i++) x[n - i] *= i / off;
    for (const b of BODY) peak(x, b);
    // the sympathetic strings, G3 up to F sharp 4, spread a little from left to right
    const L0 = new Float32Array(all), R0 = new Float32Array(all);
    for (let s = 0; s < 12; s++) {
      const fs = hz(55 + s) * 2 ** (rnd() * 1.5 / 1200), D = SR / fs - 0.5, di = Math.floor(D), fr = D - di, N = di + 2, line = new Float32Array(N);
      const g = 10 ** (-3 / (4.2 * fs)), pan = 0.5 + 0.38 * Math.cos(s * 2.4), gl = Math.cos(pan * Math.PI / 2), gr = Math.sin(pan * Math.PI / 2);
      let at = 0, prev = 0;
      for (let i = 0; i < all; i++) {
        let a = at - di; if (a < 0) a += N; let b = a - 1; if (b < 0) b += N;
        const v = line[a] + (line[b] - line[a]) * fr, y = x[i] * 0.011 + g * 0.5 * (v + prev);
        prev = v; line[at] = y; if (++at === N) at = 0;
        L0[i] += y * gl; R0[i] += y * gr;
      }
    }
    let e = 0, h = 0; for (let i = SR; i < 2.8 * SR; i++) { e += x[i] * x[i]; h += (L0[i] * L0[i] + R0[i] * R0[i]) / 2; }
    // every note equally loud, with the halo well under the bow, stronger on notes the strings answer
    const k = 0.09 / Math.sqrt(e / (1.8 * SR)), hk = k * Math.min(5, 0.55 * Math.sqrt(e / (h || 1)) ** 0.7);
    const buf = new AudioBuffer({ length: n, numberOfChannels: 2, sampleRate: SR }), ring = new AudioBuffer({ length: all - n, numberOfChannels: 2, sampleRate: SR });
    [L0, R0].forEach((H, c) => {
      const o = buf.getChannelData(c), r = ring.getChannelData(c), m = all - n;
      for (let i = 0; i < n; i++) o[i] = x[i] * k + H[i] * hk;
      for (let i = 0; i < m; i++) r[i] = H[n + i] * hk * (1 - i / m) * Math.min(1, i / 300);
    });
    return { buf, ring };
  }
  // every third note; the ones between are a semitone away
  async function build(add) { for (let p = LO; p <= HI; p += 3) { add(p, make(p)); await new Promise(z => setTimeout(z)); } }
  return { name: 'nyckelharpa', label: 'Nyckelharpa', build, make };
})();
