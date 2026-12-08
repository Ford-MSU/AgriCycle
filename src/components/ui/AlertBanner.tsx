import React from 'react';
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import { cn } from '../../utils/cn';

interface AlertBannerProps {
  variant?: 'info' | 'success' | 'warning' | 'error';
  title?: string;
  children: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}

export const AlertBanner: React.FC<AlertBannerProps> = ({
  variant = 'info',
  title,
  children,
  action,
  className,
}) => {
  const styles = {
    info: 'bg-[#EAF4EC]/60 border-[#C3DFC8] text-[#1E3328]',
    success: 'bg-[#EAF5EF] border-[#C3DFC8] text-[#146B4A]',
    warning: 'bg-[#FFF7E2] border-[#F5DA8A] text-[#8F6500]',
    error: 'bg-red-50 border-red-200 text-red-700',
  }[variant];

  const Icon = {
    info: Info,
    success: CheckCircle2,
    warning: AlertTriangle,
    error: XCircle,
  }[variant];

  const iconColor = {
    info: 'text-[#006B45]',
    success: 'text-[#146B4A]',
    warning: 'text-[#9C6E00]',
    error: 'text-red-600',
  }[variant];

  return (
    <div
      role={variant === 'error' ? 'alert' : 'status'}
      className={cn(
        'border rounded-xl p-4 flex items-start justify-between gap-3 text-sm',
        styles,
        className
      )}
    >
      <div className="flex items-start gap-3 min-w-0">
        <Icon size={18} className={cn('shrink-0 mt-0.5', iconColor)} />
        <div className="min-w-0 space-y-0.5">
          {title && <p className="font-semibold text-sm">{title}</p>}
          <div className="text-xs sm:text-sm leading-relaxed">{children}</div>
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
};
