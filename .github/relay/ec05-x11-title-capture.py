#!/usr/bin/env python3
"""Capture actual title region, timestamp each XGetImage acquisition; no input."""
import ctypes as C, hashlib, json, pathlib, time, sys
from PIL import Image
out=pathlib.Path(sys.argv[1]); ready=pathlib.Path(sys.argv[2]); out.mkdir(exist_ok=False)
D=C.c_void_p; L=C.c_ulong; I=C.c_int
class XImage(C.Structure):
    _fields_=[('width',I),('height',I),('xoffset',I),('format',I),('data',D),('byte_order',I),('bitmap_unit',I),('bitmap_bit_order',I),('bitmap_pad',I),('depth',I),('bytes_per_line',I),('bits_per_pixel',I),('red_mask',L),('green_mask',L),('blue_mask',L)]
x=C.CDLL('libX11.so.6'); x.XOpenDisplay.argtypes=[C.c_char_p];x.XOpenDisplay.restype=D
x.XDefaultRootWindow.argtypes=[D];x.XDefaultRootWindow.restype=L
x.XGetImage.argtypes=[D,L,I,I,C.c_uint,C.c_uint,L,I];x.XGetImage.restype=C.POINTER(XImage)
x.XDestroyImage.argtypes=[C.POINTER(XImage)];x.XDestroyImage.restype=I
x.XCloseDisplay.argtypes=[D];x.XCloseDisplay.restype=I
d=x.XOpenDisplay(None);assert d,'XOpenDisplay unavailable'; root=x.XDefaultRootWindow(d)
# The observed title is at x63,y70; full width avoids truncation. Cursor is outside crop.
w,h=820,130; records=[]; unique={}; period=25_000_000; start=time.monotonic_ns(); due=start
try:
    while time.monotonic_ns()-start<8_000_000_000:
        now=time.monotonic_ns()
        if now<due:time.sleep((due-now)/1e9)
        before=time.monotonic_ns(); ptr=x.XGetImage(d,root,0,35,w,h,L(-1).value,2); after=time.monotonic_ns(); assert ptr
        try:
            i=ptr.contents; assert (i.width,i.height,i.bits_per_pixel,i.byte_order,i.red_mask,i.green_mask,i.blue_mask)==(w,h,32,0,0xff0000,0xff00,0xff)
            assert i.bytes_per_line>=w*4 and i.bytes_per_line<=w*4+64
            raw=C.string_at(i.data,i.bytes_per_line*h); stride=i.bytes_per_line
        finally:x.XDestroyImage(ptr)
        digest=hashlib.sha256(raw).hexdigest(); unique.setdefault(digest,(raw,stride));records.append({'before_ns':before,'after_ns':after,'raw_sha256':digest})
        assert len(records)<=400 and len(unique)<=400
        if len(records)>=8 and not ready.exists():ready.write_text(json.dumps({'first_before_ns':records[0]['before_ns'],'frames_at_ready':len(records)}))
        due+=period
        if due<time.monotonic_ns():due=time.monotonic_ns()
finally:x.XCloseDisplay(d)
for digest,(raw,stride) in unique.items():
    pic=Image.frombytes('RGB',(w,h),raw,'raw','BGRX',stride,1); pic.save(out/(digest+'.png'))
(out/'frames.json').write_text(json.dumps({'capture_duration_s':(records[-1]['after_ns']-records[0]['before_ns'])/1e9,'frames':records,'unique':len(unique)},indent=2)+'\n')
