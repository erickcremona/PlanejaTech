"""Output only strict bounded synthetic control metadata, never child stderr."""
import sys,json,re,pathlib
p=pathlib.Path(sys.argv[1]);delay=int(sys.argv[2]);rc=int(sys.argv[3])
try:
    assert p.stat().st_size<4096
    r=json.loads(p.read_text())
    assert set(r)=={'scope','delayMs','stage','sampleErrors','passed','played','eos','clean','actualReader','pulseOwned','uncertaintyNs','runs','red','blue','audioBuffers','videoFrames','traceSha256','pcmSha256'}
    assert r['scope']=='calibration_only' and type(r['delayMs']) is int and r['delayMs']==delay and delay in (0,120)
    assert r['stage'] in ('setup','fixture','window','player_preroll','capture_start','play','pulse_scope','observed')
    assert type(r['sampleErrors']) is list and len(r['sampleErrors'])<=8 and all(v in ('source latency unavailable','unbounded negotiated source latency','capture discontinuity','pipeline clock/base changed','PCM bound','frame bound/geometry','ownership_or_pixels','sample_rejected') for v in r['sampleErrors'])
    assert all(type(r[k])is bool for k in ('passed','played','eos','clean','actualReader','pulseOwned')) and r['actualReader'] is False
    assert r['uncertaintyNs'] is None or type(r['uncertaintyNs'])is int and 0<=r['uncertaintyNs']<=20_000_000
    assert all(type(r[k])is int and 0<=r[k]<=768000 for k in ('audioBuffers','videoFrames'))
    assert all(re.fullmatch('[0-9a-f]{64}',r[k]) for k in ('traceSha256','pcmSha256'))
    for k in ('red','blue'):
        assert r[k] is None or type(r[k]) is list and len(r[k])==2 and all(type(x)is int and 0<=x<=32_000_000_000 for x in r[k])
    assert r['runs'] is None or type(r['runs']) is list and len(r['runs'])<=2 and all(type(row)is list and len(row)==4 and all(type(x)is int and 0<=x<=32_000_000_000 for x in row) for row in r['runs'])
    assert not r['passed'] or rc==0 and r['stage']=='observed' and r['played'] and r['eos'] and r['clean'] and r['pulseOwned'] and not r['sampleErrors'] and r['uncertaintyNs'] is not None and r['runs'] is not None and r['red'] is not None and r['blue'] is not None
    print(json.dumps({**r,'childExit':rc},sort_keys=True));sys.exit(0 if r['passed'] and rc==0 else 1)
except Exception:
    print(json.dumps({'scope':'calibration_only','delayMs':delay,'childExit':rc,'passed':False,'reason':'invalid_or_absent_closed_result'}));sys.exit(1)
