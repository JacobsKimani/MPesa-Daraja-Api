import { X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore.ts';

export function PayloadDrawer() {
  const inspector = useAppStore((s) => s.inspector);
  const closeInspector = useAppStore((s) => s.closeInspector);

  if (!inspector) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/50 backdrop-blur-[1px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={inspector.title}
        className="w-full max-w-xl h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 flex flex-col"
      >
        <div className="flex items-start justify-between gap-4 px-6 py-5 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">{inspector.title}</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-mono">{inspector.subtitle}</p>
          </div>
          <button
            type="button"
            onClick={closeInspector}
            aria-label="Close payload inspector"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {inspector.requestPayload !== undefined && (
            <div>
              <h3 className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
                Outbound Daraja Request Payload
              </h3>
              <pre className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200 overflow-x-auto tabular-mono leading-relaxed">
                {JSON.stringify(inspector.requestPayload, null, 2)}
              </pre>
            </div>
          )}

          {inspector.responsePayload !== undefined && (
            <div>
              <h3 className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
                Safaricom Response & Callback Payload
              </h3>
              <pre className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200 overflow-x-auto tabular-mono leading-relaxed">
                {JSON.stringify(inspector.responsePayload, null, 2)}
              </pre>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
