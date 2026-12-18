import argparse
import json
import math
import os
import sys
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path

from dotenv import load_dotenv
from google import genai
from pydantic import BaseModel, Field, field_validator

REPO_ROOT = Path(__file__).resolve().parent.parent
ARCHIVE_PATH = REPO_ROOT / "api" / "puzzles.json"
DEFAULT_OUTPUT_PATH = REPO_ROOT / "review_queue.json"
QUEUE_SCHEMA_VERSION = 1
MAX_PROMPT_HISTORY_TITLES = 120
MAX_JS_SAFE_INT = 9_007_199_254_740_991


class PuzzleItem(BaseModel):
    name: str = Field(description="The name of the item (e.g., Cheetah, Usain Bolt, Haitian Revolution).")
    value: float = Field(description="The exact numeric value for this item (e.g., 75.0, 27.78, 1791.0).")
    label: str = Field(description="The formatted display text on the tile (e.g., '75 mph', '27.78 mph', 'Year 1791').")
    tile_type: str = Field(description="Must be 'Baseline' or the exact name of the Special Tile used (e.g., 'Trojan Horse', 'Conditional').")
    knowledge_tier: str = Field(description="Must be exactly 'Popular' or 'Niche'.")

    @field_validator("value")
    @classmethod
    def validate_value(cls, v):
        if not math.isfinite(v) or abs(v) > MAX_JS_SAFE_INT:
            raise ValueError(f"value must be finite and within JS safe integer range, got {v}")
        return v


class DailyPuzzle(BaseModel):
    category_title: str = Field(description="The overarching theme (e.g., 'Blockbuster Run-times', 'Deep-Sea Trench Depths').")
    metric: str = Field(description="What the player is sorting by (e.g., 'Minutes', 'Meters Below Sea Level', 'Gross Revenue').")
    theme_scope: str = Field(description="Must be exactly 'Broad Theme', 'Niche Theme', or 'Freaky Friday Special'.")
    format_type: str = Field(description="Must be 'Standard 3/3 Split' OR the exact name of the Freaky Friday Special Edition used.")
    items: list[PuzzleItem] = Field(description="Exactly 6 items with strictly distinct numeric values, sorted highest value to lowest value.")

    @field_validator("items")
    @classmethod
    def validate_items(cls, items):
        if len(items) != 6:
            raise ValueError(f"expected exactly 6 items, got {len(items)}")
        values = [item.value for item in items]
        if len(set(values)) != 6:
            raise ValueError("all 6 item numeric values must be strictly distinct")
        return items


class PuzzleBatch(BaseModel):
    puzzles: list[DailyPuzzle] = Field(description="A batch of daily puzzles.")


SYSTEM_PROMPT = """
You are the Lead Puzzle Architect for 'SORTA', a daily deduction game.
Your job is to generate a batch of daily puzzles.

RULE 1: THE MACRO SCHEDULE (PACING & STAGGERING)
- Every 7th puzzle (Puzzles #7, #14, #21, #28) MUST be a "Freaky Friday Special Edition".
- For the remaining standard puzzles, strictly ALTERNATE the overarching theme scope:
  - Standard Odd Days: MUST be a "Broad Theme".
  - Standard Even Days: MUST be a "Niche Theme".

RULE 2: THEME SCOPE DEFINITIONS
1. BROAD THEMES: universally shared experiences, popular culture, everyday commerce, food, sports, and general knowledge.
2. NICHE THEMES: focused academic, historical, scientific, or subculture topics that remain deductible through logic and scale.

RULE 3: THE STANDARD DAILY FORMAT (6 ITEMS PER PUZZLE)
1. ZERO ANCHORS: No obvious, freebie top or bottom items.
2. THE 4/2 KNOWLEDGE SPLIT: 4 universally recognized ('Popular') items and 2 deep cuts ('Niche').
3. THE 3/3 MECHANICAL SPLIT: 3 'Baseline' tiles and 3 'Special' tiles (a Pair + 1 Wildcard).

RULE 4: SPECIAL TILE GLOSSARY
Trojan Horse, Conditional, Human Anchor, Aggregate, Doppelgänger, Familiarity Trap.

RULE 5: FREAKY FRIDAY SPECIAL EDITIONS
Pick distinct concepts from: Pop-Culture Collisions, The Zero/Negative Trap, The Micro-Scale Sort, The Time Capsule Sort, The Near-Miss Gauntlet, The Money Illusion, The Dunning-Kruger Trap, The Stroop Inversion, The Echo Chamber, The David vs. Goliath, The Probability Paradox, The Lifespan Lottery.

RULE 6: FACTUAL & EVERGREEN INTEGRITY
- Prefer stable, evergreen, verifiable facts (or explicitly date-stamp volatile metrics).
- Every item must strictly belong to the puzzle's category (never mix Summer/Winter Olympics or ground/space observatories).
- Every puzzle MUST have 6 strictly distinct, finite numeric values (zero ties, >1% separation where possible) ordered HIGHEST to LOWEST.
- Never repeat any entity across the batch.
"""


