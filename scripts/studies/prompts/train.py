"""Fit only on the twelve designated development subjects."""
from panel import read, DEV, HERE
from transfer import fit, MIXES
import json

if __name__=="__main__":
    data=read()
    weights=fit({s:data[s] for s in DEV})
    out=dict(development=DEV,grid=MIXES,weights=weights)
    (HERE/"weights.json").write_text(json.dumps(out,indent=2)+"\n",encoding="utf-8",newline="\n")
    print("Development subjects:",len(DEV))
    print("Receivers assigning nonzero peer weight:",sum(w["shared"][2]>0 for w in weights.values()))
