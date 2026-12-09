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
- **Import / Export**: portable versioned JSON, including embedded images and audio. Settings also persist in browser local storage; storage failures are shown explicitly. The live simulation is not saved.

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
4. Adjust framing and overlays, then click **Render video**. The live simulation pauses during encoding and resumes its previous state afterwards. Rendering can be cancelled without losing the take.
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
- [Recording](src/recording.ts): immutable run capture and frame-rate mapping.
- [Video](src/video.tsx): client-side Remotion composition, codec checks, and video export.
- [Merge visuals](src/effects.ts): deterministic configurable effect geometry.
- [Sound design](src/sound-design.ts): shared live/offline synthesis, varispeed, filtering, and WAV output.
