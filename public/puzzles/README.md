# Required offline puzzle dataset

The application loads `/puzzles/puzzle-bank.json` and expects a JSON object with a `puzzles` array containing exactly 2,000 validated Lichess CC0 records.

The generator and validator are included:

```powershell
python -m pip install -r scripts/puzzle-requirements.txt
python scripts/build-puzzle-bank.py --count 2000
python scripts/validate-puzzle-bank.py
```

The actual generated JSON was not attached with the source archive used for this handoff, so it is intentionally not replaced with fabricated or sample records. Do not copy the separate 1,000-puzzle file to this path.
