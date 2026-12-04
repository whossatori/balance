import {
  ROUNDS, STAGE, GROUND, clamp, prepare, measure, utcDate, nextMidnight,
  dailyGame, unlimitedGame, newSeed, readSeed, seedText, dailyStats, totalScore,
} from './game.mjs';
import { releaseMotion, rotate } from './motion.mjs';
import { openStorage } from './storage.mjs';

const $ = id => document.getElementById(id);
const stage = $('stage');
const diagram = $('diagram');
const outline = $('shape');
const standGraphic = $('stand');
const action = $('action');
const windowCard = $('window');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const narrow = matchMedia('(max-width: 559px)');
const dateLabel = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
});
const rootURL = 'https://balance.satos.cc/';
const storage = openStorage(() => { $('storage-note').hidden = false; });
const dayCache = new Map();
const roundCells = Array.from({ length: ROUNDS }, (_, i) => {
  const cell = document.createElement('li');
  cell.textContent = String(i + 1);
  $('rounds').append(cell);
  return cell;
});

const shared = readSeed(new URL(location.href).searchParams.get('seed'));
let date = utcDate();
let mode = shared ? 'unlimited' : 'daily';
let daily = loadDay(date);
let unlimited = shared ? createUnlimited(shared) : null;
let geometry;
let stand;
let pointer = null;
let view = 0;
let pending = false;
let sound = false;
let audio;

function loadDay(day) {
  const puzzles = dayCache.get(day) ?? dailyGame(day).map(prepare);
  dayCache.set(day, puzzles);
  const saved = storage.read(day);
  const positions = Array.isArray(saved?.positions) ? saved.positions.slice(0, ROUNDS) : [];
  const rounds = [];
  for (const position of positions) {
    const shape = puzzles[rounds.length];
    if (!Number.isFinite(position) || position < shape.left || position > shape.right) break;
    rounds.push({ stand: position, ...measure(shape, position) });
  }
  return { puzzles, rounds, review: rounds.length > 0 && saved?.review === true };
}

function saveDay(game) {
  storage.write(date, { positions: game.rounds.map(round => round.stand), review: game.review });
}

function createUnlimited(seed) {
  return { seed, puzzles: unlimitedGame(seed).map(prepare), rounds: [], review: false };
}

function current() {
  return mode === 'daily' ? daily : unlimited;
}

function displayDate(day) {
  return dateLabel.format(new Date(day + 'T00:00:00Z'));
}

function setViewBox() {
  const width = narrow.matches ? STAGE.mobileWidth : STAGE.width;
  diagram.setAttribute('viewBox', `${(STAGE.width - width) / 2} 0 ${width} ${STAGE.height}`);
}

function paintStand() {
  standGraphic.setAttribute('transform', `translate(${stand} 0)`);
  stage.setAttribute('aria-valuenow', String(Math.round(100 * (stand - geometry.left) / geometry.width)));
}

function paintAngle(angle) {
  const transform = `rotate(${angle * 180 / Math.PI} ${stand} ${geometry.pivot})`;
  outline.setAttribute('transform', transform);
  $('support-rail').setAttribute('transform', transform);
}

function displayCentre(angle) {
  const [x, y] = rotate([geometry.centre.x, geometry.centre.y], stand, geometry.pivot, angle);
  $('centre-line').setAttribute('x1', x);
  $('centre-line').setAttribute('x2', x);
  $('centre-line').setAttribute('y1', y);
  $('centre-dot').setAttribute('cx', x);
  $('centre-dot').setAttribute('cy', y);
  $('reveal').removeAttribute('hidden');
}

function updateStats() {
  const records = new Map(storage.dates().map(day => [day, loadDay(day).rounds]));
  const stats = dailyStats(records, date);
  $('streak').textContent = stats.streak;
  $('best-streak').textContent = stats.bestStreak;
  $('played').textContent = stats.played;
  $('average').textContent = stats.average;
  $('best-score').textContent = stats.bestScore;
  $('unlimited-best').textContent = storage.read('unlimited-best') || 0;
}

function writeURL(seed) {
  const url = new URL(location.href);
  if (seed) url.searchParams.set('seed', seedText(seed));
  else url.searchParams.delete('seed');
  if (url.href !== location.href) history.replaceState(null, '', url);
}

function stopPointer() {
  if (pointer !== null && stage.hasPointerCapture(pointer)) stage.releasePointerCapture(pointer);
  pointer = null;
  stage.classList.remove('dragging');
}