def load_existing_titles(archive_path=ARCHIVE_PATH):
    if not archive_path.exists():
        return []
    try:
        puzzles = json.loads(archive_path.read_text(encoding="utf-8"))
        return [p["title"].strip() for p in puzzles if isinstance(p, dict) and p.get("title")]
    except (OSError, json.JSONDecodeError):
        return []


def build_prompt(batch_size):
    existing_titles = load_existing_titles()
    recent_titles = existing_titles[-MAX_PROMPT_HISTORY_TITLES:]
    prompt = f"{SYSTEM_PROMPT}\nOutput exactly {batch_size} puzzles adhering strictly to this schema.\n"
    if recent_titles:
        avoid_list = "\n".join(f"- {title}" for title in recent_titles)
        prompt += (
            f"\nRECENTLY PUBLISHED CATEGORIES ({len(recent_titles)} of {len(existing_titles)} total — DO NOT REPEAT):\n"
            f"{avoid_list}\n"
        )
    return prompt


def is_transient_error(err):
    msg = str(err).lower()
    return any(tok in msg for tok in ("429", "500", "502", "503", "504", "timeout", "timed out", "unavailable", "rate limit"))


def generate_puzzles(model_name, output_path=DEFAULT_OUTPUT_PATH, batch_size=30, max_output_tokens=65536, temperature=None):
    load_dotenv(REPO_ROOT / ".env.local")
    api_key = os.environ.get("GEMINI_API_KEY")
    if not api_key:
        print("❌ Error: GEMINI_API_KEY not found in .env.local or environment.")
        sys.exit(1)

    client = genai.Client(api_key=api_key)
    prompt = build_prompt(batch_size)

    print(f"🤖 Consulting {model_name} to design {batch_size} SORTA puzzles...")

    config = {
        "response_mime_type": "application/json",
        "response_schema": PuzzleBatch,
        "max_output_tokens": max_output_tokens,
    }
    if temperature is not None:
        config["temperature"] = temperature

    max_retries = 3
    base_delay = 5

    for attempt in range(max_retries):
        try:
            print(f"📡 Requesting generation from {model_name} (Attempt {attempt + 1}/{max_retries})...")
            response = client.models.generate_content(
                model=model_name,
                contents=prompt,
                config=config,
            )

            if not getattr(response, "text", None):
                raise RuntimeError("Empty response text returned by model")

            batch = PuzzleBatch.model_validate_json(response.text)
            payload = {
                "schema_version": QUEUE_SCHEMA_VERSION,
                "batch_id": str(uuid.uuid4()),
                "generated_at": datetime.now(timezone.utc).isoformat(),
                "model": model_name,
                "puzzles": batch.model_dump()["puzzles"],
            }

            tmp_path = output_path.with_suffix(output_path.suffix + ".tmp")
            tmp_path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
            os.replace(tmp_path, output_path)
            print(f"✅ Success! {len(batch.puzzles)} validated puzzles saved to {output_path}.")
            return

        except Exception as err:
            if is_transient_error(err) and attempt < max_retries - 1:
                print(f"⚠️ Transient API error ({err}). Retrying in {base_delay}s...")
                time.sleep(base_delay)
                base_delay *= 2
            else:
                print(f"❌ Generation Error: {err}")
                break

    print("❌ Generation failed after retries. Please check API status.")
    sys.exit(1)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Generate a Sorta puzzle batch via Gemini.")
    parser.add_argument(
        "--model",
        default=os.environ.get("GEMINI_MODEL", "gemini-4-hydrogen"),
        help="Gemini model ID (default: GEMINI_MODEL env or gemini-4-hydrogen)",
    )
    parser.add_argument(
        "--count",
        type=int,
        default=int(os.environ.get("SORTA_BATCH_SIZE", "30")),
        help="Number of puzzles to generate (default: 30)",
    )
    parser.add_argument(
        "--max-output-tokens",
        type=int,
        default=int(os.environ.get("GEMINI_MAX_OUTPUT_TOKENS", "65536")),
        help="Max output tokens (default: 65536)",
    )
    parser.add_argument(
        "--temperature",
        type=float,
        default=None,
        help="Optional sampling temperature (omit to use model default)",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=DEFAULT_OUTPUT_PATH,
        help="Output path for review_queue.json",
    )
    args = parser.parse_args()
    generate_puzzles(
        model_name=args.model,
        output_path=args.output,
        batch_size=args.count,
        max_output_tokens=args.max_output_tokens,
        temperature=args.temperature,
    )
