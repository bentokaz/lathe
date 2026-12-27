'use strict';
L.engine = (() => {
  let E_autoAt;
  const { clamp } = L;

  // ---------- graph (works for live and offline contexts) ----------
  function noiseBuffer(c) {
    const b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }
  function impulse(g, size) {
    const key = size.toFixed(1);
    if (g.ir[key]) return g.ir[key];
    const c = g.ctx, n = Math.floor(c.sampleRate * size), b = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3;
    }
    return g.ir[key] = b;
  }
  // Warm: soft saturation. Hard: clipped flat, like an overdriven amp. Fuzz: lopsided and buzzy.
  // Crush: fewer volume steps, the gritty sound of old samplers and game consoles.
  function distCurve(amt, mode = 'Warm') {
    const n = mode === 'Crush' ? 8192 : 2048, c = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = i * 2 / (n - 1) - 1;
      if (mode === 'Hard') { const k = 1 + amt * 40; c[i] = 0.8 * Math.max(-1, Math.min(1, x * k)); }
      else if (mode === 'Fuzz') { const k = 2 + amt * 60; c[i] = x >= 0 ? 0.8 * (1 - Math.exp(-x * k)) : -0.55 * (1 - Math.exp(x * k * 0.35)); }
      else if (mode === 'Crush') { const steps = 2 ** Math.round(10 - amt * 8.5); c[i] = 0.75 * Math.max(-1, Math.min(1, Math.round(x * (3 + amt * 12) * steps) / steps)); }
      else { const k = amt * 60; c[i] = (1 + k) * x / (1 + k * Math.abs(x)); }
    }
    return c;
  }

  // Reverb is a send: each track feeds the room at its reverb level, after its own volume, pan and muffle (so the
  // echoes follow them). Tracks with the same room size share one room; a room for each track was by far the
  // heaviest part of the mix, enough to make long songs stutter and exports crawl.
  // When the room was part of the track it made the track stereo, so the panner let the dry sound through at full
  // level rather than at 0.71 a side; a track with reverb on is still made stereo there, so songs sound as they did.
  function reverbSend(g, n, size) {
    const key = size == null ? null : size.toFixed(1);
    if (n._room === key) return;
    if (n._room != null) {
      const old = g.rooms.get(n._room);
      try { n.rWet.disconnect(old.conv); } catch { /* not connected */ }
      if (--old.users === 0) { old.conv.disconnect(); g.rooms.delete(n._room); }
    }
    n._room = key;
    if (key == null) return;
    let room = g.rooms.get(key);
    if (!room) {
      room = { conv: g.ctx.createConvolver(), users: 0 };
      room.conv.buffer = impulse(g, size);
      room.conv.connect(g.master);
      g.rooms.set(key, room);
    }
    room.users++;
    n.rWet.connect(room.conv);
  }

  function makeGraph(c, proj) {
    const g = { ctx: c, tracks: new Map(), noise: noiseBuffer(c), ir: {}, rooms: new Map(), live: new Set() };
    g.master = c.createGain();
    g.limiter = c.createDynamicsCompressor();
    Object.assign(g.limiter.threshold, { value: -2 }); g.limiter.knee.value = 0;
    g.limiter.ratio.value = 20; g.limiter.attack.value = 0.002; g.limiter.release.value = 0.12;
    g.an = c.createAnalyser(); g.an.fftSize = 512;
    g.master.connect(g.limiter).connect(g.an).connect(c.destination);
    proj.tracks.forEach(t => addTrack(g, t));
    syncAll(g, proj);
    return g;
  }

  function addTrack(g, t) {
    const c = g.ctx, bq = (type, f, q) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; if (q) b.Q.value = q; return b; };
    const n = {
      in: c.createGain(), lo: bq('lowshelf', 180), mid: bq('peaking', 1100, 0.8), hi: bq('highshelf', 4500),
      shaper: c.createWaveShaper(), comp: c.createDynamicsCompressor(),
      dIn: c.createGain(), delay: c.createDelay(4), dFb: c.createGain(), dWet: c.createGain(), dOut: c.createGain(),
      rWet: c.createGain(),
      cIn: c.createGain(), cDel: c.createDelay(0.1), cLfo: c.createOscillator(), cDepth: c.createGain(), cWet: c.createGain(), cOut: c.createGain(),
      flt: bq('lowpass', 20000, 0.7), pan: c.createStereoPanner(), vol: c.createGain(), duck: c.createGain(), auto: c.createGain(), an: c.createAnalyser(),
      bend: c.createConstantSource(),
    };
    // pitch bend, in cents: every note on the track follows it
    n.bend.offset.value = 0; n.bend.start(); n.in._bend = n.bend;
    n.an.fftSize = 512; n.shaper.oversample = '2x';
    n.lo.connect(n.mid).connect(n.hi);
    n.dIn.connect(n.dOut); n.dIn.connect(n.delay); n.delay.connect(n.dFb).connect(n.delay); n.delay.connect(n.dWet).connect(n.dOut);
    // chorus: a short delay whose length is swept by a slow oscillator, mixed with the dry signal
    n.cIn.connect(n.cOut); n.cIn.connect(n.cDel).connect(n.cWet).connect(n.cOut);
    n.cLfo.connect(n.cDepth).connect(n.cDel.delayTime); n.cDel.delayTime.value = 0.018; n.cLfo.start();
    n.flt.connect(n.pan); n.pan.connect(n.vol); n.vol.connect(n.duck).connect(n.auto); n.auto.connect(n.an); n.auto.connect(g.master); n.auto.connect(n.rWet);
    g.tracks.set(t.id, n);
  }

  // Applies track settings to its nodes. rewire rebuilds the insert chain (needed when an effect is toggled).
  function syncTrack(g, proj, t, rewire) {
    const n = g.tracks.get(t.id); if (!n) return;
    const f = t.fx, now = g.ctx.currentTime;
    if (rewire) {
      [n.in, n.hi, n.shaper, n.comp, n.cOut, n.dOut].forEach(x => x.disconnect());
      let cur = n.in;
      if (f.eq.on) { cur.connect(n.lo); cur = n.hi; }
      if (f.dist.on) { cur.connect(n.shaper); cur = n.shaper; }
      if (f.comp.on) { cur.connect(n.comp); cur = n.comp; }
      if (f.chorus.on) { cur.connect(n.cIn); cur = n.cOut; }
      if (f.delay.on) { cur.connect(n.dIn); cur = n.dOut; }
      cur.connect(n.flt);
    }
    n.lo.gain.value = f.eq.low; n.mid.gain.value = f.eq.mid; n.hi.gain.value = f.eq.high;
    if (n._amt !== f.dist.amt || n._mode !== f.dist.mode) { n.shaper.curve = distCurve(f.dist.amt, f.dist.mode); n._amt = f.dist.amt; n._mode = f.dist.mode; }
    if (!f.duck || !f.duck.on) { n.duck.gain.cancelScheduledValues(0); n.duck.gain.value = 1; }
    n.comp.threshold.value = f.comp.thr; n.comp.ratio.value = f.comp.ratio;
    n.delay.delayTime.setTargetAtTime(clamp(f.delay.time * 60 / proj.bpm, 0.01, 4), now, 0.03);
    n.cLfo.frequency.value = f.chorus.rate; n.cDepth.gain.value = f.chorus.depth * 0.006; n.cWet.gain.value = f.chorus.mix;
    n.dFb.gain.value = f.delay.fb;
    reverbSend(g, n, f.reverb.on ? f.reverb.size : null);
    n.pan.channelCountMode = f.reverb.on ? 'explicit' : 'clamped-max';
    // One sound in the recorded kit is stereo, and while one was sounding the whole drum track jumped 3 dB (the
    // panner passes stereo at full level, mono at 0.71 a side). Drums are mixed to mono so the kit stays level.
    n.in.channelCountMode = t.type === 'drums' ? 'explicit' : 'max'; n.in.channelCount = t.type === 'drums' ? 1 : 2;
    // settings with drawn automation follow it instead (scheduleAuto, autoHold)
    for (const k in AUTO) if (!autoPts(t, k)) AUTO[k].prm(n).setTargetAtTime(AUTO[k].val(AUTO[k].def(t)), now, 0.02);
    if (autoPts(t, 'bend')) n.in._bendOn = true;
    const solo = proj.tracks.some(x => x.solo), silent = t.mute || (solo && !t.solo);
    n.vol.gain.setTargetAtTime(silent ? 0 : L.gain(t.vol), now, 0.015);
  }
  function syncAll(g, proj, rewire = true) {
    proj.tracks.forEach(t => syncTrack(g, proj, t, rewire));
    g.master.gain.setTargetAtTime(L.gain(proj.master.vol), g.ctx.currentTime, 0.015);
  }

  // ---------- voices ----------
  // A note follows its track's pitch bend while it sounds, and lets go when it ends (or the graph would keep it alive).
  // Only on tracks that use bend: following it makes every oscillator work out its pitch sample by sample.
  const bendOn = (dest, src) => { if (dest._bend && dest._bendOn) { dest._bend.connect(src.detune); src._bent = true; } };
  const bendOff = (dest, src) => { if (src._bent) try { dest._bend.disconnect(src.detune); } catch { /* already gone */ } };
  // a finished note lets go of the track too; otherwise its silent filter and envelope stay in the mix and are still worked on
  const free = (...nodes) => { for (const x of nodes) try { x.disconnect(); } catch { /* already gone */ } };
  function synthVoice(g, dest, I, pitch, vel, t) {
    const c = g.ctx, f = 440 * 2 ** ((pitch - 69) / 12), amp = c.createGain(), flt = c.createBiquadFilter();
    const mk = (type, freq, det, lvl) => {
      const o = c.createOscillator(), og = c.createGain();
      o.type = type; o.frequency.value = freq; o.detune.value = det; og.gain.value = lvl;
      o.connect(og).connect(flt); o.start(t);
      return o;
    };
    const oscs = [mk(I.o1, f, 0, 1 - I.mix)];
    if (I.mix > 0.01) oscs.push(mk(I.o2, f * 2 ** I.o2oct, I.o2det, I.mix));
    oscs.forEach(o => bendOn(dest, o));
    const peak = Math.min(18000, I.cut * 2 ** (I.env * 5)), lvl = vel * 0.2;
    flt.type = 'lowpass'; flt.Q.value = I.res;
    flt.frequency.setValueAtTime(peak, t);
    flt.frequency.setTargetAtTime(I.cut + (peak - I.cut) * I.s, t + I.a, I.d / 3);
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(lvl, t + I.a);
    amp.gain.setTargetAtTime(lvl * I.s, t + I.a, I.d / 3);
    flt.connect(amp).connect(dest);
    const v = {
      release(tr, live) {
        const p = amp.gain;
        if (p.cancelAndHoldAtTime) p.cancelAndHoldAtTime(tr);
        else if (live) { p.cancelScheduledValues(tr); p.setValueAtTime(p.value, tr); }
        else tr = Math.max(tr, t + I.a + 0.005);
        p.setTargetAtTime(0, tr, I.r / 4);
        oscs.forEach(o => o.stop(tr + I.r * 1.6 + 0.05));
      },
      kill() {
        const now = c.currentTime;
        amp.gain.cancelScheduledValues(now); amp.gain.setTargetAtTime(0, now, 0.008);
        oscs.forEach(o => { try { o.stop(now + 0.06); } catch { /* already stopped */ } });
      },
    };
    oscs[0].onended = () => { g.live.delete(v); oscs.forEach(o => bendOff(dest, o)); free(amp); };
    g.live.add(v);
    return v;
  }

  // Sampled instrument voice: nearest decoded note, repitched.
  function sampVoice(g, dest, I, pitch, vel, t) {
    const hit = L.lib.sample(I.sf, pitch, I.font, vel);
    if (!hit) return { release() {}, kill() {} };
    const c = g.ctx, s = c.createBufferSource(), tone = c.createBiquadFilter(), amp = c.createGain(), r = I.r ?? 0.3, a = I.a ?? 0.004;
    s.buffer = hit.buf; s.playbackRate.value = 2 ** ((pitch - hit.base) / 12);
    if (hit.loop) { s.loop = true; s.loopStart = hit.loop[0]; s.loopEnd = hit.loop[1]; }
    // softer notes are also duller, as on a real instrument
    tone.type = 'lowpass'; tone.Q.value = 0; tone.frequency.value = hit.layered ? 6000 + vel * 14000 : 700 + vel * vel * 17000; // recordings of soft playing are dull enough already
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(vel * hit.norm * (I.gain ?? 1), t + a);
    s.connect(tone).connect(amp).connect(dest); s.start(t, hit.lead); bendOn(dest, s);
    const v = {
      release(tr) { tr = Math.max(tr, t + 0.01); if (tr < t + a) amp.gain.cancelAndHoldAtTime?.(tr); amp.gain.setTargetAtTime(0, tr, r / 4); s.stop(tr + r * 1.6 + 0.05); if (hit.ring && !ring) ringOut(tr); },
      kill() { for (const x of [s, ring]) try { x && x.stop(); } catch { /* not started */ } },
    };
    // strings that go on ringing after the note is let go (the nyckelharpa's sympathetic strings)
    let ring = null;
    function ringOut(tr) {
      const rg = c.createGain(); ring = c.createBufferSource();
      ring.buffer = hit.ring; ring.playbackRate.value = s.playbackRate.value; rg.gain.value = vel * hit.norm * (I.gain ?? 1) * Math.min(1, (tr - t) / 0.4);
      ring.connect(rg).connect(dest); ring.start(tr);
      ring.onended = () => { g.live.delete(v); free(rg); };
    }
    s.onended = () => { if (!ring) g.live.delete(v); bendOff(dest, s); free(amp); };
    g.live.add(v);
    return v;
  }
  // Plucked string (Karplus-Strong): a short burst of noise circulates through a delay one period long,
  // losing a little top end each pass, which is how a real string's tone darkens as it rings.
  const plucks = new Map();
  let pluckRR = 0;
  function pluckBuffer(c, P, pitch, vb, rr) {
    const key = [c.sampleRate, P.bright, P.decay, P.pos, pitch, vb, rr].join('|');
    if (plucks.has(key)) return plucks.get(key);
    const sr = c.sampleRate, f = 440 * 2 ** ((pitch - 69) / 12), len = Math.floor(sr * Math.min(8, P.decay * 1.3 + 0.2));
    const b = c.createBuffer(1, len, sr), y = b.getChannelData(0);
    const D = sr / f - 0.5, di = Math.floor(D), fr = D - di, N = Math.max(2, Math.round(sr / f));
    const g = Math.pow(10, -3 / (P.decay * f)); // loss per pass: 60 dB down after P.decay seconds
    // the pluck: noise, softened by a low-pass (finger or pick), notched by where along the string it is plucked
    const alpha = Math.min(0.98, Math.max(0.04, 0.08 + 0.85 * P.bright * (0.55 + 0.25 * vb))), raw = new Float32Array(N), exc = new Float32Array(N);
    let lp = 0, mean = 0;
    for (let i = 0; i < N; i++) { lp += alpha * (Math.random() * 2 - 1 - lp); raw[i] = lp; }
    const at = Math.max(1, Math.round(N * P.pos));
    for (let i = 0; i < N; i++) { exc[i] = raw[i] - (i >= at ? raw[i - at] : 0); mean += exc[i] / N; }
    let prev = 0, peak = 0;
    for (let n = 0; n < len; n++) {
      const i0 = n - di, d0 = i0 >= 0 ? y[i0] : 0, d1 = i0 - 1 >= 0 ? y[i0 - 1] : 0;
      const del = d0 + (d1 - d0) * fr;
      y[n] = (n < N ? exc[n] - mean : 0) + g * 0.5 * (del + prev);
      prev = del;
      const a = Math.abs(y[n]); if (a > peak) peak = a;
    }
    const k = peak ? 0.4 / peak : 0, fade = Math.floor(sr * 0.05);
    for (let n = 0; n < len; n++) y[n] *= k * (n > len - fade ? (len - n) / fade : 1);
    if (plucks.size > 600) plucks.delete(plucks.keys().next().value);
    plucks.set(key, b);
    return b;
  }
  function pluckVoice(g, dest, I, pitch, vel, t) {
    const c = g.ctx, P = I.pluck, r = I.r ?? 0.15;
    const s = c.createBufferSource(), hp = c.createBiquadFilter(), body = c.createBiquadFilter(), tone = c.createBiquadFilter(), amp = c.createGain();
    s.buffer = pluckBuffer(c, P, pitch, vel < 0.45 ? 0 : vel < 0.8 ? 1 : 2, pluckRR++ % 2);
    hp.type = 'highpass'; hp.frequency.value = P.hp || 70;
    body.type = 'peaking'; body.frequency.value = P.body || 200; body.Q.value = 1.3; body.gain.value = P.body ? 5 : 0;
    tone.type = 'lowpass'; tone.frequency.value = P.tone || 8000; tone.Q.value = 0.5;
    amp.gain.setValueAtTime(vel * (I.gain ?? 1), t);
    s.connect(hp).connect(body).connect(tone).connect(amp).connect(dest); s.start(t); bendOn(dest, s);
    const v = {
      release(tr) { tr = Math.max(tr, t + 0.02); amp.gain.setTargetAtTime(0, tr, r / 4); s.stop(tr + r * 1.6 + 0.05); },
      kill() { try { s.stop(); } catch { /* not started */ } },
    };
    s.onended = () => { g.live.delete(v); bendOff(dest, s); free(amp); };
    g.live.add(v);
    return v;
  }
  // Sampler: any sound (a file or a recording), played higher or lower than its own pitch (root) on each key.
  // Held: it stops when the key is let go (and can loop while held). Whole sound: it always plays to its end.
  const peaks = new WeakMap();
  const peakOf = b => {
    if (peaks.has(b)) return peaks.get(b);
    let m = 0; for (let c = 0; c < b.numberOfChannels; c++) { const d = b.getChannelData(c); for (let i = 0; i < d.length; i += 4) { const v = Math.abs(d[i]); if (v > m) m = v; } }
    peaks.set(b, m || 1); return m || 1;
  };
  function smpVoice(g, dest, I, pitch, vel, t) {
    // an instrument made from several recorded notes plays the one nearest the key; each knows its exact pitch and loop
    let z = null;
    if (I.zones && I.zones.length) for (const q of I.zones) if (L.buffers.get(q.id) && (!z || Math.abs(q.root - pitch) < Math.abs(z.root - pitch))) z = q;
    const buf = L.buffers.get(z ? z.id : I.smp);
    if (!buf) return { release() {}, kill() {} };
    const c = g.ctx, s = c.createBufferSource(), amp = c.createGain(), a = I.a ?? 0.005, r = I.r ?? 0.3, start = z ? 0 : Math.min(I.start || 0, buf.duration - 0.01);
    s.buffer = buf; s.playbackRate.value = 2 ** ((pitch - (z ? z.root : I.root ?? 60)) / 12);
    if (I.loop && I.mode !== 'shot') {
      if (z) { if (z.ls != null) { s.loop = true; s.loopStart = z.ls; s.loopEnd = z.le; } }
      else { s.loop = true; s.loopStart = start; s.loopEnd = buf.duration; }
    }
    const lvl = vel * 0.5 / peakOf(buf) * (I.gain ?? 1);
    amp.gain.setValueAtTime(0, t); amp.gain.linearRampToValueAtTime(lvl, t + a);
    s.connect(amp).connect(dest); s.start(t, start); bendOn(dest, s);
    const v = {
      release(tr) {
        if (I.mode === 'shot') return;
        tr = Math.max(tr, t + a + 0.005); amp.gain.setTargetAtTime(0, tr, r / 4); s.stop(tr + r * 1.6 + 0.05);
      },
      kill() { try { s.stop(); } catch { /* not started */ } },
    };
    s.onended = () => { g.live.delete(v); bendOff(dest, s); free(amp); };
    g.live.add(v);
    return v;
  }
  const voice = (g, dest, I, pitch, vel, t) => (I.smp ? smpVoice : I.sf ? sampVoice : I.pluck ? pluckVoice : synthVoice)(g, dest, I, pitch, vel, t);

  // A looped clip plays its first `loop` beats over and over until its length runs out.
  const content = c => c.loop || c.len;
  const segments = c => {
    if (!c.loop) return [c];
    const out = [];
    for (let r = 0; r * c.loop < c.len - 1e-9; r++) out.push({ ...c, start: c.start + r * c.loop, len: Math.min(c.loop, c.len - r * c.loop) });
    return out;
  };
  // Chords on strummed instruments: each string a few milliseconds after the last, low to high
  // (on the off-beat eighth notes, high to low, like an up-strum).
  function strumOffsets(c, st) {
    const m = new Map(), groups = {};
    c.notes.forEach(n => (groups[n.s.toFixed(3)] ||= []).push(n));
    for (const arr of Object.values(groups)) {
      if (arr.length < 2) continue;
      arr.sort((x, y) => x.p - y.p);
      const up = Math.round(arr[0].s * 2) % 2 === 1;
      arr.forEach((n, i) => m.set(n, (up ? arr.length - 1 - i : i) * st));
    }
    return m;
  }

  // A hit from the recorded kit. Each one is tuned a few cents differently, as no two real hits are the same.
  function sampledHit(g, dest, I, lane, vel, t, s, K) {
    const c = g.ctx, src = c.createBufferSource(), amp = c.createGain(), d = I.decay ?? 1;
    src.buffer = s.buf;
    src.playbackRate.value = 2 ** (((I.tune || 0) / 3 + (Math.random() - 0.5) * 0.12) / 12);
    amp.gain.setValueAtTime(s.gain * (0.72 + 0.28 * vel), t);
    // short-decay kits damp each drum early (the crash rings longer)
    if (d < 0.95) amp.gain.setTargetAtTime(0, t + 0.03 + s.buf.duration * (lane === 7 ? 0.5 : 0.22) * d, 0.07 * d);
    let last = amp;
    if (K.lp || K.hs) {
      const f = c.createBiquadFilter();
      if (K.lp) { f.type = 'lowpass'; f.frequency.value = K.lp; } else { f.type = 'highshelf'; f.frequency.value = 5000; f.gain.value = K.hs; }
      amp.connect(f); last = f;
    }
    if (K.drive) { const sh = c.createWaveShaper(), trim = c.createGain(); sh.curve = g.hitCurve ||= distCurve(K.drive, 'Warm'); trim.gain.value = 0.28; last.connect(sh).connect(trim); last = trim; }
    last.connect(dest);
    src.connect(amp); src.start(t);
    // a closed hi-hat cuts off an open one that is still ringing, as on a real kit
    if (lane === 3 && dest._oh && dest._oh.t < t) dest._oh.amp.gain.setTargetAtTime(0, t, 0.012);
    if (lane === 4) dest._oh = { amp, t };
    const v = { kill() { try { src.stop(); } catch { /* not started */ } } };
    src.onended = () => { g.live.delete(v); free(last, amp); };
    g.live.add(v);
  }

  // A hard, distorted kick: a sine dropping fast from a high pitch, driven into clipping so it punches through.
  function hardKick(g, dest, I, vel, t) {
    const c = g.ctx, d = I.decay ?? 1, tune = 2 ** ((I.tune || 0) / 12), o = c.createOscillator(), a = c.createGain(), pre = c.createGain(), sh = c.createWaveShaper(), lp = c.createBiquadFilter(), out = c.createGain();
    o.frequency.setValueAtTime(320 * tune, t); o.frequency.exponentialRampToValueAtTime(52 * tune, t + 0.075); o.frequency.exponentialRampToValueAtTime(44 * tune, t + 0.4 * d);
    a.gain.setValueAtTime(1, t); a.gain.setTargetAtTime(0.55, t + 0.04, 0.08); a.gain.setTargetAtTime(0, t + 0.22 * d, 0.07 * d);
    pre.gain.value = 5; sh.curve = g.kickCurve ||= distCurve(0.5, 'Warm');
    lp.type = 'lowpass'; lp.frequency.value = 7000; out.gain.value = 0.4 * vel;
    o.connect(a).connect(pre).connect(sh).connect(lp).connect(out).connect(dest);
    o.start(t); o.stop(t + 0.7 * d + 0.3);
    const v = { kill() { try { o.stop(); } catch { /* not started */ } } };
    o.onended = () => { g.live.delete(v); free(out); };
    g.live.add(v);
  }

  function drumHit(g, dest, I, lane, vel, t) {
    const K = L.lib && L.lib.acoustic(I.preset);
    if (K && K.hardKick && lane === 0) return hardKick(g, dest, I, vel, t);
    const s = K && L.lib.drum(lane, vel);
    if (s) return sampledHit(g, dest, I, lane, vel, t, s, K);
    const c = g.ctx, d = I.decay, tune = 2 ** (I.tune / 12), out = c.createGain();
    out.gain.value = vel; out.connect(dest);
    let alive = 0;
    const done = () => { if (--alive === 0) free(out); }, track = src => { alive++; src.onended = done; };
    const env = (peak, dec) => {
      const a = c.createGain();
      a.gain.setValueAtTime(peak, t); a.gain.exponentialRampToValueAtTime(0.001, t + dec);
      a.connect(out); return a;
    };
    const osc = (type, f0, f1, ft, dec, peak) => {
      const o = c.createOscillator();
      o.type = type; o.frequency.setValueAtTime(f0 * tune, t);
      if (f1) o.frequency.exponentialRampToValueAtTime(f1 * tune, t + ft);
      o.connect(env(peak, dec)); o.start(t); o.stop(t + dec + 0.02); track(o);
    };
    const noise = (ftype, freq, dec, peak, q) => {
      const s = c.createBufferSource(), fl = c.createBiquadFilter();
      s.buffer = g.noise; s.loop = true; fl.type = ftype; fl.frequency.value = freq * (ftype === 'bandpass' ? tune : 1);
      if (q) fl.Q.value = q;
      const e = env(peak, dec);
      s.connect(fl).connect(e); s.start(t, Math.random()); s.stop(t + dec + 0.05); track(s);
      return e;
    };
    switch (lane) {
      case 0: osc('sine', 165, 42, 0.11, 0.5 * d, 1); osc('triangle', 900, 90, 0.02, 0.03, 0.3); break;
      case 1: osc('triangle', 225, 150, 0.06, 0.12 * d, 0.5); noise('bandpass', 2300, 0.2 * d, 0.75, 0.6); break;
      case 2: {
        const e = noise('bandpass', 1300, 0.036 + 0.2 * d, 0.8, 1.2).gain;
        e.cancelScheduledValues(t);
        [0, 0.012, 0.024].forEach(o => { e.setValueAtTime(0.8, t + o); e.exponentialRampToValueAtTime(0.15, t + o + 0.01); });
        e.setValueAtTime(0.8, t + 0.036); e.exponentialRampToValueAtTime(0.001, t + 0.036 + 0.2 * d);
        break;
      }
      case 3: noise('highpass', 7500, 0.05 * d, 0.45); break;
      case 4: noise('highpass', 7000, 0.35 * d, 0.4); break;
      case 5: osc('sine', 150, 85, 0.15, 0.35 * d, 0.8); break;
      case 6: osc('square', 1650, 0, 0, 0.025, 0.3); osc('triangle', 480, 0, 0, 0.03, 0.4); break;
      case 8: { // cowbell: two square waves a little under a fifth apart, through a band-pass, as on the classic drum machines
        const bp = c.createBiquadFilter(), e = c.createGain();
        bp.type = 'bandpass'; bp.frequency.value = 2640 * tune; bp.Q.value = 1.4;
        e.gain.setValueAtTime(0.5, t); e.gain.exponentialRampToValueAtTime(0.12, t + 0.03); e.gain.exponentialRampToValueAtTime(0.001, t + 0.35 * d);
        bp.connect(e).connect(out);
        [540, 800].forEach(f => { const o = c.createOscillator(); o.type = 'square'; o.frequency.value = f * tune; o.connect(bp); o.start(t); o.stop(t + 0.36 * d + 0.02); track(o); });
        break;
      }
      default: noise('highpass', 5000, 1.2 * d, 0.35); noise('bandpass', 9000, 0.6 * d, 0.2, 0.5);
    }
  }
  const lane = p => ((p - 36) % L.DRUMS.length + L.DRUMS.length) % L.DRUMS.length;

  // Sidechain: a track with the effect on dips in volume each time its trigger plays, then swells back,
  // so the kick cuts through (or, set deep, the pumping sound of dance music).
  function duckFrom(g, proj, src, nt, time) {
    for (const d of proj.tracks) {
      const f = d.fx.duck;
      if (!f || !f.on || d === src) continue;
      if (f.src ? f.src !== src.id : !(src.type === 'drums' && lane(nt.p) === 0)) continue;
      const n = g.tracks.get(d.id); if (!n) continue;
      const p = n.duck.gain;
      p.setTargetAtTime(1 - f.amt, time, 0.004);
      p.setTargetAtTime(1, time + 0.035, Math.max(0.01, f.rel) / 3);
    }
  }

  function startAudio(g, proj, n, c, from, b2t, limit) {
    const buf = L.buffers.get(c.buf); if (!buf) return;
    const off = c.offset + L.b2s(from, proj) - L.b2s(c.start, proj);
    const dur = L.b2s(Math.min(c.start + c.len, limit), proj) - L.b2s(from, proj);
    if (dur <= 0 || off >= buf.duration) return;
    const s = g.ctx.createBufferSource(), gn = g.ctx.createGain();
    s.buffer = buf; gn.gain.value = c.gain ?? 1;
    s.connect(gn).connect(n.in); bendOn(n.in, s);
    s.start(b2t(from), off, dur);
    const v = { kill() { try { s.stop(); } catch { /* not started */ } } };
    s.onended = () => { g.live.delete(v); bendOff(n.in, s); free(gn); };
    g.live.add(v);
  }

  // Aura, level 3 of the mix: a note's own pan and tone go through a tiny panner and filter of its own, on the way into
  // its track (which then adds the track's automation and fader, levels 2 and 1). They let go when the note is over.
  function noteChain(g, dest, A, until, t0, t1) {
    let head = dest; const made = [];
    // Contour's volume is a true gain on the note, so it is the same number of dB on every instrument (velocity alone
    // barely moves some, like the sampled drums)
    // a long bowed or blown note swells to its middle and fades (Contour's Phrasing)
    const base = A.v || 1, sw = A.sw && t1 - t0 > 0.3 ? A.sw : 0;
    if (Math.abs(base - 1) > 0.005 || sw) {
      const v = g.ctx.createGain();
      if (sw) { v.gain.setValueAtTime(base * (1 - 0.3 * sw), t0); v.gain.linearRampToValueAtTime(base * (1 + 0.25 * sw), t0 + (t1 - t0) * 0.45); v.gain.linearRampToValueAtTime(base * (1 - 0.35 * sw), t1); }
      else v.gain.value = base;
      v.connect(head); head = v; made.push(v);
    }
    if (A.pan) { const p = g.ctx.createStereoPanner(); p.pan.value = A.pan; p.connect(head); head = p; made.push(p); }
    if (A.muf > 0.005) { const f = g.ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 0.5; f.frequency.value = MUF(A.muf); f.connect(head); head = f; made.push(f); }
    if (head === dest) return dest;
    head._bend = dest._bend; Object.defineProperty(head, '_bendOn', { get: () => dest._bendOn });
    if (!(g.ctx instanceof OfflineAudioContext)) setTimeout(() => free(...made), Math.max(0, until - g.ctx.currentTime + 6) * 1000);
    return head;
  }

  // Schedules everything that starts in beats [a, b).
  function scheduleRange(g, proj, a, b, b2t, limit) {
    const ducking = proj.tracks.some(x => x.fx.duck && x.fx.duck.on);
    for (const t of proj.tracks) {
      const n = g.tracks.get(t.id); if (!n) continue;
      for (const c of t.clips) {
        if (c.start >= b || c.start + c.len <= a) continue;
        if (t.type === 'audio') { for (const sg of segments(c)) if (sg.start >= a && sg.start < b) startAudio(g, proj, n, sg, sg.start, b2t, limit); continue; }
        const cl = content(c), st = t.type === 'synth' && t.inst.strum ? strumOffsets(c, t.inst.strum) : null;
        for (let r = 0; r * cl < c.len - 1e-9; r++) {
          const base = c.start + r * cl;
          if (base >= b) break;
          if (base + cl <= a) continue;
          for (const nt of c.notes) {
            const rel = r * cl + nt.s, s = c.start + rel;
            if (nt.s >= cl || rel >= c.len || s < a || s >= b) continue;
            const A = L.contour ? L.contour.of(t, nt, g) : (!t.auraOff && nt.a), off = b2t(s + Math.min(nt.l, cl - nt.s, c.len - rel));
            const time = Math.max(0, b2t(s) + (st && st.get(nt) || 0) + (A && A.t || 0)), vel = nt.v;
            const dest = A ? noteChain(g, n.in, A, off + (A.l || 0) + 2, time, off + (A.l || 0)) : n.in;
            if (t.type === 'drums') drumHit(g, dest, t.inst, lane(nt.p), vel, time);
            else voice(g, dest, t.inst, nt.p, vel, time).release(Math.max(time + 0.01, off + (A && A.t || 0) + (A && A.l || 0))); // A.l: legato, into the next note
            if (ducking && !t.mute) duckFrom(g, proj, t, nt, time);
          }
        }
      }
    }
  }
  // Automation lanes. Points are [beat, 0..1] joined by straight lines; each lane maps 0..1 onto one setting.
  // def is the level when a lane has no points, so an empty lane leaves the track as its knobs set it.
  const AUTO = {
    vol: { name: 'Volume', def: () => 1, prm: n => n.auto.gain, val: v => v * v, fmt: v => Math.round(v * 100) + '% (' + L.db(v * v) + ' dB)' },
    pan: { name: 'Pan', def: t => (t.pan + 1) / 2, prm: n => n.pan.pan, val: v => v * 2 - 1, fmt: v => Math.abs(v - 0.5) < 0.01 ? 'Centre' : Math.round(Math.abs(v * 200 - 100)) + '% ' + (v < 0.5 ? 'left' : 'right') },
    muf: { name: 'Muffle', def: t => t.fx.muffle && t.fx.muffle.on ? t.fx.muffle.amt : 0, prm: n => n.flt.frequency, val: v => MUF(v), exp: true, fmt: v => v < 0.005 ? 'Clear' : Math.round(v * 100) + '% muffled (' + Math.round(MUF(v)) + ' Hz)' },
    bend: { name: 'Pitch bend', def: () => 0.5, prm: n => n.bend.offset, val: v => BEND(v) * 100, fmt: v => { const st = BEND(v); return st ? (st > 0 ? '+' : '') + st + ' semitone' + (Math.abs(st) === 1 ? '' : 's') : 'In tune'; } },
    rev: { name: 'Reverb', def: t => t.fx.reverb.mix, prm: n => n.rWet.gain, val: v => v * 1.6, fx: 'reverb', fmt: v => Math.round(v * 100) + '% reverb' },
    dly: { name: 'Echo', def: t => t.fx.delay.mix, prm: n => n.dWet.gain, val: v => v, fx: 'delay', fmt: v => Math.round(v * 100) + '% echo' },
  };
  // muffle: 0 leaves the sound clear, 1 sounds like music through a wall
  function MUF(v) { return 20000 * 2 ** (-v * 6.6); }
  // pitch bend: up to an octave either way, in half-semitone steps (the middle of the lane is in tune)
  function BEND(v) { return Math.round((v * 2 - 1) * 24) / 2; }
  const autoPts = (t, k) => t.auto && t.auto[k] && t.auto[k].length ? t.auto[k] : null;
  function autoAt(pts, beat, def = 1) {
    if (!pts || !pts.length) return def;
    if (beat <= pts[0][0]) return pts[0][1];
    for (let i = 1; i < pts.length; i++) if (beat <= pts[i][0]) {
      const [b0, v0] = pts[i - 1], [b1, v1] = pts[i];
      return b1 === b0 ? v1 : v0 + (v1 - v0) * (beat - b0) / (b1 - b0);
    }
    return pts[pts.length - 1][1];
  }
  function scheduleAuto(g, proj, from, b2t, limit) {
    const t0 = b2t(from);
    for (const t of proj.tracks) {
      const n = g.tracks.get(t.id); if (!n) continue;
      for (const k in AUTO) {
        const pts = autoPts(t, k); if (!pts) continue;
        const A = AUTO[k], prm = A.prm(n), v = x => Math.max(1e-4, A.val(x));
        prm.cancelScheduledValues(t0);
        prm.setValueAtTime(A.val(autoAt(pts, from)), t0);
        for (const [b, x] of pts) if (b > from && b < limit) A.exp ? prm.exponentialRampToValueAtTime(v(x), b2t(b)) : prm.linearRampToValueAtTime(A.val(x), b2t(b));
      }
    }
  }
  function autoHold(g, proj, beat) {
    for (const t of proj.tracks) {
      const n = g.tracks.get(t.id); if (!n) continue;
      for (const k in AUTO) { const pts = autoPts(t, k); if (!pts) continue; const prm = AUTO[k].prm(n); prm.cancelScheduledValues(0); prm.value = AUTO[k].val(autoAt(pts, beat)); }
    }
  }
  E_autoAt = autoAt;

  function startSpanning(g, proj, beat, b2t, limit) {
    for (const t of proj.tracks) if (t.type === 'audio') for (const c of t.clips) for (const sg of segments(c))
      if (sg.start < beat && sg.start + sg.len > beat) startAudio(g, proj, g.tracks.get(t.id), sg, beat, b2t, limit);
  }

  // ---------- live transport ----------
  let ctx = null, G = null, timer = 0, anchors = [], sched = 0, rec = null;
  const held = new Map(), meterBuf = new Float32Array(512);
  const E = { playing: false, recording: false, metronome: false, recStart: 0 };

  function ensure() {
    if (!ctx) { ctx = new AudioContext({ latencyHint: 'interactive' }); G = makeGraph(ctx, L.project); }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  E.ensure = ensure;
  E.graph = () => { ensure(); return G; };

  E.reconcile = () => {
    if (!G) return;
    const p = L.project, ids = new Set(p.tracks.map(t => t.id));
    for (const [id, n] of G.tracks) if (!ids.has(id)) { reverbSend(G, n, null); n.vol.disconnect(); n.auto.disconnect(); n.cLfo.stop(); n.bend.stop(); G.tracks.delete(id); }
    p.tracks.forEach(t => { if (!G.tracks.has(t.id)) addTrack(G, t); });
    syncAll(G, p);
  };
  L.on('change', () => L.lib && L.lib.ensure(L.project));
  // while stopped, the automation level under the playhead applies
  L.on('change', () => { if (G && !E.playing) autoHold(G, L.project, L.pos); });
  E.sync = t => { if (G) { t ? syncTrack(G, L.project, t, false) : syncAll(G, L.project, false); } };

  E.currentBeat = () => {
    if (!E.playing) return L.pos;
    const now = ctx.currentTime;
    while (anchors.length > 1 && anchors[1].time <= now) anchors.shift();
    const A = anchors[0];
    return L.s2b(L.b2s(A.beat) + Math.max(0, now - A.time));
  };

  function click(time, strong) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = strong ? 1760 : 1175;
    g.gain.setValueAtTime(0.25, time); g.gain.exponentialRampToValueAtTime(0.001, time + 0.04);
    o.connect(g).connect(ctx.destination); o.start(time); o.stop(time + 0.05);
  }

  function tick() {
    // notes are lined up a quarter of a second ahead, so a moment when the page is busy does not make them late
    const p = L.project, horizon = ctx.currentTime + 0.25, lp = p.loop;
    const looping = lp.on && lp.end - lp.start >= 0.25;
    let A = anchors[anchors.length - 1];
    const b2t = b => A.time + L.b2s(b, p) - L.b2s(A.beat, p);
    const run = (a, b) => {
      const limit = looping && a < lp.end ? lp.end : Infinity;
      scheduleRange(G, p, a, b, b2t, limit);
      if (E.metronome) for (let k = Math.ceil(a - 1e-9); k < b; k++) click(b2t(k), k % 4 === 0);
    };
    let end = L.s2b(L.b2s(A.beat, p) + horizon - A.time, p);
    while (looping && sched < lp.end && end >= lp.end) {
      run(sched, lp.end);
      A = { time: b2t(lp.end), beat: lp.start };
      anchors.push(A); sched = lp.start;
      startSpanning(G, p, lp.start, b2t, lp.end);
      scheduleAuto(G, p, lp.start, b2t, lp.end);
      end = L.s2b(L.b2s(A.beat, p) + horizon - A.time, p);
    }
    if (end > sched) { run(sched, end); sched = end; }
  }

  E.play = () => {
    ensure();
    if (E.playing) return;
    E.stopPreview();
    const A = { time: ctx.currentTime + 0.08, beat: L.pos }, p = L.project, b2t = b => A.time + L.b2s(b, p) - L.b2s(A.beat, p);
    anchors = [A]; sched = L.pos; E.playing = true;
    startSpanning(G, p, L.pos, b2t, p.loop.on && L.pos < p.loop.end ? p.loop.end : Infinity);
    scheduleAuto(G, p, L.pos, b2t, p.loop.on && L.pos < p.loop.end ? p.loop.end : Infinity);
    timer = setInterval(tick, 25); tick();
    L.emit('transport');
  };
  E.stop = () => {
    if (!E.playing) return;
    clearInterval(timer);
    L.pos = E.currentBeat(); E.playing = false;
    for (const v of [...G.live]) v.kill();
    G.live.clear(); held.clear();
    for (const n of G.tracks.values()) { n.duck.gain.cancelScheduledValues(0); n.duck.gain.value = 1; }
    autoHold(G, L.project, L.pos);
    if (E.recording) finishRec();
    L.emit('transport');
  };
  E.toggle = () => E.playing ? E.stop() : E.play();
  E.seek = b => {
    const was = E.playing && !E.recording;
    if (E.playing) E.stop();
    L.pos = Math.max(0, b);
    if (was) E.play();
  };
  // Call before changing tempo so the playhead does not jump.
  E.reanchor = () => { if (E.playing) anchors = [{ time: ctx.currentTime, beat: E.currentBeat() }]; };

  // ---------- live input ----------
  E.noteOn = (pitch, vel = L.view.vel, trackId = L.sel.track, at) => {
    const t = L.trackById(trackId); if (!t || t.type === 'audio') return;
    ensure();
    const n = G.tracks.get(t.id); if (!n) return;
    if (t.type === 'drums') { pitch = 36 + lane(pitch); drumHit(G, n.in, t.inst, pitch - 36, vel, ctx.currentTime); duckFrom(G, L.project, t, { p: pitch }, ctx.currentTime); }
    else {
      if (held.has(pitch)) return;
      // notes played by hand always follow the pitch wheel
      const b = n.in._bendOn; n.in._bendOn = true;
      held.set(pitch, voice(G, n.in, t.inst, pitch, vel, ctx.currentTime));
      n.in._bendOn = b;
    }
    L.emit('note', { p: pitch, on: true });
    if (rec && rec.midi && rec.track === t.id) {
      const nt = { p: pitch, s: at ?? E.currentBeat(), l: 0.25, v: vel };
      rec.notes.push(nt); rec.open.set(pitch, nt);
    }
  };
  E.noteOff = (pitch, at) => {
    L.emit('note', { p: pitch, on: false });
    const v = held.get(pitch);
    if (v) { v.release(ctx.currentTime, true); held.delete(pitch); }
    const nt = rec && rec.open.get(pitch);
    if (nt) { nt.l = Math.max(0.05, (at ?? E.currentBeat()) - nt.s); rec.open.delete(pitch); }
  };
  // a MIDI keyboard's pitch wheel: -1..1, two semitones each way, on the selected track
  E.wheel = x => {
    const t = L.trackById(L.sel.track); if (!t || !G || autoPts(t, 'bend')) return;
    const n = G.tracks.get(t.id); if (n) { n.in._bendOn = true; n.bend.offset.setTargetAtTime(x * 200, ctx.currentTime, 0.01); }
  };
  E.blip = (trackId, pitch) => { E.noteOn(pitch, 0.8, trackId); setTimeout(() => E.noteOff(pitch), 180); };

  // ---------- recording ----------
  // hum: record the microphone on a synth track and turn the humming into notes (hum.js)
  E.record = async hum => {
    if (E.recording) return E.stop();
    const t = L.trackById(L.sel.track);
    if (!t) return L.toast('Select a track to record onto');
    if (hum && t.type !== 'synth') return L.toast('Pick a synth track to hum a tune onto');
    ensure();
    if (E.playing) E.stop();
    const r = { track: t.id, start: L.pos, midi: t.type !== 'audio' && !hum, hum: !!hum, notes: [], open: new Map() };
    if (!r.midi) {
      try {
        r.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
        r.chunks = []; r.mr = new MediaRecorder(r.stream);
        r.mr.ondataavailable = e => r.chunks.push(e.data);
        r.mr.start();
      } catch (err) { return L.toast('Microphone unavailable: ' + err.message, 6000); }
      if (hum) L.toast('Hum or sing the tune (“doo” or “da” works best), then press Stop', 0);
    } else L.toast('Recording notes: play the keyboard (A W S E D F …) or a MIDI device');
    rec = r; E.recording = true; E.recStart = r.start;
    E.play();
  };
  function finishRec() {
    const r = rec; rec = null; E.recording = false;
    const t = L.trackById(r.track); if (!t) return;
    if (r.midi) {
      if (!r.notes.length) return L.toast('Nothing played, nothing recorded');
      const start = Math.floor(Math.min(r.start, ...r.notes.map(n => n.s)) / 4) * 4;
      const last = Math.max(...r.notes.map(n => n.s + n.l));
      const clip = { id: L.uid(), name: 'Take', start, len: Math.max(4, Math.ceil((last - start) / 4) * 4), notes: r.notes.map(n => ({ p: n.p, s: n.s - start, l: n.l, v: n.v })) };
      t.clips.push(clip); L.sel.clip = clip.id; L.commit();
      return;
    }
    r.mr.onstop = async () => {
      r.stream.getTracks().forEach(x => x.stop());
      try {
        const buf = await ctx.decodeAudioData(await new Blob(r.chunks).arrayBuffer());
        const lat = Math.min(0.3, (ctx.outputLatency || 0) + (ctx.baseLatency || 0));
        if (r.hum) {
          L.toast('Listening for the notes…', 0);
          await new Promise(res => setTimeout(res, 30));
          const { notes, dropped } = L.hum.toNotes(buf, r.start, lat);
          if (!notes.length) return L.toast('No notes were heard. Hum a little louder, closer to the microphone', 6000);
          const start = Math.floor(Math.min(...notes.map(n => n.s)) / 4) * 4, last = Math.max(...notes.map(n => n.s + n.l));
          const clip = { id: L.uid(), name: 'Hummed', start, len: Math.max(4, Math.ceil((last - start) / 4) * 4), notes: notes.map(n => ({ ...n, s: n.s - start })) };
          t.clips.push(clip); L.sel.clip = clip.id; L.commit();
          return L.toast(`Turned your humming into ${notes.length} note${notes.length > 1 ? 's' : ''}${dropped > 0 ? `, leaving out ${dropped} short or unsteady sound${dropped > 1 ? 's' : ''}` : ''}. Double-click the clip to fix any note`, 7000);
        }
        const clip = { id: L.uid(), name: 'Recording', start: r.start, len: Math.max(0.25, L.beatsFor(r.start, buf.duration - lat)), buf: L.addBuffer(buf), offset: lat, gain: 1 };
        t.clips.push(clip); L.sel.clip = clip.id; L.commit();
      } catch (err) { L.toast('Could not read the recording: ' + err.message, 6000); }
    };
    r.mr.stop();
  }

  // ---------- meters ----------
  const peak = an => { an.getFloatTimeDomainData(meterBuf); let m = 0; for (let i = 0; i < 512; i++) { const v = Math.abs(meterBuf[i]); if (v > m) m = v; } return m; };
  E.levels = () => {
    if (!G) return null;
    const out = new Map([['master', peak(G.an)]]);
    for (const [id, n] of G.tracks) out.set(id, peak(n.an));
    return out;
  };

  // ---------- files ----------
  E.decode = ab => { ensure(); return ctx.decodeAudioData(ab); };
  E.context = () => { ensure(); return ctx; };
  // Offline render, much faster than real time. from/dur in seconds of song time (from may be negative when a
  // video starts before the song); film = { buffer, gain } is the video's own sound, starting at `from`.
  E.renderBuffer = async (o = {}) => {
    const p = L.project, end = L.projectEnd();
    if (!end && !o.allowEmpty) throw new Error('The project is empty');
    await L.lib.ready(p);
    const sr = o.sampleRate || 44100, LEAD = 0.05, from = o.from || 0, dur = o.dur ?? Math.max(0.5, L.b2s(end, p) + 2.5 - from);
    const total = dur + LEAD, oc = new OfflineAudioContext(2, Math.ceil(total * sr), sr);
    const g = makeGraph(oc, p);
    // a short lead-in lets the output limiter settle (otherwise the first note comes out quiet); it is trimmed off below
    const b2t = b => LEAD + L.b2s(b, p) - from, t2b = t => L.s2b(t - LEAD + from, p), fromBeat = from > 0 ? L.s2b(from, p) : 0, last = end + 1e-6;
    if (fromBeat > 0) startSpanning(g, p, fromBeat, b2t, Infinity);
    scheduleAuto(g, p, fromBeat, b2t, Infinity);
    if (o.film && o.film.buffer) {
      const s = oc.createBufferSource(), gn = oc.createGain();
      s.buffer = o.film.buffer; gn.gain.value = o.film.gain ?? 1;
      s.connect(gn).connect(g.master); s.start(LEAD);
    }
    // The notes go in a few seconds at a time while it renders, not all at once: a long song has tens of thousands
    // of them, and building them all up front froze the page and made the render crawl.
    const STEP = 1;
    let done = fromBeat;
    const upTo = t => { const b = Math.min(last, Math.max(done, t2b(t))); if (b > done) { scheduleRange(g, p, done, b, b2t, Infinity); done = b; } };
    upTo(2 * STEP);
    let stop;
    const stopped = new Promise((_, rej) => { stop = rej; });
    const plan = t => oc.suspend(t).then(async () => {
      if (o.progress) o.progress(t / total);
      if (o.cancelled && o.cancelled()) return stop(new Error('cancelled')); // never resumes; the context is dropped
      upTo(t + 2 * STEP);
      if (t + STEP < total - 0.01) plan(t + STEP);
      await new Promise(r => setTimeout(r)); // let the page breathe
      oc.resume();
    });
    if (STEP < total - 0.01) plan(STEP);
    const out = await Promise.race([oc.startRendering(), stopped]);
    const skip = Math.round(LEAD * sr);
    const trimmed = new AudioBuffer({ length: Math.max(1, out.length - skip), numberOfChannels: 2, sampleRate: sr });
    for (let c = 0; c < 2; c++) trimmed.copyToChannel(out.getChannelData(c).subarray(skip), c);
    return trimmed;
  };
  E.render = async () => new Blob([L.wav(await E.renderBuffer())], { type: 'audio/wav' });
  E.autoAt = (pts, beat, def) => E_autoAt(pts, beat, def);
  E.AUTO = AUTO;

  // ---------- previews ----------
  // Plays a throwaway project (a style preview) on a graph of its own, so the song and its mixer are untouched.
  let pv = null;
  E.preview = async (proj, onEnd, onStart) => {
    E.stopPreview();
    ensure();
    if (E.playing) E.stop();
    const me = pv = { onEnd };
    await L.lib.ready(proj);
    if (pv !== me) return;
    if (onStart) onStart();
    const g = me.g = makeGraph(ctx, proj), t0 = ctx.currentTime + 0.12;
    const end = Math.max(...proj.tracks.flatMap(t => t.clips.map(c => c.start + c.len)));
    scheduleRange(g, proj, 0, end + 1e-6, b => t0 + L.b2s(b, proj), Infinity);
    scheduleAuto(g, proj, 0, b => t0 + L.b2s(b, proj), Infinity);
    me.timer = setTimeout(() => { if (pv === me) E.stopPreview(); }, (L.b2s(end, proj) + 1.2) * 1000);
  };
  E.stopPreview = () => {
    const me = pv; if (!me) return;
    pv = null; clearTimeout(me.timer);
    if (me.g) {
      for (const v of me.g.live) v.kill();
      me.g.master.gain.setTargetAtTime(0, ctx.currentTime, 0.04);
      setTimeout(() => { me.g.an.disconnect(); me.g.tracks.forEach(n => { n.cLfo.stop(); n.bend.stop(); }); }, 300);
    }
    if (me.onEnd) me.onEnd();
  };
  E.previewing = () => !!pv;

  L.on('change', E.reconcile);
  return E;
})();
