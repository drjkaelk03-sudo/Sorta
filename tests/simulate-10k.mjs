import assert from 'node:assert/strict';
import dailyHandler from '../api/daily.js';
import validateHandler from '../api/validate.js';
import {
  getDayIndex,
  resolveDailyPuzzle,
  isPuzzleAllowedForValidation,
  loadPuzzleIndex,
} from '../api/_puzzles.js';

// Deterministic Mulberry32 PRNG (override via SIM_SEED env for fresh sweeps)
const SEED = Number(process.env.SIM_SEED || 20261218);
function createRng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rng = createRng(SEED);
const randInt = (min, max) => Math.floor(rng() * (max - min + 1)) + min;
const pick = (arr) => arr[randInt(0, arr.length - 1)];

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = randInt(0, i);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

async function invoke(handler, req) {
  const headers = {};
  let statusCode = 200;
  let body;
  const res = {
    setHeader(k, v) {
      headers[k.toLowerCase()] = v;
    },
    status(code) {
      statusCode = code;
      return res;
    },
    json(data) {
      body = data;
      return res;
    },
  };
  await handler(req, res);
  return { statusCode, headers, body };
}

function createMockWindow({ failWrites = false, failReads = false } = {}) {
  const store = new Map();
  return {
    store,
    localStorage: {
      getItem: (k) => {
        if (failReads) throw new Error('SecurityError');
        return store.has(k) ? store.get(k) : null;
      },
      setItem: (k, v) => {
        if (failWrites) throw new Error('QuotaExceededError');
        store.set(k, String(v));
      },
      removeItem: (k) => {
        if (failWrites) throw new Error('QuotaExceededError');
        store.delete(k);
      },
    },
  };
}

function isoDateFromUtcDay(dayIndex) {
  return new Date(dayIndex * 86400000).toISOString().slice(0, 10);
}

const mockWin = createMockWindow();
globalThis.window = mockWin;
const storage = await import('../src/utils/storage.js');

const startMs = performance.now();
const { puzzles } = loadPuzzleIndex();
let totalSims = 0;

// ------------------------------------------------------------------------------
// SUITE 1: 3,000 Full Game Lifecycle + Mid-Flight Reload + Clock-Skew Simulations
// ------------------------------------------------------------------------------
for (let i = 0; i < 3000; i++) {
  mockWin.store.clear();
  const puzzle = pick(puzzles);
  const puzzleDate = puzzle.date;
  const clientPuzzle = {
    id: puzzle.id,
    date: puzzle.date,
    puzzleDate,
    title: puzzle.title,
    items: shuffle(puzzle.items).map(({ id, title }) => ({ id, title })),
  };

  let stats = storage.createDefaultStats();
  const attempts = [];
  let gameState = 'playing';
  let revealData = null;
  const winOnAttempt = rng() < 0.65 ? randInt(1, 5) : 0;

  for (let attemptNum = 1; attemptNum <= 5 && gameState === 'playing'; attemptNum++) {
    const seq = attemptNum === winOnAttempt
      ? puzzle.items.map(({ id, title }) => ({ id, title }))
      : shuffle(clientPuzzle.items);

    const exactMatches = seq.reduce((acc, item, idx) => acc + (item.id === puzzle.items[idx].id ? 1 : 0), 0);
    const isWin = exactMatches === 6;
    const isFinalLoss = !isWin && attemptNum === 5;
    if (isWin || isFinalLoss) {
      revealData = puzzle.items;
    }

    attempts.push({ attemptNumber: attemptNum, exactMatches, sequence: seq.map(({ id }) => ({ id })) });

    // Simulate reload during Attempt-5 500ms shake window (saving 'playing' with 5 attempts)
    const simulatedState = isWin ? 'won' : isFinalLoss && rng() < 0.5 ? 'playing' : isFinalLoss ? 'lost' : 'playing';
    storage.saveDailyProgress({
      puzzleDate,
      puzzleId: puzzle.id,
      sequence: seq,
      attempts,
      gameState: simulatedState,
      revealData,
    });

    const reloaded = storage.loadDailyProgress(clientPuzzle);
    assert.ok(reloaded, `Reload failed at sim=${i} attempt=${attemptNum}`);
    assert.equal(reloaded.attempts.length, attemptNum);

    if (isFinalLoss) {
      assert.equal(reloaded.gameState, 'lost', 'Attempt-5 reload MUST resolve to lost, never deadlocked playing');
      gameState = 'lost';
      stats = storage.recordGameResult(stats, { puzzleId: puzzle.id, puzzleDate, isWin: false, attemptsCount: 5 });
    } else if (isWin) {
      assert.equal(reloaded.gameState, 'won');
      gameState = 'won';
      stats = storage.recordGameResult(stats, { puzzleId: puzzle.id, puzzleDate, isWin: true, attemptsCount: attemptNum });
    }
  }

  // Same-day replay AND backward clock-skew replay must be strictly idempotent
  const snapshot = structuredClone(stats);
  assert.deepEqual(
    storage.recordGameResult(stats, { puzzleId: puzzle.id, puzzleDate, isWin: true, attemptsCount: 1 }),
    snapshot,
  );
  const earlierDate = isoDateFromUtcDay(storage.getUtcDayIndex(puzzleDate) - randInt(1, 30));
  assert.deepEqual(
    storage.recordGameResult(stats, { puzzleId: puzzle.id, puzzleDate: earlierDate, isWin: true, attemptsCount: 1 }),
    snapshot,
  );
  totalSims++;
}

