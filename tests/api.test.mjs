import test from 'node:test';
import assert from 'node:assert/strict';
import dailyHandler from '../api/daily.js';
import validateHandler from '../api/validate.js';
import {
  getEasternDateString,
  getDayIndex,
  isPuzzleAllowedForValidation,
  loadPuzzleIndex,
} from '../api/_puzzles.js';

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

test('GET /api/daily returns sanitized, pre-shuffled puzzle with opaque IDs and no-store', async () => {
  const res = await invoke(dailyHandler, { method: 'GET' });
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.match(res.body.puzzleDate, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(res.body.preShuffled, true);
  assert.equal(res.body.items.length, 6);

  for (const item of res.body.items) {
    assert.deepEqual(Object.keys(item).sort(), ['id', 'title']);
    assert.equal('numericValue' in item, false);
    assert.equal('displayValue' in item, false);
  }
});

test('POST /api/validate enforces strict attempt numbers, exact permutations, and malformed input handling', async () => {
  const daily = await invoke(dailyHandler, { method: 'GET' });
  const seq = daily.body.items.map(({ id }) => ({ id }));

  // Valid attempt 1: no revealData unless lucky exact win
  const v1 = await invoke(validateHandler, {
    method: 'POST',
    body: { puzzleId: daily.body.id, attemptSequence: seq, clientAttemptNum: 1 },
  });
  assert.equal(v1.statusCode, 200);
  assert.equal(v1.headers['cache-control'], 'no-store');
  assert.equal(v1.body.revealData, null);

  // Valid attempt 5: reveals full ordered solution
  const v5 = await invoke(validateHandler, {
    method: 'POST',
    body: { puzzleId: daily.body.id, attemptSequence: seq, clientAttemptNum: 5 },
  });
  assert.equal(v5.statusCode, 200);
  assert.equal(v5.body.revealData.length, 6);

  // Invalid clientAttemptNum never fails open
  for (const badAttempt of [undefined, null, '', [], 0, -1, 6, '5', 1.5]) {
    const r = await invoke(validateHandler, {
      method: 'POST',
      body: { puzzleId: daily.body.id, attemptSequence: seq, clientAttemptNum: badAttempt },
    });
    assert.equal(r.statusCode, 400, `Expected 400 for clientAttemptNum=${JSON.stringify(badAttempt)}`);
  }

  // Malformed JSON & hostile types return 400 (never 500)
  assert.equal((await invoke(validateHandler, { method: 'POST', body: '{bad json' })).statusCode, 400);
  assert.equal(
    (await invoke(validateHandler, { method: 'POST', body: { puzzleId: { toString: 1 }, attemptSequence: seq, clientAttemptNum: 1 } })).statusCode,
    400,
  );

  // Duplicate IDs & single-slot probes rejected
  const dupSeq = [...seq.slice(0, 5), seq[0]];
  assert.equal(
    (await invoke(validateHandler, { method: 'POST', body: { puzzleId: daily.body.id, attemptSequence: dupSeq, clientAttemptNum: 1 } })).statusCode,
    400,
  );
  const probeSeq = [seq[0], null, null, null, null, null];
  assert.equal(
    (await invoke(validateHandler, { method: 'POST', body: { puzzleId: daily.body.id, attemptSequence: probeSeq, clientAttemptNum: 1 } })).statusCode,
    400,
  );

  // HTTP method guards
  assert.equal((await invoke(dailyHandler, { method: 'POST' })).statusCode, 405);
  assert.equal((await invoke(validateHandler, { method: 'GET' })).statusCode, 405);
});

test('Future puzzles are blocked from validation', async () => {
  const { puzzles } = loadPuzzleIndex();
  const sample = puzzles[0];

  assert.equal(isPuzzleAllowedForValidation({ ...sample, date: '2099-01-01' }, '2026-12-18'), false);
  assert.equal(isPuzzleAllowedForValidation({ ...sample, date: '2026-12-18' }, '2026-12-18'), true);
  assert.equal(isPuzzleAllowedForValidation({ ...sample, date: '2026-12-17' }, '2026-12-18'), true);

  const todayET = getEasternDateString();
  const futurePuzzle = puzzles.find((p) => p.date > todayET);
  if (futurePuzzle) {
    const seq = futurePuzzle.items.map(({ id }) => ({ id }));
    const r = await invoke(validateHandler, {
      method: 'POST',
      body: { puzzleId: futurePuzzle.id, attemptSequence: seq, clientAttemptNum: 5 },
    });
    assert.equal(r.statusCode, 403);
  }
});

test('Date math stays monotonic across DST transitions and leap years through 2060', () => {
  assert.equal(getDayIndex('2028-02-29') - getDayIndex('2028-02-28'), 1);
  assert.equal(getDayIndex('2028-03-01') - getDayIndex('2028-02-29'), 1);
  assert.equal(getDayIndex('2026-11-02') - getDayIndex('2026-11-01'), 1);
  assert.equal(getDayIndex('2060-03-01') - getDayIndex('2060-02-29'), 1);
  assert.match(getEasternDateString(new Date('2026-03-08T07:30:00Z')), /^\d{4}-\d{2}-\d{2}$/);
});
