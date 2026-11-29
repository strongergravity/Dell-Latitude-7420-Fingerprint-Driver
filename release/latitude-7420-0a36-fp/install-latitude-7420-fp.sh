#!/usr/bin/env bash
# Dell Latitude 7420 (System Board 0A36) Fingerprint Driver Installer v1.2.0
# Target OS: Linux Mint 22.3 ("Zena", Ubuntu 24.04 LTS Noble Numbat base)
# Sensor: Broadcom ControlVault 3 / BCM58200 (0a5c:5843)

set -euo pipefail

RED="\033[0;31m"
GREEN="\033[0;32m"
AMBER="\033[0;33m"
NC="\033[0m"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
WORK_DIR="$(mktemp -d /tmp/lat7420-0a36-fp.XXXXXX)"

cleanup() {
  rm -rf "$WORK_DIR"
}
trap cleanup EXIT

if [[ $EUID -ne 0 ]]; then
  echo -e "${RED}Error:${NC} Run this installer with sudo: sudo $0"
  exit 1
fi

echo "==> Checking hardware DMI & Linux Mint 22.3 compatibility..."
BOARD_NAME=$(cat /sys/class/dmi/id/board_name 2>/dev/null || echo "unknown")
PRODUCT_NAME=$(cat /sys/class/dmi/id/product_name 2>/dev/null || echo "unknown")
echo "    System: $PRODUCT_NAME (Board SKU: $BOARD_NAME)"

if [[ -f /etc/os-release ]]; then
  # shellcheck disable=SC1091
  source /etc/os-release
  echo "    OS: ${PRETTY_NAME:-Unknown}"
fi

echo "==> Probing USB bus for Broadcom ControlVault 3 (0a5c:5843)..."
USB_MATCH=$(lsusb -d "0a5c:5843" || true)
if [[ -z "$USB_MATCH" ]]; then
  echo -e "${AMBER}Warning:${NC} ControlVault 3 sensor not visible on USB bus."
  echo "    Verify BIOS -> Security -> Fingerprint Reader & ControlVault are Enabled."
  read -r -p "Continue installing driver packages anyway? [y/N] " REPLY
  [[ "${REPLY,,}" == "y" ]] || exit 1
else
  echo "    Detected: $USB_MATCH"
fi

echo "==> Stopping conflicting fingerprint services (if present)..."
if systemctl list-unit-files | grep -q "python3-validity.service"; then
  systemctl stop python3-validity.service || true
  systemctl disable python3-validity.service || true
fi

echo "==> Installing base fprintd, libpam-fprintd, and TOD framework..."
apt-get update -qq
apt-get install -y \
  fprintd \
  libpam-fprintd \
  libfprint-2-tod1 \
  wget \
  ca-certificates

echo "==> Resolving libssl1.1 dependency for Ubuntu 24.04 / Linux Mint 22.3..."
if ! dpkg -s libssl1.1 >/dev/null 2>&1; then
  wget -q --show-progress -O "$WORK_DIR/libssl1.1_1.1.1f-1ubuntu2.24_amd64.deb" "http://archive.ubuntu.com/ubuntu/pool/main/o/openssl/libssl1.1_1.1.1f-1ubuntu2.24_amd64.deb"
  dpkg -i "$WORK_DIR/libssl1.1_1.1.1f-1ubuntu2.24_amd64.deb" || apt-get install -f -y
else
  echo "    libssl1.1 is already installed."
fi

echo "==> Downloading Broadcom Touch OEM Driver (5.12.018-lts)..."
wget -q --show-progress -O "$WORK_DIR/libfprint-2-tod1-broadcom_5.12.018-0ubuntu1~22.04.01_amd64.deb" "http://dell.archive.canonical.com/updates/pool/public/libf/libfprint-2-tod1-broadcom/libfprint-2-tod1-broadcom_5.12.018-0ubuntu1~22.04.01_amd64.deb"

echo "==> Installing libfprint-2-tod1-broadcom..."
apt-get install -y "$WORK_DIR/libfprint-2-tod1-broadcom_5.12.018-0ubuntu1~22.04.01_amd64.deb"

echo "==> Pinning libfprint-2-tod1-broadcom to prevent breaking upstream overrides..."
apt-mark hold libfprint-2-tod1-broadcom

