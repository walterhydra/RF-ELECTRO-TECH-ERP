'use client';

import React, { useEffect } from 'react';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Critical global error boundary:', error);
  }, [error]);

  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-100 flex items-center justify-center p-6 font-sans text-slate-900">
        <div className="bg-white border border-rose-200 rounded-2xl p-8 max-w-md w-full shadow-lg text-center space-y-4">
          <h2 className="text-lg font-bold text-slate-900">R.F. ELECTROTECH ERP — Application Error</h2>
          <p className="text-xs text-slate-600">
            A critical interface error occurred. Please reload or retry below.
          </p>
          {error?.digest && (
            <p className="text-[11px] font-mono text-slate-400">Ref: {error.digest}</p>
          )}
          <div className="flex items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => reset()}
              className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 rounded-xl text-xs font-bold"
            >
              Reload Page
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
