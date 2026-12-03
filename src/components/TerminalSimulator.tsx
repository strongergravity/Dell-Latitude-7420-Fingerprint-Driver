import { Play, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { KIT_VERSION, type DriverConfig } from '../data/driverBuilder';

type ScenarioId = 'nominal' | 'wake-race' | 'switch-user-stall' | 'bios-disabled';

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
  { id: 'nominal', label: `Nominal v${KIT_VERSION}` },
  { id: 'wake-race', label: 'Wake Prompt Vanish' },
  { id: 'switch-user-stall', label: 'Switch-User Delay' },
  { id: 'bios-disabled', label: 'BIOS Sensor Off' },
];

const STEPS: CommandStep[] = [
  {
    id: 'install',
    label: `1. Run v${KIT_VERSION} Installer`,
    command: 'sudo ./install-latitude-7420-fp.sh',
    getOutput: (scenario, config) => {
      const pid = config.usbId === 'auto' ? '0a5c:5843' : config.usbId;
      if (scenario === 'bios-disabled') {
        return `==> Checking hardware DMI & Linux Mint 22.3 compatibility...\n    System: Latitude 7420 (Board SKU: 0A36)\nWarning: ControlVault 3 (${pid}) not visible on USB bus.\n    Verify BIOS -> Security -> Fingerprint Reader & ControlVault are Enabled.`;
      }
      return `==> Checking hardware DMI & Linux Mint 22.3 compatibility...\n    System: Latitude 7420 (Board SKU: 0A36)\n    OS: Linux Mint 22.3\n==> Probing USB bus for Broadcom ControlVault 3 (${pid})...\n    Detected: Bus 003 Device 004: ID ${pid} Broadcom Corp. 58200\n==> Installing base fprintd, libpam-fprintd, and TOD framework ... done\n==> Installing libfprint-2-tod1-broadcom (${config.driverBranch}) ... done\n${config.disableAutosuspend ? '==> Installed /etc/udev/rules.d/99-dell-0a36-cv3.rules (autosuspend=-1)\n' : ''}${config.enableResumeHook ? '==> Installed pre/post sleep hook /lib/systemd/system-sleep/fprintd-cv3-resume\n' : ''}${config.systemdDropIn ? '==> Installed /etc/systemd/system/fprintd.service.d/cv3-stability.conf\n' : ''}==> Installed pre-compiled /usr/local/bin/cv3_0a36_probe\n==> Resolving Mint Fingwit vs fprintd PAM conflict (max-tries=${config.maxTries}, timeout=${config.fprintTimeout}) ... done\n${config.dedicatedScreensaverPam ? '==> Installed dedicated /etc/pam.d/cinnamon-screensaver (pam_fingwit race bypassed)\n' : ''}==> Configured /etc/pam.d/lightdm (${config.lightdmMode} mode)\n==> Set Cinnamon lock-delay=0\n\nInstallation complete for Dell Latitude 7420 (0A36) [v${KIT_VERSION}].`;
    },
  },
  {
    id: 'probe',
    label: '2. Run Compiled C Probe',
    command: 'sudo cv3_0a36_probe',
    getOutput: (scenario) => {
      if (scenario === 'bios-disabled') {
        return `=== Dell Latitude 7420 (0A36) Fingerprint Hardware Probe v${KIT_VERSION} ===\nDMI Product : Latitude 7420\nDMI Board   : 0A36\n\n[WARN] Broadcom ControlVault 3 (0a5c:5842/5843/5844) not detected on USB bus.`;
      }
      return `=== Dell Latitude 7420 (0A36) Fingerprint Hardware Probe v${KIT_VERSION} ===\nDMI Product : Latitude 7420\nDMI Board   : 0A36\nBIOS Version: 1.38.0\n\n[OK]   Broadcom ControlVault 3 detected (0a5c:5843)\n    Sysfs Node  : 3-4 (Bus 003 Device 004)\n    Product     : 58200 | bcdDevice: 01.02 | Serial: 0123456789ABCD\n    Interfaces  : 2 | MaxPower: 100mA\n    Power Mgmt  : control=on, autosuspend=-1 [OK]\n      Interface 3-4:1.0    Class=0x0b [CCID SmartCard] SubClass=0x00 Endpoints=3\n      Interface 3-4:1.1    Class=0xff [Vendor-Specific (CV3 Fingerprint)] SubClass=0x00 Endpoints=2\n\n=== TOD-1 Shared Library Verification ===\n[OK]   TOD plugin binary found: /usr/lib/x86_64-linux-gnu/libfprint-2/tod-1/libfprint-2-tod1-broadcom.so\n[OK]   TOD plugin dynamic dependencies resolved cleanly (dlopen succeeded)\n\n=== Mint 22.3 Wake & Lock-Screen Stability Checks ===\n[ OK ] udev autosuspend rule (/etc/udev/rules.d/99-dell-0a36-cv3.rules)\n[ OK ] systemd sleep hook    (/lib/systemd/system-sleep/fprintd-cv3-resume)\n[ OK ] systemd fprintd conf  (/etc/systemd/system/fprintd.service.d/cv3-stability.conf)\n[ OK ] cinnamon-screensaver  (/etc/pam.d/cinnamon-screensaver)\n[ OK ] lightdm PAM config    (/etc/pam.d/lightdm)\n[ OK ] common-auth uses tuned pam_fprintd without Fingwit PAM conflict`;
    },
  },
  {
    id: 'wake-check',
    label: '3. Wake & PAM Diagnosis',
    command: 'journalctl -b -u fprintd --since "5 min ago" | tail -n 12',
    getOutput: (scenario, config) => {
      if (scenario === 'wake-race') {
        return `[ROOT CAUSE - Symptom A: Prompt disappears in 1-3 seconds on wake]\n1. Old post-resume hook ran "systemctl try-restart fprintd" 1s AFTER wake,\n   killing fprintd mid-flight while cinnamon-screensaver already held a Claim().\n2. Default Ubuntu pam_fprintd max_tries=1 / timeout=10 aborted on cold USB wake.\n\n[FIXED IN v${KIT_VERSION}]\n- systemd-sleep now stops fprintd in pre) BEFORE suspend, waits for 0a5c:5843\n  USB re-enumeration in post), and starts cleanly before unlock begins.\n- PAM tuned to max-tries=${config.maxTries} timeout=${config.fprintTimeout}.`;
      }
      if (scenario === 'switch-user-stall') {
        return `[ROOT CAUSE - Symptom B: Switch User screen + password box wait]\n1. cinnamon-screensaver hit pam_fingwit "Device was already claimed" crash\n   on wake and dropped into the fallback "Switch User" screen.\n2. slick-greeter / LightDM runs @include common-auth synchronously, hiding\n   the password box until pam_fprintd times out (10-30s).\n\n[FIXED IN v${KIT_VERSION}]\n- Dedicated /etc/pam.d/cinnamon-screensaver stops the screensaver crash.\n- /etc/pam.d/lightdm (${config.lightdmMode}) prevents blocking greeter stalls.`;
      }
      return `systemd[1]: Stopping fprintd.service - Fingerprint Authentication Daemon...\nsystemd[1]: fprintd.service: Deactivated successfully. (pre-suspend clean release)\nkernel: usb 3-4: reset full-speed USB device number 4 using xhci_hcd\nsystemd[1]: Starting fprintd.service - Fingerprint Authentication Daemon...\nsystemd[1]: Started fprintd.service - Fingerprint Authentication Daemon.\nfprintd[4120]: Broadcom CV3 0a5c:5843 ready for VerifyStart (timeout=${config.fprintTimeout}s, tries=${config.maxTries})`;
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
      return `Using device /net/reactivated/Fprint/Device/0\nEnrolling right-index-finger finger.\nEnroll result: enroll-stage-passed\nEnroll result: enroll-stage-passed\nEnroll result: enroll-stage-passed\nEnroll result: enroll-completed\n\nVerify started!\nVerifying: right-index-finger\nVerify result: verify-match (done)`;
    },
  },
];

export function TerminalSimulator({ config }: TerminalSimulatorProps) {
  const [scenario, setScenario] = useState<ScenarioId>('nominal');
  const [activeStepId, setActiveStepId] = useState<string>('wake-check');

  const activeStep = STEPS.find((s) => s.id === activeStepId) || STEPS[0];
  const output = activeStep.getOutput(scenario, config);

  return (
    <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 bg-slate-50 border-b border-slate-200">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Wake-Cycle Diagnosis &amp; Probe Preview
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Inspect how v{KIT_VERSION} eliminates wake-prompt dropouts and Switch-User password box stalls.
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
