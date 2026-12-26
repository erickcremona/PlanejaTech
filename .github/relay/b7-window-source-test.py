"""Fictional samples; no Android or product E2E assertion."""
import runpy, pathlib, unittest
m=runpy.run_path(str(pathlib.Path(__file__).with_name('b7-window.py')))
PKG='br.com.planejatech.homologacao.atualizavel.qa'
DOC='com.google.android.documentsui'
APP_XML=f'<hierarchy><node package="{PKG}"/></hierarchy>'
SAVE_XML=f'<hierarchy><node package="{DOC}" enabled="true" clickable="true" text="Salvar"/></hierarchy>'
def focus(pkg=PKG,token='abc123',activity='.MainActivity'):
    return f'  mCurrentFocus=Window{{{token} u0 {pkg}/{activity}}}\n'
HDR='WINDOW MANAGER WINDOWS (dumpsys window windows)\n'
def q(xml=APP_XML, before=None, narrow=HDR, after=None):
    return m['qualify_full'](xml, focus() if before is None else before, narrow, focus() if after is None else after, PKG)
class TestSource(unittest.TestCase):
    def test_full_explicit_no_narrow_focus(self):
        r=q(); self.assertEqual(r['foreground'],PKG); self.assertEqual(r['qualification'],'qualified'); self.assertFalse(r['saveForeground'])
    def test_matching_narrow(self):
        self.assertEqual(q(narrow=HDR+focus())['foreground'],PKG)
    def test_null_ambiguous_conflict_and_stale(self):
        for kwargs in [
            {'before':''},{'after':'  mCurrentFocus=null\n'},{'narrow':HDR+' mCurrentFocus=null\n'},{'narrow':''},{'narrow':'permission error'},
            {'narrow':HDR+focus(DOC)},{'after':focus(DOC)},{'after':focus(token='deadbeef')},
            {'before':focus()+focus(DOC)},{'narrow':HDR+focus()+' mCurrentFocus=null\n'},
            {'before':focus()+ ' mCurrentFocus=null\n'},{'after':' mResumedActivity='+PKG+'/.MainActivity'},
            {'before':focus('com.other')},{'xml':SAVE_XML},
            {'before':' mCurrentFocus=Window{abc123 u0 arbitrary '+PKG+'/.MainActivity}\n'},
        ]:
            with self.subTest(kwargs=kwargs):
                r=q(**kwargs); self.assertEqual(r['foreground'],'unknown'); self.assertFalse(r['saveForeground'])
    def test_exact_native_save(self):
        d=focus(DOC,activity='.files.FilesActivity')
        r=q(SAVE_XML,d,HDR,d); self.assertEqual(r['foreground'],DOC); self.assertTrue(r['saveForeground'])
        for xml in [APP_XML, SAVE_XML.replace('enabled="true"','enabled="false"'), SAVE_XML.replace('clickable="true"','clickable="false"'),SAVE_XML.replace('</hierarchy>','<node resource-id="android:id/aerr_wait"/></hierarchy>'),SAVE_XML.replace('</hierarchy>',f'<node package="{DOC}" enabled="true" clickable="true" text="Save"/></hierarchy>')]:
            self.assertFalse(q(xml,d,HDR,d)['saveForeground'])
if __name__=='__main__': unittest.main()
