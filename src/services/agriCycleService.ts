import { supabase, isSupabaseConfigured, getSupabaseClient } from '../lib/supabaseClient';
import {
  BiomassRecord,
  RecordStatus,
  BiomassSource,
  Location,
  ReferenceData,
  AuditLog,
  SystemAction,
  ValidationRecord,
  Organization,
  AggregationGroup,
  AggregationMember,
  AggregationStatus,
  Inquiry,
  InquiryHistory,
  InquiryStatus,
  User,
  Role,
} from '../types';
import { hasPermission, Permission, canValidateRecords } from '../utils/rbac';
import {
  isSameLocationHierarchy,
  normalizeLocationPart,
  normalizeRegionName,
  resolveLocationRegion,
} from '../utils/philippineLocations';

// ============================================================================
// Database Row Mappers (PostgreSQL snake_case -> TypeScript camelCase)
// ============================================================================

export function mapLocationRow(row: any): Location {
  const mapped: Location = {
    id: row.id,
    region: row.region ? normalizeRegionName(row.region) : resolveLocationRegion({ province: row.province }) || undefined,
    province: row.province,
    city: row.city,
    barangay: row.barangay,
    coordinates:
      row.latitude !== null && row.latitude !== undefined && row.longitude !== null && row.longitude !== undefined
        ? { lat: Number(row.latitude), lng: Number(row.longitude) }
        : undefined,
    coordinatePrecision: row.coordinate_precision || undefined,
  };
  return mapped;
}

export function mapOrganizationRow(row: any): Organization {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    locationId: row.location_id || undefined,
  };
}

export function mapProfileRow(row: any): User {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role as Role,
    organizationId: row.organization_id || undefined,
    isActive: row.is_active !== false,
    avatarUrl: row.avatar_url || undefined,
    contactPhone: row.contact_phone || undefined,
    organizationName: row.organization_name || undefined,
    positionTitle: row.position_title || undefined,
    lguOffice: row.lgu_office || undefined,
    assignedScope: row.assigned_scope || undefined,
    validationAuthority:
      row.role === Role.COORDINATOR
        ? row.validation_authority === true
        : false,
    lastLoginAt: row.last_login_at || undefined,
  };
}

export function mapReferenceDataRow(row: any): ReferenceData {
  return {
    id: row.id,
    category: row.category,
    code: row.code,
    label: row.label,
    description: row.description || undefined,
    isActive: Boolean(row.is_active),
  };
}

export function mapBiomassSourceRow(row: any): BiomassSource {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    locationId: row.location_id,
    contactPerson: row.contact_person,
    cooperativeId: row.cooperative_id || undefined,
  };
}

export function mapBiomassRecordRow(row: any): BiomassRecord {
  const qty = Number(row.quantity);
  const reserved = row.reserved_quantity !== null && row.reserved_quantity !== undefined ? Number(row.reserved_quantity) : 0;
  const remaining =
    row.remaining_quantity !== null && row.remaining_quantity !== undefined
      ? Number(row.remaining_quantity)
      : Math.max(0, qty - reserved);

  return {
    id: row.id,
    biomassTypeId: row.biomass_type_id,
    quantity: qty,
    originalUnit: row.original_unit,
    sourceId: row.source_id,
    locationId: row.location_id,
    status: row.status as RecordStatus,
    isTheoreticalEstimate: Boolean(row.is_theoretical_estimate),
    availabilityPeriodStart: row.availability_period_start || undefined,
    availabilityPeriodEnd: row.availability_period_end || undefined,
    currentUse: row.current_use || 'Not specified',
    currentUseQuantity:
      row.current_use_quantity !== null && row.current_use_quantity !== undefined
        ? Number(row.current_use_quantity)
        : 0,
    externalAvailability:
      row.external_availability || (Number(row.remaining_quantity ?? qty) > 0 ? 'AVAILABLE_TO_OTHERS' : 'NOT_AVAILABLE'),
    reservedQuantity: reserved,
    remainingQuantity: remaining,
    condition: row.condition || 'Not specified',
    conditionNote: row.condition_note || '',
    storage: row.storage || 'Not specified',
    accessLocationNotes: row.access_location_notes || 'Not specified',
    submitterId: row.submitter_id || row.submitter_label || 'System',
    createdAt: row.created_at,
    lastUpdatedDate: row.last_updated_date || row.created_at,
    validationDate: row.validation_date || undefined,
  };
}

