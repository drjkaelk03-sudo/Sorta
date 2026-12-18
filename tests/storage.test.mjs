import test from 'node:test';
import assert from 'node:assert/strict';

function createMockWindow() {
  const store = new Map();
  return {
    store,
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => {
        store.set(k, String(v));
      },
      removeItem: (k) => {
        store.delete(k);
      },
    },
  };
}

test('storage migrates v1 saves, preserves date streaks across leap years/wraps, and handles quota errors', async () => {
  const mockWin = createMockWindow();
  globalThis.window = mockWin;

  const {
    getPlayerStats,
    recordGameResult,
    saveDailyProgress,
    loadDailyProgress,
    saveCachedDailyPuzzle,
    getCachedDailyPuzzle,
  } = await import('../src/utils/storage.js');

  // Legacy v1 migration
  const v1 = {
    played: 5,
    wins: 4,
    currentStreak: 2,
    maxStreak: 3,
    lastPlayedPuzzleId: 60,
    distribution: [1, 2, 1, 0, 0],
  };
  mockWin.store.set('sorta_player_stats', JSON.stringify({ payload: v1, hash: 'legacy' }));
  const migrated = getPlayerStats();
  assert.equal(migrated.schemaVersion, 2);
  assert.equal(migrated.wins, 4);
  assert.equal(migrated.currentStreak, 2);

  // Consecutive win + idempotent same-day replay
  const day1 = recordGameResult(migrated, {
    puzzleId: 61,
    puzzleDate: '2026-12-18',
    isWin: true,
    attemptsCount: 2,
  });
  assert.equal(day1.currentStreak, 3);
  assert.equal(day1.wins, 5);
  assert.deepEqual(
    recordGameResult(day1, { puzzleId: 61, puzzleDate: '2026-12-18', isWin: true, attemptsCount: 1 }),
    day1,
  );

  // Leap year + archive wraparound (#90 -> #1)
  const leap1 = recordGameResult(
    { ...day1, played: 15, wins: 10, lastCompletedDate: '2028-02-28', lastPlayedPuzzleId: 90, currentStreak: 10, maxStreak: 10 },
    { puzzleId: 1, puzzleDate: '2028-02-29', isWin: true, attemptsCount: 3 },
  );
  assert.equal(leap1.currentStreak, 11);
  const leap2 = recordGameResult(leap1, { puzzleId: 2, puzzleDate: '2028-03-01', isWin: true, attemptsCount: 1 });
  assert.equal(leap2.currentStreak, 12);

  // Missed day resets streak; emergency puzzle (puzzleDate: null) is ignored
  const missed = recordGameResult(leap2, { puzzleId: 4, puzzleDate: '2028-03-03', isWin: true, attemptsCount: 4 });
  assert.equal(missed.currentStreak, 1);
  assert.equal(missed.maxStreak, 12);
  assert.deepEqual(recordGameResult(missed, { puzzleId: 999, puzzleDate: null, isWin: true, attemptsCount: 1 }), missed);

  // Daily progress save/restore + date isolation
  const samplePuzzle = {
    id: 61,
    puzzleDate: '2026-12-18',
    title: 'Test Puzzle',
    items: ['a1b2c3d4', 'f0e1d2c3', '11223344', '99887766', 'deadbeef', 'cafebabe'].map((id) => ({
      id,
      title: `Item ${id}`,
    })),
  };
  saveDailyProgress({
    puzzleDate: '2026-12-18',
    puzzleId: 61,
    sequence: samplePuzzle.items,
    attempts: [{ attemptNumber: 1, exactMatches: 2, sequence: samplePuzzle.items }],
    gameState: 'playing',
    revealData: null,
  });
  const restored = loadDailyProgress(samplePuzzle);
  assert.equal(restored.attempts.length, 1);
  assert.equal(loadDailyProgress({ ...samplePuzzle, puzzleDate: '2026-12-19' }), null);

  // QuotaExceededError never throws
  mockWin.localStorage.setItem = () => {
    throw new Error('QuotaExceededError');
  };
  assert.doesNotThrow(() => saveCachedDailyPuzzle(samplePuzzle));
  assert.equal(getCachedDailyPuzzle('2026-12-18'), null);

  delete globalThis.window;
});
