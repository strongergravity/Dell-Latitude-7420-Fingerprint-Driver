import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_CONFIG, KIT_VERSION, generateDriverFiles } from '../src/data/driverBuilder.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const RELEASE_DIR = path.join(ROOT, 'release');
const BUNDLE_DIR = path.join(RELEASE_DIR, 'latitude-7420-0a36-fp');
const PUBLIC_RELEASES_DIR = path.join(ROOT, 'public', 'releases');
const DEB_STAGING = path.join(RELEASE_DIR, '.deb-staging');

// Clean previous release artifacts so stale versions never linger
fs.rmSync(BUNDLE_DIR, { recursive: true, force: true });
fs.rmSync(DEB_STAGING, { recursive: true, force: true });
for (const dir of [RELEASE_DIR, PUBLIC_RELEASES_DIR]) {
  if (fs.existsSync(dir)) {
    for (const entry of fs.readdirSync(dir)) {
      if (entry.endsWith('.deb') || entry.endsWith('.tar.gz') || entry === 'SHA256SUMS.txt') {
        fs.rmSync(path.join(dir, entry), { force: true });
      }
    }
  }
}

fs.mkdirSync(BUNDLE_DIR, { recursive: true });
fs.mkdirSync(path.join(BUNDLE_DIR, 'bin'), { recursive: true });
fs.mkdirSync(PUBLIC_RELEASES_DIR, { recursive: true });

// 1. Write all generated driver files and LICENSE from the single source of truth
const files = generateDriverFiles(DEFAULT_CONFIG);
for (const file of files) {
  const dest = path.join(BUNDLE_DIR, file.path);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, file.content, { encoding: 'utf8' });
  fs.chmodSync(dest, parseInt(file.mode, 8));
}

const licenseSrc = path.join(ROOT, 'LICENSE');
if (fs.existsSync(licenseSrc)) {
  fs.copyFileSync(licenseSrc, path.join(BUNDLE_DIR, 'LICENSE'));
  fs.chmodSync(path.join(BUNDLE_DIR, 'LICENSE'), 0o644);
}

// 2. Compile the zero-dependency C11 probe binary (x86_64 ELF)
const probeSrc = path.join(BUNDLE_DIR, 'src', 'cv3_0a36_probe.c');
const probeBin = path.join(BUNDLE_DIR, 'bin', 'cv3_0a36_probe');
execFileSync('gcc', ['-O2', '-Wall', '-Wextra', '-Werror', '-std=c11', '-o', probeBin, probeSrc, '-ldl'], {
  stdio: 'inherit',
});
fs.chmodSync(probeBin, 0o755);

const versionOut = execFileSync(probeBin, ['--version'], { encoding: 'utf8' }).trim();
console.log(`Compiled probe binary: ${versionOut}`);

// 3. Build Debian package (.deb) for the stability hooks & compiled probe
const debName = `latitude-7420-0a36-fp-fixes_${KIT_VERSION}_amd64.deb`;
const debOut = path.join(RELEASE_DIR, debName);
fs.mkdirSync(path.join(DEB_STAGING, 'DEBIAN'), { recursive: true });
fs.mkdirSync(path.join(DEB_STAGING, 'usr', 'local', 'bin'), { recursive: true });
fs.mkdirSync(path.join(DEB_STAGING, 'etc', 'udev', 'rules.d'), { recursive: true });
fs.mkdirSync(path.join(DEB_STAGING, 'lib', 'systemd', 'system-sleep'), { recursive: true });
fs.mkdirSync(path.join(DEB_STAGING, 'etc', 'systemd', 'system', 'fprintd.service.d'), { recursive: true });
fs.mkdirSync(path.join(DEB_STAGING, 'usr', 'local', 'share', 'lat7420-0a36-fp'), { recursive: true });

fs.writeFileSync(
  path.join(DEB_STAGING, 'DEBIAN', 'control'),
  `Package: latitude-7420-0a36-fp-fixes
Version: ${KIT_VERSION}
Section: admin
Priority: optional
Architecture: amd64
Depends: fprintd, libpam-fprintd, libfprint-2-tod1
Maintainer: Latitude 7420 Driver Kit Contributors <noreply@users.noreply.github.com>
Description: Dell Latitude 7420 (0A36) Broadcom CV3 wake & PAM stability fixes
 Installs the compiled cv3_0a36_probe binary, USB autosuspend udev rules,
 pre/post systemd-sleep hook, and fprintd systemd stability drop-in for
 Linux Mint 22.3 (Ubuntu 24.04 Noble).
`
);

