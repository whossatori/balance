import { SHAPES } from './shapes.mjs';

export const ROUNDS = 5;
export const DAY = 86_400_000;
export const GROUND = 275;
export const STAGE = { width: 640, height: 315, mobileWidth: 468 };

// Freeze the ordered prefix used by v1. Append new shapes and add a dated pool.
const pools = [{ id: 'v1', start: '2026-12-04', shapes: SHAPES.slice(0, 45) }];

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function ringCentroid(ring) {
  let doubleArea = 0;
  let xMoment = 0;
  let yMoment = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x, y] = ring[i];
    const [nextX, nextY] = ring[(i + 1) % ring.length];
    const cross = x * nextY - nextX * y;
    doubleArea += cross;
    xMoment += (x + nextX) * cross;
    yMoment += (y + nextY) * cross;
  }
  if (doubleArea === 0) throw new Error('A polygon must have nonzero area');
  return {
    area: Math.abs(doubleArea) / 2,
    x: xMoment / (3 * doubleArea),
    y: yMoment / (3 * doubleArea),
  };
}

export function centroid(rings) {
  const [outline, ...holes] = rings.map(ringCentroid);
  let area = outline.area;
  let xMoment = outline.x * area;
  let yMoment = outline.y * area;
  for (const hole of holes) {
    area -= hole.area;
    xMoment -= hole.x * hole.area;
    yMoment -= hole.y * hole.area;
  }
  if (area <= 0) throw new Error('A silhouette must have positive area');
  return { x: xMoment / area, y: yMoment / area, area };
}

