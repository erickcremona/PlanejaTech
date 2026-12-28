"""Checks exact private Pulse endpoint declaration and observed inventory."""
from guard import require
SINK='ec05_fixture_sink';SOURCE=SINK+'.monitor'
def unity(d):
 require(d.get('mute') is False and d.get('sample_specification')=='s16le 1ch 48000Hz' and d.get('channel_map')=='mono','pulse_spec_or_mute')
 v=d.get('volume');require(type(v) is dict and set(v)=={'mono'} and v['mono'].get('value')==65536,'pulse_not_unity')
def verify(sinks,sources,streams,pid,default_sink,default_source):
 require(default_sink==SINK and default_source==SOURCE,'pulse_defaults')
 require(type(sinks) is list and type(sources) is list and type(streams) is list and len(sinks)==len(sources)==len(streams)==1,'pulse_inventory')
 s,m,l=sinks[0],sources[0],streams[0]
 require(s.get('name')==SINK and m.get('name')==SOURCE and l.get('sink')==s.get('index'),'pulse_endpoint_identity')
 for r in (s,m,l):unity(r)
 require(l.get('properties',{}).get('application.process.id')==str(pid) and l['properties'].get('application.name')=='EC05ClockSilence','pulse_silence_owner')
 return {'sink':SINK,'monitor':SOURCE,'sink_index':s['index'],'silence_pid':pid,'silence_stream_index':l['index'],'unity_int':65536,'sample_specification':'s16le 1ch 48000Hz','authority':'none'}
if __name__=='__main__':
 import sys,json
 from pathlib import Path
 src=Path(sys.argv[1]);out=Path(sys.argv[3])
 data=[json.loads((src/(name+'.json')).read_text()) for name in ('sinks','sources','sink-inputs')]
 result=verify(*data,int(sys.argv[2]),(src/'default-sink').read_text().strip(),(src/'default-source').read_text().strip())
 out.write_text(json.dumps(result,sort_keys=True)+'\n')
