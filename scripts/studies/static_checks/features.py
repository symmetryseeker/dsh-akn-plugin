"""Recompute all study 37 checks while extracting study 39's six binary flags."""
import csv
import json
import sys

from pack import load, HERE
from rules import features


def main():
    assert sys.version_info[:2]==(3,12)
    problems = load("problems.json")
    responses = load("all_outputs.json")
    models = json.loads((HERE/"source.json").read_bytes())["models"]
    with (HERE/"checks.csv").open(encoding="utf8") as f:
        rows = list(csv.DictReader(f))
    result = []
    for j,r in enumerate(rows):
        i = int(r["model"])
        q = j//16
        assert r["id"]==problems[q]["question_id"] and j%16==i
        flags,old = features(responses[models[i]][q]["code_list"],r["host"]=="leetcode.com")
        assert old==tuple(int(r[k]) for k in ("first","central","supported","parsed","compliant"))
        result.append([r["id"],i,bytes(flags).hex()])
        if (j+1)%2000==0:
            print(j+1,flush=True)
    with (HERE/"flags.csv").open("w",encoding="utf8",newline="") as f:
        w = csv.writer(f,lineterminator="\n")
        w.writerow(["id","model","flags"])
        w.writerows(result)


if __name__=="__main__":
    main()
