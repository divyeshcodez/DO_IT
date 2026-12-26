import { useEffect, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';
import { RefreshCw, X } from 'lucide-react';
import { Button } from '../ui/Button';

/**
 * Registers the DOIT Service Worker explicitly via vite-plugin-pwa
 * and surfaces a clean non-intrusive update banner when a new version is ready.
 */
export function UpdateToast() {
  const [needRefresh, setNeedRefresh] = useState(false);
  const [offlineReady, setOfflineReady] = useState(false);
  const [updateFn, setUpdateFn] = useState<((reloadPage?: boolean) => Promise<void>) | null>(null);

  useEffect(() => {
    const updateSW = registerSW({
      onNeedRefresh() {
        setNeedRefresh(true);
      },
      onOfflineReady() {
        setOfflineReady(true);
        window.setTimeout(() => setOfflineReady(false), 3500);
      },
    });
    setUpdateFn(() => updateSW);
  }, []);

  if (!needRefresh && !offlineReady) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 lg:bottom-6 right-4 z-50 w-[calc(100vw-2rem)] max-w-xs rounded-2xl bg-[#18181B] border border-[#C8FF3E]/30 p-3.5 shadow-2xl animate-fade-in"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[#F4F4F5]">
            {needRefresh ? 'Update available' : 'Ready for offline use'}
          </p>
          <p className="mt-0.5 text-[11px] text-[#A1A1AA]">
            {needRefresh
              ? 'A newer version of DOIT is ready.'
              : 'App shell cached on this device.'}
          </p>
        </div>
        <button
          type="button"
          aria-label="Dismiss notice"
          onClick={() => {
            setNeedRefresh(false);
            setOfflineReady(false);
          }}
          className="p-1 text-[#71717A] hover:text-[#F4F4F5] cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {needRefresh && updateFn && (
        <Button
          variant="primary"
          size="sm"
          className="w-full mt-3"
          onClick={() => void updateFn(true)}
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Reload to update
        </Button>
      )}
    </div>
  );
}