echo "==> Installing udev rule to disable USB autosuspend on 0A36 ControlVault 3..."
install -m 0644 "$SCRIPT_DIR/udev/99-dell-0a36-cv3.rules" /etc/udev/rules.d/99-dell-0a36-cv3.rules
udevadm control --reload-rules
udevadm trigger --subsystem-match=usb

echo "==> Installing pre/post systemd-sleep hook for clean CV3 wake recovery..."
install -m 0755 "$SCRIPT_DIR/systemd/fprintd-cv3-resume" /lib/systemd/system-sleep/fprintd-cv3-resume

echo "==> Installing systemd fprintd stability drop-in (TimeoutStartSec=30, Restart=on-failure)..."
mkdir -p /etc/systemd/system/fprintd.service.d
install -m 0644 "$SCRIPT_DIR/systemd/cv3-stability.conf" /etc/systemd/system/fprintd.service.d/cv3-stability.conf
systemctl daemon-reload

echo "==> Installing cv3_0a36_probe diagnostic binary..."
if [[ -x "$SCRIPT_DIR/bin/cv3_0a36_probe" ]] && "$SCRIPT_DIR/bin/cv3_0a36_probe" --version >/dev/null 2>&1; then
  install -m 0755 "$SCRIPT_DIR/bin/cv3_0a36_probe" /usr/local/bin/cv3_0a36_probe
else
  if ! command -v gcc >/dev/null 2>&1; then
    apt-get install -y gcc libc6-dev make
  fi
  make -C "$SCRIPT_DIR"
  install -m 0755 "$SCRIPT_DIR/cv3_0a36_probe" /usr/local/bin/cv3_0a36_probe
fi

echo "==> Tuning system-wide PAM fprintd parameters (max-tries=3, timeout=20)..."
if [[ -f /usr/share/pam-configs/fprintd ]]; then
  cp -n /usr/share/pam-configs/fprintd /usr/share/pam-configs/fprintd.pre-lat7420.bak || true
  sed -i -E "s/pam_fprintd\.so.*/pam_fprintd.so max-tries=3 timeout=20/g" /usr/share/pam-configs/fprintd
fi
pam-auth-update --package --enable fprintd

echo "==> Installing dedicated /etc/pam.d/cinnamon-screensaver (fixes wake timeout & fingwit lockups)..."
if [[ -f /etc/pam.d/cinnamon-screensaver ]] && [[ ! -f /etc/pam.d/cinnamon-screensaver.pre-lat7420.bak ]]; then
  cp /etc/pam.d/cinnamon-screensaver /etc/pam.d/cinnamon-screensaver.pre-lat7420.bak
fi
install -m 0644 "$SCRIPT_DIR/pam/cinnamon-screensaver.lat7420" /etc/pam.d/cinnamon-screensaver

echo "==> Configuring /etc/pam.d/lightdm (instant-password mode)..."
if [[ -f /etc/pam.d/lightdm ]] && [[ ! -f /etc/pam.d/lightdm.pre-lat7420.bak ]]; then
  cp /etc/pam.d/lightdm /etc/pam.d/lightdm.pre-lat7420.bak
fi
install -m 0644 "$SCRIPT_DIR/pam/lightdm.lat7420" /etc/pam.d/lightdm

TARGET_USER="${SUDO_USER:-}"
if [[ -n "$TARGET_USER" ]] && command -v gsettings >/dev/null 2>&1; then
  echo "==> Ensuring Cinnamon lock-delay=0 for instant lock screen readiness..."
  sudo -u "$TARGET_USER" DBUS_SESSION_BUS_ADDRESS="unix:path=/run/user/$(id -u "$TARGET_USER")/bus" \
    gsettings set org.cinnamon.screensaver lock-delay 0 >/dev/null 2>&1 || true
fi

echo "==> Restarting fprintd daemon..."
systemctl restart fprintd
sleep 1

echo "==> Running hardware & driver health probe..."
/usr/local/bin/cv3_0a36_probe || true

echo ""
echo -e "${GREEN}Installation complete for Dell Latitude 7420 (0A36) [v1.2.0].${NC}"
echo "Next steps:"
echo "  1. Reboot once if ControlVault firmware initialized for the first time."
echo "  2. Enroll your finger:  fprintd-enroll -f right-index-finger"
echo "  3. Verify enrollment:   fprintd-verify"
echo "  4. List enrolled prints: fprintd-list ${TARGET_USER:-$USER}"
