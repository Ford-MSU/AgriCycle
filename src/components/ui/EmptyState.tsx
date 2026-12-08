import React from 'react';
import { cn } from '../../utils/cn';

interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  action,
  className,
}) => {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center text-center py-10 px-6 bg-white border border-[#E2EAE3] rounded-xl',
        className
      )}
    >
      {icon && (
        <div className="w-11 h-11 rounded-xl bg-[#EAF4EC] text-[#006B45] flex items-center justify-center mb-3">
          {icon}
        </div>
      )}
      <p className="text-sm font-semibold text-[#1E3328]">{title}</p>
      {description && (
        <p className="text-xs sm:text-sm text-[#64756A] mt-1 max-w-md leading-relaxed">
          {description}
        </p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
};
