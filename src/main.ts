import './style.css';
import { defaultConfig, fruitImage, MAX_ASSET_BYTES, MAX_CONFIG_BYTES, OVERLAY_KEYS, SOUND_ACTIONS, STORAGE_KEY, validateConfig, videoDimensions } from './config.ts';
import type { Config, SoundAction, SoundPreset } from './config.ts';
import { Simulation, STEP_MS } from './physics.ts';
import { loadImages, Renderer } from './renderer.ts';
import { SoundEngine } from './audio.ts';
import { RunRecorder } from './recording.ts';
import type { RecordedRun } from './recording.ts';

const icons: Record<string, string> = {
  flask: '<path d="M9 3h6m-5 0v6l-6 10a2 2 0 0 0 2 3h12a2 2 0 0 0 2-3L14 9V3M7 15h10"/><path d="M10 18h.01M14 19h.01"/>',
  pause: '<path d="M8 5v14M16 5v14" stroke-width="3"/>',
  play: '<path d="m8 5 11 7-11 7z"/>',
  drop: '<path d="M12 3C9 8 5 11 5 15a7 7 0 0 0 14 0c0-4-4-7-7-12Z"/><path d="M8 15a4 4 0 0 0 4 4"/>',
  reset: '<path d="M3 10a9 9 0 1 1 2 9M3 4v6h6"/>',
  down: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
  up: '<path d="M12 16V4m-5 5 5-5 5 5M4 16v5h16v-5"/>',
  sound: '<path d="m11 4-6 5H2v6h3l6 5zM15 8a6 6 0 0 1 0 8M18 4a11 11 0 0 1 0 16"/>',
  mute: '<path d="m11 4-6 5H2v6h3l6 5zM16 9l6 6m0-6-6 6"/>',
  tune: '<path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="3" fill="currentColor"/><circle cx="15" cy="17" r="3" fill="currentColor"/>',
  layers: '<path d="m12 3 10 6-10 6L2 9zM2 13l10 6 10-6M2 17l10 6 10-6"/>',
  arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7h.01"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  spark: '<path d="m12 2 3 7 7 3-7 3-3 7-3-7-7-3 7-3z"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7"/>',
  video: '<rect x="3" y="5" width="13" height="14" rx="2"/><path d="m16 10 5-3v10l-5-3z"/>',
};

function icon(name: string, className = '') {
  return `<svg class="icon ${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] ?? icons.spark}</svg>`;
}

function escape(value: string) {
  return value.replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!);
}

function element<T extends HTMLElement>(selector: string): T {
  const result = document.querySelector<T>(selector);
  if (!result) throw new Error(`Missing interface element: ${selector}`);
  return result;
}

const app = element<HTMLDivElement>('#app');
app.innerHTML = `
  <header class="topbar">
    <a class="brand" href="./" aria-label="Drop Lab home"><span class="brand-mark">${icon('flask')}</span><span>drop<span class="brand-light">lab</span><span class="brand-dot">.</span></span></a>
    <span class="header-note">a little physics. a lot of possibility.</span>
    <div class="header-actions">
      <button class="button primary" id="video" aria-label="Save simulation video">${icon('video')}<span>Save video</span></button>
      <button class="button subtle" id="import" aria-label="Import setup">${icon('up')}<span>Import</span></button>
      <button class="button outline" id="export">${icon('down')}<span>Export setup</span></button>
      <button class="icon-button" id="help" aria-label="How it works">${icon('info')}</button>
    </div>
  </header>
  <main>
    <section class="intro">
      <div><div class="eyebrow"><span></span> YOUR LITTLE PHYSICS PLAYGROUND</div><h1>Let good things <em>drop.</em></h1><p>Drop, bounce, and watch something new take shape.</p></div>
      <div class="intro-note">${icon('spark')} A small experiment in happy collisions</div>
    </section>
    <div class="workspace">
      <section class="playground" aria-label="Drop simulator">
        <div class="metrics">
          <div class="metric"><span class="metric-icon lilac">${icon('drop')}</span><div><span class="metric-label">IN THE FLASK</span><strong id="item-count">0</strong></div></div>
          <div class="metric"><span class="metric-icon peach">${icon('spark')}</span><div><span class="metric-label">HAPPY MERGES</span><strong id="merge-count">0</strong></div></div>
          <div class="metric"><span class="metric-icon mint">${icon('layers')}</span><div><span class="metric-label">EVOLUTION SCORE</span><strong id="score">0</strong></div></div>
        </div>
        <div class="arena" id="arena">
          <div class="arena-top"><span class="status-pill" id="status"><span class="status-dot"></span><span id="status-text">Live simulation</span></span><span class="arena-caption">THE ROUND-BOTTOM COLLECTION</span></div>
          <canvas id="simulation" aria-label="Live physics simulation of circular fruit sprites dropping into a round-bottom flask. Matching items merge into the next level."></canvas>
          <div class="arena-bottom"><span class="canvas-caption">A little room to become something bigger.</span><span class="guide-label" id="guide-label" hidden>Physics outlines on</span></div>
        </div>
        <div class="transport">
          <div class="transport-main"><button class="button primary" id="pause">${icon('pause')}<span>Pause</span></button><button class="button outline" id="drop">${icon('plus')}<span>Drop one</span></button><button class="icon-button" id="reset" aria-label="Reset flask" title="Reset flask (R)">${icon('reset')}</button></div>
          <div class="transport-end"><span class="keyboard-hint"><kbd>space</kbd> to pause</span><span class="separator"></span><button class="icon-button" id="mute" aria-label="Enable sound" title="Enable sound">${icon('mute')}</button></div>
        </div>
        <section class="evolution" aria-label="Evolution chain"><div class="section-heading"><h2>The evolution chain</h2><span>Two of a kind. One level up.</span></div><div class="chain" id="chain"></div></section>
      </section>
      <aside class="settings" aria-label="Simulator settings">
        <div class="settings-heading"><div><span class="eyebrow small">THE CONTROL ROOM</span><h2>Make it yours<span>.</span></h2></div><span class="settings-symbol">${icon('tune')}</span></div>
        <div class="tabs" role="tablist" aria-label="Settings category">
          <button role="tab" id="tab-world" aria-selected="true" aria-controls="panel" data-tab="world">${icon('tune')}World</button>
          <button role="tab" id="tab-items" aria-selected="false" aria-controls="panel" tabindex="-1" data-tab="items">${icon('layers')}Items</button>
          <button role="tab" id="tab-sounds" aria-selected="false" aria-controls="panel" tabindex="-1" data-tab="sounds">${icon('sound')}Sounds</button>
        </div>
        <div id="panel" class="panel" role="tabpanel" aria-labelledby="tab-world"></div>
        <div class="settings-footer" id="save-status">${icon('check')} Settings stay in this browser</div>
      </aside>
    </div>
    <footer class="page-footer"><span>MADE FOR THE JOY OF WATCHING THINGS HAPPEN.</span><span>Real physics. Endless possibilities. ${icon('spark')}</span></footer>
  </main>
  <div id="notice" class="notice" role="status" hidden><span id="notice-text"></span><button class="icon-button" id="dismiss" aria-label="Dismiss notification">${icon('close')}</button></div>
  <input type="file" id="config-file" accept="application/json,.json" hidden />
  <dialog id="video-dialog" aria-labelledby="video-title"></dialog>
  <dialog id="help-dialog"><div class="dialog-heading"><span class="brand-mark">${icon('flask')}</span><h2>A little guide to Drop Lab</h2></div><p>Items fall automatically into the flask. Two touching items of the same level merge into the next one. The final level stays in the flask. Higher levels bounce less; their weight increase is configurable.</p><p>Use <strong>World</strong> to set the pace, gravity, weight multiplier per level, separate wall/item bounciness, colors, and merge visuals. Use <strong>Items</strong> to build your own evolution chain with image uploads. Use <strong>Sounds</strong> for separate drop, wall, item, merge, and full-flask effects. Merge lo-fi depth makes higher-level merge cues lower, slower, and bassier.</p><p>The physics shape is always a circle. Images keep their aspect ratio and are never smaller than that circle. Transparent padding in an uploaded image is part of its bounds; crop it or increase the sprite size to fit your artwork. Physics outlines help you check the fit.</p><p>Choose <strong>Save video</strong>, configure the aspect ratio, duration, audio, and optional overlays, then <strong>Start recording</strong>. After capture, render and download your video. Controls are never included; all overlays are off by default. Takes stay in memory until refresh, so download your finished video. Use a normal Chrome or Edge window if an embedded browser blocks media codecs.</p><p>Dropping waits when the neck is blocked; the physics keeps running. Changing item definitions clears the flask. Settings save locally; <strong>Export setup</strong> includes uploaded images and sounds, but not the current flask.</p><p class="dialog-tip"><kbd>space</kbd> pause / resume <span> &nbsp; </span><kbd>R</kbd> reset flask</p><form method="dialog"><button class="button primary">Got it. Let's drop.</button></form></dialog>
`;

