import fs from 'fs';
import path from 'path';

const puzzlesPath = path.resolve('api/puzzles.json');
const puzzles = JSON.parse(fs.readFileSync(puzzlesPath, 'utf8'));

if (!Array.isArray(puzzles) || puzzles.length === 0) {
  console.error('❌ api/puzzles.json must be a non-empty array.');
  process.exit(1);
}

const errors = [];
const seenIds = new Set();
const seenDates = new Set();

for (const p of puzzles) {
  const label = `#${p.id ?? '?'} (${p.title ?? 'untitled'})`;

  if (!Number.isInteger(p.id) || p.id <= 0) {
    errors.push(`${label}: invalid id`);
  } else if (seenIds.has(p.id)) {
    errors.push(`${label}: duplicate id ${p.id}`);
  } else {
    seenIds.add(p.id);
  }

  if (typeof p.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(p.date)) {
    errors.push(`${label}: invalid date ${p.date}`);
  } else if (seenDates.has(p.date)) {
    errors.push(`${label}: duplicate date ${p.date}`);
  } else {
    seenDates.add(p.date);
  }

  if (!Array.isArray(p.items) || p.items.length !== 6) {
    errors.push(`${label}: expected 6 items, got ${p.items?.length}`);
    continue;
  }

  const vals = p.items.map((item) => item.numericValue);
  if (vals.some((v) => typeof v !== 'number' || !Number.isFinite(v))) {
    errors.push(`${label}: non-finite numericValue`);
    continue;
  }

  if (new Set(vals).size !== 6) {
    errors.push(`${label}: duplicate/tied numericValue`);
  }

  const isDesc = vals.every((v, i) => i === 0 || vals[i - 1] > v);
  const isAsc = vals.every((v, i) => i === 0 || vals[i - 1] < v);
  if (p.topLabel === 'HIGHEST' && !isDesc) {
    errors.push(`${label}: items not sorted descending under HIGHEST/LOWEST`);
  } else if (!isDesc && !isAsc) {
    errors.push(`${label}: items unsorted`);
  }
}

if (errors.length > 0) {
  console.error(`❌ Puzzle audit failed with ${errors.length} error(s):`);
  for (const err of errors) console.error(`  - ${err}`);
  process.exit(1);
}

const firstDate = puzzles[0].date;
const lastDate = puzzles[puzzles.length - 1].date;
console.log(`✅ Puzzle audit passed: ${puzzles.length} valid puzzles (${firstDate} → ${lastDate}).`);
