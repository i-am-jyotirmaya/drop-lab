import type { Config } from './config.ts';
import type { SimulationEvent } from './physics.ts';

export function mergeVisual(event: SimulationEvent, config: Config, time: number) {
  const effect = config.mergeEffect;
  const age = (time - event.time) / 1000;
  if (event.action !== 'merge' || effect.style === 'none' || age < 0 || age >= effect.duration) return null;
  const progress = age / effect.duration;
  const level = config.levels[event.level]!;
  const color = effect.matchLevelColor ? level.color : effect.color;
  const count = effect.style === 'ring' ? 0 : Math.round(12 * effect.intensity);
  const particles = Array.from({ length: count }, (_, index) => {
    const angle = index / count * Math.PI * 2;
    const seed = Math.abs(Math.sin(index * 127.1 + event.time * 0.01 + event.position.x) * 43758.5453) % 1;
    const distance = (level.radius + (30 + seed * 60) * progress) * effect.intensity;
    return {
      x: event.position.x + Math.cos(angle) * distance,
      y: event.position.y + Math.sin(angle) * distance + 25 * progress ** 2,
      size: (2 + seed * 2) * effect.intensity,
      angle: angle + progress * 4,
    };
  });
  return {
    color, alpha: (1 - progress) ** 1.4, particles,
    ringRadius: effect.style === 'confetti' ? 0 : level.radius + progress * 45 * effect.intensity,
    square: effect.style === 'confetti',
  };
}
