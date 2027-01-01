"""Reconstruct the Monash prefixes and independently replay all five actions."""
import sys
from pathlib import Path
import numpy as np
from learn import HERE,FREQ,NAMES,load
from mirror import frozen,matrices
from build import series
from verify import verify_chunk


def check(root,grade=False):
    panels,_ = frozen(root)
    if grade:
        assert load(root/'public-lock.json')==load(HERE/'lock.json')
        from evaluate import scores
        answers = iter(scores())
    plans = matrices(root,panels)
    for freq in NAMES:
        h,m = FREQ[freq]
        rows = [r for f,_,group in panels if f==freq for r in group]
        ids = {r[0] for r in rows}
        training,truth = {},{}
        for key,fields in series(root,freq):
            if key in ids:
                tokens = fields.split(',')
                training[key] = np.array(tokens[:-h],dtype=np.longdouble)
                if grade:
                    truth[key] = np.array(tokens[-h:],dtype=np.longdouble)
        assert len(training)==len(rows)
        for i in range(0,len(rows),128):
            verify_chunk(rows[i:i+128],training,h,m,plans,truth,answers if grade else None)
        print(freq,len(rows),'verified prefix decisions. Checked test scores:',grade)
    assert next(plans,None) is None
    if grade:
        assert next(answers,None) is None


if __name__=='__main__':
    check(Path(sys.argv[1]),'--scores' in sys.argv)
