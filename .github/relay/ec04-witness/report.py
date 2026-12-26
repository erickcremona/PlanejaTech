import json,sys,pathlib
p=pathlib.Path(sys.argv[1])
if sys.argv[2]=='browser':
 r=json.loads((p/'browser-witness.json').read_text())['results']
else:
 r=[json.loads(line.split('EC04_RESULT ',1)[1]) for line in (p/'android-witness.log').read_text().splitlines() if 'EC04_RESULT ' in line]
assert [x['control'] for x in r]==['complete','truncated']
good,bad=r
assert bad['bytes']==75662
both_observed=all(x.get('ended') and x.get('callbackSupported') and not x.get('error') and len(x.get('mediaTimes',[]))>=2 for x in r)
qualified=both_observed and good.get('qualified') is True and bad.get('qualified') is False
summary={'classification':'capability-qualified' if qualified else 'capability-not-qualified','bothActualPlaybacksObserved':bool(both_observed),'results':r,'scope':'diagnostic-only; no product gate'}
(p/'qualification.json').write_text(json.dumps(summary,indent=2))
print(json.dumps(summary,indent=2))
# A capability result is not a release gate; nonqualification is retained as data.
