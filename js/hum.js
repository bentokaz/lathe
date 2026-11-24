'use strict';
// Hum to notes: a recording of someone humming or singing becomes notes on a synth track.
// The pitch of each moment is found with YIN (how well the sound lines up with a delayed copy of itself), the
// moments are grouped into notes, and then tidied the way a person would: blips too short to be meant, sounds that
// wander in pitch ("uhh", scoops, breaths), ones much quieter than the rest, and stray squeaks far outside the tune
// are left out. What is left is snapped to semitones (to the song's key when a style is chosen) and to the beat.
L.hum = (() => {
  const SR = 12000, HOP = 120, WIN = 480, FMIN = 70, FMAX = 1000; // 10 ms steps, 40 ms window

  // one channel at about 12 kHz (averaging neighbours also takes off the top end, which pitch does not need)
  function mono(buf) {
    const k = Math.max(1, Math.round(buf.sampleRate / SR)), n = Math.floor(buf.length / k), out = new Float32Array(n);
    const chs = []; for (let c = 0; c < buf.numberOfChannels; c++) chs.push(buf.getChannelData(c));
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (const d of chs) for (let j = 0; j < k; j++) s += d[i * k + j];
      out[i] = s / (k * chs.length);
    }
    return { x: out, sr: buf.sampleRate / k };
  }

  // YIN on one window: returns [frequency, how unsure (0 is a perfect repeat)] or null
  function yin(x, at, sr, d) {
    const tmin = Math.floor(sr / FMAX), tmax = Math.min(Math.ceil(sr / FMIN), WIN - 1);
    d[0] = 1;
    let run = 0;
    for (let t = 1; t <= tmax; t++) {
      let s = 0;
      for (let i = 0; i < WIN - tmax; i++) { const v = x[at + i] - x[at + i + t]; s += v * v; }
      run += s;
      d[t] = run ? s * t / run : 1;
    }
    for (let t = tmin; t < tmax; t++) {
      if (d[t] < 0.18) {
        while (t + 1 < tmax && d[t + 1] < d[t]) t++;
        // a parabola through the dip finds it between samples
        const a = d[t - 1], b = d[t], c = d[t + 1], den = a + c - 2 * b, off = den ? (a - c) / (2 * den) : 0;
        return [sr / (t + off), b];
      }
    }
    return null;
  }

  const median = a => { const s = a.slice().sort((p, q) => p - q); return s.length ? s[s.length >> 1] : 0; };

  // the pitch (as a MIDI number, fractional) and loudness of every 10 ms
  function track(buf) {
    const { x, sr } = mono(buf), d = new Float32Array(WIN), frames = [];
    const hop = HOP, win = WIN;
    for (let at = 0; at + win < x.length; at += hop) {
      let e = 0; for (let i = 0; i < win; i++) e += x[at + i] * x[at + i];
      const rms = Math.sqrt(e / win), f = rms > 1e-4 ? yin(x, at, sr, d) : null;
      frames.push({ t: (at + win / 2) / sr, rms, p: f ? 69 + 12 * Math.log2(f[0] / 440) : null, q: f ? f[1] : 1 });
    }
    // too quiet to be the voice: under three times the background (the quietest tenth, when there are quiet
    // moments at all; a sound with no pauses has no background to measure), or under a sixteenth of the loudest
    const rs = frames.map(f => f.rms).sort((a, b) => a - b), peak = rs[rs.length - 1] || 0, p10 = rs[Math.floor(rs.length / 10)] || 0;
    const thr = Math.max(p10 < peak * 0.3 ? p10 * 3 : 0, peak * 0.06, 1e-3);
    for (const f of frames) if (f.rms < thr) f.p = null;
    // a five-step median takes out single-step octave jumps
    const ps = frames.map(f => f.p);
    frames.forEach((f, i) => { if (f.p === null) return; const w = ps.slice(Math.max(0, i - 2), i + 3).filter(v => v !== null); if (w.length >= 3) f.p = median(w); });
    return { frames, dt: HOP / SR };
  }

  // frames into notes: a new note where the voice stops, where it dips and comes back (the same note sung
  // twice), or where the pitch settles somewhere else
  function segment(frames) {
    const notes = [];
    let cur = null, off = 0, away = 0;
    const end = () => { if (cur && cur.f.length) notes.push(cur); cur = null; };
    for (let i = 0; i < frames.length; i++) {
      const f = frames[i];
      if (f.p === null) { if (++off >= 3) end(); continue; }
      off = 0;
      if (cur) {
        const m = median(cur.f.slice(-12).map(x => x.p));
        if (Math.abs(f.p - m) > 0.8) { if (++away >= 3) { const keep = cur.f.splice(cur.f.length - (away - 1)); end(); cur = { f: keep }; away = 0; } }
        else away = 0;
        const top = Math.max(...cur ? cur.f.map(x => x.rms) : [0]);
        if (cur && f.rms < top * 0.3 && i + 1 < frames.length && frames[i + 1].rms > f.rms * 1.6) { end(); continue; }
      }
      if (!cur) cur = { f: [] };
      cur.f.push(f);
    }
    end();
    return notes.map(n => {
      const ps = n.f.map(f => f.p), m = median(ps);
      const sd = Math.sqrt(ps.reduce((s, p) => s + (p - m) ** 2, 0) / ps.length);
      // how fast the pitch slides, in semitones a second (a straight line through it; vibrato averages out)
      const ts = n.f.map(f => f.t), tm = ts.reduce((s, t) => s + t, 0) / ts.length, pm = ps.reduce((s, p) => s + p, 0) / ps.length;
      const vt = ts.reduce((s, t) => s + (t - tm) ** 2, 0), slope = vt ? ts.reduce((s, t, i) => s + (t - tm) * (ps[i] - pm), 0) / vt : 0;
      return { t0: n.f[0].t, t1: n.f[n.f.length - 1].t + HOP / SR, p: m, sd, slope, rms: n.f.reduce((s, f) => s + f.rms, 0) / n.f.length };
    });
  }

  // nearest note in the song's key (or any semitone)
  function snapPitch(p) {
    const sc = L.guide && L.guide.scale && L.guide.scale();
    let best = Math.round(p);
    if (sc) { best = null; for (let k = Math.floor(p) - 2; k <= Math.ceil(p) + 2; k++) if (sc.pcs.has(((k % 12) + 12) % 12) && (best === null || Math.abs(k - p) < Math.abs(best - p))) best = k; }
    return best;
  }

  // buf: the recording; startBeat: where it began; lat: seconds of delay at its start
  function toNotes(buf, startBeat, lat = 0) {
    const { frames } = track(buf);
    let segs = segment(frames);
    const all = segs.length;
    // tidy: too short (under 90 ms), wandering or sliding (an "uhh", a scoop, a sigh: a sung note holds its pitch),
    // much quieter than the tune, far outside it
    segs = segs.filter(s => s.t1 - s.t0 >= 0.09 && s.sd <= 0.9 && Math.abs(s.slope) <= 2.5);
    const loud = median(segs.map(s => s.rms)), mid = median(segs.map(s => s.p));
    segs = segs.filter(s => s.rms >= loud * 0.3 && Math.abs(s.p - mid) <= 14);
    // onto the beat: starts on the grid (an eighth note, or the editor's snap if coarser), lengths at least one step
    const q = Math.max(0.5, L.view.esnap || 0), t0 = L.b2s(startBeat);
    const beat = t => L.s2b(t0 + t - lat);
    let notes = segs.map(s => {
      // the start onto the grid; the length as long as it was held, in whole steps
      const a = Math.round(beat(s.t0) / q) * q, z = a + Math.max(q, Math.round((beat(s.t1) - beat(s.t0)) / q) * q);
      return { p: Math.max(0, Math.min(127, snapPitch(s.p))), s: a, l: z - a, v: Math.min(0.95, 0.55 + 0.4 * s.rms / (loud * 1.5)), rms: s.rms };
    });
    // two landing on the same step: keep the louder; then no note runs into the next
    notes.sort((a, b) => a.s - b.s || b.rms - a.rms);
    notes = notes.filter((n, i) => i === 0 || n.s !== notes[i - 1].s);
    // a gap shorter than a step between two notes was only a breath between them: the first holds on
    notes.forEach((n, i) => { const nx = notes[i + 1]; if (nx && (n.s + n.l > nx.s || nx.s - (n.s + n.l) < q)) n.l = Math.max(q / 2, nx.s - n.s); n.v = +n.v.toFixed(2); delete n.rms; });
    return { notes, dropped: all - notes.length };
  }

  return { toNotes, track, segment };
})();
