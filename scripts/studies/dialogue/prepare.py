"""Build the public development roster without fitting a model or inspecting intent labels."""
import json
import re
import sys
import unicodedata
from collections import defaultdict
from hashlib import sha256
from obtain import HERE, NAMES, REV, ROOT


def require(ok, message):
    if not ok:
        raise ValueError(message)


def compact(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=True, separators=(",", ":"))


def digest(value):
    return sha256(compact(value).encode()).hexdigest()


def file_digest(name):
    return sha256((HERE / name).read_text(encoding="utf8").encode()).hexdigest()


def normalize(s):
    return " ".join(unicodedata.normalize("NFKC", s).casefold().split())


def tokens(s):
    return re.findall("[a-z0-9]+", normalize(s))[:64]


def inventory():
    files = {name: sha256((ROOT/name).read_bytes()).hexdigest() for name in NAMES}
    schema = json.loads((ROOT/"schema.json").read_bytes())
    labels = {x["service_name"]: sorted(["NONE"] + [y["name"] for y in x["intents"]]) for x in schema}
    seen = set()
    groups = defaultdict(list)
    for filename in NAMES[1:]:
        for d in json.loads((ROOT/filename).read_bytes()):
            uid = d["dialogue_id"]
            require(uid not in seen, "Duplicate dialogue ID")
            seen.add(uid)
            transcript, turns, frames = [], [], []
            for i, turn in enumerate(d["turns"]):
                who = turn["speaker"]
                require(who in ("USER", "SYSTEM"), "Unexpected turn")
                transcript.append([who, normalize(turn["utterance"])])
                turns.append((who, tokens(turn["utterance"])))
                if who == "USER":
                    for frame in turn["frames"]:
                        service = frame["service"]
                        require(service in labels, "Unknown service")
                        # Keep the reference outside the feature view. It is
                        # accessed only when fitting or independently grading.
                        frames.append((i, service, frame))
            require(frames, "Empty dialogue")
            groups[digest(["sgd60-v1", transcript])].append((uid, turns, frames))
    keys = sorted(groups)
    n = len(keys)
    ranges = {"fit": keys[:n//2], "choice": keys[n//2:7*n//10], "screen": keys[7*n//10:]}
    blocks = {name: [sorted(groups[k], key=lambda d: d[0]) for k in zone] for name, zone in ranges.items()}
    stats = {}
    for name, pools in blocks.items():
        roster = [[[uid, [[i, service] for i, service, _ in tasks]] for uid, _, tasks in pool] for pool in pools]
        sizes = [sum(len(tasks) for _, tasks in pool) for pool in roster]
        stats[name] = dict(pools=len(pools), dialogues=sum(map(len,pools)), frames=sum(sizes),
                           roster=digest(roster), sizes=sizes)
    lock = dict(phase="pre-score-development", revision=REV, files=files, splits=stats,
                services=len(labels), source={f: file_digest(f) for f in
                    ("prepare.py", "receiver.py", "pilot.py", "screen.mjs", "../../../docs/study-60-plan.md")})
    return lock, labels, blocks


if __name__ == "__main__":
    require(sys.argv[1:] in (["--lock"], ["--check"]), "Expected --lock or --check")
    lock, _, _ = inventory()
    dest = HERE/"inputs.json"
    if sys.argv[1:] == ["--lock"]:
        with dest.open("x", encoding="utf8", newline="\n") as out:
            out.write(json.dumps(lock, indent=2) + "\n")
    else:
        require(lock == json.loads(dest.read_text(encoding="utf8")), "Roster or source changed")
    for name, s in lock["splits"].items():
        print(name, s["pools"], s["dialogues"], s["frames"])
