"""Bounded compiler-only process creation in own Windows job, never execute output."""
import subprocess,time
def run_owned(exe,args,env,cwd,seconds):
    import ctypes as C
    from ctypes import wintypes as W
    k=C.WinDLL('kernel32',use_last_error=True)
    class Basic(C.Structure):
        _fields_=[('perProcess',C.c_int64),('perJob',C.c_int64),('flags',W.DWORD),('minWs',C.c_size_t),('maxWs',C.c_size_t),('activeLimit',W.DWORD),('affinity',C.c_size_t),('priority',W.DWORD),('schedule',W.DWORD)]
    class IO(C.Structure):
        _fields_=[(n,C.c_uint64) for n in ('readOps','writeOps','otherOps','readBytes','writeBytes','otherBytes')]
    class Extended(C.Structure):
        _fields_=[('basic',Basic),('io',IO),('processMem',C.c_size_t),('jobMem',C.c_size_t),('peakProcess',C.c_size_t),('peakJob',C.c_size_t)]
    class Accounting(C.Structure):
        _fields_=[(n,C.c_int64) for n in ('user','kernel','periodUser','periodKernel')]+[(n,W.DWORD) for n in ('pageFaults','totalProcesses','activeProcesses','terminatedProcesses')]
    class SI(C.Structure):
        _fields_=[('cb',W.DWORD),('reserved',W.LPWSTR),('desktop',W.LPWSTR),('title',W.LPWSTR),('x',W.DWORD),('y',W.DWORD),('xsize',W.DWORD),('ysize',W.DWORD),('xchars',W.DWORD),('ychars',W.DWORD),('fill',W.DWORD),('flags',W.DWORD),('show',W.WORD),('reserved2',W.WORD),('reservedBytes',C.c_void_p),('stdin',W.HANDLE),('stdout',W.HANDLE),('stderr',W.HANDLE)]
    class SIX(C.Structure):
        _fields_=[('si',SI),('attributes',C.c_void_p)]
    class PI(C.Structure):
        _fields_=[('process',W.HANDLE),('thread',W.HANDLE),('pid',W.DWORD),('tid',W.DWORD)]
    class SA(C.Structure):
        _fields_=[('length',W.DWORD),('descriptor',C.c_void_p),('inherit',W.BOOL)]
    def bind(name,args,out):
        f=getattr(k,name);f.argtypes=args;f.restype=out;return f
    createjob=bind('CreateJobObjectW',[C.c_void_p,W.LPCWSTR],W.HANDLE)
    setjob=bind('SetInformationJobObject',[W.HANDLE,C.c_int,C.c_void_p,W.DWORD],W.BOOL)
    assign=bind('AssignProcessToJobObject',[W.HANDLE,W.HANDLE],W.BOOL)
    query=bind('QueryInformationJobObject',[W.HANDLE,C.c_int,C.c_void_p,W.DWORD,C.c_void_p],W.BOOL)
    create=bind('CreateProcessW',[W.LPCWSTR,W.LPWSTR,C.c_void_p,C.c_void_p,W.BOOL,W.DWORD,C.c_void_p,W.LPCWSTR,C.c_void_p,C.POINTER(PI)],W.BOOL)
    resume=bind('ResumeThread',[W.HANDLE],W.DWORD);wait=bind('WaitForSingleObject',[W.HANDLE,W.DWORD],W.DWORD)
    exitcode=bind('GetExitCodeProcess',[W.HANDLE,C.POINTER(W.DWORD)],W.BOOL)
    termjob=bind('TerminateJobObject',[W.HANDLE,W.UINT],W.BOOL);termproc=bind('TerminateProcess',[W.HANDLE,W.UINT],W.BOOL)
    close=bind('CloseHandle',[W.HANDLE],W.BOOL)
    openfile=bind('CreateFileW',[W.LPCWSTR,W.DWORD,W.DWORD,C.POINTER(SA),W.DWORD,W.DWORD,W.HANDLE],W.HANDLE)
    initattrs=bind('InitializeProcThreadAttributeList',[C.c_void_p,W.DWORD,W.DWORD,C.POINTER(C.c_size_t)],W.BOOL)
    setattrs=bind('UpdateProcThreadAttribute',[C.c_void_p,W.DWORD,C.c_size_t,C.c_void_p,C.c_size_t,C.c_void_p,C.c_void_p],W.BOOL)
    delattrs=bind('DeleteProcThreadAttributeList',[C.c_void_p],None)
    job=createjob(None,None);pi=PI();null=None;assigned=False;started=False;attrs=None;attrs_initialized=False
    if not job:raise ValueError('job_create')
    try:
        e=Extended();e.basic.flags=0x2000 # KILL_ON_JOB_CLOSE
        if not setjob(job,9,C.byref(e),C.sizeof(e)):raise ValueError('job_config')
        sa=SA(C.sizeof(SA),None,True)
        null=openfile('NUL',0xc0000000,3,C.byref(sa),3,0,None)
        if not null or null==C.c_void_p(-1).value:raise ValueError('closed_io')
        size=C.c_size_t();initattrs(None,1,0,C.byref(size))
        if not 0<size.value<=65536:raise ValueError('handle_list_size')
        attrs=C.create_string_buffer(size.value)
        if not initattrs(attrs,1,0,C.byref(size)):raise ValueError('handle_list_init')
        attrs_initialized=True;handles=(W.HANDLE*1)(null)
        if not setattrs(attrs,0,0x00020002,C.cast(handles,C.c_void_p),C.sizeof(handles),None,None):raise ValueError('handle_list')
        si=SIX();si.si.cb=C.sizeof(SIX);si.si.flags=0x100;si.si.stdin=si.si.stdout=si.si.stderr=null;si.attributes=C.cast(attrs,C.c_void_p)
        command=C.create_unicode_buffer(subprocess.list2cmdline([str(exe),*map(str,args)]))
        block=C.create_unicode_buffer(''.join(k+'='+str(v)+'\0' for k,v in sorted(env.items(),key=lambda kv:kv[0].upper()))+'\0')
        # Suspended start, own job assignment before execution, no console.
        if not create(str(exe),command,None,None,True,0x4|0x400|0x08000000|0x00080000,C.cast(block,C.c_void_p),str(cwd),C.byref(si),C.byref(pi)):raise ValueError('process_create')
        started=True
        if not assign(job,pi.process):
            termproc(pi.process,125);wait(pi.process,5000);raise ValueError('job_assign')
        assigned=True
        if resume(pi.thread)==0xffffffff:raise ValueError('process_resume')
        status=wait(pi.process,seconds*1000)
        if status!=0:
            termjob(job,124);wait(pi.process,5000);raise ValueError('process_timeout_or_wait')
        code=W.DWORD()
        if not exitcode(pi.process,C.byref(code)):raise ValueError('exit_status')
        acc=Accounting()
        if not query(job,1,C.byref(acc),C.sizeof(acc),None):raise ValueError('job_accounting')
        if acc.activeProcesses:
            termjob(job,125);deadline=time.monotonic()+5
            while time.monotonic()<deadline:
                if not query(job,1,C.byref(acc),C.sizeof(acc),None):raise ValueError('job_accounting')
                if not acc.activeProcesses:break
                time.sleep(.05)
            raise ValueError('unexpected_child_or_cleanup')
        return int(code.value)
    finally:
        if started:
            if assigned:termjob(job,125)
            else:termproc(pi.process,125)
            wait(pi.process,5000)
            close(pi.thread);close(pi.process)
        if attrs_initialized:delattrs(attrs)
        if null and null!=C.c_void_p(-1).value:close(null)
        close(job)
