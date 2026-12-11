import type { Config, VideoOverlays } from './config.ts';
import { spriteSize } from './config.ts';
import { FLASK_POINTS, LIP_Y, Simulation, WALL_THICKNESS, WORLD_HEIGHT, WORLD_WIDTH } from './physics.ts';
import type { SceneFrame, SimulationEvent } from './physics.ts';
import { mergeVisual } from './effects.ts';

const WALL_RADIUS = WALL_THICKNESS / 2;
const FLASK_WIDTH = 2 * (Math.max(...FLASK_POINTS.map(point => Math.abs(point.x - WORLD_WIDTH / 2))) + WALL_RADIUS);
const FLASK_TOP = Math.min(...FLASK_POINTS.map(point => point.y)) - WALL_RADIUS;
const FLASK_BOTTOM = Math.max(...FLASK_POINTS.map(point => point.y)) + WALL_RADIUS;
const DROP_GUIDE_TOP = 36;

export function flaskFraming(width: number, height: number, overlays: VideoOverlays, zoom: number) {
  const unit = Math.min(width, height) / WORLD_WIDTH;
  const top = ((overlays.branding ? 42 : 0) + (overlays.statistics ? 54 : 0)) * unit;
  const bottom = overlays.evolution ? 88 * unit : 0;
  const sceneHeight = height - top - bottom;
  const wideScale = Math.min(width / WORLD_WIDTH, sceneHeight / WORLD_HEIGHT);
  const wideY = top + (sceneHeight - WORLD_HEIGHT * wideScale) / 2;
  const focusTop = overlays.dropGuide ? DROP_GUIDE_TOP : FLASK_TOP;
  const padding = Math.min(width, sceneHeight) * 0.02;
  const closeScale = Math.min((width - 2 * padding) / FLASK_WIDTH, (sceneHeight - 2 * padding) / (FLASK_BOTTOM - focusTop));
  const closeY = top + (sceneHeight - (focusTop + FLASK_BOTTOM) * closeScale) / 2;
  const amount = zoom / 100;
  const scale = wideScale + (closeScale - wideScale) * amount;
  return {
    unit, top, sceneHeight, scale,
    x: (width - WORLD_WIDTH * scale) / 2,
    y: wideY + (closeY - wideY) * amount,
  };
}

export async function loadImages(config: Config): Promise<Map<string, HTMLImageElement>> {
  const entries = await Promise.all(config.levels.map(async level => {
    const image = new Image();
    image.src = level.image;
    try {
      await image.decode();
    } catch {
      throw new Error(`The image for "${level.name}" cannot be decoded. Choose a valid image file.`);
    }
    if (!image.naturalWidth || !image.naturalHeight) throw new Error(`The image for "${level.name}" is empty.`);
    return [level.id, image] as const;
  }));
  return new Map(entries);
}

