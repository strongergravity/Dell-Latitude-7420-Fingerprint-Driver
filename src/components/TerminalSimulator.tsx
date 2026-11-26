import { Play, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import type { DriverConfig } from '../data/driverBuilder';

type ScenarioId = 'nominal' | 'missing-libssl' | 'bios-disabled' | 'post-suspend';

interface TerminalSimulatorProps {
  config: DriverConfig;
}

interface CommandStep {
  id: string;
  label: string;
  command: string;
  getOutput: (scenario: ScenarioId, config: DriverConfig) => string;
}

const SCENARIOS: { id: ScenarioId; label: string }[] = [
  { id: 'nominal', label: 'Nominal Install' },
  { id: 'missing-libssl', label: 'Missing libssl1.1' },
  { id: 'bios-disabled', label: 'BIOS Sensor Off' },
  { id: 'post-suspend', label: 'Suspend Wake Lock' },
];

const STEPS: CommandStep[] = [
  {
    id: 'lsusb',
    label: '1. Hardware Probe',
    command: 'lsusb -d 0a5c: && cat /sys/class/dmi/id/board_name',
    getOutput: (scenario, config) => {
      const pid = config.usbId === 'auto' ? '5843' : config.usbId.split(':')[1];
      if (scenario === 'bios-disabled') {
        return `0A36\n(No Broadcom 0a5c:584x device returned on USB bus)\n\nDiagnosis: Fingerprint Reader or Dell ControlVault is disabled in BIOS.\nAction: Enter BIOS Setup (F2) -> Security -> Enable Fingerprint Reader & ControlVault.`;
      }
      return `Bus 003 Device 004: ID 0a5c:${pid} Broadcom Corp. 58200\n0A36`;
    },
  },
  {
    id: 'install',
    label: '2. Run Installer',
    command: 'sudo ./install-latitude-7420-fp.sh',
    getOutput: (scenario, config) => {
      const pid = config.usbId === 'auto' ? '0a5c:5843' : config.usbId;
      const pkgVer =
        config.driverBranch === '5.12.018-lts'
          ? '5.12.018-0ubuntu1~22.04.01'
          : '5.15.285-5.15.010.0-0ubuntu2~22.04.1~oem1';
      if (scenario === 'missing-libssl') {
        return `==> Checking hardware DMI & Linux Mint 22.3 compatibility...\n    System: Latitude 7420 (Board SKU: 0A36)\n    OS: Linux Mint 22.3\n==> Resolving libssl1.1 dependency for Ubuntu 24.04 / Linux Mint 22.3...\n    Installing libssl1.1_1.1.1f-1ubuntu2.24_amd64.deb ... done\n==> Installing libfprint-2-tod1-broadcom (${pkgVer})...\n    Setting up libfprint-2-tod1-broadcom ... done\n    Fixed missing libcrypto.so.1.1 symbol linkage for Mint 22.3.\n==> Restarting fprintd daemon ... done`;
      }
      if (scenario === 'bios-disabled') {
        return `==> Checking hardware DMI & Linux Mint 22.3 compatibility...\n    System: Latitude 7420 (Board SKU: 0A36)\n==> Probing USB bus for Broadcom ControlVault 3 (${pid})...\nWarning: ControlVault 3 sensor not visible on USB bus.\n    Verify BIOS -> Security -> Fingerprint Reader & ControlVault are Enabled.`;
      }
      return `==> Checking hardware DMI & Linux Mint 22.3 compatibility...\n    System: Latitude 7420 (Board SKU: 0A36)\n    OS: Linux Mint 22.3\n==> Probing USB bus for Broadcom ControlVault 3 (${pid})...\n    Detected: Bus 003 Device 004: ID ${pid} Broadcom Corp. 58200\n==> Installing base fprintd, libfprint-2-tod1${config.installFingwit ? ', fingwit' : ''} ... done\n==> Installing libfprint-2-tod1-broadcom (${pkgVer}) ... done\n${config.pinPackage ? '==> Holding libfprint-2-tod1-broadcom via apt-mark hold\n' : ''}${config.disableAutosuspend ? '==> Installed /etc/udev/rules.d/99-dell-0a36-cv3.rules\n' : ''}${config.enableResumeHook ? '==> Installed /lib/systemd/system-sleep/fprintd-cv3-resume\n' : ''}==> Built /usr/local/bin/cv3_0a36_probe\n==> Enabled PAM fingerprint authentication via pam-auth-update\n\nInstallation complete for Dell Latitude 7420 (0A36).`;
    },
  },
  {
    id: 'probe',
    label: '3. C USB & ABI Check',
    command: 'sudo cv3_0a36_probe',
    getOutput: (scenario, config) => {
      const pid = config.usbId === 'auto' ? '5843' : config.usbId.split(':')[1];
      if (scenario === 'bios-disabled') {
        return `=== Dell Latitude 7420 (0A36) Fingerprint Hardware Probe ===\nDMI Product : Latitude 7420\nDMI Board   : 0A36\nBIOS Version: 1.38.0\n\n[WARN] Broadcom ControlVault 3 (0a5c:5842/5843/5844) not detected on USB bus.\n       Check BIOS -> Security -> Fingerprint Reader & Dell ControlVault.`;
      }
      if (scenario === 'post-suspend') {
        return `=== Dell Latitude 7420 (0A36) Fingerprint Hardware Probe ===\n[OK]   Broadcom ControlVault 3 detected at Bus 003 Device 004 (ID 0a5c:${pid})\n    USB Configuration: bNumInterfaces=2, bMaxPower=100mA\n      Interface #0 (alt 0): Class=0x0b [CCID SmartCard]\n      Interface #1 (alt 0): Class=0xff [Vendor-Specific (CV3 Fingerprint)]\n\nNote: If fprintd stopped responding after lid close, run:\n  sudo systemctl restart fprintd\n${config.enableResumeHook ? 'Active mitigation: /lib/systemd/system-sleep/fprintd-cv3-resume is installed.' : 'Recommended: Enable the systemd-sleep resume hook in Config.'}`;
      }
      return `=== Dell Latitude 7420 (0A36) Fingerprint Hardware Probe ===\nDMI Product : Latitude 7420\nDMI Board   : 0A36\nBIOS Version: 1.38.0\n\n[OK]   Broadcom ControlVault 3 detected at Bus 003 Device 004 (ID 0a5c:${pid})\n    USB Configuration: bNumInterfaces=2, bMaxPower=100mA\n      Interface #0 (alt 0): Class=0x0b [CCID SmartCard], SubClass=0x00, Endpoints=3\n      Interface #1 (alt 0): Class=0xff [Vendor-Specific (CV3 Fingerprint)], SubClass=0x00, Endpoints=2\n        EP 0x81 (IN ) MaxPacket=64\n        EP 0x02 (OUT) MaxPacket=64\n    iProduct: 58200 | bcdDevice: 01.02 | Serial: 0123456789ABCD\n\n=== TOD-1 Shared Library Verification ===\n[OK]   TOD plugin binary found: /usr/lib/x86_64-linux-gnu/libfprint-2/tod-1/libfprint-2-tod1-broadcom.so\n[OK]   TOD plugin dynamic dependencies resolved cleanly (dlopen succeeded)`;
    },
  },
  {
    id: 'enroll',
    label: '4. Enroll & Verify',
    command: 'fprintd-enroll -f right-index-finger && fprintd-verify',
    getOutput: (scenario) => {
      if (scenario === 'bios-disabled') {
        return `Impossible to enroll: GDBus.Error:net.reactivated.Fprint.Error.NoSuchDevice: No devices available`;
      }
      if (scenario === 'post-suspend') {
        return `Using device /net/reactivated/Fprint/Device/0\nEnrolling right-index-finger...\nTimeout waiting for ControlVault 3 wake.\nRun: sudo systemctl restart fprintd && fprintd-enroll -f right-index-finger`;
      }
      return `Using device /net/reactivated/Fprint/Device/0\nEnrolling right-index-finger finger.\nEnroll result: enroll-stage-passed\nEnroll result: enroll-stage-passed\nEnroll result: enroll-stage-passed\nEnroll result: enroll-stage-passed\nEnroll result: enroll-completed\n\nUsing device /net/reactivated/Fprint/Device/0\nListing enrolled fingers:\n - #0: right-index-finger\nVerify started!\nVerifying: right-index-finger\nVerify result: verify-match (done)`;
    },
  },
];

export function TerminalSimulator({ config }: TerminalSimulatorProps) {
  const [scenario, setScenario] = useState<ScenarioId>('nominal');
  const [activeStepId, setActiveStepId] = useState<string>('probe');

  const activeStep = STEPS.find((s) => s.id === activeStepId) || STEPS[0];
  const output = activeStep.getOutput(scenario, config);

  return (
    <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 bg-slate-50 border-b border-slate-200">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Command & Diagnostics Preview
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Inspect expected terminal output on Linux Mint 22.3 across hardware states.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-md">
          {SCENARIOS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setScenario(item.id)}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 ${
                scenario === item.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 px-5 py-3 bg-white border-b border-slate-200">
        {STEPS.map((step) => (
          <button
            key={step.id}
            type="button"
            onClick={() => setActiveStepId(step.id)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 ${
              activeStepId === step.id
                ? 'bg-emerald-700 text-white border-emerald-700'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            <Play className="w-3 h-3" aria-hidden="true" />
            <span>{step.label}</span>
          </button>
        ))}

        {scenario !== 'nominal' && (
          <button
            type="button"
            onClick={() => setScenario('nominal')}
            className="ml-auto inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            <span>Reset to Nominal</span>
          </button>
        )}
      </div>

      <div className="bg-slate-950 text-slate-100 p-5 font-mono text-[12.5px] leading-6 overflow-x-auto">
        <div className="text-emerald-400 mb-3 select-all">
          <span className="text-slate-500 select-none">mint@latitude-7420:~$ </span>
          {activeStep.command}
        </div>
        <pre className="whitespace-pre-wrap text-slate-200 font-mono">{output}</pre>
      </div>
    </div>
  );
}