export function mapValidationRecordRow(row: any): ValidationRecord {
  return {
    id: row.id,
    biomassRecordId: row.biomass_record_id,
    validatorId: row.validator_id || row.validator_label || 'LGU Biomass Information Coordinator',
    decision: row.decision as RecordStatus,
    validationBasis: row.validation_basis,
    validationNotes: row.validation_notes,
    validationDate: row.validation_date,
  };
}

export function mapAggregationGroupRow(row: any): AggregationGroup {
  return {
    id: row.id,
    name: row.name,
    biomassTypeId: row.biomass_type_id,
    hubId: row.hub_id || undefined,
    status: row.status as AggregationStatus,
    notes: row.notes || undefined,
    createdBy: row.created_by || row.created_by_label || 'LGU Biomass Information Coordinator',
    createdAt: row.created_at,
    updatedAt: row.updated_at || row.created_at,
  };
}

export function mapAggregationMemberRow(row: any): AggregationMember {
  return {
    id: row.id,
    groupId: row.group_id,
    biomassRecordId: row.biomass_record_id,
    addedBy: row.added_by || row.added_by_label || 'LGU Biomass Information Coordinator',
    addedAt: row.added_at,
    isActive: Boolean(row.is_active),
  };
}

export function mapInquiryHistoryRow(row: any): InquiryHistory {
  return {
    id: row.id,
    inquiryId: row.inquiry_id,
    previousStatus: row.previous_status ? (row.previous_status as InquiryStatus) : undefined,
    newStatus: row.new_status as InquiryStatus,
    changedBy: row.changed_by || row.changed_by_label || 'User',
    changedAt: row.changed_at,
    notes: row.notes || undefined,
  };
}

export function mapInquiryRow(row: any, historyRows: InquiryHistory[] = []): Inquiry {
  const sortedHistory = [...historyRows].sort(
    (a, b) => new Date(b.changedAt).getTime() - new Date(a.changedAt).getTime()
  );

  return {
    id: row.id,
    buyerUserId: row.buyer_user_id || row.buyer_user_label || 'Buyer',
    targetType: row.target_type as 'RECORD' | 'GROUP',
    targetId: row.target_id,
    biomassTypeId: row.biomass_type_id,
    requestedQuantity: Number(row.requested_quantity),
    requestedUnit: row.requested_unit,
    intendedUse: row.intended_use || undefined,
    preferredAvailabilityPeriod: row.preferred_availability_period || undefined,
    additionalRequirements: row.additional_requirements || undefined,
    status: row.status as InquiryStatus,
    submittedAt: row.submitted_at,
    updatedAt: row.updated_at || row.submitted_at,
    closedAt: row.closed_at || undefined,
    history: sortedHistory,
  };
}

export function mapAuditLogRow(row: any): AuditLog {
  return {
    id: row.id,
    userId: row.user_label || row.user_id || 'System',
    action: row.action as SystemAction,
    entityType: row.entity_type,
    entityId: row.entity_id,
    previousState: row.previous_state || undefined,
    newState: row.new_state || undefined,
    notes: row.notes || undefined,
    details: row.details || undefined,
    timestamp: row.timestamp,
  };
}

