const STATS_KEY = 'sorta_player_stats';
const PROGRESS_KEY = 'sorta_daily_progress';
const CACHE_KEY = 'sorta_daily_cache';
const MUTE_KEY = 'sorta_audio_muted';

const STATS_SCHEMA_VERSION = 2;
const PROGRESS_SCHEMA_VERSION = 1;
const CACHE_SCHEMA_VERSION = 1;
const MAX_ATTEMPTS = 5;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const EASTERN_DATE_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function getClientEasternDateString(now = new Date()) {
  try {
    const parts = EASTERN_DATE_FORMATTER.formatToParts(now);
    const year = parts.find((p) => p.type === 'year')?.value;
    const month = parts.find((p) => p.type === 'month')?.value;
    const day = parts.find((p) => p.type === 'day')?.value;
    if (year && month && day) return `${year}-${month}-${day}`;
  } catch {
    // Fallback below
  }
  return now.toISOString().slice(0, 10);
}

export function getUtcDayIndex(dateString) {
  if (typeof dateString !== 'string' || !ISO_DATE_RE.test(dateString)) return null;
  const ms = Date.parse(`${dateString}T00:00:00Z`);
  if (!Number.isFinite(ms)) return null;
  return Math.floor(ms / 86400000);
}

export function createDefaultStats() {
  return {
    schemaVersion: STATS_SCHEMA_VERSION,
    played: 0,
    wins: 0,
    currentStreak: 0,
    maxStreak: 0,
    lastPlayedPuzzleId: null,
    lastCompletedDate: null,
    distribution: [0, 0, 0, 0, 0],
  };
}

function toNonNegativeInt(value, fallback = 0) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : fallback;
}

function normalizeStats(candidate) {
  if (!candidate || typeof candidate !== 'object') return createDefaultStats();

  const rawDist = Array.isArray(candidate.distribution) ? candidate.distribution : [];
  const distribution = Array.from({ length: MAX_ATTEMPTS }, (_, idx) =>
    toNonNegativeInt(rawDist[idx], 0),
  );

  const played = toNonNegativeInt(candidate.played, 0);
  const wins = Math.min(played, toNonNegativeInt(candidate.wins, 0));
  const currentStreak = toNonNegativeInt(candidate.currentStreak, 0);
  const maxStreak = Math.max(currentStreak, toNonNegativeInt(candidate.maxStreak, 0));
  const lastPlayedPuzzleId =
    typeof candidate.lastPlayedPuzzleId === 'number' && Number.isInteger(candidate.lastPlayedPuzzleId)
      ? candidate.lastPlayedPuzzleId
      : null;
  const lastCompletedDate =
    typeof candidate.lastCompletedDate === 'string' && ISO_DATE_RE.test(candidate.lastCompletedDate)
      ? candidate.lastCompletedDate
      : null;

  return {
    schemaVersion: STATS_SCHEMA_VERSION,
    played,
    wins,
    currentStreak,
    maxStreak,
    lastPlayedPuzzleId,
    lastCompletedDate,
    distribution,
  };
}

export function getPlayerStats() {
  if (typeof window === 'undefined') return createDefaultStats();
  try {
    const raw = window.localStorage.getItem(STATS_KEY);
    if (!raw) return createDefaultStats();
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return createDefaultStats();

    // Migrate legacy v1 { payload, hash } saves cleanly without losing player history
    const source = parsed.payload && typeof parsed.payload === 'object' ? parsed.payload : parsed;
    const normalized = normalizeStats(source);

    if (parsed.schemaVersion !== STATS_SCHEMA_VERSION || 'hash' in parsed) {
      savePlayerStats(normalized);
    }
    return normalized;
  } catch {
    return createDefaultStats();
  }
}

export function savePlayerStats(stats) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STATS_KEY, JSON.stringify(normalizeStats(stats)));
  } catch {
    // Ignore storage quota or private-mode write failures
  }
}

