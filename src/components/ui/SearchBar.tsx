import React from 'react';
import { Search, X } from 'lucide-react';
import { cn } from '../../utils/cn';

interface SearchBarProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
}

export const SearchBar: React.FC<SearchBarProps> = ({
  value,
  onChange,
  placeholder = 'Search...',
  ariaLabel = 'Search',
  className,
}) => {
  return (
    <div className={cn('relative flex items-center w-full', className)}>
      <Search
        size={16}
        className="absolute left-3 text-[#64756A] pointer-events-none shrink-0"
      />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className="w-full h-10 pl-9 pr-9 rounded-lg border border-[#E2EAE3] bg-white text-sm text-[#1E3328] placeholder:text-[#64756A]/70 focus:outline-none focus:ring-2 focus:ring-[#006B45] focus:border-transparent transition-shadow"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          aria-label="Clear search"
          className="absolute right-2.5 p-1 rounded-md text-[#64756A] hover:text-[#1E3328] hover:bg-[#EAF4EC] cursor-pointer"
        >
          <X size={14} />
        </button>
      )}
    </div>
  );
};