fs.writeFileSync(
  path.join(DEB_STAGING, 'DEBIAN', 'postinst'),
  `#!/bin/sh
set -e
systemctl daemon-reload >/dev/null 2>&1 || true
udevadm control --reload-rules >/dev/null 2>&1 || true
udevadm trigger --subsystem-match=usb >/dev/null 2>&1 || true
exit 0
`,
  { mode: 0o755 }
);

fs.copyFileSync(probeBin, path.join(DEB_STAGING, 'usr', 'local', 'bin', 'cv3_0a36_probe'));
fs.chmodSync(path.join(DEB_STAGING, 'usr', 'local', 'bin', 'cv3_0a36_probe'), 0o755);

fs.copyFileSync(
  path.join(BUNDLE_DIR, 'udev', '99-dell-0a36-cv3.rules'),
  path.join(DEB_STAGING, 'etc', 'udev', 'rules.d', '99-dell-0a36-cv3.rules')
);
fs.copyFileSync(
  path.join(BUNDLE_DIR, 'systemd', 'fprintd-cv3-resume'),
  path.join(DEB_STAGING, 'lib', 'systemd', 'system-sleep', 'fprintd-cv3-resume')
);
fs.chmodSync(path.join(DEB_STAGING, 'lib', 'systemd', 'system-sleep', 'fprintd-cv3-resume'), 0o755);

fs.copyFileSync(
  path.join(BUNDLE_DIR, 'systemd', 'cv3-stability.conf'),
  path.join(DEB_STAGING, 'etc', 'systemd', 'system', 'fprintd.service.d', 'cv3-stability.conf')
);
fs.copyFileSync(
  path.join(BUNDLE_DIR, 'pam', 'cinnamon-screensaver.lat7420'),
  path.join(DEB_STAGING, 'usr', 'local', 'share', 'lat7420-0a36-fp', 'cinnamon-screensaver.lat7420')
);
fs.copyFileSync(
  path.join(BUNDLE_DIR, 'pam', 'lightdm.lat7420'),
  path.join(DEB_STAGING, 'usr', 'local', 'share', 'lat7420-0a36-fp', 'lightdm.lat7420')
);

execFileSync('dpkg-deb', ['--build', '--root-owner-group', DEB_STAGING, debOut], {
  stdio: 'inherit',
});
fs.rmSync(DEB_STAGING, { recursive: true, force: true });

// 4. Create the complete compiled .tar.gz installable bundle
const tarName = 'latitude-7420-0a36-mint22.3-fp-driver.tar.gz';
const tarOut = path.join(RELEASE_DIR, tarName);
execFileSync('tar', ['--numeric-owner', '--owner=0', '--group=0', '-czf', tarOut, '-C', RELEASE_DIR, 'latitude-7420-0a36-fp'], {
  stdio: 'inherit',
});

// 5. Generate SHA256SUMS.txt
function sha256(filePath: string): string {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

const checksumText = [
  `${sha256(tarOut)}  ${tarName}`,
  `${sha256(debOut)}  ${debName}`,
].join('\n') + '\n';

fs.writeFileSync(path.join(RELEASE_DIR, 'SHA256SUMS.txt'), checksumText);

// 6. Mirror compiled release artifacts to public/releases/ for web & GitHub Pages download
fs.copyFileSync(tarOut, path.join(PUBLIC_RELEASES_DIR, tarName));
fs.copyFileSync(debOut, path.join(PUBLIC_RELEASES_DIR, debName));
fs.copyFileSync(probeBin, path.join(PUBLIC_RELEASES_DIR, 'cv3_0a36_probe'));
fs.writeFileSync(path.join(PUBLIC_RELEASES_DIR, 'SHA256SUMS.txt'), checksumText);

console.log(`Release artifacts (v${KIT_VERSION}) built successfully:`);
console.log(` - ${tarOut}`);
console.log(` - ${debOut}`);
console.log(` - ${path.join(RELEASE_DIR, 'SHA256SUMS.txt')}`);
