# Drop Lab

A local-first, 2D drop-and-merge simulator built with TypeScript, Vite, Canvas, Matter.js, and Remotion. Physics, sound generation, and video rendering run on your device. Sprites and audio are not uploaded; see the Remotion licensing/telemetry note below.

## Run

Requires Node.js 22.18+.

```sh
npm install
npm run dev
```

Open the localhost URL printed by Vite.

```sh
npm test        # Configuration, physics, recording, merge effects, and sound tests
npm run build  # Type checking and production build
npm run preview
```

## Controls

- **Pause / Resume** or **Space**: pause or resume both physics and automatic drops.
- **Drop one**: add an item now when the neck has room and the simulation is running.
- **Reset flask** or **R**: clear the flask and statistics without changing settings.
- **World**: configure the drop interval (0.25-5 seconds), spawned level, gravity, weight multiplier per level (1-3x, default 1.7x), separate item/wall bounciness, background, wall color, and collision-circle guides. Merge visuals support ring + particles, ring only, confetti, or none, with configurable duration, intensity, and item-matched/custom color.
- **Jitter bounce directions** (World): optional, off by default. Randomizes wall/item rebounds and gently nudges settled items in the lower flask to keep heavy levels moving. It applies live without resetting the flask and is saved in browser settings and setup exports.
- **Items**: configure 2-10 ordered levels, names, images, circle radii (10-60 world pixels), and sprite scale (1-2.5). Item edits clear the flask so existing bodies cannot use stale definitions.
- **Sounds**: independently configure entry, wall impact, non-merging item impact, merge, and blocked-flask sounds. Choose built-in synthesized effects, silence, or uploaded audio. Each accepted cue stops the previous cue in its own category, including delayed notes and bass tails; different categories can still play together. **Merge priority**: lower-level merge cues are ignored (not queued) while a higher-level merge is playing. Equal-level cues can replace each other; a higher-level cue immediately replaces a lower-level cue, even within the usual cooldown. Priority lasts through the entire sound, including slowed uploads and bass tails, and also protects higher-level uploads waiting to decode. Other categories have no level priority. These rules apply to synthesized sounds, uploads, previews, and exported audio. Rapid equal-level/non-merge events retain their existing per-category cooldowns; ignored events do not interrupt playback or delay later cues. Sound is off initially and requires a browser interaction to start. **Merge lo-fi depth** controls level-dependent pitch reduction, slower playback/envelopes, low-pass filtering, bass emphasis, and a sub-bass layer. Preview any evolved level. This applies to built-in and uploaded merge cues.
- **Save video**: record the current simulation, render it with Remotion, then download the video. See the workflow below.
- **Import / Export** allows you to exchange setup JSON with embedded images and audio. Import also accepts pasted projects and ZIPs with separate media files. Settings persist locally and storage failures are shown explicitly. The live simulation is kept in memory.

## ChatGPT and other chat assistants

Give your assistant the [project format](public/llms.txt) and ask for your scene as a Drop Lab project. An assistant that can return downloadable files can package the manifest, sprites, and sounds together in a ZIP. A text-only assistant can return JSON for you to paste.

1. Open **Import** in the toolbar, **Import from chat** in Automation, or add `?project=1` to the app URL.
2. Choose the ZIP or JSON file, or paste JSON. For references to individual filenames, select the matching media files together. HTTPS media links require opt-in and direct, cross-origin-enabled responses.
3. Choose **Apply setup** to load the project, or **Apply, record & render** to start a fresh take and render it automatically. Keep the tab active during capture and use **Download video** when it finishes.