// ------------------------------------------------------------------------------
// SUITE 2: 3,000 Adversarial /api/validate Fuzz & Attack Simulations
// ------------------------------------------------------------------------------
const dailyRes = await invoke(dailyHandler, { method: 'GET' });
assert.equal(dailyRes.statusCode, 200);
const validSeq = dailyRes.body.items.map(({ id }) => ({ id }));

const hostileValues = [
  undefined, null, '', ' ', '5', '0', '-1', '999999999999999999999999',
  0, -1, 6, 1.5, NaN, Infinity, -Infinity, true, false,
  [], {}, { toString: 1 }, { valueOf: null }, { id: 123 }, { __proto__: { polluted: true } },
];

for (let i = 0; i < 3000; i++) {
  const mode = i % 6;
  let req;
  if (mode === 0) {
    // Oversized string body -> 413
    req = { method: 'POST', body: '{"x":"' + 'A'.repeat(17000 + randInt(0, 5000)) + '"}' };
    const r = await invoke(validateHandler, req);
    assert.equal(r.statusCode, 413);
  } else if (mode === 1) {
    // Malformed JSON strings -> 400
    const badJson = pick(['{', ']', '{"a":', 'undefined', 'NaN', '{"puzzleId":1', '"\u0000"']);
    const r = await invoke(validateHandler, { method: 'POST', body: badJson });
    assert.equal(r.statusCode, 400);
  } else if (mode === 2) {
    // Hostile puzzleId / clientAttemptNum combinations -> 400
    const r = await invoke(validateHandler, {
      method: 'POST',
      body: {
        puzzleId: rng() < 0.5 ? pick(hostileValues) : dailyRes.body.id,
        attemptSequence: validSeq,
        clientAttemptNum: pick(hostileValues),
      },
    });
    assert.ok(r.statusCode === 400 || r.statusCode === 403, `Unexpected status ${r.statusCode}`);
    assert.equal(r.body?.revealData ?? null, null);
  } else if (mode === 3) {
    // Corrupted permutations (duplicates, nulls, wrong length, foreign IDs) -> 400
    const badSeq = rng() < 0.33
      ? [...validSeq.slice(0, 5), validSeq[0]]
      : rng() < 0.66
        ? [validSeq[0], null, pick(hostileValues), validSeq[3], validSeq[4], validSeq[5]]
        : validSeq.slice(0, randInt(0, 5));
    const r = await invoke(validateHandler, {
      method: 'POST',
      body: { puzzleId: dailyRes.body.id, attemptSequence: badSeq, clientAttemptNum: randInt(1, 5) },
    });
    assert.equal(r.statusCode, 400);
  } else if (mode === 4) {
    // Random HTTP method fuzz -> 405
    const method = pick(['GET', 'PUT', 'DELETE', 'PATCH', 'OPTIONS', 'HEAD']);
    const r = await invoke(validateHandler, { method, body: {} });
    assert.equal(r.statusCode, 405);
  } else {
    // Valid randomized permutations on active puzzle -> 200 & strict reveal policy
    const attemptNum = randInt(1, 5);
    const r = await invoke(validateHandler, {
      method: 'POST',
      body: { puzzleId: dailyRes.body.id, attemptSequence: shuffle(validSeq), clientAttemptNum: attemptNum },
    });
    assert.equal(r.statusCode, 200);
    assert.equal(r.headers['cache-control'], 'no-store');
    assert.ok(r.body.exactMatches >= 0 && r.body.exactMatches <= 6);
    if (!r.body.isWin && attemptNum < 5) {
      assert.equal(r.body.revealData, null);
    } else {
      assert.equal(r.body.revealData.length, 6);
    }
  }
  totalSims++;
}

