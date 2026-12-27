import unittest
from probe_contract import find_node, classify, FixtureError, PACKAGE, find_events, transition_ok, classify_keyboard

def xml(nodes, pk=PACKAGE):
    return '<hierarchy><node package="'+pk+'">'+''.join(nodes)+'</node></hierarchy>'

def node(label, cls='android.widget.CheckBox', visible=True, checked=False, checkable=True, enabled=True, pkg=PACKAGE):
    return f'<node package="{pkg}" text="{label}" content-desc="" class="{cls}" bounds="{ "[10,10][40,40]" if visible else "[0,0][0,0]"}" checked="{str(checked).lower()}" checkable="{str(checkable).lower()}" clickable="true" focused="false" enabled="{str(enabled).lower()}"/>'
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
    def test_events_allowlist_and_uniqueness(self):
        valid=node('QA_HTML_SIMPLE_EVENTS pd=1 pu=1 click=1 change=1 kd=0 ku=0','android.widget.TextView')
        self.assertEqual(find_events(xml([valid]),'QA_HTML_SIMPLE')['change'],1)
        for value in (valid.replace('change=1','change=-1'),valid+valid,valid.replace('change=1','change=1 extra=7')):
            with self.assertRaises(FixtureError): find_events(xml([value]),'QA_HTML_SIMPLE')
    def test_transition_accepts_no_extra_or_missing_change(self):
        old={'result':'OFF','buttonEnabled':False,'events':{'change':0}}
        on={'result':'ON','buttonEnabled':True,'events':{'change':1}}
        self.assertTrue(transition_ok(old,on,True))
        self.assertFalse(transition_ok(old,dict(on,events={'change':2}),True))
        self.assertFalse(transition_ok(old,dict(on,events={'change':0}),True))
        self.assertFalse(transition_ok(old,dict(on,buttonEnabled=False),True))
    def test_keyboard_state_not_inferred(self):
        good=[dict(checkable=True,checked=flag,enabled=True,result=label,buttonEnabled=flag,focused=True,events={'change':i,'kd':i,'ku':i}) for i,(flag,label) in enumerate(((False,'OFF'),(True,'ON'),(False,'OFF')))]
        self.assertEqual(classify_keyboard(good),{'behavior':'PASS','semantic':'PASS'})
        bad=[dict(s,focused=False) for s in good]
        self.assertEqual(classify_keyboard(bad),{'behavior':'FAIL','semantic':'FAIL'})
if __name__=='__main__': unittest.main()
