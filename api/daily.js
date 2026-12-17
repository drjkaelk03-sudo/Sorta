import { readFileSync } from 'fs';
import { join } from 'path';

const PUZZLES_PATH = join(process.cwd(), 'api', 'puzzles.json');
let cachedPuzzles = null;

function loadPuzzles() {
  if (!cachedPuzzles) {
    cachedPuzzles = JSON.parse(readFileSync(PUZZLES_PATH, 'utf8'));
  }
  return cachedPuzzles;
}

function shuffleAvoidingExactOrder(items) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  if (arr.length > 1 && arr.every((item, idx) => item.id === items[idx].id)) {
    [arr[0], arr[1]] = [arr[1], arr[0]];
  }
  return arr;
}

export default function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const puzzles = loadPuzzles();
    const dateString = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

    // Prefer exact scheduled date; if schedule expired, deterministically cycle by day
    const dayIndex = Math.floor(Date.parse(`${dateString}T00:00:00Z`) / 86400000);
    const fallbackIndex = ((dayIndex % puzzles.length) + puzzles.length) % puzzles.length;
    let puzzle = puzzles.find((p) => p.date === dateString) || puzzles[fallbackIndex];

    // Integrity check
    const idSet = new Set();
    let isCorrupted = !Array.isArray(puzzle?.items) || puzzle.items.length !== 6;
    if (!isCorrupted) {
      for (const item of puzzle.items) {
        if (!item?.id || idSet.has(item.id)) {
          isCorrupted = true;
          break;
        }
        idSet.add(item.id);
      }
    }

    if (isCorrupted) {
      console.error(`CRITICAL: Puzzle data corrupted for date: ${dateString}`);
      puzzle = puzzles[0];
    }

    // Anti-cheat: strip values AND shuffle order before sending to client
    const secureItems = shuffleAvoidingExactOrder(puzzle.items).map(({ id, title }) => ({
      id,
      title
    }));

    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ ...puzzle, items: secureItems, preShuffled: true });
  } catch {
    return res.status(500).json({ error: 'Failed to load puzzle' });
  }
}
