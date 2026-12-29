"""No new oracle tolerance; exact owner for every visual sample and actual EOS."""
from oracle import relative_bound,check_calibration
def assess(pcm,buffers,frames,audio,video,owners,xid,delay,played,eos,clean):
    if type(delay) is not int or delay not in (0,120) or not all(x is True for x in (played,eos,clean)) or type(xid) is not int or xid<=0:return False
    if not frames or owners!=[(t,xid) for t,_ in frames]:return False
    if [r.get('pts') for r in audio]!=[t for t,_ in buffers] or [r.get('pts') for r in video]!=[t for t,_ in frames]:return False
    uncertainty=relative_bound(audio,video)
    return uncertainty is not None and check_calibration(pcm,buffers,frames,delay*1_000_000,uncertainty_ns=uncertainty)
