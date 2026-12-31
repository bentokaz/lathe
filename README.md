# Lathe

A music studio (DAW) that runs in the browser: write, record, mix and score to video. Nothing to install and no build step.

**Open it:** https://bentokaz.github.io/lathe/

Made by bentokaz as a school project.

![The Lathe timeline with the demo song, a filter automation line and the piano roll](docs/readme-main.png)

## What it does

- **Timeline** with synth, drum and audio tracks. Snap to bars, beats, 1/8 down to 1/64, triplets, or nothing, and zoom in far enough to place things by the millisecond. Clips can be moved, trimmed, split, copied and looped by dragging their corner. Select several with Shift-click, by dragging a box across empty space, or with Ctrl+A, then move, copy or delete them together. Tracks can be duplicated.
- **Piano roll** with chord stamping, hover-a-note-to-make-a-chord, arpeggiate, quantize, humanize (small random nudges to timing and loudness, so parts sound played) and velocity.
- **On-screen keyboard** with chord pads and an arpeggiator. The computer keyboard and MIDI keyboards play it too.
- **More than 200 sounds**: modelled guitars and ukulele, built-in synths, real choirs recorded on Mellotron tape, a nyckelharpa (the Swedish keyed fiddle, made from real violin recordings), eight orchestral instruments recorded at several playing strengths (VSCO 2), recorded drum kits (with cowbell) and drum machines, a hard distorted kit, and the 128 General MIDI instruments, which download the first time they are used.
- **Sound effects, loops and fills**: risers, a reverse cymbal, impacts, sub drops, a downlifter, whooshes and vinyl crackle, made to fit the song's tempo, plus drum loops (rock, house, boom bap, trap, breakbeat, bossa nova and more) and fills. One click puts them at the playhead; build-ups end there, so they lead into the drop.
- **Find any sound effect**: searches Freesound and Wikimedia Commons (through [Openverse](https://openverse.org)) and the [BBC Sound Effects](https://sound-effects.bbcrewind.co.uk) archive from inside the Sounds page. Hear a sound with one click and add it with another (or drag it onto a track). Each sound shows its licence, a "No credit needed" switch shows only sounds that are free for anything, and **Credits for this song** lists who to credit. Openverse allows 200 searches a day per network, so searches are remembered for a week; BBC sounds are for personal, school and research use.
- **Styles** for 39 kinds of music, most popular first. A style sets the key, tempo and instruments and marks the notes and chords that fit. The play button gives an 8-bar preview, and **Write backing** writes chords, bass and drums that come out differently every time. **New variation** gives another take; the melody is up to you.
- **Make an instrument from your voice**: record yourself singing or playing one note (or a few at different heights) and Lathe trims it, measures its pitch, tunes it, loops its steady middle so held notes keep going, and plays the nearest recorded note on every key. In the track panel, or Make your own instrument on the Sounds page.
- **Contour, the smart mix** (its own tab in the bottom panel): shapes every note the way a player would: higher notes a little louder, strong beats leaning in, phrases building to their peak, the tune singing over the chord, plus pan (with orchestra seating), tone, loose human timing, and phrasing (legato and swells on bowed, blown and sung parts). Song checks point out parts outside an instrument's range, wind lines with no place to breathe, two instruments on the same line and mismatched reverbs, and One room puts every track in the same room. The tab shows the notes over a landscape whose peaks are the loudest notes; while it is open you hear the result and see it in the clips before applying, and can compare with the original (A/B). Nothing is kept until you apply it; works on a clip, a track, every track, or just the looped section. It sits on top of the track volume and your automation, and every change can be dragged (or right-clicked away) in the Editor lane under the notes.
- **Export for a game** (File menu): one folder with the mix (48 kHz, 24-bit WAV), a stem per track (same length, all from bar 1), a MIDI file with one track per instrument named like the stems, a Notes.txt (tempo, key, sounds, effects, where it plays, loop bars) and the project file. Chrome and Edge write the folder straight to disk; other browsers download a ZIP.
- **Song key**: the Key box next to the tempo sets the key of the whole song. Its notes are marked on the keyboard and in the editor, the chord pads and styles follow it, and changing it can move the notes already written into the new key.
- **Mixer** with EQ, distortion (warm, hard clip, fuzz or bitcrush), muffle, compressor, sidechain, chorus, delay and reverb on every track, plus mute and solo. Sidechain turns a track down each time the kick (or any track you pick) plays.
- **Automation** for volume, pan, muffle, pitch bend, reverb and echo, drawn as a line on each track. A MIDI keyboard's pitch wheel bends the selected track too.
- **Recording** of notes from the keyboard, or audio from a microphone.
- **Hum to notes**: press **Hum** on the Keys tab and hum or sing a tune while the song plays. It becomes notes on the track, on the beat and in the song's key; blips, wobbly "uhh"s, breaths and stray squeaks are left out.
- **Sampler**: any sound (a file, or a recording in the song) played up and down the keyboard. Lathe finds the note it was recorded on; it can play while a key is held, loop, or play through every time.
- **Tempo changes**: right-click the ruler to change the tempo from that point on. Playback, export, video and MIDI all follow.
- **Import**:
  - audio: WAV, AIFF, MP3, AAC/M4A, FLAC, OGG and Opus;
  - MIDI;
  - video: MP4, MOV, WebM, MKV and more;
  - Lathe project files.
- **Export**:
  - audio: WAV, AIFF, MP3, AAC and Opus;
  - MIDI;
  - the video with your music: MP4, MOV, WebM or MKV.

  Exports render faster than real time.
- **Video scoring**: add a film and Lathe finds the cuts between shots by itself; clips, the playhead and the loop snap to them (and to your own markers) as you drag. Drop markers on the moments to hit, watch it full screen with the music, and export the film with the music.
- **My songs**: a page with every song (search, sort, duplicate, rename) and the account, kept in the browser and, with an optional account, online to open anywhere (videos included). Changes made on two computers or in two tabs are combined, never lost, and an open song picks up changes from elsewhere by itself. A share link gives a friend their own copy.
- **Work together**: **Share** makes an invite link. Everyone who opens it and signs in works on the same song at the same time: each change shows up for the others as it happens, recorded audio included. Coloured initials show who is here, everyone's pointer moves on the timeline and in the editor, and an outline marks the track and clip each person has picked. Undo only takes back your own changes. The owner can take people out or stop sharing, and anyone who leaves keeps a copy as a song of their own.
- **Feedback** from the button in the top bar, without signing in to anything, with pictures or files attached (paste a screenshot straight in).
- **Tutorial**: 16 steps (gear menu, or the start screen).
- **14 colour themes** (gear menu).

![The Styles tab](docs/readme-styles.png)

## How to use it

1. Open the site. The start screen offers a blank song, a style, the tutorial or the demo song.
2. Press **Space** to play and pause. Double-click an empty part of a track to make a clip, then draw notes in the editor below.
3. Pick sounds in the **Sounds** tab, and a kind of music in the **Styles** tab.
4. Balance the tracks in the **Mixer**.
5. **File, Export** saves the song as audio, MIDI or video.

The gear menu lists every keyboard shortcut.

## Run it on your own computer

Start the small server and open http://localhost:5173:

```
node serve.js
```

On Windows, `Start Lathe.bat` does both.

## Switching on accounts (optional)

Without accounts, Lathe keeps songs in the browser, and **File, Save project file** makes a file you can carry. Accounts let you sign in on any computer and find your songs there. They use [Supabase](https://supabase.com), which has a free plan.

1. Make a free Supabase account and a **New project**. Any name works; pick the region closest to you.
2. Open **SQL Editor**, paste the script below, and press **Run**. It creates the song table and the audio storage, and sets rules so each person can only see and change their own songs.
3. Under **Authentication, Sign In / Providers, Email**, turn **Confirm email** off. Classmates can then sign in straight away. The free plan only sends a few emails an hour, which runs out quickly with a whole class signing up.
4. In **Project Settings**, find the **Project URL** and the **anon public** key (newer projects call it the **publishable** key; never use the secret or service_role key), and copy both into [`js/config.js`](js/config.js). This key is designed to be public.
5. Commit and push. Sign-in then appears under the person button and **File, My songs**.

Supabase pauses free projects that go quiet for a week. [A small GitHub job](.github/workflows/keep-supabase-awake.yml) makes one tiny request every other day to keep it awake. GitHub switches such jobs off after 60 days without a change to the repository; turn it back on in the **Actions** tab.

If you switched accounts on before working together was added, run just the part of the script from `-- Working together` down. Working together also uses Supabase Realtime, which is on by default.

```sql
create table public.songs (
  id text primary key,
  owner uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null default 'Untitled',
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.songs enable row level security;
create policy "Own songs only" on public.songs for all to authenticated
  using (owner = auth.uid()) with check (owner = auth.uid());

insert into storage.buckets (id, name, public) values ('audio', 'audio', false) on conflict do nothing;
create policy "Own audio only" on storage.objects for all to authenticated
  using (bucket_id = 'audio' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'audio' and (storage.foldername(name))[1] = auth.uid()::text);

-- Feedback: anyone can send it, only the project owner reads it (Table Editor, feedback)
create table public.feedback (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  kind text not null check (kind in ('bug', 'idea', 'other')),
  message text not null check (char_length(message) between 1 and 5000),
  contact text check (char_length(contact) <= 200),
  details text check (char_length(details) <= 4000)
);
alter table public.feedback enable row level security;
create policy "Anyone can send feedback" on public.feedback for insert to anon, authenticated with check (true);
grant insert on public.feedback to anon, authenticated;
-- Files attached to feedback: anyone can add one (up to 10 MB; pictures, video, sound, PDF, text), only the owner opens them (Storage, feedback)
alter table public.feedback add column if not exists files text[];
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('feedback', 'feedback', false, 10485760, array['image/*', 'video/*', 'audio/*', 'application/pdf', 'application/json', 'text/plain'])
on conflict (id) do nothing;
create policy "Anyone can attach files to feedback" on storage.objects for insert to anon, authenticated with check (bucket_id = 'feedback');

-- Working together: the owner of a song makes an invite link; whoever opens it and signs in joins the song
alter table public.songs add column if not exists share_code text;
alter table public.songs add column if not exists owner_name text;
create table if not exists public.song_members (
  song_id text not null references public.songs on delete cascade,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  email text,
  joined_at timestamptz not null default now(),
  primary key (song_id, user_id)
);
alter table public.song_members enable row level security;

-- is the person signed in the owner of song s, or in it?
create or replace function public.in_song(s text) returns boolean language sql stable security definer set search_path = '' as $
  select exists (select 1 from public.songs where id = s and owner = auth.uid())
      or exists (select 1 from public.song_members where song_id = s and user_id = auth.uid())
$;
-- does the person signed in share a song with the person whose id is other?
create or replace function public.works_with(other text) returns boolean language sql stable security definer set search_path = '' as $
  select exists (select 1 from public.songs s
    where (s.owner = auth.uid() or exists (select 1 from public.song_members m where m.song_id = s.id and m.user_id = auth.uid()))
      and (s.owner::text = other or exists (select 1 from public.song_members m where m.song_id = s.id and m.user_id::text = other)))
$;
create or replace function public.join_song(s text, code text) returns text language plpgsql security definer set search_path = '' as $
declare n text;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select name into n from public.songs where id = s and share_code is not null and share_code = code;
  if n is null then raise exception 'This invite link no longer works'; end if;
  insert into public.song_members (song_id, user_id, email) values (s, auth.uid(), auth.jwt() ->> 'email') on conflict do nothing;
  return n;
end $;
revoke execute on function public.join_song(text, text) from public, anon;
grant execute on function public.join_song(text, text) to authenticated;

-- only the owner can change who the song belongs to or its invite link
create or replace function public.guard_song() returns trigger language plpgsql set search_path = '' as $
begin
  if old.owner is distinct from auth.uid() and auth.uid() is not null
     and (new.owner is distinct from old.owner or new.share_code is distinct from old.share_code or new.owner_name is distinct from old.owner_name) then
    raise exception 'Only the owner can change how a song is shared';
  end if;
  return new;
end $;
create trigger guard_song before update on public.songs for each row execute function public.guard_song();

create policy "Members open shared songs" on public.songs for select to authenticated using (public.in_song(id));
create policy "Members change shared songs" on public.songs for update to authenticated using (public.in_song(id)) with check (public.in_song(id));
create policy "See who is in your songs" on public.song_members for select to authenticated using (public.in_song(song_id));
create policy "Leave, or remove people from your song" on public.song_members for delete to authenticated
  using (user_id = auth.uid() or exists (select 1 from public.songs where id = song_id and owner = auth.uid()));
grant select, delete on public.song_members to authenticated;
create policy "Audio of people you make songs with" on storage.objects for select to authenticated
  using (bucket_id = 'audio' and public.works_with((storage.foldername(name))[1]));
```

An account stores only an email address, a password (handled by Supabase, never seen by Lathe) and the songs.

A song's video goes into the account too. The free plan takes files up to 50 MB, so a bigger video is shrunk to a smaller copy for the account; the computer it was added on keeps the original. Feedback sent from the app appears in **Table Editor, feedback**; files attached to it are in **Storage, feedback**, in the folders its `files` column names.

## Credits

**Sampled instruments.** These are the General MIDI soundfonts from [midi-js-soundfonts](https://github.com/gleitz/midi-js-soundfonts) by Benjamin Gleitzman:

| Set | Soundfont | Licence |
| --- | --- | --- |
| A | MusyngKite | CC BY-SA 3.0 |
| B | FatBoy | CC BY-SA 3.0 |
| C | FluidR3 GM | CC BY 3.0 |

The orchestra recordings in `samples/vsco` are from [VSCO 2 Community Edition](https://github.com/sgossner/VSCO-2-CE) by Versilian Studios (CC0, public domain), tuned, trimmed, levelled and compressed for the web.

The recorded choirs are Mellotron and Chamberlin tapes from the [Mellotron archive](https://archive.org/details/mellotron-archive-cd-rom-nki-wav.-7z), streamed from [smpldsnds/archiveorg-mellotron](https://github.com/smpldsnds/archiveorg-mellotron). The recorded drum kits (Standard, Tight, Low and slow, Bright, Roomy, and all but the kick of Hard and distorted) use the GM kit from the [Hydrogen](https://github.com/hydrogen-music/hydrogen) drum machine (GPL), streamed from [smpldsnds/hydrogen-drum-samples](https://github.com/smpldsnds/hydrogen-drum-samples). The guitars, ukulele, synths, drum machines and sound effects are generated in the browser, so they use no recordings.

**Libraries:**

- [Mediabunny](https://mediabunny.dev) (MPL 2.0) for video and audio files;
- [lamejs](https://github.com/zhuker/lamejs) (LGPL 3.0) for MP3;
- [supabase-js](https://github.com/supabase/supabase-js) (MIT) for accounts.

The same list is in the app under the gear menu, **About and credits**.
