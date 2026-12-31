"""Fetch the pinned public SGD development split only. Not used for scoring or CI."""
from pathlib import Path
from hashlib import sha256
from concurrent.futures import ThreadPoolExecutor
import json
import time
import urllib.request

REV = "e852981ae34990f4358979625854259302feaa78"
URL = f"https://raw.githubusercontent.com/google-research-datasets/dstc8-schema-guided-dialogue/{REV}/dev/"
NAMES = ["schema.json"] + [f"dialogues_{i:03}.json" for i in range(1, 21)]
ROOT = Path(".work/sgd60/dev")
HERE = Path(__file__).resolve().parent


def obtain(name):
    path = ROOT / name
    if not path.exists():
        for attempt in range(3):
            try:
                with urllib.request.urlopen(URL + name, timeout=50) as req:
                    data = req.read()
                if not isinstance(json.loads(data), list):
                    raise ValueError(name)
                break
            except (OSError, ValueError):
                if attempt == 2:
                    raise
                time.sleep(2**attempt)
        with path.open("xb") as f:
            f.write(data)
    return sha256(path.read_bytes()).hexdigest()


if __name__ == "__main__":
    ROOT.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(max_workers=4) as workers:
        hashes = dict(zip(NAMES, workers.map(obtain, NAMES)))
    if (HERE / "inputs.json").exists():
        expected = json.loads((HERE / "inputs.json").read_text(encoding="utf8"))
        if hashes != expected["files"] or REV != expected["revision"]:
            raise ValueError("Unexpected development data")
    print("SGD development files:", len(hashes))
