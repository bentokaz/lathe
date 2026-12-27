'use strict';
// Nyckelharpa: the Swedish keyed fiddle. No free recordings of one exist, so it is made from recordings of a real
// violin (VSCO 2, CC0): real bow, real rosin, real strings. What makes it a nyckelharpa is done here:
//  - keys stop the strings, not fingers, so the violinist's vibrato is taken out, by following the pitch and undoing it
//  - it is a bigger instrument than a violin, so each note comes from a higher one slowed down, which moves the body lower
//  - twelve sympathetic strings, one for each note of the scale, are set ringing by the bow and go on when it stops.
//    What they do after the bow lifts is kept apart (ring) and played when the note is let go.
L.nyckel = (() => {
  const TAU = Math.PI * 2, UP = 3, HOLD = 4, RING = 2.8, hz = p => 440 * 2 ** ((p - 69) / 12);
  // body resonances: [type, Hz, Q, dB]
  const BODY = [['highpass', 90, 0.7, 0], ['peaking', 310, 1.6, 3], ['peaking', 850, 1.5, 4], ['peaking', 2300, 1.8, 3.5], ['highshelf', 7000, 0, -4]];
  const random = seed => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2147483648 - 1; };

  // how far the player is from the note, as a fraction, every STEP samples
  const STEP = 16;
  function wander(d, sr, f0) {
    const n = d.length, m = Math.floor(n / STEP), pick = h => {
      // turn the partial down to 0 Hz; what is left of its turning is the vibrato
      const w = TAU * f0 * h / sr, a = 1 - Math.exp(-TAU * (12 + 0.07 * f0 * h) / sr), re = new Float32Array(m), im = new Float32Array(m), s = [0, 0, 0, 0, 0, 0];
      const cw = Math.cos(w), sw = Math.sin(w); let c = 1, q = 0;
      for (let i = 0; i < m * STEP; i++) {
        if (i % 4096 === 0) { c = Math.cos(w * i); q = Math.sin(w * i); }
        s[0] += a * (d[i] * c - s[0]); s[1] += a * (s[0] - s[1]); s[2] += a * (s[1] - s[2]);
        s[3] += a * (-d[i] * q - s[3]); s[4] += a * (s[3] - s[4]); s[5] += a * (s[4] - s[5]);
        const t = c * cw - q * sw; q = c * sw + q * cw; c = t;
        if (i % STEP === STEP - 1) { const k = (i - STEP + 1) / STEP; re[k] = s[2]; im[k] = s[5]; }
      }
      return { h, re, im, lag: 3 / a };
    };
    // three partials vote, each by how strong it is just then, since any one of them can drop out for a moment
    const dev = new Float32Array(m), sum = new Float32Array(m); let top = 0;
    for (const P of [1, 2, 3].map(pick)) {
      const lag = Math.round(P.lag / STEP); // the filter hears everything a little late
      for (let k = Math.max(1, lag); k < m; k++) {
        const x = P.re[k] * P.re[k - 1] + P.im[k] * P.im[k - 1], y = P.im[k] * P.re[k - 1] - P.re[k] * P.im[k - 1], v = P.h * P.h * (P.re[k] ** 2 + P.im[k] ** 2);
        dev[k - lag] += v * L.clamp(Math.atan2(y, x) / (TAU * f0 * P.h / sr * STEP), -0.035, 0.035); sum[k - lag] += v;
      }
    }
    for (const v of sum) top = Math.max(top, v);
    for (let k = 0; k < m; k++) dev[k] = sum[k] > top * 0.02 ? dev[k] / sum[k] : 0;
    return dev;
  }

  function steady(b, src, to) {
    // twice: the second pass catches what the first was too slow to follow
    return even(warp(warp(b.getChannelData(0), b.sampleRate, src, src), b.sampleRate, src, to), b.sampleRate);
  }
  function warp(d, sr, src, to) {
    const dev = wander(d, sr, hz(src)), r = 2 ** ((to - src) / 12), out = new Float32Array(Math.floor((HOLD + (src === to ? 1 : 0)) * sr));
    let x = 1, pk = 0, end = 0;
    for (const v of d) pk = Math.max(pk, Math.abs(v));
    while (x < d.length && Math.abs(d[x]) < pk * 0.02) x++;
    x = Math.max(1, x - sr * 0.004);
    for (let i = 0; i < out.length && x < d.length - 3; i++) {
      const k = Math.floor(x), f = x - k, a = d[k - 1], p = d[k], q = d[k + 1], z = d[k + 2];
      out[i] = p + 0.5 * f * (q - a + f * (2 * a - 5 * p + 4 * q - z + f * (3 * (p - q) + z - a)));
      x += r / (1 + 0.92 * (dev[Math.floor(x / STEP)] || 0)); end = i; // a little is left in: an arm is never quite even
    }
    return out.subarray(0, end + 1);
  }
  function even(out, sr) {
    // vibrato also makes the sound swell and fade; even most of that out once the note is under way
    const W = Math.floor(sr * 0.02), n = out.length, e = []; for (let i = 0; i + W <= n; i += W) { let s = 0; for (let j = 0; j < W; j++) s += out[i + j] ** 2; e.push(Math.sqrt(s / W) + 1e-6); }
    const avg = (k, w) => { let s = 0, c = 0; for (let j = Math.max(0, k - w); j <= Math.min(e.length - 1, k + w); j++) { s += e[j]; c++; } return s / c; };
    const g = e.map((_, k) => k < 12 ? 1 : L.clamp((avg(k, 14) / avg(k, 1)) ** 0.7, 0.6, 1.6));
    for (let i = 0; i < n; i++) { const u = L.clamp(i / W - 0.5, 0, g.length - 1), k = Math.floor(u), k2 = Math.min(g.length - 1, k + 1); out[i] *= g[k] + (g[k2] - g[k]) * (u - k); }
    return out;
  }

  // one tap on all twelve sympathetic strings, G3 up to F sharp 4, spread a little from left to right
  let tap = null;
  function strings(sr) {
    if (tap && tap.sampleRate === sr) return tap;
    const n = Math.floor(sr * RING), rnd = random(77); tap = new AudioBuffer({ length: n, numberOfChannels: 2, sampleRate: sr });
    const A = tap.getChannelData(0), B = tap.getChannelData(1);
    for (let s = 0; s < 12; s++) {
      const f = hz(55 + s) * 2 ** (rnd() * 4 / 1200), pan = 0.5 + 0.38 * Math.cos(s * 2.4), gl = Math.cos(pan * Math.PI / 2), gr = Math.sin(pan * Math.PI / 2);
      for (let h = 1; h <= 14; h++) {
        const w = TAU * f * h * Math.sqrt(1 + 0.00008 * h * h) / sr, g = 10 ** (-3 / ((6 / (1 + 0.2 * h)) * sr)), c = 2 * g * Math.cos(w), ph = rnd() * Math.PI, a = (0.6 + 0.4 * Math.abs(rnd())) / h ** 0.6;
        let y1 = a * Math.sin(ph), y2 = a * Math.sin(ph - w) / g;
        for (let i = 0; i < n; i++) { const y = c * y1 - g * g * y2; y2 = y1; y1 = y; A[i] += y * gl; B[i] += y * gr; }
      }
    }
    for (let i = 0; i < n; i++) { const k = 1 - i / n; A[i] *= k; B[i] *= k; }
    return tap;
  }

  async function note(b, src, to) {
    const sr = b.sampleRate, x = steady(b, src, to), n = x.length, all = n + Math.floor(sr * RING), rnd = random(src * 7919);
    let lv = 0; for (let i = 0; i < n; i++) lv += x[i] * x[i]; lv = Math.sqrt(lv / n);
    let hiss = 0; for (let i = 0; i < sr * 0.04; i++) { hiss += 0.15 * (rnd() - hiss); x[i] += hiss * lv * 1.6 * Math.exp(-i / sr / 0.007); } // the wooden key
    const off = Math.floor(sr * 0.03); for (let i = 1; i <= off; i++) x[n - i] *= i / off;
    const c = new OfflineAudioContext(3, all, sr), s = c.createBufferSource(), sb = c.createBuffer(1, n, sr), M = c.createChannelMerger(3), S = c.createChannelSplitter(2), V = c.createConvolver();
    sb.getChannelData(0).set(x); s.buffer = sb; let end = s;
    for (const [type, f, q, g] of BODY) { const e = c.createBiquadFilter(); e.type = type; e.frequency.value = f; e.Q.value = q; e.gain.value = g; end = end.connect(e); }
    V.normalize = false; V.buffer = strings(sr);
    end.connect(M, 0, 0); end.connect(V).connect(S); S.connect(M, 0, 1); S.connect(M, 1, 2); M.connect(c.destination); s.start();
    const o = await c.startRendering(), D = [0, 1, 2].map(i => o.getChannelData(i));
    let e = 0, h = 0; for (let i = Math.floor(n * 0.25); i < n * 0.9; i++) { e += D[0][i] ** 2; h += (D[1][i] ** 2 + D[2][i] ** 2) / 2; }
    return { to, sr, n, all, D, dry: Math.sqrt(e / (n * 0.65)), halo: Math.sqrt(h / (n * 0.65)) };
  }

  // decode(note, strength) gives the violin recording. add(pitch, strength, { buf, ring }) takes each finished note.
  async function build(decode, notes, add) {
    const jobs = [];
    for (const p of notes) for (const l of [0, 1]) jobs.push([p, l, p - UP]);
    for (const l of [0, 1]) jobs.push([notes[0], l, notes[0] - 7]); // the lowest string
    const made = [];
    await Promise.all(jobs.map(async ([p, l, to]) => { try { const b = await decode(p, l); if (b) made.push({ l, ...await note(b, p, to) }); } catch { /* one missing note is filled by its neighbours */ } }));
    // some notes set the strings going more than others; keep that, but not so much that any note is dry or drowned
    const ans = made.map(m => m.halo / m.dry).sort((a, b) => a - b), mid = ans[ans.length >> 1] || 1;
    for (const m of made) {
      const k = (m.l ? 0.09 : 0.075) / m.dry, hk = k * 0.2 * (m.halo / m.dry / mid) ** -0.6 / mid, { sr, n, all, D } = m;
      const buf = new AudioBuffer({ length: n, numberOfChannels: 2, sampleRate: sr }), ring = new AudioBuffer({ length: all - n, numberOfChannels: 2, sampleRate: sr });
      for (const c of [0, 1]) {
        const o = buf.getChannelData(c), r = ring.getChannelData(c), H = D[c + 1];
        for (let i = 0; i < n; i++) o[i] = D[0][i] * k + H[i] * hk;
        for (let i = 0; i < r.length; i++) r[i] = H[n + i] * hk * Math.min(1, i / 300);
      }
      add(m.to, m.l, { buf, ring });
    }
  }
  return { name: 'nyckelharpa', label: 'Nyckelharpa', build, wander };
})();
