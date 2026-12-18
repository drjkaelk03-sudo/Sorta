import argparse
import json
import math
import os
import re
import secrets
import sys
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

REPO_ROOT = Path(__file__).resolve().parent.parent
EASTERN_TZ = ZoneInfo("America/New_York")
DEFAULT_QUEUE_PATH = REPO_ROOT / "review_queue.json"
DEFAULT_OUTPUT_PATH = REPO_ROOT / "api" / "puzzles.json"
SUPPORTED_SCHEMA_VERSIONS = {None, 1}
MAX_JS_SAFE_INT = 9_007_199_254_740_991
MAX_TITLE_LEN = 120
MAX_LABEL_LEN = 60
CONTROL_CHAR_RE = re.compile(r"[\x00-\x1f\x7f]")


def generate_opaque_ids(count=6):
    while True:
        ids = [secrets.token_hex(4) for _ in range(count)]
        if len(set(ids)) == count and ids != sorted(ids) and ids != sorted(ids, reverse=True):
            return ids


def clean_str(val, field_name, max_len, errors):
    if not isinstance(val, str):
        errors.append(f"{field_name} must be a string")
        return ""
    cleaned = val.strip()
    if not cleaned:
        errors.append(f"missing {field_name}")
    elif len(cleaned) > max_len:
        errors.append(f"{field_name} exceeds {max_len} chars")
    elif CONTROL_CHAR_RE.search(cleaned):
        errors.append(f"{field_name} contains disallowed control characters")
    return cleaned


def validate_and_compile_puzzle(puz, puzzle_id, scheduled_date):
    errors = []
    if not isinstance(puz, dict):
        return None, [f"expected object, got {type(puz).__name__}"]

    title = clean_str(puz.get("category_title"), "category_title", MAX_TITLE_LEN, errors)
    metric = clean_str(puz.get("metric"), "metric", MAX_TITLE_LEN, errors)
    raw_items = puz.get("items")

    if not isinstance(raw_items, list) or len(raw_items) != 6:
        count = len(raw_items) if isinstance(raw_items, list) else type(raw_items).__name__
        errors.append(f"expected 6 items, got {count}")
        return None, errors

    parsed_items = []
    seen_names = set()
    seen_values = set()

    for idx, item in enumerate(raw_items):
        if not isinstance(item, dict):
            errors.append(f"item[{idx}] is not an object")
            continue

        name = clean_str(item.get("name"), f"item[{idx}].name", MAX_TITLE_LEN, errors)
        label = clean_str(item.get("label"), f"item[{idx}].label", MAX_LABEL_LEN, errors)
        raw_val = item.get("value")

        if name:
            if name.lower() in seen_names:
                errors.append(f"duplicate item name '{name}'")
            else:
                seen_names.add(name.lower())

        if isinstance(raw_val, bool) or not isinstance(raw_val, (int, float)) or not math.isfinite(raw_val):
            errors.append(f"item[{idx}] invalid numeric value: {raw_val!r}")
        elif abs(raw_val) > MAX_JS_SAFE_INT:
            errors.append(f"item[{idx}] exceeds JS safe integer range: {raw_val!r}")
        elif raw_val in seen_values:
            errors.append(f"tied numeric value {raw_val!r} on '{name}'")
        else:
            seen_values.add(raw_val)

        parsed_items.append((raw_val, name, label))

    if errors:
        return None, errors

    parsed_items.sort(key=lambda entry: entry[0], reverse=True)
    opaque_ids = generate_opaque_ids(len(parsed_items))

    compiled = {
        "id": puzzle_id,
        "date": scheduled_date.strftime("%Y-%m-%d"),
        "title": title,
        "unit": metric,
        "topLabel": "HIGHEST",
        "bottomLabel": "LOWEST",
        "items": [
            {
                "id": opaque_id,
                "title": name,
                "displayValue": label,
                "numericValue": val,
            }
            for opaque_id, (val, name, label) in zip(opaque_ids, parsed_items)
        ],
    }
    return compiled, []


def atomic_write_json(path, data):
    tmp_path = path.with_suffix(path.suffix + ".tmp")
    tmp_path.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp_path, path)


