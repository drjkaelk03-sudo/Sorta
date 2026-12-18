import { readFileSync } from 'fs';
import { join } from 'path';

const PUZZLES_PATH = join(process.cwd(), 'api', 'puzzles.json');
const EASTERN_DATE_FORMATTER = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

let cachedIndex = null;

export function getEasternDateString(now = new Date()) {
  const parts = EASTERN_DATE_FORMATTER.formatToParts(now);
  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;
  if (!year || !month || !day) {
    throw new Error('Failed to format Eastern date');
  }
  return `${year}-${month}-${day}`;
}

export function getDayIndex(dateString) {
  return Math.floor(Date.parse(`${dateString}T00:00:00Z`) / 86400000);
}

export function loadPuzzleIndex() {
  if (!cachedIndex) {
    const raw = JSON.parse(readFileSync(PUZZLES_PATH, 'utf8'));
    if (!Array.isArray(raw) || raw.length === 0) {
      throw new Error('Puzzle archive is empty or invalid');
    }

    const byDate = new Map();
    const byId = new Map();
    for (const puzzle of raw) {
      if (puzzle && typeof puzzle === 'object') {
        if (typeof puzzle.date === 'string') {
          byDate.set(puzzle.date, puzzle);
        }
        if (puzzle.id !== undefined && puzzle.id !== null) {
          byId.set(String(puzzle.id), puzzle);
        }
      }
    }
    cachedIndex = { puzzles: raw, byDate, byId };
  }
  return cachedIndex;
}

export function isValidPuzzle(puzzle) {
  if (!puzzle || typeof puzzle !== 'object' || !Array.isArray(puzzle.items) || puzzle.items.length !== 6) {
    return false;
  }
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

export function resolveDailyPuzzle(dateString) {
  const { puzzles, byDate } = loadPuzzleIndex();
  const exact = byDate.get(dateString);
  if (exact && isValidPuzzle(exact)) {
    return exact;
  }

  // Fallback rotation strictly draws from already-released puzzles so gap days never leak future puzzles
  const released = puzzles.filter(
    (p) => typeof p?.date === 'string' && p.date <= dateString && isValidPuzzle(p),
  );
  const pool = released.length > 0 ? released : puzzles.filter(isValidPuzzle);
  if (pool.length === 0) {
    throw new Error('No valid puzzles found in archive');
  }

  const dayIndex = getDayIndex(dateString);
  const fallbackIndex = ((dayIndex % pool.length) + pool.length) % pool.length;
  return pool[fallbackIndex];
}

export function isPuzzleAllowedForValidation(puzzle, todayDateString) {
  if (!isValidPuzzle(puzzle)) {
    return false;
  }
  if (typeof puzzle.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(puzzle.date)) {
    return false;
  }
  if (puzzle.date <= todayDateString) {
    return true;
  }
  // Guarantee daily/validate contract consistency even before the archive's first scheduled date
  try {
    return resolveDailyPuzzle(todayDateString).id === puzzle.id;
  } catch {
    return false;
  }
}
