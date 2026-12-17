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

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    if (!body || typeof body !== 'object') {
      return res.status(400).json({ error: 'Invalid request body' });
    }

    const { puzzleId, attemptSequence, clientAttemptNum } = body;
    const puzzles = loadPuzzles();
    const puzzle = puzzles.find((p) => String(p.id) === String(puzzleId));

    if (!puzzle) {
      return res.status(400).json({ error: 'Puzzle not found' });
    }

    if (!Array.isArray(attemptSequence) || attemptSequence.length !== puzzle.items.length) {
      return res.status(400).json({ error: 'Invalid attempt sequence' });
    }

    // Grade sequence safely
    let exactMatches = 0;
    for (let i = 0; i < puzzle.items.length; i++) {
      if (attemptSequence[i]?.id === puzzle.items[i].id) {
        exactMatches++;
      }
    }

    const isWin = exactMatches === puzzle.items.length;
    const parsedAttempt = Number(clientAttemptNum);
    const attemptNum = Number.isInteger(parsedAttempt) && parsedAttempt >= 1 ? parsedAttempt : 5;
    const gameOver = isWin || attemptNum >= 5;

    return res.status(200).json({
      exactMatches,
      isWin,
      revealData: gameOver ? puzzle.items : null
    });
  } catch (err) {
    console.error('Validation Error:', err);
    return res.status(500).json({ error: 'Validation failed' });
  }
}
