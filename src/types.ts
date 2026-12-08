export enum Role {
  /** @deprecated Retired role preserved only for historical record/audit compatibility */
  ADMINISTRATOR = 'ADMINISTRATOR',
  /** Active Role 1: LGU Biomass Coordinator */
  COORDINATOR = 'COORDINATOR',
  /** @deprecated Retired role preserved only for historical record/audit compatibility */
  LGU = 'LGU',
  /** Active Role 2: Buyer */
  BUYER = 'BUYER',
}

export type ActiveRole = Role.COORDINATOR | Role.BUYER;

/**
 * Separated Status Concepts (Prompt 0 Section D):
 * 1. ValidationStatus - verification workflow state
 * 2. AvailabilityStatus - source-reported material availability
 * 3. RecordCurrency - freshness / period validity of the record
 */
export type ValidationStatus =
  | 'Draft'
  | 'Pending Validation'
  | 'Under Review'
  | 'Validated'
  | 'Returned for Correction'
  | 'Rejected';

export type AvailabilityStatus =
  | 'Available'
  | 'Partly Available'
  | 'Unavailable'
  | 'Not Established';

export type RecordCurrency =
  | 'Current'
  | 'Requires Update'
  | 'Stale'
  | 'Expired';

export enum AggregationStatus {
  DRAFT = 'DRAFT',
  PROPOSED = 'PROPOSED',
  ACTIVE = 'ACTIVE',
  NEEDS_UPDATE = 'NEEDS_UPDATE',
  STALE = 'STALE',
  UNAVAILABLE = 'UNAVAILABLE',
  CLOSED = 'CLOSED',
  ARCHIVED = 'ARCHIVED',
}

export enum InquiryStatus {
  SUBMITTED = 'SUBMITTED',
  ACCEPTED = 'ACCEPTED',
  DECLINED = 'DECLINED',
  ACKNOWLEDGED = 'ACKNOWLEDGED',
  IN_DISCUSSION = 'IN_DISCUSSION',
  CLOSED = 'CLOSED',
  // Historical / extended statuses preserved for compatibility
  UNDER_REVIEW = 'UNDER_REVIEW',
  RESPONDED = 'RESPONDED',
  FOLLOW_UP = 'FOLLOW_UP',
  WITHDRAWN = 'WITHDRAWN',
  NO_LONGER_AVAILABLE = 'NO_LONGER_AVAILABLE',
  EXPIRED = 'EXPIRED',
}

export enum RecordStatus {
  DRAFT = 'DRAFT',
  SUBMITTED = 'SUBMITTED',
  UNDER_REVIEW = 'UNDER_REVIEW',
  VALIDATED = 'VALIDATED',
  RETURNED = 'RETURNED',
  REJECTED = 'REJECTED',
  STALE = 'STALE',
  UNAVAILABLE = 'UNAVAILABLE',
  UNSUITABLE = 'UNSUITABLE',
  RESERVED = 'RESERVED',
  ALREADY_USED = 'ALREADY_USED',
  ARCHIVED = 'ARCHIVED',
}

export enum SystemAction {
  CREATE = 'CREATE',
  UPDATE = 'UPDATE',
  SUBMIT = 'SUBMIT',
  REVIEW = 'REVIEW',
  VALIDATE = 'VALIDATE',
  REJECT = 'REJECT',
  RETURN = 'RETURN',
  MARK_STALE = 'MARK_STALE',
  MARK_UNAVAILABLE = 'MARK_UNAVAILABLE',
  INQUIRE = 'INQUIRE',
  ARCHIVE = 'ARCHIVE',
  CREATE_GROUP = 'CREATE_GROUP',
  UPDATE_STATUS = 'UPDATE_STATUS',
}

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  organizationId?: string;
  isActive?: boolean;
  avatarUrl?: string;
  contactPhone?: string;
  organizationName?: string;
  positionTitle?: string;
  lguOffice?: string;
  assignedScope?: string;
  validationAuthority?: boolean;
  lastLoginAt?: string;
}

export type CoordinatePrecision = 'EXACT_SITE' | 'BARANGAY_CENTROID';

export interface Location {
  id: string;
  region?: string;
  province: string;
  city: string;
  barangay: string;
  coordinates?: { lat: number; lng: number };
  coordinatePrecision?: CoordinatePrecision;
}

export interface BiomassSource {
  id: string;
  name: string;
  type: string;
  locationId: string;
  contactPerson: string;
  cooperativeId?: string;
}