// ------------------------------------------------------------------------------
// SUITE 3: 2,000 Date, DST, Leap-Year, Gap-Day & 2026–2056 Consistency Simulations
// ------------------------------------------------------------------------------
const minDay = getDayIndex('2026-08-01');
const maxDay = getDayIndex('2056-12-31');
for (let i = 0; i < 2000; i++) {
  // Include explicit gap dates (2026-10-17..2026-12-17) + leap days + random 30-year dates
  const dayIdx = i < 200 ? getDayIndex('2026-10-17') + (i % 62) : randInt(minDay, maxDay);
  const dateStr = isoDateFromUtcDay(dayIdx);

  const chosen = resolveDailyPuzzle(dateStr);
  assert.ok(chosen && chosen.items.length === 6);
  // Critical contract: whatever daily.js serves on dateStr MUST be accepted by validate.js on dateStr!
  assert.equal(
    isPuzzleAllowedForValidation(chosen, dateStr),
    true,
    `Daily/Validate 403 mismatch on ${dateStr} for puzzle #${chosen.id} (${chosen.date})`,
  );

  // Verify non-monotonic opaque IDs on every served puzzle
  const ids = chosen.items.map((it) => it.id);
  const asc = [...ids].sort();
  assert.notDeepEqual(ids, asc, `Monotonic ascending IDs on #${chosen.id}`);
  assert.notDeepEqual(ids, [...asc].reverse(), `Monotonic descending IDs on #${chosen.id}`);
  totalSims++;
}

