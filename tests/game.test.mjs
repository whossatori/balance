import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DAY, GROUND, ROUNDS, STAGE, centroid, prepare, undersideAt, pointsFor, measure, dailyGame, dayOffset,
  utcDate, nextMidnight, unlimitedGame, seedText, readSeed, dailyStats,
} from '../public/game.mjs';
import { releaseMotion, posePoint } from '../public/motion.mjs';
import { SHAPES } from '../public/shapes.mjs';

const square = [[0, 0], [10, 0], [10, 10], [0, 10]];
const hole = [[6, 2], [8, 2], [8, 4], [6, 4]];
const epsilon = 1e-7;

function close(actual, expected, tolerance = epsilon) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} vs ${expected}`);
}

test('shoelace centroids for a square, triangle and reversed winding', () => {
  assert.deepEqual(centroid([square]), { x: 5, y: 5, area: 100 });
  assert.deepEqual(centroid([[[0, 0], [6, 0], [0, 9]]]), { x: 2, y: 3, area: 27 });
  assert.deepEqual(centroid([square.toReversed()]), { x: 5, y: 5, area: 100 });
});

test('an off-centre hole subtracts its area and moments in either winding', () => {
  const expected = { x: (500 - 28) / 96, y: (500 - 12) / 96, area: 96 };
  assert.deepEqual(centroid([square, hole]), expected);
  assert.deepEqual(centroid([square, hole.toReversed()]), expected);
  const mirrored = [square, hole].map(ring => ring.map(([x, y]) => [10 - x, y]));
  close(centroid(mirrored).x, 10 - expected.x);
  close(centroid(mirrored).y, expected.y);
});

test('the stand meets the lowest edge, follows slopes and reaches into a gap', () => {
  const outline = [[0, 0], [10, 0], [10, 12], [7, 12], [7, 5], [3, 5], [0, 8]];
  const board = { rings: [outline], left: 0, right: 10 };
  assert.deepEqual([0, 1.5, 3, 5, 7, 8, 10].map(x => undersideAt(board, x)), [8, 6.5, 5, 5, 12, 12, 12]);
});

test('specified score table and outcome boundaries', () => {
  assert.deepEqual([1, 3, 5, 8, 12, 17].map(pointsFor), [100, 87, 71, 48, 22, 0]);
  const shape = { width: 100, centre: { x: 0 } };
  for (const [miss, outcome] of [[0, 'level'], [1.5, 'level'], [1.5001, 'wobble'], [3, 'wobble'], [3.0001, 'tip']]) {
    assert.equal(measure(shape, -miss).outcome, outcome);
  }
});

const signature = game => game.map(({ shape, mirrored }) => [shape.id, mirrored]);

test('daily seed is pinned and consecutive days are disjoint across ten years', () => {
  const start = '2026-12-04';
  assert.deepEqual(signature(dailyGame(start)), [
    ['chair', true], ['trumpet', true], ['microscope', true], ['sailboat', false], ['handsaw', false],
  ]);
  let yesterday = new Set();
  for (let offset = -1; offset < 3653; offset++) {
    const date = dayOffset(start, offset);
    const game = dailyGame(date);
    assert.deepEqual(signature(game), signature(dailyGame(date)));
    const today = new Set(game.map(round => round.shape.id));
    assert.equal(today.size, ROUNDS);
    assert.ok([...today].every(id => !yesterday.has(id)), date);
    yesterday = today;
  }
});

test('UTC midnight resets the date and countdown even during UK summer time', () => {
  const before = new Date('2027-07-16T23:59:59Z');
  const after = new Date('2027-07-17T00:00:00Z');
  assert.equal(utcDate(before), '2027-07-16');
  assert.equal(utcDate(after), '2027-07-17');
  assert.equal(utcDate(new Date('2027-07-17T00:59:59+01:00')), utcDate(before));
  assert.equal(nextMidnight(before) - before, 1000);
  assert.equal(nextMidnight(after) - after, DAY);
  assert.notDeepEqual(signature(dailyGame(utcDate(before))), signature(dailyGame(utcDate(after))));
  assert.equal(utcDate(new Date(nextMidnight(new Date('2028-12-31T23:59:59Z')))), '2029-01-01');
});

test('Unlimited consumes each deck once and share seeds reproduce the board', () => {
  const poolSize = 45;
  const seed = { version: 'v1', key: '0123456789abcdef', offset: 0 };
  for (let cycle = 0; cycle < 3; cycle++) {
    const drawn = [];
    for (let position = 0; position < poolSize; position += ROUNDS) {
      const next = { ...seed, offset: cycle * poolSize + position };
      const game = unlimitedGame(next);
      const url = new URL('https://balance.satos.cc/');
      url.searchParams.set('seed', seedText(next));
      assert.deepEqual(signature(game), signature(unlimitedGame(readSeed(url.searchParams.get('seed')))));
      drawn.push(...game.map(round => round.shape.id));
    }
    assert.equal(drawn.length, poolSize);
    assert.equal(new Set(drawn).size, poolSize);
  }
  assert.equal(readSeed('v9.0123456789abcdef.0'), null);
  assert.equal(readSeed('v1.0123456789abcdef.1'), null);
});

test('daily stats count completed attempts, keep yesterday’s streak alive, and ignore future games', () => {
  const score = points => Array.from({ length: 5 }, () => ({ points }));
  const records = new Map([
    ['2026-12-06', score(55)],
    ['2026-12-03', score(100)],
    ['2026-12-04', score(49)],
    ['2026-12-07', [{ points: 20 }]],
    ['2026-12-10', score(100)],
  ]);
  assert.deepEqual(dailyStats(records, '2026-12-07'), {
    streak: 1, bestStreak: 2, played: 3, bestScore: 500, average: 340,
  });
  assert.equal(dailyStats(records, '2026-12-08').streak, 0);
});

function edges(ring) {
  return ring.map((point, index) => [point, ring[(index + 1) % ring.length]]);
}

function cross(a, b, c) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function within(a, b, c) {
  return c.every((value, axis) => value >= Math.min(a[axis], b[axis]) - epsilon &&
    value <= Math.max(a[axis], b[axis]) + epsilon);
}

function intersects([a, b], [c, d]) {
  const turns = [cross(a, b, c), cross(a, b, d), cross(c, d, a), cross(c, d, b)];
  if ((Math.sign(turns[0]) !== Math.sign(turns[1])) && (Math.sign(turns[2]) !== Math.sign(turns[3]))) return true;
  return [[a, b, c], [a, b, d], [c, d, a], [c, d, b]]
    .some(([p, q, r], index) => Math.abs(turns[index]) < epsilon && within(p, q, r));
}

function inside([x, y], ring) {
  return edges(ring).reduce((result, [[ax, ay], [bx, by]]) => {
    if ((ay > y) === (by > y)) return result;
    return x < ax + (bx - ax) * (y - ay) / (by - ay) ? !result : result;
  }, false);
}

function simple(ring) {
  assert.ok(ring.length >= 3 && ring.every(point => point.length === 2 && point.every(Number.isFinite)));
  assert.equal(new Set(ring.map(point => point.join(','))).size, ring.length);
  const lines = edges(ring);
  lines.forEach((edge, i) => {
    const [a, b] = edge;
    const c = lines[(i + 1) % lines.length][1];
    assert.ok(Math.abs(cross(a, b, c)) > epsilon || !within(a, b, c), 'adjacent edges backtrack');
    for (let j = i + 2; j < lines.length; j++) {
      if (i === 0 && j === lines.length - 1) continue;
      assert.ok(!intersects(edge, lines[j]), `edges ${i} and ${j} intersect: ${edge.flat()} / ${lines[j].flat()}`);
    }
  });
  assert.ok(centroid([ring]).area > 0);
}

test('45 original silhouettes have distinct IDs and cutouts', () => {
  assert.ok(SHAPES.length >= 40);
  assert.equal(new Set(SHAPES.map(shape => shape.id)).size, SHAPES.length);
  assert.ok(SHAPES.filter(shape => shape.rings.length > 1).length >= 10);
});

for (const shape of SHAPES) {
  test(`${shape.name} has simple, contained rings and fits through release`, () => {
    const [outline, ...holes] = shape.rings;
    shape.rings.forEach(simple);
    holes.forEach((hole, index) => {
      assert.ok(hole.every(point => inside(point, outline)), 'cutout extends outside the outline');
      const earlier = holes.slice(0, index);
      [outline, ...earlier].forEach(ring => {
        assert.ok(edges(hole).every(a => edges(ring).every(b => !intersects(a, b))), 'cutout edges cross another ring');
      });
      assert.ok(earlier.every(ring => !inside(hole[0], ring) && !inside(ring[0], hole)), 'cutouts overlap');
    });
    const normal = prepare({ shape, mirrored: false });
    const mirrored = prepare({ shape, mirrored: true });
    close(normal.centre.x + mirrored.centre.x, STAGE.width);
    close(normal.centre.y, mirrored.centre.y);
    for (const board of [normal, mirrored]) {
      assert.ok(board.centre.x > board.left && board.centre.x < board.right);
      const stageLeft = (STAGE.width - STAGE.mobileWidth) / 2;
      for (let i = 0; i <= 40; i++) {
        const stand = board.left + (board.width * i) / 40;
        const pointOfContact = [stand, undersideAt(board, stand)];
        assert.ok(edges(board.rings[0]).some(([a, b]) =>
          Math.abs(cross(a, b, pointOfContact)) < epsilon && within(a, b, pointOfContact)),
        'stand tip must touch the actual silhouette');
        const { outcome } = measure(board, stand);
        const motion = releaseMotion(board, stand, outcome);
        if (outcome === 'tip') {
          assert.equal(Math.sign(motion.end.angle), Math.sign(board.centre.x - stand));
          const low = Math.max(...board.rings[0].map(point => posePoint(point, stand, pointOfContact[1], motion.end)[1]));
          close(low, GROUND, 1e-5);
        } else {
          assert.deepEqual(posePoint(pointOfContact, stand, pointOfContact[1], motion.end), pointOfContact);
        }
        for (let sample = 0; sample <= 16; sample++) {
          const pose = sample === 16 ? motion.end : motion.at(sample / 16);
          for (const point of board.rings[0]) {
            const [x, y] = posePoint(point, stand, pointOfContact[1], pose);
            assert.ok(x >= stageLeft && x <= STAGE.width - stageLeft && y >= 0 && y <= GROUND + epsilon,
              `Point ${x}, ${y} leaves stage at stand ${stand} and angle ${pose.angle}`);
          }
        }
      }
    }
  });
}
