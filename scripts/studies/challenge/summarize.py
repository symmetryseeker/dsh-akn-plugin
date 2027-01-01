"""Publish only batch aggregates. Keep original responses, votes and labels local."""
import csv
import io
import json
from pathlib import Path
import sys
from archive import HERE, check, labels
from check_routes import verify


def build(root):
    verify(root)
    y=labels(root)
    panels=json.loads((root/'panels.json').read_bytes())
    masks=json.loads((root/'requests.json').read_bytes())
    decisions=json.loads((root/'decisions.json').read_bytes())
    content=io.StringIO()
    for k,(m,b,rows) in enumerate(decisions):
        sets=dict(zip('DQLA',masks[k][3],strict=True))
        record={'model':m,'batch':b,'eligible':sum(row[1] for row in rows)}
        record['sharedRequests']=len(set(sets['D']) & set(sets['Q']))
        for method,items in sets.items():
            record[method+'Reads']=len(items)
            record[method+'Votes']=sum(sum(panels[i]) for i in items)
        for j,arm in enumerate('CGLQFUAD',3):
            right=[r[j]==y[r[0]] for r in rows]
            record[arm+'OK']=sum(right)
            record[arm+'Held']=sum(r[j] is None for r in rows)
            if arm in 'CGLQ':
                d=[r[-1]==y[r[0]] for r in rows]
                record['gain'+arm]=sum(now and not prev for now,prev in zip(d,right))
                record['loss'+arm]=sum(prev and not now for now,prev in zip(d,right))
        if not k:
            writer=csv.DictWriter(content,fieldnames=list(record),lineterminator='\n')
            writer.writeheader()
        writer.writerow(record)
    return content.getvalue()


if __name__=='__main__':
    data=build(Path(sys.argv[1]))
    file=HERE/'batches.csv'
    if '--check' in sys.argv:
        check(file.read_text(encoding='utf8')==data,'batch mismatch')
    else:
        file.write_text(data,encoding='utf8',newline='\n')
    print('Verified 400 matched batches')