function isValidUuid(value?: string): boolean {
  if (!value) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

// ============================================================================
// Data Access Layer Functions
// ============================================================================

export interface AgriCycleDataset {
  locations: Location[];
  organizations: Organization[];
  referenceData: ReferenceData[];
  sources: BiomassSource[];
  records: BiomassRecord[];
  validationRecords: ValidationRecord[];
  aggregationGroups: AggregationGroup[];
  aggregationMembers: AggregationMember[];
  inquiries: Inquiry[];
  auditLogs: AuditLog[];
  profiles: User[];
}

export interface PublicDashboardDataset {
  locations: Location[];
  referenceData: ReferenceData[];
  sources: BiomassSource[];
  records: BiomassRecord[];
  aggregationGroups: AggregationGroup[];
  aggregationMembers: AggregationMember[];
}

export async function fetchPublicDashboardDataFromSupabase(): Promise<PublicDashboardDataset> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('get_public_validated_overview');

  if (error) {
    throw new Error(`Failed to load public validated biomass overview: ${error.message}`);
  }

  const payload = (data || {}) as Record<string, any[]>;
  const rawRecords = Array.isArray(payload.records) ? payload.records : [];
  const rawSources = Array.isArray(payload.sources) ? payload.sources : [];
  const rawLocations = Array.isArray(payload.locations) ? payload.locations : [];
  const rawRefData = Array.isArray(payload.referenceData) ? payload.referenceData : [];
  const rawGroups = Array.isArray(payload.aggregationGroups) ? payload.aggregationGroups : [];
  const rawMembers = Array.isArray(payload.aggregationMembers) ? payload.aggregationMembers : [];

  const validatedRecords = rawRecords
    .map((row) =>
      mapBiomassRecordRow({
        ...row,
        submitter_id: undefined,
        submitter_label: 'Validated Public Record',
      })
    )
    .filter((r) => r.status === RecordStatus.VALIDATED);

  const sanitizedSources = rawSources.map((row) =>
    mapBiomassSourceRow({
      ...row,
      contact_person: '',
    })
  );

  const activeGroups = rawGroups
    .map((row) =>
      mapAggregationGroupRow({
        ...row,
        created_by: undefined,
        created_by_label: 'LGU Coordinator',
      })
    )
    .filter((g) => g.status === AggregationStatus.ACTIVE);

  const activeMembers = rawMembers
    .map((row) =>
      mapAggregationMemberRow({
        ...row,
        added_by: undefined,
        added_by_label: 'LGU Coordinator',
      })
    )
    .filter((m) => m.isActive);

  return {
    locations: rawLocations.map(mapLocationRow),
    referenceData: rawRefData.map(mapReferenceDataRow),
    sources: sanitizedSources,
    records: validatedRecords,
    aggregationGroups: activeGroups,
    aggregationMembers: activeMembers,
  };
}

export async function fetchAllDataFromSupabase(): Promise<AgriCycleDataset> {
  const client = getSupabaseClient();

  const [
    locRes,
    orgRes,
    refRes,
    srcRes,
    recRes,
    valRes,
    grpRes,
    memRes,
    inqRes,
    histRes,
    logRes,
    profRes,
  ] = await Promise.all([
    client
      .from('locations')
      .select('*')
      .order('region', { ascending: true, nullsFirst: false })
      .order('province', { ascending: true })
      .order('city', { ascending: true })
      .order('barangay', { ascending: true }),
    client.from('organizations').select('*').order('name', { ascending: true }),
    client.from('reference_data').select('*').order('category', { ascending: true }).order('label', { ascending: true }),
    client.from('biomass_sources').select('*').order('name', { ascending: true }),
    client.from('biomass_records').select('*').order('last_updated_date', { ascending: false }),
    client.from('validation_records').select('*').order('validation_date', { ascending: false }),
    client.from('aggregation_groups').select('*').order('updated_at', { ascending: false }),
    client.from('aggregation_members').select('*').order('added_at', { ascending: false }),
    client.from('inquiries').select('*').order('updated_at', { ascending: false }),
    client.from('inquiry_history').select('*').order('changed_at', { ascending: false }),
    client.from('audit_logs').select('*').order('timestamp', { ascending: false }).limit(200),
    client.from('profiles').select('*').order('created_at', { ascending: false }),
  ]);

  if (locRes.error) throw new Error(`Failed to load locations: ${locRes.error.message}`);
  if (orgRes.error) throw new Error(`Failed to load organizations: ${orgRes.error.message}`);
  if (refRes.error) throw new Error(`Failed to load reference data: ${refRes.error.message}`);
  if (srcRes.error) throw new Error(`Failed to load biomass sources: ${srcRes.error.message}`);
  if (recRes.error) throw new Error(`Failed to load biomass records: ${recRes.error.message}`);
  if (valRes.error) throw new Error(`Failed to load validation records: ${valRes.error.message}`);
  if (grpRes.error) throw new Error(`Failed to load aggregation groups: ${grpRes.error.message}`);
  if (memRes.error) throw new Error(`Failed to load aggregation members: ${memRes.error.message}`);
  if (inqRes.error) throw new Error(`Failed to load inquiries: ${inqRes.error.message}`);

  const historyByInquiry = new Map<string, InquiryHistory[]>();
  (histRes.data || []).forEach((row) => {
    const mapped = mapInquiryHistoryRow(row);
    const list = historyByInquiry.get(mapped.inquiryId) || [];
    list.push(mapped);
    historyByInquiry.set(mapped.inquiryId, list);
  });

  return {
    locations: (locRes.data || []).map(mapLocationRow),
    organizations: (orgRes.data || []).map(mapOrganizationRow),
    referenceData: (refRes.data || []).map(mapReferenceDataRow),
    sources: (srcRes.data || []).map(mapBiomassSourceRow),
    records: (recRes.data || []).map(mapBiomassRecordRow),
    validationRecords: (valRes.data || []).map(mapValidationRecordRow),
    aggregationGroups: (grpRes.data || []).map(mapAggregationGroupRow),
    aggregationMembers: (memRes.data || []).map(mapAggregationMemberRow),
    inquiries: (inqRes.data || []).map((row) => mapInquiryRow(row, historyByInquiry.get(row.id) || [])),
    auditLogs: (logRes.data || []).map(mapAuditLogRow),
    profiles: (profRes.data || []).map(mapProfileRow),
  };
}