let config = defaultConfig();
let activeTab: 'world' | 'items' | 'sounds' = 'world';
let noticeTimer: ReturnType<typeof setTimeout> | undefined;
let busy = false;
let saved = true;
let simulation: Simulation;
let renderer: Renderer;
let audio: SoundEngine;
let mergePreviewLevel = 1;
let recording: RunRecorder | undefined;
let recordedRun: RecordedRun | undefined;
let videoRender: AbortController | undefined;
let lastVideo: { url: string; name: string } | undefined;
let videoError = '';

function notify(message: string, error = false) {
  const notice = element('#notice');
  element('#notice-text').textContent = message;
  notice.classList.toggle('error', error);
  notice.setAttribute('role', error ? 'alert' : 'status');
  notice.hidden = false;
  clearTimeout(noticeTimer);
  if (!error) noticeTimer = setTimeout(() => { notice.hidden = true; }, 5000);
}

function report(error: unknown) {
  console.error(error);
  notify(error instanceof Error ? error.message : String(error), true);
}

function range(key: string, label: string, value: number, min: number, max: number, step: number, display: string, ends: [string, string]) {
  return `<div class="control-group"><div class="control-label"><label for="${key}">${label}</label><output id="${key}-output" for="${key}">${display}</output></div><input id="${key}" data-setting="${key}" type="range" min="${min}" max="${max}" step="${step}" value="${value}" /><div class="range-ends"><span>${ends[0]}</span><span>${ends[1]}</span></div></div>`;
}

function toggle(key: string, label: string, description: string, checked: boolean) {
  return `<label class="toggle-row"><span><strong>${label}</strong><small>${description}</small></span><input class="switch" type="checkbox" data-setting="${key}" ${checked ? 'checked' : ''} aria-label="${label}" /></label>`;
}

