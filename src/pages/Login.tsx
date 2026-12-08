import React from 'react';
import { Link, Navigate } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useAuth } from '../store/AuthContext';
import { PublicHeader } from '../components/PublicHeader';
import { AccessWorkspace } from '../components/AccessWorkspace';
import { BrandLogo } from '../components/BrandLogo';
import { LoadingState } from '../components/ui/LoadingState';

export const Login: React.FC = () => {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return <LoadingState fullScreen label="Checking authentication status..." />;
  }

  if (user) {
    return <Navigate to="/" replace />;
  }

  return (
    <div className="min-h-screen bg-[#F7FAF7] text-[#1E3328] flex flex-col">
      <PublicHeader />

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-6">
        <div className="flex items-center justify-between gap-4">
          <Link
            to="/"
            className="inline-flex items-center gap-2 text-sm font-medium text-[#64756A] hover:text-[#006B45] transition-colors"
          >
            <ArrowLeft size={16} />
            <span>Back to Public Biomass Overview</span>
          </Link>
        </div>

        <AccessWorkspace compactHeader />
      </main>

      <footer className="border-t border-[#E2EAE3] bg-white mt-auto">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#64756A]">
          <div className="flex items-center gap-2.5">
            <BrandLogo variant="icon" size="sm" />
            <span>
              <strong className="text-[#1E3328]">AgriCycle</strong> &bull; Community-Based Biomass Information Management &amp; Inquiry-Based Market Linkage System
            </span>
          </div>
          <span>Approved Roles: LGU Biomass Coordinator &bull; Buyer</span>
        </div>
      </footer>
    </div>
  );
};
