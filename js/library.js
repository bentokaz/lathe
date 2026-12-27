'use strict';
// Sound library: built-in synth presets, drum kits, and the 128 General MIDI instruments
// streamed on demand from the MusyngKite soundfont, falling back to FluidR3 GM (needs a connection the first time each is used).
L.lib = (() => {
  const { $, esc } = L;
  const host = $('#sounds');
  const HOST = 'https://gleitz.github.io/midi-js-soundfonts/', FONTS = ['MusyngKite/', 'FatBoy/', 'FluidR3_GM/'], BASE = HOST + FONTS[0];
  // instruments whose default recording set sounds noticeably more natural in another set
  const DEFAULT_FONT = { french_horn: 'FatBoy/' };
  const fontOf = (name, font) => font || DEFAULT_FONT[name] || FONTS[0];
  const keyOf = (name, font) => fontOf(name, font) + name;

  const GM = [
    ['Piano', 'acoustic_grand_piano bright_acoustic_piano electric_grand_piano honkytonk_piano electric_piano_1 electric_piano_2 harpsichord clavinet'],
    ['Mallets and bells', 'celesta glockenspiel music_box vibraphone marimba xylophone tubular_bells dulcimer'],
    ['Organ', 'drawbar_organ percussive_organ rock_organ church_organ reed_organ accordion harmonica tango_accordion'],
    ['Guitar', 'acoustic_guitar_nylon acoustic_guitar_steel electric_guitar_jazz electric_guitar_clean electric_guitar_muted overdriven_guitar distortion_guitar guitar_harmonics'],
    ['Bass', 'acoustic_bass electric_bass_finger electric_bass_pick fretless_bass slap_bass_1 slap_bass_2 synth_bass_1 synth_bass_2'],
    ['Solo strings', 'violin viola cello contrabass tremolo_strings pizzicato_strings orchestral_harp timpani'],
    ['Ensemble and choir', 'string_ensemble_1 string_ensemble_2 synth_strings_1 synth_strings_2 choir_aahs voice_oohs synth_choir orchestra_hit'],
    ['Brass', 'trumpet trombone tuba muted_trumpet french_horn brass_section synth_brass_1 synth_brass_2'],
    ['Reeds', 'soprano_sax alto_sax tenor_sax baritone_sax oboe english_horn bassoon clarinet'],
    ['Flutes and pipes', 'piccolo flute recorder pan_flute blown_bottle shakuhachi whistle ocarina'],
    ['Sampled leads', 'lead_1_square lead_2_sawtooth lead_3_calliope lead_4_chiff lead_5_charang lead_6_voice lead_7_fifths lead_8_bass__lead'],
    ['Sampled pads', 'pad_1_new_age pad_2_warm pad_3_polysynth pad_4_choir pad_5_bowed pad_6_metallic pad_7_halo pad_8_sweep'],
    ['Textures', 'fx_1_rain fx_2_soundtrack fx_3_crystal fx_4_atmosphere fx_5_brightness fx_6_goblins fx_7_echoes fx_8_scifi'],
    ['World', 'sitar banjo shamisen koto kalimba bagpipe fiddle shanai'],
    ['Tuned percussion', 'tinkle_bell agogo steel_drums woodblock taiko_drum melodic_tom synth_drum reverse_cymbal'],
    ['Sampled sound effects', 'guitar_fret_noise breath_noise seashore bird_tweet telephone_ring helicopter applause gunshot'],
  ];
  const KITS = [['Standard', 0, 1], ['Tight', 3, 0.6], ['Low and slow', -9, 1.3], ['Bright', 6, 0.85], ['Roomy', -2, 1.45],
    ['Hard and distorted', 0, 1], ['Drum machine', 0, 1], ['Deep 808', -5, 1.7], ['Gated', 0, 0.42], ['Bedroom machine', 2, 0.55]];
  // Kits played from recordings of a real drum kit (Hydrogen's GM kit, five strengths of hit per drum).
  // The others are drum machines made from oscillators and noise.
  // lp/hs: a low-pass or high-shelf on every hit; room: reverb switched on when the kit is picked;
  // hardKick: a driven, clipped kick in place of the recorded one; drive: the other drums run a little hot.
  const ACOUSTIC = { Standard: {}, Tight: {}, 'Low and slow': { lp: 4200 }, Bright: { hs: 5 }, Roomy: { room: true }, 'Hard and distorted': { hardKick: true, drive: 0.12 } };
  const DKIT = 'https://smpldsnds.github.io/hydrogen-drum-samples/', LAYERS = ['Softest', 'Soft', 'Med', 'Hard', 'Hardest'];
  // one per drum lane: Kick, Snare, Clap, Hat, Open hat, Tom, Rim, Crash, Cowbell
  const DFILES = [['h2ogmbd/Kick', 5], ['h2ogmsn/Snare', 5], ['h2ogmcp/HandClap', 1], ['h2ogmhh/HatClosed', 5], ['h2ogmhh/HatOpen', 5], ['h2ogmmt/Tom2', 5], ['h2ogmsn/SideStick', 5], ['h2ogmcy/Crash', 5], ['h2ogmcb/Cowbell', 5]];
  // Choirs recorded on Mellotron and Chamberlin tape: real singers holding "aah", one recording per note.
  // up: these sets sound an octave above their file names.
  const MT = 'https://smpldsnds.github.io/archiveorg-mellotron/';
  const CHOIRS = [['Choir aahs', '8VOICE CHOIR', 0, 'mixed choir, eight voices'], ['Boys choir', 'BOYS CHOIR', 12, 'boys choir'], ['Female voices', 'CHMB FEMALE', 12, 'women singing'], ['Male voices', 'CHMB MALE VC', 0, 'men singing']];
  const choirOf = name => CHOIRS.find(c => 'mt:' + c[1] === name);
  // Ready-made sounds: a library instrument plus the effects that make it what it is.
  // Plucked-string models: bright = pick vs finger, decay = ring time (s), pos = where along the string,
  // body = main wooden-body resonance (Hz, 0 for solid electric), tone = final low-pass, strum = gap between strings (s).
  const PLUCKS = [
    ['Nylon guitar', { bright: 0.32, decay: 4.2, pos: 0.18, body: 190, tone: 5200 }, 0.022, 0.2],
    ['Steel-string acoustic', { bright: 0.72, decay: 5.5, pos: 0.12, body: 170, tone: 9500 }, 0.018, 0.2],
    ['Twelve-string jangle', { bright: 0.85, decay: 4.8, pos: 0.1, body: 220, tone: 11000 }, 0.012, 0.2],
    ['Clean electric', { bright: 0.55, decay: 7, pos: 0.16, body: 0, tone: 6500 }, 0.015, 0.15],
    ['Jazz guitar', { bright: 0.28, decay: 4.5, pos: 0.22, body: 0, tone: 2600 }, 0.014, 0.12],
    ['Ukulele', { bright: 0.55, decay: 1.9, pos: 0.2, body: 430, tone: 7500, hp: 140 }, 0.02, 0.12],
    ['Banjo', { bright: 0.9, decay: 1.4, pos: 0.08, body: 650, tone: 9000, hp: 120 }, 0.014, 0.1],
    ['Harp', { bright: 0.35, decay: 6.5, pos: 0.5, body: 0, tone: 6000 }, 0.03, 0.6],
    ['Plucked bass', { bright: 0.3, decay: 4, pos: 0.2, body: 0, tone: 2400, hp: 35 }, 0, 0.1],
  ];
  const COMBOS = [
    ['Dream guitar', 'pluck:Clean electric', { r: 0.9 }, { chorus: { rate: 0.6, depth: 0.6, mix: 0.55 }, delay: { time: 0.75, fb: 0.45, mix: 0.3 }, reverb: { size: 4, mix: 0.4 } }],
    ['Jangle guitar', 'pluck:Twelve-string jangle', {}, { chorus: { rate: 1.2, depth: 0.35, mix: 0.3 }, eq: { low: -3, mid: 0, high: 4.5 }, reverb: { size: 1.2, mix: 0.14 } }],
    ['Shoegaze wall', 'gm:overdriven_guitar', { r: 1.2 }, { chorus: { rate: 0.4, depth: 0.8, mix: 0.6 }, eq: { low: 2, mid: -2, high: -3 }, reverb: { size: 5, mix: 0.5 } }],
    ['Tape keys', 'gm:electric_piano_1', {}, { chorus: { rate: 0.35, depth: 0.85, mix: 0.5 }, eq: { low: 1, mid: 0, high: -7 }, reverb: { size: 1.4, mix: 0.16 } }],
    ['Dream pad', 'synth:Pad', { cut: 1900, a: 0.8, r: 2.2 }, { chorus: { rate: 0.5, depth: 0.7, mix: 0.5 }, reverb: { size: 5, mix: 0.45 } }],
    ['Hazy voices', 'gm:voice_oohs', { r: 1.1 }, { chorus: { rate: 0.45, depth: 0.6, mix: 0.45 }, eq: { low: -2, mid: 0, high: -4 }, reverb: { size: 4.5, mix: 0.45 } }],
    ['Glass bells', 'gm:celesta', { r: 0.8 }, { delay: { time: 0.75, fb: 0.4, mix: 0.28 }, reverb: { size: 3, mix: 0.35 } }],
    ['Mellow lead', 'synth:Whistle', {}, { chorus: { rate: 0.7, depth: 0.4, mix: 0.35 }, delay: { time: 0.5, fb: 0.3, mix: 0.2 }, reverb: { size: 2.2, mix: 0.25 } }],
    ['Bedroom bass', 'gm:electric_bass_finger', {}, { eq: { low: 2, mid: 0, high: -6 }, comp: { thr: -20, ratio: 4 } }],
    // surf: a bright, twangy guitar picked near the bridge, drenched in a short, splashy (spring-like) reverb
    ['Surf guitar', 'pluck:Clean electric', { pluck: { bright: 0.8, decay: 3.2, pos: 0.09, body: 0, tone: 9000, hp: 90 }, r: 0.25 }, { eq: { low: -3, mid: 1.5, high: 5 }, delay: { time: 0.25, fb: 0.15, mix: 0.12 }, reverb: { size: 1.6, mix: 0.5 } }],
    ['Credits piano', 'gm:acoustic_grand_piano', { r: 1.4 }, { eq: { low: -1, mid: 0, high: -3 }, delay: { time: 0.75, fb: 0.3, mix: 0.14 }, reverb: { size: 4.5, mix: 0.38 } }],
    ['Swell strings', 'gm:string_ensemble_2', { a: 0.7, r: 1.8 }, { eq: { low: -2, mid: 0, high: -2 }, reverb: { size: 4.5, mix: 0.4 } }],
    ['Jumping voices', 'gm:voice_oohs', { r: 0.25 }, { chorus: { rate: 0.6, depth: 0.3, mix: 0.25 }, eq: { low: -4, mid: 1, high: 2 }, delay: { time: 0.45, fb: 0.3, mix: 0.2 }, reverb: { size: 2.6, mix: 0.3 } }],
    ['Soft synth keys', 'synth:Keys', { cut: 2200, r: 0.6 }, { chorus: { rate: 0.5, depth: 0.5, mix: 0.4 }, reverb: { size: 2.4, mix: 0.25 } }],
    ['Surf organ', 'gm:rock_organ', {}, { eq: { low: -2, mid: 2, high: 3 }, reverb: { size: 1.6, mix: 0.3 } }],
  ];
  const vscoOf = name => (name && name.startsWith('vs:') && L.VSCO[name.slice(3)]) || null;
  const isNyckel = n => n === L.nyckel.name;
  const nice = n => { if (vscoOf(n)) return vscoOf(n).label; if (choirOf(n)) return choirOf(n)[0]; const s = n.replace(/^(lead|pad|fx)_\d_/, '').replace(/_+/g, ' '); return s[0].toUpperCase() + s.slice(1); };

  const ALL = [
    { name: 'Guitars, ukulele and plucked strings', items: PLUCKS.map(([label, pluck, strum, r]) => ({ kind: 'pluck', label, pluck, strum, r })) },
    { name: 'Built-in synth', items: Object.keys(L.PRESETS).map(k => ({ kind: 'synth', label: k })) },
    { name: 'Orchestra recordings (VSCO 2)', items: Object.entries(L.VSCO).map(([k, v]) => ({ kind: 'gm', name: 'vs:' + k, label: v.label, tag: v.tag })) },
    { name: 'Swedish folk', items: [{ kind: 'gm', name: L.nyckel.name, label: L.nyckel.label, tag: 'keyed fiddle' }] },
    { name: 'Recorded choirs', items: CHOIRS.map(([label, dir, , tag]) => ({ kind: 'gm', name: 'mt:' + dir, label, tag })) },
    { name: 'Indie, dream pop, surf and ambient', items: COMBOS.map(([label, base, inst, fx]) => ({ kind: 'combo', label, base, inst, fx })) },
    { name: 'Drum kits', items: KITS.map(([label, tune, decay]) => ({ kind: 'kit', label, tune, decay })) },
    { name: 'Find any sound effect', search: true, items: [] },
    ...L.sfx.items(),
    ...GM.map(([name, list]) => ({ name, items: list.split(' ').map(n => ({ kind: 'gm', name: n, label: nice(n) })) })),
  ];
  const TOTAL = ALL.reduce((n, c) => n + c.items.length, 0);

  // ---------- sample loading ----------
  let pending = 0; // downloads in progress, shown in the top bar
  const sets = new Map(); // name -> { ready, bufs: Map(pitch -> AudioBuffer), meta: Map(pitch -> prep result), keys, norm, promise }

  // Cleans one decoded note in place and reports how to play it:
  //  lead  seconds of encoder silence to skip, so notes speak on time
  //  loop  [start, end] seconds for notes that are still sounding when the recording stops, so they can be held;
  //        the loop is a whole number of pitch periods long and crossfaded, so it does not click or bump
  //  loud  RMS of the first 0.6 s, used to bring every instrument to the same level
  function prep(b, p, hold = true) {
    const sr = b.sampleRate, n = b.length, d0 = b.getChannelData(0);
    let pk = 0;
    for (let i = 0; i < n; i++) { const v = Math.abs(d0[i]); if (v > pk) pk = v; }
    if (!pk) return null;
    let lead = 0;
    while (lead < n && Math.abs(d0[lead]) < pk * 0.02) lead++;
    lead = Math.max(0, lead - Math.floor(sr * 0.002));
    const rms = (a, z) => { a = Math.floor(a); z = Math.min(n, Math.floor(z)); let s = 0; for (let i = a; i < z; i++) s += d0[i] * d0[i]; return Math.sqrt(s / Math.max(1, z - a)); };
    const mid = rms(n * 0.4, n * 0.5), end = rms(n * 0.88, n * 0.98);
    let loop = null;
    if (hold && end > mid * 0.5 && end > pk * 0.08) {
      const per = sr / (440 * 2 ** ((p - 69) / 12)), a = Math.floor(n * 0.35), z = a + Math.round(Math.round(n * 0.55 / per) * per);
      const X = Math.min(Math.floor(sr * 0.2), a - lead - 1);
      if (X > 64 && z < n) {
        for (let ch = 0; ch < b.numberOfChannels; ch++) {
          const d = b.getChannelData(ch);
          // how alike the two ends are decides the fade shape, so the level stays even through the join
          let xy = 0, xx = 0, yy = 0;
          for (let i = 0; i < X; i++) { const x = d[z - X + i], y = d[a - X + i]; xy += x * y; xx += x * x; yy += y * y; }
          const corr = L.clamp(xy / (Math.sqrt(xx * yy) || 1), 0, 1);
          for (let i = 0; i < X; i++) {
            const th = i / X * Math.PI / 2, w1 = Math.cos(th), w2 = Math.sin(th), k = 1 / Math.sqrt(1 + 2 * w1 * w2 * corr);
            d[z - X + i] = (d[z - X + i] * w1 + d[a - X + i] * w2) * k;
          }
        }
        loop = [a / sr, z / sr];
      }
    }
    if (!loop) {
      const F = Math.min(n, Math.floor(sr * 0.04));
      for (let ch = 0; ch < b.numberOfChannels; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < F; i++) d[n - 1 - i] *= i / F; }
    }
    return { lead: lead / sr, loop, loud: rms(lead, lead + sr * 0.6) };
  }
  const PC = { C: 0, Db: 1, D: 2, Eb: 3, E: 4, F: 5, Gb: 6, G: 7, Ab: 8, A: 9, Bb: 10, B: 11 };
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0)).buffer;

  function load(name, font) {
    const key = keyOf(name, font);
    let s = sets.get(key);
    if (s) return s.promise;
    s = { ready: false, bufs: new Map(), meta: new Map(), keys: [], norm: 1 };
    sets.set(key, s);
    L.emit('loading', ++pending);
    s.promise = (async () => {
      try {
        if (vscoOf(name)) await loadVsco(s, name);
        else if (isNyckel(name)) await loadNyckel(s);
        else if (choirOf(name)) await loadChoir(s, choirOf(name)); else {
        let res = null;
        const first = fontOf(name, font);
        for (const f of [first, ...FONTS.filter(x => x !== first)]) { try { res = await fetch(HOST + f + name + '-mp3.js'); if (res.ok) break; } catch { res = null; } }
        if (!res || !res.ok) throw new Error('unreachable');
        const txt = await res.text(), re = /"([A-G]b?)(\d)":\s*"data:audio\/mp3;base64,([^"]+)"/g, jobs = [];
        let m;
        while ((m = re.exec(txt))) {
          const p = 12 * (+m[2] + 1) + PC[m[1]];
          if (p % 3) continue; // every third note is enough; neighbours are repitched
          jobs.push(L.engine.decode(unb64(m[3])).then(b => { const meta = prep(b, p); if (meta) { s.bufs.set(p, b); s.meta.set(p, meta); } }, () => {}));
        }
        await Promise.all(jobs);
        }
        if (!s.bufs.size) throw new Error('no samples');
        s.keys = [...s.bufs.keys()].sort((a, b) => a - b);
        const louds = [...s.meta.values()].map(m => m.loud).sort((a, b) => a - b);
        s.norm = L.clamp(0.05 / (louds[louds.length >> 1] || 0.05), 0.25, 6); if (vscoOf(name)) s.norm *= vscoOf(name).gain;
        s.ready = true;
        render();
        return true;
      } catch (err) {
        sets.delete(key);
        L.toast('Could not load ' + nice(name) + ' (it needs an internet connection)', 6000);
        return false;
      }
    })();
    s.promise.finally(() => L.emit('loading', --pending));
    return s.promise;
  }
  // the nyckelharpa is made from the violin recordings
  async function loadNyckel(s) {
    const notes = [...new Set(L.VSCO.solo_violin.files.split(' ').map(f => parseInt(f, 10)))];
    s.layers = 2; s.takes = new Map();
    await L.nyckel.build(async (p, l) => { const r = await fetch(`samples/vsco/solo_violin/${p}-${l}.mp3`); return r.ok ? L.engine.decode(await r.arrayBuffer()) : null; }, notes, (p, l, m) => {
      const meta = prep(m.buf, p); if (!meta) return;
      if (!s.takes.has(p)) s.takes.set(p, []);
      s.takes.get(p)[l] = [{ buf: m.buf, ring: m.ring, ...meta }];
      if (!s.bufs.has(p) || l) { s.bufs.set(p, m.buf); s.meta.set(p, meta); }
    });
  }
  // every other note of the choir (a voice moved more than a semitone starts to sound like a cartoon)
  async function loadChoir(s, [, dir, up]) {
    const PCS = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
    const url = f => MT + encodeURIComponent(dir) + '/' + encodeURIComponent(f);
    const names = await (await fetch(url('files.json'))).json();
    await Promise.all(names.map(async f => {
      const m = /^([A-G]#?)(\d)/.exec(f); if (!m) return;
      const p = 12 * (+m[2] + 2) + PCS[m[1]] + up;
      if (p % 2) return;
      try {
        const b = await L.engine.decode(await (await fetch(url(f + '.m4a'))).arrayBuffer()), meta = prep(b, p);
        if (meta) { s.bufs.set(p, b); s.meta.set(p, meta); }
      } catch { /* one missing note is filled by its neighbours */ }
    }));
  }
  // VSCO: several strengths of playing per note, and sometimes two takes of the same note
  async function loadVsco(s, name) {
    const V = vscoOf(name), dir = 'samples/vsco/' + name.slice(3) + '/';
    s.layers = V.layers; s.takes = new Map(); // pitch -> [strength] -> takes
    await Promise.all(V.files.split(' ').map(async f => {
      const [, p, l] = /^(\d+)-(\d)/.exec(f).map(Number);
      try {
        const res = await fetch(dir + f + '.mp3'); if (!res.ok) return;
        const b = await L.engine.decode(await res.arrayBuffer()), meta = prep(b, p, V.held);
        if (!meta) return;
        if (!s.takes.has(p)) s.takes.set(p, []);
        const at = s.takes.get(p); (at[l] ||= []).push({ buf: b, ...meta });
        if (!s.bufs.has(p) || l === V.layers - 1) { s.bufs.set(p, b); s.meta.set(p, meta); } // the level is set from the strongest
      } catch { /* one missing note is filled by its neighbours */ }
    }));
  }
  let takeNo = 0;
  function sample(name, pitch, font, vel = 0.8) {
    const s = sets.get(keyOf(name, font));
    if (!s || !s.ready) { load(name, font); return null; }
    let base = s.keys[0];
    for (const k of s.keys) if (Math.abs(k - pitch) < Math.abs(base - pitch)) base = k;
    if (s.takes) {
      // a soft note plays a recording of soft playing, not the loud one turned down
      const at = s.takes.get(base), want = s.layers === 3 ? (vel < 0.45 ? 0 : vel < 0.75 ? 1 : 2) : s.layers === 2 ? (vel < 0.6 ? 0 : 1) : 0;
      let set = null; for (let d = 0; d < s.layers && !set; d++) set = at[want - d] || at[want + d];
      return { base, norm: s.norm, layered: s.layers > 1, ...set[takeNo++ % set.length] };
    }
    return { buf: s.bufs.get(base), base, norm: s.norm, ...s.meta.get(base) };
  }
  // ---------- recorded drum kit ----------
  let kit = null; // { ready, bufs: [lane][strength], norm, promise }
  function loadKit() {
    if (kit) return kit.promise;
    const k = kit = { ready: false, bufs: [], norm: 1 };
    L.emit('loading', ++pending);
    k.promise = (async () => {
      try {
        const get = async name => L.engine.decode(await (await fetch(DKIT + name + '.m4a')).arrayBuffer());
        k.bufs = await Promise.all(DFILES.map(([f, n]) => Promise.all((n === 1 ? [''] : LAYERS).map(l => get(f + (l && '-' + l))))));
        // one level for the whole kit, so the drums keep their balance with each other (the cowbell is set on its own)
        const peak = bs => { let pk = 0; for (const b of bs) { const d = b.getChannelData(0); for (let i = 0; i < d.length; i++) pk = Math.max(pk, Math.abs(d[i])); } return pk; };
        const pk = peak(k.bufs.slice(0, 8).flat()), cb = peak(k.bufs[8]);
        k.norm = pk ? 0.9 / pk : 1;
        k.gains = k.bufs.map((_, i) => i === 8 ? (cb ? 0.5 / cb : 1) : k.norm);
        k.ready = true;
        return true;
      } catch {
        kit = null;
        L.toast('Could not load the recorded drums (they need an internet connection), so a drum machine plays instead', 6000);
        return false;
      }
    })();
    k.promise.finally(() => L.emit('loading', --pending));
    return k.promise;
  }
  // The recording for one hit: harder hits use a harder-struck recording, not just a louder one.
  function drum(lane, vel) {
    if (!kit || !kit.ready) { loadKit(); return null; }
    const set = kit.bufs[lane], i = set.length === 1 ? 0 : L.clamp(Math.round((vel - 0.25) / 0.75 * 4), 0, 4);
    return { buf: set[i], gain: kit.gains[lane] };
  }
  const acoustic = preset => ACOUSTIC[preset] || null;
  const needsKit = p => p.tracks.some(t => t.type === 'drums' && t.inst && ACOUSTIC[t.inst.preset]);

  const used = p => p.tracks.filter(t => t.inst && t.inst.sf).map(t => [t.inst.sf, t.inst.font]);
  const ensure = p => { used(p).forEach(([n, f]) => load(n, f)); if (needsKit(p)) loadKit(); };
  const ready = p => Promise.all([...used(p).map(([n, f]) => load(n, f)), needsKit(p) ? loadKit() : true]);

  // ---------- browser panel ----------
  let cat = 0, query = '';
  const current = () => { const t = L.trackById(L.sel.track); return t && t.inst ? t.inst : null; };
  const isCur = (it, I) => I && (it.kind === 'combo' || it.kind === 'pluck' ? I.preset === it.label : it.kind === 'gm' ? I.sf === it.name : !I.sf && I.preset === it.label && (it.kind === 'kit') === (I.tune !== undefined));

  // with a style in use, its instruments are offered first
  const cats = () => { const g = L.guide && L.guide.items(); return g ? [{ name: 'Suggested for this style', items: g }, ...ALL] : ALL; };
  function render() {
    if (!host.querySelector('.lib-side')) {
      host.innerHTML = `<div class="lib-top"><h2>Sounds</h2><p class="lib-for"></p><button class="lib-make" data-a="maker">Make your own instrument…</button><button class="ib lib-x" data-a="close" title="Back to the song (Esc)" aria-label="Close">&times;</button></div><div class="lib-side"><input class="lib-q" type="search" placeholder="Search ${TOTAL} sounds" spellcheck="false"><nav></nav></div><div class="lib-main"><div class="lib-head"></div><div class="lib-list"></div><div class="sx" hidden></div></div>`;
      host.querySelector('.lib-q').oninput = e => { query = e.target.value.trim().toLowerCase(); render(); };
    }
    const t = L.trackById(L.sel.track), I = current();
    host.querySelector('.lib-for').innerHTML = t && t.type !== 'audio' ? `Choosing a sound for <b>${esc(t.name)}</b>. Press a sound to put it on the track, then play keys A to K to hear it.` : 'Press a sound to make a new track with it.';
    const CATS = cats(); cat = Math.min(cat, CATS.length - 1);
    host.querySelector('nav').innerHTML = CATS.map((c, i) => `<button data-cat="${i}" class="${!query && i === cat ? 'on' : ''}">${c.name}<small>${c.search ? 'online' : c.items.length}</small></button>`).join('');
    const sx = host.querySelector('.sx'), searching = !query && CATS[cat].search;
    sx.hidden = !searching; host.querySelector('.lib-head').hidden = host.querySelector('.lib-list').hidden = searching;
    if (searching) return L.sfxSearch.show(sx);
    L.sfxSearch.stop();
    const items = query ? CATS.flatMap(c => c.items.filter(it => (it.label + ' ' + c.name).toLowerCase().includes(query))) : CATS[cat].items;
    const head = query ? `${items.length} match${items.length === 1 ? '' : 'es'}` : CATS[cat].name;
    const k0 = CATS[cat].items[0].kind, place = !query && (k0 === 'sfx' || k0 === 'loop');
    host.querySelector('.lib-head').innerHTML = place ? `<h2>${head}</h2><p>Click one to put it in the song at the playhead (bar ${Math.floor(L.pos / 4) + 1}). Build-ups and fills <b>end</b> at the playhead, so put it where the drop lands. ${k0 === 'sfx' ? 'Effects are made to fit your tempo. Need something else, like a door, a crowd or rain? Use <b>Find any sound effect</b>.' : 'Loops use the kit on your drum track, and you can change any hit in the Editor.'}</p>` : `<h2>${head}</h2><p>${!query && isNyckel(CATS[cat].items[0].name) ? 'The Swedish keyed fiddle, with strings that ring on after each note. Made from recordings of a real violin, which takes a few seconds the first time.' : CATS[cat].items[0].kind === 'gm' || query ? ' Sampled instruments download on first use and come with a touch of reverb.' : ''}</p>`;
    host.querySelector('.lib-list').innerHTML = items.length ? items.map(it => {
      const s = it.kind === 'gm' && sets.get(keyOf(it.name)), tag = it.kind === 'gm' ? (s ? (s.ready ? 'loaded' : 'loading') : it.tag || 'sampled') : it.kind === 'kit' ? (ACOUSTIC[it.label] ? 'recorded kit' : 'drum machine') : it.kind === 'sfx' ? (it.lead ? 'build-up' : 'effect') : it.kind === 'loop' ? (it.lead ? 'fill' : (it.bars || 1) >= 1 ? `${it.bars || 1} bar loop` : 'hit') : it.kind === 'pluck' ? 'modelled' : it.kind === 'combo' ? 'with effects' : 'synth';
      return `<button class="${isCur(it, I) ? 'cur' : ''}" data-k="${it.kind}" data-l="${esc(it.label)}"${it.name ? ` data-n="${it.name}"` : ''}><span>${esc(it.label)}</span><small>${tag}</small></button>`;
    }).join('') : '<p class="lib-none">Nothing by that name.</p>';
  }

  const byKey = key => { const i = key.indexOf(':'), kind = key.slice(0, i), name = key.slice(i + 1); return ALL.flatMap(c => c.items).find(it => it.kind === kind && (kind === 'gm' ? it.name : it.label) === name) || null; };
  // Puts a library sound on a track.
  function apply(t, it) {
    if (it.kind === 'kit') { t.inst = { preset: it.label, tune: it.tune, decay: it.decay }; if (ACOUSTIC[it.label]?.room && !t.fx.reverb.on) Object.assign(t.fx.reverb, { on: true, size: 1.1, mix: 0.2 }); }
    else if (it.kind === 'synth') t.inst = { preset: it.label, ...L.PRESETS[it.label] };
    else if (it.kind === 'combo') {
      apply(t, byKey(it.base));
      Object.assign(t.inst, JSON.parse(JSON.stringify(it.inst)), { preset: it.label }); // a copy: nested settings must not be shared with the library
      for (const [k, v] of Object.entries(it.fx)) Object.assign(t.fx[k], v, { on: true });
    }
    else if (it.kind === 'pluck') { t.inst = { preset: it.label, pluck: { ...it.pluck }, strum: it.strum, r: it.r, gain: 1 }; if (!t.fx.reverb.on) Object.assign(t.fx.reverb, { on: true, size: 1.4, mix: 0.12 }); }
    else if (vscoOf(it.name)) { t.inst = { preset: it.label, sf: it.name, gain: 1, r: vscoOf(it.name).r, strum: /harp/.test(it.name) ? 0.02 : 0 }; if (!t.fx.reverb.on) Object.assign(t.fx.reverb, { on: true, size: 2.2, mix: 0.2 }); }
    else if (isNyckel(it.name)) { t.inst = { preset: it.label, sf: it.name, gain: 1, r: 0.16, strum: 0 }; if (!t.fx.reverb.on) Object.assign(t.fx.reverb, { on: true, size: 2.2, mix: 0.18 }); }
    else if (choirOf(it.name)) { t.inst = { preset: it.label, sf: it.name, gain: 1, r: 0.7, strum: 0 }; if (!t.fx.reverb.on) Object.assign(t.fx.reverb, { on: true, size: 2.8, mix: 0.24 }); }
    else { t.inst = { preset: it.label, sf: it.name, gain: 1, r: 0.3, strum: /guitar|banjo|shamisen|koto|sitar|harp/.test(it.name) ? 0.016 : 0 }; if (!t.fx.reverb.on) Object.assign(t.fx.reverb, { on: true, size: 1.6, mix: 0.14 }); }
  }
  function pick(it) {
    if (it.kind === 'sfx' || it.kind === 'loop') return L.sfx.pick(it);
    const want = it.kind === 'kit' ? 'drums' : 'synth';
    let t = L.trackById(L.sel.track);
    if (!t || t.type !== want) t = L.arr.addTrack(want);
    const old = t.inst.preset;
    apply(t, it);
    if (/^(Synth|Drums)( \d+)?$/.test(t.name) || t.name === old) t.name = it.label;
    L.commit();
    const sf = t.inst.sf;
    if (it.kind === 'kit' && ACOUSTIC[it.label] && !(kit && kit.ready)) { L.toast('Loading the drums…', 0); loadKit().then(ok => { if (ok) { L.toast(''); L.engine.blip(t.id, 36); } }); return; }
    if (!sf) return L.engine.blip(t.id, it.kind === 'kit' ? 36 : 60);
    const s = sets.get(keyOf(sf, t.inst.font));
    if (s && s.ready) return L.engine.blip(t.id, 60);
    L.toast('Loading ' + it.label + '…', 0);
    load(sf, t.inst.font).then(ok => { if (ok) { L.toast(it.label + ' ready', 1500); if (L.sel.track === t.id) L.engine.blip(t.id, 60); } });
    render();
  }

  host.addEventListener('click', e => {
    const c = e.target.closest('[data-cat]'), b = e.target.closest('[data-k]');
    if (e.target.closest('[data-a="close"]')) L.closeSounds();
    else if (e.target.closest('[data-a="maker"]')) { L.closeSounds(); L.maker.open(L.trackById(L.sel.track)); }
    else if (c) { cat = +c.dataset.cat; query = ''; host.querySelector('.lib-q').value = ''; render(); }
    else if (b) pick(ALL.flatMap(x => x.items).find(it => it.kind === b.dataset.k && it.label === b.dataset.l && (it.name || '') === (b.dataset.n || '')));
  });

  return { render, sample, ensure, ready, load, byKey, apply, drum, acoustic, loadKit, choir: n => !!choirOf(n), vsco: vscoOf, isNyckel, TOTAL, names: () => GM.flatMap(g => g[1].split(' ')), base: BASE };
})();