export interface Organization {
  id: string;
  name: string;
  type: 'COOPERATIVE' | 'HUB' | 'LGU' | 'BUYER' | 'ADMIN';
  locationId?: string;
  officeAddress?: string; // Coordinator Office Location
  contactPhone?: string;
  contactEmail?: string;
}

export interface ReferenceData {
  id: string;
  category: 'BIOMASS_TYPE' | 'SOURCE_TYPE' | 'UNIT';
  code: string;
  label: string;
  description?: string;
  isActive: boolean;
}

export interface AggregationGroup {
  id: string;
  name: string;
  biomassTypeId: string;
  hubId?: string; // Optional hub / cooperative
  status: AggregationStatus;
  notes?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface AggregationMember {
  id: string;
  groupId: string;
  biomassRecordId: string;
  addedBy: string;
  addedAt: string;
  isActive: boolean;
}

export interface InquiryHistory {
  id: string;
  inquiryId: string;
  previousStatus?: InquiryStatus;
  newStatus: InquiryStatus;
  changedBy: string;
  changedAt: string;
  notes?: string;
}

export interface InquiryMessage {
  id: string;
  inquiryId: string;
  senderId: string;
  senderName: string;
  senderRole: Role;
  message: string;
  createdAt: string;
}

export interface Inquiry {
  id: string;
  buyerUserId: string;
  targetType: 'RECORD' | 'GROUP';
  targetId: string;
  biomassTypeId: string;
  requestedQuantity: number;
  requestedUnit: string;
  intendedUse?: string;
  preferredAvailabilityPeriod?: string;
  preferredCollectionDate?: string;
  preferredPickupTime?: string;
  additionalRequirements?: string;
  status: InquiryStatus;
  submittedAt: string;
  updatedAt: string;
  closedAt?: string;
  history: InquiryHistory[];
}

export interface BiomassRecord {
  id: string;
  biomassTypeId: string;
  biomassForm?: string;
  quantity: number;
  originalUnit: string;
  reportingBasis?: string;
  referencePeriod?: string;
  sourceId: string;
  locationId: string;
  contributorName?: string;
  
  // Status and tracing
  status: RecordStatus;
  externalAvailability?: 'AVAILABLE_TO_OTHERS' | 'NOT_AVAILABLE';
  isTheoreticalEstimate?: boolean; // Distinguish theoretical vs reported practical availability
  
  // Practical details
  availabilityPeriodStart?: string; // ISO date (optional)
  availabilityPeriodEnd?: string; // ISO date (optional)
  availabilityNotes?: string;
  currentUse: string;
  currentUseQuantity?: number;
  reservedQuantity?: number;
  remainingQuantity?: number;
  sourceReportedRemainingQuantity?: number;
  condition: string;
  conditionNote?: string;
  storage: string;
  accessLocationNotes: string;
  supportingEvidence?: string;
  
  // Feedback from validation
  rejectionReason?: string;
  returnReason?: string;

  // Audit stamps
  submitterId: string;
  createdAt: string; // ISO date
  lastUpdatedDate: string; // ISO date
  validationDate?: string; // ISO date
}

export interface ValidationRecord {
  id: string;
  biomassRecordId: string;
  validatorId: string;
  validatorOffice?: string;
  confirmedResponsibility?: boolean;
  decision: RecordStatus; // VALIDATED, RETURNED, REJECTED, UNAVAILABLE
  validationBasis: string;
  supportingEvidence?: string;
  validationNotes: string;
  validationDate: string; // ISO date
}

export interface AuditLog {
  id: string;
  userId: string;
  action: SystemAction;
  entityType: 'BiomassRecord' | 'User' | 'Inquiry' | 'Listing' | 'AggregationGroup' | 'ValidationRecord';
  entityId: string;
  previousState?: any;
  newState?: any;
  notes?: string;
  details?: string;
  timestamp: string; // ISO date
}

export interface SystemNotification {
  id: string;
  recipientUserId?: string;
  recipientRole?: Role;
  title: string;
  message: string;
  link?: string;
  isRead: boolean;
  createdAt: string;
  type:
    | 'RECORD_SUBMITTED'
    | 'RECORD_VALIDATED'
    | 'RECORD_RETURNED'
    | 'RECORD_REJECTED'
    | 'INQUIRY_SUBMITTED'
    | 'INQUIRY_RESPONDED'
    | 'INQUIRY_STATUS_CHANGED'
    | 'SYSTEM';
}
