import unittest,struct,pathlib,tempfile,os
from compile_contract import pe_x64,select_toolset
ROOT=pathlib.Path(__file__).parents[1]
def pe(machine=0x8664,magic=0x20b,characteristics=2):
    a=bytearray(512);a[:2]=b'MZ';struct.pack_into('<I',a,60,128);a[128:132]=b'PE\0\0';struct.pack_into('<HHIIIHH',a,132,machine,1,0,0,0,240,characteristics);struct.pack_into('<H',a,152,magic);return bytes(a)
class BuildContract(unittest.TestCase):
    def test_executable_x64_pe32plus(self):
        self.assertTrue(pe_x64(pe()))
        for bad in (pe(0xaa64),pe(0x14c),pe(magic=0x10b),pe(characteristics=0x2002),pe(characteristics=0),b'MZ',b'not an executable'):
            self.assertFalse(pe_x64(bad))
    def test_exact_single_family_no_fallback(self):
        with tempfile.TemporaryDirectory(dir=ROOT/'evidence' if (ROOT/'evidence').exists() else os.environ['RUNNER_TEMP']) as d:
            root=pathlib.Path(d);(root/'14.52.1').mkdir();(root/'14.44.12345').mkdir()
            self.assertEqual(select_toolset(root).name,'14.44.12345')
            (root/'14.44.12346').mkdir()
            with self.assertRaises(ValueError):select_toolset(root)
    def test_architecture_metadata_closed(self):
        from windows_contract import preflight
        from test_windows_contract import Contract
        r=Contract().good()
        self.assertTrue(preflight(r));self.assertFalse(preflight(dict(r,nativeMachine='arm64')))
        self.assertFalse(preflight(dict(r,compiledMachine='x86')));self.assertFalse(preflight(dict(r,processNativeX64=False)))
    def test_static_compile_only_calls_never_output_binary(self):
        import ast
        tree=ast.parse((ROOT/'qa/compile_only.py').read_text())
        exact=[x for x in ast.walk(tree) if isinstance(x,ast.Call) and isinstance(x.func,ast.Name) and x.func.id=='run_owned']
        self.assertEqual([x.args[0].id for x in exact],['cl','link'])
        self.assertFalse(any(isinstance(x,ast.Call) and isinstance(x.func,ast.Attribute) and x.func.attr in ('system','Popen','startfile') for x in ast.walk(tree)))
        source=(ROOT/'native/preflight.cpp').read_text()
        self.assertIn('static_assert(sizeof(void*)==8',source);self.assertIn('#if !defined(_M_X64)',source);self.assertIn('processNativeX64',source)
        for forbidden in ('CreateForWindow(', 'ActivateAudioInterfaceAsync(', 'StartCapture(', 'GetBuffer('):
            self.assertNotIn(forbidden,source)
