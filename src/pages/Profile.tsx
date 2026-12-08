import React, { useRef, useState } from 'react';
import { format } from 'date-fns';
import {
  Building2,
  Camera,
  CheckCircle2,
  KeyRound,
  Lock,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Shield,
  ShieldCheck,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import { useAuth } from '../store/AuthContext';
import { useData } from '../store/DataContext';
import { Role } from '../types';
import {
  canValidateRecords,
  getRoleBadgeStyle,
  getRoleDisplayName,
  getRolePermissionSummary,
} from '../utils/rbac';
import { PageHeader } from '../components/ui/PageHeader';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { FormField } from '../components/ui/FormField';
import { AlertBanner } from '../components/ui/AlertBanner';
import { StatusBadge } from '../components/ui/StatusBadge';
import { cn } from '../utils/cn';

const getUserInitials = (name: string): string => {
  const parts = name
    .trim()
    .split(/[\s._-]+/)
    .filter(Boolean);
  if (parts.length === 0) return 'AC';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};

const safeFormatTimestamp = (iso?: string): string => {
  if (!iso) return 'Current authenticated session';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return 'Current authenticated session';
  return format(parsed, 'MMM d, yyyy • h:mm a');
};

export const Profile: React.FC = () => {
  const { user, updateProfile, updatePassword } = useAuth();
  const { organizations } = useData();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState('');
  const [saveError, setSaveError] = useState('');

  // Editable personal & permitted organization fields
  const [nameInput, setNameInput] = useState(user?.name || '');
  const [phoneInput, setPhoneInput] = useState(user?.contactPhone || '');
  const [orgNameInput, setOrgNameInput] = useState(user?.organizationName || '');
  const [positionInput, setPositionInput] = useState(user?.positionTitle || '');
  const [avatarInput, setAvatarInput] = useState(user?.avatarUrl || '');

  // Password change state
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);
  const [passwordSuccess, setPasswordSuccess] = useState('');
  const [passwordError, setPasswordError] = useState('');

  if (!user) return null;

  const isCoordinator = user.role === Role.COORDINATOR;
  const isBuyer = user.role === Role.BUYER;
  const displayName = user.name?.trim() || user.email.split('@')[0];
  const initials = getUserInitials(displayName);
  const roleLabel = getRoleDisplayName(user.role);
  const roleBadgeClass = getRoleBadgeStyle(user.role);
  const permissions = getRolePermissionSummary(user.role);
  const hasValidationAuthority = canValidateRecords(user);

  const resolvedOrg = user.organizationId
    ? organizations.find((o) => o.id === user.organizationId)
    : undefined;

  const assignedOfficeDisplay =
    user.lguOffice || resolvedOrg?.name || 'Assigned LGU Office (Managed by System Maintainer)';
  const assignedScopeDisplay =
    user.assignedScope || 'Authorized Geographic & Record Scope (Assigned by System Maintainer)';

  const beginEdit = () => {
    setNameInput(user.name || '');
    setPhoneInput(user.contactPhone || '');
    setOrgNameInput(user.organizationName || '');
    setPositionInput(user.positionTitle || '');
    setAvatarInput(user.avatarUrl || '');
    setSaveError('');
    setSaveSuccess('');
    setIsEditing(true);
  };

  const cancelEdit = () => {
    setIsEditing(false);
    setSaveError('');
    setNameInput(user.name || '');
    setPhoneInput(user.contactPhone || '');
    setOrgNameInput(user.organizationName || '');
    setPositionInput(user.positionTitle || '');
    setAvatarInput(user.avatarUrl || '');
  };

  const handlePhotoSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setSaveError('Please select a valid image file (PNG, JPG, or WebP).');
      return;
    }
    if (file.size > 1024 * 1024) {
      setSaveError('Profile photo must be 1 MB or smaller.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setAvatarInput(reader.result);
        setSaveError('');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError('');
    setSaveSuccess('');

    if (!nameInput.trim()) {
      setSaveError('Display name is required.');
      return;
    }

    setIsSaving(true);
    try {
      await updateProfile({
        name: nameInput.trim(),
        contactPhone: phoneInput.trim(),
        organizationName: isBuyer ? orgNameInput.trim() : undefined,
        positionTitle: positionInput.trim(),
        avatarUrl: avatarInput,
      });
      setIsEditing(false);
      setSaveSuccess('Your profile information has been updated.');
    } catch (err: any) {
      setSaveError(err?.message || 'Unable to save profile changes. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError('');
    setPasswordSuccess('');

    if (newPassword.length < 8) {
      setPasswordError('New password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('Password confirmation does not match.');
      return;
    }

    setIsUpdatingPassword(true);
    try {
      await updatePassword(newPassword);
      setNewPassword('');
      setConfirmPassword('');
      setPasswordSuccess('Your account password has been updated.');
    } catch (err: any) {
      setPasswordError(err?.message || 'Failed to update password.');
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto pb-8">
      <PageHeader
        title="My Profile"
        subtitle="View your account details, office or organization context, and manage permitted personal information."
        actions={
          !isEditing ? (
            <Button
              type="button"
              variant="outline"
              size="md"
              onClick={beginEdit}
              icon={<Pencil size={15} />}
            >
              Edit Profile
            </Button>
          ) : null
        }
      />

      {saveSuccess && (
        <AlertBanner variant="success" title="Profile Updated">
          {saveSuccess}
        </AlertBanner>
      )}

      {saveError && (
        <AlertBanner variant="error" title="Update Failed">
          {saveError}
        </AlertBanner>
      )}

      {/* 1. Profile Summary Card */}
      <Card>
        <CardContent className="p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6">
            <div className="flex items-center gap-4 min-w-0">
              <div className="relative shrink-0">
                {(isEditing ? avatarInput : user.avatarUrl) ? (
                  <img
                    src={isEditing ? avatarInput : user.avatarUrl}
                    alt={displayName}
                    className="w-16 h-16 rounded-2xl object-cover border border-[#E2EAE3]"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-2xl bg-[#006B45] text-white text-xl font-bold flex items-center justify-center select-none">
                    {initials}
                  </div>
                )}
              </div>

              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xl font-bold text-[#1E3328] truncate">
                    {displayName}
                  </h2>
                  <span
                    className={cn(
                      'inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold border',
                      roleBadgeClass
                    )}
                  >
                    {roleLabel}
                  </span>
                  <StatusBadge status={user.isActive === false ? 'Unavailable' : 'Active'} />
                </div>

                <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs sm:text-sm text-[#64756A]">
                  <span className="inline-flex items-center gap-1.5">
                    <Mail size={14} className="text-[#006B45]" />
                    <span>{user.email}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Building2 size={14} className="text-[#006B45]" />
                    <span>
                      {isCoordinator
                        ? assignedOfficeDisplay
                        : user.organizationName || 'Organization not set'}
                    </span>
                  </span>
                </div>
              </div>
            </div>

            <div className="sm:text-right border-t sm:border-t-0 pt-3 sm:pt-0 border-[#E2EAE3] shrink-0">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#64756A]">
                Last Login
              </p>
              <p className="text-sm font-medium text-[#1E3328] mt-0.5 tabular-nums">
                {safeFormatTimestamp(user.lastLoginAt)}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      <form onSubmit={handleSaveProfile} className="space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* 2. Personal Information */}
          <Card>
            <CardHeader className="border-b border-[#E2EAE3] pb-4">
              <CardTitle className="text-base flex items-center gap-2">
                <UserIcon size={17} className="text-[#006B45]" />
                <span>Personal Information</span>
              </CardTitle>
              <CardDescription>
                Manage your display name, contact number, and profile photo.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-5 space-y-4">
              {isEditing ? (
                <>
                  <div>
                    <p className="text-sm font-medium text-[#1E3328] mb-2">Profile Photo</p>
                    <div className="flex flex-wrap items-center gap-3">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handlePhotoSelect}
                        className="hidden"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        icon={<Camera size={14} />}
                        onClick={() => fileInputRef.current?.click()}
                      >
                        Upload Photo
                      </Button>
                      {avatarInput && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          icon={<Trash2 size={14} />}
                          onClick={() => setAvatarInput('')}
                          className="text-red-700 hover:bg-red-50 hover:text-red-800"
                        >
                          Remove
                        </Button>
                      )}
                      <span className="text-xs text-[#64756A]">PNG or JPG up to 1 MB</span>
                    </div>
                  </div>

                  <FormField label="Full Name / Display Name" htmlFor="profile-name" required>
                    <Input
                      id="profile-name"
                      type="text"
                      value={nameInput}
                      onChange={(e) => setNameInput(e.target.value)}
                      placeholder="Enter your display name"
                      required
                    />
                  </FormField>

                  <FormField
                    label="Contact Phone"
                    htmlFor="profile-phone"
                    helperText="Used only for authorized coordination; never shown on public pages."
                  >
                    <Input
                      id="profile-phone"
                      type="tel"
                      value={phoneInput}
                      onChange={(e) => setPhoneInput(e.target.value)}
                      placeholder="+63 9XX XXX XXXX"
                      icon={<Phone size={15} />}
                    />
                  </FormField>
                </>
              ) : (
                <dl className="space-y-4 text-sm">
                  <div>
                    <dt className="text-xs font-semibold uppercase tracking-wider text-[#64756A]">
                      Full Name
                    </dt>
                    <dd className="text-[#1E3328] font-medium mt-1">{displayName}</dd>
                  </div>
                  <div>
                    <dt className="text-xs font-semibold uppercase tracking-wider text-[#64756A]">
                      Account Email
                    </dt>
                    <dd className="text-[#1E3328] font-medium mt-1">{user.email}</dd>
                  </div>
                  <div>
                    <dt className="text-xs font-semibold uppercase tracking-wider text-[#64756A]">
                      Contact Phone
                    </dt>
                    <dd className="text-[#1E3328] font-medium mt-1">
                      {user.contactPhone || 'Not provided'}
                    </dd>
                  </div>
                </dl>
              )}
            </CardContent>
          </Card>

          {/* 3. Office or Organization Information */}
          <Card>
            <CardHeader className="border-b border-[#E2EAE3] pb-4">
              <CardTitle className="text-base flex items-center gap-2">
                <Building2 size={17} className="text-[#006B45]" />
                <span>
                  {isCoordinator ? 'LGU Office & Assignment' : 'Organization Information'}
                </span>
              </CardTitle>
              <CardDescription>
                {isCoordinator
                  ? 'Official LGU office, geographic assignment, and validation authorization.'
                  : 'Institution or organization details associated with your inquiries.'}
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-5 space-y-4">
              {isCoordinator ? (
                <>
                  <dl className="space-y-4 text-sm">
                    <div>
                      <dt className="text-xs font-semibold uppercase tracking-wider text-[#64756A]">
                        Assigned LGU Office
                      </dt>
                      <dd className="text-[#1E3328] font-medium mt-1 flex items-center gap-2">
                        <Building2 size={14} className="text-[#006B45] shrink-0" />
                        <span>{assignedOfficeDisplay}</span>
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-semibold uppercase tracking-wider text-[#64756A]">
                        Authorized Geographic / Record Scope
                      </dt>
                      <dd className="text-[#1E3328] font-medium mt-1 flex items-center gap-2">
                        <MapPin size={14} className="text-[#006B45] shrink-0" />
                        <span>{assignedScopeDisplay}</span>
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-semibold uppercase tracking-wider text-[#64756A]">
                        Validation Authority
                      </dt>
                      <dd className="mt-1.5 flex items-center gap-2">
                        <StatusBadge
                          status={hasValidationAuthority ? 'Validated' : 'Not Established'}
                        />
                        <span className="text-xs text-[#64756A]">
                          {hasValidationAuthority
                            ? 'Explicitly authorized for record validation decisions'
                            : 'Validation authority not granted on this account'}
                        </span>
                      </dd>
                    </div>
                  </dl>

                  {isEditing ? (
                    <FormField label="Position / Designation" htmlFor="profile-position">
                      <Input
                        id="profile-position"
                        type="text"
                        value={positionInput}
                        onChange={(e) => setPositionInput(e.target.value)}
                        placeholder="e.g., LGU Biomass Coordinator"
                      />
                    </FormField>
                  ) : (
                    <div className="pt-2 border-t border-[#E2EAE3]">
                      <p className="text-xs font-semibold uppercase tracking-wider text-[#64756A]">
                        Position / Designation
                      </p>
                      <p className="text-sm text-[#1E3328] font-medium mt-1">
                        {user.positionTitle || 'LGU Biomass Coordinator'}
                      </p>
                    </div>
                  )}

                  <div className="p-3 rounded-lg bg-[#F7FAF7] border border-[#E2EAE3] flex items-start gap-2 text-xs text-[#64756A]">
                    <Lock size={14} className="shrink-0 mt-0.5 text-[#006B45]" />
                    <span>
                      Assigned LGU office, geographic scope, and validation authority are controlled by backend authorization and cannot be self-modified.
                    </span>
                  </div>
                </>
              ) : isEditing ? (
                <>
                  <FormField
                    label="Organization / Institution"
                    htmlFor="profile-org"
                    helperText="Displayed to LGU Coordinators when reviewing your inquiries."
                  >
                    <Input
                      id="profile-org"
                      type="text"
                      value={orgNameInput}
                      onChange={(e) => setOrgNameInput(e.target.value)}
                      placeholder="Enter company, cooperative, or institution name"
                    />
                  </FormField>
                  <FormField label="Position / Role Title" htmlFor="profile-position">
                    <Input
                      id="profile-position"
                      type="text"
                      value={positionInput}
                      onChange={(e) => setPositionInput(e.target.value)}
                      placeholder="e.g., Procurement Officer"
                    />
                  </FormField>
                </>
              ) : (
                <dl className="space-y-4 text-sm">
                  <div>
                    <dt className="text-xs font-semibold uppercase tracking-wider text-[#64756A]">
                      Organization / Institution
                    </dt>
                    <dd className="text-[#1E3328] font-medium mt-1">
                      {user.organizationName || 'Not specified'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-semibold uppercase tracking-wider text-[#64756A]">
                      Position
                    </dt>
                    <dd className="text-[#1E3328] font-medium mt-1">
                      {user.positionTitle || 'Not specified'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-semibold uppercase tracking-wider text-[#64756A]">
                      Approved Contact Information
                    </dt>
                    <dd className="text-[#1E3328] font-medium mt-1">
                      {user.contactPhone ? `${user.email} • ${user.contactPhone}` : user.email}
                    </dd>
                  </div>
                </dl>
              )}
            </CardContent>
          </Card>
        </div>

        {isEditing && (
          <div className="flex items-center justify-end gap-3 bg-white border border-[#E2EAE3] rounded-xl px-5 py-4">
            <Button
              type="button"
              variant="outline"
              onClick={cancelEdit}
              disabled={isSaving}
            >
              Cancel
            </Button>
            <Button type="submit" isLoading={isSaving}>
              Save Changes
            </Button>
          </div>
        )}
      </form>

      {/* 4. Account & Security Details */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader className="border-b border-[#E2EAE3] pb-4">
            <CardTitle className="text-base flex items-center gap-2">
              <Shield size={17} className="text-[#006B45]" />
              <span>Account Details &amp; Permissions</span>
            </CardTitle>
            <CardDescription>
              Read-only role and system access scope enforced by your database profile.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-5 space-y-4">
            <div className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-[#64756A]">
                  Assigned System Role
                </p>
                <p className="font-semibold text-[#1E3328] mt-1">{roleLabel}</p>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-[#64756A]">
                  Account Status
                </p>
                <div className="mt-1">
                  <StatusBadge status={user.isActive === false ? 'Unavailable' : 'Active'} />
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-[#E2EAE3]">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#64756A] mb-2">
                Authorized Actions
              </p>
              <ul className="space-y-1.5 text-xs sm:text-sm text-[#1E3328]">
                {permissions.map((perm) => (
                  <li key={perm} className="flex items-start gap-2">
                    <CheckCircle2 size={14} className="text-[#006B45] shrink-0 mt-0.5" />
                    <span>{perm}</span>
                  </li>
                ))}
              </ul>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="border-b border-[#E2EAE3] pb-4">
            <CardTitle className="text-base flex items-center gap-2">
              <KeyRound size={17} className="text-[#006B45]" />
              <span>Password &amp; Security</span>
            </CardTitle>
            <CardDescription>
              Update your account password using Supabase authentication.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-5">
            <form onSubmit={handlePasswordSubmit} className="space-y-4">
              {passwordSuccess && (
                <AlertBanner variant="success">{passwordSuccess}</AlertBanner>
              )}
              {passwordError && (
                <AlertBanner variant="error">{passwordError}</AlertBanner>
              )}

              <FormField
                label="New Password"
                htmlFor="new-password"
                helperText="Minimum 8 characters."
              >
                <Input
                  id="new-password"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Enter new password"
                  icon={<Lock size={15} />}
                  required
                />
              </FormField>

              <FormField label="Confirm New Password" htmlFor="confirm-password">
                <Input
                  id="confirm-password"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter new password"
                  icon={<ShieldCheck size={15} />}
                  required
                />
              </FormField>

              <Button
                type="submit"
                variant="secondary"
                isLoading={isUpdatingPassword}
                className="w-full sm:w-auto"
              >
                Update Password
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};
