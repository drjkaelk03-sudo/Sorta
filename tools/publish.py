import argparse
import json
import math
import sys
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

EASTERN_TZ = ZoneInfo("America/New_York")
DEFAULT_QUEUE_PATH = Path("review_queue.json")
DEFAULT_OUTPUT_PATH = Path("api/puzzles.json")


def validate_and_compile_puzzle(puz, puzzle_id, scheduled_date, index):
    errors = []
    title = (puz.get("category_title") or "").strip()
    metric = (puz.get("metric") or "").strip()
    raw_items = puz.get("items")

    if not title:
        errors.append("missing category_title")
    if not metric:
        errors.append("missing metric")
    if not isinstance(raw_items, list) or len(raw_items) != 6:
        count = len(raw_items) if isinstance(raw_items, list) else type(raw_items).__name__
        errors.append(f"expected 6 items, got {count}")
        return None, errors

    parsed_items = []
    seen_names = set()
    seen_values = set()

    for idx, item in enumerate(raw_items):
        name = (item.get("name") or "").strip()
        label = (item.get("label") or "").strip()
        raw_val = item.get("value")

        if not name:
            errors.append(f"item[{idx}] missing name")
        elif name.lower() in seen_names:
            errors.append(f"duplicate item name '{name}'")
        else:
            seen_names.add(name.lower())

        if not label:
            errors.append(f"item[{idx}] missing label")

        if isinstance(raw_val, bool) or not isinstance(raw_val, (int, float)) or not math.isfinite(raw_val):
            errors.append(f"item[{idx}] invalid numeric value: {raw_val!r}")
        elif raw_val in seen_values:
            errors.append(f"tied numeric value {raw_val!r} on '{name}'")
        else:
            seen_values.add(raw_val)

        parsed_items.append((raw_val, name, label))

    if errors:
        return None, errors

    # Sort strictly descending to match topLabel="HIGHEST" / bottomLabel="LOWEST"
    parsed_items.sort(key=lambda entry: entry[0], reverse=True)

    compiled = {
        "id": puzzle_id,
        "date": scheduled_date.strftime("%Y-%m-%d"),
        "title": title,
        "unit": metric,
        "topLabel": "HIGHEST",
        "bottomLabel": "LOWEST",
        "items": [
            {
                "id": str(item_index + 1),
                "title": name,
                "displayValue": label,
                "numericValue": val,
            }
            for item_index, (val, name, label) in enumerate(parsed_items)
        ],
    }
    return compiled, []


def publish_puzzles(queue_path=DEFAULT_QUEUE_PATH, output_path=DEFAULT_OUTPUT_PATH, start_date_override=None, dry_run=False):
    print(f"📦 Reading {queue_path}...")

    try:
        new_data = json.loads(queue_path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        print(f"❌ Error: {queue_path} not found!")
        sys.exit(1)
    except json.JSONDecodeError as err:
        print(f"❌ Error: {queue_path} is not valid JSON: {err}")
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

    if start_date_override:
        start_date = date.fromisoformat(start_date_override)
    else:
        start_date = default_start

    existing_titles = {p["title"].strip().lower() for p in existing_puzzles if p.get("title")}
    existing_dates = {p["date"] for p in existing_puzzles if p.get("date")}

    print(f"⚙️ Validating & sorting {len(raw_puzzles)} puzzles (starting ID #{next_id} on {start_date.isoformat()})...")

    production_puzzles = []
    validation_failures = []

    for idx, puz in enumerate(raw_puzzles):
        scheduled_date = start_date + timedelta(days=idx)
        date_str = scheduled_date.strftime("%Y-%m-%d")
        if date_str in existing_dates:
            validation_failures.append((idx, puz.get("category_title", "?"), [f"date collision on {date_str}"]))
            continue

        compiled, errors = validate_and_compile_puzzle(puz, next_id + idx, scheduled_date, idx)
        if errors:
            validation_failures.append((idx, puz.get("category_title", "?"), errors))
            continue

        if compiled["title"].lower() in existing_titles:
            print(f"⚠️ Warning: duplicate category title detected -> '{compiled['title']}'")
        existing_titles.add(compiled["title"].lower())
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
    output_path.write_text(json.dumps(combined_puzzles, indent=2) + "\n", encoding="utf-8")
    print(f"✅ Success! Added {len(production_puzzles)} puzzles ({start_date.isoformat()} → {end_date}). Total archive: {len(combined_puzzles)}.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Validate, sort, and publish Sorta puzzles to api/puzzles.json.")
    parser.add_argument("--queue", type=Path, default=DEFAULT_QUEUE_PATH, help="Path to review_queue.json")
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT_PATH, help="Path to api/puzzles.json")
    parser.add_argument("--start-date", type=str, default=None, help="Optional YYYY-MM-DD override for first puzzle date")
    parser.add_argument("--dry-run", action="store_true", help="Validate without modifying api/puzzles.json")
    args = parser.parse_args()

    publish_puzzles(
        queue_path=args.queue,
        output_path=args.output,
        start_date_override=args.start_date,
        dry_run=args.dry_run,
    )
