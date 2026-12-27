import unittest
from diagnostic_inventory import inventory

PKG='org.example.planeja.a11yfixture'

def node(text,cls='android.widget.CheckBox',bounds='[10,10][50,50]',package=PKG):
    return f'<node text="{text}" content-desc="" package="{package}" class="{cls}" bounds="{bounds}" enabled="true" checkable="false" checked="false" clickable="true" focused="false" focusable="true" scrollable="false"/>'
def tree(*nodes):
    return f'<hierarchy><node package="{PKG}" class="android.widget.FrameLayout" bounds="[0,48][900,1872]">'+''.join(nodes)+'</node></hierarchy>'

class DiagnosticTests(unittest.TestCase):
    def test_known_marker_wrong_class_visible(self):
        r=inventory(tree(node('QA_ARIA_CUSTOM',cls='android.view.View')))
        self.assertEqual(r['targetStatus']['QA_ARIA_CUSTOM'],'CLASS_MISMATCH')
    def test_known_marker_offscreen(self):
        r=inventory(tree(node('QA_ARIA_CUSTOM',bounds='[10,1900][50,2000]')))
        self.assertEqual(r['targetStatus']['QA_ARIA_CUSTOM'],'EXPECTED_CLASS_OFFSCREEN')
    def test_zero_bounds_and_missing_distinct(self):
        self.assertEqual(inventory(tree(node('QA_ARIA_CUSTOM',bounds='[0,0][0,0]')))['targetStatus']['QA_ARIA_CUSTOM'],'EXPECTED_CLASS_OFFSCREEN')
        self.assertEqual(inventory(tree())['targetStatus']['QA_ARIA_CUSTOM'],'MISSING_MARKER')
    def test_no_arbitrary_label_or_other_package(self):
        r=inventory(tree(node('QA_ARIA_CUSTOM confidential arbitrary words'),node('PRIVATE UNEXPECTED'),node('QA_ARIA_CUSTOM',package='other')))
        out=str(r)
        self.assertNotIn('confidential',out);self.assertNotIn('PRIVATE',out);self.assertNotIn('arbitrary',out)
        self.assertEqual(r['targetStatus']['QA_ARIA_CUSTOM'],'EXPECTED_CLASS_VISIBLE')
        self.assertEqual(len([x for x in r['rows'] if 'QA_ARIA_CUSTOM' in x['markers']]),1)
    def test_ambiguous_same_marker_not_positive(self):
        r=inventory(tree(node('QA_ARIA_CUSTOM'),node('QA_ARIA_CUSTOM')))
        self.assertEqual(r['targetStatus']['QA_ARIA_CUSTOM'],'AMBIGUOUS_EXPECTED_CLASS')
if __name__=='__main__': unittest.main()
