import { Check, Copy, Download } from 'lucide-react';
import { useState } from 'react';
import type { GeneratedFile } from '../data/driverBuilder';
import { downloadTextFile } from '../utils/tarGz';

interface CodeViewerProps {
  file: GeneratedFile;
}

export function CodeViewer({ file }: CodeViewerProps) {
  const [copied, setCopied] = useState(false);

  const lines = file.content.split('\n');
  const byteSize = new TextEncoder().encode(file.content).length;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(file.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback for restricted clipboard contexts
      const textarea = document.createElement('textarea');
      textarea.value = file.content;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      textarea.remove();
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  const handleDownload = () => {
    const baseName = file.path.split('/').pop() || file.path;
    downloadTextFile(baseName, file.content);
  };

  return (
    <div className="flex flex-col bg-white border border-slate-200 rounded-lg overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 bg-slate-50 border-b border-slate-200">
        <div className="min-w-0">
          <div className="font-mono text-sm font-medium text-slate-900 truncate">
            {file.path}
          </div>
          <div className="flex flex-wrap items-center gap-2 mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
            <span>chmod {file.mode}</span>
            <span aria-hidden="true">·</span>
            <span>{lines.length} lines</span>
            <span aria-hidden="true">·</span>
            <span>{(byteSize / 1024).toFixed(1)} KB</span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 hover:text-slate-900 transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                <span>Copy</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-900 bg-white border border-slate-300 rounded-md hover:bg-slate-100 transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
          >
            <Download className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
            <span>Save File</span>
          </button>
        </div>
      </div>

      <div className="px-5 py-2.5 text-xs text-slate-600 bg-white border-b border-slate-100">
        {file.summary}
      </div>

      <div className="bg-slate-950 text-slate-100 overflow-x-auto max-h-[540px] overflow-y-auto">
        <table className="w-full border-collapse font-mono text-[12.5px] leading-6">
          <tbody>
            {lines.map((line, index) => (
              <tr key={index} className="hover:bg-slate-900/70">
                <td className="select-none text-right pr-4 pl-4 text-slate-500 tabular-nums w-12 align-top">
                  {index + 1}
                </td>
                <td className="pr-5 whitespace-pre text-slate-100 align-top">
                  {line || ' '}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
