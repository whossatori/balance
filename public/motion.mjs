import { GROUND } from './game.mjs';

export function rotate([x, y], stand, pivot, radians) {
  const sin = Math.sin(radians);
  const cos = Math.cos(radians);
  return [
    stand + (x - stand) * cos - (y - pivot) * sin,
    pivot + (x - stand) * sin + (y - pivot) * cos,
  ];
}

export function groundAngle(geometry, stand) {
  const { rings: [outline], centre, pivot } = geometry;
  const sign = Math.sign(centre.x - stand);
  const touches = angle => outline.some(point => rotate(point, stand, pivot, sign * angle)[1] >= GROUND);
  // Find the first contact, even for a concave outline or a steep fall.
  const step = Math.PI / 180;
  for (let upper = step; upper <= Math.PI; upper += step) {
    if (!touches(upper)) continue;
    let lower = upper - step;
    for (let i = 0; i < 22; i++) {
      const middle = (upper + lower) / 2;
      if (touches(middle)) upper = middle;
      else lower = middle;
    }
    return sign * lower;
  }
  return 0;
}

export function releaseMotion(geometry, stand, outcome) {
  const direction = Math.sign(geometry.centre.x - stand);
  if (outcome === 'level') return { duration: 150, end: 0, at: () => 0 };
  const impact = groundAngle(geometry, stand);
  if (outcome === 'wobble') {
    const oppositeImpact = groundAngle({ ...geometry, centre: { x: stand * 2 - geometry.centre.x } }, stand);
    const amplitude = Math.min(0.095, Math.abs(impact) * 0.7, Math.abs(oppositeImpact) * 0.7);
    return {
      duration: 720, end: 0,
      at: t => direction * amplitude * Math.sin(t * 20) * Math.exp(-5.8 * t) * (1 - t),
    };
  }
  const hit = 0.63;
  return {
    duration: 925, end: impact,
    at(t) {
      if (t <= hit) return impact * (t / hit) ** 2.1;
      const rebound = (t - hit) / (1 - hit);
      const bounce = Math.abs(Math.sin(rebound * 2 * Math.PI)) * Math.exp(-5 * rebound);
      return impact * (1 - 0.19 * bounce * (1 - rebound));
    },
  };
}
