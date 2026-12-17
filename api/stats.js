import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const supabaseKey = process.env.SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
const supabase = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null;

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  if (!supabase) {
    console.error('Stats Config Error: Missing SUPABASE_URL or SERVICE_ROLE_KEY');
    return res.status(500).json({ error: 'Stats service misconfigured' });
  }

  try {
    const puzzleId = req.query?.puzzleId;
    if (!puzzleId) {
      return res.status(400).json({ error: 'Missing puzzle ID' });
    }

    const { data, error } = await supabase
      .from('community_stats')
      .select('total_players, par_attempts')
      .eq('puzzle_id', puzzleId)
      .single();

    if (error || !data) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json({ totalPlayers: 1, parAttempts: 'N/A' });
    }

    const parNumeric = Number(data.par_attempts);
    const parAttempts = Number.isFinite(parNumeric) ? parNumeric.toFixed(1) : 'N/A';

    res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=30');
    return res.status(200).json({
      totalPlayers: data.total_players,
      parAttempts
    });
  } catch (error) {
    console.error('Stats Fetch Error:', error);
    return res.status(500).json({ error: 'Failed to fetch stats' });
  }
}
