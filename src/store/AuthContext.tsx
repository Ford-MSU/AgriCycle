import React, { createContext, useContext, useState, useEffect } from 'react';
import { User, Role } from '../types';
import { supabase, isSupabaseConfigured } from '../lib/supabaseClient';
import {
  fetchUserProfileFromSupabase,
  ProfileUpdateInput,
  recordUserLoginInSupabase,
  updateOwnProfileInSupabase,
} from '../services/agriCycleService';
import { getAuthRedirectUrl } from '../utils/authRedirect';
import { isActiveRole, isRetiredRole } from '../utils/rbac';

const RETIRED_ROLE_NOTICE =
  'This portal has been retired. AgriCycle now supports LGU Biomass Coordinator and Buyer accounts only. Your historical account and records remain preserved—please contact the system maintainer for formal account archival or migration.';

interface AuthContextType {
  user: User | null;
  login: (
    email: string,
    password: string,
    expectedRole?: Role
  ) => Promise<User>;
  register: (
    name: string,
    email: string,
    password: string,
    role?: Role
  ) => Promise<{ requiresEmailConfirmation: boolean }>;
  resendConfirmationEmail: (email: string) => Promise<{ success: boolean; message: string }>;
  updateProfile: (updates: ProfileUpdateInput) => Promise<User>;
  updatePassword: (newPassword: string) => Promise<void>;
  logout: () => Promise<void>;
  isLoading: boolean;
  isSupabaseAuth: boolean;
  authNotice: string | null;
  clearAuthNotice: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const FALLBACK_DEMO_USERS: Record<string, User> = {
  'coordinator@test.com': {
    id: 'user-coord',
    name: 'Nitronford Beatingo',
    email: 'coordinator@test.com',
    role: Role.COORDINATOR,
    organizationId: 'org-1',
    isActive: true,
    contactPhone: '+63 917 555 0101',
    positionTitle: 'LGU Biomass Coordinator',
    lguOffice: 'Butuan City LGU Biomass Office',
    assignedScope: 'Caraga Region / Agusan del Norte / Butuan City',
    validationAuthority: true,
  },
  'nitronford.beatingo@g.msuiit.edu.ph': {
    id: 'user-coord',
    name: 'Nitronford Beatingo',
    email: 'nitronford.beatingo@g.msuiit.edu.ph',
    role: Role.COORDINATOR,
    organizationId: 'org-1',
    isActive: true,
    contactPhone: '+63 917 555 0101',
    positionTitle: 'LGU Biomass Coordinator',
    lguOffice: 'Butuan City LGU Biomass Office',
    assignedScope: 'Caraga Region / Agusan del Norte / Butuan City',
    validationAuthority: true,
  },
  'maria.clara@butuan.gov.ph': {
    id: 'user-coord-2',
    name: 'Maria Clara',
    email: 'maria.clara@butuan.gov.ph',
    role: Role.COORDINATOR,
    organizationId: 'org-1',
    isActive: true,
    contactPhone: '+63 917 555 0102',
    positionTitle: 'Field Biomass Coordinator',
    lguOffice: 'Butuan City Agriculture Office',
    assignedScope: 'Caraga Region / Agusan del Norte / Butuan City',
    validationAuthority: true,
  },
  'buyer@test.com': {
    id: 'user-buyer',
    name: 'Carlos Santos',
    email: 'buyer@test.com',
    role: Role.BUYER,
    isActive: true,
    contactPhone: '+63 918 555 0201',
    organizationName: 'BioPower Caraga Corp.',
    positionTitle: 'Feedstock Procurement Lead',
    validationAuthority: false,
  },
  'buyer@biopower.ph': {
    id: 'user-buyer',
    name: 'Carlos Santos',
    email: 'buyer@biopower.ph',
    role: Role.BUYER,
    isActive: true,
    contactPhone: '+63 918 555 0201',
    organizationName: 'BioPower Caraga Corp.',
    positionTitle: 'Feedstock Procurement Lead',
    validationAuthority: false,
  },
  'roberto@greenfuel.ph': {
    id: 'user-buyer-2',
    name: 'Roberto Tan',
    email: 'roberto@greenfuel.ph',
    role: Role.BUYER,
    isActive: true,
    contactPhone: '+63 918 555 0202',
    organizationName: 'GreenFuel Industrial Ventures',
    positionTitle: 'Supply Sourcing Officer',
    validationAuthority: false,
  },
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const clearAuthNotice = () => setAuthNotice(null);

  useEffect(() => {
    let isMounted = true;

    if (isSupabaseConfigured && supabase) {
      supabase.auth
        .getSession()
        .then(async ({ data: { session }, error }) => {
          if (!isMounted) return;
          if (error) {
            console.error('Supabase session restore error:', error.message);
            setUser(null);
            setIsLoading(false);
            return;
          }
          if (session?.user) {
            try {
              const profile = await fetchUserProfileFromSupabase(session.user.id, session.user.email);
              if (profile && (profile.isActive === false || isRetiredRole(profile.role) || !isActiveRole(profile.role))) {
                await supabase.auth.signOut();
                if (isMounted) {
                  setUser(null);
                  if (isRetiredRole(profile.role)) {
                    setAuthNotice(RETIRED_ROLE_NOTICE);
                  }
                }
                return;
              }
              if (isMounted) {
                setUser(
                  profile || {
                    id: session.user.id,
                    name: session.user.user_metadata?.name || session.user.email?.split('@')[0] || 'User',
                    email: session.user.email || '',
                    role: Role.BUYER,
                    isActive: true,
                    validationAuthority: false,
                  }
                );
              }
            } catch (profileErr) {
              console.error('Failed to load profile on session restore:', profileErr);
              if (isMounted) setUser(null);
            }
          } else {
            setUser(null);
          }
          if (isMounted) setIsLoading(false);
        })
        .catch((err) => {
          console.error('Unexpected error restoring session:', err);
          if (isMounted) {
            setUser(null);
            setIsLoading(false);
          }
        });

      const {
        data: { subscription },
      } = supabase.auth.onAuthStateChange(async (event, session) => {
        if (!isMounted) return;
        if (event === 'SIGNED_OUT' || !session?.user) {
          setUser(null);
          setIsLoading(false);
          return;
        }
        if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
          try {
            const profile = await fetchUserProfileFromSupabase(session.user.id, session.user.email);
            if (profile && (profile.isActive === false || isRetiredRole(profile.role) || !isActiveRole(profile.role))) {
              await supabase.auth.signOut();
              if (isMounted) {
                setUser(null);
                if (isRetiredRole(profile.role)) {
                  setAuthNotice(RETIRED_ROLE_NOTICE);
                }
              }
              return;
            }
            if (isMounted && profile) {
              setUser(profile);
            }
          } catch (err) {
            console.error('Error refreshing user profile:', err);
          } finally {
            if (isMounted) setIsLoading(false);
          }
        }
      });

      return () => {
        isMounted = false;
        subscription.unsubscribe();
      };
    } else {
      const storedUser = localStorage.getItem('agricycle_user');
      if (storedUser) {
        try {
          const parsed = JSON.parse(storedUser) as User;
          if (parsed && isActiveRole(parsed.role) && parsed.isActive !== false) {
            setUser(parsed);
          } else {
            localStorage.removeItem('agricycle_user');
          }
        } catch (e) {
          console.error('Failed to parse user from local storage', e);
        }
      }
      setIsLoading(false);
      return () => {
        isMounted = false;
      };
    }
  }, []);