function renderPanel() {
  const panel = element('#panel');
  const openLevels = [...panel.querySelectorAll<HTMLDetailsElement>('details[open]')].map(details => details.dataset.levelCard);
  const focused = document.activeElement instanceof HTMLElement && panel.contains(document.activeElement) ? document.activeElement : undefined;
  const focusSelector = focused?.dataset.setting ? `[data-setting="${focused.dataset.setting}"]`
    : focused?.dataset.level !== undefined ? `[data-level="${focused.dataset.level}"][data-property="${focused.dataset.property}"]`
    : focused?.dataset.sound ? `[data-sound="${focused.dataset.sound}"]` : undefined;
  panel.setAttribute('aria-labelledby', `tab-${activeTab}`);
  if (activeTab === 'world') {
    panel.innerHTML = `
      <div class="panel-section-heading"><h3>Find your flow</h3><span>01 / WORLD</span></div>
      ${range('interval', 'Drop interval', config.interval, 250, 5000, 50, `${(config.interval / 1000).toFixed(2)} <small>s</small>`, ['A lively little rain', 'Slow & steady'])}
      <div class="next-drop"><img src="${escape(config.levels[config.dropLevel]!.image)}" alt="" /><div><span>UP NEXT</span><select id="drop-level" data-setting="dropLevel" aria-label="Item to drop">${config.levels.map((level, i) => `<option value="${i}" ${i === config.dropLevel ? 'selected' : ''}>${escape(level.name)}</option>`).join('')}</select></div><span class="auto-label"><span></span> AUTO</span></div>
      <div class="divider"></div>
      <div class="panel-section-heading"><h3>A matter of physics</h3>${icon('drop')}</div>
      ${range('gravity', 'Gravity', config.gravity, 0.2, 2, 0.1, `${config.gravity.toFixed(1)} <small>x</small>`, ['Floaty', 'Down to earth'])}
      ${range('bounce', 'Item bounciness', config.bounce, 0.05, 0.95, 0.05, `${Math.round(config.bounce * 100)}<small>%</small>`, ['Soft landing', 'A little spring'])}
      ${range('wallBounce', 'Wall bounciness', config.wallBounce, 0, 0.95, 0.05, `${Math.round(config.wallBounce * 100)}<small>%</small>`, ['No rebound', 'Springy walls'])}
      ${toggle('bounceJitter', 'Jitter bounce directions', 'Vary rebounds and gently stir settled items', config.bounceJitter)}
      ${range('weightMultiplier', 'Weight multiplier per level', config.weightMultiplier, 1, 3, 0.1, `${config.weightMultiplier.toFixed(1)} <small>x</small>`, ['Equal weight', '3x per level'])}
      <p class="panel-description">Each level weighs ${config.weightMultiplier.toFixed(1)}x as much as the previous one (1x means equal weight). Higher levels keep their softer rebound, independently of weight and sprite size.</p>
      <div class="divider"></div>
      <div class="panel-section-heading"><h3>Celebrate a merge</h3>${icon('spark')}</div>
      <label class="text-label">Visual effect<select class="setting-select" data-setting="effectStyle" aria-label="Merge visual effect">${(['burst', 'ring', 'confetti', 'none'] as const).map(style => `<option value="${style}" ${config.mergeEffect.style === style ? 'selected' : ''}>${{ burst: 'Ring + particles', ring: 'Expanding ring', confetti: 'Confetti', none: 'No effect' }[style]}</option>`).join('')}</select></label>
      ${range('effectDuration', 'Effect duration', config.mergeEffect.duration, 0.2, 2, 0.05, `${config.mergeEffect.duration.toFixed(2)} <small>s</small>`, ['Quick pop', 'Slow bloom'])}
      ${range('effectIntensity', 'Effect intensity', config.mergeEffect.intensity, 0.25, 2, 0.05, `${config.mergeEffect.intensity.toFixed(2)} <small>x</small>`, ['Subtle', 'Playful'])}
      ${toggle('effectMatch', 'Match the evolved item', 'Use its color for the merge effect', config.mergeEffect.matchLevelColor)}
      <label class="effect-color">Custom effect color<input type="color" data-setting="effectColor" value="${config.mergeEffect.color}" aria-label="Merge effect color" ${config.mergeEffect.matchLevelColor ? 'disabled' : ''}/></label>
      <div class="divider"></div>
      <div class="panel-section-heading"><h3>Set the scene</h3><span>YOUR PALETTE</span></div>
      <div class="color-controls"><label><span>Background</span><span class="color-field"><input type="color" data-setting="background" value="${config.background}" aria-label="Background color"/><span>${config.background.toUpperCase()}</span></span></label><label><span>Flask wall</span><span class="color-field"><input type="color" data-setting="wallColor" value="${config.wallColor}" aria-label="Flask wall color"/><span>${config.wallColor.toUpperCase()}</span></span></label></div>
      <div class="palettes"><span>A little inspiration</span><button data-palette="lilac" title="Lilac palette" aria-label="Use lilac palette"><i style="background:#f5f3fb"></i><i style="background:#9890b5"></i></button><button data-palette="sage" title="Sage palette" aria-label="Use sage palette"><i style="background:#eef5ef"></i><i style="background:#7e9a86"></i></button><button data-palette="peach" title="Peach palette" aria-label="Use peach palette"><i style="background:#fff3ed"></i><i style="background:#be9381"></i></button><button data-palette="night" title="Night palette" aria-label="Use night palette"><i style="background:#27283d"></i><i style="background:#aaa0d3"></i></button></div>
      <div class="divider"></div>
      ${toggle('guides', 'Peek at the physics', 'Show the circular collision shapes', config.guides)}
      <div class="panel-tip">${icon('info')} Changes happen live. Experiment a little.</div>`;
  } else if (activeTab === 'items') {
    panel.innerHTML = `
      <div class="panel-section-heading"><h3>A growing collection</h3><span>${config.levels.length} / 10 LEVELS</span></div>
      <p class="panel-description">Your sprites. Your evolution. Two matching items become the next level.</p>
      <div class="level-list">${config.levels.map((level, i) => `
        <details class="level-card" data-level-card="${i}">
          <summary><span class="level-thumb" style="background:${level.color}20"><img src="${escape(level.image)}" alt="" /></span><span class="level-title"><small>LEVEL ${String(i + 1).padStart(2, '0')}</small><strong>${escape(level.name)}</strong></span><span class="level-size">${level.radius}px</span>${icon('chevron')}</summary>
          <div class="level-edit">
            <label class="text-label">Name<input type="text" maxlength="30" data-level="${i}" data-property="name" value="${escape(level.name)}" aria-label="Level ${i + 1} name" /></label>
            <div class="level-numbers"><label class="text-label">Circle radius <span class="input-unit"><input type="number" min="10" max="60" step="1" data-level="${i}" data-property="radius" value="${level.radius}" aria-label="Level ${i + 1} radius"/><span>px</span></span></label><label class="text-label">Sprite size <span class="input-unit"><input type="number" min="1" max="2.5" step="0.1" data-level="${i}" data-property="spriteScale" value="${level.spriteScale}" aria-label="Level ${i + 1} sprite scale"/><span>x</span></span></label></div>
            <div class="level-actions"><label class="button outline file-button">${icon('up')} Replace image<input type="file" data-image="${i}" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" aria-label="Upload image for level ${i + 1}" /></label><button class="icon-button danger" data-remove="${i}" aria-label="Remove level ${i + 1}" ${config.levels.length <= 2 ? 'disabled' : ''}>${icon('trash')}</button></div>
          </div>
        </details>`).join('')}</div>
      <button class="button outline add-level" data-add-level ${config.levels.length >= 10 ? 'disabled' : ''}>${icon('plus')} Add a level</button>
      <div class="panel-tip">${icon('info')} Item edits start a fresh flask. Images keep their aspect ratio; their bounds always cover the physics circle. Crop transparent padding or increase sprite size to fit the artwork. Images: up to 2 MB.</div>`;
  } else {
    const labels: Record<SoundAction, [string, string]> = {
      drop: ['The entrance', 'When a new item drops in'],
      wall: ['A little bounce', 'When an item hits the flask'],
      touch: ['Hello, neighbor', 'When items bump without merging'],
      merge: ['Something new', 'When two items evolve'],
      full: ['Room to breathe', 'When the flask needs more space'],
    };
    panel.innerHTML = `
      <div class="panel-section-heading"><h3>Give it a soundtrack</h3><span>03 / SOUNDS</span></div>
      ${toggle('soundEnabled', 'Enable sound', 'A little audio makes a big difference', config.soundEnabled)}
      ${range('volume', 'Master volume', config.volume, 0, 1, 0.05, `${Math.round(config.volume * 100)}<small>%</small>`, ['A whisper', 'Loud & clear'])}
      ${range('mergeLofi', 'Merge lo-fi depth', config.mergeLofi, 0, 1, 0.05, `${Math.round(config.mergeLofi * 100)}<small>%</small>`, ['Original tone', 'Deep & mellow'])}
      <p class="panel-description">Higher-level merges are lower, slower, and bassier. Applies to built-in sounds and your uploads, including video audio.</p>
      <label class="text-label">Preview merge level<select class="setting-select" data-preview-level aria-label="Preview merge level">${config.levels.slice(1).map((level, i) => `<option value="${i + 1}" ${i + 1 === Math.min(mergePreviewLevel, config.levels.length - 1) ? 'selected' : ''}>Level ${i + 2}: ${escape(level.name)}</option>`).join('')}</select></label>
      <div class="divider"></div>
      <div class="sound-list">${SOUND_ACTIONS.map(action => {
        const sound = config.sounds[action];
        return `<div class="sound-row"><div class="sound-title"><strong>${labels[action][0]}</strong><small>${labels[action][1]}</small></div><div class="sound-controls"><select data-sound="${action}" aria-label="${action} sound"><option value="soft" ${sound.preset === 'soft' ? 'selected' : ''}>Soft bubble</option><option value="bright" ${sound.preset === 'bright' ? 'selected' : ''}>Bright chime</option><option value="wood" ${sound.preset === 'wood' ? 'selected' : ''}>Wooden tap</option><option value="none" ${sound.preset === 'none' ? 'selected' : ''}>No sound</option>${sound.source ? `<option value="custom" ${sound.preset === 'custom' ? 'selected' : ''}>${escape(sound.name)}</option>` : ''}</select><button class="icon-button sound-preview" data-preview="${action}" aria-label="Preview ${action} sound">${icon('play')}</button><label class="icon-button file-button" title="Upload ${action} sound">${icon('up')}<input type="file" accept="audio/*" data-audio="${action}" aria-label="Upload ${action} sound" /></label></div></div>`;
      }).join('')}</div>
      <div class="panel-tip">${icon('info')} Pick a built-in sound or upload your own for each action. MP3, WAV, OGG, and other browser-supported audio. Up to 2 MB and 10 seconds.</div>`;
  }
  for (const index of openLevels) {
    const details = panel.querySelector<HTMLDetailsElement>(`[data-level-card="${index}"]`);
    if (details) details.open = true;
  }
  if (focusSelector) panel.querySelector<HTMLElement>(focusSelector)?.focus({ preventScroll: true });
}