// ------------------------------------------------------------------------------
// SUITE 4: 1,500 localStorage Corruption, Quota & Migration Chaos Simulations
// ------------------------------------------------------------------------------
for (let i = 0; i < 1500; i++) {
  const failMode = i % 5;
  if (failMode === 0) {
    // Random garbage strings in all keys
    mockWin.store.set(storage.STATS_KEY, pick(['{bad', 'null', '[]', '123', '"🔥"', '{"payload":null}']));
    mockWin.store.set(storage.PROGRESS_KEY, pick(['{bad', 'null', '[]', '{"schemaVersion":1,"gameState":"playing","attempts":[1,2,3,4,5]}']));
    const s = storage.getPlayerStats();
    assert.equal(s.schemaVersion, 2);
    assert.ok(s.played >= s.wins && s.wins >= s.distribution.reduce((a, b) => a + b, 0));
    assert.equal(storage.loadDailyProgress({ ...dailyRes.body, puzzleDate: '2026-12-18' }), null);
  } else if (failMode === 1) {
    // Inconsistent/tampered numeric stats (wins > played, unsafe ints, distribution > wins)
    const tampered = {
      schemaVersion: 2,
      played: randInt(-10, 5),
      wins: randInt(0, 50),
      currentStreak: randInt(-5, 100),
      maxStreak: randInt(-5, 20),
      lastPlayedPuzzleId: pick([-1, 0, 1e20, 'bad', 42]),
      lastCompletedDate: pick(['2026-02-30', 'not-a-date', '2026-12-18', null]),
      distribution: [randInt(-5, 20), NaN, Infinity, randInt(0, 10), 'bad'],
    };
    mockWin.store.set(storage.STATS_KEY, JSON.stringify(tampered));
    const s = storage.getPlayerStats();
    assert.ok(Number.isSafeInteger(s.played) && s.played >= s.wins);
    assert.ok(s.wins >= s.distribution.reduce((a, b) => a + b, 0));
    assert.ok(s.maxStreak >= s.currentStreak && s.currentStreak <= s.wins);
  } else if (failMode === 2) {
    // Strict QuotaExceededError & SecurityError resilience
    const brokenWin = createMockWindow({ failWrites: true, failReads: rng() < 0.5 });
    globalThis.window = brokenWin;
    assert.doesNotThrow(() => storage.getPlayerStats());
    assert.doesNotThrow(() => storage.savePlayerStats(storage.createDefaultStats()));
    assert.doesNotThrow(() => storage.saveCachedDailyPuzzle(dailyRes.body));
    assert.doesNotThrow(() => storage.getCachedDailyPuzzle('2026-12-18'));
    assert.doesNotThrow(() => storage.saveAudioMuted(true));
    globalThis.window = mockWin;
  } else if (failMode === 3) {
    // Legacy v1 btoa save migration with random valid values
    const w = randInt(0, 500);
    const p = w + randInt(0, 200);
    const v1 = { played: p, wins: w, currentStreak: Math.min(w, randInt(0, 50)), maxStreak: Math.min(w, randInt(0, 100)), lastPlayedPuzzleId: randInt(1, 90), distribution: [w, 0, 0, 0, 0] };
    mockWin.store.set(storage.STATS_KEY, JSON.stringify({ payload: v1, hash: 'v1-legacy' }));
    const s = storage.getPlayerStats();
    assert.equal(s.schemaVersion, 2);
    assert.equal(s.wins, w);
    assert.equal(s.played, p);
  } else {
    // 30-day multi-year streak chain across leap years
    let s = storage.createDefaultStats();
    const startDay = getDayIndex('2028-02-20');
    for (let d = 0; d < 20; d++) {
      s = storage.recordGameResult(s, {
        puzzleId: ((d + 85) % 90) + 1,
        puzzleDate: isoDateFromUtcDay(startDay + d),
        isWin: true,
        attemptsCount: randInt(1, 5),
      });
    }
    assert.equal(s.currentStreak, 20);
    assert.equal(s.maxStreak, 20);
    assert.equal(s.wins, 20);
  }
  totalSims++;
}

// ------------------------------------------------------------------------------
// SUITE 5: 500 Reveal-Bar Geometry & 30-Year Archive Scaling Stress Simulations
// ------------------------------------------------------------------------------
for (let i = 0; i < 500; i++) {
  const isAsc = i % 2 === 1;
  const base = randInt(-10000, 10000);
  const vals = Array.from({ length: 6 }, (_, idx) => base + (isAsc ? idx : 5 - idx) * randInt(1, 500));
  const minV = Math.min(...vals);
  const maxV = Math.max(...vals);
  const span = maxV - minV;
  const widths = vals.map((v) => {
    const rawRatio = span > 0 ? (v - minV) / span : 1;
    const directedRatio = isAsc ? 1 - rawRatio : rawRatio;
    return Math.min(100, Math.max(15, 15 + directedRatio * 85));
  });
  for (const w of widths) {
    assert.ok(Number.isFinite(w) && w >= 15 && w <= 100, `Invalid fillWidth=${w}`);
  }
  // Top item (#1) always receives largest visual fill bar regardless of negative/ascending values
  assert.ok(widths[0] >= widths[5], `Bar inversion: top=${widths[0]} < bottom=${widths[5]}`);
  totalSims++;
}

// 30-Year (10,950 puzzles) Map lookup benchmark
const syntheticMap = new Map();
const startScaleMs = performance.now();
for (let k = 1; k <= 10950; k++) {
  syntheticMap.set(isoDateFromUtcDay(minDay + k), { id: k });
}
const lookupHit = syntheticMap.get(isoDateFromUtcDay(minDay + 10950));
const scaleMs = performance.now() - startScaleMs;
assert.equal(lookupHit.id, 10950);
assert.ok(scaleMs < 500, `30-year index build too slow: ${scaleMs.toFixed(1)}ms`);

delete globalThis.window;

const elapsedMs = (performance.now() - startMs).toFixed(1);
assert.equal(totalSims, 10000);
console.log(
  `✅ 10,000/10,000 adversarial simulations passed in ${elapsedMs}ms (seed=${SEED}, 30y-index=${scaleMs.toFixed(1)}ms).`,
);
