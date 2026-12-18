# Sorta — Repository Guidelines & Permanent Invariants

## Architecture
- **Frontend:** Vite + React (`src/`) deployed as static assets on Vercel.
- **API:** Stateless Vercel Functions (`api/daily.js`, `api/validate.js`) reading `api/puzzles.json` via `api/_puzzles.js`.
- **Content Pipeline:** Offline 2-stage human-in-the-loop workflow (`tools/generator.py` → gitignored `review_queue.json` → `tools/publish.py` → `api/puzzles.json`).

## Permanent Invariants (Do Not Break)
1. **Zero Database / Dormant Supabase:** Do not add Supabase dependencies, `/api/stats`, `/api/telemetry`, or client tracking IDs (`sorta_anon_id`). The app must run with zero external database dependencies.
2. **Zero Answer Spoilers:**
   - `/api/daily` must strip `numericValue` and `displayValue`, pre-shuffle items, and set `Cache-Control: no-store`.
   - Item `id`s in `api/puzzles.json` must be opaque and non-monotonic (never `"1".."6"`).
   - `/api/validate` must enforce `Cache-Control: no-store`, reject future puzzles (`date > todayET`), require an exact permutation of valid item IDs, and strictly validate integer `clientAttemptNum` (`1..5`).
3. **Authoritative Date & O(1) Storage:**
   - Daily schedule and streaks are anchored to `America/New_York` (`puzzleDate`, `YYYY-MM-DD`).
   - Client `localStorage` (`src/utils/storage.js`) must remain versioned, plain JSON, `O(1)` in size, and wrapped in `try/catch`.
4. **Required Verification Before Pushing:**
   - Run `npm run check` (ESLint + `tools/audit-puzzles.mjs` + `node --test` + `vite build`) and `npm run test:py`.