def publish_puzzles(
    queue_path=DEFAULT_QUEUE_PATH,
    output_path=DEFAULT_OUTPUT_PATH,
    start_date_override=None,
    dry_run=False,
    allow_duplicates=False,
    keep_queue=False,
):
    print(f"📦 Reading {queue_path}...")

    try:
        new_data = json.loads(queue_path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        print(f"❌ Error: {queue_path} not found!")
        sys.exit(1)
    except json.JSONDecodeError as err:
        print(f"❌ Error: {queue_path} is not valid JSON: {err}")
        sys.exit(1)

    if not isinstance(new_data, dict):
        print("❌ Error: review_queue.json root must be a JSON object.")
        sys.exit(1)

    schema_version = new_data.get("schema_version")
    if schema_version not in SUPPORTED_SCHEMA_VERSIONS:
        print(f"❌ Error: unsupported review_queue.json schema_version={schema_version!r}.")
        sys.exit(1)

    raw_puzzles = new_data.get("puzzles")
    if not isinstance(raw_puzzles, list) or not raw_puzzles:
        print("❌ Error: review_queue.json contains no puzzles.")
        sys.exit(1)

    existing_puzzles = []
    today_et = datetime.now(EASTERN_TZ).date()

    if output_path.exists():
        try:
            existing_puzzles = json.loads(output_path.read_text(encoding="utf-8"))
        except json.JSONDecodeError as err:
            print(f"❌ Error: existing {output_path} is invalid JSON: {err}")
            sys.exit(1)

    if existing_puzzles:
        print(f"📂 Found {len(existing_puzzles)} existing puzzles.")
        next_id = max(p["id"] for p in existing_puzzles) + 1
        last_date = max(datetime.strptime(p["date"], "%Y-%m-%d").date() for p in existing_puzzles)
        default_start = max(last_date + timedelta(days=1), today_et)
    else:
        print(f"📂 {output_path} is empty or missing. Starting fresh...")
        next_id = 1
        default_start = today_et

    start_date = date.fromisoformat(start_date_override) if start_date_override else default_start

    existing_titles = {p["title"].strip().lower() for p in existing_puzzles if isinstance(p, dict) and p.get("title")}
    existing_dates = {p["date"] for p in existing_puzzles if isinstance(p, dict) and p.get("date")}

    print(f"⚙️ Validating & sorting {len(raw_puzzles)} puzzles (starting ID #{next_id} on {start_date.isoformat()})...")

    production_puzzles = []
    validation_failures = []

    for idx, puz in enumerate(raw_puzzles):
        scheduled_date = start_date + timedelta(days=idx)
        date_str = scheduled_date.strftime("%Y-%m-%d")
        title_preview = puz.get("category_title", "?") if isinstance(puz, dict) else "?"

        if date_str in existing_dates:
            validation_failures.append((idx, title_preview, [f"date collision on {date_str}"]))
            continue

        compiled, errors = validate_and_compile_puzzle(puz, next_id + idx, scheduled_date)
        if errors:
            validation_failures.append((idx, title_preview, errors))
            continue

        norm_title = compiled["title"].lower()
        if norm_title in existing_titles:
            if not allow_duplicates:
                validation_failures.append((idx, compiled["title"], ["duplicate category title (already published)"]))
                continue
            print(f"⚠️ Warning: allowing duplicate category title -> '{compiled['title']}'")

        existing_titles.add(norm_title)
        production_puzzles.append(compiled)

    if validation_failures:
        print(f"\n❌ Aborted: {len(validation_failures)} puzzle(s) failed validation (no files modified):")
        for idx, title, errs in validation_failures:
            print(f"  - Queue[{idx}] '{title}': {'; '.join(errs)}")
        sys.exit(1)

    end_date = production_puzzles[-1]["date"]
    if dry_run:
        print(f"🧪 Dry run passed! Would append {len(production_puzzles)} puzzles ({start_date.isoformat()} → {end_date}).")
        return

    combined_puzzles = existing_puzzles + production_puzzles
    atomic_write_json(output_path, combined_puzzles)

    if not keep_queue and queue_path.exists():
        queue_path.unlink()
        print(f"🧹 Cleared {queue_path.name} to prevent accidental double-publish.")

    print(f"✅ Success! Added {len(production_puzzles)} puzzles ({start_date.isoformat()} → {end_date}). Total archive: {len(combined_puzzles)}.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Validate, sort, and publish Sorta puzzles to api/puzzles.json.")
    parser.add_argument("--queue", type=Path, default=DEFAULT_QUEUE_PATH, help="Path to review_queue.json")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT_PATH, help="Path to api/puzzles.json")
    parser.add_argument("--start-date", type=str, default=None, help="Optional YYYY-MM-DD override for first puzzle date")
    parser.add_argument("--dry-run", action="store_true", help="Validate without modifying api/puzzles.json")
    parser.add_argument("--allow-duplicates", action="store_true", help="Allow publishing titles that already exist")
    parser.add_argument("--keep-queue", action="store_true", help="Do not delete review_queue.json after publishing")
    args = parser.parse_args()

    publish_puzzles(
        queue_path=args.queue,
        output_path=args.output,
        start_date_override=args.start_date,
        dry_run=args.dry_run,
        allow_duplicates=args.allow_duplicates,
        keep_queue=args.keep_queue,
    )
