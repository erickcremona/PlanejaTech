import unittest
from inventory import parse_sums,reconcile_sums,PIN
class ChecksumTests(unittest.TestCase):
    def setUp(self):
        self.assets=PIN['assets']
        self.e=self.assets['electron'];self.c=self.assets['companion']
    def row(self,a,sep='  ',marker='',digest=None):
        return f"{digest or a['sha256']}{sep}{marker}{a['name']}"
    def test_formats(self):
        for sep in [' ','  ','\t','\t\t',' \t']:
            for marker in ['', '*']:
                raw=(self.row(self.e,sep,marker)+'\r\n'+self.row(self.c,sep,marker)+'\n').encode()
                sums=parse_sums(raw);reconcile_sums(sums,self.assets)
                self.assertEqual(sums[self.e['name']]['line'],self.row(self.e,sep,marker))
                self.assertEqual(sums[self.e['name']]['gnu_binary_marker'],bool(marker))
    def test_duplicate(self):
        row=self.row(self.e)
        with self.assertRaisesRegex(ValueError,'duplicate'):parse_sums((row+'\n'+row).encode())
    def test_header_and_malformed(self):
        for text in ['SHA256SUMS\n'+self.row(self.e),self.row(self.e,'   '),self.row(self.e,'','*'),self.row(self.e)+'\n\n'+self.row(self.c),self.row(self.e)+'\x00','',self.row(self.e)+'\n../foo']:
            with self.assertRaises(ValueError):parse_sums(text.encode())
    def test_mismatch(self):
        sums=parse_sums((self.row(self.e,digest='0'*64)+'\n'+self.row(self.c)).encode())
        with self.assertRaisesRegex(ValueError,'disagreement:electron'):reconcile_sums(sums,self.assets)
    def test_missing(self):
        with self.assertRaisesRegex(ValueError,'missing:companion'):reconcile_sums(parse_sums(self.row(self.e).encode()),self.assets)
if __name__=='__main__':unittest.main()
