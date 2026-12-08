import React from 'react';
import { cn } from '../../utils/cn';

interface LoadingStateProps {
  label?: string;
  fullScreen?: boolean;
  className?: string;
}

export const LoadingState: React.FC<LoadingStateProps> = ({
  label = 'Loading information...',
  fullScreen = false,
  className,
}) => {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-3 text-[#64756A]',
        fullScreen ? 'min-h-screen bg-[#F7FAF7]' : 'py-12 px-4',
        className
      )}
      role="status"
      aria-live="polite"
    >
      <div className="animate-spin rounded-full h-7 w-7 border-2 border-[#E2EAE3] border-t-[#006B45]" />
      <p className="text-sm font-medium text-[#64756A]">{label}</p>
    </div>
  );
};
