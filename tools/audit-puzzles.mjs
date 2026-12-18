import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const puzzlesPath = path.resolve(__dirname, '..', 'api', 'puzzles.json');

const puzzles = JSON.parse(fs.readFileSync(puzzlesPath, 'utf8'));

if (!Array.isArray(puzzles) || puzzles.length === 0) {
  console.error('❌ api/puzzles.json must be a non-empty array.');
  process.exit(1);
}

function hasControlChars(str) {
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    if (c <= 0x1f || c === 0x7f) return true;
  }
  return false;
}

function isValidIsoDate(str) {
  if (typeof str !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return false;
  const [y, m, d] = str.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

const errors = [];
const warnings = [];
const seenIds = new Set();
const seenDates = new Set();
const seenTitles = new Set();

for (const p of puzzles) {
  const label = `#${p?.id ?? '?'} (${p?.title ?? 'untitled'})`;

  if (!Number.isInteger(p?.id) || p.id <= 0) {
    errors.push(`${label}: invalid id`);
  } else if (seenIds.has(p.id)) {
    errors.push(`${label}: duplicate id ${p.id}`);
  } else {
    seenIds.add(p.id);
  }

  if (typeof p?.title !== 'string' || p.title.trim().length === 0) {
    errors.push(`${label}: missing title`);
  } else if (p.title.length > 120 || hasControlChars(p.title)) {
    errors.push(`${label}: title exceeds 120 chars or contains control characters`);
  } else {
    const normTitle = p.title.trim().toLowerCase();
    if (seenTitles.has(normTitle)) {
      errors.push(`${label}: duplicate puzzle title`);
    } else {
      seenTitles.add(normTitle);
    }
  }

  if (!isValidIsoDate(p?.date)) {
    errors.push(`${label}: invalid calendar date ${p?.date}`);
  } else if (seenDates.has(p.date)) {
    errors.push(`${label}: duplicate date ${p.date}`);
  } else {
    seenDates.add(p.date);
  }

  if (!Array.isArray(p?.items) || p.items.length !== 6) {
    errors.push(`${label}: expected 6 items, got ${p?.items?.length}`);
    continue;
  }

  const itemIds = [];
  const itemIdSet = new Set();
  const vals = [];

  for (let idx = 0; idx < p.items.length; idx++) {
    const item = p.items[idx];
    if (!item || typeof item !== 'object') {
      errors.push(`${label}: item[${idx}] is not an object`);
      continue;
    }
    if (typeof item.id !== 'string' || item.id.trim().length === 0) {
      errors.push(`${label}: item[${idx}] missing string id`);
    } else if (itemIdSet.has(item.id)) {
      errors.push(`${label}: duplicate item id '${item.id}'`);
    } else {
      itemIdSet.add(item.id);
      itemIds.push(item.id);
    }

    if (typeof item.title !== 'string' || item.title.trim().length === 0 || item.title.length > 120 || hasControlChars(item.title)) {
      errors.push(`${label}: item[${idx}] invalid title`);
    }
    if (typeof item.displayValue !== 'string' || item.displayValue.trim().length === 0 || item.displayValue.length > 60 || hasControlChars(item.displayValue)) {
      errors.push(`${label}: item[${idx}] invalid displayValue`);
    }

    const v = item.numericValue;
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      errors.push(`${label}: item[${idx}] non-finite numericValue`);
      continue;
    }
    if (Number.isInteger(v) && !Number.isSafeInteger(v)) {
      errors.push(`${label}: item[${idx}] exceeds JS MAX_SAFE_INTEGER (${v})`);
    }
    vals.push(v);
  }

  if (itemIds.length === 6) {
    const asc = [...itemIds].sort();
    const desc = [...asc].reverse();
    if (itemIds.every((id, i) => id === asc[i]) || itemIds.every((id, i) => id === desc[i])) {
      errors.push(`${label}: item IDs are monotonically sorted (${itemIds.join(', ')}) — leaks answer order`);
    }
  }

  if (vals.length === 6) {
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

    for (let i = 1; i < vals.length; i++) {
      const denom = Math.max(Math.abs(vals[i - 1]), Math.abs(vals[i]), 1e-9);
      if (Math.abs(vals[i - 1] - vals[i]) / denom < 0.01) {
        warnings.push(`${label}: tight <1% margin between ${vals[i - 1]} and ${vals[i]}`);
      }
    }
  }
}

if (errors.length > 0) {
  console.error(`❌ Puzzle audit failed with ${errors.length} error(s):`);
  for (const err of errors) console.error(`  - ${err}`);
  process.exit(1);
}

const sortedDates = [...seenDates].sort();
console.log(`✅ Puzzle audit passed: ${puzzles.length} valid puzzles (${sortedDates[0]} → ${sortedDates[sortedDates.length - 1]}).`);
if (warnings.length > 0) {
  console.log(`ℹ️ ${warnings.length} advisory warning(s) (tight margins):`);
  for (const w of warnings.slice(0, 8)) console.log(`  - ${w}`);
}
