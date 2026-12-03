# Dell Latitude 7420 (0A36) Fingerprint Driver Kit — Linux Mint 22.3

Production driver installer, wake-lock stability fixes, and zero-dependency C11 USB hardware probe for the **Broadcom ControlVault 3 (BCM58200 / `0a5c:5843`)** fingerprint reader on **Dell Latitude 7420 (Board SKU `0A36`)** running **Linux Mint 22.3 (Ubuntu 24.04 Noble base)**.

## Direct Download (Compiled Release Bundle — v1.2.1)

Pre-compiled release artifacts are committed directly in [`release/`](./release/):

- **Complete Installable Bundle (includes pre-compiled `bin/cv3_0a36_probe`)**:
  [`release/latitude-7420-0a36-mint22.3-fp-driver.tar.gz`](./release/latitude-7420-0a36-mint22.3-fp-driver.tar.gz)
- **Debian Stability Package (`udev`, `systemd-sleep`, `fprintd` drop-in, `cv3_0a36_probe`)**:
  [`release/latitude-7420-0a36-fp-fixes_1.2.1_amd64.deb`](./release/latitude-7420-0a36-fp-fixes_1.2.1_amd64.deb)
- **Checksums**: [`release/SHA256SUMS.txt`](./release/SHA256SUMS.txt)

## Quick Install on Linux Mint 22.3

```bash
tar -xzf release/latitude-7420-0a36-mint22.3-fp-driver.tar.gz
cd latitude-7420-0a36-fp
sudo ./install-latitude-7420-fp.sh
```

If you previously registered fingerprints on a mismatched driver version and hit verification errors, pass `--reset-prints` to clear stale templates before re-enrolling:

```bash
sudo ./install-latitude-7420-fp.sh --reset-prints
```

Then enroll and verify as your **regular user** (do not use `sudo`):

```bash
sudo cv3_0a36_probe
fprintd-enroll -f right-index-finger
sleep 2 && fprintd-verify
```

## Fixes Included in v1.2.1

1. **Fingerprint prompt disappearing in 1–3 seconds on wake**:
   - `systemd/fprintd-cv3-resume` stops `fprintd` during the `pre` suspend hook so the USB handle releases cleanly before sleep, then polls sysfs for `0a5c:584[234]` re-enumeration on `post` wake before starting `fprintd`.
   - Tunes `pam_fprintd.so` to `max-tries=3 timeout=20` and adds `/etc/systemd/system/fprintd.service.d/cv3-stability.conf` (`TimeoutStartSec=30`, `Restart=on-failure`).
2. **Forced "Switch User" screen & multi-second password box delay**:
   - Installs a dedicated `/etc/pam.d/cinnamon-screensaver` stack bypassing `pam_fingwit` device-claim crashes while keeping `pam_gnome_keyring.so` and password fallback intact.
   - Configures `/etc/pam.d/lightdm` in instant-password mode so LightDM/`slick-greeter` renders the password box immediately without blocking on a biometric timeout.
3. **Mint `pam-auth-update` conflict & post-enroll verification errors**:
   - Automatically disables conflicting `fingwit*` PAM profiles alongside enabling `fprintd` (`DEBIAN_FRONTEND=noninteractive pam-auth-update --package --disable ... --enable fprintd`) to eliminate the `"Incompatible PAM profiles selected"` popup.
   - Un-holds and enforces `--allow-downgrades` to the stable `5.12.018` Broadcom TOD build and clears stale `/var/lib/fprint` templates when changing driver versions.

## Rebuilding the Compiled Release Bundle

```bash
npm install
npm run build:release
```

## License & Third-Party Binary Notice

- All installer scripts, C probe source code, udev/systemd/PAM configurations, and web workbench code in this repository are licensed under the [MIT License](./LICENSE).
- During installation on your laptop, `install-latitude-7420-fp.sh` downloads `libfprint-2-tod1-broadcom` from Canonical's Dell OEM archive (`dell.archive.canonical.com`) and `libssl1.1` from Ubuntu's archive (`archive.ubuntu.com`). Those third-party packages are not bundled in this repository and remain subject to their respective Dell/Broadcom proprietary OEM and OpenSSL licenses.
