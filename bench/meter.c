// meter <pid…>: in one shot the state of the processes from the kernel (proc_pid_rusage), one JSON object per line. No administrator rights needed.
//   instructions, instructionsP   executed instructions: all, and those on the performance cores          cycles
//   ns                            CPU time (user + system)                                                nj       energy according to the kernel
//   mb                            physical memory of the process now
//   threads                       [id, name, ns]; the main thread of a page is CrRendererMain in Chrome and MainThread in the "tab" process of Firefox
// cc -O2 -o meter meter.c        (macOS only; measure.mjs does it when the program is missing)
#include <libproc.h>
#include <mach/mach_time.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/proc_info.h>
#include <sys/resource.h>
#include <time.h>

int main(int c, char **v) {
    mach_timebase_info_data_t tb;
    mach_timebase_info(&tb);
    printf("{\"t\":%llu,\"processes\":[", clock_gettime_nsec_np(CLOCK_UPTIME_RAW));
    int before = 0;
    for (int i = 1; i < c; i += 1) {
        int pid = atoi(v[i]);
        struct rusage_info_v6 r;
        if (proc_pid_rusage(pid, RUSAGE_INFO_V6, (rusage_info_t *)&r)) continue;
        printf("%s\n{\"pid\":%d,\"instructions\":%llu,\"instructionsP\":%llu,\"cycles\":%llu,\"ns\":%llu,\"nj\":%llu,\"mb\":%.2f,\"threads\":[", before++ ? "," : "", pid, r.ri_instructions, r.ri_pinstructions, r.ri_cycles,
            (r.ri_user_time + r.ri_system_time) * tb.numer / tb.denom, r.ri_energy_nj, r.ri_phys_footprint / 1048576.);
        uint64_t w[512];
        int n = proc_pidinfo(pid, PROC_PIDLISTTHREADS, 0, w, sizeof w) / (int)sizeof *w, some = 0;
        for (int k = 0; k < n; k += 1) {
            struct proc_threadinfo t;
            if (proc_pidinfo(pid, PROC_PIDTHREADINFO, w[k], &t, sizeof t) <= 0) continue;
            for (char *q = t.pth_name; *q; q += 1) if (*q == '"' || *q == '\\' || (unsigned char)*q < 32) *q = '_';
            printf("%s[%llu,\"%s\",%llu]", some++ ? "," : "", w[k], t.pth_name, (unsigned long long)(t.pth_user_time + t.pth_system_time));
        }
        printf("]}");
    }
    puts("]}");
    return 0;
}