function renderChain() {
  element('#chain').innerHTML = config.levels.map((level, i) => `<div class="chain-item" data-chain="${i}"><div class="chain-image" style="--fruit-color:${level.color}"><img src="${escape(level.image)}" alt="${escape(level.name)}" /></div><span>${escape(level.name)}</span><small>LVL ${String(i + 1).padStart(2, '0')}</small></div>${i < config.levels.length - 1 ? icon('arrow', 'chain-arrow') : ''}`).join('');
}

function updateSaveStatus() {
  element('#save-status').innerHTML = saved ? `${icon('check')} Settings saved in this browser` : `${icon('info')} Not saved. Export to keep your setup.`;
}

async function commit(next: Config, message?: string, expectedConfig = config) {
  if (recording || videoRender) throw new Error('Finish recording or rendering before changing the setup.');
  if (config !== expectedConfig) throw new Error('Settings changed while the asset was loading. Please retry your upload or import.');
  if (busy) throw new Error('An asset is still loading. Please try again in a moment.');
  const validated = validateConfig(next);
  const changedLevels = validated.levels.length !== config.levels.length || validated.levels.some((level, i) => {
    const previous = config.levels[i];
    return !previous || level.id !== previous.id || level.name !== previous.name || level.image !== previous.image ||
      level.radius !== previous.radius || level.spriteScale !== previous.spriteScale || level.color !== previous.color;
  });
  busy = true;
  element('#panel').setAttribute('aria-busy', 'true');
  try {
    const images = changedLevels ? await loadImages(validated) : undefined;
    if (changedLevels) {
      simulation.reset();
      renderer.clear();
      renderer.setImages(images!);
    }
    config = validated;
    simulation.updateConfig(config);
    audio.updateConfig(config);
    saved = true;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    } catch (error) {
      saved = false;
      report(new Error(`Settings are active but could not be saved in this browser (${error instanceof Error ? error.message : String(error)}). Export your setup to keep it.`));
    }
    renderPanel();
    renderChain();
    updateSaveStatus();
    refreshControls();
    if (saved && (message || changedLevels)) notify(message ?? 'Collection updated. A fresh flask is ready.');
  } finally {
    busy = false;
    element('#panel').removeAttribute('aria-busy');
  }
}

