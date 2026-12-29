"""Closed PE parser and exact unique installed toolset family selection."""
import re,struct,pathlib
def pe_x64(b):
    try:
        if type(b)is not bytes or len(b)<64 or b[:2]!=b'MZ':return False
        o=struct.unpack_from('<I',b,60)[0]
        if not 64<=o<=len(b)-26 or b[o:o+4]!=b'PE\0\0':return False
        machine,sections,_,_,_,opt,chars=struct.unpack_from('<HHIIIHH',b,o+4)
        return machine==0x8664 and 1<=sections<=96 and 112<=opt<=len(b)-o-24 and struct.unpack_from('<H',b,o+24)[0]==0x20b and bool(chars&2) and not bool(chars&0x2000)
    except (struct.error,ValueError,IndexError):return False
def select_toolset(root):
    root=pathlib.Path(root)
    found=[p for p in root.iterdir() if re.fullmatch(r'14\.44\.\d{1,8}',p.name) and p.is_dir() and not p.is_symlink() and p.resolve()==p.absolute()]
    if len(found)!=1:raise ValueError('tool_family_not_unique')
    return found[0]