export function prepare({ shape, mirrored }) {
  const xs = shape.rings[0].map(([x]) => x);
  const ys = shape.rings[0].map(([, y]) => y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const maxY = Math.max(...ys);
  const scale = Math.min(318 / (maxX - minX), 176 / (maxY - Math.min(...ys)));
  const width = (maxX - minX) * scale;
  const base = GROUND - Math.min(44, width * 0.22);
  const rings = shape.rings.map(ring => ring.map(([x, y]) => [
    STAGE.width / 2 + (mirrored ? -1 : 1) * (x - (minX + maxX) / 2) * scale,
    base + (y - maxY) * scale,
  ]));
  return {
    rings, width, centre: centroid(rings),
    left: (STAGE.width - width) / 2,
    right: (STAGE.width + width) / 2,
    path: rings.map(ring => `M${ring.map(point => point.join(',')).join('L')}Z`).join(' '),
  };
}

export function undersideAt(geometry, stand) {
  const [outline] = geometry.rings;
  const x = clamp(stand, geometry.left, geometry.right);
  let lowest = -Infinity;
  for (let i = 0; i < outline.length; i++) {
    const [ax, ay] = outline[i];
    const [bx, by] = outline[(i + 1) % outline.length];
    if (x < Math.min(ax, bx) - 1e-8 || x > Math.max(ax, bx) + 1e-8) continue;
    const y = ax === bx ? Math.max(ay, by) : ay + (by - ay) * clamp((x - ax) / (bx - ax), 0, 1);
    lowest = Math.max(lowest, y);
  }
  return lowest;
}

export function pointsFor(miss) {
  return Math.round(100 * (1 - clamp((miss - 1.5) / 15.5, 0, 1)) ** 1.35);
}

export function measure(geometry, stand) {
  const miss = Math.abs(stand - geometry.centre.x) / geometry.width * 100;
  return {
    miss, points: pointsFor(miss),
    outcome: miss <= 1.5 ? 'level' : miss <= 3 ? 'wobble' : 'tip',
  };
}

export function utcDate(time = new Date()) {
  const year = time.getUTCFullYear();
  const month = String(time.getUTCMonth() + 1).padStart(2, '0');
  const day = String(time.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function nextMidnight(time) {
  return Date.UTC(time.getUTCFullYear(), time.getUTCMonth(), time.getUTCDate() + 1);
}

export function dayOffset(date, days) {
  return utcDate(new Date(Date.parse(date) + days * DAY));
}

function randomFrom(seed) {
  let state = 2166136261;
  for (const char of seed) state = Math.imul(state ^ char.charCodeAt(0), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let bits = Math.imul(state ^ (state >>> 15), state | 1);
    bits ^= bits + Math.imul(bits ^ (bits >>> 7), bits | 61);
    return ((bits ^ (bits >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle(shapes, random) {
  const deck = shapes.slice();
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function oriented(shapes, random) {
  return shapes.map(shape => ({ shape, mirrored: random() < 0.5 }));
}

export function dailyGame(date) {
  const poolIndex = pools.findLastIndex(pool => pool.start <= date);
  const pool = pools[Math.max(0, poolIndex)];
  // Disjoint odd/even decks guarantee no consecutive repeats without replaying history.
  const parity = Math.abs(Date.parse(date) / DAY % 2);
  let candidates = pool.shapes.filter((_, index) => index % 2 === parity);
  if (poolIndex > 0 && pool.start === date) {
    const yesterday = new Set(dailyGame(dayOffset(date, -1)).map(round => round.shape.id));
    candidates = candidates.filter(shape => !yesterday.has(shape.id));
  }
  const random = randomFrom(`daily/${pool.id}/${date}`);
  return oriented(shuffle(candidates, random).slice(0, ROUNDS), random);
}

export function newSeed() {
  const bits = crypto.getRandomValues(new Uint32Array(2));
  const key = Array.from(bits, bit => bit.toString(16).padStart(8, '0')).join('');
  return { version: pools.at(-1).id, key, offset: 0 };
}

export function seedText({ version, key, offset }) {
  return `${version}.${key}.${offset.toString(36)}`;
}

export function readSeed(value) {
  const match = /^([a-z0-9]+)\.([a-f0-9]{16})\.([0-9a-z]{1,8})$/.exec(value);
  if (!match || !pools.some(pool => pool.id === match[1])) return null;
  const offset = parseInt(match[3], 36);
  if (offset % ROUNDS !== 0) return null;
  return { version: match[1], key: match[2], offset };
}

export function unlimitedGame(seed) {
  const { version, key, offset } = seed;
  const { shapes } = pools.find(pool => pool.id === version);
  const shuffled = cycle => shuffle(shapes, randomFrom(`deck/${version}/${key}/${cycle}`));
  const deck = cycle => {
    const cards = shuffled(cycle);
    const previousCount = cycle * shapes.length % ROUNDS;
    if (previousCount) {
      // At a straddling board, defer matching cards within the new deck.
      const tail = shuffled(cycle - 1).slice(-previousCount);
      for (let i = 0; i < ROUNDS - previousCount; i++) {
        if (tail.includes(cards[i])) {
          const swap = cards.findIndex((card, index) => index >= ROUNDS && !tail.includes(card));
          [cards[i], cards[swap]] = [cards[swap], cards[i]];
        }
      }
    }
    return cards;
  };
  const cycle = Math.floor(offset / shapes.length);
  const start = offset % shapes.length;
  const selection = deck(cycle).slice(start, start + ROUNDS);
  if (selection.length < ROUNDS) selection.push(...deck(cycle + 1).slice(0, ROUNDS - selection.length));
  return oriented(selection, randomFrom(`mirror/${seedText(seed)}`));
}

export function dailyStats(records, today) {
  const completed = [...records.entries()]
    .filter(([date, rounds]) => date <= today && rounds.length === ROUNDS)
    .sort(([a], [b]) => a.localeCompare(b));
  let streak = 0;
  let bestStreak = 0;
  let bestScore = 0;
  let points = 0;
  let previous;
  for (const [date, rounds] of completed) {
    const score = totalScore(rounds);
    points += score;
    bestScore = Math.max(bestScore, score);
    streak = previous && dayOffset(previous, 1) === date ? streak + 1 : 1;
    bestStreak = Math.max(bestStreak, streak);
    previous = date;
  }
  if (previous !== today && previous !== dayOffset(today, -1)) streak = 0;
  return {
    streak, bestStreak, played: completed.length, bestScore,
    average: completed.length ? Math.round(points / completed.length) : 0,
  };
}

export function totalScore(rounds) {
  return rounds.reduce((total, round) => total + round.points, 0);
}