export async function fetchUserProfileFromSupabase(
  userId: string,
  email?: string
): Promise<User | null> {
  if (!isSupabaseConfigured || !supabase) return null;

  const { data, error } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle();

  if (error) {
    console.error('Error fetching profile:', error.message);
    throw new Error(`Could not load user profile: ${error.message}`);
  }

  if (data) {
    return mapProfileRow(data);
  }

  // If the auth trigger hasn't inserted the row yet, client fallback may ONLY initialize a BUYER profile.
  if (email) {
    const defaultName = email.split('@')[0];
    const { data: inserted, error: insertError } = await supabase
      .from('profiles')
      .insert({
        id: userId,
        name: defaultName,
        email,
        role: Role.BUYER,
      })
      .select('*')
      .single();

    if (insertError) {
      const { data: recheckData } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      if (recheckData) return mapProfileRow(recheckData);

      console.error('Error creating initial profile:', insertError.message);
      return null;
    }
    return mapProfileRow(inserted);
  }

  return null;
}

export interface ProfileUpdateInput {
  name?: string;
  contactPhone?: string;
  organizationName?: string;
  positionTitle?: string;
  avatarUrl?: string;
}

export async function updateOwnProfileInSupabase(
  userId: string,
  updates: ProfileUpdateInput
): Promise<User> {
  const client = getSupabaseClient();
  const { data, error } = await client.rpc('update_own_profile', {
    p_name: updates.name ?? null,
    p_contact_phone: updates.contactPhone ?? null,
    p_organization_name: updates.organizationName ?? null,
    p_position_title: updates.positionTitle ?? null,
    p_avatar_url: updates.avatarUrl ?? null,
  });

  if (!error && data) {
    return mapProfileRow(data);
  }

  // Fallback direct RLS-protected update on permitted personal fields only
  const payload: Record<string, any> = { updated_at: new Date().toISOString() };
  if (updates.name !== undefined) payload.name = updates.name.trim();
  if (updates.contactPhone !== undefined) payload.contact_phone = updates.contactPhone.trim() || null;
  if (updates.organizationName !== undefined) payload.organization_name = updates.organizationName.trim() || null;
  if (updates.positionTitle !== undefined) payload.position_title = updates.positionTitle.trim() || null;
  if (updates.avatarUrl !== undefined) payload.avatar_url = updates.avatarUrl || null;

  const { data: row, error: updateErr } = await client
    .from('profiles')
    .update(payload)
    .eq('id', userId)
    .select('*')
    .single();

  if (updateErr) {
    throw new Error(updateErr.message || 'Failed to update profile details.');
  }
  return mapProfileRow(row);
}