  const login = async (
    email: string,
    password: string,
    expectedRole?: Role
  ): Promise<User> => {
    setIsLoading(true);
    setAuthNotice(null);
    try {
      if (isSupabaseConfigured && supabase) {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });

        if (error || !data.user) {
          throw new Error(error?.message || 'Invalid login credentials.');
        }

        const profile = await fetchUserProfileFromSupabase(data.user.id, data.user.email);
        if (!profile) {
          throw new Error('Authenticated user profile could not be loaded from database.');
        }

        if (isRetiredRole(profile.role)) {
          await supabase.auth.signOut();
          throw new Error(RETIRED_ROLE_NOTICE);
        }

        if (!isActiveRole(profile.role)) {
          await supabase.auth.signOut();
          throw new Error('Access denied: Your account role is not authorized for this portal.');
        }

        if (profile.isActive === false) {
          await supabase.auth.signOut();
          throw new Error('Your account has been deactivated. Please contact the LGU system maintainer.');
        }

        // If user clicked a specific portal tab on the login screen, ensure account matches
        // while strictly honoring the backend-assigned role (never client override).
        if (expectedRole && isActiveRole(expectedRole) && profile.role !== expectedRole) {
          await supabase.auth.signOut();
          const actualPortal =
            profile.role === Role.COORDINATOR ? 'LGU Biomass Coordinator' : 'Buyer';
          throw new Error(
            `This account belongs to the ${actualPortal} portal. Please sign in using the ${actualPortal} option.`
          );
        }

        const loginTs = await recordUserLoginInSupabase();
        const authenticatedProfile: User = loginTs
          ? { ...profile, lastLoginAt: loginTs }
          : profile;

        setUser(authenticatedProfile);
        return authenticatedProfile;
      }

