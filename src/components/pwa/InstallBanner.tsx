import { Download, Share, X } from 'lucide-react';
import { Button } from '../ui/Button';

interface InstallBannerProps {
  canPromptInstall: boolean;
  isIos: boolean;
  isInstalled: boolean;
  onInstall: () => void;
  onDismiss: () => void;
}

export function InstallBanner({
  canPromptInstall,
  isIos,
  isInstalled,
  onInstall,
  onDismiss,
}: InstallBannerProps) {
  if (isInstalled || (!canPromptInstall && !isIos)) return null;

  return (
    <div className="mb-5 rounded-2xl bg-[#18181B] border border-[#C8FF3E]/25 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-xs font-semibold text-[#F4F4F5]">Install DOIT on this device</p>
        <p className="text-[11px] text-[#A1A1AA] mt-0.5">
          {isIos
            ? 'On iPhone/iPad: tap Share, then "Add to Home Screen" for full-screen mode and Web Push.'
            : 'Use DOIT like a native app with offline access and background push reminders.'}
        </p>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {canPromptInstall ? (
          <Button variant="primary" size="sm" onClick={onInstall}>
            <Download className="h-3.5 w-3.5" />
            Install DOIT
          </Button>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-[11px] text-[#C8FF3E] px-2.5 py-1 rounded-lg bg-[#C8FF3E]/10">
            <Share className="h-3 w-3" />
            Add to Home Screen
          </span>
        )}
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss install banner"
          className="p-1.5 text-[#71717A] hover:text-[#F4F4F5] cursor-pointer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
