# Instagram automation

## Saturday market story
- `.github/workflows/instagram-story.yml` runs Friday at 3 PM New York (Alon, 2026-11-06; the 24-hour story stays up through Saturday's markets) and posts a 1080×1920 story
  ("Find us at the market") listing the coming Saturday's markets from the operations sheet Plan tab
  (read through `/api/schedule`, same data as the homepage). No markets planned → nothing is posted.
- Design: `story.html` has 7 looks — poster, polaroid, editorial, pop, chalk, collage, brand (Alon, 2026-11-06: not generic,
  vary the style every time). `story.mjs` rotates the look, the photo (site photos in `public/img/`) and the headline by week
  number, so consecutive weeks never match and a preview matches what posts. Long lineups shrink to fit (`window.fit`).
  Preview another look: `node story.mjs render --style chalk` (or `--variant 1`); `SCHEDULE_FILE=x.json` renders from a saved schedule.
  Town line: `town` from `data/markets.json`, or `storyTown` when set (Midtown → "North Hills, Raleigh").
- **Video story with music (Alon, 2026-11-06)**: the job runs `story.mjs render --video` → a 12 s MP4 (30 fps, photo slowly zooms,
  headline, then each market, then the website line come in one by one; `window.animate`/`window.seek` in story.html drive it frame
  by frame) with a track from `music/` (rotates by week; `--music file.mp3` to pick), plus the still JPEG. Both are committed to
  `public/ig/` so Cloudflare serves `https://www.hummusyall.com/ig/story-<date>.mp4`, then `story.mjs post --video` posts it
  (container `media_type=STORIES`, `video_url`) and records it in `state.json`. Instagram's own music can't be added via the API, so
  the music is baked into the video. The API can't delete a story either.
- Text size: Alon wants times/towns easy to read — keep the market list and hours large when changing a look.
- Manual run: GitHub → Actions → "Instagram Saturday story (posted Friday 3 PM)" → Run workflow → `preview` (files only, download
  from the run) or `post` (posts now; tick `again` to post even if a story already went out for that Saturday).

## Meta setup (done 2026-10-16)
- Meta developer app "Hummus Yall Posting" (app ID 1124727760515281, business portfolio hummusyall), use case
  "Manage messaging & content on Instagram". Owned by Alon's Facebook login (alonmantel@gmail.com).
- Token: Facebook-login route (no Instagram password needed). Graph API Explorer with pages_show_list, business_management,
  instagram_basic, instagram_content_publish, pages_read_engagement → extended in the Access Token Debugger → Page token
  for "Hummus y'all" (Page ID 325009424037078), which never expires. Stored as GitHub secret `IG_ACCESS_TOKEN`.
- Instagram account @hummusyall, IG user ID 17841467835833598 (`IG_USER_ID` in the workflow).
- If the token stops working (password change, app access removed in Facebook → Business integrations), repeat the token steps.
- Limits: stories can't have link/location/poll stickers through the API, and no Instagram music.

## Reels (from 2026-10-16)
Flow: Alon drops raw videos/photos in Drive **Hummus Y'all Instagram / IG inbox** (oakfoods1 Drive, folder ID
1WcRWVSW9_bKAS4Npqf63nHcsPrqgVVVx, shared "anyone with the link" so GitHub can download). A scheduled Claude task
(Tue & Thu morning) turns new material into a reel, sends Alon a preview + caption, and posts only after he says "post".
1. **Fetch**: list the inbox with the Drive connector, leave out any file listed in `inbox-skip.json` (Alon said not to use them; if only those remain, stop quietly), write `inbox-request.json` ({batch, files:[{id,name}]}) and push →
   `.github/workflows/instagram-inbox.yml` downloads, shrinks (photos ≤2048 px JPG, videos 1080p H.264) into branch
   `ig-inbox` under `inbox/<batch>/`. Read with `git fetch origin ig-inbox && git archive origin/ig-inbox inbox/<batch> | tar -x`.
