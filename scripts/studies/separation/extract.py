"""Read only the two pre-grading commitments from study 92. No label columns."""
import csv
from hashlib import sha256
import io
import json
from pathlib import Path
import sys

HERE = Path(__file__).resolve().parent
FROZEN = {
    'requests':'827d9a6e7977e8b2547c3ac73a921da6eb0130e53ba47279951cb91d4a09ca38',
    'decisions':'12e620dc5bc72b27695435ec70bf70bebc1c21312638424dd9a152afc2a48808',
}


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def load(root, name):
    raw = (root/(name+'.json')).read_bytes()
    require(sha256(raw).hexdigest()==FROZEN[name], 'pre-score commitment changed')
    return json.loads(raw)


def build(root):
    lock = json.loads((HERE.parent/'challenge'/'lock.json').read_bytes())
    require(all(lock[name]==d for name,d in FROZEN.items()),'wrong study')
    schedules, decisions = load(root,'requests'),load(root,'decisions')
    require(len(schedules)==len(decisions)==400,'missing batch')
    order = sorted(range(10000),key=lambda x:sha256(f'aen92/position/{x}'.encode()).digest())
    stream=io.StringIO()
    writer=csv.writer(stream,lineterminator='\n')
    writer.writerow(['model','batch','requests','overlap','different','dHeld','qHeld'])
    for k,(schedule,answers) in enumerate(zip(schedules,decisions)):
        m,b=divmod(k,100)
        _,_,ids,(d,q,_,_)=schedule
        require(schedule[:2]==answers[:2]==[m,b] and ids==order[b*100:b*100+100],'bad order')
        D,Q=set(d),set(q)
        require(len(d)==len(q)==len(D)==len(Q)<=5 and (D|Q)<=set(ids),'bad schedule')
        rows=answers[2]
        require([r[0] for r in rows]==ids,'missing item')
        differing=dh=qh=0
        for i,eligible,proposal,local,_,_,q_answer,_,_,_,d_answer in rows:
            if i in D|Q:
                require(eligible and proposal!=local,'not eligible')
            for group,answer in [(D,d_answer),(Q,q_answer)]:
                require(answer in [local,proposal,None] if i in group else answer==local,'invalid response')
            if d_answer!=q_answer:
                require(i in D^Q,'different answer outside symmetric difference')
                differing+=1
                dh+=int(d_answer is None)
                qh+=int(q_answer is None)
        writer.writerow([m,b,len(D),len(D&Q),differing,dh,qh])
    return stream.getvalue()


if __name__=='__main__':
    data=build(Path(sys.argv[1]))
    out=HERE/'capacities.csv'
    if '--check' in sys.argv:
        require(out.read_text(encoding='utf8')==data,'different capacities')
    else:
        out.write_text(data,encoding='utf8',newline='\n')
    print('Verified two commitments and 400 aggregate batch capacities')
