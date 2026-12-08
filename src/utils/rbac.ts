import { Role, User } from '../types';

export enum Permission {
  // Retired legacy permissions retained as enum keys only for compile safety; granted to no active role
  MANAGE_USERS = 'MANAGE_USERS',
  MANAGE_SYSTEM_SETTINGS = 'MANAGE_SYSTEM_SETTINGS',
  VIEW_AUDIT_LOGS = 'VIEW_AUDIT_LOGS',
  VIEW_ADMIN_REPORTS = 'VIEW_ADMIN_REPORTS',

  // LGU Biomass Coordinator
  REGISTER_BIOMASS_SOURCE = 'REGISTER_BIOMASS_SOURCE',
  MANAGE_BIOMASS_RECORDS = 'MANAGE_BIOMASS_RECORDS',
  VIEW_VALIDATION_QUEUE = 'VIEW_VALIDATION_QUEUE',
  VALIDATE_BIOMASS_RECORD = 'VALIDATE_BIOMASS_RECORD',
  MANAGE_MAP_INFO = 'MANAGE_MAP_INFO',
  CREATE_AGGREGATION_GROUP = 'CREATE_AGGREGATION_GROUP',
  MANAGE_AGGREGATION_GROUPS = 'MANAGE_AGGREGATION_GROUPS',
  VIEW_INQUIRIES = 'VIEW_INQUIRIES',
  RESPOND_TO_INQUIRIES = 'RESPOND_TO_INQUIRIES',
  VIEW_SYSTEM_WIDE_RECORDS = 'VIEW_SYSTEM_WIDE_RECORDS',
  VIEW_VALIDATED_RECORDS = 'VIEW_VALIDATED_RECORDS',
  VIEW_GIS_MAP = 'VIEW_GIS_MAP',
  VIEW_AGGREGATION_SUMMARIES = 'VIEW_AGGREGATION_SUMMARIES',
  GENERATE_REPORTS = 'GENERATE_REPORTS',

  // Buyer
  BROWSE_VALIDATED_LISTINGS = 'BROWSE_VALIDATED_LISTINGS',
  SUBMIT_INQUIRY = 'SUBMIT_INQUIRY',
  VIEW_OWN_INQUIRIES = 'VIEW_OWN_INQUIRIES',

  // Account Profile (shared across active authenticated roles)
  VIEW_OWN_PROFILE = 'VIEW_OWN_PROFILE',
  EDIT_OWN_PROFILE = 'EDIT_OWN_PROFILE',
}

export const ACTIVE_ROLES: Role[] = [Role.COORDINATOR, Role.BUYER];
export const RETIRED_ROLES: Role[] = [Role.ADMINISTRATOR, Role.LGU];

export const isActiveRole = (role?: Role | string | null): boolean =>
  role === Role.COORDINATOR || role === Role.BUYER;

export const isRetiredRole = (role?: Role | string | null): boolean =>
  role === Role.ADMINISTRATOR || role === Role.LGU;

const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  // Retired roles receive zero active permissions
  [Role.ADMINISTRATOR]: [],
  [Role.LGU]: [],
  [Role.COORDINATOR]: [
    Permission.REGISTER_BIOMASS_SOURCE,
    Permission.MANAGE_BIOMASS_RECORDS,
    Permission.VIEW_VALIDATION_QUEUE,
    Permission.VALIDATE_BIOMASS_RECORD,
    Permission.VIEW_SYSTEM_WIDE_RECORDS,
    Permission.VIEW_VALIDATED_RECORDS,
    Permission.VIEW_GIS_MAP,
    Permission.MANAGE_MAP_INFO,
    Permission.CREATE_AGGREGATION_GROUP,
    Permission.MANAGE_AGGREGATION_GROUPS,
    Permission.VIEW_AGGREGATION_SUMMARIES,
    Permission.VIEW_INQUIRIES,
    Permission.RESPOND_TO_INQUIRIES,
    Permission.GENERATE_REPORTS,
    Permission.VIEW_OWN_PROFILE,
    Permission.EDIT_OWN_PROFILE,
  ],
  [Role.BUYER]: [
    Permission.BROWSE_VALIDATED_LISTINGS,
    Permission.SUBMIT_INQUIRY,
    Permission.VIEW_OWN_INQUIRIES,
    Permission.VIEW_GIS_MAP,
    Permission.VIEW_OWN_PROFILE,
    Permission.EDIT_OWN_PROFILE,
  ],
};