      // Fallback local demo mode only when Supabase env vars are not configured
      await new Promise((resolve) => setTimeout(resolve, 350));

      if (password !== 'password') {
        throw new Error('Invalid credentials');
      }

      const lowerEmail = email.trim().toLowerCase();

      // Explicitly block retired legacy Administrator and LGU Planning credentials
      if (
        lowerEmail.startsWith('admin') ||
        lowerEmail === 'arvin.jimenez@g.msuiit.edu.ph' ||
        lowerEmail.startsWith('lgu')
      ) {
        throw new Error(RETIRED_ROLE_NOTICE);
      }

      const matchedDemo = FALLBACK_DEMO_USERS[lowerEmail];
      let resolvedUser: User;

      if (matchedDemo) {
        if (expectedRole && isActiveRole(expectedRole) && matchedDemo.role !== expectedRole) {
          const actualPortal =
            matchedDemo.role === Role.COORDINATOR ? 'LGU Biomass Coordinator' : 'Buyer';
          throw new Error(
            `This account belongs to the ${actualPortal} portal. Please sign in using the ${actualPortal} option.`
          );
        }
        resolvedUser = {
          ...matchedDemo,
          lastLoginAt: new Date().toISOString(),
        };
      } else {
        let inferredRole: Role | undefined;
        if (lowerEmail.startsWith('coordinator')) inferredRole = Role.COORDINATOR;
        else if (lowerEmail.startsWith('buyer')) inferredRole = Role.BUYER;

        if (!inferredRole) {
          throw new Error(
            'Demo mode: Use an existing Coordinator or Buyer account (e.g., coordinator@test.com or buyer@test.com).'
          );
        }

        if (expectedRole && isActiveRole(expectedRole) && inferredRole !== expectedRole) {
          const actualPortal =
            inferredRole === Role.COORDINATOR ? 'LGU Biomass Coordinator' : 'Buyer';
          throw new Error(
            `This account belongs to the ${actualPortal} portal. Please sign in using the ${actualPortal} option.`
          );
        }

        resolvedUser = {
          id: inferredRole === Role.COORDINATOR ? 'user-coord' : 'user-buyer',
          name: email.split('@')[0],
          email: email.trim(),
          role: inferredRole,
          isActive: true,
          validationAuthority: inferredRole === Role.COORDINATOR,
          lguOffice:
            inferredRole === Role.COORDINATOR ? 'Butuan City LGU Biomass Office' : undefined,
          assignedScope:
            inferredRole === Role.COORDINATOR
              ? 'Caraga Region / Agusan del Norte / Butuan City'
              : undefined,
          lastLoginAt: new Date().toISOString(),
        };
      }

      // Restore any local profile edits saved for this demo user
      try {
        const savedEdits = localStorage.getItem(`agricycle_profile_${resolvedUser.id}`);
        if (savedEdits) {
          const parsedEdits = JSON.parse(savedEdits);
          resolvedUser = {
            ...resolvedUser,
            name: parsedEdits.name || resolvedUser.name,
            contactPhone: parsedEdits.contactPhone ?? resolvedUser.contactPhone,
            organizationName: parsedEdits.organizationName ?? resolvedUser.organizationName,
            positionTitle: parsedEdits.positionTitle ?? resolvedUser.positionTitle,
            avatarUrl: parsedEdits.avatarUrl ?? resolvedUser.avatarUrl,
          };
        }
      } catch {
        // ignore storage errors
      }

