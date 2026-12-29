"""Recount the frozen validation run without importing the search implementation."""
from collections import deque
from hashlib import sha256
from itertools import permutations
from pathlib import Path
import csv
import json
import re
import sys

if not __debug__:
    raise RuntimeError("Keep assertions enabled")
assert sys.argv[1:] in ([], ["--data"])
HERE = Path(__file__).resolve().parent
lock = json.loads((HERE / "registration.json").read_text(encoding="utf8"))
report = json.loads((HERE / "calibration.json").read_text(encoding="utf8"))
rules = ["never", "immediate", "wall", "stall-8", "stall-32", "stall-128"]
assert report["phase"] == "validation-only" and report["study"] == 59
assert report["preregistration"] == lock["pairedRouteDigest"] and lock["pullOrder"] == rules
assert report["validSHA256"] == lock["files"]["valid"]
assert report["excluded"] == lock["index"]["excluded"] == [110, 340, 758]
assert report["tasks"] == lock["index"]["calibrationPools"] == 997
assert report["denominator"] == 512000
assert re.fullmatch(r"sha256:[a-f0-9]{64}", report["materialDigest"])


def digest(value):
    compact = json.dumps(value, sort_keys=True, separators=(",", ":"))
    return "sha256:" + sha256(compact.encode()).hexdigest()


def file_hash(path):
    return sha256((HERE / path).read_text(encoding="utf8").encode()).hexdigest()


assert set(report["source"]) == {x + ".mjs" for x in (
    "search", "verify-path", "trial", "channel", "material", "levels", "register", "calibrate")}
for name, code in report["source"].items():
    assert file_hash(name) == code, name
assert file_hash("calibration.csv") == report["csvSHA256"]


def read_valid():
    raw = Path(".work/boxoban-59-valid.txt").read_bytes()
    assert sha256(raw).hexdigest() == report["validSHA256"]
    chunks = raw.decode("ascii").rstrip().split("\n\n")
    assert len(chunks) == 1000
    levels = {}
    for i, chunk in enumerate(chunks):
        if i in report["excluded"]:
            continue
        key, *rows = chunk.splitlines()
        assert key == f"; {i}" and len(rows) == 10 and all(len(r) == 10 for r in rows)
        levels[i] = {complex(x, y): c for y, r in enumerate(rows) for x, c in enumerate(r) if c != "#"}
    return levels


DIR = {"d": 1j, "r": 1, "u": -1j, "l": -1}


def setup(board):
    boxes = tuple(p for p, c in board.items() if c == "$")
    goals = tuple(p for p, c in board.items() if c == ".")
    player, = (p for p, c in board.items() if c == "@")
    assert len(boxes) == len(goals) == 4
    # Independent wall distances from boxes, not goals.
    dist = {}
    for b in boxes:
        d = {b: 0}
        queue = deque([b])
        while queue:
            p = queue.popleft()
            for step in DIR.values():
                if p + step in board and p + step not in d:
                    d[p + step] = d[p] + 1
                    queue.append(p + step)
        dist[b] = d
    w = min(sum(dist[b].get(t, float("inf")) for b, t in zip(boxes, perm)) for perm in permutations(goals))
    m = min(sum(abs((b-t).real) + abs((b-t).imag) for b, t in zip(boxes, perm)) for perm in permutations(goals))
    return player, set(boxes), set(goals), int(w > m)


def replay(board, start, path):
    player, initial, goals, _ = start
    boxes = initial.copy()
    for code in path:
        assert boxes != goals
        step = DIR[code.lower()]
        player += step
        assert player in board and code.isupper() == (player in boxes)
        if code.isupper():
            assert player + step in board and player + step not in boxes
            boxes.remove(player)
            boxes.add(player + step)
    assert boxes == goals


with (HERE / "calibration.csv").open(encoding="utf8", newline="") as f:
    rows = list(csv.DictReader(f))
assert len(rows) == 6 * 997
levels = read_valid() if sys.argv[1:] else None
totals = [dict(rule=k, solved=0, invalid=0, exhausted=0, budget=0, corrected=0, regressed=0,
               reads=0, bytes=0, expanded=0, costUnits=0, netUnits=0) for k in rules]
by_task = []
for j, i in enumerate(n for n in range(1000) if n not in report["excluded"]):
    batch = rows[j*6:(j+1)*6]
    by_task.append(batch)
    risk = int(batch[0]["risk"])
    assert risk in (0, 1)
    if levels is not None:
        start = setup(levels[i])
        assert start[3] == risk
    local = batch[0]["outcome"] == "solved"
    reference_cost = 512 + 10 * int(batch[0]["expanded"])
    for rule, row, total in zip(rules, batch, totals):
        assert int(row["level"]) == i and row["rule"] == rule and int(row["risk"]) == risk
        n = int(row["expanded"])
        at = None if not row["read_at"] else int(row["read_at"])
        assert 0 <= n <= 512 and (at is None or 0 <= at <= n)
        if rule.startswith("stall"):
            assert at is None or int(rule.split("-")[1]) <= at < 512
        else:
            assert at == (0 if rule == "immediate" or (rule == "wall" and risk) else None)
        size = int(row["bytes"])
        assert (size == 0 if at is None else 0 < size <= 16384)
        outcome = row["outcome"]
        assert outcome in ("solved", "budget", "exhausted")
        if outcome != "solved":
            assert (outcome == "budget") == (n == 512)
        moves = row["moves"]
        assert bool(moves) == (outcome == "solved")
        assert re.fullmatch("[urdlURDL]*", moves) and len(moves) == int(row["steps"])
        assert sum(s.isupper() for s in moves) == int(row["pushes"]) <= n
        if levels is not None and moves:
            replay(levels[i], start, moves)
        fixed = int(not local and outcome == "solved")
        lost = int(local and outcome != "solved")
        cost = 512 + 10*n + 1536*int(at is not None)
        total[outcome] += 1
        total["reads"] += int(at is not None)
        total["bytes"] += size
        total["expanded"] += n
        total["corrected"] += fixed
        total["regressed"] += lost
        total["costUnits"] += cost
        total["netUnits"] += 512000*fixed - 768000*lost - cost + reference_cost
assert totals == report["stats"]
winner = max(range(6), key=lambda j: totals[j]["netUnits"])
assert rules[winner] == report["winner"]
retrieval = digest(["calibration-rule-v1", report["validSHA256"], report["excluded"], rules, lock["policyDigest"]])
assert report["selectedDigest"] == digest([retrieval, rules[winner], report["source"], report["csvSHA256"]])
print("Validated", len(rows), "rows. Winner:", rules[winner], "path replay:", levels is not None)
for t in totals:
    print(t["rule"], t["solved"], t["reads"], t["corrected"], t["regressed"],
          "net/1000", round(t["netUnits"] / (512 * 997), 5))

# Post-calibration headroom diagnostic. Only the winning pull rows are used.
# Even a perfect triggered response cannot improve an already solved task.
triggered = [batch[winner] for batch in by_task if batch[winner]["risk"] == "1"]
eligible = sum(r["outcome"] != "solved" for r in triggered)
extra_reads = sum(not r["read_at"] for r in triggered)
work = sum(int(r["expanded"]) for r in triggered)
ceiling = 512000*eligible - 512*997 - 1536*extra_reads + 10*work
print("Validation only: triggered, correctable, extra reads, expansions, optimistic net ceiling/1000:",
      len(triggered), eligible, extra_reads, work, round(ceiling / (512*997), 6))