function refreshControls() {
  const paused = !simulation.running;
  element('#pause').innerHTML = `${icon(paused ? 'play' : 'pause')}<span>${paused ? 'Resume' : 'Pause'}</span>`;
  const mute = element<HTMLButtonElement>('#mute');
  mute.innerHTML = icon(config.soundEnabled ? 'sound' : 'mute');
  mute.setAttribute('aria-label', config.soundEnabled ? 'Mute sound' : 'Enable sound');
  mute.title = config.soundEnabled ? 'Mute sound' : 'Enable sound';
  mute.setAttribute('aria-pressed', String(config.soundEnabled));
  element('#guide-label').hidden = !config.guides;
  element('#arena').style.backgroundColor = config.background;
  element('#panel').inert = Boolean(recording || videoRender);
  element<HTMLButtonElement>('#reset').disabled = Boolean(recording || videoRender);
  element<HTMLButtonElement>('#import').disabled = Boolean(recording || videoRender);
  element<HTMLButtonElement>('#pause').disabled = Boolean(videoRender);
  element<HTMLButtonElement>('#drop').disabled = Boolean(videoRender);
  element<HTMLButtonElement>('#mute').disabled = Boolean(recording || videoRender);
}

function updateMetrics() {
  element('#item-count').textContent = String(simulation.items.size).padStart(2, '0');
  element('#merge-count').textContent = String(simulation.merges).padStart(2, '0');
  element('#score').textContent = simulation.score.toLocaleString();
  element('#status-text').textContent = !simulation.running ? 'Taking a little pause' : simulation.full ? 'Flask full · drops on hold' : 'Live simulation';
  element('#status').classList.toggle('paused', !simulation.running || simulation.full);
  document.querySelectorAll<HTMLElement>('[data-chain]').forEach(entry => {
    entry.classList.toggle('discovered', Number(entry.dataset.chain) <= simulation.highest);
  });
  if (recording) {
    const progress = `${recording.seconds.toFixed(1)} / ${config.video.duration}s`;
    element('#video').innerHTML = `${icon('video')}<span>REC ${progress}</span>`;
    const status = document.querySelector('#recording-status');
    if (status) status.textContent = `Recording ${progress} of simulation time. Pause pauses the recording too.`;
  }
}

function setTab(tab: typeof activeTab) {
  activeTab = tab;
  document.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(button => {
    const selected = button.dataset.tab === tab;
    button.setAttribute('aria-selected', String(selected));
    button.tabIndex = selected ? 0 : -1;
  });
  renderPanel();
}

async function readFile(file: File, kind: 'image' | 'audio'): Promise<string> {
  if (file.size > MAX_ASSET_BYTES) throw new Error('Please choose a file smaller than 2 MB.');
  if (!file.type.startsWith(`${kind}/`)) throw new Error(`Please choose a valid ${kind} file.`);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('The file could not be read.'));
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

async function panelChange(event: Event) {
  const target = event.target;
  if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement)) return;
  if (target.hasAttribute('data-preview-level')) {
    mergePreviewLevel = Number(target.value);
    return;
  }
  const previousConfig = config;
  const next = structuredClone(previousConfig);
  const setting = target.dataset.setting;
  if (setting) {
    const numeric = Number(target.value);
    switch (setting) {
      case 'interval': next.interval = numeric; break;
      case 'gravity': next.gravity = numeric; break;
      case 'bounce': next.bounce = numeric; break;
      case 'wallBounce': next.wallBounce = numeric; break;
      case 'bounceJitter': next.bounceJitter = (target as HTMLInputElement).checked; break;
      case 'weightMultiplier': next.weightMultiplier = numeric; break;
      case 'mergeLofi': next.mergeLofi = numeric; break;
      case 'effectStyle': next.mergeEffect.style = target.value as Config['mergeEffect']['style']; break;
      case 'effectDuration': next.mergeEffect.duration = numeric; break;
      case 'effectIntensity': next.mergeEffect.intensity = numeric; break;
      case 'effectMatch': next.mergeEffect.matchLevelColor = (target as HTMLInputElement).checked; break;
      case 'effectColor': next.mergeEffect.color = target.value; break;
      case 'dropLevel': next.dropLevel = numeric; break;
      case 'volume': next.volume = numeric; break;
      case 'background': next.background = target.value; break;
      case 'wallColor': next.wallColor = target.value; break;
      case 'guides': next.guides = (target as HTMLInputElement).checked; break;
      case 'soundEnabled':
        next.soundEnabled = (target as HTMLInputElement).checked;
        if (next.soundEnabled) await audio.unlock();
        break;
      default: throw new Error(`Unknown setting ${setting}.`);
    }
  } else if (target.dataset.level !== undefined) {
    const index = Number(target.dataset.level);
    const level = next.levels[index]!;
    switch (target.dataset.property) {
      case 'name': level.name = target.value; break;
      case 'radius': level.radius = Number(target.value); break;
      case 'spriteScale': level.spriteScale = Number(target.value); break;
      default: throw new Error('Unknown level property.');
    }
  } else if (target.dataset.sound) {
    next.sounds[target.dataset.sound as SoundAction].preset = target.value as SoundPreset;
  } else if (target instanceof HTMLInputElement && target.files?.[0]) {
    const file = target.files[0];
    if (target.dataset.image !== undefined) {
      next.levels[Number(target.dataset.image)]!.image = await readFile(file, 'image');
    } else if (target.dataset.audio) {
      const source = await readFile(file, 'audio');
      await audio.validateSource(source);
      next.sounds[target.dataset.audio as SoundAction] = { preset: 'custom', source, name: file.name };
    } else {
      return;
    }
  } else {
    return;
  }
  const openIndex = target.closest<HTMLDetailsElement>('details')?.dataset.levelCard;
  await commit(next, undefined, previousConfig);
  if (openIndex !== undefined) {
    const details = document.querySelector<HTMLDetailsElement>(`[data-level-card="${openIndex}"]`);
    if (details) details.open = true;
  }
}

function reset() {
  if (recording || videoRender) { notify('Finish recording or rendering before resetting the flask.'); return; }
  simulation.reset();
  renderer.clear();
  audio.stop();
  notify('A clean flask. A fresh start.');
}

function pause() {
  if (videoRender) return;
  simulation.running = !simulation.running;
  if (!simulation.running) audio.stop();
  refreshControls();
}

function clearRenderedVideo() {
  if (lastVideo) URL.revokeObjectURL(lastVideo.url);
  lastVideo = undefined;
}

