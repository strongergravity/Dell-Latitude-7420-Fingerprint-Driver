export type DriverBranch = '5.12.018-lts' | '5.15.285-oem';
export type UsbProductId = 'auto' | '0a5c:5843' | '0a5c:5842' | '0a5c:5844';

export interface DriverConfig {
  driverBranch: DriverBranch;
  usbId: UsbProductId;
  disableAutosuspend: boolean;
  enableResumeHook: boolean;
  pinPackage: boolean;
  installFingwit: boolean;
  pamTargets: {
    sudo: boolean;
    lightdm: boolean;
    screensaver: boolean;
    polkit: boolean;
  };
}

export interface GeneratedFile {
  id: string;
  path: string;
  label: string;
  language: 'bash' | 'c' | 'makefile' | 'udev' | 'conf' | 'markdown';
  mode: '0755' | '0644';
  summary: string;
  content: string;
}

export const DEFAULT_CONFIG: DriverConfig = {
  driverBranch: '5.12.018-lts',
  usbId: '0a5c:5843',
  disableAutosuspend: true,
  enableResumeHook: true,
  pinPackage: true,
  installFingwit: true,
  pamTargets: {
    sudo: true,
    lightdm: true,
    screensaver: true,
    polkit: true,
  },
};

export function generateDriverFiles(config: DriverConfig): GeneratedFile[] {
  const debPackage =
    config.driverBranch === '5.12.018-lts'
      ? 'libfprint-2-tod1-broadcom_5.12.018-0ubuntu1~22.04.01_amd64.deb'
      : 'libfprint-2-tod1-broadcom_5.15.285-5.15.010.0-0ubuntu2~22.04.1~oem1_amd64.deb';

  const debUrl = `http://dell.archive.canonical.com/updates/pool/public/libf/libfprint-2-tod1-broadcom/${debPackage}`;
  const libsslDeb = 'libssl1.1_1.1.1f-1ubuntu2.24_amd64.deb';
  const libsslUrl = `http://archive.ubuntu.com/ubuntu/pool/main/o/openssl/${libsslDeb}`;

  const usbFilterBlock =
    config.usbId === 'auto'
      ? `USB_MATCH=$(lsusb -d 0a5c: | grep -E "5842|5843|5844" || true)`
      : `USB_MATCH=$(lsusb -d "${config.usbId}" || true)`;

  const expectedPidLabel =
    config.usbId === 'auto' ? '0a5c:5842 / 0a5c:5843 / 0a5c:5844' : config.usbId;

  const installScript = `#!/usr/bin/env bash
# Dell Latitude 7420 (System Board 0A36) Fingerprint Driver Installer
# Target OS: Linux Mint 22.3 ("Zena", Ubuntu 24.04 LTS Noble Numbat base)
# Sensor: Broadcom ControlVault 3 / BCM58200 (${expectedPidLabel})

set -euo pipefail

RED="\\033[0;31m"
GREEN="\\033[0;32m"
AMBER="\\033[0;33m"
NC="\\033[0m"

SCRIPT_DIR="$(cd "$(dirname "\${BASH_SOURCE[0]}")" && pwd)"
WORK_DIR="$(mktemp -d /tmp/lat7420-0a36-fp.XXXXXX)"

cleanup() {
  rm -rf "$WORK_DIR"
}
trap cleanup EXIT

if [[ $EUID -ne 0 ]]; then
  echo -e "\${RED}Error:\${NC} Run this installer with sudo: sudo $0"
  exit 1
fi

echo "==> Checking hardware DMI & Linux Mint 22.3 compatibility..."
BOARD_NAME=$(cat /sys/class/dmi/id/board_name 2>/dev/null || echo "unknown")
PRODUCT_NAME=$(cat /sys/class/dmi/id/product_name 2>/dev/null || echo "unknown")
echo "    System: $PRODUCT_NAME (Board SKU: $BOARD_NAME)"

if [[ -f /etc/os-release ]]; then
  # shellcheck disable=SC1091
  source /etc/os-release
  echo "    OS: \${PRETTY_NAME:-Unknown}"
fi

echo "==> Probing USB bus for Broadcom ControlVault 3 (${expectedPidLabel})..."
${usbFilterBlock}
if [[ -z "$USB_MATCH" ]]; then
  echo -e "\${AMBER}Warning:\${NC} ControlVault 3 sensor not visible on USB bus."
  echo "    Verify BIOS -> Security -> Fingerprint Reader & ControlVault are Enabled."
  read -r -p "Continue installing driver packages anyway? [y/N] " REPLY
  [[ "\${REPLY,,}" == "y" ]] || exit 1
else
  echo "    Detected: $USB_MATCH"
fi

echo "==> Stopping conflicting fingerprint services (if present)..."
if systemctl list-unit-files | grep -q "python3-validity.service"; then
  systemctl stop python3-validity.service || true
  systemctl disable python3-validity.service || true
fi

echo "==> Installing base fprintd, TOD framework, and build dependencies..."
apt-get update -qq
apt-get install -y \\
  fprintd \\
  libpam-fprintd \\
  libfprint-2-tod1 \\
  libusb-1.0-0-dev \\
  build-essential \\
  pkg-config \\
  wget \\
  ca-certificates${config.installFingwit ? ' \\\n  fingwit' : ''}

${
  config.driverBranch === '5.12.018-lts'
    ? `echo "==> Resolving libssl1.1 dependency for Ubuntu 24.04 / Linux Mint 22.3..."
if ! dpkg -s libssl1.1 >/dev/null 2>&1; then
  wget -q --show-progress -O "$WORK_DIR/${libsslDeb}" "${libsslUrl}"
  dpkg -i "$WORK_DIR/${libsslDeb}" || apt-get install -f -y
else
  echo "    libssl1.1 is already installed."
fi`
    : `echo "==> Checking OpenSSL compatibility for OEM 5.15.285 build..."
if ! dpkg -s libssl1.1 >/dev/null 2>&1; then
  wget -q --show-progress -O "$WORK_DIR/${libsslDeb}" "${libsslUrl}" || true
  [[ -f "$WORK_DIR/${libsslDeb}" ]] && dpkg -i "$WORK_DIR/${libsslDeb}" || true
fi`
}

echo "==> Downloading Broadcom Touch OEM Driver (${config.driverBranch})..."
wget -q --show-progress -O "$WORK_DIR/${debPackage}" "${debUrl}"

echo "==> Installing libfprint-2-tod1-broadcom..."
apt-get install -y "$WORK_DIR/${debPackage}"
${
  config.pinPackage
    ? `
echo "==> Pinning libfprint-2-tod1-broadcom to prevent breaking upstream overrides..."
apt-mark hold libfprint-2-tod1-broadcom`
    : ''
}
${
  config.disableAutosuspend
    ? `
echo "==> Installing udev rule to disable USB autosuspend on 0A36 ControlVault 3..."
install -m 0644 "$SCRIPT_DIR/udev/99-dell-0a36-cv3.rules" /etc/udev/rules.d/99-dell-0a36-cv3.rules
udevadm control --reload-rules
udevadm trigger --subsystem-match=usb`
    : ''
}
${
  config.enableResumeHook
    ? `
echo "==> Installing systemd sleep hook to recover ControlVault 3 after suspend..."
install -m 0755 "$SCRIPT_DIR/systemd/fprintd-cv3-resume" /lib/systemd/system-sleep/fprintd-cv3-resume`
    : ''
}

echo "==> Building cv3_0a36_probe diagnostic binary..."
make -C "$SCRIPT_DIR"
install -m 0755 "$SCRIPT_DIR/cv3_0a36_probe" /usr/local/bin/cv3_0a36_probe

echo "==> Enabling PAM fingerprint module..."
pam-auth-update --enable fprintd

echo "==> Restarting fprintd daemon (first launch may flash CV3 firmware)..."
systemctl restart fprintd
sleep 2

echo "==> Running hardware & TOD plugin verification..."
/usr/local/bin/cv3_0a36_probe || true

TARGET_USER="\${SUDO_USER:-$USER}"
echo ""
echo -e "\${GREEN}Installation complete for Dell Latitude 7420 (0A36).\${NC}"
echo "Next steps:"
echo "  1. Reboot once if ControlVault firmware initialized for the first time."
echo "  2. Enroll your finger:  fprintd-enroll -f right-index-finger"
echo "  3. Verify enrollment:   fprintd-verify"
echo "  4. List enrolled prints: fprintd-list $TARGET_USER"
${config.installFingwit ? 'echo "  5. Or open Menu -> Administration -> Fingerprints (Fingwit) in Mint 22.3."' : ''}
`;

  const uninstallScript = `#!/usr/bin/env bash
# Cleanly revert Dell Latitude 7420 (0A36) Fingerprint Driver installation
set -euo pipefail

if [[ $EUID -ne 0 ]]; then
  echo "Run with sudo: sudo $0"
  exit 1
fi

echo "==> Disabling PAM fingerprint authentication..."
pam-auth-update --disable fprintd || true

echo "==> Removing udev and systemd-sleep hooks..."
rm -f /etc/udev/rules.d/99-dell-0a36-cv3.rules
rm -f /lib/systemd/system-sleep/fprintd-cv3-resume
rm -f /usr/local/bin/cv3_0a36_probe
udevadm control --reload-rules || true

echo "==> Unholding and removing libfprint-2-tod1-broadcom..."
apt-mark unhold libfprint-2-tod1-broadcom 2>/dev/null || true
apt-get purge -y libfprint-2-tod1-broadcom || true
systemctl restart fprintd || true

echo "Driver uninstalled. Stock fprintd state restored."
`;

  const probeC = `/*
 * cv3_0a36_probe.c - Dell Latitude 7420 (Board SKU 0A36)
 * Broadcom ControlVault 3 (BCM58200) USB & TOD-1 Driver Probe for Linux Mint 22.3
 *
 * Compile: gcc -O2 -Wall -Wextra -o cv3_0a36_probe cv3_0a36_probe.c -lusb-1.0 -ldl
 */

#define _GNU_SOURCE
#include <dlfcn.h>
#include <errno.h>
#include <libusb-1.0/libusb.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

#define BROADCOM_VID      0x0a5c
#define DELL_0A36_PID_1   0x5842
#define DELL_0A36_PID_2   0x5843
#define DELL_0A36_PID_3   0x5844

#define TOD_PLUGIN_PATH   "/usr/lib/x86_64-linux-gnu/libfprint-2/tod-1/libfprint-2-tod1-broadcom.so"

static void read_dmi_field(const char *field, char *out, size_t max_len) {
    char path[256];
    snprintf(path, sizeof(path), "/sys/class/dmi/id/%s", field);
    FILE *fp = fopen(path, "r");
    if (!fp) {
        snprintf(out, max_len, "unavailable");
        return;
    }
    if (!fgets(out, (int)max_len, fp)) {
        snprintf(out, max_len, "unknown");
    } else {
        out[strcspn(out, "\\r\\n")] = '\\0';
    }
    fclose(fp);
}

static int is_cv3_pid(uint16_t pid) {
    return (pid == DELL_0A36_PID_1 || pid == DELL_0A36_PID_2 || pid == DELL_0A36_PID_3);
}

static void inspect_usb_interfaces(libusb_device *dev, struct libusb_device_descriptor *desc) {
    struct libusb_config_descriptor *cfg = NULL;
    if (libusb_get_active_config_descriptor(dev, &cfg) != 0 || !cfg) {
        printf("    [!] Could not read active USB configuration descriptor\\n");
        return;
    }

    printf("    USB Configuration: bNumInterfaces=%u, bMaxPower=%umA\\n",
           cfg->bNumInterfaces, cfg->MaxPower * 2);

    for (uint8_t i = 0; i < cfg->bNumInterfaces; i++) {
        const struct libusb_interface *iface = &cfg->interface[i];
        for (int a = 0; a < iface->num_altsetting; a++) {
            const struct libusb_interface_descriptor *alt = &iface->altsetting[a];
            const char *cls_label = "Other";
            if (alt->bInterfaceClass == 0x0b) cls_label = "CCID SmartCard";
            else if (alt->bInterfaceClass == 0xff) cls_label = "Vendor-Specific (CV3 Fingerprint)";
            else if (alt->bInterfaceClass == 0xfe) cls_label = "Application-Specific";

            printf("      Interface #%u (alt %u): Class=0x%02x [%s], SubClass=0x%02x, Endpoints=%u\\n",
                   alt->bInterfaceNumber, alt->bAlternateSetting,
                   alt->bInterfaceClass, cls_label,
                   alt->bInterfaceSubClass, alt->bNumEndpoints);

            for (uint8_t e = 0; e < alt->bNumEndpoints; e++) {
                const struct libusb_endpoint_descriptor *ep = &alt->endpoint[e];
                const char *dir = (ep->bEndpointAddress & LIBUSB_ENDPOINT_IN) ? "IN " : "OUT";
                printf("        EP 0x%02x (%s) MaxPacket=%u\\n",
                       ep->bEndpointAddress, dir, ep->wMaxPacketSize);
            }
        }
    }

    libusb_device_handle *handle = NULL;
    int rc = libusb_open(dev, &handle);
    if (rc == 0 && handle) {
        unsigned char product_str[128] = {0};
        unsigned char serial_str[128] = {0};
        if (desc->iProduct) {
            libusb_get_string_descriptor_ascii(handle, desc->iProduct, product_str, sizeof(product_str));
        }
        if (desc->iSerialNumber) {
            libusb_get_string_descriptor_ascii(handle, desc->iSerialNumber, serial_str, sizeof(serial_str));
        }
        printf("    iProduct: %s | bcdDevice: %02x.%02x | Serial: %s\\n",
               product_str[0] ? (char *)product_str : "ControlVault 3",
               (desc->bcdDevice >> 8) & 0xff, desc->bcdDevice & 0xff,
               serial_str[0] ? (char *)serial_str : "(none)");
        libusb_close(handle);
    } else if (rc == LIBUSB_ERROR_ACCESS) {
        printf("    [!] Permission denied reading USB strings (re-run with sudo for full descriptor)\\n");
    }

    libusb_free_config_descriptor(cfg);
}

static int check_tod_shared_object(void) {
    if (access(TOD_PLUGIN_PATH, F_OK) != 0) {
        printf("[FAIL] TOD plugin missing at: %s\\n", TOD_PLUGIN_PATH);
        return 1;
    }
    printf("[OK]   TOD plugin binary found: %s\\n", TOD_PLUGIN_PATH);

    void *so = dlopen(TOD_PLUGIN_PATH, RTLD_NOW | RTLD_LOCAL);
    if (!so) {
        printf("[FAIL] dlopen failed: %s\\n", dlerror());
        printf("       Hint: On Linux Mint 22.3 / Ubuntu 24.04, verify libssl1.1 & libfprint-2-tod1 are installed.\\n");
        return 1;
    }
    printf("[OK]   TOD plugin dynamic dependencies resolved cleanly (dlopen succeeded)\\n");
    dlclose(so);
    return 0;
}

int main(void) {
    char product[128], board[128], bios[128];
    read_dmi_field("product_name", product, sizeof(product));
    read_dmi_field("board_name", board, sizeof(board));
    read_dmi_field("bios_version", bios, sizeof(bios));

    printf("=== Dell Latitude 7420 (0A36) Fingerprint Hardware Probe ===\\n");
    printf("DMI Product : %s\\n", product);
    printf("DMI Board   : %s\\n", board);
    printf("BIOS Version: %s\\n\\n", bios);

    libusb_context *ctx = NULL;
    if (libusb_init(&ctx) < 0) {
        fprintf(stderr, "Failed to initialize libusb-1.0\\n");
        return 1;
    }

    libusb_device **list = NULL;
    ssize_t cnt = libusb_get_device_list(ctx, &list);
    int found = 0;

    for (ssize_t i = 0; i < cnt; i++) {
        struct libusb_device_descriptor desc;
        if (libusb_get_device_descriptor(list[i], &desc) != 0) continue;

        if (desc.idVendor == BROADCOM_VID && is_cv3_pid(desc.idProduct)) {
            found = 1;
            printf("[OK]   Broadcom ControlVault 3 detected at Bus %03u Device %03u (ID %04x:%04x)\\n",
                   libusb_get_bus_number(list[i]),
                   libusb_get_device_address(list[i]),
                   desc.idVendor, desc.idProduct);
            inspect_usb_interfaces(list[i], &desc);
        }
    }

    if (!found) {
        printf("[WARN] Broadcom ControlVault 3 (0a5c:5842/5843/5844) not detected on USB bus.\\n");
        printf("       Check BIOS -> Security -> Fingerprint Reader & Dell ControlVault.\\n");
    }

    libusb_free_device_list(list, 1);
    libusb_exit(ctx);

    printf("\\n=== TOD-1 Shared Library Verification ===\\n");
    int tod_rc = check_tod_shared_object();
    return (found && tod_rc == 0) ? 0 : 2;
}
`;

  const makefile = `CC      := gcc
CFLAGS  := -O2 -Wall -Wextra -std=c11 $(shell pkg-config --cflags libusb-1.0)
LDFLAGS := $(shell pkg-config --libs libusb-1.0) -ldl
TARGET  := cv3_0a36_probe
SRC     := src/cv3_0a36_probe.c

.PHONY: all clean install check

all: $(TARGET)

$(TARGET): $(SRC)
\t$(CC) $(CFLAGS) -o $@ $< $(LDFLAGS)

install: $(TARGET)
\tinstall -Dm755 $(TARGET) /usr/local/bin/$(TARGET)

check: $(TARGET)
\t./$(TARGET)

clean:
\trm -f $(TARGET)
`;

  const udevRules = `# Dell Latitude 7420 (0A36) - Broadcom ControlVault 3 Fingerprint Sensor
# Prevents Linux kernel USB runtime autosuspend from locking out the sensor
# and stops ModemManager from probing ControlVault CCID/vendor interfaces.

ACTION=="add", SUBSYSTEM=="usb", ATTR{idVendor}=="0a5c", ATTR{idProduct}=="5842", TEST=="power/control", ATTR{power/control}="on", ENV{ID_MM_DEVICE_IGNORE}="1"
ACTION=="add", SUBSYSTEM=="usb", ATTR{idVendor}=="0a5c", ATTR{idProduct}=="5843", TEST=="power/control", ATTR{power/control}="on", ENV{ID_MM_DEVICE_IGNORE}="1"
ACTION=="add", SUBSYSTEM=="usb", ATTR{idVendor}=="0a5c", ATTR{idProduct}=="5844", TEST=="power/control", ATTR{power/control}="on", ENV{ID_MM_DEVICE_IGNORE}="1"
`;

  const sleepHook = `#!/bin/sh
# /lib/systemd/system-sleep/fprintd-cv3-resume
# Re-initializes fprintd after suspend/hibernate on Dell Latitude 7420 (0A36)
# so Broadcom ControlVault 3 resumes cleanly without timing out.

case "$1" in
  post)
    sleep 1
    systemctl try-restart fprintd.service || true
    ;;
esac
`;

  const enabledPamList = [
    config.pamTargets.sudo ? '/etc/pam.d/sudo (via common-auth)' : null,
    config.pamTargets.lightdm ? '/etc/pam.d/lightdm (Mint display manager)' : null,
    config.pamTargets.screensaver ? '/etc/pam.d/cinnamon-screensaver (Mint lock screen)' : null,
    config.pamTargets.polkit ? '/etc/pam.d/polkit-1 (Admin elevation prompts)' : null,
  ].filter(Boolean);

  const pamConf = `# Linux Mint 22.3 PAM Fingerprint Configuration Reference
# Dell Latitude 7420 (0A36) - fprintd / libpam-fprintd
#
# Selected Authentication Targets:
${enabledPamList.length > 0 ? enabledPamList.map((t) => `#   - ${t}`).join('\n') : '#   - (None selected)'}
#
# Apply system-wide via:
#   sudo pam-auth-update --enable fprintd
#
# Expected line generated in /etc/pam.d/common-auth:
auth    [success=2 default=ignore]      pam_fprintd.so max-tries=3 timeout=10
auth    [success=1 default=ignore]      pam_unix.so nullok try_first_ignore
auth    requisite                       pam_deny.so
auth    required                        pam_permit.so

# Notes for Linux Mint 22.3 LightDM & Cinnamon Screensaver:
#   1. LightDM and cinnamon-screensaver both include "@include common-auth".
#   2. Encrypted home directories (eCryptfs) cannot unwrap the login keyring
#      via fingerprint alone; use password on initial cold boot login if
#      your home directory is encrypted, then fingerprint for lock/sudo/polkit.
`;

  const readme = `# Dell Latitude 7420 (0A36) Fingerprint Driver Kit for Linux Mint 22.3

This package configures the **Broadcom ControlVault 3 (BCM58200)** fingerprint reader found in the **Dell Latitude 7420 (System Board 0A36)** on **Linux Mint 22.3 (Ubuntu 24.04 Noble base)**.

## Why Standard Linux Mint 22.3 Needs This Kit

1. Upstream \`libfprint-2-2\` does not include Broadcom's proprietary ControlVault 3 Touch OEM Driver (\`tod-1\`).
2. Ubuntu 24.04 / Linux Mint 22.3 removed \`libssl1.1\`, which the stable Dell/Canonical \`libfprint-2-tod1-broadcom\` (${config.driverBranch}) plugin links against.
3. Broadcom ControlVault 3 devices (\`${expectedPidLabel}\`) frequently drop off the USB bus after USB autosuspend or S3/s2idle sleep unless guarded by udev power rules and a systemd-sleep resume hook.

## Quick Installation

\`\`\`bash
tar -xzf latitude-7420-0a36-mint22.3-fp-driver.tar.gz
cd latitude-7420-0a36-fp
chmod +x install-latitude-7420-fp.sh
sudo ./install-latitude-7420-fp.sh
\`\`\`

## Verify Hardware & Enroll Fingerprints

\`\`\`bash
# Run the included C diagnostic probe
sudo cv3_0a36_probe

# Enroll your right index finger
fprintd-enroll -f right-index-finger

# Test verification
fprintd-verify
\`\`\`

## Included Files

- \`install-latitude-7420-fp.sh\` — Automated Mint 22.3 installer & dependency resolver
- \`uninstall-latitude-7420-fp.sh\` — Clean rollback script
- \`src/cv3_0a36_probe.c\` — C11 \`libusb-1.0\` + \`dlopen\` hardware & TOD ABI probe
- \`Makefile\` — Builds \`cv3_0a36_probe\`
- \`udev/99-dell-0a36-cv3.rules\` — Disables USB autosuspend for Broadcom 0a5c:5842/5843/5844
- \`systemd/fprintd-cv3-resume\` — Restarts \`fprintd\` cleanly after suspend/resume
- \`pam/mint-22.3-fingerprint.conf\` — PAM integration guide for LightDM, Cinnamon & sudo
`;

  const files: GeneratedFile[] = [
    {
      id: 'install',
      path: 'install-latitude-7420-fp.sh',
      label: 'install-latitude-7420-fp.sh',
      language: 'bash',
      mode: '0755',
      summary: 'Idempotent installer for Linux Mint 22.3 (resolves libssl1.1, TOD-1, Broadcom blob, udev & PAM)',
      content: installScript,
    },
    {
      id: 'probe-c',
      path: 'src/cv3_0a36_probe.c',
      label: 'src/cv3_0a36_probe.c',
      language: 'c',
      mode: '0644',
      summary: 'C11 libusb-1.0 hardware probe & dlopen verification for ControlVault 3 + TOD-1 shared object',
      content: probeC,
    },
    {
      id: 'makefile',
      path: 'Makefile',
      label: 'Makefile',
      language: 'makefile',
      mode: '0644',
      summary: 'Builds and installs the cv3_0a36_probe diagnostic binary',
      content: makefile,
    },
    {
      id: 'udev',
      path: 'udev/99-dell-0a36-cv3.rules',
      label: 'udev/99-dell-0a36-cv3.rules',
      language: 'udev',
      mode: '0644',
      summary: 'Disables USB runtime autosuspend and ModemManager probing on Broadcom 0a5c:5842/5843/5844',
      content: udevRules,
    },
    {
      id: 'sleep',
      path: 'systemd/fprintd-cv3-resume',
      label: 'systemd/fprintd-cv3-resume',
      language: 'bash',
      mode: '0755',
      summary: 'Systemd sleep hook to recover ControlVault 3 sensor after lid close / suspend',
      content: sleepHook,
    },
    {
      id: 'pam',
      path: 'pam/mint-22.3-fingerprint.conf',
      label: 'pam/mint-22.3-fingerprint.conf',
      language: 'conf',
      mode: '0644',
      summary: 'PAM module reference for Mint 22.3 LightDM, Cinnamon Screensaver, sudo, and Polkit',
      content: pamConf,
    },
    {
      id: 'uninstall',
      path: 'uninstall-latitude-7420-fp.sh',
      label: 'uninstall-latitude-7420-fp.sh',
      language: 'bash',
      mode: '0755',
      summary: 'Clean uninstaller restoring stock fprintd and PAM defaults',
      content: uninstallScript,
    },
    {
      id: 'readme',
      path: 'README.md',
      label: 'README.md',
      language: 'markdown',
      mode: '0644',
      summary: 'Setup instructions, BIOS prerequisites, and Mint 22.3 enrollment notes',
      content: readme,
    },
  ];

  return files;
}
