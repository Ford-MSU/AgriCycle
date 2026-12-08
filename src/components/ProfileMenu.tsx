import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronDown, LogOut, User as UserIcon } from 'lucide-react';
import { useAuth } from '../store/AuthContext';
import { getRoleBadgeStyle, getRoleDisplayName, getRoleShortName } from '../utils/rbac';
import { cn } from '../utils/cn';

const getInitials = (name: string): string => {
  const parts = name
    .trim()
    .split(/[\s._-]+/)
    .filter(Boolean);
  if (parts.length === 0) return 'AC';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};

export const ProfileMenu: React.FC = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (open && menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    if (open) {
      document.addEventListener('mousedown', handleOutside);
      document.addEventListener('keydown', handleEsc);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  if (!user) return null;

  const displayName = user.name?.trim() || user.email?.split('@')[0] || 'User';
  const initials = getInitials(displayName);
  const roleDisplayName = getRoleDisplayName(user.role);
  const roleShortName = getRoleShortName(user.role);
  const roleBadgeClass = getRoleBadgeStyle(user.role);

  const handleSignOut = async () => {
    setOpen(false);
    await logout();
    navigate('/', { replace: true });
  };

  return (
    <div className="relative" ref={menuRef}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex items-center gap-2.5 pl-2 pr-2.5 py-1.5 rounded-xl border border-[#E2EAE3] bg-white hover:bg-[#EAF4EC]/50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
      >
        {user.avatarUrl ? (
          <img
            src={user.avatarUrl}
            alt={displayName}
            className="w-7 h-7 rounded-lg object-cover border border-[#E2EAE3] shrink-0"
          />
        ) : (
          <div className="w-7 h-7 rounded-lg bg-[#006B45] text-white text-[11px] font-bold flex items-center justify-center shrink-0 select-none">
            {initials}
          </div>
        )}

        <div className="hidden sm:flex flex-col items-start text-left min-w-0">
          <span className="text-xs font-semibold text-[#1E3328] max-w-[140px] truncate leading-tight">
            {displayName}
          </span>
          <span className="text-[11px] text-[#64756A] max-w-[140px] truncate leading-tight">
            {roleShortName}
          </span>
        </div>

        <ChevronDown
          size={14}
          className={cn(
            'text-[#64756A] transition-transform shrink-0',
            open && 'rotate-180'
          )}
        />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 mt-2 w-64 bg-white rounded-xl shadow-lg border border-[#E2EAE3] py-2 z-50"
        >
          <div className="px-4 py-3 border-b border-[#E2EAE3] space-y-1">
            <p className="text-sm font-semibold text-[#1E3328] truncate">{displayName}</p>
            <p className="text-xs text-[#64756A] truncate">{user.email}</p>
            <span
              className={cn(
                'inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold border mt-1',
                roleBadgeClass
              )}
            >
              {roleDisplayName}
            </span>
          </div>

          <div className="py-1 px-1.5">
            <Link
              to="/profile"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium text-[#1E3328] hover:bg-[#EAF4EC] hover:text-[#006B45] transition-colors"
            >
              <UserIcon size={16} className="text-[#64756A]" />
              <span>My Profile</span>
            </Link>
          </div>

          <div className="border-t border-[#E2EAE3] pt-1 px-1.5 mt-1">
            <button
              type="button"
              role="menuitem"
              onClick={handleSignOut}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium text-red-700 hover:bg-red-50 transition-colors cursor-pointer text-left"
            >
              <LogOut size={16} />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
