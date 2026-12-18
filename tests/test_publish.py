import json
import sys
import tempfile
import unittest
from datetime import date
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO_ROOT / "tools"))

import publish  # noqa: E402


def make_raw_puzzle(title="Sample Category", values=(10, 50, 30, 60, 20, 40)):
    return {
        "category_title": title,
        "metric": "Units",
        "items": [
            {"name": f"Item {idx}", "value": val, "label": f"{val} u"}
            for idx, val in enumerate(values)
        ],
    }


class PublishTests(unittest.TestCase):
    def test_compile_sorts_descending_and_generates_non_monotonic_opaque_ids(self):
        compiled, errors = publish.validate_and_compile_puzzle(
            make_raw_puzzle(), puzzle_id=1, scheduled_date=date(2030, 1, 1)
        )
        self.assertEqual(errors, [])
        vals = [it["numericValue"] for it in compiled["items"]]
        self.assertEqual(vals, [60, 50, 40, 30, 20, 10])

        ids = [it["id"] for it in compiled["items"]]
        self.assertEqual(len(set(ids)), 6)
        self.assertNotEqual(ids, sorted(ids))
        self.assertNotEqual(ids, sorted(ids, reverse=True))

    def test_compile_rejects_ties_and_unsafe_integers(self):
        _, tie_errs = publish.validate_and_compile_puzzle(
            make_raw_puzzle(values=(10, 10, 30, 40, 50, 60)), 1, date(2030, 1, 1)
        )
        self.assertTrue(any("tied" in e for e in tie_errs))

        _, big_errs = publish.validate_and_compile_puzzle(
            make_raw_puzzle(values=(10**20, 10, 20, 30, 40, 50)), 1, date(2030, 1, 1)
        )
        self.assertTrue(any("safe integer" in e for e in big_errs))

    def test_publish_blocks_duplicate_titles_and_clears_queue_on_success(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp_dir = Path(tmp)
            queue_path = tmp_dir / "review_queue.json"
            out_path = tmp_dir / "puzzles.json"

            queue_path.write_text(
                json.dumps({"schema_version": 1, "puzzles": [make_raw_puzzle("Alpha")]}),
                encoding="utf-8",
            )

            # Dry run does not write output or remove queue
            publish.publish_puzzles(queue_path, out_path, start_date_override="2030-01-01", dry_run=True)
            self.assertFalse(out_path.exists())
            self.assertTrue(queue_path.exists())

            # Real publish writes output and clears queue
            publish.publish_puzzles(queue_path, out_path, start_date_override="2030-01-01")
            self.assertTrue(out_path.exists())
            self.assertFalse(queue_path.exists())
            data = json.loads(out_path.read_text(encoding="utf-8"))
            self.assertEqual(len(data), 1)
            self.assertEqual(data[0]["date"], "2030-01-01")

            # Re-submitting same title hard-fails
            queue_path.write_text(
                json.dumps({"schema_version": 1, "puzzles": [make_raw_puzzle("Alpha")]}),
                encoding="utf-8",
            )
            with self.assertRaises(SystemExit) as ctx:
                publish.publish_puzzles(queue_path, out_path, start_date_override="2030-01-02")
            self.assertNotEqual(ctx.exception.code, 0)
            self.assertEqual(len(json.loads(out_path.read_text(encoding="utf-8"))), 1)


if __name__ == "__main__":
    unittest.main()
