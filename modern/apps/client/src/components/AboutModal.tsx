import { useEffect, useRef } from 'react';
import { Info, X } from 'lucide-react';

interface AboutModalProps {
  open: boolean;
  onClose: () => void;
}

export function AboutModal({ open, onClose }: AboutModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const buildDate = new Date(__BUILD_DATE__).toLocaleString();

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      className="m-auto w-full max-w-md rounded-2xl border border-cyan-500/30 bg-slate-900 p-0 text-slate-100 shadow-2xl shadow-cyan-950/50"
    >
      <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
        <div className="flex items-center gap-2 text-cyan-300">
          <Info className="h-5 w-5" />
          <h2 className="text-base font-semibold tracking-wide">About OGameX Command</h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="space-y-4 px-5 py-5 text-sm">
        <p className="text-slate-300">
          Modernized real-time space empire strategy web app built with TypeScript, React, Fastify,
          WebSockets, SQLite, and autonomous AI empires — running natively on DevBox 3.
        </p>

        <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 text-xs">
          <div>
            <div className="text-slate-500">Version</div>
            <div className="mt-0.5 font-mono font-semibold text-cyan-300">v{__APP_VERSION__}</div>
          </div>
          <div>
            <div className="text-slate-500">Build Date</div>
            <div className="mt-0.5 font-mono text-slate-200">{buildDate}</div>
          </div>
          <div className="col-span-2 border-t border-slate-800 pt-2.5">
            <div className="text-slate-500">HomeLab Edition</div>
            <div className="mt-0.5 font-semibold tracking-wide text-amber-300">
              A LIam&apos;s HomeLab App
            </div>
          </div>
        </div>
      </div>

      <div className="flex justify-end border-t border-slate-800 px-5 py-3">
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg bg-cyan-500/20 px-4 py-1.5 text-xs font-medium text-cyan-200 ring-1 ring-cyan-500/40 hover:bg-cyan-500/30"
        >
          Close
        </button>
      </div>
    </dialog>
  );
}
