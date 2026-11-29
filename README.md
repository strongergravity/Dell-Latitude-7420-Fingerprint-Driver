# Dell Latitude 7420 (0A36) Fingerprint Driver Kit — Linux Mint 22.3

Production driver installer, wake-lock stability fixes, and zero-dependency C11 USB hardware probe for the **Broadcom ControlVault 3 (BCM58200 / `0a5c:5843`)** fingerprint reader on **Dell Latitude 7420 (Board SKU `0A36`)** running **Linux Mint 22.3 (Ubuntu 24.04 Noble base)**.

## Direct Download (Compiled Release Bundle)

Pre-compiled release artifacts are committed directly in [`release/`](./release/):

- **Complete Installable Bundle (includes pre-compiled `bin/cv3_0a36_probe`)**:
  [`release/latitude-7420-0a36-mint22.3-fp-driver.tar.gz`](./release/latitude-7420-0a36-mint22.3-fp-driver.tar.gz)
- **Debian Stability Package (`udev`, `systemd-sleep`, `fprintd` drop-in, `cv3_0a36_probe`)**:
  [`release/latitude-7420-0a36-fp-fixes_1.2.0_amd64.deb`](./release/latitude-7420-0a36-fp-fixes_1.2.0_amd64.deb)
- **Checksums**: [`release/SHA256SUMS.txt`](./release/SHA256SUMS.txt)

## Quick Install on Linux Mint 22.3

```bash
tar -xzf release/latitude-7420-0a36-mint22.3-fp-driver.tar.gz
cd latitude-7420-0a36-fp
sudo ./install-latitude-7420-fp.sh
```

Then enroll your fingerprint and verify:

```bash
sudo cv3_0a36_probe
fprintd-enroll -f right-index-finger
fprintd-verify
```

## Wake & Lock-Screen Fixes Included in v1.2.0

1. **Fingerprint prompt disappearing in 1–3 seconds on wake**:
   - `systemd/fprintd-cv3-resume` stops `fprintd` during the `pre` suspend hook so the USB handle releases cleanly before sleep, then polls sysfs for `0a5c:584[234]` re-enumeration on `post` wake before starting `fprintd` (preventing mid-prompt daemon kills).
   - Tunes `pam_fprintd.so` to `max-tries=3 timeout=20` and adds `/etc/systemd/system/fprintd.service.d/cv3-stability.conf` (`TimeoutStartSec=30`, `Restart=on-failure`).
2. **Forced "Switch User" screen & multi-second password box delay**:
   - Installs a dedicated `/etc/pam.d/cinnamon-screensaver` stack bypassing `pam_fingwit` device-claim crashes while keeping `pam_gnome_keyring.so` and password fallback intact.
   - Configures `/etc/pam.d/lightdm` in instant-password mode so LightDM/`slick-greeter` renders the password box immediately without blocking on a biometric timeout.

## Rebuilding the Compiled Release Bundle

```bash
npm install
npm run build:release
```