2. **Edit**: write an edit list and run `python3 integrations/instagram/reel.py edit.json out.mp4` (needs ffmpeg, Pillow,
   fonttools+brotli). 15–25 s, 8–10 shots of 2–2.5 s, short brand-style text per shot, end card "Order online for Sunday
   delivery or pickup · hummusyall.com". Look at a contact sheet / sample frames before sending. Photos get slow zoom;
   pick `focus` so faces/bowls stay in frame. Skip AI-generated images and tiny/blurry photos. Don't invent claims
   (menu facts only from data/menu.json; every bowl has "tangy tahini sauce").
   **Look (Alon, 2026-10-16): don't always use the brand colors.** Set `"style"` per reel and vary it between reels
   (pop / bold / script / editorial / brand), mixing in a different style on 1–2 shots (e.g. a bold hook). Logo stays on the end card.
   **Effects style (2026-10-17, Alon asked for "more effects")**: `reel_fx.py edit.json out.mp4` — beat-synced hard cuts
   (`bpm`, `musicStart`, shot length in `beats`), zoom punch / white flash / whip blur / RGB glitch entrances, slow-mo or
   fast `speed`, 3-strip `split` screen, kinetic word-by-word Anton text with a yellow `hl` word, a spinning round
   `sticker` over a blurred shot, warm colour grade + grain, animated gradient end card. Alternate it with `reel.py` looks.
   Don't put `[skip ci]` in commits that should start a GitHub job (inbox/music requests, approved reels).
3. **Audio rule (Alon)**: if a clip has Alon clearly talking, keep that clip's sound (`keepAudio`) and no music;
   otherwise use a track from `music/` (Pixabay, not Content ID registered), alternating tracks between reels.
   New tracks: add to `music-request.json` and push (`instagram-music.yml` downloads them). Instagram's own music
   can't be added after posting.
4. **Preview**: send the MP4 + proposed caption (+ hashtags) to Alon and wait for "post" or changes.
5. **Post**: copy the MP4 to `public/ig/reels/<id>.mp4` (keep < 20 MB), write `reels/<id>.json`
   ({id, video, caption, music, status:"approved"}) + `reels/<id>.edit.json`, push → `instagram-reel.yml` posts it
   (media_type REELS, share_to_feed) and writes back status posted + permalink, or failed + error. Check the JSON after ~3 min.
   To post later instead: status "scheduled" + "postAt" (ISO time with -04:00/-05:00); the reel job (every 30 min, often started late by GitHub) picks it up up to 45 min early and waits, so it posts at that exact time.
6. **Tidy**: move the used files from IG inbox to **IG used** (folder 1VMM-cvZKoDrxp26oFmh5Qwd-ggGYpoyt) with the Drive connector.
First reel posted 2026-10-16: https://www.instagram.com/reel/Dek66CdDj_B/ (photos batch 2026-10-16-b).
Video stories (with music) and tags: a `reels/<id>.json` with `"type": "story"` posts the MP4 as a story (no caption);
`"tags": ["handle"]` tags accounts (Instagram accepted @thebazaarus on a story, 2026-10-17). Location stickers aren't possible via the API.
Image feed posts (2026-11-04): a `reels/<id>.json` with `"type": "image"`, `"image": "public/ig/posts/<id>.jpg"` (JPEG, 1080×1350 or 1080×1080) and a `caption` posts a single-image feed post through the same job.
Collab: `"collaborators": ["handle"]` (reels only, max 3) sends Collab invites; once accepted the reel shows on their profile and in their followers' feeds.
Cover: `"thumbOffset": 2000` (milliseconds, reels only) picks the frame Instagram uses as the cover; without it the first frame is used, which is black on reels that fade in.
Alon's rule (2026-10-19): only invite a market as collaborator when the reel actually shows his booth at that market; no blanket market tags.

Talking reels with subtitles (2026-10-24): when Alon talks to camera, run the clip through `instagram-transcribe.yml`
(edit `transcribe-request.json` {batch, files}; it writes `<clip>.words.json` with word timings next to the clip in ig-inbox;
the cloud workspace can't download Whisper models itself). Then `reel_talk.py edit.json out.mp4`: his own sound (cleaned,
loudness -14 LUFS), pauses cut out, punch-in zooms on jump cuts, B-roll cutaways from other clips while he keeps talking,
word-by-word captions with the spoken word highlighted, hook line on top, end card. Use `fix` for transcript slips
(Whisper hears "bowls" as "balls" and "schug" as "suhg").
