import React from 'react';
import { cn } from '../../utils/cn';
import {
  AvailabilityStatus,
  InquiryStatus,
  RecordCurrency,
  RecordStatus,
  ValidationStatus,
} from '../../types';

export type AnyStatusBadgeValue =
  | RecordStatus
  | ValidationStatus
  | AvailabilityStatus
  | RecordCurrency
  | InquiryStatus
  | string;

interface StatusBadgeProps {
  status: AnyStatusBadgeValue;
  className?: string;
}

const getStatusAppearance = (rawStatus: string): { styles: string; label: string } => {
  const normalized = rawStatus.trim();
  const upper = normalized.toUpperCase();

  // 1. Validation Statuses (Prompt 1F exact semantics)
  if (upper === 'VALIDATED' || normalized === 'Validated') {
    return {
      styles: 'bg-[#EAF5EF] text-[#146B4A] border-[#C3DFC8]',
      label: 'Validated',
    };
  }
  if (upper === 'SUBMITTED' || normalized === 'Pending Validation') {
    return {
      styles: 'bg-amber-50 text-amber-800 border-amber-200',
      label: 'Pending Validation',
    };
  }
  if (upper === 'UNDER_REVIEW' || normalized === 'Under Review') {
    return {
      styles: 'bg-sky-50 text-sky-800 border-sky-200',
      label: 'Under Review',
    };
  }
  if (upper === 'RETURNED' || normalized === 'Returned for Correction' || normalized === 'Returned') {
    return {
      styles: 'bg-orange-50 text-orange-800 border-orange-200',
      label: normalized === 'Returned' ? 'Returned' : 'Returned for Correction',
    };
  }
  if (upper === 'REJECTED' || upper === 'UNSUITABLE' || normalized === 'Rejected') {
    return {
      styles: 'bg-red-50 text-red-700 border-red-200',
      label: upper === 'UNSUITABLE' ? 'Unsuitable' : 'Rejected',
    };
  }
  if (upper === 'DRAFT' || normalized === 'Draft') {
    return {
      styles: 'bg-[#F7F9F7] text-[#647067] border-[#E4E9E5]',
      label: 'Draft',
    };
  }

  // 2. Record Currency (Stale / Expired = muted red)
  if (upper === 'STALE' || normalized === 'Stale') {
    return {
      styles: 'bg-rose-50 text-rose-800 border-rose-200',
      label: 'Stale',
    };
  }
  if (upper === 'EXPIRED' || normalized === 'Expired') {
    return {
      styles: 'bg-rose-50 text-rose-800 border-rose-200',
      label: 'Expired',
    };
  }
  if (normalized === 'Requires Update' || upper === 'NEEDS_UPDATE') {
    return {
      styles: 'bg-amber-50 text-amber-800 border-amber-200',
      label: 'Requires Update',
    };
  }
  if (normalized === 'Current') {
    return {
      styles: 'bg-[#EAF5EF] text-[#146B4A] border-[#C3DFC8]',
      label: 'Current',
    };
  }

  // 3. Availability Status
  if (normalized === 'Available') {
    return {
      styles: 'bg-[#EAF5EF] text-[#146B4A] border-[#C3DFC8]',
      label: 'Available',
    };
  }
  if (normalized === 'Partly Available') {
    return {
      styles: 'bg-sky-50 text-sky-800 border-sky-200',
      label: 'Partly Available',
    };
  }
  if (upper === 'UNAVAILABLE' || normalized === 'Unavailable' || upper === 'NO_LONGER_AVAILABLE') {
    return {
      styles: 'bg-gray-100 text-gray-600 border-gray-300',
      label: 'Unavailable',
    };
  }
  if (normalized === 'Not Established') {
    return {
      styles: 'bg-gray-100 text-gray-600 border-gray-300',
      label: 'Not Established',
    };
  }

  // 4. Inquiry & Legacy Record Statuses
  if (upper === 'ACCEPTED' || upper === 'ACTIVE') {
    return {
      styles: 'bg-[#EAF5EF] text-[#146B4A] border-[#C3DFC8]',
      label: upper === 'ACTIVE' ? 'Active' : 'Accepted',
    };
  }
  if (upper === 'DECLINED') {
    return {
      styles: 'bg-red-50 text-red-700 border-red-200',
      label: 'Declined',
    };
  }
  if (upper === 'WITHDRAWN' || upper === 'CLOSED' || upper === 'ARCHIVED') {
    return {
      styles: 'bg-gray-100 text-gray-600 border-gray-300',
      label: upper.charAt(0) + upper.slice(1).toLowerCase(),
    };
  }
  if (upper === 'RESERVED' || upper === 'ALREADY_USED') {
    return {
      styles: 'bg-teal-50 text-teal-800 border-teal-200',
      label: upper.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()),
    };
  }

  return {
    styles: 'bg-[#F7F9F7] text-[#647067] border-[#E4E9E5]',
    label: normalized.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()),
  };
};

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status, className }) => {
  const { styles, label } = getStatusAppearance(String(status));

  return (
    <span
      className={cn(
        'inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold border whitespace-nowrap',
        styles,
        className
      )}
    >
      {label}
    </span>
  );
};
