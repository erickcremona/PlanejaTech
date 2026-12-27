import unittest
from probe_contract import find_node, classify, FixtureError, PACKAGE

def xml(nodes, pk=PACKAGE):
    return '<hierarchy><node package="'+pk+'">'+''.join(nodes)+'</node></hierarchy>'

def node(label, cls='android.widget.CheckBox', visible=True, checked=False, checkable=True, enabled=True, pkg=PACKAGE):
    return f'<node package="{pkg}" text="{label}" content-desc="" class="{cls}" bounds="{ "[10,10][40,40]" if visible else "[0,0][0,0]"}" checked="{str(checked).lower()}" checkable="{str(checkable).lower()}" clickable="true" enabled="{str(enabled).lower()}"/>'
class ContractTests(unittest.TestCase):
    def test_valid_visible_target(self):
        self.assertEqual(find_node(xml([node('QA_NATIVE')]),'QA_NATIVE','android.widget.CheckBox')['bounds'],[10,10,40,40])
    def test_false_semantics_not_hidden_by_class(self):
        self.assertFalse(find_node(xml([node('QA_NATIVE',checkable=False)]),'QA_NATIVE','android.widget.CheckBox')['checkable'])
    def test_reject_ambiguous_offscreen_wrong_package(self):
        for x in (xml([node('QA_NATIVE'),node('QA_NATIVE')]),xml([node('QA_NATIVE',visible=False)]),xml([node('QA_NATIVE',pkg='other')]),xml([node('QA_NATIVE')],pk='other'),xml([node('QA_NATIVE',cls='android.widget.Button')])):
            with self.subTest(x=x),self.assertRaises(FixtureError): find_node(x,'QA_NATIVE','android.widget.CheckBox')
    def test_classify_behavior_and_semantics_separately(self):
        good=[dict(checkable=True,checked=value,enabled=True,result=label,buttonEnabled=value) for value,label in ((False,'OFF'),(True,'ON'),(False,'OFF'))]
        bad=[dict(s,checkable=False) for s in good]
        self.assertEqual(classify(good),{'behavior':'PASS','semantic':'PASS'})
        self.assertEqual(classify(bad),{'behavior':'PASS','semantic':'FAIL'})
        self.assertEqual(classify([good[0],good[0],good[0]]),{'behavior':'FAIL','semantic':'FAIL'})
        with self.assertRaises(FixtureError): classify(good[:2])
if __name__=='__main__': unittest.main()
