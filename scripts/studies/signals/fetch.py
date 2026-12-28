"""Reconstruct the UCR inputs from public per-dataset archives. No installation of upstream code."""
from concurrent.futures import ThreadPoolExecutor
from collections import Counter
from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile
from io import BytesIO
import json
import time
import urllib.request

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[2]/".work/study45"
BASE="https://www.timeseriesclassification.com/aeon-toolkit/"
NAMES="""Chinatown Coffee DistalPhalanxOutlineCorrect ECG200 Earthquakes GunPoint Ham Herring
ItalyPowerDemand Lightning2 Plane SonyAIBORobotSurface2 Trace Wafer WormsTwoClass Yoga""".split()


def parse(data):
    series=[]
    ready=False
    for line in data.decode("latin1").splitlines():
        line=line.strip()
        if not line or line.startswith("#"):
            continue
        if not ready:
            ready=line.lower()=="@data"
            continue
        values,label=line.split(":")
        x=tuple(float(s) for s in values.split(","))
        assert all(abs(a)<1e100 for a in x)
        series.append((x,label.strip()))
    assert series and len({len(x) for x,y in series})==1
    return series


def get(name):
    files=[ROOT/(name+"_"+s+".ts") for s in ("TRAIN","TEST")]
    if not all(f.exists() for f in files):
        for t in range(3):
            try:
                with urllib.request.urlopen(BASE+name+".zip",timeout=45) as resp:
                    z=ZipFile(BytesIO(resp.read()))
                for f in files:
                    assert z.getinfo(f.name).file_size<120_000_000
                    f.write_bytes(z.read(f.name))
                break
            except Exception:
                if t==2:
                    raise
                time.sleep(2**t)
    data=[f.read_bytes() for f in files]
    train,test=map(parse,data)
    seen={x for x,y in test}
    keep={}
    for x,y in train:
        if x not in seen:
            keep.setdefault(x,y)
    return dict(url=BASE+name+".zip",hashes=[sha256(s).hexdigest() for s in data],
                train=len(train),test=len(test),uniqueTest=len(seen),
                usableTrain=len(keep),length=len(train[0][0]),counts=dict(sorted(Counter(keep.values()).items())))


def main():
    ROOT.mkdir(exist_ok=True,parents=True)
    with ThreadPoolExecutor(5) as pool:
        results={name:pool.submit(get,name) for name in NAMES}
        refs={}
        for name,f in results.items():
            try:
                row=f.result()
                print(name,*[row[k] for k in ("usableTrain","test","uniqueTest","length","counts")],flush=True)
                refs[name]=row
            except Exception as e:
                print(name,type(e).__name__,str(e)[:80],flush=True)
    assert list(refs)==NAMES
    path=HERE/"inputs.json"
    if path.exists():
        assert json.loads(path.read_bytes())==refs
    else:
        with path.open("x",encoding="utf8",newline="\n") as f:
            f.write(json.dumps(refs,indent=2)+"\n")


if __name__=="__main__":
    main()
