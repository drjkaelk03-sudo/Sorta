import { getEasternDateString, isPuzzleAllowedForValidation, loadPuzzleIndex } from './_puzzles.js';

const MAX_BODY_BYTES = 16384;

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    let body = req.body;
    if (typeof body === 'string') {
      if (body.length > MAX_BODY_BYTES) {
        return res.status(413).json({ error: 'Request payload too large' });
      }
      try {
        body = JSON.parse(body);
      } catch {
        return res.status(400).json({ error: 'Invalid JSON body' });
      }
    }

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return res.status(400).json({ error: 'Invalid request body' });
    }

    const puzzleId = Object.hasOwn(body, 'puzzleId') ? body.puzzleId : undefined;
    const attemptSequence = Object.hasOwn(body, 'attemptSequence') ? body.attemptSequence : undefined;
    const clientAttemptNum = Object.hasOwn(body, 'clientAttemptNum') ? body.clientAttemptNum : undefined;

    const isValidPuzzleId =
      (typeof puzzleId === 'number' && Number.isSafeInteger(puzzleId) && puzzleId > 0) ||
      (typeof puzzleId === 'string' && /^\d{1,12}$/.test(puzzleId) && Number(puzzleId) > 0);

    if (!isValidPuzzleId) {
      return res.status(400).json({ error: 'Invalid puzzleId' });
    }

    if (
      typeof clientAttemptNum !== 'number' ||
      !Number.isInteger(clientAttemptNum) ||
      clientAttemptNum < 1 ||
      clientAttemptNum > 5
    ) {
      return res.status(400).json({ error: 'Invalid clientAttemptNum' });
    }

    const { byId } = loadPuzzleIndex();
    const puzzle = byId.get(String(puzzleId));

    if (!puzzle) {
      return res.status(400).json({ error: 'Puzzle not found' });
    }

    const todayET = getEasternDateString();
    if (!isPuzzleAllowedForValidation(puzzle, todayET)) {
      return res.status(403).json({ error: 'Puzzle is not yet available' });
    }

    if (!Array.isArray(attemptSequence) || attemptSequence.length !== puzzle.items.length) {
      return res.status(400).json({ error: 'Invalid attempt sequence' });
    }

    const validIds = new Set(puzzle.items.map((item) => item.id));
    const seenIds = new Set();
    for (const entry of attemptSequence) {
      if (
        !entry ||
        typeof entry !== 'object' ||
        Array.isArray(entry) ||
        !Object.hasOwn(entry, 'id') ||
        typeof entry.id !== 'string'
      ) {
        return res.status(400).json({ error: 'Invalid attempt sequence item' });
      }
      if (!validIds.has(entry.id) || seenIds.has(entry.id)) {
        return res.status(400).json({ error: 'Attempt sequence must include each puzzle item exactly once' });
      }
      seenIds.add(entry.id);
    }

    let exactMatches = 0;
    for (let i = 0; i < puzzle.items.length; i++) {
      if (attemptSequence[i].id === puzzle.items[i].id) {
        exactMatches++;
      }
    }

    const isWin = exactMatches === puzzle.items.length;
    const gameOver = isWin || clientAttemptNum === 5;

    return res.status(200).json({
      exactMatches,
      isWin,
      revealData: gameOver
        ? puzzle.items.map(({ id, title, displayValue, numericValue }) => ({
            id,
            title,
            displayValue,
            numericValue,
          }))
        : null,
    });
  } catch (err) {
    console.error('Validation Error:', err);
    return res.status(500).json({ error: 'Validation failed' });
  }
}