function renderVideoDialog() {
  const dialog = element<HTMLDialogElement>('#video-dialog');
  const settings = config.video;
  const size = videoDimensions(settings);
  const locked = Boolean(recording || videoRender);
  const focusedId = dialog.contains(document.activeElement) ? document.activeElement?.id : undefined;
  const option = (value: string | number, label: string, selected: string | number) =>
    `<option value="${value}" ${value === selected ? 'selected' : ''}>${label}</option>`;
  const overlayNames: Record<typeof OVERLAY_KEYS[number], string> = {
    branding: 'Drop Lab branding', statistics: 'Item count, merges & score', evolution: 'Evolution chain',
    dropGuide: 'Drop-zone label & arrow', flaskMarks: 'Flask measurements', caption: 'Empty-flask captions',
    grid: 'Dotted background', physicsGuides: 'Physics outlines',
  };
  dialog.innerHTML = `
    <div class="dialog-heading"><span class="brand-mark">${icon('video')}</span><div><h2 id="video-title">A little movie of your world</h2><p class="video-subtitle">Record the actual run. Leave the controls behind.</p></div><button class="icon-button" data-video-close aria-label="Close video settings">${icon('close')}</button></div>
    <div class="video-layout">
      <div class="video-preview-wrap"><canvas id="video-preview" aria-label="Video framing and overlay preview"></canvas><span id="video-size">${size.width} × ${size.height} · ${settings.fps} FPS · ${settings.format.toUpperCase()}</span></div>
      <fieldset class="video-settings-fields" ${locked ? 'disabled' : ''}><legend>Video settings</legend>
        <div class="video-fields">
          <label class="text-label">Aspect ratio<select id="video-aspect" data-video-property="aspectRatio" aria-label="Video aspect ratio">${option('9:16', '9:16 · Portrait', settings.aspectRatio)}${option('16:9', '16:9 · Landscape', settings.aspectRatio)}${option('1:1', '1:1 · Square', settings.aspectRatio)}${option('4:3', '4:3 · Classic', settings.aspectRatio)}${option('3:4', '3:4 · Portrait', settings.aspectRatio)}${option('custom', 'Custom dimensions', settings.aspectRatio)}</select></label>
          <label class="text-label">Resolution<select id="video-resolution" data-video-property="resolution" aria-label="Video resolution" ${settings.aspectRatio === 'custom' ? 'disabled' : ''}>${option(720, '720p', settings.resolution)}${option(1080, '1080p', settings.resolution)}</select></label>
          ${settings.aspectRatio === 'custom' ? `<label class="text-label">Width<input id="video-width" type="number" min="240" max="1920" step="2" data-video-property="customWidth" value="${settings.customWidth}" aria-label="Video width"/></label><label class="text-label">Height<input id="video-height" type="number" min="240" max="1920" step="2" data-video-property="customHeight" value="${settings.customHeight}" aria-label="Video height"/></label>` : ''}
          <label class="text-label">Frame rate<select id="video-fps" data-video-property="fps" aria-label="Video frame rate">${option(30, '30 FPS', settings.fps)}${option(60, '60 FPS', settings.fps)}</select></label>
          <label class="text-label">Record for (seconds)<input id="video-duration" type="number" min="1" max="60" step="1" data-video-property="duration" value="${settings.duration}" aria-label="Recording duration"/></label>
          <label class="text-label">File format<select id="video-format" data-video-property="format" aria-label="Video format">${option('mp4', 'MP4 · H.264 / AAC', settings.format)}${option('webm', 'WebM · VP8 / Opus', settings.format)}</select></label>
          <label class="text-label">Quality<select id="video-quality" data-video-property="quality" aria-label="Video quality">${option('high', 'High', settings.quality)}${option('medium', 'Balanced', settings.quality)}</select></label>
        </div>
        <label class="video-check"><input id="video-audio" type="checkbox" data-video-property="includeAudio" ${settings.includeAudio ? 'checked' : ''}/>Include action sounds (independent of live mute)</label>
        <h3>Keep these elements in the video</h3>
        <div class="video-overlays">${OVERLAY_KEYS.map(key => `<label class="video-check"><input id="overlay-${key}" type="checkbox" data-video-overlay="${key}" ${settings.overlays[key] ? 'checked' : ''}/>${overlayNames[key]}</label>`).join('')}</div>
      </fieldset>
    </div>
    <p class="video-note">Clean by default: all overlays are off. Buttons, settings, and dialogs are never recorded. Choose a different ratio or overlays after recording without changing the captured physics.</p>
    <div class="video-status" id="recording-status" role="status">${recording ? 'Recording your flask...' : recordedRun ? `${recordedRun.duration.toFixed(1)} seconds captured. Scene, effects, and sounds use the setup from the recording.` : 'Start recording from the current flask, or reset the flask first for a fresh run.'}</div>
    <div class="video-error" id="video-error" role="alert" ${videoError ? '' : 'hidden'}>${escape(videoError)}</div>
    <div id="video-render-status" role="status">${videoRender ? 'Rendering video...' : ''}</div>
    <progress id="video-render-progress" max="1" value="0" aria-label="Video rendering progress" ${videoRender ? '' : 'hidden'}></progress>
    <div class="video-actions">
      <button class="button outline" data-record-start ${locked ? 'disabled' : ''}>${icon('video')}${recordedRun ? 'Record a new take' : 'Start recording'}</button>
      ${recording ? `<button class="button primary" data-record-stop>Stop recording</button>` : ''}
      <button class="button primary" data-render-video ${!recordedRun || locked ? 'disabled' : ''}>${icon('spark')} Render video</button>
      ${videoRender ? '<button class="button outline" data-render-cancel>Cancel render</button>' : ''}
      ${lastVideo ? `<a class="button primary" id="download-video" href="${lastVideo.url}" download="${lastVideo.name}">${icon('down')}Download video</a>` : ''}
    </div>
    ${lastVideo ? `<video class="rendered-video" controls src="${lastVideo.url}" aria-label="Rendered video preview"></video><p id="video-playback-status" role="status"></p>` : ''}
    <p class="video-legal">Rendered on this device with Remotion. No sprites or audio are uploaded. Remotion sends licensing telemetry (origin and render status). <a href="https://www.remotion.dev/docs/license" target="_blank" rel="noopener noreferrer">License terms</a> apply.</p>`;
  if (focusedId) document.getElementById(focusedId)?.focus({ preventScroll: true });
  void updateVideoPreview().catch(report);
}

