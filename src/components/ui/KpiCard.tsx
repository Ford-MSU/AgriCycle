import React from 'react';
import { cn } from '../../utils/cn';
import { Card, CardContent } from './Card';

interface KpiCardProps {
  label: string;
  value: string | number;
  unit?: string;
  helperText?: string;
  icon?: React.ReactNode;
  tone?: 'default' | 'green' | 'amber' | 'neutral';
  className?: string;
}

export const KpiCard: React.FC<KpiCardProps> = ({
  label,
  value,
  unit,
  helperText,
  icon,
  tone = 'default',
  className,
}) => {
  const iconStyles = {
    default: 'bg-[#EAF4EC] text-[#006B45]',
    green: 'bg-[#EAF4EC] text-[#006B45]',
    amber: 'bg-[#FFF7E2] text-[#9C6E00]',
    neutral: 'bg-[#F7FAF7] text-[#64756A] border border-[#E2EAE3]',
  }[tone];

  const borderStyles =
    tone === 'green' ? 'border-[#C3DFC8]' : 'border-[#E2EAE3]';

  return (
    <Card className={cn(borderStyles, 'bg-white', className)}>
      <CardContent className="p-5 flex items-start gap-4">
        {icon && (
          <div
            className={cn(
              'w-11 h-11 rounded-xl flex items-center justify-center shrink-0',
              iconStyles
            )}
          >
            {icon}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-[#64756A] uppercase tracking-wider truncate">
            {label}
          </p>
          <p className="text-2xl font-bold text-[#1E3328] mt-1 tabular-nums leading-tight">
            {value}
            {unit && (
              <span className="ml-1.5 text-sm font-semibold text-[#64756A]">
                {unit}
              </span>
            )}
          </p>
          {helperText && (
            <p className="text-xs text-[#64756A] mt-1 leading-snug">{helperText}</p>
          )}
        </div>
      </CardContent>
    </Card>
  );
};