export class Renderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private images: Map<string, HTMLImageElement>;
  private events: SimulationEvent[] = [];
  private observer: ResizeObserver | undefined;
  private reducedMotion: boolean;
  private width = WORLD_WIDTH;
  private height = WORLD_HEIGHT;

  constructor(canvas: HTMLCanvasElement, images: Map<string, HTMLImageElement>, size?: { width: number; height: number }) {
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Your browser does not support the 2D canvas required by Drop Lab.');
    this.canvas = canvas;
    this.ctx = context;
    this.images = images;
    this.reducedMotion = size ? false : matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (size) {
      this.width = canvas.width = size.width;
      this.height = canvas.height = size.height;
    } else {
      this.observer = new ResizeObserver(() => this.resize());
      this.observer.observe(canvas);
      this.resize();
    }
  }

  setImages(images: Map<string, HTMLImageElement>) {
    this.images = images;
  }

  clear() {
    this.events = [];
  }

  recentEffects() {
    return structuredClone(this.events);
  }

  destroy() {
    this.observer?.disconnect();
    this.clear();
  }

  private resize() {
    const rect = this.canvas.getBoundingClientRect();
    const ratio = Math.min(devicePixelRatio || 1, 2);
    this.width = rect.width;
    this.height = rect.height;
    this.canvas.width = Math.round(rect.width * ratio);
    this.canvas.height = Math.round(rect.height * ratio);
  }

  effect(event: SimulationEvent) {
    if (event.action !== 'merge' || this.reducedMotion) return;
    this.events.push(event);
    this.events = this.events.slice(-40);
  }

  draw(simulation: Simulation) {
    this.events = this.events.filter(event => simulation.time - event.time <= 2000);
    this.drawFrame(simulation.snapshot(), simulation.config, this.events, {
      branding: false, statistics: false, evolution: false, dropGuide: true,
      flaskMarks: true, caption: true, grid: true, physicsGuides: simulation.config.guides,
    });
  }

  drawFrame(frame: SceneFrame, config: Config, events: SimulationEvent[], overlays: VideoOverlays, flaskZoom = 0) {
    const ctx = this.ctx;
    const ratio = this.canvas.width / Math.max(this.width, 1);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    ctx.fillStyle = config.background;
    ctx.fillRect(0, 0, this.width, this.height);
    const { unit, top, sceneHeight, scale, x, y } = flaskFraming(this.width, this.height, overlays, flaskZoom);
    ctx.save();
    if (flaskZoom && (top > 0 || sceneHeight < this.height)) {
      ctx.beginPath();
      ctx.rect(0, top, this.width, sceneHeight);
      ctx.clip();
    }
    ctx.translate(x, y);
    ctx.scale(scale, scale);

    ctx.fillStyle = '#77708d18';
    for (let x = 20; overlays.grid && x < WORLD_WIDTH; x += 24) {
      for (let y = 12; y < WORLD_HEIGHT; y += 24) {
        ctx.beginPath();
        ctx.arc(x, y, 0.9, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    const shadow = ctx.createRadialGradient(320, 641, 5, 320, 641, 160);
    shadow.addColorStop(0, '#443b6520');
    shadow.addColorStop(1, '#443b6500');
    ctx.fillStyle = shadow;
    ctx.save();
    ctx.translate(0, 574);
    ctx.scale(1, 0.11);
    ctx.beginPath();
    ctx.ellipse(320, 609, 180, 200, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.beginPath();
    FLASK_POINTS.forEach((point, i) => i === 0 ? ctx.moveTo(point.x, point.y) : ctx.lineTo(point.x, point.y));
    const fill = ctx.createLinearGradient(115, 100, 525, 620);
    fill.addColorStop(0, '#ffffff88');
    fill.addColorStop(1, '#ffffff30');
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = config.wallColor;
    ctx.lineWidth = WALL_THICKNESS;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.strokeStyle = '#ffffff80';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(240, LIP_Y);
    ctx.lineTo(260, LIP_Y);
    ctx.moveTo(380, LIP_Y);
    ctx.lineTo(400, LIP_Y);
    ctx.strokeStyle = config.wallColor;
    ctx.lineWidth = 9;
    ctx.stroke();

    if (overlays.dropGuide) {
      ctx.fillStyle = '#8e849f';
      ctx.font = '600 10px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.letterSpacing = '2px';
      ctx.fillText('DROP ZONE', 320, 49);
      ctx.letterSpacing = '0px';
      ctx.strokeStyle = '#b6abc9';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 5]);
      ctx.beginPath();
      ctx.moveTo(320, 62);
      ctx.lineTo(320, 88);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(316, 83);
      ctx.lineTo(320, 88);
      ctx.lineTo(324, 83);
      ctx.stroke();
    }

    if (overlays.flaskMarks) {
      ctx.textAlign = 'left';
      ctx.font = '10px ui-monospace, monospace';
      ctx.fillStyle = '#9c94ad';
      for (const [y, label] of [[350, '750'], [415, '500'], [480, '250']] as const) {
        ctx.strokeStyle = '#b3aabd55';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(462, y);
        ctx.lineTo(482, y);
        ctx.stroke();
        ctx.fillText(label, 437, y + 3);
      }
    }

    if (overlays.caption && frame.items.length < 3 && frame.merges === 0) {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#a39bad';
      ctx.font = '500 13px system-ui, sans-serif';
      ctx.fillText('Small drops. Bigger possibilities.', 320, 393);
      ctx.font = '11px system-ui, sans-serif';
      ctx.fillStyle = '#aaa3b4';
      ctx.fillText('Matching items become something new.', 320, 416);
    }

    for (const item of frame.items) {
      const level = config.levels[item.level]!;
      const image = this.images.get(level.id);
      if (!image) throw new Error(`Missing image for ${level.name}.`);
      const size = spriteSize(image.naturalWidth, image.naturalHeight, level.radius, level.spriteScale);
      ctx.save();
      ctx.translate(item.x, item.y);
      ctx.rotate(item.angle);
      ctx.drawImage(image, -size.width / 2, -size.height / 2, size.width, size.height);
      if (overlays.physicsGuides) {
        ctx.strokeStyle = '#4c397e';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.arc(0, 0, level.radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();
    }

    for (const event of events) {
      const visual = mergeVisual(event, config, frame.time);
      if (!visual) continue;
      ctx.globalAlpha = visual.alpha;
      ctx.strokeStyle = ctx.fillStyle = visual.color;
      if (visual.ringRadius) {
        ctx.lineWidth = 2 * config.mergeEffect.intensity;
        ctx.beginPath();
        ctx.arc(event.position.x, event.position.y, visual.ringRadius, 0, Math.PI * 2);
        ctx.stroke();
      }
      for (const particle of visual.particles) {
        ctx.save();
        ctx.translate(particle.x, particle.y);
        ctx.rotate(particle.angle);
        if (visual.square) {
          ctx.fillRect(-particle.size, -particle.size, particle.size * 2, particle.size * 2);
        } else {
          ctx.beginPath();
          ctx.arc(0, 0, particle.size, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
    ctx.restore();
    this.drawOverlays(frame, config, overlays, unit);
  }

  private drawOverlays(frame: SceneFrame, config: Config, overlays: VideoOverlays, unit: number) {
    const ctx = this.ctx;
    ctx.textAlign = 'center';
    if (overlays.branding) {
      ctx.fillStyle = '#8062cf';
      ctx.font = `600 ${22 * unit}px system-ui, sans-serif`;
      ctx.fillText('drop lab.', this.width / 2, 30 * unit);
    }
    if (overlays.statistics) {
      const y = (overlays.branding ? 64 : 30) * unit;
      const stats = [['IN THE FLASK', frame.items.length], ['MERGES', frame.merges], ['SCORE', frame.score]] as const;
      stats.forEach(([label, value], i) => {
        const x = this.width * (i + 1) / 4;
        ctx.fillStyle = '#857494';
        ctx.font = `${10 * unit}px system-ui, sans-serif`;
        ctx.fillText(label, x, y);
        ctx.font = `600 ${20 * unit}px system-ui, sans-serif`;
        ctx.fillStyle = '#53425e';
        ctx.fillText(String(value), x, y + 25 * unit);
      });
    }
    if (overlays.evolution) {
      const space = this.width / (config.levels.length + 1);
      config.levels.forEach((level, i) => {
        const image = this.images.get(level.id)!;
        const x = space * (i + 1);
        const size = Math.min(38 * unit, space * 0.7);
        const dimensions = spriteSize(image.naturalWidth, image.naturalHeight, size / 2, 1);
        const fit = Math.min(size / dimensions.width, size / dimensions.height);
        ctx.drawImage(image, x - dimensions.width * fit / 2, this.height - 74 * unit, dimensions.width * fit, dimensions.height * fit);
        ctx.fillStyle = '#857494';
        ctx.font = `${9 * unit}px system-ui, sans-serif`;
        ctx.fillText(level.name, x, this.height - 20 * unit, space * 0.9);
      });
    }
  }
}