export function recordGameResult(prevStats, { puzzleId, puzzleDate, isWin, attemptsCount }) {
  const prev = normalizeStats(prevStats);

  // Never pollute player stats with emergency offline fallback games
  if (!puzzleDate || !ISO_DATE_RE.test(puzzleDate)) {
    return prev;
  }

  // Idempotent per authoritative puzzleDate: replaying today never double-counts or wipes streak
  if (prev.lastCompletedDate === puzzleDate) {
    return prev;
  }

  if (isWin) {
    let isConsecutive = false;
    const todayIdx = getUtcDayIndex(puzzleDate);
    const prevIdx = getUtcDayIndex(prev.lastCompletedDate);

    if (todayIdx !== null && prevIdx !== null) {
      isConsecutive = todayIdx - prevIdx === 1;
    } else if (prev.lastCompletedDate === null && prev.lastPlayedPuzzleId !== null && typeof puzzleId === 'number') {
      // One-time bridge for v1 saves that only stored lastPlayedPuzzleId
      isConsecutive = prev.lastPlayedPuzzleId === puzzleId - 1;
    }

    const newStreak = isConsecutive ? prev.currentStreak + 1 : 1;
    const clampedIndex = Math.max(0, Math.min(MAX_ATTEMPTS - 1, (attemptsCount || 1) - 1));

    return {
      ...prev,
      played: prev.played + 1,
      wins: prev.wins + 1,
      currentStreak: newStreak,
      maxStreak: Math.max(prev.maxStreak, newStreak),
      lastPlayedPuzzleId: typeof puzzleId === 'number' ? puzzleId : prev.lastPlayedPuzzleId,
      lastCompletedDate: puzzleDate,
      distribution: prev.distribution.map((count, idx) => (idx === clampedIndex ? count + 1 : count)),
    };
  }

  return {
    ...prev,
    played: prev.played + 1,
    currentStreak: 0,
    lastPlayedPuzzleId: typeof puzzleId === 'number' ? puzzleId : prev.lastPlayedPuzzleId,
    lastCompletedDate: puzzleDate,
  };
}

export function isValidPuzzleShape(puzzle) {
  if (!puzzle || typeof puzzle !== 'object') return false;
  if (typeof puzzle.id !== 'number' || !Number.isInteger(puzzle.id)) return false;
  if (typeof puzzle.title !== 'string' || puzzle.title.length === 0) return false;
  if (!Array.isArray(puzzle.items) || puzzle.items.length !== 6) return false;

  const seenIds = new Set();
  for (const item of puzzle.items) {
    if (!item || typeof item.id !== 'string' || item.id.length === 0 || seenIds.has(item.id)) {
      return false;
    }
    if (typeof item.title !== 'string' || item.title.length === 0) {
      return false;
    }
    seenIds.add(item.id);
  }
  return true;
}

