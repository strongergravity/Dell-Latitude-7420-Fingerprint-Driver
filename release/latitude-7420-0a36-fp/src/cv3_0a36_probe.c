/*
 * cv3_0a36_probe.c - Dell Latitude 7420 (Board SKU 0A36)
 * Zero-dependency C11 USB sysfs, PAM & TOD-1 Driver Probe for Linux Mint 22.3
 *
 * Compile: gcc -O2 -Wall -Wextra -std=c11 -o cv3_0a36_probe cv3_0a36_probe.c -ldl
 */

#define _GNU_SOURCE
#include <dirent.h>
#include <dlfcn.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#define PROBE_VERSION     "1.2.1"
#define BROADCOM_VID      "0a5c"
#define TOD_PLUGIN_PATH   "/usr/lib/x86_64-linux-gnu/libfprint-2/tod-1/libfprint-2-tod1-broadcom.so"

static int read_sysfs_line(const char *path, char *out, size_t max_len) {
    FILE *fp = fopen(path, "r");
    if (!fp) {
        snprintf(out, max_len, "unavailable");
        return -1;
    }
    if (!fgets(out, (int)max_len, fp)) {
        snprintf(out, max_len, "unknown");
        fclose(fp);
        return -1;
    }
    out[strcspn(out, "\r\n")] = '\0';
    fclose(fp);
    return 0;
}

static int is_cv3_pid(const char *pid) {
    return (strcmp(pid, "5842") == 0 || strcmp(pid, "5843") == 0 || strcmp(pid, "5844") == 0);
}

static void inspect_usb_sysfs_device(const char *dev_name) {
    char path[1024];
    char busnum[32], devnum[32], product[128], serial[128], bcd[32];
    char pwr_ctrl[64], autosuspend[64], n_ifaces[32], max_pwr[32];

    snprintf(path, sizeof(path), "/sys/bus/usb/devices/%s/busnum", dev_name);
    read_sysfs_line(path, busnum, sizeof(busnum));
    snprintf(path, sizeof(path), "/sys/bus/usb/devices/%s/devnum", dev_name);
    read_sysfs_line(path, devnum, sizeof(devnum));
    snprintf(path, sizeof(path), "/sys/bus/usb/devices/%s/product", dev_name);
    read_sysfs_line(path, product, sizeof(product));
    snprintf(path, sizeof(path), "/sys/bus/usb/devices/%s/serial", dev_name);
    read_sysfs_line(path, serial, sizeof(serial));
    snprintf(path, sizeof(path), "/sys/bus/usb/devices/%s/bcdDevice", dev_name);
    read_sysfs_line(path, bcd, sizeof(bcd));
    snprintf(path, sizeof(path), "/sys/bus/usb/devices/%s/bNumInterfaces", dev_name);
    read_sysfs_line(path, n_ifaces, sizeof(n_ifaces));
    snprintf(path, sizeof(path), "/sys/bus/usb/devices/%s/bMaxPower", dev_name);
    read_sysfs_line(path, max_pwr, sizeof(max_pwr));
    snprintf(path, sizeof(path), "/sys/bus/usb/devices/%s/power/control", dev_name);
    read_sysfs_line(path, pwr_ctrl, sizeof(pwr_ctrl));
    snprintf(path, sizeof(path), "/sys/bus/usb/devices/%s/power/autosuspend", dev_name);
    read_sysfs_line(path, autosuspend, sizeof(autosuspend));

    printf("    Sysfs Node  : %s (Bus %s Device %s)\n", dev_name, busnum, devnum);
    printf("    Product     : %s | bcdDevice: %s | Serial: %s\n", product, bcd, serial);
    printf("    Interfaces  : %s | MaxPower: %s\n", n_ifaces, max_pwr);
    printf("    Power Mgmt  : control=%s, autosuspend=%s %s\n",
           pwr_ctrl, autosuspend,
           (strcmp(pwr_ctrl, "on") == 0) ? "[OK]" : "[WARN: autosuspend may drop sensor]");

    char dev_dir[512];
    snprintf(dev_dir, sizeof(dev_dir), "/sys/bus/usb/devices/%s", dev_name);
    DIR *d = opendir(dev_dir);
    if (!d) return;

    struct dirent *ent;
    size_t prefix_len = strlen(dev_name);
    while ((ent = readdir(d)) != NULL) {
        if (strncmp(ent->d_name, dev_name, prefix_len) == 0 && ent->d_name[prefix_len] == ':') {
            char icls[16], isub[16], ieps[16];
            snprintf(path, sizeof(path), "%s/%s/bInterfaceClass", dev_dir, ent->d_name);
            if (read_sysfs_line(path, icls, sizeof(icls)) != 0) continue;
            snprintf(path, sizeof(path), "%s/%s/bInterfaceSubClass", dev_dir, ent->d_name);
            read_sysfs_line(path, isub, sizeof(isub));
            snprintf(path, sizeof(path), "%s/%s/bNumEndpoints", dev_dir, ent->d_name);
            read_sysfs_line(path, ieps, sizeof(ieps));

            const char *cls_label = "Other";
            if (strcmp(icls, "0b") == 0) cls_label = "CCID SmartCard";
            else if (strcmp(icls, "ff") == 0) cls_label = "Vendor-Specific (CV3 Fingerprint)";

            printf("      Interface %-10s Class=0x%s [%s] SubClass=0x%s Endpoints=%s\n",
                   ent->d_name, icls, cls_label, isub, ieps);
        }
    }
    closedir(d);
}

