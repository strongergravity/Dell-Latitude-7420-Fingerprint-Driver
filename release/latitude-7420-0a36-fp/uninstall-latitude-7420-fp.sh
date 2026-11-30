#!/usr/bin/env bash
# Cleanly revert Dell Latitude 7420 (0A36) Fingerprint Driver & PAM overrides
set -euo pipefail

if [[ $EUID -ne 0 ]]; then
  echo "Run with sudo: sudo $0"
  exit 1
fi

echo "==> Restoring original PAM configurations..."
if [[ -f /etc/pam.d/cinnamon-screensaver.pre-lat7420.bak ]]; then
  mv -f /etc/pam.d/cinnamon-screensaver.pre-lat7420.bak /etc/pam.d/cinnamon-screensaver
fi
if [[ -f /etc/pam.d/lightdm.pre-lat7420.bak ]]; then
  mv -f /etc/pam.d/lightdm.pre-lat7420.bak /etc/pam.d/lightdm
fi
if [[ -f /usr/share/pam-configs/fprintd.pre-lat7420.bak ]]; then
  mv -f /usr/share/pam-configs/fprintd.pre-lat7420.bak /usr/share/pam-configs/fprintd
fi
DEBIAN_FRONTEND=noninteractive pam-auth-update --package --disable fprintd || true

echo "==> Removing udev, systemd drop-in, and sleep hooks..."
rm -f /etc/udev/rules.d/99-dell-0a36-cv3.rules
rm -f /lib/systemd/system-sleep/fprintd-cv3-resume
rm -rf /etc/systemd/system/fprintd.service.d
rm -f /usr/local/bin/cv3_0a36_probe
systemctl daemon-reload || true
udevadm control --reload-rules || true

echo "==> Unholding and removing libfprint-2-tod1-broadcom..."
apt-mark unhold libfprint-2-tod1-broadcom 2>/dev/null || true
apt-get purge -y libfprint-2-tod1-broadcom || true
systemctl restart fprintd || true

echo "Driver uninstalled. Stock fprintd and Mint PAM defaults restored."
