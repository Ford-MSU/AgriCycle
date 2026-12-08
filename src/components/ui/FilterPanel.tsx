import React from 'react';
import { Filter, RotateCcw } from 'lucide-react';
import { cn } from '../../utils/cn';

interface FilterPanelProps {
  title?: string;
  onReset?: () => void;
  hasActiveFilters?: boolean;
  children: React.ReactNode;
  className?: string;
}

export const FilterPanel: React.FC<FilterPanelProps> = ({
  title = 'Filters',
  onReset,
  hasActiveFilters = false,
  children,
  className,
}) => {
  return (
    <div
      className={cn(
        'bg-white border border-[#E2EAE3] rounded-xl p-4 sm:p-5 space-y-4',
        className
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#64756A]">
          <Filter size={14} className="text-[#006B45]" />
          <span>{title}</span>
        </div>
        {onReset && hasActiveFilters && (
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#006B45] hover:underline cursor-pointer"
          >
            <RotateCcw size={12} />
            <span>Reset filters</span>
          </button>
        )}
      </div>
      <div>{children}</div>
    </div>
  );
};