On the hosted app, assistants can read the same guide at [llms.txt](https://i-am-jyotirmaya.github.io/drop-lab/llms.txt). The project and render run in your browser with no account, backend, MCP server, or AI API key.

### Automating the browser directly

ChatGPT Work's cloud browser and other browser-controlling assistants can also operate the controls or use the live command panel. Open **Automation** above the flask or use `?agent=1`. Opening the panel displays the command guide, state, file controls, and downloads.

The cloud browser has its **own** flask, settings, files, and storage. It does not inherit your local browser's uploads or active run. Supply files through the browser's supported upload workflow or take over the browser if necessary. Setup JSON transfers settings/assets; captured-run JSON transfers the actual take. Read [OpenAI's cloud browser guidance](https://help.openai.com/en/articles/20001280-using-cloud-browser-in-chatgpt) for account availability, permissions, and restrictions.

### Commands

Submit one JSON object at a time. Start with:

```json
{"op":"get_capabilities"}
```

Read `get_state` for the current `revision`. Every mutation requires a unique `id` and that value as `expectedRevision`:

```json
{
  "op": "update_config",
  "id": "configure-1",
  "expectedRevision": 0,
  "patch": {
    "interval": 750,
    "bounceJitter": true,
    "weightMultiplier": 2,
    "video": {"duration": 10, "aspectRatio": "9:16"}
  }
}
```

Use the returned revision for subsequent mutations, rather than assuming it is still zero. Settings patches preserve omitted fields and are validated against the same rules as the manual controls.

| Operation | Additional fields / behavior |
| --- | --- |
| `get_capabilities` | Read command guide, limits, and browser feature indicators |
| `get_state` | Optional `includeItems: true` for up to 160 item poses |
| `get_config` | Current settings with asset references instead of large embedded media; use partial patches, not the metadata response as a full setup |
| `get_assets` | Built-in/current image, uploaded audio, and sound-preset IDs, plus valid targets |
| `get_job_status` | Optional `jobId`; latest capture/render jobs only |
| `update_config` | `patch`; item-definition changes additionally require `confirmReset: true` |
| `select_asset` | `assetId`, `target` (`level:<id>` or `sound:<action>`); image changes require reset acknowledgment |
| `set_running` | `running: true` or `false`, not a toggle |
| `drop_one` | Requires a running simulation and room at the neck |
| `reset` | Clears the live flask, not settings or the captured take |
| `start_recording` | Uses current `video.duration`; replaces the previous take |
| `stop_recording` | Requires at least 0.5 seconds of captured simulation time |
| `render_video` | Starts a render job; submission is **not** completion |
| `cancel_render` | Requests cancellation; poll the job until `cancelled` |
| `prepare_download` | `kind: "video"` or `"run"`; then click the corresponding Download link |

`dropLevel`, item levels, and `highestLevelIndex` are zero-based. Asset targets use stable level IDs instead.

The last 50 accepted mutation IDs are remembered **in the current page session**. Retrying an identical request returns its original result without repeating it; changing its arguments requires a new ID. Refreshing the page starts a new session and clears this history. If a command failed because it was too early or the settings changed, read state and submit a new request. Status reads are not mutations.

Errors such as `STALE_REVISION`, `RESET_REQUIRED`, `BUSY`, `PAUSED`, `NECK_BLOCKED`, and `NOT_READY` are explicit. Live commands are limited to 256 KiB. Use **Import from chat** for project JSON or a ZIP and the captured-run controls for recordings.

### Recording, downloads, and fallback

1. Apply settings, then submit `start_recording` with a fresh ID/current revision.
2. Leave the Drop Lab tab active in the agent's browser. Inspect `get_job_status`; paused simulation and hidden-page waiting are reported explicitly.
3. When capture is `completed`, submit `render_video`.
4. Inspect the render job until it is `completed`, `failed`, or `cancelled`. Then use **Download video** if available.
5. If the browser blocks media encoding, choose **Prepare captured-run download**, then **Download captured run**. Open Drop Lab in a supported normal browser, choose **Import captured run** in Save video or Automation, and render it there.

Captured runs use the versioned `drop-lab-run` JSON format and include frozen configuration/assets, timestamps, body poses, statistics, and sound/effect events. Limits: 100 MiB per file, 0.5-60 seconds, 60 FPS capture, 160 items per frame, and 200,000 events. Invalid files do not replace the current take. Imported takes render their original scene/sounds with the current output dimensions/overlays; importing does not alter the live flask or setup. Unlike setup JSON, this preserves the exact motion rather than rerunning random physics.

API presence does not prove codec permission. Failed exports never silently remove audio or switch formats. Takes and download links remain browser-local and in memory; download them before refresh. Cloud-browser downloads may require the assistant's supported file-return flow or user takeover to retrieve. Blob URLs are not public URLs and cannot be fetched from another browser.

### Static hosting and starter prompt

Run `npm run build` and publish `dist` to an HTTPS static host. Root hosting needs no application server. For subdirectory hosting, build with the host's base path, for example `npm run build -- --base=/dropsim/`, and use the matching hosted URL. Retain the generated lazy-loaded chunks; do not copy just the HTML file.

Suggested prompt:

> Open `<hosted-url>?agent=1`. Read the command guide and current state. Enable bounce jitter, use a 0.75-second drop interval and 2x weight multiplier, and capture 10 seconds. Keep the Drop Lab tab active while recording. Export a clean portrait video, and report the highest level and merge count. If encoding fails, download the captured run for rendering in my normal browser. Inspect each command response and use the latest configuration revision.

Browser-agent access, file transfer, and media codecs vary by provider and account. Local browser tests are not proof of compatibility with ChatGPT's cloud browser. Test the actual hosted site in the target account; do not disable safeguards to bypass access or codec restrictions.

## Physics and artwork

The open-neck round-bottom flask uses overlapping static wall segments. Circular bodies run at a fixed 120 Hz with bounded velocity to reduce tunneling. Contacting equal-level items are consumed exactly once and replaced by the next level. The new body inherits average linear/angular velocity and is moved inward if its larger radius would intersect the flask. Maximum-level items remain separate.

Mass is `2 * weightMultiplier^level` with a zero-based level, independent of a custom image's radius. **Weight multiplier per level** defaults to 1.7x (70% heavier per level); 1x makes every level equally heavy, and 3x triples the weight per level. Changes update existing items immediately without clearing the flask and apply to future drops and merges. The multiplier is saved locally and in setup JSON.

Rebound damping remains `1 / (1 + 0.24 * level)`, independent of the weight multiplier. A wall contact uses wall bounciness multiplied by the item's damping; item contacts use item bounciness multiplied by the geometric mean of the two damping factors. Matter's documented pre-solver chaining hook applies these contact coefficients instead of its usual maximum-restitution rule. Mass alone does not change restitution or gravitational acceleration; the explicit damping makes higher levels bounce less, even when their weights are equal. Wall bounciness can be zero.

With bounce jitter enabled, non-merging impacts receive a random angular offset after collision resolution, keeping the resolved speed and directing rebounds away from the contact. Slow or sleeping items touching the lower pile receive small upward/inward kicks, with a randomized 0.6-1.1 second cooldown per item. This deliberately adds a little energy: changing directions alone cannot wake settled objects. Pausing freezes jitter too, and turning it off restores normal settling. Matching levels still merge on contact; jitter varies the motion rather than changing merge rules or guaranteeing slower evolution. Video capture records the actual jittered motion rather than re-randomizing it during export.

Dropping waits when the neck is obstructed (or the safety limit of 160 bodies is reached); physics continues, and drops resume when space becomes available. Fast configured intervals can therefore be delayed by an item still passing through the neck. No catch-up burst happens after pausing or returning to an inactive tab.

Sprites retain their original aspect ratio. Their shortest dimension is at least the physics diameter, so the collision circle never extends outside the image rectangle. Transparent pixels are not used to calculate a silhouette: crop transparent padding or increase sprite scale, using **Peek at the physics** to align your artwork. Default fruit art covers its collision circle. Custom images may extend beyond walls visually; only the circles collide. Images are rendered as static sprites.

Images: PNG, JPEG, WebP, GIF, or SVG up to 2 MB each. Audio: browser-decodable MP3, WAV, OGG, WebM, MP4/AAC, FLAC, or M4A up to 2 MB and 10 seconds. The combined configuration, including export formatting, is limited to 15 MB so every export can be imported again. Browser storage quotas vary; export a copy when using larger assets.

## Save a simulation as video

1. Open **Save video**. Choose a recording duration of 1-60 seconds. The default is 15 seconds, 720 x 1280 portrait, 30 FPS, high-quality MP4, with action audio and **all overlays off**.
2. Click **Start recording**. It captures the actual current flask, not a new randomized replay. Reset first if you want an empty-flask opening. Manual drops are included. Setup changes and resets are locked during capture; pauses and inactive-tab time do not advance the recording.
3. Capture finishes automatically, or reopen **Save video** and choose **Stop recording** after at least half a second.
4. Adjust **Flask zoom**, framing, and overlays, then click **Render video**. The zoom runs from the original wide view to a tight fit with a small margin around the flask. The live simulation pauses during encoding and resumes its previous state afterwards. Rendering can be cancelled without losing the take.
5. Click **Download video**. The recording and rendered download remain in memory until replaced or the page is refreshed; they are not part of the settings JSON.

Ratios: 9:16, 16:9, 1:1, 4:3, 3:4, or custom even dimensions from 240-1920 pixels. Presets offer 720p/1080p short-edge resolution. Output supports 30 or 60 FPS and MP4 (H.264/AAC) or WebM (VP8/Opus). The flask is fitted without cropping or stretching.

Optional overlays: branding, statistics, evolution chain, drop-zone label/arrow, flask measurements, empty-flask captions, dotted background, and physics outlines. Buttons, settings panels, and dialogs never enter the composition. The preview shows the selected framing and overlays.

Capture stores 60 FPS body poses plus timestamped action events, not screen images. The shared canvas renderer draws both live simulation and Remotion frames, with deterministic time-based merge effects. The shared Web Audio sound design mixes an offline WAV soundtrack, including custom sounds and level-dependent merge processing, which Remotion muxes into the output. Video audio is independent of the live mute switch; the captured master volume still applies. Scene and sound settings are frozen with the take, while video framing/overlays can be changed afterwards.

Use an up-to-date Chrome or Edge browser on localhost or HTTPS with WebCodecs enabled. Codec support varies by browser/platform and policy. Embedded VS Code browsers may prohibit audio codecs or video playback even if capability checks initially succeed. These errors are shown explicitly; no silent codec/audio fallback is performed. For sound-enabled exports, open the app URL in a normal supported browser before recording. A muted export may still work in an embedded browser. A browser unable to preview an exported file can still offer it for download.

### Remotion licensing and telemetry

Remotion packages are pinned to the same version and loaded only when rendering video. The browser renderer sends licensing telemetry (origin, render success/failure, and development/production classification); video contents and uploaded assets are not sent. Eligibility for Remotion's free license is **not** assumed. Review [Remotion's license](https://www.remotion.dev/docs/license) and [telemetry documentation](https://www.remotion.dev/docs/telemetry) before commercial distribution. No license key is embedded in this app.

Older version-1 setup files are migrated with defaults for video/effects/lo-fi settings, bounce jitter off, a 1.7x weight multiplier, and their previous bounce value as wall bounciness.

## Project layout

- [Configuration](src/config.ts): defaults, generated SVG artwork, strict import validation, and sprite sizing.
- [Physics](src/physics.ts): flask geometry, circle bodies, drops, merges, and simulation events.
- [Audio](src/audio.ts): synthesized presets and uploaded sound playback with impact throttling.
- [Renderer](src/renderer.ts): high-DPI canvas drawing, image loading, and merge particles.
- [Interface](src/main.ts): responsive controls, file uploads, local persistence, and keyboard shortcuts.
- [Styles](src/style.css): responsive layout and reduced-motion support.
- [Recording](src/recording.ts): immutable run capture, frame-rate mapping, and validated portable takes.
- [Automation](src/agent.ts): typed command validation, configuration patches, revisions, and bounded request deduplication.
- [Project import](src/project.ts) resolves manifest assets and validates portable chat projects.
- [Video](src/video.tsx): client-side Remotion composition, codec checks, and video export.
- [Merge visuals](src/effects.ts): deterministic configurable effect geometry.
- [Sound design](src/sound-design.ts): shared live/offline synthesis, varispeed, filtering, and WAV output.
