import { Check, Copy, Download, Package, Terminal } from 'lucide-react';
import { useMemo, useState } from 'react';
import { CodeViewer } from './components/CodeViewer';
import { TerminalSimulator } from './components/TerminalSimulator';
import {
  DEFAULT_CONFIG,
  KIT_VERSION,
  generateDriverFiles,
  type DriverBranch,
  type DriverConfig,
  type LightdmMode,
  type UsbProductId,
} from './data/driverBuilder';
import {
  createTarGzBlob,
  downloadTextFile,
  downloadVerifiedTarGz,
  triggerDownload,
  type ArchiveEntry,
} from './utils/tarGz';

interface TroubleRow {
  id: string;
  symptom: string;
  cause: string;
  remediation: string;
  command: string;
}

const TROUBLESHOOTING_ROWS: TroubleRow[] = [
  {
    id: 'pam-fingwit-conflict',
    symptom: '"Incompatible PAM profiles selected: Fingwit fingerprint authentication..." popup',
    cause: 'Linux Mint 22.3 pre-enables /usr/share/pam-configs/fingwit which declares Conflicts: fprintd during pam-auth-update.',
    remediation: 'v1.2.1 detects and disables fingwit* profiles simultaneously via DEBIAN_FRONTEND=noninteractive pam-auth-update --package --disable fingwit --enable fprintd.',
    command: 'sudo DEBIAN_FRONTEND=noninteractive pam-auth-update --package --disable fingwit --enable fprintd',
  },
  {
    id: 'verify-after-enroll',
    symptom: 'Error verifying fingerprints right after registering them',
    cause: 'A newer broken 5.15.x Broadcom driver was not downgraded (--allow-downgrades), stale /var/lib/fprint templates remained, or Fingwit verified mid-CV3 flash commit.',
    remediation: 'Un-hold and downgrade to 5.12.018, clear /var/lib/fprint/* (run installer with --reset-prints), enroll via CLI as normal user, wait 2s, then run fprintd-verify.',
    command: 'sudo ./install-latitude-7420-fp.sh --reset-prints && fprintd-enroll -f right-index-finger && sleep 2 && fprintd-verify',
  },
  {
    id: 'wake-vanish',
    symptom: 'Prompt "press fingerprint button" vanishes in 1–3 seconds after wake',
    cause: 'Post-resume daemon restarts collided with active PAM VerifyStart() or default max_tries=1 / short wake timeout aborted on USB cold resume.',
    remediation: 'v1.2.1 stops fprintd pre-suspend, polls 0a5c:584x re-enumeration post-wake, and sets max-tries=3 timeout=20.',
    command: 'sudo cv3_0a36_probe && journalctl -b -u fprintd -n 20',
  },
  {
    id: 'switch-user-stall',
    symptom: 'Screen forces "Switch User" & waits several seconds before password box appears',
    cause: 'cinnamon-screensaver crashed on pam_fingwit claim race; slick-greeter then blocked password input waiting for pam_fprintd timeout.',
    remediation: 'v1.2.1 isolates /etc/pam.d/cinnamon-screensaver and sets /etc/pam.d/lightdm to instant-password mode.',
    command: 'cat /etc/pam.d/cinnamon-screensaver /etc/pam.d/lightdm',
  },
  {
    id: 'nosuchdevice',
    symptom: 'fprintd-enroll returns "No devices available"',
    cause: 'BIOS Fingerprint/ControlVault disabled or TOD-1 .so missing from /usr/lib/x86_64-linux-gnu/libfprint-2/tod-1/',
    remediation: 'Enable Security -> Fingerprint Reader in Dell BIOS (F2), then run the C probe to confirm dlopen.',
    command: 'sudo cv3_0a36_probe && sudo systemctl restart fprintd',
  },
  {
    id: 'libssl',
    symptom: 'libcrypto.so.1.1: cannot open shared object file',
    cause: 'Linux Mint 22.3 (Ubuntu 24.04 Noble base) ships OpenSSL 3 and removed libssl1.1 from default repos.',
    remediation: 'Install libssl1.1_1.1.1f-1ubuntu2.24_amd64.deb (handled automatically by install-latitude-7420-fp.sh).',
    command: 'ldd /usr/lib/x86_64-linux-gnu/libfprint-2/tod-1/libfprint-2-tod1-broadcom.so | grep "not found"',
  },
];