export async function recordUserLoginInSupabase(): Promise<string | null> {
  if (!isSupabaseConfigured || !supabase) return null;
  try {
    const { data, error } = await supabase.rpc('record_user_login');
    if (error) return null;
    return data ? String(data) : null;
  } catch {
    return null;
  }
}

export async function createLocationInSupabase(
  location: Omit<Location, 'id'> & { id?: string },
  user?: User
): Promise<Location> {
  if (
    user &&
    !hasPermission(user.role, Permission.MANAGE_BIOMASS_RECORDS) &&
    !hasPermission(user.role, Permission.MANAGE_MAP_INFO)
  ) {
    throw new Error('Unauthorized: Only LGU Biomass Information Coordinators may register source locations.');
  }

  const cleanRegion = normalizeRegionName(location.region);
  const cleanProvince = normalizeLocationPart(location.province);
  const cleanCity = normalizeLocationPart(location.city);
  const cleanBarangay = normalizeLocationPart(location.barangay);

  if (!cleanRegion || !cleanProvince || !cleanCity || !cleanBarangay) {
    throw new Error('Complete administrative location (Region, Province, City/Municipality, Barangay) is required.');
  }

  const client = getSupabaseClient();

  // Check for existing matching location across full hierarchy (never match on barangay alone)
  const { data: candidates, error: lookupError } = await client
    .from('locations')
    .select('*')
    .ilike('barangay', cleanBarangay)
    .ilike('city', cleanCity)
    .ilike('province', cleanProvince);

  if (!lookupError && candidates && candidates.length > 0) {
    const exactMatch = candidates.find((row) =>
      isSameLocationHierarchy(mapLocationRow(row), {
        region: cleanRegion,
        province: cleanProvince,
        city: cleanCity,
        barangay: cleanBarangay,
      })
    );

    if (exactMatch) {
      // If existing location lacked coordinates and new coordinates were supplied, fill them in
      if (
        location.coordinates &&
        (exactMatch.latitude === null || exactMatch.latitude === undefined || exactMatch.longitude === null || exactMatch.longitude === undefined)
      ) {
        const { data: updated, error: updateErr } = await client
          .from('locations')
          .update({
            latitude: location.coordinates.lat,
            longitude: location.coordinates.lng,
            coordinate_precision: location.coordinatePrecision || 'EXACT_SITE',
            region: exactMatch.region || cleanRegion,
          })
          .eq('id', exactMatch.id)
          .select('*')
          .single();
        if (!updateErr && updated) {
          return mapLocationRow(updated);
        }
      }
      return mapLocationRow(exactMatch);
    }
  }

  // Prefer RPC find_or_create_location when available; fall back to direct insert if migration not yet applied
  const { data: rpcData, error: rpcError } = await client.rpc('find_or_create_location', {
    p_region: cleanRegion,
    p_province: cleanProvince,
    p_city: cleanCity,
    p_barangay: cleanBarangay,
    p_latitude: location.coordinates?.lat ?? null,
    p_longitude: location.coordinates?.lng ?? null,
    p_coordinate_precision: location.coordinates ? (location.coordinatePrecision || 'EXACT_SITE') : null,
  });

  if (!rpcError && rpcData) {
    return mapLocationRow(rpcData);
  }

  const payload: Record<string, any> = {
    region: cleanRegion,
    province: cleanProvince,
    city: cleanCity,
    barangay: cleanBarangay,
    latitude: location.coordinates?.lat ?? null,
    longitude: location.coordinates?.lng ?? null,
    coordinate_precision: location.coordinates ? (location.coordinatePrecision || 'EXACT_SITE') : null,
  };
  if (location.id) payload.id = location.id;

  const { data, error } = await client.from('locations').insert(payload).select('*').single();
  if (error) throw new Error(`Failed to create location: ${error.message}`);
  return mapLocationRow(data);
}

