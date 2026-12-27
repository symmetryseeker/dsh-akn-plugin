"""Synthetic unit tests only. No model results, network, or corpus required."""
import json,random,unittest
from analyse import ARMS,HERE,N,align,analyse,unique
from power import Q,exact,two_sided

class Checks(unittest.TestCase):
    def test_pins(self):
        def read(name):
            return json.loads((HERE/(name+'.json')).read_bytes(),object_pairs_hook=unique)
        plan=read('panel')
        schedule=read('schedule')
        self.assertEqual(plan['commitments']['blind'],schedule['panel'])
        self.assertEqual(schedule['arms'],list(ARMS))
        self.assertEqual(schedule['logicalSlots'],N*182*len(ARMS))
        self.assertEqual(plan['pools'],N)
        power=read('power')
        self.assertTrue(power['simulationOnly'])
        self.assertEqual(power['discordance'],Q)
        self.assertEqual(len(power['scenarios']),16)

    def test_exact(self):
        rng=random.Random(13011)
        for n in (1,2,4,8,N):
            for _ in range(10):
                d=[rng.randrange(-12,13) for _ in range(n)]
                self.assertEqual(two_sided(d),exact(d))
        self.assertEqual(two_sided([0]*N),1)

    def test_preregistered_gate(self):
        rows=[]
        for pool in range(N):
            for j in range(182):
                gold=min(j,150)
                r=dict.fromkeys(ARMS,gold)
                r.update(pool=pool,node=(j+pool)%4,gold=gold)
                if j==0:
                    r['random']=1
                rows.append(r)
        result=analyse(rows)
        first,second=result['comparisons'][:2]
        self.assertEqual(first['p'],1)
        self.assertLess(second['p'],.05)
        self.assertFalse(second['confirmatory'])
        for r in rows:
            if r['gold']==0:
                r['local']=1
            if r['gold']==150:
                r['network']=-1
        result=analyse(rows)
        first,second=result['comparisons'][:2]
        self.assertTrue(first['positive'] and second['positive'])
        self.assertFalse(first['sensitivityPass'])
        self.assertEqual(first['oosErrorDeltaPP'],100)
        self.assertEqual(first['gains'],N)
        self.assertEqual(result['interaction']['pp'],first['pp'])

    def test_ledger(self):
        with self.assertRaises(ValueError):
            json.loads('{"x":0,"x":1}',object_pairs_hook=unique)
        plan={'schedule':'fixture'}
        history={'h'+str(i):0 for i in range(448*N)}
        gold=history.copy()
        rows=[]
        responses={}
        for i in range(182*N):
            uid='q'+str(i)
            gold[uid]=min(i%182,150)
            rows.append(dict(uid=uid,node=i%4,pool=i//182,cards=dict.fromkeys(ARMS,None)))
            responses[uid]=dict.fromkeys(ARMS,0)
        ledger=dict(**plan,history=history,responses=responses)
        self.assertEqual(len(align(plan,rows,gold,ledger)),182*N)
        for bad in (1,True,-3,151):
            responses['q0']['network']=bad
            with self.assertRaises(ValueError):
                align(plan,rows,gold,ledger)
        del responses['q0']
        with self.assertRaises(ValueError):
            align(plan,rows,gold,ledger)

if __name__=='__main__':
    unittest.main()
