'use strict';
// Contour: the smart mix. It shapes every note the way a real player would.
// The mix has three levels, each on top of the one before:
//   1. the track's volume (its fader), 2. your own automation lines, 3. Contour, note by note.
// Applied changes live on each note as n.a = { v: volume multiplier, pan: -1..1, muf: 0..1 (how muffled), t: seconds
// early or late }, editable in the Editor's lane; a track's Contour can be switched off (t.auraOff) without losing it.
// Contour is a tab in the bottom panel, so the timeline stays in view. While the tab is open you hear and see a preview
// (playback and the clips use it) that is kept apart from the notes, so nothing is saved until you press Apply.
// Contour has its own colours, the same in every theme (the ember ramp: gold, coral, rose, plum), so it is never
// mistaken for the theme's accent, which stays for the playhead and the record button.
L.contour = (() => {
  const { $, esc, clamp } = L;
  const KINDS = [
    { k: 'v', name: 'Volume', hint: 'High notes lift', tip: 'Higher notes a little louder and lower ones softer. Strong beats lean in and in-between notes step back. Phrases build to their peak and settle at the end. The tune in a chord sits over the inner notes. A repeated note is never played twice the same. Drums get accents that suit each drum.' },
    { k: 'pan', name: 'Pan', hint: 'Low left, high right', tip: 'Spreads notes across the stereo picture by pitch, low to the left and high to the right, like sitting in front of a piano or an ensemble. Chords spread a little wider.' },
    { k: 'muf', name: 'Tone', hint: 'Soft notes darker', tip: 'Softer and lower notes are a little darker, louder and higher ones brighter, as on a real instrument.' },
    { k: 't', name: 'Timing', hint: 'Loose, like a player', tip: 'A human feel: every note a hair off the grid, off-beats a few milliseconds late, low instruments like the bass a touch behind, and chords that roll up from the bottom note instead of starting all at once.' },
    { k: 'ph', name: 'Phrasing', hint: 'Legato and swells', tip: 'For bowed, blown and sung parts (strings, winds, brass, voices, pads): each note runs a little into the next, like a bow or a breath, instead of stopping short like a keyboard, and long notes swell and fade instead of holding flat. Rests stay rests.' },
  ];
  const DEF = () => ({ v: true, pan: true, muf: true, t: true, ph: true, amount: 0.6, amt: { v: 1, pan: 1, muf: 1, t: 1, ph: 1 } });
  // ---------- instruments: family, playable range (MIDI notes), seat in the orchestra (pan) and how far back it sits (reverb) ----------
  const FAMS = [
    [/nyckelharpa/, 'strings', 48, 93, 0.1, 0.16],
    [/piccolo/, 'wind', 74, 108, 0, 0.26], [/flute|pan ?flute|recorder|whistle|ocarina|shakuhachi/, 'wind', 60, 98, -0.1, 0.25],
    [/oboe|english horn/, 'wind', 52, 91, 0.05, 0.25], [/clarinet/, 'wind', 50, 94, -0.05, 0.25], [/bassoon/, 'wind', 34, 75, 0.12, 0.26], [/sax/, 'wind', 49, 81, 0.1, 0.22],
    [/french horn|^horn/, 'brass', 34, 77, -0.25, 0.36], [/trumpet/, 'brass', 54, 86, 0.1, 0.3], [/trombone/, 'brass', 40, 72, 0.2, 0.32], [/tuba/, 'brass', 28, 58, 0.3, 0.32], [/brass/, 'brass', 34, 86, 0.15, 0.3],
    [/timpani/, 'timp', 40, 57, 0, 0.4],
    [/pizzicato/, 'pluck', 28, 100, -0.15, 0.2], [/harp/, 'pluck', 23, 103, -0.35, 0.24],
    [/violin|fiddle/, 'strings', 55, 103, -0.3, 0.18], [/viola/, 'strings', 48, 88, -0.1, 0.2], [/cello/, 'strings', 36, 76, 0.25, 0.2], [/contrabass|double bass/, 'strings', 28, 67, 0.35, 0.2],
    [/string|tremolo|orchestra/, 'strings', 28, 103, -0.12, 0.22],
    [/choir|voice|aah|ooh|vox/, 'voice', 40, 84, 0, 0.3], [/pad|warm|sweep|halo/, 'pad', 0, 127, 0, 0.3], [/organ|accordion|harmonica/, 'organ', 0, 127, 0, 0.2],
    [/bass/, 'bass', 28, 67, 0, 0.1], [/guitar|banjo|sitar|koto|shamisen|ukulele/, 'pluck', 40, 88, 0.15, 0.16], [/piano|keys|rhodes|clav|harpsi|celesta|glock|vibra|marimba|xylo|bell/, 'keys', 0, 127, 0, 0.17],
  ];
  const SUSTAIN = new Set(['strings', 'wind', 'brass', 'voice', 'pad', 'organ']), BREATH = new Set(['wind', 'brass', 'voice']);
  function fam(t) {
    if (t.type === 'drums') return { f: 'drums', lo: 0, hi: 127, seat: 0, room: 0.12 };
    const name = ((t.inst && t.inst.preset) || t.name || '').toLowerCase(), hit = FAMS.find(([re]) => re.test(name));
    const r = hit ? { f: hit[1], lo: hit[2], hi: hit[3], seat: hit[4], room: hit[5] } : { f: 'synth', lo: 0, hi: 127, seat: 0, room: 0.2 };
    if (/solo|lead|melody/.test((t.name || '').toLowerCase())) { r.seat = 0; r.room = Math.min(r.room, 0.15); r.solo = true; }
    return r;
  }
  // the ember ramp: 0 = gold, 1 = plum
  const EMBER = [[255, 194, 75], [255, 107, 74], [232, 69, 124], [107, 46, 122]];
  const ember = u => { u = clamp(u, 0, 1) * 3; const i = Math.min(2, Math.floor(u)), f = u - i, a = EMBER[i], b = EMBER[i + 1]; return [0, 1, 2].map(k => Math.round(a[k] + (b[k] - a[k]) * f)); };
  const css = (c, al = 1) => `rgba(${c[0]},${c[1]},${c[2]},${al})`;
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const noise = (seed) => { let h = 2166136261; for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619); return ((h >>> 0) / 4294967296) * 2 - 1; };
  const median = a => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 60; };

  // ---------- the rules: work out each note's changes into out (note -> changes, or null for none) ----------
  function shape(t, c, opts, keep, out) {
    const drums = t.type === 'drums', A = k => opts.amount * ((opts.amt && opts.amt[k]) ?? 1);
    const notes = c.notes.filter(n => keep(c.start + n.s)).sort((a, b) => a.s - b.s || a.p - b.p);
    if (!notes.length) return 0;
    const centre = median(t.clips.flatMap(k => (k.notes || []).map(n => n.p)));
    const group = new Map();
    for (const n of notes) { const k = Math.round(n.s * 50); if (!group.has(k)) group.set(k, []); group.get(k).push(n); }
    const phrases = []; let cur = [], end = -Infinity;
    for (const n of notes) { if (n.s - end >= 1 && cur.length) { phrases.push(cur); cur = []; } cur.push(n); end = Math.max(end, n.s + n.l); }
    if (cur.length) phrases.push(cur);
    const arc = new Map(), last = new Set(), first = new Set(), F = fam(t), spb = 60 / (p().bpm || 120);
    for (const ph of phrases) {
      const a = ph[0].s, b = ph[ph.length - 1].s, span = Math.max(b - a, 1e-6);
      const top = ph.reduce((m, n) => n.p > m.p ? n : m, ph[0]), peak = ph.length > 2 ? (top.s - a) / span : 0.6;
      for (const n of ph) { const x = (n.s - a) / span, d = x <= peak ? (peak ? x / peak : 1) : (1 - peak ? (1 - x) / (1 - peak) : 1); arc.set(n, ph.length > 2 ? d * 1.6 - 0.8 : 0); }
      if (ph.length > 2) for (const n of group.get(Math.round(ph[ph.length - 1].s * 50))) last.add(n);
      for (const n of group.get(Math.round(ph[0].s * 50))) first.add(n);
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
        if (first.has(n)) db += 0.9; // a phrase starts with a lean
        const nx = notes[i + 1]; if (nx && !last.has(n) && nx.s - (n.s + n.l) >= 0.5) db -= 0.6; // softer going into a rest
        if (n.l >= 2) db += 0.8; else if (n.l <= 0.25) db -= 0.8;
        const ch = group.get(Math.round(n.s * 50));
        if (ch.length > 1) { const ps = ch.map(x => x.p), hi = Math.max(...ps), lo = Math.min(...ps); db += n.p === hi ? 1.2 : n.p === lo ? 0.4 : -1.5; }
        rep = prev && prev.p === n.p ? rep + 1 : 0;
        db += [0, -0.9, 0.4][rep % 3]; // a repeated note is never struck the same way twice
      }
      db += noise(seed) * 0.6;
      const a = n.a ? { ...n.a } : {};
      // the rules above are in the scale of a gentle player; Contour plays it out about twice as wide, up to 9 dB either way
      if (opts.v) a.v = +(10 ** (clamp(db * 2.2 * A('v'), -9, 9) / 20)).toFixed(3); else delete a.v;
      if (opts.pan && !drums) {
        const ch = group.get(Math.round(n.s * 50)), wide = ch.length > 1 ? 1.25 : 1, spread = F.f === 'keys' || F.f === 'synth' || F.f === 'pluck' ? 0.45 : 0.15;
        a.pan = +clamp((F.seat + (n.p - centre) / 24 * spread * wide + noise(seed + 'p') * 0.04) * A('pan'), -0.7, 0.7).toFixed(3);
      } else delete a.pan;
      if (opts.muf) a.muf = +clamp((0.1 - db * 0.035 + (centre - n.p) / 48 * 0.15 + (drums ? 0 : 0.02)) * A('muf'), 0, 0.35).toFixed(3); else delete a.muf;
      if (opts.t) {
        let s = on(0.5) ? 0.008 : on(0.25) || on(0.75) ? 0.004 : 0;
        const ch = group.get(Math.round(n.s * 50));
        if (!drums && ch.length > 1) { const sorted = ch.map(x => x.p).sort((x, y) => x - y); s += sorted.indexOf(n.p) * 0.005; }
        s += noise(seed + 't') * spb / 64; // about a 64th of a beat either way
        if (F.f === 'bass' || (!drums && centre < 48)) s += 0.006; // low instruments sit a touch behind
        a.t = +clamp(s * A('t'), -0.025, 0.03).toFixed(4);
      } else delete a.t;
      if (opts.ph && SUSTAIN.has(F.f)) {
        // legato: run into the next note (not the same pitch, and not across a rest) by about 50 ms
        const nx = notes.slice(i + 1).find(x => x.s > n.s + 0.01), gap = nx ? nx.s - (n.s + n.l) : 9;
        if (nx && nx.p !== n.p && gap > -0.05 && gap < 0.5) a.l = +clamp((gap * spb + 0.05) * A('ph'), 0, 0.6).toFixed(3); else delete a.l;
        if (n.l >= 1.5) a.sw = +clamp((n.l - 1) / 3, 0.3, 1).toFixed(2) * Math.min(1, A('ph') / 0.6); else delete a.sw;
        if (a.sw) a.sw = +clamp(a.sw, 0, 1).toFixed(2);
      } else { delete a.l; delete a.sw; }
      out.set(n, Object.keys(a).length ? a : null);
      prev = n;
    });
    return notes.length;
  }
  // how much Contour changed a note, 0..1
  const change = a => !a ? 0 : clamp((a.v ? Math.abs(20 * Math.log10(a.v)) / 6 : 0) * 0.6 + (a.pan ? Math.abs(a.pan) / 0.5 : 0) * 0.2 + (a.muf ? a.muf / 0.3 : 0) * 0.15 + (a.t ? Math.abs(a.t) / 0.02 : 0) * 0.15 + (a.l ? 0.1 : 0) + (a.sw || 0) * 0.15, 0, 1);

  // ---------- state ----------
  const S = { scope: 'clips', only: false, bypass: false, hold: false, live: true, visible: false, preview: new Map(), drawn: new Set() };
  const p = () => L.project;
  const selTrack = () => S.scope === 'clips' ? (L.selClips()[0] || {}).track : S.scope === 'track' ? L.trackById(L.sel.track) : null;
  function prefs() {
    const t = selTrack(), P = t && t.type !== 'audio' ? (t.auraPrefs ||= JSON.parse(JSON.stringify(p().auraPrefs || DEF()))) : (p().auraPrefs ||= DEF());
    P.amt ||= { v: 1, pan: 1, muf: 1, t: 1 };
    P.amt.ph ??= 1; P.ph ??= true; // songs from before Phrasing existed
    return P;
  }
  const kindsOn = P => KINDS.some(({ k }) => P[k]);
  const isOn = () => S.visible && S.live && !S.bypass && kindsOn(prefs()) && prefs().amount > 0;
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
  const saved = (t, n) => (!t.auraOff && n.a) || null;
  const same = (a, b) => JSON.stringify(a || null) === JSON.stringify(b || null);
  function compute() {
    S.preview = new Map();
    if (!S.visible || !S.live || !p()) return;
    const P = prefs(); if (!kindsOn(P)) return;
    const { pairs, keep } = targets();
    for (const [t, c] of pairs) shape(t, c, P, keep, S.preview);
  }
  function pending() {
    for (const [t, c] of targets().pairs) for (const n of c.notes || []) if (S.preview.has(n) && !same(S.preview.get(n), saved(t, n))) return true;
    return false;
  }
  // which tracks use Contour in the song, for the badge, the track dots and the exports
  const has = c => !!(c.notes && c.notes.some(n => n.a));
  const usedOn = () => (p() ? p().tracks.filter(t => !t.auraOff && t.type !== 'audio' && t.clips.some(has)) : []);
  function note() {
    const ts = usedOn(); if (!ts.length) return '';
    const n = t => t.clips.reduce((s, c) => s + (c.notes || []).filter(x => x.a).length, 0);
    return `Contour (Lathe's smart mix, which shapes each note's volume, pan, tone and timing) was used on: ${ts.map(t => `${t.name} (${n(t)} notes)`).join(', ')}.`;
  }

  // ---------- the tab ----------
  const host = $('#contour');
  host.innerHTML = `
    <div class="ct-bar">
      <h2>Contour</h2>
      <span class="ct-tag" aria-live="polite"></span>
      <span class="ct-seg ct-ab" role="group" aria-label="Compare with the original" title="Compare with the original. With the Contour tab focused, hold Space to hear the original">
        <button data-a="a" aria-pressed="true">A · Contour</button><button data-a="b" aria-pressed="false">B · Original</button>
      </span>
      <button class="ct-play" data-a="play" aria-label="Play">${L.icon('play')}<span>Play</span></button>
      <span class="ct-gap"></span>
      <span class="lbl" id="ct-to">Apply to</span>
      <span class="ct-seg" role="radiogroup" aria-labelledby="ct-to">
        <button role="radio" data-s="clips">Clip</button><button role="radio" data-s="track">Track</button><button role="radio" data-s="all">All tracks</button>
      </span>
      <label class="ct-only"><input type="checkbox"><span></span></label>
      <button class="ct-link" data-a="remove">Remove…</button>
      <button class="ct-link" data-a="undo" hidden>Undo</button>
      <button class="ct-go" data-a="go">Contour this clip</button>
    </div>
    <div class="ct-main">
      <div class="ct-field">
        <canvas role="img" aria-label="The notes as a landscape: time left to right, pitch bottom to top, loudness as height"></canvas>
        <div class="ct-empty" hidden></div>
        <div class="ct-count" hidden><b></b><span>notes shaped</span></div>
      </div>
      <div class="ct-strip">
        <div class="ct-meters">
          <div class="ct-meter"><span>Level</span><i><b></b></i></div>
          <div class="ct-meter"><span>Width</span><i><b></b></i></div>
          <p class="ct-rest">Level and width show while the song plays</p>
        </div>
      </div>
    </div>
    <div class="ct-side">
      ${KINDS.map(K => `
      <div class="ct-row" title="${esc(K.tip)}">
        <button class="ct-sw" data-k="${K.k}" role="switch" aria-checked="false" aria-label="${K.name}"><i class="ct-led"></i><span class="ct-trk"><b></b></span></button>
        <div class="ct-name"><b>${K.name}</b><small>${K.hint}</small></div>
        <canvas class="ct-mini" data-m="${K.k}" aria-hidden="true"></canvas>
      </div>`).join('')}
      <div class="ct-str">
        <label class="lbl" for="ct-amt">Strength</label>
        <output class="ct-big" for="ct-amt"><span>60</span>%</output>
        <input type="range" id="ct-amt" min="0" max="100" step="1" title="Double-click to reset to 60%">
      </div>
      <details class="ct-adv"><summary class="lbl">Amount per shape</summary>
        <div class="ct-advs">${KINDS.map(K => `<label><span>${K.name}</span><input type="range" min="0" max="150" step="5" data-amt="${K.k}"><output></output></label>`).join('')}</div>
      </details>
      <div class="ct-levels" title="The three levels of the mix, each on top of the one before">
          ${['Track volume', 'Automation', 'Contour'].map((n, i) => `<div class="ct-layer${i === 2 ? ' me' : ''}"><span>${n}</span><i><b></b></i></div>`).join('')}
      </div>
      <details class="ct-checks"><summary class="lbl">Song checks <b></b></summary><div class="ct-chk"></div></details>
    </div>`;
  const q = s => host.querySelector(s), qa = s => [...host.querySelectorAll(s)];
  const field = q('.ct-field canvas'), fx = field.getContext('2d');

  function goLabel() {
    if (S.scope === 'clips') { const n = L.selClips().length; return n > 1 ? `Contour ${n} clips` : 'Contour this clip'; }
    if (S.scope === 'track') { const t = L.trackById(L.sel.track); return `Contour ${t ? t.name : 'this track'}`; }
    return 'Contour all tracks';
  }
  function sync() {
    if (!p()) return;
    const P = prefs(), T = targets(), clips = L.selClips().filter(r => r.track.type !== 'audio'), t = L.trackById(L.sel.track);
    const ok = { clips: clips.length > 0, track: !!t && t.type !== 'audio', all: true };
    qa('[data-s]').forEach(b => {
      const s = b.dataset.s; b.classList.toggle('on', S.scope === s); b.setAttribute('aria-checked', String(S.scope === s)); b.disabled = !ok[s];
      b.title = s === 'clips' && !ok.clips ? 'Select a clip on the timeline first' : s === 'track' && !ok.track ? (t ? 'Audio tracks have no notes to shape' : 'Select a track first') : '';
    });
    const lp = p().loop, only = q('.ct-only');
    only.hidden = !lp.on;
    if (lp.on) { const a = Math.floor(lp.start / 4) + 1, b = Math.max(a, Math.ceil(lp.end / 4)); only.querySelector('span').textContent = a === b ? `Only bar ${a}` : `Only bars ${a}–${b}`; only.title = 'Only the section between the loop markers'; only.querySelector('input').checked = S.only; }
    qa('.ct-sw').forEach(b => { const on = !!P[b.dataset.k]; b.setAttribute('aria-checked', String(on)); b.closest('.ct-row').classList.toggle('on', on); });
    const pct = Math.round(P.amount * 100);
    q('#ct-amt').value = pct; q('#ct-amt').style.setProperty('--v', pct + '%'); q('.ct-big span').textContent = pct;
    qa('[data-amt]').forEach(r => { const v = Math.round((P.amt[r.dataset.amt] ?? 1) * 100); r.value = v; r.nextElementSibling.textContent = v + '%'; r.disabled = !P[r.dataset.amt]; });
    const tracks = [...new Set(T.pairs.map(([x]) => x))], avg = tracks.length ? tracks.reduce((s, x) => s + x.vol, 0) / tracks.length : 0;
    const autoF = tracks.length ? tracks.filter(x => x.auto && Object.values(x.auto).some(a => Array.isArray(a) && a.length)).length / tracks.length : 0;
    const lv = [clamp(avg, 0, 1), autoF, S.bypass || !kindsOn(P) || !S.live ? 0 : P.amount];
    qa('.ct-layer b').forEach((b, i) => { b.style.width = Math.round(lv[i] * 100) + '%'; });
    q('[data-a="a"]').classList.toggle('on', !S.bypass); q('[data-a="a"]').setAttribute('aria-pressed', String(!S.bypass));
    q('[data-a="b"]').classList.toggle('on', S.bypass); q('[data-a="b"]').setAttribute('aria-pressed', String(S.bypass));
    host.classList.toggle('ct-bypass', S.bypass);
    host.classList.toggle('ct-on', isOn());
    const empty = q('.ct-empty');
    empty.hidden = T.count > 0;
    empty.textContent = S.scope === 'clips' && !clips.length ? 'Select a clip on the timeline, or choose Track or All tracks' : S.only ? 'No notes inside the loop: move the loop markers over a section with notes' : 'Nothing to shape here: these clips have no notes';
    const diff = T.count > 0 && kindsOn(P) && S.live && pending();
    const go = q('[data-a="go"]');
    go.textContent = diff || !T.count ? goLabel() : 'Applied';
    go.disabled = !diff;
    go.title = !kindsOn(P) ? 'Turn on at least one shape' : '';
    q('.ct-tag').textContent = S.bypass ? 'Playing the original' : diff ? 'Preview: not kept until you apply it' : '';
    q('[data-a="remove"]').disabled = !T.pairs.some(([, c]) => (c.notes || []).some(n => T.keep(c.start + n.s) && n.a));
    const pl = L.engine.playing; q('.ct-play span').textContent = pl ? 'Stop' : 'Play'; q('.ct-play').classList.toggle('on', pl);
  }
  function redrawClips(pulse) {
    const ids = new Set(S.visible ? targets().pairs.map(([, c]) => c.id) : []);
    const all = new Set([...ids, ...S.drawn]); S.drawn = ids;
    if (L.arr.redraw) L.arr.redraw([...all]);
    // the clips Contour is aiming at get an outline of the ramp (not the theme's selection fill, which can look like it)
    document.querySelectorAll('.clip.ct-aim').forEach(el => { if (![...ids].some(id => String(id) === el.dataset.clip)) el.classList.remove('ct-aim'); });
    for (const id of ids) document.querySelector(`.clip[data-clip="${id}"]`)?.classList.add('ct-aim');
    if (pulse && !reduced()) for (const id of ids) { const el = document.querySelector(`.clip[data-clip="${id}"]`); if (el) { el.classList.remove('ct-pulse'); void el.offsetWidth; el.classList.add('ct-pulse'); } }
  }
  function refresh(pulse) {
    if (!S.visible || !p()) return;
    compute(); terrain(); minis(); sync(); showChecks(); redrawClips(pulse); kick();
  }
  const changed = () => { S.live = true; hideCount(); q('[data-a="undo"]').hidden = true; refresh(true); };

  // ---------- the landscape ----------
  const COLS = 64, ROWS = 28, K = 10;
  const plane = new Float32Array(COLS * ROWS);
  for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) plane[j * COLS + i] = 1 - j / (ROWS - 1);
  const Tcur = new Float32Array(plane), Ttgt = new Float32Array(plane), H = new Float32Array(COLS * ROWS), tmp = new Float32Array(COLS * ROWS);
  let sCur = 0, glow = 0, pts = [], spots = [], span = { t0: 0, t1: 4, lo: 48, hi: 72 }, ripples = [], sweep = null, phase = 0;
  const pitchOf = n => n.drums ? span.lo + (((n.p - 36) % 9 + 9) % 9) / 8 * (span.hi - span.lo) : n.p;
  // smooths the land so the lines are clean curves, not little islands
  function blur(a, passes) {
    for (let pass = 0; pass < passes; pass++) {
      for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) { const k = j * COLS + i; tmp[k] = (a[j * COLS + Math.max(0, i - 1)] + 2 * a[k] + a[j * COLS + Math.min(COLS - 1, i + 1)]) / 4; }
      for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) { const k = j * COLS + i; a[k] = (tmp[Math.max(0, j - 1) * COLS + i] + 2 * tmp[k] + tmp[Math.min(ROWS - 1, j + 1) * COLS + i]) / 4; }
    }
  }
  function terrain() {
    const P = prefs(), { pairs, keep } = targets();
    pts = []; spots = [];
    for (const [t, c] of pairs) for (const n of c.notes || []) { const b = c.start + n.s; if (keep(b)) { const a = S.preview.has(n) ? S.preview.get(n) : saved(t, n); pts.push({ b, l: n.l, p: n.p, v: n.v, a, m: change(a), drums: t.type === 'drums' }); } }
    if (!pts.length) { Ttgt.set(plane); return; }
    const pitched = pts.filter(x => !x.drums).map(x => x.p);
    let lo = pitched.length ? Math.min(...pitched) - 4 : 36, hi = pitched.length ? Math.max(...pitched) + 5 : 84;
    if (hi - lo < 14) { const m = (hi + lo) / 2; lo = m - 7; hi = m + 7; }
    const t0 = Math.floor(Math.min(...pts.map(x => x.b)) / 4) * 4, t1 = Math.max(t0 + 4, Math.ceil(Math.max(...pts.map(x => x.b + Math.min(x.l, 4))) / 4) * 4);
    span = { t0, t1, lo, hi };
    const tl = t1 - t0, spread = P.pan ? 1 + 0.35 * (P.amt.pan ?? 1) : 1;
    const bump = new Float32Array(COLS * ROWS), step = Math.ceil(pts.length / 600);
    for (let k = 0; k < pts.length; k += step) {
      const n = pts[k], len = Math.min(n.l, 2), y0 = (hi - pitchOf(n)) / (hi - lo);
      const cx = (n.b + len * 0.35 - t0) / tl * (COLS - 1), cy = y0 * (ROWS - 1);
      const gain = P.v && n.a && n.a.v ? n.a.v ** 0.9 : 1, amp = n.v * gain * step, rx = clamp(len / tl * (COLS - 1) * 0.6, 1, 5), ry = 1.4 * spread;
      for (let j = Math.max(0, Math.floor(cy - ry * 2.5)); j <= Math.min(ROWS - 1, Math.ceil(cy + ry * 2.5)); j++)
        for (let i = Math.max(0, Math.floor(cx - rx * 2.5)); i <= Math.min(COLS - 1, Math.ceil(cx + rx * 2.5)); i++)
          bump[j * COLS + i] += amp * Math.exp(-((i - cx) ** 2) / (2 * rx * rx) - ((j - cy) ** 2) / (2 * ry * ry));
    }
    blur(bump, 2);
    let mx = 0; for (const b of bump) mx = Math.max(mx, b);
    // timing loosens the lines: a slow, wide sway, never speckle
    const sway = P.t ? 0.05 * (P.amt.t ?? 1) : 0;
    for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) {
      const k = j * COLS + i;
      Ttgt[k] = clamp(0.88 * (mx ? (bump[k] / mx) ** 0.7 : 0) + 0.04 + (sway ? Math.sin(i * 0.45 + j * 0.3) * sway : 0), 0, 1);
    }
    // hotspots under the loudest places, for the glowing background
    const cand = [];
    for (let j = 1; j < ROWS - 1; j++) for (let i = 1; i < COLS - 1; i++) {
      const k = j * COLS + i, v = Ttgt[k];
      if (v > 0.45 && v >= Ttgt[k - 1] && v >= Ttgt[k + 1] && v >= Ttgt[k - COLS] && v >= Ttgt[k + COLS]) cand.push({ x: i / (COLS - 1), y: j / (ROWS - 1), v });
    }
    spots = cand.sort((a, b) => b.v - a.v).slice(0, 6).map((s, i) => ({ ...s, ph: i * 1.7 }));
  }
  let tok = null;
  const rgb = c => { const x = document.createElement('canvas').getContext('2d'); x.fillStyle = '#000'; x.fillStyle = c; x.fillRect(0, 0, 1, 1); return [...x.getImageData(0, 0, 1, 1).data].slice(0, 3); };
  // Contour's field has two bases: a deep neutral night in dark themes, a warm off-white in light ones. The ramp is what
  // says Contour. With B (the original) it fades to the panel's own flat colours.
  function tokens() {
    const side = getComputedStyle(q('.ct-side')), g = v => side.getPropertyValue(v).trim(), light = !('dark' in document.documentElement.dataset);
    tok = {
      light, sig: rgb(getComputedStyle(q('.ct-field')).getPropertyValue('--sig').trim() || '#e4572e'), font: getComputedStyle(document.body).fontFamily,
      tBase: rgb(g('--paper-2') || '#ccc'), tLine: rgb(g('--ink') || '#222'),
      eBase: light ? [244, 236, 228] : [14, 16, 22], eLine: light ? [60, 40, 52] : [226, 220, 232],
    };
  }
  const mix = (a, b, t) => [0, 1, 2].map(k => Math.round(a[k] + (b[k] - a[k]) * t));
  let lvl = 0, wid = 0;
  function draw() {
    const dpr = Math.min(2, devicePixelRatio || 1), W = Math.round(field.clientWidth * dpr), Hh = Math.round(field.clientHeight * dpr);
    if (!W || !Hh) return;
    if (field.width !== W || field.height !== Hh) { field.width = W; field.height = Hh; }
    if (!tok) tokens();
    const g = glow, light = tok.light, base = mix(tok.tBase, tok.eBase, g), line = mix(tok.tLine, tok.eLine, g), sig = tok.sig;
    for (let k = 0; k < H.length; k++) H[k] = plane[k] + (Tcur[k] - plane[k]) * sCur;
    fx.globalCompositeOperation = 'source-over';
    fx.fillStyle = css(base); fx.fillRect(0, 0, W, Hh);
    // the colour lives in the hotspots under the loudest notes, drifting slowly
    if (g > 0.01) {
      fx.globalCompositeOperation = light ? 'source-over' : 'lighter';
      const R = Math.min(W, Hh), bright = (0.5 + lvl * 0.7) * g * (light ? 1.3 : 1);
      const blob = (x, y, r, c, a) => { const gr = fx.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, css(c, a)); gr.addColorStop(1, css(c, 0)); fx.fillStyle = gr; fx.fillRect(x - r, y - r, r * 2, r * 2); };
      blob(W * (0.12 + 0.06 * Math.sin(phase)), Hh * (0.95 + 0.06 * Math.cos(phase * 0.8)), R * 0.7, EMBER[3], 0.12 * bright);
      for (const s of spots) blob(W * (s.x + 0.025 * Math.sin(phase + s.ph)), Hh * (s.y + 0.04 * Math.cos(phase * 0.9 + s.ph)), R * (0.25 + 0.3 * s.v), ember(0.45 - s.v * 0.45), 0.5 * s.v * bright);
      for (const r of ripples) { const k = r.age / 900; blob(r.x * W, r.y * Hh, (12 + k * 70) * dpr, EMBER[1], 0.6 * (1 - k) * g); }
      fx.globalCompositeOperation = 'source-over';
    }
    const tl = span.t1 - span.t0, X = b => (b - span.t0) / tl * W, Y = pch => (span.hi - pch) / (span.hi - span.lo) * Hh;
    // bars and beats, quiet; in a long view only every fourth bar, so the contours lead
    const bars = tl / 4, every = bars > 12 ? 4 : 1;
    fx.font = `600 ${10 * dpr}px ${tok.font}`; fx.textBaseline = 'top';
    for (let b = span.t0; b <= span.t1; b += every === 1 && bars <= 12 ? 1 : 4) {
      const bar = b / 4, x = Math.round(X(b)), isBar = (b % 4) === 0;
      if (isBar && bar % every) continue;
      fx.fillStyle = css(line, isBar ? 0.1 : 0.04); fx.fillRect(x, 0, Math.max(1, Math.round(dpr)), Hh);
      if (isBar && b < span.t1) { fx.fillStyle = css(line, 0.5); fx.fillText(String(bar + 1), x + 4 * dpr, 4 * dpr); }
    }
    // the contour lines along the ramp: plum in the valleys, gold at the peaks (coral on the light base, where gold is faint)
    const sx = W / (COLS - 1), sy = Hh / (ROWS - 1);
    fx.lineJoin = 'round'; fx.lineCap = 'round';
    for (let b = 1; b < K; b++) {
      const lv = b / K, c = mix(line, ember(1 - lv * (light ? 0.8 : 1)), g);
      fx.lineWidth = (lv > 0.7 ? 1.6 : 1.1) * dpr;
      fx.strokeStyle = css(c, 0.28 + 0.6 * g * (0.4 + lv * 0.6));
      fx.beginPath();
      for (let j = 0; j < ROWS - 1; j++) for (let i = 0; i < COLS - 1; i++) {
        const k = j * COLS + i, a = H[k], bb = H[k + 1], cc = H[k + COLS + 1], e = H[k + COLS];
        const idx = (a > lv ? 8 : 0) | (bb > lv ? 4 : 0) | (cc > lv ? 2 : 0) | (e > lv ? 1 : 0);
        if (!idx || idx === 15) continue;
        const t = (u, v) => (lv - u) / (v - u || 1e-6);
        const T = [(i + t(a, bb)) * sx, j * sy], R = [(i + 1) * sx, (j + t(bb, cc)) * sy], B = [(i + t(e, cc)) * sx, (j + 1) * sy], Lf = [i * sx, (j + t(a, e)) * sy];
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
    // the notes, spread along the ramp by how much Contour changed them compared with the rest: gold slight, rose,
    // then plum strong; untouched notes in the panel's own ink
    let mm = 0.05; for (const n of pts) mm = Math.max(mm, n.m);
    const nh = Math.max(2 * dpr, Hh / (span.hi - span.lo) * 0.4);
    for (const n of pts) {
      const c = n.m > 0.01 ? mix(line, ember(0.05 + (n.m / mm) * 0.9), g) : line;
      fx.fillStyle = css(c, n.m > 0.01 ? 0.6 + 0.35 * g : 0.5);
      fx.fillRect(X(n.b), Y(pitchOf(n)) - nh / 2, Math.max(2 * dpr, Math.min(n.l, 4) / tl * W - dpr), nh);
    }
    // the playhead keeps the theme's accent, like the record button
    if (L.engine.playing && pts.length) {
      const x = X(L.engine.currentBeat());
      if (x >= 0 && x <= W) { fx.fillStyle = css(sig); fx.fillRect(x, 0, 1.5 * dpr, Hh); }
    }
    if (sweep) {
      const x = sweep.age / 600 * W, gr = fx.createLinearGradient(0, 0, 0, Hh);
      EMBER.forEach((c, i) => gr.addColorStop(i / 3, css(c)));
      fx.fillStyle = 'rgba(255,107,74,.10)'; fx.fillRect(0, 0, x, Hh);
      fx.fillStyle = gr; fx.fillRect(x, 0, 2 * dpr, Hh);
    }
  }
  const ripple = n => { if (reduced()) return; ripples.push({ x: (n.b - span.t0) / (span.t1 - span.t0), y: (span.hi - pitchOf(n)) / (span.hi - span.lo), age: 0 }); if (ripples.length > 32) ripples.shift(); };

  // ---------- meters: level and stereo width of the whole mix ----------
  let tap = null;
  function openTap() {
    try {
      const G = L.engine.graph(), c = G.ctx, split = c.createChannelSplitter(2), aL = c.createAnalyser(), aR = c.createAnalyser();
      aL.fftSize = aR.fftSize = 1024; G.limiter.connect(split); split.connect(aL, 0); split.connect(aR, 1);
      tap = { G, split, aL, aR, bl: new Float32Array(1024), br: new Float32Array(1024) };
    } catch { tap = null; }
  }
  function closeTap() { if (tap) try { tap.G.limiter.disconnect(tap.split); } catch { /* gone */ } tap = null; }
  function meters() {
    const pl = L.engine.playing;
    host.classList.toggle('ct-playing', pl);
    let L2 = 0, W2 = 0;
    if (pl && (!tap || tap.G !== L.engine.graph())) { closeTap(); openTap(); }
    if (tap && pl) {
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

  // ---------- the loop ----------
  // Contour on and idle: a slow drift (one loop in about 20 seconds). Playing: brightness and speed follow the level.
  // Off: flat and still, and the loop sleeps. Reduced motion: a still picture.
  let raf = 0, last = 0, lastBeat = null, wasPlaying = false;
  const kick = () => { if (!raf && S.visible) raf = requestAnimationFrame(tick); };
  function tick(now) {
    raf = 0;
    if (!S.visible) { closeTap(); return; }
    const on = isOn(), still = reduced();
    if (on && !still && !L.engine.playing && last && now - last < 32) { raf = requestAnimationFrame(tick); return; } // the idle drift needs only 30 frames a second
    const dt = Math.min(64, last ? now - last : 16); last = now;
    let busy = false;
    const k = still ? 1 : 1 - Math.exp(-dt / 60), P = prefs();
    const sTgt = S.bypass || !S.live || !kindsOn(P) ? 0 : Math.max(P.amount, 0.0001) ** 0.7;
    if (Math.abs(sTgt - sCur) > 0.002) { sCur += (sTgt - sCur) * k; busy = true; } else sCur = sTgt;
    const gT = on ? 1 : 0;
    if (Math.abs(gT - glow) > 0.01) { glow += (gT - glow) * k; busy = true; } else glow = gT;
    for (let i = 0; i < Tcur.length; i++) { const d = Ttgt[i] - Tcur[i]; if (Math.abs(d) > 0.002) { Tcur[i] += d * k; busy = true; } else Tcur[i] = Ttgt[i]; }
    const pl = L.engine.playing;
    if (pl) {
      busy = true;
      const beat = L.engine.currentBeat();
      if (lastBeat !== null && beat > lastBeat && beat - lastBeat < 2) for (const n of pts) if (n.b > lastBeat && n.b <= beat) ripple(n);
      lastBeat = beat;
    } else lastBeat = null;
    if (pl !== wasPlaying) { wasPlaying = pl; sync(); }
    if (on && !still) { phase += dt / 1000 * (Math.PI * 2 / 20) * (1 + lvl * 3); busy = true; }
    ripples.forEach(r => { r.age += dt; }); ripples = ripples.filter(r => r.age < 900); if (ripples.length) busy = true;
    if (sweep) { sweep.age += dt; if (sweep.age >= 600) sweep = null; else busy = true; }
    const m = meters(); if (m) busy = true;
    draw();
    if (busy) raf = requestAnimationFrame(tick); else last = 0;
  }

  // ---------- previews beside each shape: a continuous curve through the notes as shaped, filled with the ramp ----------
  // Scaled to the notes themselves (not whole bars), so a short clip fills the preview as well as a long song.
  function minis() {
    if (!tok) tokens();
    const P = prefs(), list = pts.slice().sort((a, b) => a.b - b.b);
    const t0 = list.length ? list[0].b : 0, t1 = list.length ? Math.max(t0 + 0.25, list[list.length - 1].b) : 1;
    const ink = getComputedStyle(host).getPropertyValue('--ink').trim() || '#000';
    const VAL = { v: a => a.v ? 20 * Math.log10(a.v) / 9 : 0, pan: a => (a.pan || 0) / 0.6, muf: a => 1 - (a.muf || 0) / 0.35 * 2, t: a => -(a.t || 0) / 0.025, ph: a => (a.sw || 0) * 0.6 + (a.l ? Math.min(1, a.l / 0.25) * 0.4 : 0) };
    qa('.ct-mini').forEach(cv => {
      const dpr = Math.min(2, devicePixelRatio || 1), w = Math.round(cv.clientWidth * dpr), h = Math.round(cv.clientHeight * dpr);
      if (!w || !h) return;
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      const m = cv.dataset.m, c = cv.getContext('2d'), on = P[m] && S.live;
      c.clearRect(0, 0, w, h);
      const mid = Math.round(h / 2);
      c.globalAlpha = 0.3; c.fillStyle = ink; c.fillRect(0, mid, w, dpr); c.globalAlpha = 1;
      if (!on || !list.length) return;
      const pad = 4 * dpr, X = b => pad + (b - t0) / (t1 - t0) * (w - pad * 2), Y = v => mid - clamp(v, -1, 1) * (mid - 3 * dpr);
      // one point per moment: notes struck together are averaged
      const pts2 = [];
      for (const n of list) {
        const v = VAL[m](n.a || {}), x = X(n.b), last = pts2[pts2.length - 1];
        if (last && Math.abs(last.x - x) < 1.5 * dpr) { last.s += v; last.k++; last.y = Y(last.s / last.k); } else pts2.push({ x, s: v, k: 1, y: Y(v) });
      }
      const gr = c.createLinearGradient(0, 0, w, 0);
      if (S.bypass) { gr.addColorStop(0, ink); gr.addColorStop(1, ink); } else EMBER.forEach((col, i) => gr.addColorStop(i / 3, css(col)));
      c.beginPath(); c.moveTo(pts2[0].x, mid);
      if (pts2.length === 1) { c.lineTo(pts2[0].x - 2 * dpr, pts2[0].y); c.lineTo(pts2[0].x + 2 * dpr, pts2[0].y); }
      pts2.forEach((p, i) => { if (!i) c.lineTo(p.x, p.y); else { const q2 = pts2[i - 1], mx = (q2.x + p.x) / 2; c.bezierCurveTo(mx, q2.y, mx, p.y, p.x, p.y); } });
      c.lineTo(pts2[pts2.length - 1].x, mid); c.closePath();
      c.globalAlpha = 0.28; c.fillStyle = gr; c.fill(); c.globalAlpha = 1;
      c.beginPath();
      pts2.forEach((p, i) => { if (!i) c.moveTo(p.x, p.y); else { const q2 = pts2[i - 1], mx = (q2.x + p.x) / 2; c.bezierCurveTo(mx, q2.y, mx, p.y, p.x, p.y); } });
      c.lineWidth = 1.6 * dpr; c.strokeStyle = gr; c.stroke();
    });
  }

  // ---------- applying ----------
  function showCount() { const el = q('.ct-count'); el.hidden = false; void el.offsetWidth; el.classList.add('in'); }
  function hideCount() { const el = q('.ct-count'); el.classList.remove('in'); el.hidden = true; }
  function apply() {
    const P = prefs(), T = targets();
    if (!T.count || !kindsOn(P)) return;
    compute();
    let n = 0;
    for (const [nt, a] of S.preview) { if (a) nt.a = { ...a }; else delete nt.a; n++; }
    const tracks = new Set(T.pairs.map(([t]) => t));
    tracks.forEach(t => { t.auraOff = false; t.auraPrefs = JSON.parse(JSON.stringify(P)); });
    p().auraPrefs = JSON.parse(JSON.stringify(P));
    L.commit();
    q('.ct-count b').textContent = n.toLocaleString(); hideCount();
    const ids = T.pairs.map(([, c]) => c.id);
    requestAnimationFrame(() => ids.forEach(id => { const el = document.querySelector(`.clip[data-clip="${id}"]`); if (el) { el.classList.remove('ct-sweep'); void el.offsetWidth; el.classList.add('ct-sweep'); setTimeout(() => el.classList.remove('ct-sweep'), 900); } }));
    if (!reduced()) { sweep = { age: 0 }; kick(); }
    setTimeout(showCount, reduced() ? 0 : 620);
    q('[data-a="undo"]').hidden = false;
    L.toast(`Contour shaped ${n} note${n === 1 ? '' : 's'} on ${tracks.size} track${tracks.size === 1 ? '' : 's'}`, 8000, { label: 'Undo', fn: undo });
    sync();
  }
  function undo() { L.undo(); S.live = false; hideCount(); q('[data-a="undo"]').hidden = true; refresh(false); }
  async function remove() {
    const T = targets(), where = S.scope === 'clips' ? (L.selClips().length > 1 ? 'the selected clips' : 'this clip') : S.scope === 'track' ? (L.trackById(L.sel.track) || {}).name : 'every track';
    if (!await L.ask(`Remove Contour from ${esc(where)}${S.only ? ' inside the loop' : ''}? The notes go back to how you played them.`, 'Remove', 'Keep it')) return;
    let n = 0;
    for (const [, c] of T.pairs) for (const x of c.notes || []) if (T.keep(c.start + x.s) && x.a) { delete x.a; n++; }
    S.live = false; hideCount();
    L.commit(); refresh(false);
    L.toast(`Contour removed from ${n} note${n === 1 ? '' : 's'}`, 6000, { label: 'Undo', fn: undo });
  }
  function setBypass(on) { S.bypass = on; L.contour.bypass = on; minis(); sync(); redrawClips(false); kick(); }
  function play() {
    if (!L.engine.playing && pts.length && (L.pos < span.t0 || L.pos >= span.t1)) L.pos = span.t0;
    L.engine.toggle(); sync(); kick();
  }

  // ---------- song checks: what makes a part sound played, beyond each note ----------
  const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], nn = m => NOTE[m % 12] + (Math.floor(m / 12) - 1);
  const bar = b => Math.floor(b / 4) + 1, bars = (a, b) => a === b ? `bar ${a}` : `bars ${a}–${b}`;
  function checks() {
    const out = [], ts = p().tracks.filter(t => t.type !== 'audio' && t.clips.some(c => c.notes && c.notes.length));
    const all = t => t.clips.flatMap(c => (c.notes || []).map(n => ({ ...n, b: c.start + n.s }))).sort((a, b) => a.b - b.b);
    for (const t of ts) {
      const F = fam(t), ns = all(t); if (t.type === 'drums') continue;
      // in range
      const lo = ns.filter(n => n.p < F.lo), hi = ns.filter(n => n.p > F.hi);
      if (lo.length) out.push({ t, msg: `${t.name}: ${lo.length} note${lo.length > 1 ? 's' : ''} below what the instrument can play (lowest ${nn(Math.min(...lo.map(n => n.p)))}, its lowest is ${nn(F.lo)})` });
      if (hi.length) out.push({ t, msg: `${t.name}: ${hi.length} note${hi.length > 1 ? 's' : ''} above what the instrument can play (highest ${nn(Math.max(...hi.map(n => n.p)))}, its highest is ${nn(F.hi)})` });
      // room to breathe
      if (BREATH.has(F.f)) {
        let s0 = null, end = -1;
        for (const n of ns.concat([{ b: 1e9, l: 0 }])) {
          if (s0 === null) s0 = n.b;
          if (n.b - end >= 0.5 && end > 0) { if (end - s0 > 10) { out.push({ t, msg: `${t.name}: no place to breathe in ${bars(bar(s0), bar(end - 0.01))}. Leave a short rest every few bars` }); } s0 = n.b; }
          end = Math.max(end, n.b + n.l);
        }
      }
      // all the same velocity
      if (ns.length > 8 && new Set(ns.map(n => n.v.toFixed(2))).size === 1 && !ns.some(n => n.a && n.a.v)) out.push({ t, msg: `${t.name}: every note has the same velocity. Contour's Volume shape gives each its own` });
    }
    // two instruments on the exact same line
    for (let i = 0; i < ts.length; i++) for (let j = i + 1; j < ts.length; j++) {
      if (ts[i].type === 'drums' || ts[j].type === 'drums') continue;
      const A = all(ts[i]), B = new Set(all(ts[j]).map(n => Math.round(n.b * 8) + ':' + n.p % 12)), per = new Map();
      for (const n of A) { const k = bar(n.b), e = per.get(k) || [0, 0]; e[0]++; if (B.has(Math.round(n.b * 8) + ':' + n.p % 12)) e[1]++; per.set(k, e); }
      const same = [...per].filter(([, [n, m]]) => n >= 3 && m / n >= 0.9).map(([k]) => k).sort((a, b) => a - b);
      if (same.length >= 2) out.push({ t: ts[i], msg: `${ts[i].name} and ${ts[j].name} play the same line in ${bars(same[0], same[same.length - 1])}. Fine if that is the point; otherwise give one of them a harmony or a rest` });
    }
    // one room
    const rv = ts.filter(t => t.fx && t.fx.reverb && t.fx.reverb.on), sizes = new Set(rv.map(t => (+t.fx.reverb.size).toFixed(1)));
    if (ts.length > 1 && (sizes.size > 1 || rv.length < ts.length)) out.push({ room: true, msg: rv.length < ts.length ? `${ts.length - rv.length} of ${ts.length} tracks have no reverb, so they sound like separate recordings` : `The tracks use ${sizes.size} different reverb sizes, so they sound like separate recordings pasted together` });
    return out;
  }
  function showChecks() {
    const list = checks(), box = q('.ct-chk');
    q('.ct-checks summary b').textContent = list.length ? `(${list.length})` : '· all good';
    box.innerHTML = (list.length ? list.map(c => `<p${c.t ? ` data-track="${c.t.id}"` : ''}>${esc(c.msg)}${c.room ? ' <button class="ct-room">One room</button>' : ''}</p>`).join('') : '<p class="ok">Nothing to fix: parts in range, room to breathe, one shared room.</p>')
      + (list.some(c => c.room) ? '' : '<p class="ct-room-p"><button class="ct-room">One room</button> puts every track in the same 2.2 s room, nearer or further back</p>');
  }
  // every track in the same room: one size; only the amount differs, more for instruments that sit further back
  function oneRoom() {
    const ts = p().tracks.filter(t => t.fx && t.fx.reverb);
    for (const t of ts) Object.assign(t.fx.reverb, { on: true, size: 2.2, mix: fam(t).room });
    L.commit();
    L.toast(`${ts.length} tracks now share one 2.2 s room`, 8000, { label: 'Undo', fn: () => L.undo() });
  }

  // ---------- events ----------
  host.addEventListener('click', e => {
    const sw = e.target.closest('.ct-sw'), seg = e.target.closest('[data-s]'), a = e.target.closest('[data-a]')?.dataset.a;
    if (sw) { const P = prefs(); P[sw.dataset.k] = !P[sw.dataset.k]; if (pts.length) ripple(pts[Math.floor(pts.length / 2)]); changed(); return; }
    if (seg && !seg.disabled) { S.scope = seg.dataset.s; changed(); return; }
    if (e.target.closest('.ct-room')) { oneRoom(); return; }
    const chk = e.target.closest('.ct-chk p[data-track]');
    if (chk) { L.sel.track = chk.dataset.track; L.sel.clip = null; L.commit(); return; }
    if (a === 'go') apply();
    else if (a === 'remove') remove();
    else if (a === 'undo') undo();
    else if (a === 'a') setBypass(false);
    else if (a === 'b') setBypass(true);
    else if (a === 'play') play();
  });
  host.addEventListener('input', e => {
    if (e.target.id === 'ct-amt') { prefs().amount = +e.target.value / 100; changed(); }
    else if (e.target.dataset.amt) { prefs().amt[e.target.dataset.amt] = +e.target.value / 100; changed(); }
  });
  q('#ct-amt').addEventListener('dblclick', () => { prefs().amount = 0.6; changed(); });
  q('.ct-only input').addEventListener('change', e => { S.only = e.target.checked; changed(); });
  const go = q('[data-a="go"]');
  go.addEventListener('pointerenter', () => targets().pairs.forEach(([, c]) => document.querySelector(`.clip[data-clip="${c.id}"]`)?.classList.add('ct-target')));
  go.addEventListener('pointerleave', () => document.querySelectorAll('.clip.ct-target').forEach(el => el.classList.remove('ct-target')));
  const typing = el => el && (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || (el.tagName === 'INPUT' && !['range', 'checkbox'].includes(el.type)));
  host.addEventListener('keydown', e => { if (e.code === 'Space' && !typing(e.target)) { e.preventDefault(); e.stopPropagation(); if (!e.repeat) { S.hold = true; setBypass(true); } } });
  host.addEventListener('keyup', e => { if (e.code === 'Space' && S.hold) { e.preventDefault(); e.stopPropagation(); S.hold = false; setBypass(false); } });
  new ResizeObserver(() => { if (S.visible) { draw(); minis(); } }).observe(q('.ct-field'));
  setInterval(() => { if (S.visible && L.engine.playing && !raf) kick(); }, 250);

  function visible(on) {
    if (on === S.visible) return;
    S.visible = on;
    if (on) {
      const clips = L.selClips().filter(r => r.track.type !== 'audio'), t = L.trackById(L.sel.track);
      S.scope = clips.length ? 'clips' : t && t.type !== 'audio' ? 'track' : 'all';
      S.live = true; tok = null; sCur = 0; glow = 0; Tcur.set(plane); ripples = []; sweep = null;
      openTap(); refresh(false);
    } else {
      S.preview = new Map(); S.bypass = false; L.contour.bypass = false; closeTap(); hideCount();
      host.classList.remove('ct-on', 'ct-bypass');
      document.querySelectorAll('.clip.ct-target').forEach(el => el.classList.remove('ct-target'));
      redrawClips(false);
    }
  }
  // the signs that the song uses Contour: the tab fills with the ramp, and the badge by the song name
  const tabBtn = document.querySelector('#tabs [data-tab="contour"]'), badge = $('#ct-used');
  function signs() {
    const ts = usedOn();
    if (tabBtn) tabBtn.classList.toggle('ct-has', ts.length > 0);
    if (badge) { badge.hidden = !ts.length; badge.title = ts.length ? note() : ''; }
  }
  L.on('change', () => { signs(); if (S.visible) refresh(false); });
  L.on('sel', () => {
    if (!S.visible) return;
    if (S.scope === 'clips' && !L.selClips().length) { const t = L.trackById(L.sel.track); if (t && t.type !== 'audio') S.scope = 'track'; }
    refresh(false);
  });
  new MutationObserver(() => { tok = null; if (S.visible) { draw(); minis(); } }).observe(document.documentElement, { attributes: true });

  // what the engine and the clips ask: the change Contour makes to one note, or null.
  // An export (an offline render) always uses what is saved, never the preview.
  function of(t, n, g) {
    if (g && typeof OfflineAudioContext !== 'undefined' && g.ctx instanceof OfflineAudioContext) return saved(t, n);
    if (L.contour.bypass) return null;
    if (S.visible && S.preview.has(n)) return S.preview.get(n);
    return saved(t, n);
  }
  return { of, has, visible, note, usedOn, aims: id => S.visible && S.drawn.has(id), bypass: false, KINDS };
})();
