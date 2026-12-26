export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="inline-flex items-center gap-2 select-none">
      <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#18181B] border border-white/10">
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" aria-hidden="true">
          <rect x="4" y="5" width="2.5" height="14" rx="1.25" fill="#F4F4F5" />
          <path d="M9.5 5.5L19.5 12L9.5 18.5V5.5Z" fill="#C8FF3E" />
        </svg>
      </div>
      {!compact && (
        <span className="text-[15px] font-bold tracking-[0.06em] text-[#F4F4F5]">
          DOIT
        </span>
      )}
    </div>
  );
}
