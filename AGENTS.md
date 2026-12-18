# Sorta — Repository Guidelines & Permanent Invariants

## Architecture
- **Frontend:** Vite + React (`src/`) deployed as static assets on Vercel.
- **API:** Stateless Vercel Functions (`api/daily.js`, `api/validate.js`) reading `api/puzzles.json` via `api/_puzzles.js`.
- **Content Pipeline:** Offline 2-stage human-in-the-loop workflow (`tools/generator.py` → gitignored `review_queue.json` → `tools/publish.py` → `api/puzzles.json`).

## Permanent Invariants (Do Not Break)
1. **Zero Database / Dormant Supabase:** Do not add Supabase dependencies, `/api/stats`, `/api/telemetry`, or client tracking IDs (`sorta_anon_id`).
2. **Zero Answer Spoilers:**
   - `/api/daily` strips `numericValue`/`displayValue`, pre-shuffles items, and sets `Cache-Control: no-store`.
   - Item `id`s in `api/puzzles.json` must be opaque and non-monotonic (never `"1".."6"`).
   - `/api/validate` enforces `Cache-Control: no-store`, 16 KB body limit, exact item permutations, strict integer `clientAttemptNum` (`1..5`), and blocks unreleased future puzzles while staying consistent with `resolveDailyPuzzle()`.
3. **Authoritative Date & O(1) Storage:**
   - Daily schedule and streaks are anchored to `America/New_York` (`puzzleDate`, `YYYY-MM-DD`).
   - Client `localStorage` (`src/utils/storage.js`) stays versioned, plain JSON, `O(1)` in size, safe-integer bounded, clock-skew guarded, cross-tab synced, and `try/catch` protected.
4. **30-Year Scaling Trigger:**
   - All archive reads flow through `api/_puzzles.js`. When `api/puzzles.json` exceeds ~2,000 puzzles (~2.5 MB), partition by year (`data/puzzles-YYYY.json`) behind `api/_puzzles.js` without changing any API handler.
5. **Required Verification Before Pushing:**
   - Run `npm run check` (ESLint + `tools/audit-puzzles.mjs` + `node --test` + `tests/simulate-10k.mjs` + `vite build`) and `npm run test:py`.
