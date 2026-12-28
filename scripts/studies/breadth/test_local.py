"""Optional tests of prototype computation and support budgets, before scoring."""
import unittest
from agent import np,gram,predict,forecasts
from blind import labels


class Receivers(unittest.TestCase):
    def test_loo(self):
        for seed in range(5):
            x=np.random.default_rng(seed).normal(size=(20,6))
            y=np.arange(len(x))%6
            y[6:]=np.where(y[6:]==0,2,y[6:])
            expected=[]
            for j in range(len(x)):
                classes=sorted(set(np.delete(y,j)))
                M=np.array([x[(y==c)&(np.arange(len(x))!=j)].mean(axis=0) for c in classes])
                center=M.mean(axis=0)
                sims=[(x[j]-center)@(row-center)/np.linalg.norm(row-center) for row in M]
                expected.append(classes[np.argmax(sims)])
            self.assertEqual(forecasts(gram(x,x),y),expected)

    def test_control(self):
        items = [[4*c+i,i,(c+1)%5,c] for c in range(5) for i in range(4)]
        for i in range(4):
            chosen=labels(items,i,5)
            self.assertTrue((chosen["P"]>=0).sum()==(chosen["M"]>=0).sum()==5)
            self.assertEqual((chosen["S"]!=chosen["R"]).sum(),15)
            self.assertTrue(np.array_equal(chosen["G"],chosen["R"]))

    def test_zero(self):
        self.assertEqual(predict(np.eye(2),np.zeros((1,2)),np.array([1,0]))[0],0)


if __name__=="__main__":
    unittest.main()
