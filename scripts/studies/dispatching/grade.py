"""Apply original times to locked orders. Never invoke the candidate generator here."""
import csv
import io
import json
import sys
from pathlib import Path
from project import HERE, load, ARMS, save
from verify import locked, makespan


def grade(root):
    locked(root)
    assert (root/'public-lock.json').read_text()==(HERE/'lock.json').read_text()
    original,manifest = load(root)
    assert manifest==json.loads((HERE/'source.json').read_bytes())['manifest']
    plans = json.loads((root/'plans.json').read_bytes())[82:]
    choices = json.loads((root/'choices.json').read_bytes())
    stream = io.StringIO()
    writer = csv.writer(stream,lineterminator='\n')
    writer.writerow(['case','jobs','machines','receiver','rotation',*[k+'id' for k in ARMS],*ARMS])
    actual = []
    for shop,orders,entry in zip(original[82:],plans,choices,strict=True):
        assert shop['name']==entry['name'] and len(entry['rows'])==16
        routes,times = shop['routes'],shop['times']
        values = [makespan(routes,times,o) for o in orders]
        actual.append(values)
        for i,row in enumerate(entry['rows']):
            writer.writerow([shop['name'],len(routes),len(routes[0]),*divmod(i,4),*row,*[values[x] for x in row]])
    save(root/'actual.json',actual)
    return stream.getvalue()


if __name__=='__main__':
    text = grade(Path(sys.argv[1]))
    dest = HERE/'windows.csv'
    if '--check' in sys.argv:
        assert text==dest.read_text()
    else:
        with dest.open('x',newline='\n') as f:
            f.write(text)