function render({ animate = false, focus = false } = {}) {
  stopPointer();
  view++;
  const game = current();
  const isDaily = mode === 'daily';
  const finished = !game.review && game.rounds.length === ROUNDS;
  const index = game.rounds.length - Number(game.review);
  document.body.classList.toggle('playing', !finished);
  $('daily').setAttribute('aria-pressed', isDaily);
  $('unlimited').setAttribute('aria-pressed', !isDaily);
  $('daily-stats').hidden = !isDaily;
  $('unlimited-stats').hidden = isDaily;
  $('reset').hidden = !isDaily;
  $('game-label').textContent = isDaily ? `${displayDate(date)} · UTC` : 'A shuffled deck of silhouettes';
  $('outside-status').textContent = isDaily ? 'Daily puzzle' : 'Unlimited';
  $('round-label').textContent = finished ? 'Game complete' : `Round ${index + 1} / ${ROUNDS}`;
  $('stage').hidden = finished;
  $('results').hidden = !finished;
  $('copy').hidden = !finished;
  action.hidden = finished && isDaily;
  action.setAttribute('aria-disabled', 'false');
  action.textContent = finished ? 'Play again' : 'Lock in';
  $('copy').textContent = 'Copy result';
  $('controls').hidden = game.review || finished;
  $('round-detail').hidden = true;
  $('reveal').setAttribute('hidden', '');
  roundCells.forEach((cell, i) => {
    const scored = game.rounds[i] && !(animate && i === index && game.review);
    cell.textContent = scored ? game.rounds[i].points : i + 1;
    cell.classList.toggle('scored', Boolean(scored));
    cell.setAttribute('aria-label', scored ? `Round ${i + 1}: ${game.rounds[i].points} points` : `Round ${i + 1}`);
    if (!finished && i === index) cell.setAttribute('aria-current', 'step');
    else cell.removeAttribute('aria-current');
  });
  if (finished) {
    renderResults(game, focus);
    return;
  }

  geometry = game.puzzles[index];
  stage.classList.toggle('locked', game.review);
  stage.setAttribute('aria-disabled', game.review);
  stage.tabIndex = game.review ? -1 : 0;
  stand = game.review ? game.rounds[index].stand : STAGE.width / 2;
  outline.setAttribute('d', geometry.path);
  const wing = clamp((GROUND - geometry.pivot) / 3, 6, 12);
  $('fulcrum').setAttribute('d', `M0 ${geometry.pivot}L${wing} ${GROUND}H${-wing}Z`);
  $('guide').setAttribute('d', `M${geometry.left} 291H${geometry.right}`);
  $('support-rail').setAttribute('d', `M${geometry.left} ${geometry.pivot}H${geometry.right}`);
  $('support-rail').classList.toggle('released', game.review && game.rounds[index].outcome === 'tip');
  paintStand();
  paintAngle(0);
  if (game.review) {
    const round = game.rounds[index];
    const motion = releaseMotion(geometry, stand, round.outcome);
    if (animate && !reduced.matches) {
      $('status').textContent = 'Stand locked';
      action.textContent = 'Locked';
      action.setAttribute('aria-disabled', 'true');
      playMotion(motion, round, index);
    } else {
      paintAngle(motion.end);
      showRound(round, index, motion.end, false);
    }
  } else {
    $('status').textContent = 'Find where it balances.';
    if (focus) announce(`Round ${index + 1} of ${ROUNDS}`);
  }
}

function playMotion(motion, round, index) {
  const rendered = view;
  const start = performance.now();
  function frame(now) {
    if (view !== rendered) return;
    const progress = reduced.matches ? 1 : Math.min(1, (now - start) / motion.duration);
    paintAngle(progress === 1 ? motion.end : motion.at(progress));
    if (progress < 1) requestAnimationFrame(frame);
    else showRound(round, index, motion.end, true);
  }
  requestAnimationFrame(frame);
}

function countUp(element, points, duration) {
  const rendered = view;
  const start = performance.now();
  function frame(now) {
    if (view !== rendered) return;
    const progress = reduced.matches ? 1 : Math.min(1, (now - start) / duration);
    element.textContent = Math.round(points * (1 - (1 - progress) ** 3));
    if (progress < 1) requestAnimationFrame(frame);
  }
  element.textContent = '0';
  requestAnimationFrame(frame);
}

function showRound(round, index, angle, animate) {
  displayCentre(angle);
  const message = { level: 'Balanced', wobble: 'Wobbled and held', tip: 'Tipped' }[round.outcome];
  $('status').textContent = message;
  const points = document.createElement('strong');
  points.textContent = round.points;
  $('round-detail').replaceChildren(`${round.miss.toFixed(1)}% miss · `, points, ' / 100 pts');
  $('round-detail').hidden = false;
  const cell = roundCells[index];
  cell.textContent = round.points;
  cell.classList.add('scored');
  cell.setAttribute('aria-label', `Round ${index + 1}: ${round.points} points`);
  action.textContent = index + 1 === ROUNDS ? 'See result' : 'Next round';
  action.setAttribute('aria-disabled', 'false');
  if (animate) countUp(points, round.points, 365);
  announce(`${message}. ${round.miss.toFixed(1)} percent miss. ${round.points} points.`);
}