const QUICK_INSTALL_CMD =
  'tar -xzf latitude-7420-0a36-mint22.3-fp-driver.tar.gz && cd latitude-7420-0a36-fp && sudo ./install-latitude-7420-fp.sh';

export default function App() {
  const [config, setConfig] = useState<DriverConfig>(DEFAULT_CONFIG);
  const [selectedFileId, setSelectedFileId] = useState<string>('install');
  const [isPackaging, setIsPackaging] = useState<boolean>(false);
  const [copiedCmdId, setCopiedCmdId] = useState<string | null>(null);
  const [troubleQuery, setTroubleQuery] = useState<string>('');

  const files = useMemo(() => generateDriverFiles(config), [config]);
  const activeFile = useMemo(
    () => files.find((f) => f.id === selectedFileId) || files[0],
    [files, selectedFileId]
  );

  const filteredTroubleRows = useMemo(() => {
    const q = troubleQuery.trim().toLowerCase();
    if (!q) return TROUBLESHOOTING_ROWS;
    return TROUBLESHOOTING_ROWS.filter(
      (row) =>
        row.symptom.toLowerCase().includes(q) ||
        row.cause.toLowerCase().includes(q) ||
        row.remediation.toLowerCase().includes(q) ||
        row.command.toLowerCase().includes(q)
    );
  }, [troubleQuery]);

  const handleDownloadArchive = async () => {
    setIsPackaging(true);
    try {
      const entries: ArchiveEntry[] = files.map((f) => ({
        path: f.path,
        content: f.content,
        mode: f.mode,
      }));

      // Embed the pre-compiled x86_64 ELF probe binary if available
      try {
        const res = await fetch('/releases/cv3_0a36_probe');
        if (res.ok) {
          const buf = new Uint8Array(await res.arrayBuffer());
          if (buf.length > 1024 && buf[0] === 0x7f && buf[1] === 0x45) {
            entries.push({
              path: 'bin/cv3_0a36_probe',
              content: buf,
              mode: '0755',
            });
          }
        }
      } catch {
        // Fallback: installer compiles src/cv3_0a36_probe.c cleanly via gcc
      }

      const blob = await createTarGzBlob(entries, 'latitude-7420-0a36-fp');
      triggerDownload(blob, 'latitude-7420-0a36-mint22.3-fp-driver.tar.gz');
    } finally {
      setIsPackaging(false);
    }
  };

  const handleDownloadPrebuilt = async () => {
    setIsPackaging(true);
    try {
      await downloadVerifiedTarGz(
        '/releases/latitude-7420-0a36-mint22.3-fp-driver.tar.gz',
        'latitude-7420-0a36-mint22.3-fp-driver.tar.gz'
      );
    } catch {
      await handleDownloadArchive();
    } finally {
      setIsPackaging(false);
    }
  };

  const handleDownloadInstaller = () => {
    const installer = files.find((f) => f.id === 'install');
    if (installer) {
      downloadTextFile('install-latitude-7420-fp.sh', installer.content);
    }
  };

  const handleCopyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      textarea.remove();
    }
    setCopiedCmdId(id);
    setTimeout(() => {
      setCopiedCmdId((prev) => (prev === id ? null : prev));
    }, 1800);
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Top Bar Contract: Brand wordmark — 4 nav links — 1 primary CTA */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-xs border-b border-slate-200">
        <div className="max-w-[1360px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#overview"
            className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 rounded"
          >
            Latitude 7420 Driver Kit
          </a>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600"
          >
            <a
              href="#overview"
              className="hover:text-slate-950 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Overview
            </a>
            <a
              href="#files"
              className="hover:text-slate-950 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Driver Files
            </a>
            <a
              href="#diagnostics"
              className="hover:text-slate-950 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Diagnostics
            </a>
            <a
              href="#troubleshooting"
              className="hover:text-slate-950 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Troubleshooting
            </a>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={handleDownloadArchive}
              disabled={isPackaging}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 rounded-md hover:bg-emerald-800 disabled:opacity-60 transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{isPackaging ? 'Packaging...' : 'Download .tar.gz'}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1360px] w-full mx-auto px-6 py-10 space-y-12">
        {/* Hero / Overview */}
        <section id="overview" className="space-y-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-7 space-y-4">
              <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500 font-mono">
                <span>Dell Latitude 7420</span>
                <span aria-hidden="true">·</span>
                <span>Board SKU 0A36</span>
                <span aria-hidden="true">·</span>
                <span>Linux Mint 22.3 (Noble)</span>
                <span aria-hidden="true">·</span>
                <span>Release {KIT_VERSION}</span>
              </div>

              <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-950 [text-wrap:balance]">
                Broadcom ControlVault 3 Fingerprint Driver for Linux Mint 22.3
              </h1>

              <p className="text-[15px] leading-relaxed text-slate-600 max-w-2xl">
                Release {KIT_VERSION} eliminates post-wake fingerprint prompt dropouts and Switch-User password box
                stalls by moving <code className="font-mono text-xs bg-slate-200/70 px-1.5 py-0.5 rounded text-slate-800">fprintd</code> cleanup
                before suspend, isolating Cinnamon Screensaver from <code className="font-mono text-xs bg-slate-200/70 px-1.5 py-0.5 rounded text-slate-800">pam_fingwit</code> claim
                races, automatically resolving Mint PAM profile conflicts, and shipping a zero-dependency pre-compiled probe binary.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={handleDownloadPrebuilt}
                  disabled={isPackaging}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-700 rounded-md hover:bg-emerald-800 disabled:opacity-60 transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2"
                >
                  <Download className="w-4 h-4" aria-hidden="true" />
                  <span>{isPackaging ? 'Preparing...' : 'Download Pre-Compiled Release (.tar.gz)'}</span>
                </button>

                <a
                  href={`/releases/latitude-7420-0a36-fp-fixes_${KIT_VERSION}_amd64.deb`}
                  download={`latitude-7420-0a36-fp-fixes_${KIT_VERSION}_amd64.deb`}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
                >
                  <Package className="w-4 h-4 text-slate-600" aria-hidden="true" />
                  <span>Fixes Package (.deb)</span>
                </a>

                <button
                  type="button"
                  onClick={handleDownloadInstaller}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
                >
                  <Terminal className="w-4 h-4 text-slate-600" aria-hidden="true" />
                  <span>Save Installer (.sh)</span>
                </button>
              </div>
            </div>

            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between gap-4">
                <h2 className="text-sm font-semibold text-slate-900">
                  Terminal Quick-Start
                </h2>
                <button
                  type="button"
                  onClick={() => handleCopyText('quickstart', QUICK_INSTALL_CMD)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
                >
                  {copiedCmdId === 'quickstart' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                      <span>Copy Command</span>
                    </>
                  )}
                </button>
              </div>

              <div className="bg-slate-950 text-slate-100 rounded-md p-3.5 font-mono text-xs leading-5 overflow-x-auto">
                <code>{QUICK_INSTALL_CMD}</code>
              </div>

              <ol className="text-xs text-slate-600 space-y-1.5 pt-1 list-decimal list-inside">
                <li>Download the compiled bundle above (or from <code className="font-mono text-slate-800">release/</code> on GitHub).</li>
                <li>Extract and run <code className="font-mono text-slate-800">sudo ./install-latitude-7420-fp.sh</code>.</li>
                <li>Verify wake stability with <code className="font-mono text-slate-800">sudo cv3_0a36_probe</code> and lock screen (<code className="font-mono text-slate-800">Super + L</code>).</li>
              </ol>
            </div>
          </div>

          {/* 4-Column Hardware Spec Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
            <div className="p-4">
              <div className="text-xs text-slate-500">System Board &amp; Sensor</div>
              <div className="mt-1 font-mono text-base font-semibold text-slate-900 tabular-nums">
                0A36 · {config.usbId === 'auto' ? '0a5c:584x' : config.usbId}
              </div>
              <div className="mt-0.5 text-xs text-slate-500">Broadcom BCM58200 CV3</div>
            </div>
            <div className="p-4">
              <div className="text-xs text-slate-500">Wake Prompt Window</div>
              <div className="mt-1 font-mono text-base font-semibold text-slate-900 tabular-nums">
                {config.fprintTimeout}s / {config.maxTries} tries
              </div>
              <div className="mt-0.5 text-xs text-slate-500">Pre-suspend USB release</div>
            </div>
            <div className="p-4">
              <div className="text-xs text-slate-500">Switch-User Greeter</div>
              <div className="mt-1 font-mono text-base font-semibold text-slate-900">
                {config.lightdmMode === 'instant-password' ? 'Instant Password' : '8s Biometric'}
              </div>
              <div className="mt-0.5 text-xs text-slate-500">LightDM + Cinnamon PAM</div>
            </div>
            <div className="p-4">
              <div className="text-xs text-slate-500">GitHub Release Artifacts</div>
              <div className="mt-1 font-mono text-base font-semibold text-slate-900">
                .tar.gz + .deb + ELF
              </div>
              <div className="mt-0.5 text-xs text-slate-500">
                <a href="/releases/SHA256SUMS.txt" className="underline hover:text-slate-800">
                  SHA256SUMS.txt
                </a>
              </div>
            </div>
          </div>
        </section>

        {/* Driver Builder & File Workbench */}
        <section id="files" className="space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-3">
            <div>
              <h2 className="text-xl font-bold text-slate-950">
                01. Driver Configuration &amp; Source Package
              </h2>
              <p className="text-sm text-slate-600 mt-0.5">
                Tune wake timeouts, LightDM greeter behavior, and stability hooks; download custom or pre-compiled bundles.
              </p>
            </div>
            <div className="flex items-center gap-4">
              <span className="text-xs font-mono text-slate-500 tabular-nums">
                {files.length} files in bundle
              </span>
              <button
                type="button"
                onClick={handleDownloadArchive}
                disabled={isPackaging}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md hover:bg-emerald-100 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Build Custom .tar.gz</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-[310px_minmax(0,1fr)] gap-6 items-start">
            {/* Left Sidebar Config + File Tree */}
            <aside className="space-y-6">
              <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-5">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Driver &amp; Wake Parameters
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Dell 0A36 + Linux Mint 22.3 Cinnamon
                  </p>
                </div>

                {/* TOD Build Selector */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="driver-branch"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Broadcom TOD Package Build
                  </label>
                  <select
                    id="driver-branch"
                    value={config.driverBranch}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        driverBranch: e.target.value as DriverBranch,
                      }))
                    }
                    className="w-full px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-md text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
                  >
                    <option value="5.12.018-lts">5.12.018 LTS (Recommended stability)</option>
                    <option value="5.15.285-oem">5.15.285 OEM (Latest Canonical build)</option>
                  </select>
                </div>

                {/* USB PID Selector */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="usb-pid"
                    className="block text-xs font-medium text-slate-700"
                  >
                    USB Device ID (lsusb)
                  </label>
                  <select
                    id="usb-pid"
                    value={config.usbId}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        usbId: e.target.value as UsbProductId,
                      }))
                    }
                    className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-md text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
                  >
                    <option value="0a5c:5843">0a5c:5843 (CV3 w/ Fingerprint)</option>
                    <option value="0a5c:5842">0a5c:5842 (CV3 Base Variant)</option>
                    <option value="0a5c:5844">0a5c:5844 (CV3 NFC/FP Combo)</option>
                    <option value="auto">Auto-detect 0a5c:584x</option>
                  </select>
                </div>

                {/* Wake Prompt Timeout & Tries */}
                <div className="grid grid-cols-2 gap-3 pt-1 border-t border-slate-100">
                  <div className="space-y-1.5 pt-2">
                    <label
                      htmlFor="fprint-timeout"
                      className="block text-xs font-medium text-slate-700"
                    >
                      Prompt Timeout
                    </label>
                    <select
                      id="fprint-timeout"
                      value={config.fprintTimeout}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          fprintTimeout: Number(e.target.value),
                        }))
                      }
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-md text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
                    >
                      <option value={15}>15 sec</option>
                      <option value={20}>20 sec</option>
                      <option value={30}>30 sec</option>
                      <option value={45}>45 sec</option>
                    </select>
                  </div>

                  <div className="space-y-1.5 pt-2">
                    <label
                      htmlFor="fprint-tries"
                      className="block text-xs font-medium text-slate-700"
                    >
                      Max Tries
                    </label>
                    <select
                      id="fprint-tries"
                      value={config.maxTries}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          maxTries: Number(e.target.value),
                        }))
                      }
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-md text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
                    >
                      <option value={2}>2 tries</option>
                      <option value={3}>3 tries</option>
                      <option value={5}>5 tries</option>
                    </select>
                  </div>
                </div>

                {/* LightDM Switch-User Mode */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="lightdm-mode"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Switch-User / LightDM Greeter
                  </label>
                  <select
                    id="lightdm-mode"
                    value={config.lightdmMode}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        lightdmMode: e.target.value as LightdmMode,
                      }))
                    }
                    className="w-full px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-md text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
                  >
                    <option value="instant-password">Instant Password Box (Fixes greeter stall)</option>
                    <option value="fast-fingerprint">Fast 8s Fingerprint Failover</option>
                  </select>
                </div>

                {/* Kernel & Systemd Hardening */}
                <fieldset className="space-y-2.5 pt-1 border-t border-slate-100">
                  <legend className="text-xs font-medium text-slate-700 pt-2">
                    Wake &amp; PAM Stability Fixes
                  </legend>

                  <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.dedicatedScreensaverPam}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          dedicatedScreensaverPam: e.target.checked,
                        }))
                      }
                      className="mt-0.5 rounded border-slate-300 text-emerald-700 focus:ring-emerald-700"
                    />
                    <span>Dedicated cinnamon-screensaver PAM (avoids pam_fingwit race)</span>
                  </label>

                  <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.enableResumeHook}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          enableResumeHook: e.target.checked,
                        }))
                      }
                      className="mt-0.5 rounded border-slate-300 text-emerald-700 focus:ring-emerald-700"
                    />
                    <span>Pre/post sleep hook (releases CV3 cleanly before sleep)</span>
                  </label>

                  <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.systemdDropIn}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          systemdDropIn: e.target.checked,
                        }))
                      }
                      className="mt-0.5 rounded border-slate-300 text-emerald-700 focus:ring-emerald-700"
                    />
                    <span>Systemd fprintd drop-in (30s startup &amp; auto-restart)</span>
                  </label>

                  <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.disableAutosuspend}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          disableAutosuspend: e.target.checked,
                        }))
                      }
                      className="mt-0.5 rounded border-slate-300 text-emerald-700 focus:ring-emerald-700"
                    />
                    <span>Disable USB autosuspend (udev -1)</span>
                  </label>

                  <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.pinPackage}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          pinPackage: e.target.checked,
                        }))
                      }
                      className="mt-0.5 rounded border-slate-300 text-emerald-700 focus:ring-emerald-700"
                    />
                    <span>Hold package via apt-mark hold</span>
                  </label>
                </fieldset>
              </div>

              {/* File Tree Selector */}
              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-900">
                  Package Contents
                </div>
                <div className="divide-y divide-slate-100">
                  {files.map((file) => {
                    const isActive = file.id === activeFile.id;
                    return (
                      <button
                        key={file.id}
                        type="button"
                        onClick={() => setSelectedFileId(file.id)}
                        className={`w-full text-left px-4 py-2.5 flex items-center justify-between gap-2 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-700 ${
                          isActive
                            ? 'bg-emerald-50/80 text-emerald-950 font-medium'
                            : 'bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="font-mono text-xs truncate">{file.path}</span>
                        <span className="font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
                          {file.mode}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </aside>

            {/* Right Main Code Viewer */}
            <div className="min-w-0">
              <CodeViewer file={activeFile} />
            </div>
          </div>
        </section>

        {/* Diagnostics Simulator */}
        <section id="diagnostics" className="space-y-5">
          <div className="border-b border-slate-200 pb-3">
            <h2 className="text-xl font-bold text-slate-950">
              02. Wake-Cycle Diagnosis &amp; Probe Preview
            </h2>
            <p className="text-sm text-slate-600 mt-0.5">
              Compare the root causes of wake prompt dropouts and Switch-User stalls against v{KIT_VERSION} behavior.
            </p>
          </div>

          <TerminalSimulator config={config} />
        </section>

        {/* Troubleshooting Matrix */}
        <section id="troubleshooting" className="space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-3">
            <div>
              <h2 className="text-xl font-bold text-slate-950">
                03. Latitude 7420 (0A36) Troubleshooting Reference
              </h2>
              <p className="text-sm text-slate-600 mt-0.5">
                Root causes and verified remediations for Mint 22.3 Cinnamon, LightDM, and Broadcom ControlVault 3.
              </p>
            </div>

            <div className="w-full sm:w-72">
              <label htmlFor="trouble-search" className="sr-only">
                Filter troubleshooting entries
              </label>
              <input
                id="trouble-search"
                type="search"
                value={troubleQuery}
                onChange={(e) => setTroubleQuery(e.target.value)}
                placeholder="Filter by symptom or command..."
                className="w-full px-3 py-1.5 text-xs bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
              />
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            {filteredTroubleRows.length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <p className="text-sm text-slate-600">
                  No troubleshooting entries match &ldquo;{troubleQuery}&rdquo;.
                </p>
                <button
                  type="button"
                  onClick={() => setTroubleQuery('')}
                  className="px-3.5 py-1.5 text-xs font-medium text-slate-800 bg-slate-100 rounded-md hover:bg-slate-200 transition-colors"
                >
                  Clear Filter
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-700">
                      <th className="py-3 px-4 w-[24%]">Symptom</th>
                      <th className="py-3 px-4 w-[28%]">Root Cause</th>
                      <th className="py-3 px-4 w-[26%]">Remediation</th>
                      <th className="py-3 px-4 w-[22%]">Diagnostic Command</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-xs">
                    {filteredTroubleRows.map((row) => (
                      <tr key={row.id} className="hover:bg-slate-50/70 align-top">
                        <td className="py-3.5 px-4 font-medium text-slate-900">
                          {row.symptom}
                        </td>
                        <td className="py-3.5 px-4 text-slate-600 leading-relaxed">
                          {row.cause}
                        </td>
                        <td className="py-3.5 px-4 text-slate-700 leading-relaxed">
                          {row.remediation}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-start justify-between gap-2 bg-slate-950 text-slate-100 px-2.5 py-2 rounded font-mono text-[11px]">
                            <code className="break-all">{row.command}</code>
                            <button
                              type="button"
                              onClick={() => handleCopyText(row.id, row.command)}
                              aria-label={`Copy command for ${row.symptom}`}
                              className="text-slate-400 hover:text-white shrink-0 pt-0.5"
                            >
                              {copiedCmdId === row.id ? (
                                <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                              )}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white mt-12">
        <div className="max-w-[1360px] mx-auto px-6 py-5 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
          <div>
            Dell Latitude 7420 (0A36) Fingerprint Driver Kit v{KIT_VERSION} · Broadcom ControlVault 3 · Linux Mint 22.3 · MIT License
          </div>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setConfig(DEFAULT_CONFIG)}
              className="text-slate-600 hover:text-slate-900 underline underline-offset-2"
            >
              Reset Configuration
            </button>
            <button
              type="button"
              onClick={handleDownloadPrebuilt}
              className="text-emerald-700 hover:text-emerald-800 font-medium"
            >
              Download Release .tar.gz
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