export async function updateLocationCoordinatesInSupabase(
  locationId: string,
  lat: number | null,
  lng: number | null,
  user: User
): Promise<Location> {
  if (!hasPermission(user.role, Permission.MANAGE_MAP_INFO)) {
    throw new Error('Unauthorized: Only LGU Biomass Information Coordinators may update GIS source coordinates.');
  }

  const client = getSupabaseClient();
  const { data, error } = await client
    .from('locations')
    .update({
      latitude: lat,
      longitude: lng,
      coordinate_precision: lat !== null && lng !== null ? 'EXACT_SITE' : null,
    })
    .eq('id', locationId)
    .select('*')
    .single();

  if (error) throw new Error(`Failed to update location coordinates: ${error.message}`);
  return mapLocationRow(data);
}

export async function createOrganizationInSupabase(
  org: Omit<Organization, 'id'> & { id?: string },
  user?: User
): Promise<Organization> {
  if (user && !hasPermission(user.role, Permission.MANAGE_SYSTEM_SETTINGS)) {
    throw new Error('Unauthorized: Only Administrators may manage organization settings.');
  }

  const client = getSupabaseClient();
  const payload: Record<string, any> = {
    name: org.name,
    type: org.type,
    location_id: org.locationId || null,
  };
  if (org.id && isValidUuid(org.id)) payload.id = org.id;

  const { data, error } = await client.from('organizations').insert(payload).select('*').single();
  if (error) throw new Error(`Failed to create organization: ${error.message}`);
  return mapOrganizationRow(data);
}

export async function createSourceInSupabase(
  source: Omit<BiomassSource, 'id'> & { id?: string },
  user: User
): Promise<BiomassSource> {
  if (!hasPermission(user.role, Permission.REGISTER_BIOMASS_SOURCE)) {
    throw new Error('Unauthorized: Only LGU Biomass Information Coordinators may register biomass sources.');
  }

  const client = getSupabaseClient();
  const payload: Record<string, any> = {
    name: source.name,
    type: source.type,
    location_id: source.locationId,
    contact_person: source.contactPerson,
    cooperative_id: source.cooperativeId || null,
    created_by: isValidUuid(user.id) ? user.id : null,
  };
  if (source.id) payload.id = source.id;

  const { data, error } = await client.from('biomass_sources').insert(payload).select('*').single();
  if (error) throw new Error(`Failed to register biomass source: ${error.message}`);
  return mapBiomassSourceRow(data);
}

export async function updateSourceInSupabase(
  id: string,
  updates: Partial<BiomassSource>,
  user: User
): Promise<BiomassSource> {
  if (!hasPermission(user.role, Permission.REGISTER_BIOMASS_SOURCE)) {
    throw new Error('Unauthorized: Only LGU Biomass Information Coordinators may update biomass sources.');
  }

  const client = getSupabaseClient();
  const dbUpdates: Record<string, any> = {};
  if (updates.name !== undefined) dbUpdates.name = updates.name;
  if (updates.type !== undefined) dbUpdates.type = updates.type;
  if (updates.locationId !== undefined) dbUpdates.location_id = updates.locationId;
  if (updates.contactPerson !== undefined) dbUpdates.contact_person = updates.contactPerson;

  const { data, error } = await client
    .from('biomass_sources')
    .update(dbUpdates)
    .eq('id', id)
    .select('*')
    .single();

  if (error) throw new Error(`Failed to update biomass source: ${error.message}`);
  return mapBiomassSourceRow(data);
}

export async function createBiomassRecordInSupabase(
  record: Omit<BiomassRecord, 'id' | 'createdAt' | 'lastUpdatedDate'> & { id?: string },
  user: User
): Promise<BiomassRecord> {
  if (!hasPermission(user.role, Permission.MANAGE_BIOMASS_RECORDS)) {
    throw new Error('Unauthorized: Only LGU Biomass Information Coordinators may create biomass records.');
  }

  const client = getSupabaseClient();
  const reserved = record.reservedQuantity ?? 0;
  const remaining =
    record.remainingQuantity !== undefined ? record.remainingQuantity : Math.max(0, record.quantity - reserved);

  const payload: Record<string, any> = {
    biomass_type_id: record.biomassTypeId,
    quantity: record.quantity,
    original_unit: record.originalUnit,
    source_id: record.sourceId,
    location_id: record.locationId,
    status: record.status === RecordStatus.DRAFT ? RecordStatus.DRAFT : RecordStatus.SUBMITTED,
    is_theoretical_estimate: Boolean(record.isTheoreticalEstimate),
    availability_period_start: record.availabilityPeriodStart || null,
    availability_period_end: record.availabilityPeriodEnd || null,
    current_use: record.currentUse,
    current_use_quantity: record.currentUseQuantity ?? 0,
    external_availability: record.externalAvailability || 'AVAILABLE_TO_OTHERS',
    reserved_quantity: reserved,
    remaining_quantity: remaining,
    condition: record.condition,
    condition_note: record.conditionNote || '',
    storage: record.storage,
    access_location_notes: record.accessLocationNotes,
    submitter_id: isValidUuid(user.id) ? user.id : null,
    submitter_label: user.name || user.email || user.id,
  };

  const { data, error } = await client.from('biomass_records').insert(payload).select('*').single();
  if (error) throw new Error(`Failed to create biomass record: ${error.message}`);

  return mapBiomassRecordRow(data);
}

