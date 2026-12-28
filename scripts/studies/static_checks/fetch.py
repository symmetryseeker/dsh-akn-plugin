"""Optional pinned archive fetch. No inference requests or access keys."""
from hashlib import file_digest
from urllib.request import Request, urlopen
import time

from pack import CACHE, REV, SOURCES

BASE = "https://huggingface.co/spaces/livecodebench/code_generation_samples/resolve/"+REV+"/"
SIZES = {"problems.json":1552205,"all_outputs.json":284487753}


def matches(path,pin):
    if not path.exists():
        return False
    with path.open("rb") as fp:
        return file_digest(fp,"sha256").hexdigest()==pin


def fetch(name,pin):
    target = CACHE/name
    if matches(target,pin):
        return
    size = SIZES[name]
    step = 8*1024*1024
    tmp = target.with_suffix(".download")
    with tmp.open("wb") as out:
        for start in range(0,size,step):
            end = min(size,start+step)-1
            for attempt in range(5):
                try:
                    request = Request(BASE+name+f"?part={start}&attempt={attempt}",
                                      headers={"Range":f"bytes={start}-{end}"})
                    with urlopen(request,timeout=90) as r:
                        block = r.read(end-start+2)
                    if len(block)!=end-start+1:
                        raise ValueError("Truncated or oversized block")
                    break
                except (OSError,ValueError):
                    if attempt==4:
                        raise
                    time.sleep(2**attempt)
            out.write(block)
    if not matches(tmp,pin):
        raise ValueError("Unexpected source digest")
    tmp.replace(target)


if __name__=="__main__":
    CACHE.mkdir(parents=True,exist_ok=True)
    for name,pin in SOURCES.items():
        fetch(name,pin)
        print("verified",name)
