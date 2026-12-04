import { GROUND, undersideAt } from './game.mjs';

const REST = { angle: 0, drop: 0 };
const RELEASE_ANGLE = 0.50;

export function posePoint([x, y], stand, pivot, { angle, drop }) {
  const sin = Math.sin(angle);
  const cos = Math.cos(angle);
  return [
    stand + (x - stand) * cos - (y - pivot) * sin,
    pivot + (x - stand) * sin + (y - pivot) * cos + drop,
  ];
}

function firstContact(lowestAt, direction, limit) {
  const step = Math.PI / 180;
  const touches = angle => lowestAt(direction * angle) >= GROUND;
  for (let start = 0; start < limit; start += step) {
    const end = Math.min(start + step, limit);
    if (!touches(end)) continue;
    let lower = start;
    let upper = end;
    for (let i = 0; i < 22; i++) {
      const middle = (upper + lower) / 2;
      if (touches(middle)) upper = middle;
      else lower = middle;
    }
    return lower;
  }
  return null;
}

export function releaseMotion(geometry, stand, outcome) {
  if (outcome === 'level') return { duration: 100, end: REST, at: () => REST };

  const direction = Math.sign(geometry.centre.x - stand);
  const pivot = undersideAt(geometry, stand);
  const [outline] = geometry.rings;
  const lowestAt = angle => Math.max(...outline.map(point => posePoint(point, stand, pivot, { angle, drop: 0 })[1]));

  if (outcome === 'wobble') {
    const maxWobble = 0.11;
    const forward = firstContact(lowestAt, direction, maxWobble) ?? maxWobble;
    const backward = firstContact(lowestAt, -direction, maxWobble) ?? maxWobble;
    const amplitude = Math.min(forward, backward) * 0.9;
    return {
      duration: 700, end: REST,
      at: t => ({ angle: direction * amplitude * Math.sin(t * 19) * Math.exp(-4.8 * t) * (1 - t), drop: 0 }),
    };
  }

  const impact = firstContact(lowestAt, direction, RELEASE_ANGLE);
  const angle = direction * (impact ?? RELEASE_ANGLE);
  const drop = impact === null ? Math.max(0, GROUND - lowestAt(angle)) : 0;
  const hit = 0.72;
  const detach = 0.48;
  return {
    duration: 900,
    end: { angle, drop },
    at(t) {
      if (impact !== null && t <= hit) return { angle: angle * (t / hit) ** 2.1, drop: 0 };
      // A shape that has rolled off the point can fall the rest of the way.
      if (t <= detach) return { angle: angle * (1 - (1 - t / detach) ** 2), drop: 0 };
      if (t <= hit) {
        const falling = (t - detach) / (hit - detach);
        return { angle, drop: drop * falling ** 2 };
      }
      const rebound = (t - hit) / (1 - hit);
      const bounce = Math.sin(rebound * Math.PI) * Math.exp(-3.8 * rebound);
      return impact === null
        ? { angle, drop: drop - Math.min(15, drop * 0.6) * bounce }
        : { angle: angle * (1 - 0.22 * bounce), drop: 0 };
    },
  };
}