function scoreBand(points) {
  if (points >= 90) return 'high';
  if (points >= 50) return 'middle';
  return 'low';
}

function renderResults(game, focus) {
  const total = totalScore(game.rounds);
  $('final-score').textContent = total;
  $('status').textContent = mode === 'daily' ? 'Daily puzzle complete.' : 'Unlimited game complete.';
  $('result-scores').replaceChildren(...game.rounds.map(({ points }, i) => {
    const cell = document.createElement('li');
    cell.textContent = points;
    cell.dataset.band = scoreBand(points);
    cell.setAttribute('aria-label', `Round ${i + 1}: ${points} points`);
    return cell;
  }));
  if (focus) {
    $('result-title').focus({ preventScroll: true });
    announce(`Final score: ${total} out of 500.`);
    if (!reduced.matches) countUp($('final-score'), total, 540);
  }
}

function announce(message) {
  $('announcement').textContent = message;
}

function changeMode(next) {
  if (next === mode) return;
  tick();
  mode = next;
  if (next === 'unlimited') unlimited ??= createUnlimited(newSeed());
  else daily = loadDay(date);
  writeURL(mode === 'unlimited' ? unlimited.seed : null);
  render();
  if (!stage.hidden && !current().review) stage.focus({ preventScroll: true });
}

function commit(game) {
  const fresh = mode === 'daily' ? loadDay(date) : game;
  if (fresh.rounds.length !== game.rounds.length || fresh.review !== game.review) {
    daily = fresh;
    render();
    return;
  }
  const locking = !fresh.review;
  if (locking) fresh.rounds.push({ stand, ...measure(geometry, stand) });
  fresh.review = locking;
  if (mode === 'daily') {
    daily = fresh;
    saveDay(daily);
  } else if (fresh.rounds.length === ROUNDS) {
    storage.write('unlimited-best', Math.max(storage.read('unlimited-best') || 0, totalScore(fresh.rounds)));
  }
  if (locking) playSound(fresh.rounds.at(-1).outcome);
  updateStats();
  const transferFocus = locking && document.activeElement === stage;
  render({ animate: locking, focus: !locking });
  if (transferFocus) action.focus({ preventScroll: true });
}

async function takeAction() {
  if (pending || action.getAttribute('aria-disabled') === 'true' || action.hidden) return;
  if (tick()) return;
  const game = current();
  if (!game.review && game.rounds.length === ROUNDS) {
    unlimited = createUnlimited({ ...game.seed, offset: game.seed.offset + ROUNDS });
    writeURL(unlimited.seed);
    render({ focus: true });
    action.focus({ preventScroll: true });
    return;
  }
  if (mode !== 'daily' || !navigator.locks) {
    commit(game);
    return;
  }

  pending = true;
  const rendered = view;
  const apply = () => {
    if (rendered === view && !tick()) commit(game);
  };
  try {
    await navigator.locks.request(storage.keyFor(date), apply);
  } catch {
    apply();
  } finally {
    pending = false;
  }
}

function moveTo(x) {
  stand = clamp(x, geometry.left, geometry.right);
  paintStand();
}

function movePointer(event) {
  const matrix = diagram.getScreenCTM();
  if (!matrix) return;
  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  moveTo(point.x);
}

stage.addEventListener('pointerdown', event => {
  if (pointer !== null || !event.isPrimary || event.button !== 0 || current().review || pending) return;
  clearTilt();
  windowCard.classList.add('steady');
  pointer = event.pointerId;
  stage.setPointerCapture(pointer);
  stage.classList.add('dragging');
  movePointer(event);
});
stage.addEventListener('pointermove', event => {
  if (event.pointerId === pointer) movePointer(event);
});
stage.addEventListener('pointerup', event => {
  if (event.pointerId !== pointer) return;
  movePointer(event);
  stopPointer();
});
stage.addEventListener('lostpointercapture', event => {
  if (event.pointerId === pointer) stopPointer();
});
stage.addEventListener('pointercancel', event => {
  if (event.pointerId === pointer) stopPointer();
});

