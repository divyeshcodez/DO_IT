import type { ButtonHTMLAttributes, ReactNode } from 'react';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  children: ReactNode;
}

const VARIANT_CLASSES: Record<NonNullable<ButtonProps['variant']>, string> = {
  primary:
    'bg-[#C8FF3E] text-[#09090B] font-semibold hover:bg-[#D4FF66] active:scale-[0.98] disabled:bg-[#C8FF3E]/40 disabled:text-[#09090B]/60',
  secondary:
    'bg-[#1F1F23] text-[#F4F4F5] border border-white/10 hover:bg-[#27272A] hover:border-white/16 active:scale-[0.98] disabled:opacity-50',
  ghost:
    'bg-transparent text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-white/[0.06] active:scale-[0.98] disabled:opacity-40',
  danger:
    'bg-red-500/10 text-red-400 border border-red-500/20 hover:bg-red-500/18 active:scale-[0.98] disabled:opacity-40',
};

const SIZE_CLASSES: Record<NonNullable<ButtonProps['size']>, string> = {
  sm: 'h-8 px-3 text-xs rounded-lg gap-1.5',
  md: 'h-10 px-4 text-sm rounded-xl gap-2',
  lg: 'h-12 px-6 text-sm rounded-xl gap-2.5',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  className = '',
  type = 'button',
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center whitespace-nowrap transition-all duration-150 cursor-pointer disabled:cursor-not-allowed select-none ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
