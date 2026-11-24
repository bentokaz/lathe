'use strict';
// My songs: every song kept in this browser, plus (when accounts are set up in config.js) songs saved to an
// account, so they open on any computer. Signing in only asks for an email address and a password.
// The open song saves to the account a moment after each change; recorded audio goes up once per recording.
L.cloud = (() => {
  const { $, esc } = L, E = L.engine;
  const C = L.CLOUD || {}, enabled = !!(C.url && C.key);
  const LIB = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';
  let sb = null, user = null, timer = 0, busy = false, dirty = false, failed = false, msg = '', mode = 'in';

  const savedEl = $('#saved');
  function status(local) {
    let t;
    if (local === 'pending' || (user && (busy || dirty) && !failed)) t = 'Saving…';
    else if (user && failed) t = 'Saved here only';
    else if (user) t = 'Saved online';
    else t = 'Saved';
    savedEl.textContent = t;
    savedEl.classList.toggle('busy', t === 'Saving…');
    savedEl.title = user ? (failed ? 'Your account cannot be reached; the song is saved in this browser and goes online when it can' : 'Saved to the account of ' + user.email) : 'Every change is saved in this browser (File, My songs)';
  }
  L.on('savestate', st => {
    status(st);
    // a song made together saves sooner, so recorded audio reaches the others quickly
    if (st === 'local' && user) { dirty = true; clearTimeout(timer); timer = setTimeout(sync, L.project && L.project.live ? 900 : 1200); }
    // someone else's change: they save it themselves, so this is only a safety copy
    else if (st === 'quiet' && user && !dirty) { dirty = true; clearTimeout(timer); timer = setTimeout(sync, 15000); }
  });

  // ---------- account ----------
  const client = async () => {
    if (!sb) { const m = await import(LIB); sb = m.createClient(C.url, C.key, { auth: { persistSession: true, autoRefreshToken: true } }); }
    return sb;
  };
  async function start() {
    if (!enabled) return;
    try {
      const c = await client();
      c.auth.onAuthStateChange((ev, session) => {
        const was = user && user.id;
        user = session ? session.user : null;
        status();
        renderAcct();
        if (user && user.id !== was) { dirty = true; sync(); }
        if ((user && user.id) !== was) L.emit('auth', user);
      });
      const { data } = await c.auth.getSession();
      user = data.session ? data.session.user : null;
      status();
    } catch { failed = true; status(); }
    L.emit('auth', user);
  }
  const ready = start();

  // ---------- which copy is newest ----------
  // Every save to the account gets a new random mark (rev, kept inside the song's data). For each song this tab
  // remembers the copy it last opened from or saved to the account (its base: the mark, a fingerprint, and the song
  // itself). Before saving it checks the account: a different mark with different contents means the song was
  // changed somewhere else since. Then the two are combined: the changes made here since the base go on top of
  // the account's version. An older copy never overwrites a newer one.
  // Each tab keeps its own base, so two tabs on one song combine their changes instead of overwriting each other;
  // the latest is also kept in this browser for the next time the page opens.
  const newRev = () => L.uid() + L.uid();
  const readJ = k => { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch { return {}; } };
  const writeJ = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full */ } };
  const bases = () => user ? readJ('lathe.base.' + user.id) : {};
  const tabBase = new Map();
  const setBase = (id, rev, h, json) => {
    if (!user) return;
    const b = bases(); b[id] = { rev: rev || null, h }; writeJ('lathe.base.' + user.id, b);
    tabBase.set(id, { rev: rev || null, h, json });
    if (json) L.idbPut('songs', 'base:' + id, { base: true, id, rev: rev || null, json }).catch(() => {});
  };
  async function getBase(id) {
    if (tabBase.has(id)) return tabBase.get(id);
    const b = bases()[id]; if (!b) return null;
    let json = null;
    try { const r = await L.idbGet('songs', 'base:' + id); if (r && r.rev === b.rev) json = r.json; } catch { /* no IndexedDB */ }
    const v = { ...b, json }; tabBase.set(id, v);
    return v;
  }
  // when this browser last changed each song (only used for songs from before bases were kept)
  const edited = id => readJ('lathe.edits')[id] || 0;
  L.on('patch', () => { if (!L.project) return; const e = readJ('lathe.edits'); e[L.project.id] = Date.now(); writeJ('lathe.edits', e); });
  const canon = v => JSON.stringify(v, (k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.keys(x).sort().reduce((o, k2) => (o[k2] = x[k2], o), {}) : x);
  // a short fingerprint of a song's contents (cyrb53). Whether it is shared (live) counts: a copy from before
  // sharing started must not look the same as the shared one, or saving it would stop the sharing for everyone.
  const hashOf = p => {
    const s = canon({ ...p, rev: undefined, id: undefined });
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < s.length; i++) { const ch = s.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (h2 >>> 0).toString(36) + (h1 >>> 0).toString(36);
  };
  // has this tab changed the song since its base? (at: when the account copy was saved, for songs with no base)
  const changedHere = (p, at, b) => b ? hashOf(p) !== b.h : edited(p.id) > at;

  async function writeRow(c, p) {
    const rev = newRev(), json = JSON.stringify(p), data = JSON.parse(json), h = hashOf(data);
    const r = await c.from('songs').upsert({ id: p.id, name: p.name, data: { ...data, rev }, updated_at: new Date().toISOString() });
    if (!r.error) setBase(p.id, rev, h, json);
    return r;
  }
  // Before saving the open song: 'push' saves it; 'skip' means the account already has exactly this. If the account
  // has a newer copy from another computer, that opens instead ('stop'); if both were changed, this browser's is
  // kept as a separate song first.
  async function upToDate(c, p) {
    if (p.live) return 'push'; // a song made together merges changes as they happen
    const { data: row, error } = await c.from('songs').select('updated_at,rev:data->>rev').eq('id', p.id).maybeSingle();
    if (error || !row) return 'push';
    const b = await getBase(p.id), h = hashOf(p);
    if (b && b.rev === (row.rev || null)) return b.h === h ? 'skip' : 'push';
    const online = await cloudGet(p.id), oh = hashOf(online.p);
    if (oh === h) { setBase(p.id, online.rev, h, JSON.stringify(online.p)); return 'skip'; }
    if (b && oh === b.h) return 'push'; // only saved again elsewhere, with nothing new in it
    const mine = changedHere(p, online.at, b);
    if (mine && !b) return 'push'; // changed here after the account copy was saved
    return catchUp(c, p, online, b, mine);
  }

  // The account has a newer version of the open song. Unchanged here: it comes in. Changed in both places: the
  // changes made here go on top of it ('push' then saves the result). Only for a song this browser has no earlier
  // copy of to compare with is this browser's version kept as a song of its own.
  async function catchUp(c, p, online, b, mine) {
    const P = L.patch, oh = hashOf(online.p), was = JSON.stringify(p.video || null);
    let next = online.p, how = 'theirs';
    if (mine && b && b.json) {
      next = JSON.parse(JSON.stringify(online.p));
      const d = P.diff(P.snap(JSON.parse(b.json)), P.snap(p));
      if (d) P.apply(next, d[0]);
      how = 'both';
    } else if (mine || !b) { await keepCopy(c, p); how = 'copy'; }
    if (L.project !== p) return 'stop'; // another song was opened meanwhile
    await getAudio(next);
    const newVideo = JSON.stringify(next.video || null) !== was;
    if (newVideo) await L.video.restore(next);
    if (L.project !== p) return 'stop';
    setBase(p.id, online.rev, oh, JSON.stringify(online.p));
    // changed in place, like a change from someone working on the song with you: playback and the view carry on
    const d = P.diff(P.snap(p), P.snap(next));
    if (d) L.applyRemote(d[0]);
    // shared or not: the account's say, unless it lost the mark and this copy still has it
    const live = online.p.live || (how === 'both' ? p.live : undefined), liveChanged = (live || null) !== (p.live || null);
    if (live) p.live = live; else delete p.live;
    if (newVideo || liveChanged) L.emit('load');
    L.toast(how === 'both' ? `"${p.name}" was also changed on another computer or tab. Both sets of changes are in it now`
      : how === 'copy' ? `"${p.name}" is different in your account from the copy on this computer. The account's version is open now; the one from this computer is kept as "${p.name} (this computer)" in My songs`
      : `Brought in the changes to "${p.name}" saved from your other computer`, how === 'copy' ? 9000 : 5000);
    return how === 'both' ? 'push' : 'stop';
  }

  // While a song is open, look in the account every half minute (and on coming back to the tab) for changes saved
  // from another computer or tab, so they come in before anything is changed here.
  async function check() {
    if (!user || busy || dirty || !L.project || L.project.live || document.hidden || L.savePending()) return;
    busy = true;
    try { if (await upToDate(await client(), L.project) === 'push') dirty = true; } catch { /* offline: try later */ }
    busy = false; status();
    if (dirty) sync();
  }
  setInterval(check, 30000);
  addEventListener('focus', () => setTimeout(check, 300));
  addEventListener('online', () => { if (dirty || failed) { failed = false; sync(); } else check(); });

  // keeps this browser's copy of a song as a song of its own, here and in the account
  async function keepCopy(c, p) {
    const copy = { ...JSON.parse(JSON.stringify(p)), id: L.songId(), name: p.name + ' (this computer)' };
    delete copy.live;
    try { await L.idbPut('songs', copy.id, { id: copy.id, name: copy.name, at: Date.now(), json: JSON.stringify(copy) }); } catch { /* no IndexedDB */ }
    try { await writeRow(c, copy); } catch { /* it is safe in this browser */ }
    return copy;
  }

  const wavBlob = b => new Blob([L.wav(b)], { type: 'audio/wav' });
  const upKey = () => 'lathe.up.' + user.id;
  const uploaded = () => { try { return new Set(JSON.parse(localStorage.getItem(upKey())) || []); } catch { return new Set(); } };
  const markUp = id => { const up = uploaded(); up.add(id); try { localStorage.setItem(upKey(), JSON.stringify([...up])); } catch { /* storage full */ } };

  // Recorded audio and video live in the folder of whoever recorded or added them. For a song made together
  // that can be anyone in it, so look in the likely folders first and then in everyone's.
  const folks = new Map();
  async function people(songId, fresh) {
    const k = folks.get(songId);
    if (k && !fresh && Date.now() - k.at < 30000) return k.ids;
    const c = await client(), ids = [];
    try {
      const { data: s } = await c.from('songs').select('owner').eq('id', songId).maybeSingle();
      if (s) ids.push(s.owner);
      const { data: m } = await c.from('song_members').select('user_id').eq('song_id', songId);
      for (const r of m || []) ids.push(r.user_id);
    } catch { /* tables from before working together */ }
    folks.set(songId, { at: Date.now(), ids });
    return ids;
  }
  async function fetchFile(file, songId, first = []) {
    if (!user) return null;
    const c = await client(), tried = new Set();
    for (const who of [...first, user.id, ...(songId ? await people(songId) : [])]) {
      if (!who || tried.has(who)) continue;
      tried.add(who);
      try { const r = await c.storage.from('audio').download(`${who}/${file}`); if (r.data) return r.data; } catch { /* not there */ }
    }
    return null;
  }
  // Fills in recorded audio the song needs: from this browser if it is here, otherwise from the account.
  async function getAudio(p, first) {
    let missing = [...L.usedBuffers(p)].filter(b => !L.buffers.has(b));
    if (!missing.length) return true;
    await L.loadBuffers(new Set(missing));
    missing = missing.filter(b => !L.buffers.has(b));
    for (const b of missing) {
      const blob = await fetchFile(b + '.wav', p.id, first);
      if (!blob) continue;
      L.addBuffer(await E.decode(await blob.arrayBuffer()), b);
      if (user) markUp(b); // it is already in someone's folder: no need for a second copy
    }
    return missing.every(b => L.buffers.has(b));
  }

  // Saves the open song to the account.
  async function sync() {
    clearTimeout(timer);
    if (!user || busy || !dirty || !L.project) return;
    // like the list in this browser, an empty song is not worth keeping yet
    if (!L.project.tracks.some(t => t.clips.length) && !L.project.video && !L.project.live) { dirty = false; return status(); }
    busy = true; dirty = false; status();
    try {
      const c = await client(), p = L.project;
      // recorded audio first, so the song never points at audio that is not there yet
      const up = uploaded();
      for (const id of L.usedBuffers(p)) {
        if (up.has(id) || !L.buffers.get(id)) continue;
        const { error } = await c.storage.from('audio').upload(`${user.id}/${id}.wav`, wavBlob(L.buffers.get(id)), { contentType: 'audio/wav', upsert: false });
        if (error && !/exist|duplicate/i.test(error.message)) throw error;
        up.add(id);
        try { localStorage.setItem(upKey(), JSON.stringify([...up])); } catch { /* storage full */ }
      }
      if (p.video && !p.video.key) p.video.key = L.uid();
      const go = await upToDate(c, p);
      if (go === 'stop') { busy = false; failed = false; return status(); }
      let { error } = go === 'skip' ? {} : await writeRow(c, p);
      // someone else's song with the same id (opened from their project file, or a song you were taken out of):
      // save this as a new song
      if (error && (error.code === '42501' || /row-level security/i.test(error.message))) {
        if (p.live) { delete p.live; L.toast('You are no longer in this shared song, so your copy is now a song of your own', 8000); }
        p.id = L.songId(); L.commit(); L.emit('auth', user);
        ({ error } = await writeRow(c, p));
      }
      if (error) throw error;
      await upVideo(c, p, up);
      failed = false;
    } catch (err) {
      failed = true; dirty = true;
      clearTimeout(timer); timer = setTimeout(sync, 30000);
    }
    busy = false; status();
    if (dirty && !failed) sync();
  }

  // The song's video goes up once (after the song itself, which is quick). The free plan takes files up to 50 MB,
  // so a bigger video is shrunk into a smaller copy for the account; this browser keeps the original.
  // Videos share the per-person folders of the audio bucket.
  const MAXV = 48e6, tooBig = new Set();
  async function upVideo(c, p, up) {
    const v = p.video, f = L.video.file();
    if (!v || !f || !v.key) return;
    const k = 'video-' + v.key;
    if (up.has(k) || tooBig.has(k)) return;
    let blob = f;
    if (f.size > MAXV) {
      L.toast('Making a smaller copy of the video to keep in your account…', 0);
      try { blob = await shrink(f, v.dur); } catch { blob = null; }
      L.toast('');
    }
    let error = !blob || blob.size > 50e6 ? { message: 'too large' } : (await c.storage.from('audio').upload(`${user.id}/${k}`, blob, { contentType: blob.type || 'video/mp4', upsert: false })).error;
    if (error && /exist|duplicate/i.test(error.message)) error = null;
    if (error && /large|size|exceed|413/i.test(error.message + (error.statusCode || ''))) {
      tooBig.add(k);
      return L.toast('This video is too long to keep in your account, so it stays in this browser only. The music is saved online as normal', 8000);
    }
    if (error) throw error;
    up.add(k);
    try { localStorage.setItem(upKey(), JSON.stringify([...up])); } catch { /* storage full */ }
  }
  async function shrink(f, dur) {
    const M = await L.exporter.lib();
    const input = new M.Input({ source: new M.BlobSource(f), formats: M.ALL_FORMATS });
    const output = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new M.BufferTarget() });
    const vt = await input.getPrimaryVideoTrack(), wide = vt && vt.displayWidth > 1280;
    const bitrate = Math.max(250e3, Math.floor(MAXV * 8 * 0.85 / Math.max(1, dur)) - 128e3);
    const conv = await M.Conversion.init({ input, output, video: { codec: 'avc', bitrate, forceTranscode: true, ...(wide ? { width: 1280 } : {}) }, audio: { codec: 'aac', bitrate: 96e3 } });
    if (!conv.isValid) throw new Error('cannot convert');
    conv.onProgress = pr => L.toast(`Making a smaller copy of the video to keep in your account… ${Math.round(pr * 100)}%`, 0);
    await conv.execute();
    return new Blob([output.target.buffer], { type: 'video/mp4' });
  }
  const fetchVideo = (key, songId) => fetchFile('video-' + key, songId || (L.project && L.project.id));

  async function cloudList() {
    if (!user) return [];
    const c = await client();
    let { data, error } = await c.from('songs').select('id,name,updated_at,owner,share_code,owner_name,bpm:data->bpm,vid:data->video->name').order('updated_at', { ascending: false });
    if (error) ({ data, error } = await c.from('songs').select('id,name,updated_at,owner').order('updated_at', { ascending: false }));
    if (error) throw error;
    return data.map(r => ({ id: r.id, name: r.name, at: Date.parse(r.updated_at), theirs: r.owner !== user.id ? r.owner_name || 'someone' : null, shared: !!r.share_code, bpm: r.bpm || null, video: !!r.vid }));
  }
  async function cloudGet(id) {
    const c = await client();
    const { data, error } = await c.from('songs').select('data,updated_at').eq('id', id).single();
    if (error) throw error;
    const p = data.data, rev = p.rev || null;
    p.id = id; delete p.rev;
    return { p, rev, at: Date.parse(data.updated_at) };
  }

  // ---------- My songs: a page of its own, with the account beside the songs ----------
  const dlg = document.createElement('dialog');
  dlg.id = 'songs';
  dlg.className = 'page';
  document.body.append(dlg);
  let rows = [], note = '', q = '', sortBy = 'recent';
  const when = t => { const d = new Date(t), now = new Date(); return d.toDateString() === now.toDateString() ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString([], { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' }); };

  function renderAcct() {
    const box = dlg.querySelector('.sg-acct'); if (!box) return;
    if (!enabled) {
      box.innerHTML = `<p>Songs are kept in this browser. To open them on another computer, use <b>File, Save project file</b> and take the file with you.</p>`;
    } else if (user) {
      box.innerHTML = `<p>Signed in as <b>${esc(user.email)}</b>. The open song saves to your account as you work.</p>
        <div class="sg-btns"><button data-a="out">Sign out</button><button data-a="outclear" title="For shared computers: removes songs that are safely in your account from this browser">Sign out and clear this browser</button></div>`;
    } else {
      box.innerHTML = `<p>${mode === 'up' ? 'Make an account to keep songs online and open them on any computer. Only your email address is stored.' : 'Sign in to keep songs online and open them on any computer.'}</p>
        <form class="sg-form"><input type="email" name="email" placeholder="Email address" autocomplete="email" required><input type="password" name="pw" placeholder="Password (6 or more characters)" autocomplete="${mode === 'up' ? 'new-password' : 'current-password'}" minlength="6" required>
        <button class="strong">${mode === 'up' ? 'Create account' : 'Sign in'}</button></form>
        <p class="sg-msg">${esc(msg)}</p>
        <button class="sg-switch" data-a="mode">${mode === 'up' ? 'Already have an account? Sign in' : 'New here? Create an account'}</button>`;
    }
  }
  async function refresh() {
    let local = [], online = [];
    try { local = await L.songs.list(); } catch { /* no IndexedDB */ }
    try { online = await cloudList(); note = ''; } catch { note = user ? 'Could not reach your account just now; showing songs in this browser.' : ''; }
    const map = new Map();
    for (const r of local) {
      let info = {}; try { const p = JSON.parse(r.json); info = { bpm: p.bpm, tracks: p.tracks.length, video: !!p.video, len: L.b2s(Math.max(0, ...p.tracks.flatMap(t => t.clips.map(c => c.start + c.len))), p) }; } catch { /* damaged entry */ }
      map.set(r.id, { id: r.id, name: r.name, at: r.at, here: true, ...info });
    }
    for (const r of online) { const m = map.get(r.id); if (m) { Object.assign(m, { cloud: true, theirs: r.theirs, shared: r.shared }); m.at = Math.max(m.at, r.at); } else map.set(r.id, { ...r, cloud: true }); }
    rows = [...map.values()].sort((a, b) => b.at - a.at);
    draw();
  }
  const mins = s => s >= 60 ? Math.floor(s / 60) + ' min ' + Math.round(s % 60) + ' s' : Math.round(s) + ' s';
  function draw() {
    const n = rows.length, online = rows.filter(r => r.cloud).length, shared = rows.filter(r => r.shared || r.theirs).length;
    dlg.innerHTML = `<div class="sg-head"><h2>My songs</h2><button class="ib" data-a="close" title="Back to the song (Esc)" aria-label="Close">×</button></div>
      <div class="sg-page">
        <aside class="sg-side">
          <h3>Account</h3>
          <div class="sg-acct"></div>
          <p class="sg-stats">${n} song${n === 1 ? '' : 's'}${user ? ` / ${online} in your account` : ''}${shared ? ` / ${shared} shared` : ''}</p>
          <section class="sg-release">
            <h3>Put your music out</h3>
            <p>Export the open song, then upload the file:</p>
            <div class="sg-btns"><button data-a="mp3">${L.icon('down')}MP3 for sharing</button><button data-a="wav">${L.icon('down')}WAV, full quality</button></div>
            <ul>
              <li><b>SoundCloud</b>: free; <a href="https://soundcloud.com/upload" target="_blank" rel="noopener">upload the file there</a>. SoundCloud shows who plays it.</li>
              <li><b>Spotify, Apple Music and the rest</b> only take songs through a distributor such as <a href="https://www.routenote.com" target="_blank" rel="noopener">RouteNote</a>, <a href="https://www.amuse.io" target="_blank" rel="noopener">Amuse</a> or <a href="https://distrokid.com" target="_blank" rel="noopener">DistroKid</a>, which also show your play counts. Most need an adult to sign up.</li>
            </ul>
            <p class="sg-fine">Lathe cannot post to these services or show their numbers itself: they only allow that for apps they have approved, which run servers of their own.</p>
          </section>
        </aside>
        <section class="sg-main">
          <div class="sg-tools">
            <button data-a="new" class="strong">${L.icon('plus')}New song</button><button data-a="file">${L.icon('open')}Open a project file…</button>
            <input class="sg-q" type="search" placeholder="Find a song" value="${esc(q)}" aria-label="Find a song">
            <select class="sg-sort" aria-label="Order"><option value="recent"${sortBy === 'recent' ? ' selected' : ''}>Latest first</option><option value="name"${sortBy === 'name' ? ' selected' : ''}>By name</option></select>
          </div>
          ${note ? `<p class="sg-msg">${note}</p>` : ''}
          <div class="sg-list"></div>
        </section>
      </div>`;
    drawList();
    renderAcct();
  }
  function drawList() {
    const cur = L.project.id, box = dlg.querySelector('.sg-list'); if (!box) return;
    const list = rows.filter(r => !q || (r.name || '').toLowerCase().includes(q.toLowerCase()))
      .sort(sortBy === 'name' ? (a, b) => (a.name || '').localeCompare(b.name || '', undefined, { numeric: true }) : (a, b) => b.at - a.at);
    box.innerHTML = list.length ? list.map(r => `
        <div class="sg-row${r.id === cur ? ' cur' : ''}" data-id="${esc(r.id)}">
          <button class="sg-name" data-a="open" title="${r.id === cur ? 'This song is open' : 'Open it'}"><b>${esc(r.name || 'Untitled')}</b><small>${r.id === cur ? 'Open now' : when(r.at)}</small></button>
          <span class="sg-where">${[r.theirs ? 'Shared by ' + esc(r.theirs) : r.shared ? 'Shared' : r.cloud && r.here ? 'Browser + account' : r.cloud ? 'Account' : 'This browser', r.bpm ? r.bpm + ' BPM' : '', r.len ? mins(r.len) : '', r.tracks ? r.tracks + ' track' + (r.tracks > 1 ? 's' : '') : '', r.video ? 'video' : ''].filter(Boolean).join(' / ')}</span>
          <span class="sg-acts">
            ${user && !r.cloud && r.id !== cur ? '<button data-a="upload" class="ib" title="Save this song to your account" aria-label="Save to account">' + L.icon('cloud') + '</button>' : ''}
            <button data-a="rename" class="ib" title="Rename" aria-label="Rename">${L.icon('pen')}</button>
            <button data-a="dup" class="ib" title="Make a copy to try something out" aria-label="Duplicate">${L.icon('dup')}</button>
            <button data-a="del" class="ib" title="${r.id === cur ? 'Open another song first to ' + (r.theirs ? 'leave' : 'delete') + ' this one' : r.theirs ? 'Leave this shared song' : 'Delete'}" aria-label="${r.theirs ? 'Leave' : 'Delete'}"${r.id === cur ? ' disabled' : ''}>${L.icon('trash')}</button>
          </span>
        </div>`).join('') : `<p class="sg-none">${rows.length ? 'No song is called that.' : 'No songs yet.'}</p>`;
  }
  dlg.addEventListener('input', e => { if (e.target.classList.contains('sg-q')) { q = e.target.value; drawList(); } });
  dlg.addEventListener('change', e => { if (e.target.classList.contains('sg-sort')) { sortBy = e.target.value; drawList(); } });

  // Opens a song: the copy in this browser, unless the account's was saved from somewhere else since this browser
  // last caught up with it, and this browser has not changed the song in the meantime.
  async function openSong(id, force) {
    if (id === L.project.id && !force) return dlg.close();
    try {
      L.toast('Opening…', 0);
      let p = null, online = null, kept = null, merged = false;
      try { const r = await L.idbGet('songs', id); if (r) p = JSON.parse(r.json); } catch { /* not in this browser */ }
      if (user) try { online = await cloudGet(id); } catch (err) { if (!p) throw err; }
      if (online) {
        const b = await getBase(id), J = JSON.stringify(online.p);
        if (p && b && b.rev === online.rev) { /* the account has not moved on: this browser's copy is the newest */ }
        else if (!p || !changedHere(p, online.at, b)) {
          // nothing changed here since this browser last caught up: the account's copy is at least as new
          // (no base yet and the two differ: nothing says which is newer, so keep this browser's as well)
          if (p && !b && hashOf(p) !== hashOf(online.p)) { await keepCopy(await client(), p); kept = p.name; }
          p = online.p;
          setBase(id, online.rev, hashOf(online.p), J);
        } else if (b && b.json) {
          // changed here and in the account: this browser's changes go on top of the account's version
          const P = L.patch, d = P.diff(P.snap(JSON.parse(b.json)), P.snap(p)), next = JSON.parse(J);
          if (d) P.apply(next, d[0]);
          if (!next.live && p.live) next.live = p.live;
          setBase(id, online.rev, hashOf(online.p), J);
          p = next; merged = true;
        }
      }
      if (!p) throw new Error('it is not in this browser or your account');
      if (!await getAudio(p) && user) L.toast('Some recorded audio for this song could not be found yet', 6000);
      E.stop();
      await L.video.restore(p);
      L.setProject(p);
      if (merged) { dirty = true; sync(); }
      dlg.close();
      L.toast(kept ? `Opened "${p.name}" from your account. The different copy that was on this computer is kept as "${kept} (this computer)" in My songs` : 'Opened ' + p.name, kept ? 9000 : 3500);
    } catch (err) { L.toast('Could not open that song: ' + (err.message || err), 6000); }
  }
  // starts a fresh song; the one open now is already kept in the list
  async function newSong(empty) {
    E.stop();
    const p = L.newProject();
    if (empty) p.tracks = [];
    await L.video.restore(p);
    L.setProject(p);
  }

  dlg.addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, email = f.email.value.trim(), password = f.pw.value;
    msg = mode === 'up' ? 'Creating your account…' : 'Signing in…'; renderAcct();
    try {
      const c = await client();
      const { data, error } = mode === 'up' ? await c.auth.signUp({ email, password }) : await c.auth.signInWithPassword({ email, password });
      if (error) throw error;
      msg = mode === 'up' && !data.session ? 'Nearly there: open the email we just sent and press its link, then sign in here.' : '';
      if (data.session) { mode = 'in'; refresh(); }
      else renderAcct();
    } catch (err) {
      msg = /invalid login/i.test(err.message) ? 'That email and password do not match. Check them, or create an account.' : /already registered/i.test(err.message) ? 'There is already an account with that email; sign in instead.' : 'Could not do that: ' + err.message;
      renderAcct();
    }
  });
  dlg.addEventListener('click', async e => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    const a = b.dataset.a, id = b.closest('[data-id]')?.dataset.id, row = rows.find(r => r.id === id);
    if (a === 'close') dlg.close();
    else if (a === 'mode') { mode = mode === 'up' ? 'in' : 'up'; msg = ''; renderAcct(); }
    else if (a === 'new') { await newSong(); dlg.close(); L.toast('New song started. Your other songs are in File, My songs'); }
    else if (a === 'file') { dlg.close(); $('#f-open').click(); }
    else if (a === 'open') openSong(id);
    else if (a === 'mp3' || a === 'wav') { dlg.close(); L.exporter.open('audio', a === 'mp3' ? 'mp3-320' : 'wav16'); }
    else if (a === 'dup') {
      let p = id === L.project.id ? JSON.parse(JSON.stringify(L.project)) : row.here ? await L.songs.get(id) : (await cloudGet(id)).p;
      p = { ...p, id: L.songId(), name: (p.name || 'Untitled') + ' copy' }; delete p.live;
      try { await L.idbPut('songs', p.id, { id: p.id, name: p.name, at: Date.now(), json: JSON.stringify(p) }); } catch { /* no IndexedDB */ }
      if (user) try { await writeRow(await client(), p); } catch { /* it is in this browser */ }
      L.toast(`Made "${p.name}"`); refresh();
    }
    else if (a === 'out' || a === 'outclear') {
      if (a === 'outclear') {
        if (!await L.ask('Remove the songs that are saved in your account from this browser, then sign out? They stay in your account.', 'Sign out and clear')) return;
        await sync();
        for (const r of rows) if (r.cloud) await L.songs.del(r.id).catch(() => {});
        await newSong();
      }
      await (await client()).auth.signOut();
      user = null; refresh(); status();
    } else if (a === 'upload') {
      const p = await L.songs.get(id);
      const { error } = await writeRow(await client(), p);
      L.toast(error ? 'Could not save it to your account: ' + error.message : `"${p.name}" saved to your account`, 5000);
      refresh();
    } else if (a === 'rename') {
      const name = await L.askText('New name', row.name, 'Rename'); if (!name) return;
      if (id === L.project.id) { L.project.name = name; L.commit(); }
      else {
        if (row.here) { const p = await L.songs.get(id); p.name = name; await L.idbPut('songs', id, { id, name, at: Date.now(), json: JSON.stringify(p) }); }
        if (row.cloud) { const c = await client(), { data } = await c.from('songs').select('data').eq('id', id).single(); if (data) await c.from('songs').update({ name, data: { ...data.data, name, rev: newRev() } }).eq('id', id); }
      }
      refresh();
    } else if (a === 'del') {
      if (row.theirs) {
        if (!await L.ask(`Leave "${esc(row.name)}"? It goes from your list, and you need a new invite to get back in.`, 'Leave', 'Stay')) return;
        await (await client()).from('song_members').delete().eq('song_id', id).eq('user_id', user.id);
        await L.songs.del(id).catch(() => {});
        return refresh();
      }
      if (!await L.ask(`Delete "${esc(row.name)}"${row.cloud ? ' from this browser and your account' : ''}?${row.shared ? ' Everyone you shared it with loses it too.' : ''} This cannot be undone.`, 'Delete', 'Keep it')) return;
      if (row.here) await L.songs.del(id).catch(() => {});
      if (row.cloud) await (await client()).from('songs').delete().eq('id', id);
      refresh();
    }
  });

  function open() { refresh(); dlg.showModal(); }
  $('#b-songs').onclick = open;
  $('#b-acct').onclick = open;
  $('#b-new').onclick = async () => { await newSong(); L.toast('New song started. The last one is kept in File, My songs', 5000); };

  // leaving with a change not yet written down: let the browser ask
  addEventListener('beforeunload', e => { if (L.savePending() || (user && (dirty || busy))) { e.preventDefault(); e.returnValue = ''; } });
  document.addEventListener('visibilitychange', () => { if (document.hidden && user && dirty) sync(); else if (!document.hidden) setTimeout(check, 300); });

  // saves the open song to the account now, even if it is still empty (to share it)
  async function saveNow() {
    if (!user) return false;
    while (busy) await new Promise(r => setTimeout(r, 200));
    clearTimeout(timer); dirty = true; busy = true; status();
    try {
      const c = await client(), p = L.project;
      const { error } = await writeRow(c, p);
      if (error) throw error;
      busy = false; dirty = true; await sync();
      return !failed;
    } catch { busy = false; failed = true; status(); return false; }
  }

  // A song's video comes from the account when this browser does not have it. On start-up the song opens before
  // sign-in is known, so look again once it is.
  const videoBack = async () => {
    const p = L.project;
    if (!user || !p || !p.video || L.video.file()) return;
    await L.video.restore(p);
    if (p === L.project && L.video.file()) L.emit('change');
  };
  L.on('auth', videoBack);
  L.on('load', () => setTimeout(videoBack, 0));

  status();
  return { open, newSong, openSong, people, fetchVideo, getAudio, client, saveNow, ready, enabled, user: () => user, msg: m => { msg = m; mode = 'in'; } };
})();