async function updateVideoPreview() {
  const canvas = element<HTMLCanvasElement>('#video-preview');
  const sceneConfig = recordedRun?.config ?? config;
  const frame = recordedRun ? recordedRun.frames[Math.floor(recordedRun.frames.length / 2)]! : simulation.snapshot();
  const images = await loadImages(sceneConfig);
  if (!canvas.isConnected) return;
  const preview = new Renderer(canvas, images, videoDimensions(config.video));
  preview.drawFrame(frame, sceneConfig, recordedRun?.events ?? renderer.recentEffects(), config.video.overlays);
  preview.destroy();
}

function finishRecording() {
  if (!recording) return;
  if (recording.seconds < 0.5) { notify('Record at least half a second before stopping.'); return; }
  recordedRun = recording.finish();
  recording = undefined;
  element('#video').innerHTML = `${icon('video')}<span>Save video</span>`;
  refreshControls();
  renderVideoDialog();
  const dialog = element<HTMLDialogElement>('#video-dialog');
  if (!dialog.open) dialog.showModal();
  notify('Recording ready. Choose your framing and render the video.');
}

async function renderRecordedVideo() {
  if (!recordedRun || recording || videoRender) throw new Error('Finish a recording before rendering it.');
  const wasRunning = simulation.running;
  const controller = new AbortController();
  videoError = '';
  videoRender = controller;
  simulation.running = false;
  audio.stop();
  refreshControls();
  renderVideoDialog();
  try {
    const { exportVideo } = await import('./video.tsx');
    const blob = await exportVideo(recordedRun, config.video, controller.signal, (progress, phase) => {
      element('#video-render-status').textContent = `${phase} · ${Math.round(progress * 100)}%`;
      element<HTMLProgressElement>('#video-render-progress').value = progress;
    });
    clearRenderedVideo();
    const size = videoDimensions(config.video);
    lastVideo = { url: URL.createObjectURL(blob), name: `drop-lab-${size.width}x${size.height}.${config.video.format}` };
    notify('Video ready. Use Download video to save it.');
  } catch (error) {
    if (controller.signal.aborted) notify('Rendering cancelled. Your recording is still available.');
    else {
      videoError = `${error instanceof Error ? error.message : String(error)} Your recording is retained. Embedded browsers may disable media codecs; use a normal Chrome or Edge window for exports with audio, or turn off video audio for a silent export.`;
      report(error);
    }
  } finally {
    videoRender = undefined;
    simulation.running = wasRunning;
    refreshControls();
    renderVideoDialog();
  }
}

function wireVideoEvents() {
  element('#video').addEventListener('click', () => {
    renderVideoDialog();
    element<HTMLDialogElement>('#video-dialog').showModal();
  });
  element('#video-dialog').addEventListener('change', event => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement)) return;
    void (async () => {
      const next = structuredClone(config);
      const overlay = OVERLAY_KEYS.find(key => key === target.dataset.videoOverlay);
      if (overlay && target instanceof HTMLInputElement) {
        next.video.overlays[overlay] = target.checked;
      } else {
        switch (target.dataset.videoProperty) {
          case 'aspectRatio': next.video.aspectRatio = target.value as Config['video']['aspectRatio']; break;
          case 'resolution': next.video.resolution = Number(target.value) as 720 | 1080; break;
          case 'customWidth': next.video.customWidth = Number(target.value); break;
          case 'customHeight': next.video.customHeight = Number(target.value); break;
          case 'fps': next.video.fps = Number(target.value) as 30 | 60; break;
          case 'duration': next.video.duration = Number(target.value); break;
          case 'format': next.video.format = target.value as Config['video']['format']; break;
          case 'quality': next.video.quality = target.value as Config['video']['quality']; break;
          case 'includeAudio': next.video.includeAudio = (target as HTMLInputElement).checked; break;
          default: return;
        }
      }
      await commit(next);
      videoError = '';
      clearRenderedVideo();
      renderVideoDialog();
    })().catch(error => {
      videoError = error instanceof Error ? error.message : String(error);
      report(error);
      renderVideoDialog();
    });
  });
  element('#video-dialog').addEventListener('click', event => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest('button');
    if (!button) return;
    if (button.hasAttribute('data-video-close')) element<HTMLDialogElement>('#video-dialog').close();
    if (button.hasAttribute('data-record-start')) {
      if (busy) { notify('Wait for the current asset to finish loading.'); return; }
      clearRenderedVideo();
      videoError = '';
      recordedRun = undefined;
      recording = new RunRecorder(simulation, config.video.duration, renderer.recentEffects());
      simulation.running = true;
      refreshControls();
      element<HTMLDialogElement>('#video-dialog').close();
      notify('Recording started. Manual drops are included; setup changes are locked until recording finishes.');
    }
    if (button.hasAttribute('data-record-stop')) finishRecording();
    if (button.hasAttribute('data-render-video')) void renderRecordedVideo().catch(report);
    if (button.hasAttribute('data-render-cancel')) videoRender?.abort();
  });
  element('#video-dialog').addEventListener('error', event => {
    if (event.target instanceof HTMLVideoElement) {
      const status = document.querySelector('#video-playback-status');
      if (status) status.textContent = 'This browser cannot preview the file. Use Download video and open it in a compatible video player.';
    }
  }, true);
  window.addEventListener('pagehide', () => { videoRender?.abort(); clearRenderedVideo(); });
}

