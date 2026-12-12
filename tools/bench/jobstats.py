"""Run a command inside a Windows Job Object and report whole-tree resource usage.

Usage: python tools/bench/jobstats.py --out stats.json -- <command> [args...]

The Job Object accounts for every descendant process, including short-lived
FFmpeg children that a sampling profiler would miss: total CPU time (user +
kernel), number of processes created, peak committed memory and I/O bytes.
Peak working set (RSS) is sampled every 100 ms with psutil when it is installed.
GPU memory is sampled with `nvidia-smi -lms 200` for the whole device, so the
reported delta also includes any other GPU user during the run; take the
benchmark lock so other agents stay off the GPU while measuring.
"""

import argparse
import ctypes
import ctypes.wintypes as wt
import json
import subprocess
import sys
import threading
import time

CREATE_SUSPENDED = 0x00000004
JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x00002000
JobObjectBasicProcessIdList = 3
JobObjectBasicAndIoAccountingInformation = 8
JobObjectExtendedLimitInformation = 9


class IO_COUNTERS(ctypes.Structure):
    _fields_ = [(name, ctypes.c_ulonglong) for name in (
        "ReadOperationCount", "WriteOperationCount", "OtherOperationCount",
        "ReadTransferCount", "WriteTransferCount", "OtherTransferCount")]


class BASIC_ACCOUNTING(ctypes.Structure):
    _fields_ = [
        ("TotalUserTime", ctypes.c_longlong), ("TotalKernelTime", ctypes.c_longlong),
        ("ThisPeriodTotalUserTime", ctypes.c_longlong), ("ThisPeriodTotalKernelTime", ctypes.c_longlong),
        ("TotalPageFaultCount", wt.DWORD), ("TotalProcesses", wt.DWORD),
        ("ActiveProcesses", wt.DWORD), ("TotalTerminatedProcesses", wt.DWORD),
    ]


class BASIC_AND_IO_ACCOUNTING(ctypes.Structure):
    _fields_ = [("BasicInfo", BASIC_ACCOUNTING), ("IoInfo", IO_COUNTERS)]


class BASIC_LIMIT(ctypes.Structure):
    _fields_ = [
        ("PerProcessUserTimeLimit", ctypes.c_longlong), ("PerJobUserTimeLimit", ctypes.c_longlong),
        ("LimitFlags", wt.DWORD), ("MinimumWorkingSetSize", ctypes.c_size_t),
        ("MaximumWorkingSetSize", ctypes.c_size_t), ("ActiveProcessLimit", wt.DWORD),
        ("Affinity", ctypes.c_size_t), ("PriorityClass", wt.DWORD), ("SchedulingClass", wt.DWORD),
    ]


class EXTENDED_LIMIT(ctypes.Structure):
    _fields_ = [
        ("BasicLimitInformation", BASIC_LIMIT), ("IoInfo", IO_COUNTERS),
        ("ProcessMemoryLimit", ctypes.c_size_t), ("JobMemoryLimit", ctypes.c_size_t),
        ("PeakProcessMemoryUsed", ctypes.c_size_t), ("PeakJobMemoryUsed", ctypes.c_size_t),
    ]


