'use strict';
L.panels = (() => {
  const { $, esc, pad } = L;
  const insp = $('#insp'), mixer = $('#mixer');

  const pct = v => Math.round(v * 100) + '%';
  const sec = v => v < 1 ? Math.round(v * 1000) + ' ms' : v.toFixed(2) + ' s';
  const hz = v => v < 1000 ? Math.round(v) + ' Hz' : (v / 1000).toFixed(1) + ' kHz';
  const dB = v => (v > 0 ? '+' : '') + v.toFixed(1) + ' dB';
  const WAVES = ['sine', 'triangle', 'sawtooth', 'square'];

  // [path, label, min, max, step, format, log?]
  const SYNTH = [
    ['inst.mix', 'Osc blend', 0, 1, 0.01, pct],
    ['inst.o2oct', 'Osc 2 octave', -2, 2, 1, v => (v > 0 ? '+' : '') + v],
    ['inst.o2det', 'Osc 2 detune', 0, 50, 1, v => v + ' ct'],
    ['inst.cut', 'Cutoff', 80, 16000, 0, hz, true],
    ['inst.res', 'Resonance', 0.1, 18, 0.1, v => v.toFixed(1)],
    ['inst.env', 'Filter env', 0, 1, 0.01, pct],
    ['inst.a', 'Attack', 0.001, 2, 0, sec, true],
    ['inst.d', 'Decay', 0.02, 3, 0, sec, true],
    ['inst.s', 'Sustain', 0, 1, 0.01, pct],
    ['inst.r', 'Release', 0.02, 4, 0, sec, true],
  ];
  const STRUM = ['inst.strum', 'Strum', 0, 0.06, 0.001, v => v ? Math.round(v * 1000) + ' ms' : 'off'];
  // how long a note takes to fade in; the eighth entry is the value shown when the track has none of its own
  const FADE = ['inst.a', 'Fade in', 0.001, 2, 0, v => v < 0.01 ? 'instant' : sec(v), true, 0.004];
  const SAMPLED = [['inst.gain', 'Level', 0, 2, 0.01, pct], FADE, SYNTH[9], STRUM];
  const PLUCK = [['inst.pluck.bright', 'Brightness', 0, 1, 0.01, pct], ['inst.pluck.decay', 'Ring time', 0.3, 8, 0, sec, true], ['inst.pluck.pos', 'Pluck point', 0.05, 0.5, 0.01, pct], ['inst.pluck.body', 'Body', 0, 800, 10, v => v ? Math.round(v) + ' Hz' : 'none'], STRUM, SAMPLED[0], SYNTH[9]];
  const KIT = [
    ['inst.tune', 'Tune', -12, 12, 1, v => (v > 0 ? '+' : '') + v + ' st'],
    ['inst.decay', 'Decay', 0.4, 2.5, 0.01, v => 'x' + v.toFixed(2)],
  ];
  const FX = [
    ['eq', 'Equaliser', [['fx.eq.low', 'Low', -15, 15, 0.5, dB], ['fx.eq.mid', 'Mid', -15, 15, 0.5, dB], ['fx.eq.high', 'High', -15, 15, 0.5, dB]]],
    ['dist', 'Distortion', [{ sel: 'fx.dist.mode', label: 'Type', opts: () => [['Warm', 'Warm'], ['Hard', 'Hard clip'], ['Fuzz', 'Fuzz'], ['Crush', 'Bitcrush']] }, ['fx.dist.amt', 'Amount', 0, 1, 0.01, pct]]],
    ['muffle', 'Muffle', [['fx.muffle.amt', 'Amount', 0, 1, 0.01, v => v < 0.005 ? 'clear' : pct(v)]]],
    ['chorus', 'Chorus', [['fx.chorus.rate', 'Speed', 0.1, 5, 0.05, v => v.toFixed(2) + ' Hz'], ['fx.chorus.depth', 'Depth', 0, 1, 0.01, pct], ['fx.chorus.mix', 'Mix', 0, 1, 0.01, pct]]],
    ['comp', 'Compressor', [['fx.comp.thr', 'Threshold', -50, 0, 1, v => v + ' dB'], ['fx.comp.ratio', 'Ratio', 1, 20, 0.5, v => v + ':1']]],
    ['duck', 'Sidechain', [{ sel: 'fx.duck.src', label: 'Ducks for', opts: t => [['', 'Every kick drum'], ...L.project.tracks.filter(x => x !== t && x.type !== 'audio').map(x => [x.id, 'Notes on ' + x.name])] }, ['fx.duck.amt', 'Depth', 0, 1, 0.01, pct], ['fx.duck.rel', 'Recovery', 0.03, 1, 0, sec, true]]],
    ['delay', 'Delay', [['fx.delay.time', 'Time', 0.125, 2, 0.125, v => v + ' beat'], ['fx.delay.fb', 'Feedback', 0, 0.9, 0.01, pct], ['fx.delay.mix', 'Mix', 0, 1, 0.01, pct]]],
    ['reverb', 'Reverb', [['fx.reverb.size', 'Size', 0.3, 6, 0.1, v => v.toFixed(1) + ' s'], ['fx.reverb.mix', 'Mix', 0, 1, 0.01, pct]]],
  ];
  const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const DEFS = Object.fromEntries([...SYNTH, SAMPLED[0], STRUM, ['inst.start', 'Start', 0, 20, 0.01, sec], ...PLUCK, ...KIT, ...FX.flatMap(f => f[2])].filter(Array.isArray).map(d => [d[0], d]));
  const NOTE = { duck: 'Turns this track down each time the kick (or the track you pick) plays, then lets it swell back. Deep and slow gives the pumping sound of dance music.', muffle: 'Sounds like the music is in the next room. Draw it changing over time with the Muffle automation lane.' };

  const get = (t, path) => path.split('.').reduce((o, k) => o[k], t);
  const set = (t, path, v) => { const ks = path.split('.'), last = ks.pop(); ks.reduce((o, k) => o[k], t)[last] = v; };
  const toPos = (d, v) => d[6] ? Math.round(1000 * Math.log(v / d[2]) / Math.log(d[3] / d[2])) : v;
  const fromPos = (d, x) => d[6] ? d[2] * (d[3] / d[2]) ** (x / 1000) : x;

  const row = (t, d) => {
    if (d.sel) { const v = get(t, d.sel) || ''; return `<label class="prm sel2"><span>${d.label}</span><select data-fs="${d.sel}">${d.opts(t).map(([o, s]) => `<option value="${esc(o)}"${o === v ? ' selected' : ''}>${esc(s)}</option>`).join('')}</select></label>`; }
    const v = get(t, d[0]) ?? d[7];
    return `<label class="prm"><span>${d[1]}</span><input type="range" data-p="${d[0]}" ${d[6] ? 'min="0" max="1000" step="1"' : `min="${d[2]}" max="${d[3]}" step="${d[4]}"`} value="${toPos(d, v)}"><output>${d[5](v)}</output></label>`;
  };
  const sel = (key, val, opts) => `<select data-s="${key}">${opts.map(o => `<option${o === val ? ' selected' : ''}>${o}</option>`).join('')}</select>`;

  function renderInsp() {
    const t = L.trackById(L.sel.track);
    if (!t) { insp.innerHTML = '<div class="i-empty">No track selected</div>'; return; }
    const i = L.project.tracks.indexOf(t);
    let inst;
    const sound = `<div class="prm sel2"><span>Sound</span><button class="i-sound" data-a="browse" title="Open the sound library"><b>${esc(t.inst ? t.inst.preset || 'Standard' : '')}</b>${L.icon('browse')}</button></div>`
      + (t.type === 'synth' && !t.inst.smp ? `<button class="i-own" data-a="maker" title="Record yourself singing or playing a note, and play it on every key">${L.icon('mic')} Make an instrument from your voice…</button><button class="i-own" data-a="sampler" title="Play any sound on the keys: a file, or a recording in this song">${L.icon('open')} Use a sound file (sampler)…</button>` : '');
    if (t.type === 'synth' && t.inst.zones) {
      const zs = t.inst.zones;
      inst = `<div class="prm sel2"><span>Sound</span><button class="i-sound" data-a="browse" title="Open the sound library"><b>${esc(t.inst.smpName || 'My instrument')}</b>${L.icon('browse')}</button></div>
        <p class="i-note">Your own instrument, made from ${zs.length} recorded note${zs.length > 1 ? 's' : ''} (${zs.map(z => NOTES[Math.round(z.root) % 12] + (Math.floor(Math.round(z.root) / 12) - 1)).join(', ')}). Each key plays the nearest one, tuned to the key.</p>
        <button class="i-own" data-a="maker">${L.icon('mic')} Change or add notes…</button>
        <label class="prm sel2"><span>Long notes</span><select data-sm="loop"><option value="">Play the recording once</option><option value="1"${t.inst.loop ? ' selected' : ''}>Keep going while held</option></select></label>
        ${[['inst.a', 'Attack', 0.001, 2, 0, sec, true], SYNTH[9], SAMPLED[0], STRUM].map(d => row(t, d)).join('')}`;
    } else if (t.type === 'synth' && t.inst.smp) {
      const b = L.buffers.get(t.inst.smp), dur = b ? b.duration : 0;
      inst = `<div class="prm sel2"><span>Sound</span><button class="i-sound" data-a="sampler" title="Pick another sound"><b>${esc(t.inst.smpName || 'Sample')}</b>${L.icon('open')}</button></div>
        <p class="i-note">Sampler: your sound, played higher or lower on each key. ${b ? `${dur.toFixed(2)} s long; on ${NOTES[(t.inst.root ?? 60) % 12]}${Math.floor((t.inst.root ?? 60) / 12) - 1} it plays as recorded.` : 'The sound is still loading.'}</p>
        <label class="prm sel2"><span>Its own note</span><select data-sm="root" title="The key that plays the sound at its own pitch">${Array.from({ length: 73 }, (_, k) => k + 24).map(k => `<option value="${k}"${k === (t.inst.root ?? 60) ? ' selected' : ''}>${NOTES[k % 12]}${Math.floor(k / 12) - 1}</option>`).join('')}</select></label>
        <label class="prm sel2"><span>Plays</span><select data-sm="mode"><option value="held"${t.inst.mode !== 'shot' ? ' selected' : ''}>While the key is held</option><option value="shot"${t.inst.mode === 'shot' ? ' selected' : ''}>The whole sound, every time</option></select></label>
        ${t.inst.mode !== 'shot' ? `<label class="prm sel2"><span>Loop</span><select data-sm="loop"><option value="">No: once through</option><option value="1"${t.inst.loop ? ' selected' : ''}>Yes, while held</option></select></label>` : ''}
        ${[['inst.start', 'Start', 0, Math.max(0.01, Math.min(dur - 0.01, 20)), 0.01, sec], ['inst.a', 'Attack', 0.001, 2, 0, sec, true], SYNTH[9], SAMPLED[0], STRUM].map(d => row(t, d)).join('')}`;
    } else if (t.type === 'synth' && t.inst.pluck) {
      inst = `${sound}<p class="i-note">Modelled plucked string. Chords are strummed string by string; set Strum to off for a block chord.</p>${PLUCK.map(d => row(t, d)).join('')}`;
    } else if (t.type === 'synth' && t.inst.sf && L.lib.choir(t.inst.sf)) {
      inst = `${sound}<p class="i-note">Real singers, recorded one note at a time on Mellotron tape. Long notes hold for as long as you like.</p>${SAMPLED.slice(0, 3).map(d => row(t, d)).join('')}`;
    } else if (t.type === 'synth' && L.lib.isNyckel(t.inst.sf)) {
      inst = `${sound}<p class="i-note">The Swedish keyed fiddle, made from recordings of a real violin. It is bowed, with keys instead of fingers on the strings, and twelve more strings ring along and carry on after each note. Its range is C3 to A6, and soft and strong playing are separate recordings. It loves drones and tunes in C, D, G and A.</p>${SAMPLED.map(d => row(t, d)).join('')}`;
    } else if (t.type === 'synth' && L.lib.vsco(t.inst.sf)) {
      const V = L.lib.vsco(t.inst.sf);
      inst = `${sound}<p class="i-note">Real recordings from the VSCO 2 orchestra.${V.layers > 1 ? ' Soft notes play a recording of soft playing, loud notes a loud one, so change the velocity to change the tone.' : ''}${V.held ? ' Long notes hold for as long as you like.' : ''}</p>${SAMPLED.map(d => row(t, d)).join('')}`;
    } else if (t.type === 'synth' && t.inst.sf) {
      const fonts = [['', 'Best for this instrument'], ['MusyngKite/', 'Set A (MusyngKite)'], ['FatBoy/', 'Set B (FatBoy)'], ['FluidR3_GM/', 'Set C (FluidR3)']];
      inst = `${sound}<div class="prm sel2"><span>Recording</span><select data-s="font" title="Each set is a different recording of the instrument; try them">${fonts.map(([v, s]) => `<option value="${v}"${(t.inst.font || '') === v ? ' selected' : ''}>${s}</option>`).join('')}</select></div><p class="i-note">Sampled instrument. Bowed, blown and held sounds sustain for as long as the note; plucked and struck ones ring out naturally.</p>${SAMPLED.map(d => row(t, d)).join('')}`;
    } else if (t.type === 'synth') {
      inst = `${sound}
        <div class="prm sel2"><span>Osc 1</span>${sel('o1', t.inst.o1, WAVES)}</div>
        <div class="prm sel2"><span>Osc 2</span>${sel('o2', t.inst.o2, WAVES)}</div>
        ${SYNTH.map(d => row(t, d)).join('')}`;
    } else if (t.type === 'drums') {
      inst = `${sound}<p class="i-note">${L.lib.acoustic(t.inst.preset) ? "Recordings of a real drum kit, played harder or softer with each hit's velocity" : "A drum machine made from oscillators and noise"}: ${L.DRUMS.join(', ').toLowerCase()}.</p>${KIT.map(d => row(t, d)).join('')}`;
    } else inst = '<p class="i-note">Records from the microphone when this track is selected and you press record. Drop audio files on its lane to import them.</p>';

    insp.innerHTML = `
      <div class="i-head"><span class="i-no">${pad(i + 1, 2)}</span><input class="i-name" value="${esc(t.name)}" spellcheck="false" aria-label="Track name"></div>
      <div class="i-acts"><button class="ib" data-a="up" title="Move track up" aria-label="Move track up">${L.icon('up')}</button><button class="ib" data-a="down" title="Move track down" aria-label="Move track down">${L.icon('down')}</button><button class="ib" data-a="dup" title="Duplicate track" aria-label="Duplicate track">${L.icon('dup')}</button><button class="ib" data-a="del" title="Delete track" aria-label="Delete track">${L.icon('trash')}</button></div>
      <section><h3>${t.type === 'synth' ? (t.inst.smp ? 'Sampler' : t.inst.sf ? 'Instrument' : 'Synth') : t.type === 'drums' ? 'Drum kit' : 'Input'}</h3>${inst}</section>
      <section><h3>Effects <small>${FX.filter(f => t.fx[f[0]].on).length} of ${FX.length} on</small></h3>
        ${FX.map(([k, name, defs]) => `<div class="fx${t.fx[k].on ? ' on' : ''}"><button class="fx-t" data-fx="${k}"><b></b>${name}</button>${t.fx[k].on ? (NOTE[k] ? `<p class="i-note">${NOTE[k]}</p>` : '') + defs.map(d => row(t, d)).join('') : ''}</div>`).join('')}
      </section>`;
  }

  insp.addEventListener('input', e => {
    const p = e.target.dataset.p; if (!p) return;
    const t = L.trackById(L.sel.track), d = DEFS[p], v = fromPos(d, +e.target.value);
    set(t, p, v); e.target.nextElementSibling.textContent = d[5](v);
    L.engine.sync(t);
  });
  insp.addEventListener('change', e => {
    const t = L.trackById(L.sel.track), el = e.target;
    if (el.classList.contains('i-name')) t.name = el.value || 'Track';
    else if (el.dataset.fs) set(t, el.dataset.fs, el.value);
    else if (el.dataset.sm) { const k = el.dataset.sm; t.inst[k] = k === 'root' ? +el.value : k === 'loop' ? !!el.value : el.value; }
    else if (el.dataset.s === 'preset') { if (L.PRESETS[el.value]) t.inst = { preset: el.value, ...L.PRESETS[el.value] }; }
    else if (el.dataset.s) t.inst[el.dataset.s] = el.value;
    else if (!el.dataset.p) return;
    L.commit();
  });
  insp.addEventListener('click', e => {
    const t = L.trackById(L.sel.track), ts = L.project.tracks, i = ts.indexOf(t);
    const fx = e.target.closest('[data-fx]');
    if (fx) { t.fx[fx.dataset.fx].on = !t.fx[fx.dataset.fx].on; return L.commit(); }
    const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
    if (a === 'browse') return L.showTab('sounds');
    if (a === 'sampler') return pickSample(t);
    if (a === 'maker') return L.maker.open(t);
    if (a === 'up' && i > 0) [ts[i - 1], ts[i]] = [ts[i], ts[i - 1]];
    else if (a === 'down' && i < ts.length - 1) [ts[i + 1], ts[i]] = [ts[i], ts[i + 1]];
    else if (a === 'dup') return L.arr.dupTrack(t);
    else if (a === 'del') return L.arr.delTrack(t);
    else return;
    L.commit();
  });

  // ---------- sampler: choosing its sound ----------
  const pick = document.createElement('dialog');
  pick.id = 'smp'; document.body.append(pick);
  const fileIn = Object.assign(document.createElement('input'), { type: 'file', accept: 'audio/*,video/*', hidden: true });
  document.body.append(fileIn);
  let pickFor = null;
  // the sound's own pitch, if it has one (a sung or played note); otherwise middle C
  const rootOf = b => {
    try {
      const fr = L.hum.track(b).frames.filter(f => f.p !== null).map(f => f.p).sort((x, y) => x - y);
      return fr.length >= 8 ? Math.round(fr[fr.length >> 1]) : 60;
    } catch { return 60; }
  };
  function useSample(t, id, name) {
    const b = L.buffers.get(id), was = t.inst;
    t.inst = { preset: 'Sampler', smp: id, smpName: name.slice(0, 40), root: b ? rootOf(b) : 60, mode: b && b.duration < 1.2 ? 'shot' : 'held', loop: false, start: 0, a: 0.005, r: 0.3, gain: 1, strum: was.strum || 0 };
    L.commit();
    L.toast(`${t.name} now plays "${t.inst.smpName}". It sounds as recorded on ${NOTES[t.inst.root % 12]}${Math.floor(t.inst.root / 12) - 1}`, 6000);
    L.engine.blip(t.id, t.inst.root);
  }
  function pickSample(t) {
    pickFor = t;
    const recs = [];
    for (const tr of L.project.tracks) for (const c of tr.clips) if (c.buf && L.buffers.get(c.buf) && !recs.some(r => r.id === c.buf)) recs.push({ id: c.buf, name: c.name || tr.name, dur: L.buffers.get(c.buf).duration });
    pick.innerHTML = `<div class="sg-head"><h2>Sampler sound</h2><button class="ib" data-a="close" aria-label="Close">×</button></div>
      <p class="fb-how">Any short sound works: a sung note, a clap, a word, a note from a real instrument. It plays at its own pitch on the key Lathe finds for it, and higher or lower on the others.</p>
      <button class="strong" data-a="maker">${L.icon('mic')} Record your own notes instead…</button>
      <button data-a="file">${L.icon('open')} Choose a sound file…</button>
      ${recs.length ? `<h3>Or a recording in this song</h3><ul class="smp-list">${recs.map(r => `<li><button data-id="${esc(r.id)}" data-n="${esc(r.name)}">${esc(r.name)} <small>${r.dur.toFixed(1)} s</small></button></li>`).join('')}</ul>` : ''}`;
    pick.showModal();
  }
  pick.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.a === 'close') pick.close();
    else if (b.dataset.a === 'file') fileIn.click();
    else if (b.dataset.a === 'maker') { pick.close(); L.maker.open(pickFor); }
    else if (b.dataset.id) { pick.close(); useSample(pickFor, b.dataset.id, b.dataset.n); }
  });
  fileIn.onchange = async () => {
    const f = fileIn.files[0]; fileIn.value = ''; if (!f || !pickFor) return;
    pick.close(); L.toast('Loading ' + f.name + '…', 0);
    try {
      let buf = await L.files.decodeAudioFile(f);
      // a long file: the first 30 seconds is plenty for a sampler
      if (buf.duration > 30) { const n = Math.floor(30 * buf.sampleRate), cut = new AudioBuffer({ length: n, numberOfChannels: buf.numberOfChannels, sampleRate: buf.sampleRate }); for (let c = 0; c < buf.numberOfChannels; c++) cut.copyToChannel(buf.getChannelData(c).subarray(0, n), c); buf = cut; }
      useSample(pickFor, L.addBuffer(buf), f.name.replace(/\.[^.]+$/, ''));
    } catch (err) { L.toast('Could not read that file: ' + err.message, 6000); }
  };

  // ---------- mixer ----------
  function renderMixer() {
    const p = L.project;
    const SHORT = { eq: 'eq', dist: 'di', muffle: 'mu', comp: 'co', duck: 'sc', chorus: 'ch', delay: 'de', reverb: 're' };
    mixer.innerHTML = p.tracks.map((t, i) => `
      <div class="strip${t.id === L.sel.track ? ' sel' : ''}" data-track="${t.id}">
        <div class="s-top"><span class="s-no">${pad(i + 1, 2)}</span><span class="s-name">${esc(t.name)}</span></div>
        <div class="s-fx">${FX.map(([k, name]) => `<button data-fx="${k}" class="${t.fx[k].on ? 'on' : ''}" title="${name}">${SHORT[k]}</button>`).join('')}</div>
        <label class="s-pan"><span>Pan</span><input type="range" data-k="pan" min="-1" max="1" step="0.02" value="${t.pan}"></label>
        <div class="s-fad"><div class="vmeter" data-meter="${t.id}"><i></i></div><input class="fader" type="range" data-k="vol" min="0" max="1" step="0.005" value="${t.vol}"></div>
        <output>${L.db(L.gain(t.vol))}</output>
        <div class="s-ms">${L.switches(t)}</div>
      </div>`).join('') + `
      <div class="strip master" data-track="master">
        <div class="s-top"><span class="s-name">Master</span></div>
        <div class="s-big"><output>${L.db(L.gain(p.master.vol))}</output><small>dB</small></div>
        <p>Limiter on the output keeps peaks under 0 dB.</p>
        <div class="s-fad"><div class="vmeter" data-meter="master"><i></i></div><input class="fader" type="range" data-k="vol" min="0" max="1" step="0.005" value="${p.master.vol}"></div>
      </div>`;
  }
  const stripTrack = el => { const id = el.closest('.strip').dataset.track; return id === 'master' ? null : L.trackById(id); };
  mixer.addEventListener('input', e => {
    const k = e.target.dataset.k; if (!k) return;
    const t = stripTrack(e.target), obj = t || L.project.master;
    obj[k] = +e.target.value;
    if (k === 'vol') e.target.closest('.strip').querySelector('output').textContent = L.db(L.gain(obj.vol));
    L.engine.sync(t);
  });
  mixer.addEventListener('change', e => { if (e.target.dataset.k) L.commit(); });
  mixer.addEventListener('dblclick', e => { if (e.target.dataset.k === 'pan') { stripTrack(e.target).pan = 0; L.commit(); } });
  mixer.addEventListener('click', e => {
    const strip = e.target.closest('.strip'); if (!strip) return;
    const t = stripTrack(e.target); if (!t) return;
    const b = e.target.closest('button');
    if (b && b.dataset.fx) { t.fx[b.dataset.fx].on = !t.fx[b.dataset.fx].on; L.commit(); }
    else if (b && b.dataset.act) { t[b.dataset.act] = !t[b.dataset.act]; L.commit(); }
    else if (e.target.tagName !== 'INPUT') L.select(t.id, null);
  });

  return { render() { renderInsp(); renderMixer(); } };
})();