export const ROLE_DISPLAY_NAMES: Record<Role, string> = {
  [Role.ADMINISTRATOR]: 'Administrator (Retired)',
  [Role.COORDINATOR]: 'LGU Biomass Coordinator',
  [Role.LGU]: 'LGU/Institutional Planning User (Retired)',
  [Role.BUYER]: 'Buyer',
};

export const ROLE_SHORT_NAMES: Record<Role, string> = {
  [Role.ADMINISTRATOR]: 'Retired Role',
  [Role.COORDINATOR]: 'LGU Biomass Coordinator',
  [Role.LGU]: 'Retired Role',
  [Role.BUYER]: 'Buyer',
};

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  [Role.ADMINISTRATOR]: 'Retired portal. Historical audit records are preserved.',
  [Role.COORDINATOR]:
    'Manage assigned biomass sources, records, validation decisions, GIS info, aggregation, and Buyer inquiries.',
  [Role.LGU]: 'Retired portal. Public overview provides read-only validated information.',
  [Role.BUYER]:
    'Browse eligible biomass listings, explore permitted GIS information, and submit non-binding inquiries.',
};

export const getRoleDisplayName = (role?: Role | string | null): string => {
  if (!role) return 'Unknown Role';
  if (role in ROLE_DISPLAY_NAMES) {
    return ROLE_DISPLAY_NAMES[role as Role];
  }
  return String(role);
};

export const getRoleShortName = (role?: Role | string | null): string => {
  if (!role) return 'Unknown';
  if (role in ROLE_SHORT_NAMES) {
    return ROLE_SHORT_NAMES[role as Role];
  }
  return String(role);
};

export const getRoleBadgeStyle = (role?: Role | string | null): string => {
  switch (role) {
    case Role.COORDINATOR:
      return 'bg-[#EAF5EF] text-[#146B4A] border-[#C3DFC8]';
    case Role.BUYER:
      return 'bg-[#FFF7E2] text-[#8F6500] border-[#F5DA8A]';
    case Role.ADMINISTRATOR:
    case Role.LGU:
      return 'bg-gray-100 text-gray-600 border-gray-300';
    default:
      return 'bg-[#F7F9F7] text-[#647067] border-[#E4E9E5]';
  }
};

export const ROUTE_ALLOWED_ROLES: Record<string, Role[]> = {
  '/': [Role.COORDINATOR, Role.BUYER],
  '/dashboard': [Role.COORDINATOR, Role.BUYER],
  '/biomass-records': [Role.COORDINATOR],
  '/aggregation-hubs': [Role.COORDINATOR],
  '/aggregation': [Role.COORDINATOR],
  '/listings': [Role.BUYER],
  '/inquiries': [Role.COORDINATOR, Role.BUYER],
  '/map': [Role.COORDINATOR, Role.BUYER],
  '/reports': [Role.COORDINATOR],
  '/profile': [Role.COORDINATOR, Role.BUYER],
};

export const canAccessRoute = (role: Role | undefined, path: string): boolean => {
  if (!role || !isActiveRole(role)) return false;
  const cleanPath = path.split('?')[0];
  if (cleanPath.startsWith('/listings')) {
    return ROUTE_ALLOWED_ROLES['/listings'].includes(role);
  }
  const allowed = ROUTE_ALLOWED_ROLES[cleanPath];
  if (!allowed) return false;
  return allowed.includes(role);
};

export const hasPermission = (role: Role | undefined | null, permission: Permission): boolean => {
  if (!role || !isActiveRole(role)) return false;
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
};

/**
 * Explicit Validation Authority Check (Prompt 0 Section A.2):
 * Validation authority must remain explicitly authorized and must not be inferred
 * solely from the existence of a Coordinator account.
 */
export const canValidateRecords = (user?: User | null): boolean => {
  if (!user) return false;
  if (user.isActive === false) return false;
  if (!hasPermission(user.role, Permission.VALIDATE_BIOMASS_RECORD)) return false;
  return user.validationAuthority === true;
};

export const getRolePermissionSummary = (role?: Role | null): string[] => {
  if (role === Role.COORDINATOR) {
    return [
      'Manage assigned biomass sources and records',
      'Review submitted biomass records',
      'Perform validation decisions when explicitly authorized',
      'Manage information-based aggregation groups',
      'View and respond to Buyer inquiries',
      'Access operational GIS and monitoring reports',
    ];
  }
  if (role === Role.BUYER) {
    return [
      'Browse eligible validated biomass listings',
      'Explore permitted GIS distribution map',
      'Submit non-binding biomass inquiries',
      'View and track own submitted inquiries',
    ];
  }
  return [];
};