export async function updateBiomassRecordInSupabase(
  id: string,
  updates: Partial<BiomassRecord>,
  user: User,
  _action: SystemAction = SystemAction.UPDATE
): Promise<BiomassRecord> {
  if (!hasPermission(user.role, Permission.MANAGE_BIOMASS_RECORDS)) {
    throw new Error('Unauthorized: Only LGU Biomass Information Coordinators may edit biomass records.');
  }

  const client = getSupabaseClient();

  const dbUpdates: Record<string, any> = {
    last_updated_date: new Date().toISOString(),
  };

  if (updates.status !== undefined) dbUpdates.status = updates.status;
  if (updates.quantity !== undefined) dbUpdates.quantity = updates.quantity;
  if (updates.reservedQuantity !== undefined) dbUpdates.reserved_quantity = updates.reservedQuantity;
  if (updates.remainingQuantity !== undefined) dbUpdates.remaining_quantity = updates.remainingQuantity;
  if (updates.condition !== undefined) dbUpdates.condition = updates.condition;
  if (updates.conditionNote !== undefined) dbUpdates.condition_note = updates.conditionNote;
  if (updates.storage !== undefined) dbUpdates.storage = updates.storage;
  if (updates.currentUse !== undefined) dbUpdates.current_use = updates.currentUse;
  if (updates.currentUseQuantity !== undefined) dbUpdates.current_use_quantity = updates.currentUseQuantity;
  if (updates.externalAvailability !== undefined) dbUpdates.external_availability = updates.externalAvailability;
  if (updates.availabilityPeriodStart !== undefined) dbUpdates.availability_period_start = updates.availabilityPeriodStart || null;
  if (updates.availabilityPeriodEnd !== undefined) dbUpdates.availability_period_end = updates.availabilityPeriodEnd || null;
  if (updates.accessLocationNotes !== undefined) dbUpdates.access_location_notes = updates.accessLocationNotes;
  if (updates.validationDate !== undefined) dbUpdates.validation_date = updates.validationDate;
  if (updates.isTheoreticalEstimate !== undefined) dbUpdates.is_theoretical_estimate = updates.isTheoreticalEstimate;

  const { data, error } = await client
    .from('biomass_records')
    .update(dbUpdates)
    .eq('id', id)
    .select('*')
    .single();

  if (error) throw new Error(`Failed to update biomass record: ${error.message}`);
  return mapBiomassRecordRow(data);
}

export async function submitValidationInSupabase(
  recordId: string,
  decision: RecordStatus,
  validationBasis: string,
  validationNotes: string,
  user: User
): Promise<ValidationRecord> {
  if (!canValidateRecords(user)) {
    throw new Error(
      'Unauthorized: Validation requires an active LGU Biomass Coordinator account with explicit validation authority.'
    );
  }

  const client = getSupabaseClient();

  const { data, error } = await client.rpc('submit_validation_decision', {
    p_record_id: recordId,
    p_decision: decision,
    p_basis: validationBasis,
    p_notes: validationNotes,
  });

  if (error) {
    throw new Error(error.message || 'Failed to submit validation decision.');
  }

  return mapValidationRecordRow(data);
}

