# Dell Latitude 7420 (0A36) Fingerprint Driver Kit v1.2.1 for Linux Mint 22.3

Configures and hardens the **Broadcom ControlVault 3 (BCM58200)** fingerprint reader on the **Dell Latitude 7420 (System Board 0A36)** for **Linux Mint 22.3 (Ubuntu 24.04 Noble base)**.

## What v1.2.1 Fixes

1. **Disappearing Fingerprint Prompt on Wake**: Moves `fprintd` teardown to the `pre` suspend phase and waits for Broadcom USB `0a5c:584x` re-enumeration in `post` before starting `fprintd`—eliminating the 1-second mid-prompt restart race. Sets `max-tries=3 timeout=20` so the prompt remains steady on wake.
2. **Switch-User Screen & Password Box Delay**: Installs a dedicated `/etc/pam.d/cinnamon-screensaver` stack (bypassing `pam_fingwit` device-claim races) and configures `/etc/pam.d/lightdm` (instant password box without blocking greeter wait).
3. **Non-Interactive Mint PAM & Verification Fixes**: Automatically disables conflicting `fingwit*` PAM profiles alongside enabling `fprintd`, forces `--allow-downgrades` to the stable `5.12.018` driver, and supports `--reset-prints` to clear mismatched templates.
4. **Zero-Dependency Pre-Compiled Binary**: `cv3_0a36_probe` inspects Linux USB sysfs and `dlopen()` without requiring `libusb-dev` or `build-essential`.

## Quick Installation

```bash
tar -xzf latitude-7420-0a36-mint22.3-fp-driver.tar.gz
cd latitude-7420-0a36-fp
chmod +x install-latitude-7420-fp.sh
sudo ./install-latitude-7420-fp.sh
```

## Verify & Enroll

```bash
sudo cv3_0a36_probe
fprintd-enroll -f right-index-finger
sleep 2 && fprintd-verify
```

## License

Installer scripts, probe source, and configuration files are licensed under the MIT License (see `LICENSE`).
The `libfprint-2-tod1-broadcom` and `libssl1.1` packages fetched during installation remain governed by their respective Dell/Broadcom OEM and OpenSSL licenses.