function wireEvents() {
  element('#dismiss').addEventListener('click', () => { element('#notice').hidden = true; });
  element('#help').addEventListener('click', () => element<HTMLDialogElement>('#help-dialog').showModal());
  element('#pause').addEventListener('click', pause);
  element('#reset').addEventListener('click', reset);
  element('#drop').addEventListener('click', () => {
    if (!simulation.running) { notify('Resume the simulation before adding another drop.'); return; }
    if (!simulation.drop()) notify('The neck needs a little room. Dropping will resume automatically.');
  });
  element('#mute').addEventListener('click', () => {
    void (async () => {
      const previousConfig = config;
      const next = structuredClone(previousConfig);
      next.soundEnabled = !next.soundEnabled;
      if (next.soundEnabled) await audio.unlock();
      await commit(next, undefined, previousConfig);
    })().catch(report);
  });
  document.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(button => {
    button.addEventListener('click', () => setTab(button.dataset.tab as typeof activeTab));
    button.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const tabs = ['world', 'items', 'sounds'] as const;
      const index = event.key === 'Home' ? 0 : event.key === 'End' ? 2 : (tabs.indexOf(activeTab) + (event.key === 'ArrowRight' ? 1 : 2)) % 3;
      setTab(tabs[index]!);
      element<HTMLButtonElement>(`#tab-${activeTab}`).focus();
    });
  });
  element('#panel').addEventListener('change', event => { void panelChange(event).catch(error => { report(error); renderPanel(); }); });
  element('#panel').addEventListener('input', event => {
    if (!(event.target instanceof HTMLInputElement) || event.target.type !== 'range') return;
    const target = event.target;
    const output = element<HTMLOutputElement>(`#${target.id}-output`);
    const value = Number(target.value);
    output.textContent = target.id === 'interval' ? `${(value / 1000).toFixed(2)} s`
      : target.id === 'effectDuration' ? `${value.toFixed(2)} s`
      : target.id === 'gravity' || target.id === 'effectIntensity' ? `${value.toFixed(2)} x` : `${Math.round(value * 100)}%`;
  });
  element('#panel').addEventListener('click', event => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest<HTMLButtonElement>('button');
    if (!button) return;
    void (async () => {
      if (button.dataset.preview) {
        await audio.unlock();
        await audio.play(button.dataset.preview as SoundAction, button.dataset.preview === 'merge' ? Math.min(mergePreviewLevel, config.levels.length - 1) : 0, 1, true);
        return;
      }
      const next = structuredClone(config);
      if (button.dataset.palette) {
        const palettes: Record<string, [string, string]> = { lilac: ['#f5f3fb', '#9890b5'], sage: ['#eef5ef', '#7e9a86'], peach: ['#fff3ed', '#be9381'], night: ['#27283d', '#aaa0d3'] };
        [next.background, next.wallColor] = palettes[button.dataset.palette]!;
      } else if (button.hasAttribute('data-add-level')) {
        const i = next.levels.length;
        const color = '#b591c9';
        next.levels.push({ id: crypto.randomUUID(), name: `New fruit ${i + 1}`, radius: Math.min(60, next.levels[i - 1]!.radius + 5), spriteScale: 1.2, color, image: fruitImage(0, color) });
      } else if (button.dataset.remove !== undefined) {
        const index = Number(button.dataset.remove);
        next.levels.splice(index, 1);
        next.dropLevel = Math.max(0, Math.min(next.levels.length - 1, next.dropLevel - (index < next.dropLevel ? 1 : 0)));
      } else {
        return;
      }
      await commit(next);
    })().catch(report);
  });
  element('#export').addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'drop-lab-setup.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify('Setup exported, including your images and sounds.');
  });
  element('#import').addEventListener('click', () => element<HTMLInputElement>('#config-file').click());
  element('#config-file').addEventListener('change', event => {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    void (async () => {
      const previousConfig = config;
      if (file.size > MAX_CONFIG_BYTES) throw new Error('Configurations must be smaller than 15 MB.');
      const next = validateConfig(JSON.parse(await file.text()));
      if (next.soundEnabled) await audio.unlock();
      for (const sound of Object.values(next.sounds)) {
        if (sound.source) await audio.validateSource(sound.source);
      }
      await commit(next, 'Your setup is ready. Let the good things drop.', previousConfig);
    })().catch(report).finally(() => { input.value = ''; });
  });
  document.addEventListener('keydown', event => {
    if (event.target instanceof Element && event.target.closest('input, select, textarea, button, summary, [contenteditable], dialog')) return;
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code === 'Space') { event.preventDefault(); pause(); }
    if (event.key.toLowerCase() === 'r') reset();
  });
}

async function start() {
  let loadError: unknown;
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) config = validateConfig(JSON.parse(stored));
  } catch (error) {
    loadError = new Error(`Saved settings could not be loaded. Using defaults. ${error instanceof Error ? error.message : String(error)}`);
    saved = false;
  }
  let images: Awaited<ReturnType<typeof loadImages>>;
  try {
    images = await loadImages(config);
  } catch (error) {
    config = defaultConfig();
    images = await loadImages(config);
    saved = false;
    loadError = new Error(`Saved artwork could not be loaded. Using defaults. ${error instanceof Error ? error.message : String(error)}`);
  }
  audio = new SoundEngine(config, message => notify(message, true));
  renderer = new Renderer(element<HTMLCanvasElement>('#simulation'), images);
  simulation = new Simulation(config, event => {
    renderer.effect(event);
    recording?.event(event);
    void audio.play(event.action, event.level, event.strength).catch(report);
  });
  renderPanel();
  renderChain();
  refreshControls();
  updateSaveStatus();
  wireEvents();
  wireVideoEvents();
  if (loadError) report(loadError);
  if (config.soundEnabled) {
    document.addEventListener('pointerdown', () => { void audio.unlock().catch(report); }, { once: true });
    document.addEventListener('keydown', () => { void audio.unlock().catch(report); }, { once: true });
  }
  let previous = performance.now();
  let accumulator = 0;
  let metricsElapsed = 0;
  function frame(now: number) {
    const elapsed = document.hidden ? 0 : Math.min(now - previous, 50);
    previous = now;
    accumulator += elapsed;
    while (accumulator >= STEP_MS) {
      const advanced = simulation.running;
      simulation.step();
      if (recording && advanced && recording.afterStep(simulation)) finishRecording();
      accumulator -= STEP_MS;
    }
    renderer.draw(simulation);
    metricsElapsed += elapsed;
    if (metricsElapsed > 100) { updateMetrics(); metricsElapsed = 0; }
    requestAnimationFrame(frame);
  }
  updateMetrics();
  requestAnimationFrame(frame);
}

void start().catch(error => {
  report(error);
  element('#status-text').textContent = 'Simulator could not start';
  element('#status').classList.add('paused');
});
