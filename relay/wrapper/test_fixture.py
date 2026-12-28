import io,unittest,subprocess,wave
import fixture as f
class Tests(unittest.TestCase):
 def test_original_line_and_independent_exact_bytes(self):
  line=(f.BASE/'historical-noise-line.js').read_bytes()
  self.assertEqual(f.sha(line),f.JS)
  # Only the frozen nonmusical function, not the actual product test or a reader.
  actual=subprocess.check_output(['node','-e',line.decode()+'process.stdout.write(noise());'],timeout=10)
  self.assertEqual(actual,f.wav(f.source_pcm()))
  with wave.open(io.BytesIO(actual)) as w:self.assertEqual((w.getnchannels(),w.getsampwidth(),w.getframerate(),w.getnframes()),(1,2,48000,576000))
 def test_transformation_exact_member_diff(self):
  raw=f.source_pcm();t=(f.BASE/'global-template.pptx').read_bytes()
  g=f.members(f.transform(t,raw));s=f.members(f.transform(t,raw,True));o=f.members(t)
  self.assertEqual({n for n in g if g[n]!=o[n]},{f.S1,f.S2,f.W})
  self.assertEqual({n for n in g if g[n]!=s[n]},{f.S1})
  self.assertEqual(g[f.W],f.wav(raw))
  self.assertEqual(g[f.S1].count(b'<p:cut/>'),1);self.assertEqual(g[f.S2].count(b'<p:cut/>'),1)
 def test_full_frozen_manifest(self):
  import json
  files,manifest=f.build()
  self.assertEqual(manifest,json.loads((f.BASE/'expected-fixture-manifest.json').read_text()))
  self.assertEqual(files['restart.wav'][44:],files['source.wav'][44:44+576000]*2)
 def test_wrong_template_rejected(self):
  with self.assertRaises(ValueError):f.transform(b'wrong',f.source_pcm())
if __name__=='__main__':unittest.main()