export function loadDailyProgress(puzzle) {
  if (typeof window === 'undefined' || !isValidPuzzleShape(puzzle) || !puzzle.puzzleDate) return null;
  try {
    const raw = window.localStorage.getItem(PROGRESS_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw);

    if (
      !saved ||
      typeof saved !== 'object' ||
      saved.schemaVersion !== PROGRESS_SCHEMA_VERSION ||
      saved.puzzleDate !== puzzle.puzzleDate ||
      saved.puzzleId !== puzzle.id
    ) {
      return null;
    }

    if (!['playing', 'won', 'lost'].includes(saved.gameState)) return null;
    if (!Array.isArray(saved.sequenceIds) || saved.sequenceIds.length !== puzzle.items.length) return null;

    const puzzleItemById = new Map(puzzle.items.map((item) => [item.id, item]));
    const seenSeqIds = new Set();
    for (const id of saved.sequenceIds) {
      if (typeof id !== 'string' || !puzzleItemById.has(id) || seenSeqIds.has(id)) return null;
      seenSeqIds.add(id);
    }

    if (!Array.isArray(saved.attempts) || saved.attempts.length > MAX_ATTEMPTS) return null;
    const normalizedAttempts = [];
    for (const att of saved.attempts) {
      if (
        !att ||
        typeof att !== 'object' ||
        !Number.isInteger(att.attemptNumber) ||
        !Number.isInteger(att.exactMatches) ||
        att.exactMatches < 0 ||
        att.exactMatches > puzzle.items.length ||
        !Array.isArray(att.sequenceIds) ||
        att.sequenceIds.length !== puzzle.items.length ||
        att.sequenceIds.some((id) => typeof id !== 'string' || !puzzleItemById.has(id))
      ) {
        return null;
      }
      normalizedAttempts.push({
        attemptNumber: att.attemptNumber,
        exactMatches: att.exactMatches,
        sequence: att.sequenceIds.map((id) => ({ id })),
      });
    }

    const revealById = new Map();
    const trueRankById = new Map();
    if (Array.isArray(saved.revealData) && saved.revealData.length === puzzle.items.length) {
      saved.revealData.forEach((entry, idx) => {
        if (entry && typeof entry.id === 'string' && puzzleItemById.has(entry.id)) {
          revealById.set(entry.id, entry);
          trueRankById.set(entry.id, idx + 1);
        }
      });
    }

    // If game was finished without valid reveal data, treat as corrupt and start fresh
    if (saved.gameState !== 'playing' && revealById.size !== puzzle.items.length) {
      return null;
    }

    const sequence = saved.sequenceIds.map((id) => {
      const base = puzzleItemById.get(id);
      const revealed = revealById.get(id);
      if (revealed) {
        return {
          ...base,
          displayValue: revealed.displayValue,
          numericValue: revealed.numericValue,
          trueRank: trueRankById.get(id) || 0,
        };
      }
      return { ...base };
    });

    return {
      sequence,
      attempts: normalizedAttempts,
      gameState: saved.gameState,
      revealData: revealById.size === puzzle.items.length ? saved.revealData : null,
    };
  } catch {
    return null;
  }
}

export function saveDailyProgress({ puzzleDate, puzzleId, sequence, attempts, gameState, revealData }) {
  if (typeof window === 'undefined' || !puzzleDate || !ISO_DATE_RE.test(puzzleDate)) return;
  try {
    const payload = {
      schemaVersion: PROGRESS_SCHEMA_VERSION,
      puzzleDate,
      puzzleId,
      sequenceIds: sequence.map((item) => item.id),
      attempts: attempts.map((att) => ({
        attemptNumber: att.attemptNumber,
        exactMatches: att.exactMatches,
        sequenceIds: att.sequence.map((item) => item.id),
      })),
      gameState,
      revealData: Array.isArray(revealData) ? revealData : null,
    };
    window.localStorage.setItem(PROGRESS_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private-mode write failures
  }
}

export function saveCachedDailyPuzzle(puzzle) {
  if (typeof window === 'undefined' || !isValidPuzzleShape(puzzle) || !puzzle.puzzleDate) return;
  try {
    window.localStorage.setItem(
      CACHE_KEY,
      JSON.stringify({
        schemaVersion: CACHE_SCHEMA_VERSION,
        puzzleDate: puzzle.puzzleDate,
        puzzle,
      }),
    );
  } catch {
    // Ignore storage quota or private-mode write failures
  }
}

export function getCachedDailyPuzzle(expectedEasternDate = getClientEasternDateString()) {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      parsed.schemaVersion !== CACHE_SCHEMA_VERSION ||
      parsed.puzzleDate !== expectedEasternDate ||
      !isValidPuzzleShape(parsed.puzzle)
    ) {
      return null;
    }
    return parsed.puzzle;
  } catch {
    return null;
  }
}

export function getAudioMuted() {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(MUTE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveAudioMuted(muted) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(MUTE_KEY, muted ? 'true' : 'false');
  } catch {
    // Ignore storage write failures
  }
}
