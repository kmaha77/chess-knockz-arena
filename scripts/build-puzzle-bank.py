#!/usr/bin/env python3
"""Build an offline 25,000-puzzle bank from the official Lichess CC0 puzzle export.

The source export is large. Downloads are resumable: an interrupted transfer leaves
`data/lichess_db_puzzle.csv.zst.part`, and the next run sends an HTTP Range request.
The complete source file is not shipped with the app; only the selected bank is.
"""
from __future__ import annotations

import argparse
import csv
import io
import json
import random
import re
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

URL = "https://database.lichess.org/lichess_db_puzzle.csv.zst"
ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"
OUT = ROOT / "public" / "puzzles" / "puzzle-bank.json"
CACHE = DATA / "lichess_db_puzzle.csv.zst"
PART = DATA / "lichess_db_puzzle.csv.zst.part"

# 25,000-puzzle release profile: balanced coverage across all four tiers.
TIER_RULES = (
    ("Easy", 600, 999, 6250),
    ("Medium", 1000, 1499, 7500),
    ("Hard", 1500, 1999, 6250),
    ("Expert", 2000, 2400, 5000),
)


def download_resumable():
    DATA.mkdir(parents=True, exist_ok=True)
    if CACHE.exists() and CACHE.stat().st_size > 1_000_000:
        return

    offset = PART.stat().st_size if PART.exists() else 0
    headers = {"User-Agent": "ChessKnockz-PuzzleBank/1.1 (CC0 data import)"}
    if offset:
        headers["Range"] = f"bytes={offset}-"
    request = urllib.request.Request(URL, headers=headers)
    print(f"Downloading official Lichess puzzle export (resume at {offset:,} bytes)…", flush=True)
    try:
        with urllib.request.urlopen(request, timeout=90) as response:
            status = getattr(response, "status", response.getcode())
            append = bool(offset and status == 206)
            if offset and not append:
                # Server ignored Range; restart cleanly rather than corrupting the stream.
                offset = 0
            mode = "ab" if append else "wb"
            content_length = int(response.headers.get("Content-Length") or 0)
            content_range = response.headers.get("Content-Range", "")
            total_match = re.search(r"/([0-9]+)$", content_range)
            total = int(total_match.group(1)) if total_match else (offset + content_length if content_length else 0)
            done = offset
            with open(PART, mode) as target:
                while True:
                    chunk = response.read(1024 * 1024)
                    if not chunk:
                        break
                    target.write(chunk)
                    done += len(chunk)
                    if total:
                        print(f"\rDownloaded {done:,} / {total:,} bytes ({done / total:.1%})", end="", flush=True)
                    else:
                        print(f"\rDownloaded {done:,} bytes", end="", flush=True)
        if content_length and done < offset + content_length:
            raise RuntimeError(f"Download ended early: received {done-offset:,} of {content_length:,} response bytes.")
        if PART.stat().st_size < 1_000_000:
            raise RuntimeError("Downloaded file is unexpectedly small; the partial file has been kept for inspection.")
        PART.replace(CACHE)
        print("\nDownload complete.", flush=True)
    except Exception:
        print("\nDownload interrupted. The .part file has been kept; rerun this command to resume.", file=sys.stderr)
        raise