      setUser(resolvedUser);
      localStorage.setItem('agricycle_user', JSON.stringify(resolvedUser));
      return resolvedUser;
    } finally {
      setIsLoading(false);
    }
  };

  const register = async (
    name: string,
    email: string,
    password: string,
    _requestedRole: Role = Role.BUYER
  ): Promise<{ requiresEmailConfirmation: boolean }> => {
    setIsLoading(true);
    try {
      // Public self-registration is strictly restricted to BUYER across both live Supabase and demo mode.
      const enforcedRole = Role.BUYER;

      if (isSupabaseConfigured && supabase) {
        const emailRedirectTo = getAuthRedirectUrl('/confirm-email');

        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo,
            data: {
              name: name.trim(),
              role: enforcedRole,
              requested_role: enforcedRole,
            },
          },
        });

        if (error) {
          throw new Error(error.message);
        }

        if (data.session && data.user) {
          const profile = await fetchUserProfileFromSupabase(data.user.id, data.user.email);
          if (profile) {
            setUser(profile);
          }
          return { requiresEmailConfirmation: false };
        }

        return { requiresEmailConfirmation: true };
      }

      await new Promise((resolve) => setTimeout(resolve, 350));
      const fallbackUser: User = {
        id: 'user-buyer',
        name: name.trim() || email.split('@')[0],
        email: email.trim(),
        role: enforcedRole,
        isActive: true,
        validationAuthority: false,
        lastLoginAt: new Date().toISOString(),
      };
      setUser(fallbackUser);
      localStorage.setItem('agricycle_user', JSON.stringify(fallbackUser));
      return { requiresEmailConfirmation: false };
    } finally {
      setIsLoading(false);
    }
  };

  const resendConfirmationEmail = async (
    email: string
  ): Promise<{ success: boolean; message: string }> => {
    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      throw new Error('Please enter a valid email address.');
    }

    if (isSupabaseConfigured && supabase) {
      const emailRedirectTo = getAuthRedirectUrl('/confirm-email');
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: cleanEmail,
        options: {
          emailRedirectTo,
        },
      });

      if (error) {
        if (error.status === 429 || error.message.toLowerCase().includes('rate limit')) {
          throw new Error(
            'Too many requests. For security reasons, please wait a minute before requesting another confirmation email.'
          );
        }
        throw new Error(error.message);
      }

      return {
        success: true,
        message: 'A replacement confirmation email has been dispatched. Please check your inbox.',
      };
    }

    await new Promise((resolve) => setTimeout(resolve, 600));
    return {
      success: true,
      message: 'Demo mode: Replacement confirmation email simulated.',
    };
  };

  const updateProfile = async (updates: ProfileUpdateInput): Promise<User> => {
    if (!user) {
      throw new Error('You must be signed in to update your profile.');
    }

    if (isSupabaseConfigured && supabase) {
      const updated = await updateOwnProfileInSupabase(user.id, updates);
      setUser(updated);
      return updated;
    }

    // Local fallback update — strictly modifies permitted personal/buyer-org fields only
    const updatedUser: User = {
      ...user,
      name: updates.name !== undefined && updates.name.trim() ? updates.name.trim() : user.name,
      contactPhone:
        updates.contactPhone !== undefined ? updates.contactPhone.trim() || undefined : user.contactPhone,
      organizationName:
        user.role === Role.BUYER && updates.organizationName !== undefined
          ? updates.organizationName.trim() || undefined
          : user.organizationName,
      positionTitle:
        updates.positionTitle !== undefined ? updates.positionTitle.trim() || undefined : user.positionTitle,
      avatarUrl:
        updates.avatarUrl !== undefined ? updates.avatarUrl || undefined : user.avatarUrl,
    };

    try {
      localStorage.setItem(
        `agricycle_profile_${updatedUser.id}`,
        JSON.stringify({
          name: updatedUser.name,
          contactPhone: updatedUser.contactPhone,
          organizationName: updatedUser.organizationName,
          positionTitle: updatedUser.positionTitle,
          avatarUrl: updatedUser.avatarUrl,
        })
      );
      localStorage.setItem('agricycle_user', JSON.stringify(updatedUser));
    } catch {
      // ignore storage errors
    }

    setUser(updatedUser);
    return updatedUser;
  };

  const updatePassword = async (newPassword: string): Promise<void> => {
    if (!user) {
      throw new Error('You must be signed in to update your password.');
    }
    if (!newPassword || newPassword.length < 8) {
      throw new Error('New password must be at least 8 characters long.');
    }

    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) {
        throw new Error(error.message || 'Failed to update password.');
      }
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, 350));
  };

  const logout = async () => {
    if (isSupabaseConfigured && supabase) {
      await supabase.auth.signOut();
    }
    setUser(null);
    localStorage.removeItem('agricycle_user');
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        login,
        register,
        resendConfirmationEmail,
        updateProfile,
        updatePassword,
        logout,
        isLoading,
        isSupabaseAuth: isSupabaseConfigured,
        authNotice,
        clearAuthNotice,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