export async function createAggregationGroupInSupabase(
  name: string,
  biomassTypeId: string,
  hubId: string | null | undefined,
  memberRecordIds: string[],
  user: User,
  notes?: string
): Promise<AggregationGroup> {
  if (!hasPermission(user.role, Permission.CREATE_AGGREGATION_GROUP)) {
    throw new Error('Unauthorized: Only LGU Biomass Information Coordinators may create aggregation groups.');
  }

  const client = getSupabaseClient();
  const sanitizedHubId = hubId && hubId.trim().length > 0 && isValidUuid(hubId.trim()) ? hubId.trim() : null;

  const { data, error } = await client.rpc('create_aggregation_group_with_members', {
    p_name: name,
    p_biomass_type_id: biomassTypeId,
    p_hub_id: sanitizedHubId,
    p_member_record_ids: memberRecordIds,
    p_notes: notes || null,
  });

  if (error) {
    throw new Error(error.message || 'Failed to create aggregation group.');
  }

  return mapAggregationGroupRow(data);
}

export async function submitInquiryInSupabase(
  input: {
    targetType: 'RECORD' | 'GROUP';
    targetId: string;
    biomassTypeId: string;
    requestedQuantity: number;
    requestedUnit: string;
    intendedUse?: string;
    preferredAvailabilityPeriod?: string;
    additionalRequirements?: string;
  },
  user: User
): Promise<Inquiry> {
  if (!hasPermission(user.role, Permission.SUBMIT_INQUIRY)) {
    throw new Error('Unauthorized: Only Buyer/Institutional Inquirer accounts may submit inquiries.');
  }

  const client = getSupabaseClient();

  const { data, error } = await client.rpc('submit_buyer_inquiry', {
    p_target_type: input.targetType,
    p_target_id: input.targetId,
    p_biomass_type_id: input.biomassTypeId,
    p_requested_quantity: input.requestedQuantity,
    p_requested_unit: input.requestedUnit,
    p_intended_use: input.intendedUse || null,
    p_preferred_period: input.preferredAvailabilityPeriod || null,
    p_additional_requirements: input.additionalRequirements || null,
  });

  if (error) {
    throw new Error(error.message || 'Failed to submit buyer inquiry.');
  }

  const initialHistory: InquiryHistory = {
    id: `inqh-${Date.now()}`,
    inquiryId: data.id,
    newStatus: InquiryStatus.SUBMITTED,
    changedBy: user.name || user.id,
    changedAt: data.submitted_at || new Date().toISOString(),
    notes: 'Initial inquiry submitted',
  };

  return mapInquiryRow(data, [initialHistory]);
}

export async function updateInquiryStatusInSupabase(
  inquiryId: string,
  newStatus: InquiryStatus,
  user: User,
  notes?: string
): Promise<void> {
  if (newStatus === InquiryStatus.WITHDRAWN) {
    if (!hasPermission(user.role, Permission.VIEW_OWN_INQUIRIES)) {
      throw new Error('Unauthorized: Only the inquiring Buyer may withdraw an inquiry.');
    }
  } else if (newStatus === InquiryStatus.ACCEPTED || newStatus === InquiryStatus.DECLINED) {
    if (!hasPermission(user.role, Permission.RESPOND_TO_INQUIRIES)) {
      throw new Error('Unauthorized: Only LGU Biomass Information Coordinators may accept or decline buyer inquiries.');
    }
  } else {
    throw new Error(`Unsupported inquiry status transition: ${newStatus}`);
  }

  const client = getSupabaseClient();

  const { error } = await client.rpc('update_inquiry_status_tx', {
    p_inquiry_id: inquiryId,
    p_new_status: newStatus,
    p_notes: notes || null,
  });

  if (error) {
    throw new Error(error.message || 'Failed to update inquiry status.');
  }
}

export async function updateUserRoleInSupabase(
  _email: string,
  _newRole: Role,
  _organizationId?: string,
  _actor?: User
): Promise<User> {
  throw new Error(
    'In-app user role administration has been retired. Role assignments are managed strictly through controlled database administration.'
  );
}

export async function setUserActiveStatusInSupabase(
  _email: string,
  _isActive: boolean,
  _actor?: User
): Promise<User> {
  throw new Error(
    'In-app account activation controls have been retired. Account status changes are managed strictly through controlled database administration.'
  );
}