def gpu_sampler(samples, stop):
    try:
        proc = subprocess.Popen(
            ["nvidia-smi", "--query-gpu=memory.used,utilization.gpu", "--format=csv,noheader,nounits", "-lms", "200"],
            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
    except OSError:
        return
    try:
        for line in proc.stdout:
            parts = [part.strip() for part in line.split(",")]
            if len(parts) >= 2 and parts[0].isdigit():
                samples.append((int(parts[0]), int(parts[1]) if parts[1].isdigit() else 0))
            if stop.is_set():
                break
    finally:
        proc.kill()


def job_pids(kernel32, job):
    class PID_LIST(ctypes.Structure):
        _fields_ = [("Assigned", wt.DWORD), ("InList", wt.DWORD), ("Ids", ctypes.c_size_t * 512)]
    data = PID_LIST()
    if not kernel32.QueryInformationJobObject(job, JobObjectBasicProcessIdList, ctypes.byref(data), ctypes.sizeof(data), None):
        return []
    return list(data.Ids[:data.InList])


def rss_sampler(kernel32, job, peaks, stop):
    try:
        import psutil
    except ImportError:
        return
    while not stop.is_set():
        total = 0
        for pid in job_pids(kernel32, job):
            try:
                info = psutil.Process(pid).memory_info()
            except (psutil.Error, OSError):
                continue
            total += info.rss
            peaks["process"] = max(peaks["process"], getattr(info, "peak_wset", info.rss))
        peaks["tree"] = max(peaks["tree"], total)
        stop.wait(0.1)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", required=True)
    parser.add_argument("command", nargs=argparse.REMAINDER)
    args = parser.parse_args()
    command = args.command[1:] if args.command[:1] == ["--"] else args.command
    if sys.platform != "win32":
        raise SystemExit("jobstats.py usa Job Objects de Windows.")
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.CreateJobObjectW.restype = wt.HANDLE
    job = kernel32.CreateJobObjectW(None, None)
    limits = EXTENDED_LIMIT()
    limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
    kernel32.SetInformationJobObject(job, JobObjectExtendedLimitInformation, ctypes.byref(limits), ctypes.sizeof(limits))

    gpu, stop = [], threading.Event()
    try:
        first = subprocess.run(["nvidia-smi", "--query-gpu=memory.used", "--format=csv,noheader,nounits"],
                               capture_output=True, text=True, timeout=10).stdout.strip().splitlines()
        vram_baseline = int(first[0]) if first and first[0].strip().isdigit() else None
    except (OSError, subprocess.SubprocessError):
        vram_baseline = None
    gpu_thread = threading.Thread(target=gpu_sampler, args=(gpu, stop), daemon=True)
    gpu_thread.start()

    started = time.perf_counter()
    child = subprocess.Popen(command, creationflags=CREATE_SUSPENDED)
    handle = wt.HANDLE(int(child._handle))
    if not kernel32.AssignProcessToJobObject(job, handle):
        child.kill()
        raise SystemExit("AssignProcessToJobObject falló: " + str(ctypes.get_last_error()))
    ctypes.WinDLL("ntdll").NtResumeProcess(handle)
    peaks = {"process": 0, "tree": 0}
    rss_thread = threading.Thread(target=rss_sampler, args=(kernel32, job, peaks, stop), daemon=True)
    rss_thread.start()
    code = child.wait()
    # Detached descendants (e.g. a persistent worker) still count until they exit.
    while True:
        accounting = BASIC_AND_IO_ACCOUNTING()
        kernel32.QueryInformationJobObject(job, JobObjectBasicAndIoAccountingInformation,
                                           ctypes.byref(accounting), ctypes.sizeof(accounting), None)
        if accounting.BasicInfo.ActiveProcesses == 0 or time.perf_counter() - started > 3600:
            break
        time.sleep(0.05)
    wall = time.perf_counter() - started
    stop.set()
    rss_thread.join(1)
    extended = EXTENDED_LIMIT()
    kernel32.QueryInformationJobObject(job, JobObjectExtendedLimitInformation,
                                       ctypes.byref(extended), ctypes.sizeof(extended), None)
    basic = accounting.BasicInfo
    used = [sample[0] for sample in gpu]
    result = {
        "exitCode": code,
        "wallSec": round(wall, 3),
        "cpuSec": round((basic.TotalUserTime + basic.TotalKernelTime) / 1e7, 3),
        "userSec": round(basic.TotalUserTime / 1e7, 3),
        "kernelSec": round(basic.TotalKernelTime / 1e7, 3),
        "processes": basic.TotalProcesses,
        "peakTreeRssMb": round(peaks["tree"] / 2**20, 1) if peaks["tree"] else None,
        "peakProcessRssMb": round(peaks["process"] / 2**20, 1) if peaks["process"] else None,
        "peakJobCommitMb": round(extended.PeakJobMemoryUsed / 2**20, 1),
        "ioReadMb": round(accounting.IoInfo.ReadTransferCount / 2**20, 1),
        "ioWriteMb": round(accounting.IoInfo.WriteTransferCount / 2**20, 1),
        "vramBaselineMb": vram_baseline,
        "vramPeakMb": max(used) if used else None,
        "vramDeltaMb": (max(used) - vram_baseline) if used and vram_baseline is not None else None,
        "gpuUtilAvg": round(sum(s[1] for s in gpu) / len(gpu), 1) if gpu else None,
    }
    with open(args.out, "w", encoding="utf-8") as stream:
        json.dump(result, stream)
    kernel32.CloseHandle(job)
    sys.exit(code)


if __name__ == "__main__":
    main()
