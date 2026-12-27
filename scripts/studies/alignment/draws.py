"""The only pseudorandom part of study 32. Export indices for independent replay."""
import random


def blocks(n):
    for index in range(10):
        rng = random.Random(32000+index)
        yield [rng.sample(range(n), 14) for _ in range(500)]


if __name__ == "__main__":
    import json
    import pathlib
    import csv
    with pathlib.Path(__file__).with_name("panel.csv").open(encoding="utf-8", newline="") as fp:
        n = sum(r["split"] == "train" for r in csv.DictReader(fp))
    print(json.dumps(list(blocks(n)), separators=(",", ":")))