def parse_and_validate(row, chess, min_popularity=70):
    puzzle_id = (row.get("PuzzleId") or "").strip()
    if not puzzle_id:
        return None
    try:
        rating = int(row["Rating"])
        popularity = int(row["Popularity"])
        row_fen = (row.get("FEN") or "").strip()
        raw_moves = (row.get("Moves") or "").split()
        themes = (row.get("Themes") or "").split()
        if not (600 <= rating <= 2400) or popularity < min_popularity or len(raw_moves) < 2 or not themes:
            return None

        board = chess.Board(row_fen)
        if not board.is_valid():
            return None
        # Replay the entire source line, including the opponent's setup move.
        for uci in raw_moves:
            move = chess.Move.from_uci(uci)
            if move not in board.legal_moves:
                return None
            board.push(move)

        puzzle_board = chess.Board(row_fen)
        setup_move = chess.Move.from_uci(raw_moves[0])
        if setup_move not in puzzle_board.legal_moves:
            return None
        puzzle_board.push(setup_move)
        solution = raw_moves[1:]
        if not solution or puzzle_board.is_game_over(claim_draw=False):
            return None
        tier = next((entry for entry in TIER_RULES if entry[1] <= rating <= entry[2]), None)
        if tier is None:
            return None

        return {
            "id": puzzle_id,
            "fen": puzzle_board.fen(),
            "sourceFen": row_fen,
            "setupMove": raw_moves[0],
            "moves": solution,
            "rating": rating,
            "ratingDeviation": int(row.get("RatingDeviation") or 0),
            "popularity": popularity,
            "plays": int(row.get("NbPlays") or 0),
            "difficulty": tier[0],
            "themes": themes,
            "source": "Lichess Open Database",
            "license": "CC0-1.0",
            "url": f"https://lichess.org/training/{puzzle_id}",
        }
    except (KeyError, TypeError, ValueError, AssertionError):
        return None


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--count", type=int, default=25000)
    parser.add_argument("--min-popularity", type=int, default=70)
    parser.add_argument("--min-rating", type=int, default=600)
    parser.add_argument("--max-rating", type=int, default=2400)
    parser.add_argument("--seed", type=int, default=20261128)
    parser.add_argument("--source-file", type=Path, help="Use an already downloaded official .csv.zst file.")
    parser.add_argument("--keep-download", action="store_true")
    args = parser.parse_args()
    if args.count != 25000:
        raise SystemExit("This release profile is set to exactly 25,000 puzzles; use --count 25000.")
    if (args.min_rating, args.max_rating) != (600, 2400):
        # The 25,000-puzzle four-tier distribution uses these exact rating bands.
        raise SystemExit("The 25,000-puzzle release profile uses ratings 600–2400. Keep the default rating limits.")

    try:
        import chess
        import zstandard as zstd
    except ImportError:
        raise SystemExit("Install requirements first: python -m pip install -r scripts/puzzle-requirements.txt")

    source = args.source_file.resolve() if args.source_file else CACHE
    if not args.source_file:
        download_resumable()
    if not source.exists() or source.stat().st_size < 1_000_000:
        raise SystemExit(f"Source export does not exist or is incomplete: {source}")

    # Apply the exact 25,000-puzzle release proportions across the four tiers.
    weights = [0.25, 0.30, 0.25, 0.20]
    quotas = [int(args.count * weight) for weight in weights]
    quotas[-1] += args.count - sum(quotas)
    # Candidate oversampling gives validation a buffer without retaining millions of rows.
    # Oversample each tier so duplicate source rows can be discarded without exhausting a quota.
    candidate_caps = [max(quota * 8, quota + 500) for quota in quotas]
    candidates = [[] for _ in TIER_RULES]
    seen_by_tier = [0, 0, 0, 0]
    scanned = eligible = 0
    rng = random.Random(args.seed)

    with open(source, "rb") as compressed:
        reader = zstd.ZstdDecompressor().stream_reader(compressed)
        text = io.TextIOWrapper(reader, encoding="utf-8", newline="")
        rows = csv.DictReader(text)
        for row in rows:
            scanned += 1
            try:
                rating = int(row.get("Rating") or -1)
                popularity = int(row.get("Popularity") or -101)
                themes = (row.get("Themes") or "").strip()
                if popularity < args.min_popularity or not themes:
                    continue
                tier_index = next((i for i, tier in enumerate(TIER_RULES) if tier[1] <= rating <= tier[2]), None)
                if tier_index is None:
                    continue
                eligible += 1
                bucket = candidates[tier_index]
                cap = candidate_caps[tier_index]
                seen_by_tier[tier_index] += 1
                # Reservoir sampling over the complete export reduces file-order bias.
                candidate = {key: row.get(key, "") for key in (
                    "PuzzleId", "FEN", "Moves", "Rating", "RatingDeviation", "Popularity", "NbPlays", "Themes"
                )}
                if len(bucket) < cap:
                    bucket.append(candidate)
                else:
                    replacement = rng.randrange(seen_by_tier[tier_index])
                    if replacement < cap:
                        bucket[replacement] = candidate
            except (TypeError, ValueError):
                continue
            if scanned % 500_000 == 0:
                counts = ", ".join(f"{TIER_RULES[i][0]} {len(candidates[i]):,}/{candidate_caps[i]:,}" for i in range(4))
                print(f"Scanned {scanned:,} rows · filtered {eligible:,} · candidates {counts}", flush=True)

    # Validate reservoir candidates and select the exact tier quotas.
    selected = []
    selected_ids = set()
    selected_fingerprints = set()
    validation_candidates = 0
    for tier_index, tier in enumerate(TIER_RULES):
        valid_rows = []
        for row in candidates[tier_index]:
            validation_candidates += 1
            item = parse_and_validate(row, chess, args.min_popularity)
            if not item:
                continue
            fingerprint = (item["fen"], tuple(item["moves"]))
            # The source export can contain repeated rows. Skip duplicates while
            # filling each tier quota instead of selecting them and failing at the end.
            if item["id"] in selected_ids or fingerprint in selected_fingerprints:
                continue
            selected_ids.add(item["id"])
            selected_fingerprints.add(fingerprint)
            valid_rows.append(item)
            if len(valid_rows) >= quotas[tier_index]:
                break
        if len(valid_rows) < quotas[tier_index]:
            raise SystemExit(
                f"Tier {tier[0]}: found {len(valid_rows):,} unique validated puzzles; "
                f"need {quotas[tier_index]:,}. Try a lower --min-popularity value or increase candidate sampling."
            )
        selected.extend(valid_rows)
    rng.shuffle(selected)
    payload = {
        "schemaVersion": 3,
        "count": len(selected),
        "source": "Lichess Open Database",
        "sourceUrl": URL,
        "license": "CC0-1.0",
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "seed": args.seed,
        "difficultyDistribution": {tier[0]: quotas[i] for i, tier in enumerate(TIER_RULES)},
        "puzzles": selected,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    temporary = OUT.with_suffix(".tmp")
    temporary.write_text(json.dumps(payload, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    temporary.replace(OUT)
    print(f"\nSUCCESS: wrote {len(selected):,} validated unique Lichess puzzles to {OUT}")
    print(f"Rows scanned: {scanned:,}; filtered candidates: {eligible:,}; validated candidates examined: {validation_candidates:,}")
    print("Distribution: " + ", ".join(f"{name}={count}" for name, count in payload["difficultyDistribution"].items()))
    # Keep the compressed export by default for safe repeat builds; it is several hundred MB.
    if not args.keep_download and not args.source_file:
        CACHE.unlink(missing_ok=True)


if __name__ == "__main__":
    main()
