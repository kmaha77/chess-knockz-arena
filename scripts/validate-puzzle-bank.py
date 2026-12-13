#!/usr/bin/env python3
"""Validate the shipped Lichess CC0 offline puzzle bank and write an audit report."""
import json
import sys
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BANK = ROOT / "public" / "puzzles" / "puzzle-bank.json"
REPORT = ROOT / "reports" / "puzzle-validation-report.json"
EXPECTED_DISTRIBUTION = {"Easy": 6250, "Medium": 7500, "Hard": 6250, "Expert": 5000}

try:
    import chess
except ImportError:
    chess = None

errors = []
ids = set()
fingerprints = set()
distribution = Counter()
theme_counts = Counter()
valid_count = 0
payload = None

if not BANK.exists():
    errors.append("Missing required dataset: public/puzzles/puzzle-bank.json")
else:
    if chess is None:
        errors.append("Missing validation dependency: install scripts/puzzle-requirements.txt")
    try:
        payload = json.loads(BANK.read_text(encoding="utf-8"))
        rows = payload.get("puzzles", [])
        if not isinstance(rows, list):
            errors.append("puzzles must be an array")
            rows = []
        for index, item in enumerate(rows if chess is not None else []):
            prefix = f"puzzles[{index}]"
            try:
                pid = str(item["id"])
                if not pid:
                    raise ValueError("missing puzzle ID")
                if pid in ids:
                    raise ValueError(f"duplicate puzzle ID {pid}")
                ids.add(pid)
                if item.get("source") != "Lichess Open Database" or item.get("license") != "CC0-1.0":
                    raise ValueError("source/license metadata missing or unexpected")
                rating = int(item["rating"])
                difficulty = item["difficulty"]
                expected = "Easy" if rating < 1000 else "Medium" if rating < 1500 else "Hard" if rating < 2000 else "Expert"
                if difficulty != expected:
                    raise ValueError(f"difficulty {difficulty!r} does not match rating band {expected!r}")
                board = chess.Board(item["fen"])
                if not board.is_valid():
                    raise ValueError("invalid FEN position")
                if "sourceFen" in item and "setupMove" in item:
                    source_board = chess.Board(item["sourceFen"])
                    setup = chess.Move.from_uci(item["setupMove"])
                    if not source_board.is_valid() or setup not in source_board.legal_moves:
                        raise ValueError("invalid source FEN or setup move")
                    source_board.push(setup)
                    if source_board.fen() != board.fen():
                        raise ValueError("stored FEN does not match source FEN after setup move")
                moves = item.get("moves")
                if not isinstance(moves, list) or not moves:
                    raise ValueError("missing solution move sequence")
                for ply, uci in enumerate(moves):
                    move = chess.Move.from_uci(uci)
                    if move not in board.legal_moves:
                        raise ValueError(f"illegal solution move at ply {ply + 1}: {uci}")
                    board.push(move)
                fingerprint = (item["fen"], tuple(moves))
                if fingerprint in fingerprints:
                    raise ValueError("duplicate position/solution record")
                fingerprints.add(fingerprint)
                distribution[difficulty] += 1
                theme_counts.update(item.get("themes") or [])
                valid_count += 1
            except Exception as exc:
                errors.append(f"{prefix}: {exc}")
    except Exception as exc:
        errors.append(f"Could not read or parse puzzle bank: {exc}")

count = len(payload.get("puzzles", [])) if isinstance(payload, dict) and isinstance(payload.get("puzzles"), list) else 0
if count != 25000:
    errors.append(f"Expected exactly 25,000 puzzle records; found {count}")
if distribution != Counter(EXPECTED_DISTRIBUTION):
    errors.append(f"Difficulty distribution mismatch: expected {EXPECTED_DISTRIBUTION}; found {dict(distribution)}")
if isinstance(payload, dict) and payload.get("license") != "CC0-1.0":
    errors.append("Top-level CC0-1.0 license metadata is missing")

report = {
    "generatedAt": datetime.now(timezone.utc).isoformat(),
    "datasetPath": str(BANK.relative_to(ROOT)),
    "source": payload.get("source") if isinstance(payload, dict) else None,
    "sourceUrl": payload.get("sourceUrl") if isinstance(payload, dict) else None,
    "license": payload.get("license") if isinstance(payload, dict) else None,
    "recordCount": count,
    "validRecordCount": valid_count,
    "uniqueIdCount": len(ids),
    "duplicateIdCount": count - len(ids),
    "duplicatePositionSolutionCount": max(0, valid_count - len(fingerprints)),
    "difficultyDistribution": dict(distribution),
    "themeDistribution": dict(theme_counts.most_common()),
    "errors": errors,
    "passed": not errors,
}
REPORT.parent.mkdir(parents=True, exist_ok=True)
REPORT.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
print(f"Puzzle records: {count:,}")
print(f"Valid records: {valid_count:,}")
print(f"Unique IDs: {len(ids):,}")
print(f"Difficulty distribution: {dict(distribution)}")
print(f"Errors: {len(errors)}")
print(f"Report: {REPORT}")
for error in errors[:30]:
    print(f" - {error}")
if errors:
    sys.exit(1)
print("PASS: exactly 25,000 unique CC0 puzzle records, expected tier mix, valid FENs and legal solution lines.")