static int check_tod_shared_object(void) {
    if (access(TOD_PLUGIN_PATH, F_OK) != 0) {
        printf("[FAIL] TOD plugin missing at: %s\n", TOD_PLUGIN_PATH);
        return 1;
    }
    printf("[OK]   TOD plugin binary found: %s\n", TOD_PLUGIN_PATH);

    void *so = dlopen(TOD_PLUGIN_PATH, RTLD_NOW | RTLD_LOCAL);
    if (!so) {
        printf("[FAIL] dlopen failed: %s\n", dlerror());
        printf("       Hint: On Linux Mint 22.3 / Ubuntu 24.04, verify libssl1.1 & libfprint-2-tod1 are installed.\n");
        return 1;
    }
    printf("[OK]   TOD plugin dynamic dependencies resolved cleanly (dlopen succeeded)\n");
    dlclose(so);
    return 0;
}

static void check_mint_stability_hooks(void) {
    const struct {
        const char *label;
        const char *path;
    } checks[] = {
        {"udev autosuspend rule", "/etc/udev/rules.d/99-dell-0a36-cv3.rules"},
        {"systemd sleep hook   ", "/lib/systemd/system-sleep/fprintd-cv3-resume"},
        {"systemd fprintd conf ", "/etc/systemd/system/fprintd.service.d/cv3-stability.conf"},
        {"cinnamon-screensaver ", "/etc/pam.d/cinnamon-screensaver"},
        {"lightdm PAM config   ", "/etc/pam.d/lightdm"},
    };

    printf("\n=== Mint 22.3 Wake & Lock-Screen Stability Checks ===\n");
    for (size_t i = 0; i < sizeof(checks) / sizeof(checks[0]); i++) {
        printf("[%s] %s (%s)\n",
               access(checks[i].path, F_OK) == 0 ? " OK " : "MISS",
               checks[i].label,
               checks[i].path);
    }

    FILE *ca = fopen("/etc/pam.d/common-auth", "r");
    if (ca) {
        char line[512];
        int has_fprintd = 0, has_fingwit = 0;
        while (fgets(line, sizeof(line), ca)) {
            if (line[0] == '#') continue;
            if (strstr(line, "pam_fprintd.so")) has_fprintd = 1;
            if (strstr(line, "pam_fingwit.so")) has_fingwit = 1;
        }
        fclose(ca);
        if (has_fprintd && has_fingwit) {
            printf("[WARN] common-auth contains both pam_fprintd and pam_fingwit (run installer to resolve)\n");
        } else if (has_fprintd) {
            printf("[ OK ] common-auth uses tuned pam_fprintd without Fingwit PAM conflict\n");
        }
    }
}

int main(int argc, char **argv) {
    if (argc > 1 && strcmp(argv[1], "--version") == 0) {
        printf("cv3_0a36_probe %s\n", PROBE_VERSION);
        return 0;
    }

    char product[128], board[128], bios[128];
    read_sysfs_line("/sys/class/dmi/id/product_name", product, sizeof(product));
    read_sysfs_line("/sys/class/dmi/id/board_name", board, sizeof(board));
    read_sysfs_line("/sys/class/dmi/id/bios_version", bios, sizeof(bios));

    printf("=== Dell Latitude 7420 (0A36) Fingerprint Hardware Probe v%s ===\n", PROBE_VERSION);
    printf("DMI Product : %s\n", product);
    printf("DMI Board   : %s\n", board);
    printf("BIOS Version: %s\n\n", bios);

    DIR *usb_dir = opendir("/sys/bus/usb/devices");
    int found = 0;
    if (usb_dir) {
        struct dirent *ent;
        while ((ent = readdir(usb_dir)) != NULL) {
            if (ent->d_name[0] == '.' || strchr(ent->d_name, ':') != NULL) continue;
            char vid_path[512], pid_path[512], vid[16], pid[16];
            snprintf(vid_path, sizeof(vid_path), "/sys/bus/usb/devices/%s/idVendor", ent->d_name);
            snprintf(pid_path, sizeof(pid_path), "/sys/bus/usb/devices/%s/idProduct", ent->d_name);
            if (read_sysfs_line(vid_path, vid, sizeof(vid)) != 0) continue;
            if (read_sysfs_line(pid_path, pid, sizeof(pid)) != 0) continue;

            if (strcmp(vid, BROADCOM_VID) == 0 && is_cv3_pid(pid)) {
                found = 1;
                printf("[OK]   Broadcom ControlVault 3 detected (%s:%s)\n", vid, pid);
                inspect_usb_sysfs_device(ent->d_name);
            }
        }
        closedir(usb_dir);
    }

    if (!found) {
        printf("[WARN] Broadcom ControlVault 3 (0a5c:5842/5843/5844) not detected on USB bus.\n");
        printf("       Check BIOS -> Security -> Fingerprint Reader & Dell ControlVault.\n");
    }

    printf("\n=== TOD-1 Shared Library Verification ===\n");
    int tod_rc = check_tod_shared_object();
    check_mint_stability_hooks();

    return (found && tod_rc == 0) ? 0 : 2;
}
