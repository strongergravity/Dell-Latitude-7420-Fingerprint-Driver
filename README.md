Overview:
Dell Latitude 7420
·
Board SKU 0A36
·
Linux Mint 22.3 (Noble)
Broadcom ControlVault 3 Fingerprint Driver for Linux Mint 22.3
Linux Mint 22.3 ships without Broadcom's Touch OEM Driver layer and drops libssl1.1, leaving the Dell Latitude 7420 (0A36) power-button sensor unresponsive out of the box. Configure your target parameters below and download the complete installer, C11 USB probe, udev power rules, and systemd sleep-recovery bundle.

Instructions:
1. Download the file
2. Run the following command to extract & install: tar -xzf latitude-7420-0a36-mint22.3-fp-driver.tar.gz && cd latitude-7420-0a36-fp && sudo ./install-latitude-7420-fp.sh
3. Enroll your print via fprintd-enroll or Mint's Fingwit app.
4. After installing and rebooting:
  1. Reboot once if ControlVault firmware initialized for the first time.
  2. Enroll your finger:  fprintd-enroll -f right-index-finger
  3. Verify enrollment:   fprintd-verify
  4. List enrolled prints: fprintd-list tom
  5. Or open Menu -> Administration -> Fingerprints (Fingwit) in Mint 22.3
