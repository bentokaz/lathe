'use strict';
// Contour: the smart mix. It shapes every note the way a real player would.
// The mix has three levels, each on top of the one before:
//   1. the track's volume (its fader), 2. your own automation lines, 3. Contour, note by note.
// Contour is off until you apply it. Each shaped note keeps its changes as n.a = { v: volume multiplier,
// pan: -1..1, muf: 0..1 (how muffled), t: seconds early or late }. They can be dragged in the Editor's lane, and a track's
// Contour can be switched off (t.auraOff) without losing it.
// The panel shows the music as a landscape: pitch runs left to right, time top to bottom, loudness is height.
// Nothing in it moves on its own: only playback (ripples, the playhead) and your changes move the terrain.
L.contour = (() => {
  const { $, esc, clamp } = L;
  const KINDS = [
    { k: 'v', name: 'Volume', hint: 'High notes lift, strong beats lean in', tip: 'Higher notes a little louder and lower ones softer. Strong beats lean in and in-between notes step back. Phrases build to their peak and settle at the end. The tune in a chord sits over the inner notes. A repeated note is never played twice the same. Drums get accents that suit each drum.' },
    { k: 'pan', name: 'Pan', hint: 'Low left, high right', tip: 'Spreads notes across the stereo picture by pitch, low to the left and high to the right, like sitting in front of a piano or an ensemble. Chords spread a little wider.' },
    { k: 'muf', name: 'Tone', hint: 'Soft and low notes darker', tip: 'Softer and lower notes are a little darker, louder and higher ones brighter, as on a real instrument.' },
    { k: 't', name: 'Timing', hint: 'Off-beats lay back, chords roll', tip: 'A human feel: off-beats sit a few milliseconds late and chords roll up from the bottom note.' },
  ];
  const DEF = () => ({ v: true, pan: true, muf: true, t: false, amount: 0.6, amt: { v: 1, pan: 1, muf: 1, t: 1 } });
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  // a steady "random" number for each note, so applying twice gives the same result
  const noise = (seed) => { let h = 2166136261; for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619); return ((h >>> 0) / 4294967296) * 2 - 1; };
  const median = a => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 60; };

  // ---------- the rules ----------
  function shape(t, c, opts, keep) {
    const drums = t.type === 'drums', A = k => opts.amount * ((opts.amt && opts.amt[k]) ?? 1);
    const notes = c.notes.filter(n => keep(c.start + n.s)).sort((a, b) => a.s - b.s || a.p - b.p);
    if (!notes.length) return 0;
    const centre = median(t.clips.flatMap(k => (k.notes || []).map(n => n.p)));
    const group = new Map();
    for (const n of notes) { const k = Math.round(n.s * 50); if (!group.has(k)) group.set(k, []); group.get(k).push(n); }
    // phrases: runs of notes with less than a beat of rest between them; each builds towards its highest note
    const phrases = []; let cur = [], end = -Infinity;
    for (const n of notes) { if (n.s - end >= 1 && cur.length) { phrases.push(cur); cur = []; } cur.push(n); end = Math.max(end, n.s + n.l); }
    if (cur.length) phrases.push(cur);
    const arc = new Map(), last = new Set();
    for (const ph of phrases) {
      const a = ph[0].s, b = ph[ph.length - 1].s, span = Math.max(b - a, 1e-6);
      const top = ph.reduce((m, n) => n.p > m.p ? n : m, ph[0]), peak = ph.length > 2 ? (top.s - a) / span : 0.6;
      for (const n of ph) { const x = (n.s - a) / span, d = x <= peak ? (peak ? x / peak : 1) : (1 - peak ? (1 - x) / (1 - peak) : 1); arc.set(n, ph.length > 2 ? d * 1.6 - 0.8 : 0); }
      if (ph.length > 2) for (const n of group.get(Math.round(ph[ph.length - 1].s * 50))) last.add(n);
    }
    let prev = null, rep = 0;
    notes.forEach((n, i) => {
      const beat = c.start + n.s, inBar = ((beat % 4) + 4) % 4, frac = inBar % 1, seed = c.id + ':' + i + ':' + n.p + ':' + n.s;
      const on = x => Math.abs(frac - x) < 0.02;
      const metre = on(0) ? (Math.abs(inBar) < 0.02 ? 1.6 : Math.abs(inBar - 2) < 0.02 ? 0.8 : 0) : on(0.5) ? -1 : on(0.25) || on(0.75) ? -1.8 : -0.6;
      let db = 0;
      if (drums) {
        const lane = ((n.p - 36) % 9 + 9) % 9; // kick, snare, clap, hat, open hat, tom, rim, crash, cowbell
        if (lane === 3 || lane === 4) db += metre * 1.2;
        else if (lane === 0) db += Math.abs(inBar) < 0.02 ? 1 : metre * 0.4;
        else if (lane === 1 || lane === 2) db += on(0) && (Math.abs(inBar - 1) < 0.02 || Math.abs(inBar - 3) < 0.02) ? 1 : -0.5;
        else db += metre * 0.5;
        if (n.v < 0.4) db -= 1;
      } else {
        db += clamp((n.p - centre) * 0.25, -3, 3);
        db += metre * 0.8;
        db += arc.get(n) || 0;
        if (last.has(n) && n.l < 2) db -= 1;
        if (n.l >= 2) db += 0.8; else if (n.l <= 0.25) db -= 0.8;
        const ch = group.get(Math.round(n.s * 50));
        if (ch.length > 1) { const ps = ch.map(x => x.p), hi = Math.max(...ps), lo = Math.min(...ps); db += n.p === hi ? 1.2 : n.p === lo ? 0.4 : -1.5; }
        rep = prev && prev.p === n.p ? rep + 1 : 0;
        if (rep % 2 === 1) db -= 0.7;
      }
      db += noise(seed) * 0.6;
      const a = n.a ? { ...n.a } : {};
      if (opts.v) a.v = +(10 ** (db * A('v') / 20)).toFixed(3); else delete a.v;
      if (opts.pan && !drums) {
        const ch = group.get(Math.round(n.s * 50)), wide = ch.length > 1 ? 1.25 : 1;
        a.pan = +clamp(((n.p - centre) / 24 * 0.45 * wide + noise(seed + 'p') * 0.04) * A('pan'), -0.6, 0.6).toFixed(3);
      } else delete a.pan;
      if (opts.muf) a.muf = +clamp((0.1 - db * 0.035 + (centre - n.p) / 48 * 0.15 + (drums ? 0 : 0.02)) * A('muf'), 0, 0.35).toFixed(3); else delete a.muf;
      if (opts.t) {
        let s = on(0.5) ? 0.008 : on(0.25) || on(0.75) ? 0.004 : 0;
        const ch = group.get(Math.round(n.s * 50));
        if (!drums && ch.length > 1) { const sorted = ch.map(x => x.p).sort((x, y) => x - y); s += sorted.indexOf(n.p) * 0.005; }
        s += noise(seed + 't') * 0.004;
        a.t = +clamp(s * A('t'), -0.025, 0.03).toFixed(4);
      } else delete a.t;
      if (Object.keys(a).length) n.a = a; else delete n.a;
      prev = n;
    });
    return notes.length;
  }

  // ---------- state ----------
  const S = { scope: 'clips', only: false, bypass: false, hold: false, live: true, dirty: true, snap: null, offs: null, hover: false };
  const p = () => L.project;
  const selTrack = () => S.scope === 'clips' ? (L.selClips()[0] || {}).track : S.scope === 'track' ? L.trackById(L.sel.track) : null;
  function prefs() {
    const t = selTrack(), P = t && t.type !== 'audio' ? (t.auraPrefs ||= JSON.parse(JSON.stringify(p().auraPrefs || DEF()))) : (p().auraPrefs ||= DEF());
    P.amt ||= { v: 1, pan: 1, muf: 1, t: 1 };
    return P;
  }
  const kindsOn = P => KINDS.some(({ k }) => P[k]);
  function targets() {
    const lp = S.only && p().loop.on ? [p().loop.start, p().loop.end] : null;
    const keep = b => !lp || (b >= lp[0] - 1e-6 && b < lp[1] - 1e-6);
    let pairs = [];
    if (S.scope === 'clips') pairs = L.selClips().filter(r => r.track.type !== 'audio').map(r => [r.track, r.clip]);
    else if (S.scope === 'track') { const t = L.trackById(L.sel.track); if (t && t.type !== 'audio') pairs = t.clips.map(c => [t, c]); }
    else pairs = p().tracks.filter(t => t.type !== 'audio').flatMap(t => t.clips.map(c => [t, c]));
    if (lp) pairs = pairs.filter(([, c]) => c.start < lp[1] && c.start + c.len > lp[0]);
    const count = pairs.reduce((s, [, c]) => s + (c.notes || []).filter(n => keep(c.start + n.s)).length, 0);
    return { pairs, keep, count };
  }
  // the panel previews live: notes are shaped while you choose, and put back if you close without applying
  function snapshot() {
    S.snap = new Map(); S.offs = new Map();
    for (const t of p().tracks) { S.offs.set(t, t.auraOff); for (const c of t.clips) for (const n of c.notes || []) S.snap.set(n, n.a ? { ...n.a } : null); }
  }
  function restore() {
    if (!S.snap) return;
    for (const [n, a] of S.snap) { if (a) n.a = { ...a }; else delete n.a; }
    for (const [t, o] of S.offs) t.auraOff = o;
  }
  function preview() {
    restore();
    const P = prefs(), { pairs, keep } = targets();
    if (S.live && kindsOn(P)) for (const [t, c] of pairs) { shape(t, c, P, keep); t.auraOff = false; }
    terrain(); minis(); sync(); kick();
  }
  const changed = () => { S.live = true; S.dirty = true; hideCount(); preview(); };

  // ---------- the panel ----------
  const dlg = document.createElement('dialog');
  dlg.id = 'contour'; dlg.setAttribute('aria-label', 'Contour');
  dlg.innerHTML = `
    <header class="ct-head">
      <div class="ct-title"><h2>Contour</h2><p>Shapes each note the way a player would</p></div>
      <button class="ct-play" data-a="play" aria-label="Play"><span>▶</span></button>
      <div class="ct-ab" role="group" aria-label="Compare with the original (hold Space)" title="Compare: hold Space to hear the original">
        <button data-a="a" aria-pressed="true">A <span>Contoured</span></button><button data-a="b" aria-pressed="false">B <span>Original</span></button>
      </div>
      <button class="ct-x" data-a="close" aria-label="Close">×</button>
    </header>
    <div class="ct-field">
      <canvas role="img" aria-label="The notes as a landscape: pitch left to right, time top to bottom, loudness as height"></canvas>
      <div class="ct-ax"><span>Low</span><span>Pitch</span><span>High</span></div>
      <div class="ct-empty" hidden></div>
      <div class="ct-count" hidden aria-live="polite"><b></b><span>notes shaped</span></div>
    </div>
    <div class="ct-strip">
      <div class="ct-stack" title="The three levels of the mix: each sits on top of the one before">
        ${['Track volume', 'Automation', 'Contour'].map((n, i) => `<div class="ct-layer${i === 2 ? ' me' : ''}"><i><b></b></i><span>${n}</span></div>`).join('')}
      </div>
      <div class="ct-meters" title="Level and stereo width of the whole mix, while it plays">
        <div class="ct-meter"><span>Level</span><i><b></b></i></div>
        <div class="ct-meter"><span>Width</span><i><b></b></i></div>
      </div>
    </div>
    <div class="ct-rows">${KINDS.map(K => `
      <div class="ct-row" title="${esc(K.tip)}">
        <button class="ct-led" data-k="${K.k}" role="switch" aria-checked="false" aria-label="${K.name}"><i></i><span>Off</span></button>
        <b>${K.name}</b><span class="ct-hint">${K.hint}</span><canvas class="ct-mini" data-m="${K.k}" width="192" height="44" aria-hidden="true"></canvas>
      </div>`).join('')}
    </div>
    <div class="ct-str">
      <label for="ct-amt">Strength</label>
      <output class="ct-big" for="ct-amt"><span>60</span>%</output>
      <input type="range" id="ct-amt" min="0" max="100" step="1" list="ct-ticks" title="Double-click to reset to 60%">
      <datalist id="ct-ticks"><option value="0"></option><option value="25"></option><option value="50"></option><option value="75"></option><option value="100"></option></datalist>
    </div>
    <details class="ct-adv"><summary>Amount per shape</summary>
      <div class="ct-advs">${KINDS.map(K => `<label>${K.name}<input type="range" min="0" max="150" step="5" data-amt="${K.k}"><output></output></label>`).join('')}</div>
    </details>
    <div class="ct-target">
      <span class="ct-lbl" id="ct-to">Apply to</span>
      <div class="ct-seg" role="radiogroup" aria-labelledby="ct-to">
        <button role="radio" data-s="clips">Clip</button><button role="radio" data-s="track">Track</button><button role="radio" data-s="all">All tracks</button>
      </div>
      <label class="ct-only"><input type="checkbox"> <span></span></label>
      <span class="ct-loophint">Set the loop markers to shape just one section</span>
    </div>
    <footer class="ct-foot">
      <button class="ct-link" data-a="remove">Remove contour…</button>
      <button class="ct-link" data-a="undo" hidden>Undo</button>
      <button class="ct-go" data-a="go">Contour this clip</button>
    </footer>`;
  document.body.append(dlg);
  const q = s => dlg.querySelector(s), qa = s => [...dlg.querySelectorAll(s)];
  const field = q('.ct-field canvas'), fx = field.getContext('2d');

  function goLabel(count) {
    if (!S.dirty) return 'Applied';
    if (S.scope === 'clips') { const n = L.selClips().length; return n > 1 ? `Contour ${n} clips` : 'Contour this clip'; }
    if (S.scope === 'track') { const t = L.trackById(L.sel.track); return `Contour ${t ? t.name : 'this track'}`; }
    return 'Contour all tracks';
  }
  function sync() {
    const P = prefs(), T = targets(), clips = L.selClips().filter(r => r.track.type !== 'audio'), t = L.trackById(L.sel.track);
    // target
    const ok = { clips: clips.length > 0, track: !!t && t.type !== 'audio', all: true };
    qa('.ct-seg button').forEach(b => {
      const s = b.dataset.s; b.setAttribute('aria-checked', String(S.scope === s)); b.disabled = !ok[s];
      b.title = s === 'clips' && !ok.clips ? 'Select a clip on the timeline first' : s === 'track' && !ok.track ? (t ? 'Audio tracks have no notes to shape' : 'Select a track first') : '';
    });
    const lp = p().loop;
    q('.ct-only').hidden = !lp.on; q('.ct-loophint').hidden = lp.on;
    if (lp.on) { const a = Math.floor(lp.start / 4) + 1, b = Math.max(a, Math.ceil(lp.end / 4)); q('.ct-only span').textContent = a === b ? `Only bar ${a} (the loop)` : `Only bars ${a}–${b} (the loop)`; q('.ct-only input').checked = S.only; }
    // shapes
    qa('.ct-led').forEach(b => { const on = !!P[b.dataset.k]; b.setAttribute('aria-checked', String(on)); b.querySelector('span').textContent = on ? 'On' : 'Off'; b.closest('.ct-row').classList.toggle('on', on); });
    const pct = Math.round(P.amount * 100);
    q('#ct-amt').value = pct; q('#ct-amt').style.setProperty('--v', pct + '%'); q('.ct-big span').textContent = pct;
    qa('[data-amt]').forEach(r => { const v = Math.round((P.amt[r.dataset.amt] ?? 1) * 100); r.value = v; r.nextElementSibling.textContent = v + '%'; r.disabled = !P[r.dataset.amt]; });
    // layer stack
    const tracks = [...new Set(T.pairs.map(([x]) => x))], avg = tracks.length ? tracks.reduce((s, x) => s + x.vol, 0) / tracks.length : 0;
    const autoF = tracks.length ? tracks.filter(x => x.auto && Object.values(x.auto).some(a => Array.isArray(a) && a.length)).length / tracks.length : 0;
    const lv = [clamp(avg, 0, 1), autoF, S.bypass || !kindsOn(P) || !S.live ? 0 : P.amount];
    qa('.ct-layer').forEach((el, i) => { el.querySelector('b').style.height = Math.round(lv[i] * 100) + '%'; el.classList.toggle('none', !lv[i]); });
    // A/B
    q('[data-a="a"]').setAttribute('aria-pressed', String(!S.bypass)); q('[data-a="b"]').setAttribute('aria-pressed', String(S.bypass));
    dlg.classList.toggle('bypass', S.bypass);
    // empty state and actions
    const empty = q('.ct-empty');
    empty.hidden = T.count > 0;
    empty.textContent = S.scope === 'clips' && !clips.length ? 'Select a clip on the timeline, or choose Track or All tracks.' : S.only ? 'No notes inside the loop. Move the loop markers over a section with notes.' : 'Nothing to shape here yet: these clips have no notes.';
    const go = q('[data-a="go"]');
    go.textContent = goLabel(T.count); go.disabled = !T.count || !kindsOn(P) || !S.dirty;
    go.title = !kindsOn(P) ? 'Turn on at least one shape' : '';
    q('[data-a="remove"]').disabled = !T.pairs.some(([x, c]) => (c.notes || []).some(n => S.snap && S.snap.get(n)));
    q('.ct-play span').textContent = L.engine.playing ? '■' : '▶';
    q('.ct-play').setAttribute('aria-label', L.engine.playing ? 'Stop' : 'Play');
  }

  // ---------- the landscape ----------
  const COLS = 64, ROWS = 32, K = 9;
  const plane = new Float32Array(COLS * ROWS);
  for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) plane[j * COLS + i] = j / (ROWS - 1);
  const Tcur = new Float32Array(plane), Ttgt = new Float32Array(plane);
  let sCur = 0, sTgt = 0, pts = [], span = { t0: 0, t1: 1 }, ripples = [], sweep = null, tone = 0, toneTgt = 0;
  // smooth value noise, steady for a given spot
  const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  const vnoise = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1); return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1; };
  function terrain() {
    const P = prefs(), { pairs, keep } = targets(), A = k => P.amount * (P.amt[k] ?? 1);
    pts = [];
    for (const [t, c] of pairs) for (const n of c.notes || []) { const b = c.start + n.s; if (keep(b)) pts.push({ b, l: n.l, p: n.p, v: n.v, a: n.a, drums: t.type === 'drums' }); }
    toneTgt = P.muf ? 0.16 * (P.amt.muf ?? 1) : 0;
    if (!pts.length) { Ttgt.set(plane); return; }
    const pitched = pts.filter(x => !x.drums).map(x => x.p);
    let lo = pitched.length ? Math.min(...pitched) - 3 : 36, hi = pitched.length ? Math.max(...pitched) + 3 : 84;
    if (hi - lo < 14) { const m = (hi + lo) / 2; lo = m - 7; hi = m + 7; }
    span = { t0: Math.min(...pts.map(x => x.b)), t1: Math.max(...pts.map(x => x.b + x.l)) };
    const tl = Math.max(span.t1 - span.t0, 1), spread = P.pan ? 1 + 0.8 * (P.amt.pan ?? 1) : 1, loose = P.t ? 0.09 * (P.amt.t ?? 1) : 0;
    const bump = new Float32Array(COLS * ROWS), step = Math.ceil(pts.length / 500);
    for (let q2 = 0; q2 < pts.length; q2 += step) {
      const n = pts[q2], pitch = n.drums ? lo + (((n.p - 36) % 9 + 9) % 9) / 8 * (hi - lo) : n.p;
      const x0 = (pitch - lo) / (hi - lo), cx = (0.5 + (x0 - 0.5) * spread) * (COLS - 1), cy = (n.b - span.t0) / tl * (ROWS - 1);
      const gain = P.v && n.a && n.a.v ? n.a.v ** 3 : 1, amp = n.v * gain * step, rx = 2.4 * (P.pan ? 1 + 0.2 * (P.amt.pan ?? 1) : 1), ry = clamp(n.l / tl * (ROWS - 1), 0.9, 4);
      for (let j = Math.max(0, Math.floor(cy - ry * 2.5)); j <= Math.min(ROWS - 1, Math.ceil(cy + ry * 2.5)); j++)
        for (let i = Math.max(0, Math.floor(cx - rx * 2.5)); i <= Math.min(COLS - 1, Math.ceil(cx + rx * 2.5)); i++)
          bump[j * COLS + i] += amp * Math.exp(-((i - cx) ** 2) / (2 * rx * rx) - ((j - cy) ** 2) / (2 * ry * ry));
    }
    let mx = 0; for (const b of bump) mx = Math.max(mx, b);
    for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) {
      const k = j * COLS + i;
      Ttgt[k] = clamp(0.2 * plane[k] + 0.7 * (mx ? (bump[k] / mx) ** 0.65 : 0) + 0.04 + vnoise(i * 0.16, j * 0.22) * 0.05 + (loose ? vnoise(i * 0.7 + 9, j * 0.9) * loose : 0), 0, 1);
    }
    void A;
  }
  // tone ramp: cool and dark at the bottom of the land, warm and bright at the peaks
  const RAMP = [[17, 22, 38], [26, 40, 98], [46, 74, 214], [126, 124, 118], [255, 107, 74], [255, 196, 84]];
  const ramp = u => { u = clamp(u, 0, 1) * (RAMP.length - 1); const i = Math.min(RAMP.length - 2, Math.floor(u)), f = u - i, a = RAMP[i], b = RAMP[i + 1]; return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]; };
  const LUT = []; // band colours, rebuilt when the tone shifts
  let lutTone = -1;
  const buildLut = () => { LUT.length = 0; for (let b = 0; b < K; b++) { const c = ramp(b / (K - 1) * 0.92 + tone); LUT.push(c.map(v => v * 0.62 + 6)); } lutTone = tone; };
  const off = document.createElement('canvas'), ox = off.getContext('2d');
  const H = new Float32Array(COLS * ROWS);
  function draw() {
    const dpr = Math.min(2, devicePixelRatio || 1), W = Math.round(field.clientWidth * dpr), Hh = Math.round(field.clientHeight * dpr);
    if (!W || !Hh) return;
    if (field.width !== W || field.height !== Hh) { field.width = W; field.height = Hh; }
    for (let k = 0; k < H.length; k++) H[k] = plane[k] + (Tcur[k] - plane[k]) * sCur;
    if (Math.abs(lutTone - tone) > 0.002) buildLut();
    // the bands, at half resolution
    const w2 = Math.max(2, W >> 2), h2 = Math.max(2, Hh >> 2);
    if (off.width !== w2 || off.height !== h2) { off.width = w2; off.height = h2; }
    const img = ox.createImageData(w2, h2), d = img.data;
    for (let y = 0; y < h2; y++) {
      const gy = y / (h2 - 1) * (ROWS - 1), j = Math.min(ROWS - 2, Math.floor(gy)), fy = gy - j;
      for (let x = 0; x < w2; x++) {
        const gx = x / (w2 - 1) * (COLS - 1), i = Math.min(COLS - 2, Math.floor(gx)), fx2 = gx - i, k = j * COLS + i;
        const h = (H[k] * (1 - fx2) + H[k + 1] * fx2) * (1 - fy) + (H[k + COLS] * (1 - fx2) + H[k + COLS + 1] * fx2) * fy;
        const c = LUT[Math.min(K - 1, Math.max(0, Math.floor(h * K)))], o = (y * w2 + x) * 4;
        d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255;
      }
    }
    ox.putImageData(img, 0, 0);
    fx.imageSmoothingEnabled = false; fx.drawImage(off, 0, 0, W, Hh);
    // contour lines (marching squares)
    const sx = W / (COLS - 1), sy = Hh / (ROWS - 1);
    fx.lineWidth = Math.max(1, dpr); fx.lineJoin = 'round';
    for (let b = 1; b < K; b++) {
      const lv = b / K;
      fx.strokeStyle = `rgba(240,236,226,${(b % 3 === 0 ? 0.55 : 0.26) + (S.hover ? 0.2 : 0)})`;
      fx.beginPath();
      for (let j = 0; j < ROWS - 1; j++) for (let i = 0; i < COLS - 1; i++) {
        const k = j * COLS + i, a = H[k], bb = H[k + 1], c = H[k + COLS + 1], e = H[k + COLS];
        const idx = (a > lv ? 8 : 0) | (bb > lv ? 4 : 0) | (c > lv ? 2 : 0) | (e > lv ? 1 : 0);
        if (!idx || idx === 15) continue;
        const f = (u, v) => (lv - u) / (v - u || 1e-6);
        const T = [(i + f(a, bb)) * sx, j * sy], R = [(i + 1) * sx, (j + f(bb, c)) * sy], B = [(i + f(e, c)) * sx, (j + 1) * sy], Lf = [i * sx, (j + f(a, e)) * sy];
        const seg = (u, v) => { fx.moveTo(u[0], u[1]); fx.lineTo(v[0], v[1]); };
        switch (idx) {
          case 1: case 14: seg(Lf, B); break;
          case 2: case 13: seg(B, R); break;
          case 3: case 12: seg(Lf, R); break;
          case 4: case 11: seg(T, R); break;
          case 5: seg(Lf, T); seg(B, R); break;
          case 6: case 9: seg(T, B); break;
          case 7: case 8: seg(Lf, T); break;
          case 10: seg(T, R); seg(Lf, B); break;
        }
      }
      fx.stroke();
    }
    // the playhead and the notes sounding now: the only things that glow
    const tl = Math.max(span.t1 - span.t0, 1);
    if (L.engine.playing && pts.length) {
      const beat = L.engine.currentBeat(), y = (beat - span.t0) / tl * Hh;
      if (y >= 0 && y <= Hh) { fx.strokeStyle = '#c6f432'; fx.lineWidth = 1.5 * dpr; fx.beginPath(); fx.moveTo(0, y); fx.lineTo(W, y); fx.stroke(); }
    }
    for (const r of ripples) {
      const k = r.age / 700, rad = (6 + k * 46) * dpr;
      fx.strokeStyle = `rgba(198,244,50,${(1 - k) * 0.9})`; fx.lineWidth = 1.5 * dpr;
      fx.beginPath(); fx.arc(r.x * W, r.y * Hh, rad, 0, Math.PI * 2); fx.stroke();
    }
    if (sweep) {
      const k = sweep.age / 600, y = k * Hh;
      fx.fillStyle = 'rgba(255,107,74,.10)'; fx.fillRect(0, 0, W, y);
      fx.strokeStyle = '#ff6b4a'; fx.lineWidth = 2 * dpr; fx.beginPath(); fx.moveTo(0, y); fx.lineTo(W, y); fx.stroke();
    }
  }
  // where a note sits on the landscape, for ripples
  function spot(n) {
    const pitched = pts.filter(x => !x.drums).map(x => x.p), P = prefs();
    let lo = pitched.length ? Math.min(...pitched) - 3 : 36, hi = pitched.length ? Math.max(...pitched) + 3 : 84;
    if (hi - lo < 14) { const m = (hi + lo) / 2; lo = m - 7; hi = m + 7; }
    const pitch = n.drums ? lo + (((n.p - 36) % 9 + 9) % 9) / 8 * (hi - lo) : n.p, spread = P.pan ? 1 + 0.8 * (P.amt.pan ?? 1) * sCur / Math.max(P.amount, 0.01) : 1;
    return { x: clamp(0.5 + ((pitch - lo) / (hi - lo) - 0.5) * Math.min(spread, 1.8), 0.02, 0.98), y: (n.b - span.t0) / Math.max(span.t1 - span.t0, 1) };
  }
  const ripple = (x, y) => { if (!reduced()) ripples.push({ x, y, age: 0 }); if (ripples.length > 48) ripples.shift(); };

  // ---------- meters: level and stereo width of the whole mix ----------
  let tap = null, lvl = 0, wid = 0;
  function openTap() {
    try {
      const G = L.engine.graph(), c = G.ctx, split = c.createChannelSplitter(2), aL = c.createAnalyser(), aR = c.createAnalyser();
      aL.fftSize = aR.fftSize = 1024; G.limiter.connect(split); split.connect(aL, 0); split.connect(aR, 1);
      tap = { G, split, aL, aR, bl: new Float32Array(1024), br: new Float32Array(1024) };
    } catch { tap = null; }
  }
  function closeTap() { if (tap) try { tap.G.limiter.disconnect(tap.split); } catch { /* gone */ } tap = null; }
  function meters() {
    let L2 = 0, W2 = 0;
    if (L.engine.playing && (!tap || tap.G !== L.engine.graph())) { closeTap(); openTap(); } // the engine may have rebuilt its graph
    if (tap && L.engine.playing) {
      tap.aL.getFloatTimeDomainData(tap.bl); tap.aR.getFloatTimeDomainData(tap.br);
      let pk = 0, m = 0, s = 0;
      for (let i = 0; i < 1024; i++) { const l = tap.bl[i], r = tap.br[i]; pk = Math.max(pk, Math.abs(l), Math.abs(r)); m += ((l + r) / 2) ** 2; s += ((l - r) / 2) ** 2; }
      L2 = pk > 1e-5 ? clamp((20 * Math.log10(pk) + 48) / 48, 0, 1) : 0; W2 = m > 1e-9 ? clamp(Math.sqrt(s / m), 0, 1) : 0;
    }
    lvl += (L2 - lvl) * 0.35; wid += (W2 - wid) * 0.2;
    if (lvl < 0.004) lvl = 0; if (wid < 0.004) wid = 0;
    const [a, b] = qa('.ct-meter b'); a.style.width = (lvl * 100).toFixed(1) + '%'; b.style.width = (wid * 100).toFixed(1) + '%';
    return lvl > 0 || wid > 0;
  }

  // ---------- the loop: runs only while something is moving ----------
  let raf = 0, last = 0, lastBeat = null;
  const kick = () => { if (!raf && dlg.open) raf = requestAnimationFrame(tick); };
  function tick(now) {
    raf = 0;
    if (!dlg.open) return;
    const dt = Math.min(64, last ? now - last : 16); last = now;
    let busy = false;
    const k = reduced() ? 1 : 1 - Math.exp(-dt / 60);
    sTgt = S.bypass || !S.live || !kindsOn(prefs()) ? 0 : Math.max(prefs().amount, 0.0001) ** 0.7;
    if (Math.abs(sTgt - sCur) > 0.002) { sCur += (sTgt - sCur) * k; busy = true; } else sCur = sTgt;
    const tT = S.bypass || !S.live ? 0 : toneTgt * prefs().amount;
    if (Math.abs(tT - tone) > 0.002) { tone += (tT - tone) * k; busy = true; } else tone = tT;
    for (let i = 0; i < Tcur.length; i++) { const d = Ttgt[i] - Tcur[i]; if (Math.abs(d) > 0.002) { Tcur[i] += d * k; busy = true; } else Tcur[i] = Ttgt[i]; }
    if (L.engine.playing) {
      busy = true;
      const beat = L.engine.currentBeat();
      if (lastBeat !== null && beat > lastBeat && beat - lastBeat < 2) for (const n of pts) if (n.b > lastBeat && n.b <= beat) { const s = spot(n); ripple(s.x, s.y); }
      lastBeat = beat;
    } else lastBeat = null;
    ripples.forEach(r => { r.age += dt; }); ripples = ripples.filter(r => r.age < 700); if (ripples.length) busy = true;
    if (sweep) { sweep.age += dt; if (sweep.age >= 600) sweep = null; else busy = true; }
    draw();
    if (meters()) busy = true;
    const ps = q('.ct-play span'), pl = L.engine.playing ? '■' : '▶'; if (ps.textContent !== pl) sync();
    if (busy) raf = requestAnimationFrame(tick); else last = 0;
  }

  // ---------- small previews beside each shape, drawn from the notes as shaped ----------
  function minis() {
    const P = prefs(), tl = Math.max(span.t1 - span.t0, 1), list = pts.length > 64 ? pts.filter((_, i) => i % Math.ceil(pts.length / 64) === 0) : pts;
    qa('.ct-mini').forEach(cv => {
      const m = cv.dataset.m, c = cv.getContext('2d'), w = cv.width, h = cv.height, on = P[m] && S.live && !S.bypass;
      c.clearRect(0, 0, w, h);
      c.strokeStyle = '#3a4050'; c.lineWidth = 2; c.beginPath(); c.moveTo(0, h / 2); c.lineTo(w, h / 2); c.stroke();
      if (!on || !list.length) return;
      const X = n => 6 + (n.b - span.t0) / tl * (w - 12);
      c.lineWidth = 3; c.strokeStyle = '#ff6b4a'; c.fillStyle = '#ff6b4a';
      for (const n of list) {
        const a = n.a || {};
        if (m === 'v' && a.v) { const db = 20 * Math.log10(a.v); c.beginPath(); c.moveTo(X(n), h / 2); c.lineTo(X(n), h / 2 - db * 3.2); c.stroke(); }
        if (m === 'pan' && a.pan !== undefined) { c.beginPath(); c.arc(w / 2 + a.pan * w * 0.75, 6 + (n.b - span.t0) / tl * (h - 12), 3, 0, 7); c.fill(); }
        if (m === 'muf' && a.muf !== undefined) { const col = ramp(0.95 - a.muf * 2.4); c.fillStyle = `rgb(${col.map(Math.round)})`; c.fillRect(X(n) - 2, 8, 4, h - 16); }
        if (m === 't' && a.t !== undefined) { c.strokeStyle = '#59606f'; c.beginPath(); c.moveTo(X(n), 8); c.lineTo(X(n), h / 2); c.stroke(); c.strokeStyle = '#ff6b4a'; c.beginPath(); c.moveTo(X(n) + a.t * 500, h / 2); c.lineTo(X(n) + a.t * 500, h - 8); c.stroke(); }
      }
    });
  }

  // ---------- applying ----------
  function showCount() { const el = q('.ct-count'); el.hidden = false; void el.offsetWidth; el.classList.add('in'); }
  function hideCount() { const el = q('.ct-count'); el.classList.remove('in'); el.hidden = true; }
  function markClips(cls, on, ids) {
    for (const id of ids) { const el = document.querySelector(`.clip[data-clip="${id}"]`); if (!el) continue; if (on) { el.classList.remove(cls); void el.offsetWidth; } el.classList.toggle(cls, on); }
  }
  function apply() {
    const P = prefs(), T = targets();
    if (!T.count || !kindsOn(P)) return;
    S.live = true; preview();
    const tracks = new Set(T.pairs.map(([t]) => t));
    tracks.forEach(t => { t.auraPrefs = JSON.parse(JSON.stringify(P)); });
    p().auraPrefs = JSON.parse(JSON.stringify(P));
    L.commit(); snapshot(); S.dirty = false;
    q('.ct-count b').textContent = T.count.toLocaleString();
    hideCount();
    const ids = T.pairs.map(([, c]) => c.id);
    requestAnimationFrame(() => markClips('ct-sweep', true, ids));
    setTimeout(() => markClips('ct-sweep', false, ids), 900);
    if (!reduced()) { sweep = { age: 0 }; kick(); }
    setTimeout(() => { if (dlg.open && !S.dirty) showCount(); }, reduced() ? 0 : 620);
    q('[data-a="undo"]').hidden = false;
    L.toast(`Contour shaped ${T.count} note${T.count === 1 ? '' : 's'} on ${tracks.size} track${tracks.size === 1 ? '' : 's'}`, 8000, { label: 'Undo', fn: undo });
    sync();
  }
  function undo() {
    L.undo(); snapshot(); S.live = false; S.dirty = true; hideCount();
    q('[data-a="undo"]').hidden = true;
    if (dlg.open) { terrain(); minis(); sync(); kick(); }
  }
  async function remove() {
    const T = targets(), where = S.scope === 'clips' ? (L.selClips().length > 1 ? 'the selected clips' : 'this clip') : S.scope === 'track' ? (L.trackById(L.sel.track) || {}).name : 'every track';
    if (!await L.ask(`Remove Contour from ${esc(where)}${S.only ? ' inside the loop' : ''}? The notes go back to how you played them.`, 'Remove', 'Keep it')) return;
    restore();
    let n = 0;
    for (const [, c] of T.pairs) for (const x of c.notes || []) if (T.keep(c.start + x.s) && x.a) { delete x.a; n++; }
    L.commit(); snapshot(); S.live = false; S.dirty = true; hideCount();
    terrain(); minis(); sync(); kick(); // the land flattens back
    L.toast(`Contour removed from ${n} note${n === 1 ? '' : 's'}`, 6000, { label: 'Undo', fn: undo });
  }
  function setBypass(on) { S.bypass = on; L.contour.bypass = on; minis(); sync(); kick(); }

  // ---------- events ----------
  dlg.addEventListener('click', e => {
    const led = e.target.closest('.ct-led'), seg = e.target.closest('.ct-seg button'), a = e.target.closest('[data-a]')?.dataset.a;
    if (led) { const P = prefs(); P[led.dataset.k] = !P[led.dataset.k]; ripple(0.5, 0.5); changed(); return; }
    if (seg && !seg.disabled) { S.scope = seg.dataset.s; changed(); return; }
    if (a === 'close') dlg.close();
    else if (a === 'go') apply();
    else if (a === 'remove') remove();
    else if (a === 'undo') undo();
    else if (a === 'a') setBypass(false);
    else if (a === 'b') setBypass(true);
    else if (a === 'play') { L.engine.toggle(); sync(); kick(); }
  });
  dlg.addEventListener('input', e => {
    if (e.target.id === 'ct-amt') { prefs().amount = +e.target.value / 100; q('.ct-big span').textContent = e.target.value; changed(); }
    else if (e.target.dataset.amt) { prefs().amt[e.target.dataset.amt] = +e.target.value / 100; changed(); }
  });
  q('#ct-amt').addEventListener('dblclick', () => { prefs().amount = 0.6; changed(); });
  q('.ct-only input').addEventListener('change', e => { S.only = e.target.checked; changed(); });
  const go = q('[data-a="go"]');
  go.addEventListener('pointerenter', () => { S.hover = true; markClips('ct-target', true, targets().pairs.map(([, c]) => c.id)); kick(); });
  go.addEventListener('pointerleave', () => { S.hover = false; document.querySelectorAll('.clip.ct-target').forEach(el => el.classList.remove('ct-target')); kick(); });
  // Space: hold to hear the original (A/B); the panel keeps it from reaching the transport
  const typing = el => el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['range', 'checkbox'].includes(el.type)));
  dlg.addEventListener('keydown', e => {
    if (e.code === 'Space' && !typing(e.target)) { e.preventDefault(); e.stopPropagation(); if (!e.repeat) { S.hold = true; setBypass(true); } }
    else if (e.key !== 'Escape') e.stopPropagation();
  });
  dlg.addEventListener('keyup', e => { if (e.code === 'Space' && S.hold) { e.preventDefault(); S.hold = false; setBypass(false); } });
  dlg.addEventListener('close', () => {
    restore(); S.snap = null; S.bypass = false; S.hold = false; L.contour.bypass = false;
    document.querySelectorAll('.clip.ct-target').forEach(el => el.classList.remove('ct-target'));
    closeTap(); hideCount();
  });

  function open() {
    const clips = L.selClips().filter(r => r.track.type !== 'audio'), t = L.trackById(L.sel.track);
    S.scope = clips.length ? 'clips' : t && t.type !== 'audio' ? 'track' : 'all';
    S.only = false; S.live = true; S.dirty = true;
    q('[data-a="undo"]').hidden = true; hideCount();
    snapshot();
    sCur = 0; Tcur.set(plane); ripples = []; sweep = null;
    dlg.showModal(); openTap();
    preview(); // the land rises from flat to the shaped music
    q('.ct-go').focus();
  }
  const btn = $('#b-contour');
  btn.onclick = open;
  const has = c => !!(c.notes && c.notes.some(n => n.a));
  L.on('change', () => { btn.classList.toggle('has', !!(L.project && L.project.tracks.some(t => !t.auraOff && t.clips.some(has)))); });

  // what the engine asks: the change Contour makes to one note, or null
  const of = (t, n) => (!L.contour.bypass && !t.auraOff && n.a) || null;
  return { open, of, has, bypass: false, KINDS };
})();
