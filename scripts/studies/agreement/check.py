"""Small structural tests, independent of the downloaded example patches."""
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from evidence import edits,signatures,anonymize

def patch(start,body,filename='pkg/source.py'):
    return f'--- a/{filename}\n+++ b/{filename}\n@@ {start} @@\n{body}'

class StructuralTests(unittest.TestCase):
    def test_insert_and_replace(self):
        self.assertEqual(edits(patch('-4,0 +5','+pass   ')),[('pkg/source.py',4,0,('pass',))])
        self.assertEqual(edits(patch('-2,3 +2,3','-old\n+new\n gap\n-x\n+ y')),
            [('pkg/source.py',1,1,('new',)),('pkg/source.py',3,1,(' y',))])
        self.assertEqual(edits(patch('-3,2 +3,2','-x\n+y')),[])
        self.assertEqual(edits(patch('-3 +3','-x\n+y','pkg/tests/a.py')),[])
        self.assertEqual(edits(patch('-3 +3','-x\n+y','../a.py')),[])
        self.assertEqual(edits(patch('-3 +3','-x\n+y','pkg/test_code.py')),[])

    def test_nested_async_and_module_scope(self):
        with TemporaryDirectory() as directory:
            source=Path(directory)/'a.py'
            source.write_text('class A:\n    async def b(self):\n        def c():\n            pass\n        return c\nx=1\n')
            def at(row,value='new'):
                return signatures(edits(patch(f'-{row} +{row}',f'-old\n+{value}')),lambda name:source)
            self.assertEqual(at(4)[1],{('pkg/source.py',('A','b','c'))})
            self.assertEqual(at(5)[1],{('pkg/source.py',('A','b'))})
            self.assertEqual(at(6)[1],{('pkg/source.py',())})
            self.assertEqual(anonymize([at(4),at(4,'different'),at(3),at(5),at(6)]),
                [[1,1,1,1],[1,1,1,2],[1,1,2,3],[1,2,3,4],[1,3,4,5]])
            self.assertEqual(anonymize([at(10),[set()]*4]),[[1,0,1,1],[0]*4])

if __name__=='__main__':unittest.main()
