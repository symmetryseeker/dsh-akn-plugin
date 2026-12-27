"""Power sensitivity for the preregistered two-sided, whole-pool sign flip.
Simulated outcomes only. No CLINC scores are computed by this file.
"""
import argparse, bisect, json, math, random, sys
from pathlib import Path
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent))
from paired import exact

N, M, REPS = 28, 150, 10000
PILOT=json.loads((HERE.parent/'intent/evidence/results.json').read_bytes())['primary']
Q=(PILOT['gains']+PILOT['losses'])/PILOT['n']
assert (PILOT['gains'],PILOT['losses'],PILOT['n'])==(39,26,308)

def two_sided(values):
    # Count the subsets whose flipped sum lies in each tail. The coefficient
    # of z^k in product(1+z^|x|) counts sign patterns with negative mass k.
    # Pack base 2^(n+1) digits to avoid carries. Cross-check with paired.exact.
    obs=abs(sum(values))
    if not obs:
        return 1.0
    width=len(values)+1
    limit=(sum(map(abs,values))-obs)//2
    mask=(1<<((limit+1)*width))-1
    poly=1
    for x in values:
        poly=(poly+(poly<<(width*abs(x)))) & mask
    count=poly%((1<<width)-1)
    return 2*count/2**len(values)

def cdf(mean):
    p_win,p_loss=(Q+mean)/2,(Q-mean)/2
    assert min(p_win,p_loss)>=0
    a=[1.]
    for _ in range(M):
        b=[0.]*(len(a)+2)
        for k,w in enumerate(a):
            b[k]+=p_loss*w
            b[k+1]+=(1-Q)*w
            b[k+2]+=p_win*w
        a=b
    for i in range(1,len(a)):
        a[i]+=a[i-1]
    assert abs(a[-1]-1)<1e-10
    a[-1]=1.
    return a

def simulate(effect,rho):
    # Conditional on the history pool, paired differences are i.i.d. The
    # shared shift produces the specified correlation in signed differences.
    shift=math.sqrt(rho*(Q-effect**2))
    dist=[cdf(effect-shift),cdf(effect+shift)]
    rng=random.Random(f'aen13/{effect}/{rho}')
    reject=positive=0
    for i in range(REPS):
        delta=[bisect.bisect_left(dist[rng.getrandbits(1)],rng.random())-M for _ in range(N)]
        p=two_sided(delta)
        if i<2:
            assert p==exact(delta)
        if p<.05:
            reject+=1
            positive+=sum(delta)>0
    return dict(delta=effect,icc=rho,rejection=reject/REPS,positive=positive/REPS)

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--write',action='store_true')
    args=parser.parse_args()
    rows=[simulate(e,r) for e in (0.,.02,.04,.06) for r in (0.,.005,.01,.02)]
    output=dict(simulationOnly=True,discordance=Q,pools=N,size=M,repetitions=REPS,scenarios=rows)
    dest=HERE/'power.json'
    if args.write:
        dest.write_bytes((json.dumps(output,indent=2)+'\n').encode())
    assert json.loads(dest.read_bytes())==output
    for e in (0.,.02,.04,.06):
        print('effect',e,'two-sided rejection',*[r['rejection'] for r in rows if r['delta']==e])

if __name__=='__main__':
    main()