document.addEventListener('keydown', event => {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey ||
      document.querySelector('dialog[open]') || pending) return;
  if (event.key === 'Enter' && !event.target.closest?.('button, a, textarea')) {
    event.preventDefault();
    if (!event.repeat) takeAction();
  }
  if (stage.hidden || current().review || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  if (event.target !== stage && event.target.closest?.('button, a, textarea')) return;
  event.preventDefault();
  const step = geometry.width * (event.shiftKey ? 0.05 : 0.01);
  if (event.key === 'Home') moveTo(geometry.left);
  else if (event.key === 'End') moveTo(geometry.right);
  else moveTo(stand + (event.key === 'ArrowLeft' ? -step : step));
});

function clearTilt() {
  windowCard.style.removeProperty('--tilt-x');
  windowCard.style.removeProperty('--tilt-y');
}

windowCard.addEventListener('pointermove', event => {
  if (pointer !== null || reduced.matches || event.pointerType !== 'mouse') return;
  if (event.target.closest('.playfield')) {
    windowCard.classList.add('steady');
    clearTilt();
    return;
  }
  windowCard.classList.remove('steady');
  const rect = windowCard.getBoundingClientRect();
  windowCard.style.setProperty('--tilt-x', `${(0.5 - (event.clientY - rect.top) / rect.height) * 2.6}deg`);
  windowCard.style.setProperty('--tilt-y', `${((event.clientX - rect.left) / rect.width - 0.5) * 2.6}deg`);
});
windowCard.addEventListener('pointerleave', clearTilt);

function playSound(outcome) {
  if (!sound || !audio || audio.state !== 'running') return;
  const start = audio.currentTime;
  const frequencies = outcome === 'level' ? [390, 587] : outcome === 'wobble' ? [320, 430] : [260, 180];
  frequencies.forEach((frequency, i) => {
    const time = start + i * 0.075;
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    tone.frequency.value = frequency;
    volume.gain.setValueAtTime(0.0001, time);
    volume.gain.exponentialRampToValueAtTime(0.055, time + 0.012);
    volume.gain.exponentialRampToValueAtTime(0.0001, time + 0.14);
    tone.connect(volume).connect(audio.destination);
    tone.start(time);
    tone.stop(time + 0.15);
  });
}

$('sound').addEventListener('click', async () => {
  sound = !sound;
  if (sound) {
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      audio ??= new Audio();
      await audio.resume();
      playSound('level');
    } catch {
      sound = false;
      announce('Sound is unavailable.');
    }
  }
  $('sound').setAttribute('aria-pressed', sound);
  $('sound-label').textContent = sound ? 'Sound on' : 'Sound off';
});

async function copyResult() {
  const game = current();
  const url = new URL(rootURL);
  const label = mode === 'daily' ? `Daily ${date}` : `Unlimited ${utcDate()}`;
  if (mode === 'unlimited') url.searchParams.set('seed', seedText(game.seed));
  const squares = { high: '🟩', middle: '🟨', low: '🟥' };
  const blocks = game.rounds.map(round => squares[scoreBand(round.points)]).join('');
  const text = `Balance Point · ${label}\n${totalScore(game.rounds)}/500 ${blocks}\n${url.href}`;
  const rendered = view;
  try {
    await navigator.clipboard.writeText(text);
    if (rendered !== view) return;
    $('copy').textContent = 'Copied';
    announce('Result copied.');
  } catch {
    if (rendered !== view) return;
    $('share-text').value = text;
    $('share-dialog').showModal();
    $('share-text').select();
  }
}

function tick() {
  const now = new Date();
  const today = utcDate(now);
  const changed = today !== date;
  if (changed) {
    date = today;
    daily = loadDay(date);
    if (mode === 'daily') render();
    updateStats();
  }
  const seconds = Math.ceil((nextMidnight(now) - now.getTime()) / 1000);
  $('countdown').textContent = [
    Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60,
  ].map(n => String(n).padStart(2, '0')).join(':');
  return changed && mode === 'daily';
}

$('help').addEventListener('click', () => $('how-to').showModal());
$('daily').addEventListener('click', () => changeMode('daily'));
$('unlimited').addEventListener('click', () => changeMode('unlimited'));
$('copy').addEventListener('click', copyResult);
action.addEventListener('click', takeAction);
narrow.addEventListener('change', setViewBox);
document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
window.addEventListener('storage', event => {
  if (event.key === storage.keyFor(date) || event.key === null) {
    const fresh = loadDay(date);
    if (fresh.rounds.length !== daily.rounds.length || fresh.review !== daily.review ||
        fresh.rounds.some((round, i) => round.stand !== daily.rounds[i]?.stand)) {
      daily = fresh;
      if (mode === 'daily') render();
    }
  }
  updateStats();
});

setViewBox();
updateStats();
render();
tick();
setInterval(tick, 250);
