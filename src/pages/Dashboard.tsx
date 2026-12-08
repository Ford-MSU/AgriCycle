import React from 'react';
import { Role } from '../types';
import { useAuth } from '../store/AuthContext';
import { BuyerDashboardView } from '../components/BuyerDashboardView';
import { CoordinatorDashboardView } from '../components/CoordinatorDashboardView';
import { EmptyState } from '../components/ui/EmptyState';

export const Dashboard: React.FC = () => {
  const { user } = useAuth();

  if (!user) return null;

  if (user.role === Role.BUYER) {
    return <BuyerDashboardView />;
  }

  if (user.role === Role.COORDINATOR) {
    return <CoordinatorDashboardView />;
  }

  return (
    <div className="max-w-3xl mx-auto py-12">
      <EmptyState
        title="Role Workspace Unavailable"
        description="Your account role is retired or no longer has an active operational dashboard. Please contact an LGU Biomass Coordinator for assistance."
      />
    </div>
  );
};
