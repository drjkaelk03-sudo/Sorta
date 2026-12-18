import { getEasternDateString, resolveDailyPuzzle } from './_puzzles.js';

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
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const puzzleDate = getEasternDateString();
    const puzzle = resolveDailyPuzzle(puzzleDate);

    // Anti-cheat: strip values AND shuffle order before sending to client
    const secureItems = shuffleAvoidingExactOrder(puzzle.items).map(({ id, title }) => ({
      id,
      title
    }));

    return res.status(200).json({
      id: puzzle.id,
      date: puzzle.date,
      puzzleDate,
      title: puzzle.title,
      unit: puzzle.unit,
      topLabel: puzzle.topLabel,
      bottomLabel: puzzle.bottomLabel,
      items: secureItems,
      preShuffled: true
    });
  } catch (err) {
    console.error('Daily Puzzle Error:', err);
    return res.status(500).json({ error: 'Failed to load puzzle' });
  }
}
