"""Check a common target per item, including zero labels and unequal costs."""
from itertools import product
from accounting import ceiling


def check():
    # Enumerate every three-label pattern of first votes and two actions for
    # two recipients. An extra absent target allows the neutral upper bound.
    arms=list(product(range(3),repeat=3))
    total=0
    for a,b in product(arms,repeat=2):
        for counts in product([0,2],repeat=4):
            votes=[[(o,0),(x,counts[2*i]),(y,counts[2*i+1])] for i,(o,x,y) in enumerate((a,b))]
            def value(row,gold,j):
                guess,n=row[j]
                first=row[0][0]
                return (int(guess==gold)-int(first==gold))*(12000 if first==gold else 8000)-9*n
            exact=max(sum(value(row,g,1)-value(row,g,2) for row in votes) for g in range(4))
            assert exact==ceiling(votes,1,2)
            total+=1
    print('Verified shared-target upper bound on',total,'two-recipient configurations')


if __name__=='__main__':
    assert __debug__
    check()
