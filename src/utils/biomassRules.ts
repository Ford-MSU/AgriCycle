import {
  AggregationGroup,
  AggregationStatus,
  AvailabilityStatus,
  BiomassRecord,
  BiomassSource,
  CoordinatePrecision,
  Location,
  RecordCurrency,
  RecordStatus,
  ReferenceData,
  ValidationStatus,
} from '../types';

export const NOT_ESTABLISHED_QTY_EXPLANATION =
  'Not Established — incompatible or insufficient quantity information.';

export interface RemainingQuantityResult {
  quantity: number | null;
  unitCode: string;
  unitLabel: string;
  isEstablished: boolean;
  explanation: string;
}

export interface RecordEligibilityEvaluation {
  validationStatus: ValidationStatus;
  availabilityStatus: AvailabilityStatus;
  recordCurrency: RecordCurrency;
  remainingQuantity: RemainingQuantityResult;
  isPubliclyVisible: boolean;
  isBuyerEligible: boolean;
  isCoordinatorOperational: boolean;
  ineligibilityReasons: string[];
}

export interface AggregationCompatibilityResult {
  isCompatible: boolean;
  reasons: string[];
  canonicalUnitCode: string | null;
  canonicalUnitLabel: string | null;
  totalRemainingQuantity: number | null;
  explanation: string;
}

const VALID_CANONICAL_UNIT_CODES = new Set(['MT', 'KG', 'BAGS_50KG', 'TRUCKLOADS']);

export function resolveUnitMetadata(
  unitIdOrCode?: string,
  referenceData: ReferenceData[] = []
): { code: string; label: string; isRecognized: boolean } {
  if (!unitIdOrCode || !unitIdOrCode.trim()) {
    return { code: '', label: 'Unspecified unit', isRecognized: false };
  }

  const trimmed = unitIdOrCode.trim();
  const unitRef = referenceData.find(
    (r) =>
      r.category === 'UNIT' &&
      (r.id === trimmed ||
        r.code.toLowerCase() === trimmed.toLowerCase() ||
        r.label.toLowerCase() === trimmed.toLowerCase())
  );

  if (unitRef) {
    return {
      code: unitRef.code.toUpperCase(),
      label: unitRef.label,
      isRecognized: true,
    };
  }

  const upper = trimmed.toUpperCase();
  if (VALID_CANONICAL_UNIT_CODES.has(upper) || upper.includes('TON') || upper.includes('KG')) {
    return { code: upper, label: trimmed, isRecognized: true };
  }

  return { code: upper, label: trimmed, isRecognized: false };
}

/**
 * Derive Validation Status independently from Availability and Currency (Prompt 0 Section D).
 */
export function deriveValidationStatus(record: BiomassRecord): ValidationStatus {
  switch (record.status) {
    case RecordStatus.DRAFT:
      return 'Draft';
    case RecordStatus.SUBMITTED:
      return 'Pending Validation';
    case RecordStatus.UNDER_REVIEW:
      return 'Under Review';
    case RecordStatus.RETURNED:
      return 'Returned for Correction';
    case RecordStatus.REJECTED:
    case RecordStatus.UNSUITABLE:
      return 'Rejected';
    case RecordStatus.VALIDATED:
    case RecordStatus.STALE:
    case RecordStatus.UNAVAILABLE:
    case RecordStatus.RESERVED:
    case RecordStatus.ALREADY_USED:
    case RecordStatus.ARCHIVED:
      // Note: if validationDate is present on a record that later became stale/unavailable,
      // it was previously validated; otherwise if never validated, treat as Pending Validation.
      if (record.status === RecordStatus.VALIDATED || Boolean(record.validationDate)) {
        return 'Validated';
      }
      return 'Pending Validation';
    default:
      return 'Pending Validation';
  }
}

/**
 * Derive Record Currency independently (Current, Requires Update, Stale, Expired).
 */
export function deriveRecordCurrency(
  record: BiomassRecord,
  referenceNow: Date = new Date()
): RecordCurrency {
  if (record.status === RecordStatus.STALE) {
    return 'Stale';
  }

  const nowMs = referenceNow.getTime();
  if (record.availabilityPeriodEnd) {
    const endMs = new Date(record.availabilityPeriodEnd).getTime();
    if (!Number.isNaN(endMs) && endMs < nowMs) {
      return 'Expired';
    }
  }

  if (record.status === RecordStatus.RETURNED) {
    return 'Requires Update';
  }

  const lastUpdateStr = record.lastUpdatedDate || record.createdAt;
  if (lastUpdateStr) {
    const updatedMs = new Date(lastUpdateStr).getTime();
    if (!Number.isNaN(updatedMs)) {
      const daysSinceUpdate = (nowMs - updatedMs) / (1000 * 60 * 60 * 24);
      if (daysSinceUpdate > 90) {
        return 'Stale';
      }
      if (daysSinceUpdate > 60) {
        return 'Requires Update';
      }
    }
  }

  return 'Current';
}

/**
 * Calculate Remaining Reported Quantity ONLY when values are compatible and non-contradictory.
 * Preserves source-reported quantities without silent conversions across incompatible bases.
 */
export function calculateRemainingReportedQuantity(
  record: BiomassRecord,
  referenceData: ReferenceData[] = []
): RemainingQuantityResult {
  const unitMeta = resolveUnitMetadata(record.originalUnit, referenceData);

  if (!unitMeta.isRecognized) {
    return {
      quantity: null,
      unitCode: unitMeta.code,
      unitLabel: unitMeta.label,
      isEstablished: false,
      explanation: NOT_ESTABLISHED_QTY_EXPLANATION,
    };
  }

  const totalReported = Number(record.quantity);
  if (!Number.isFinite(totalReported) || totalReported < 0) {
    return {
      quantity: null,
      unitCode: unitMeta.code,
      unitLabel: unitMeta.label,
      isEstablished: false,
      explanation: NOT_ESTABLISHED_QTY_EXPLANATION,
    };
  }

  if (record.availabilityPeriodStart && record.availabilityPeriodEnd) {
    const startMs = new Date(record.availabilityPeriodStart).getTime();
    const endMs = new Date(record.availabilityPeriodEnd).getTime();
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < startMs) {
      return {
        quantity: null,
        unitCode: unitMeta.code,
        unitLabel: unitMeta.label,
        isEstablished: false,
        explanation: NOT_ESTABLISHED_QTY_EXPLANATION,
      };
    }
  }

  const usedQty = record.currentUseQuantity !== undefined ? Number(record.currentUseQuantity) : 0;
  const reservedQty = record.reservedQuantity !== undefined ? Number(record.reservedQuantity) : 0;

  if (!Number.isFinite(usedQty) || usedQty < 0 || !Number.isFinite(reservedQty) || reservedQty < 0) {
    return {
      quantity: null,
      unitCode: unitMeta.code,
      unitLabel: unitMeta.label,
      isEstablished: false,
      explanation: NOT_ESTABLISHED_QTY_EXPLANATION,
    };
  }

  if (usedQty + reservedQty > totalReported) {
    return {
      quantity: null,
      unitCode: unitMeta.code,
      unitLabel: unitMeta.label,
      isEstablished: false,
      explanation: NOT_ESTABLISHED_QTY_EXPLANATION,
    };
  }

  // If explicit remainingQuantity was supplied, ensure it is valid and consistent
  if (record.remainingQuantity !== undefined && record.remainingQuantity !== null) {
    const explicitRem = Number(record.remainingQuantity);
    if (!Number.isFinite(explicitRem) || explicitRem < 0 || explicitRem > totalReported) {
      return {
        quantity: null,
        unitCode: unitMeta.code,
        unitLabel: unitMeta.label,
        isEstablished: false,
        explanation: NOT_ESTABLISHED_QTY_EXPLANATION,
      };
    }
    return {
      quantity: Math.round(explicitRem * 100) / 100,
      unitCode: unitMeta.code,
      unitLabel: unitMeta.label,
      isEstablished: true,
      explanation: `${explicitRem.toLocaleString()} ${unitMeta.label} remaining reported`,
    };
  }

  const computed = Math.max(0, totalReported - usedQty - reservedQty);
  return {
    quantity: Math.round(computed * 100) / 100,
    unitCode: unitMeta.code,
    unitLabel: unitMeta.label,
    isEstablished: true,
    explanation: `${computed.toLocaleString()} ${unitMeta.label} remaining reported`,
  };
}

/**
 * Derive source-reported Availability Status cleanly.
 */
export function deriveAvailabilityStatus(
  record: BiomassRecord,
  referenceData: ReferenceData[] = []
): AvailabilityStatus {
  if (
    record.status === RecordStatus.UNAVAILABLE ||
    record.status === RecordStatus.ALREADY_USED ||
    record.status === RecordStatus.ARCHIVED ||
    record.externalAvailability === 'NOT_AVAILABLE'
  ) {
    return 'Unavailable';
  }

  const remaining = calculateRemainingReportedQuantity(record, referenceData);
  if (!remaining.isEstablished || remaining.quantity === null) {
    return 'Not Established';
  }

  if (remaining.quantity <= 0) {
    return 'Unavailable';
  }

  const totalReported = Number(record.quantity);
  if (
    remaining.quantity < totalReported ||
    (record.reservedQuantity ?? 0) > 0 ||
    (record.currentUseQuantity ?? 0) > 0
  ) {
    return 'Partly Available';
  }

  return 'Available';
}

/**
 * Central eligibility evaluator used consistently across Public, Buyer, Coordinator, GIS, Aggregation, and Reports.
 */
export function evaluateRecordEligibility(
  record: BiomassRecord,
  referenceData: ReferenceData[] = [],
  source?: BiomassSource,
  location?: Location,
  referenceNow: Date = new Date()
): RecordEligibilityEvaluation {
  const validationStatus = deriveValidationStatus(record);
  const recordCurrency = deriveRecordCurrency(record, referenceNow);
  const remainingQuantity = calculateRemainingReportedQuantity(record, referenceData);
  const availabilityStatus = deriveAvailabilityStatus(record, referenceData);

  const ineligibilityReasons: string[] = [];

  if (validationStatus !== 'Validated' || record.status !== RecordStatus.VALIDATED) {
    ineligibilityReasons.push(`Validation status is ${validationStatus}`);
  }
  if (record.isTheoreticalEstimate) {
    ineligibilityReasons.push('Record is marked as a theoretical estimate');
  }
  if (recordCurrency === 'Expired' || recordCurrency === 'Stale') {
    ineligibilityReasons.push(`Record currency is ${recordCurrency}`);
  }
  if (availabilityStatus === 'Unavailable' || availabilityStatus === 'Not Established') {
    ineligibilityReasons.push(`Availability status is ${availabilityStatus}`);
  }
  if (!remainingQuantity.isEstablished || (remainingQuantity.quantity ?? 0) <= 0) {
    ineligibilityReasons.push('Remaining reported quantity is not established or zero');
  }
  if (!record.availabilityPeriodEnd) {
    ineligibilityReasons.push('Availability period end date is missing');
  }
  if (source === null || (source === undefined && !record.sourceId)) {
    ineligibilityReasons.push('Source information is incomplete');
  }
  if (location === null || (location === undefined && !record.locationId)) {
    ineligibilityReasons.push('Location information is incomplete');
  }

  // Public visibility: approved validated records that are not rejected/returned/draft/pending
  const isPubliclyVisible =
    record.status === RecordStatus.VALIDATED &&
    validationStatus === 'Validated';

  // Available for Inquiry (Buyer eligible): strict intersection of all eligibility gates
  const isBuyerEligible = ineligibilityReasons.length === 0;

  // Coordinator operational visibility
  const isCoordinatorOperational = record.status !== RecordStatus.ARCHIVED;

  return {
    validationStatus,
    availabilityStatus,
    recordCurrency,
    remainingQuantity,
    isPubliclyVisible,
    isBuyerEligible,
    isCoordinatorOperational,
    ineligibilityReasons,
  };
}

export function isPubliclyVisibleRecord(record: BiomassRecord): boolean {
  return record.status === RecordStatus.VALIDATED && deriveValidationStatus(record) === 'Validated';
}

export function isBuyerEligibleListing(
  record: BiomassRecord,
  referenceData: ReferenceData[] = [],
  referenceNow: Date = new Date()
): boolean {
  return evaluateRecordEligibility(record, referenceData, undefined, undefined, referenceNow).isBuyerEligible;
}

export function isCoordinatorOperationalRecord(record: BiomassRecord): boolean {
  return record.status !== RecordStatus.ARCHIVED;
}

export function generalizeCoordinates(
  lat: number,
  lng: number,
  _precision?: CoordinatePrecision
): [number, number] {
  // Generalize coordinates to ~1.1km grid centroid so private exact coordinates are never exposed to Public/Buyers
  return [Math.round(lat * 100) / 100, Math.round(lng * 100) / 100];
}

export interface AggregationMemberAnalysis {
  record: BiomassRecord;
  evaluation: RecordEligibilityEvaluation;
  isIncludedInCurrentTotal: boolean;
  exclusionReason?: string;
}

export interface AggregationGroupMonitoringResult {
  monitoringStatus: 'Active' | 'Needs Review' | 'Inactive';
  effectiveGroupStatus: AggregationStatus;
  statusReason?: string;
  compatibility: AggregationCompatibilityResult;
  historicalReportedTotal: number | null;
  currentEligibleTotal: number | null;
  unitLabel: string;
  unitCode: string | null;
  memberAnalyses: AggregationMemberAnalysis[];
  reportingPeriodLabel: string;
}

/**
 * Evaluate compatibility for Information-Based Aggregation across multiple records (Prompt 9B).
 */
export function evaluateAggregationCompatibility(
  records: BiomassRecord[],
  referenceData: ReferenceData[] = [],
  referenceNow: Date = new Date()
): AggregationCompatibilityResult {
  if (!records || records.length === 0) {
    return {
      isCompatible: false,
      reasons: ['No records selected for aggregation.'],
      canonicalUnitCode: null,
      canonicalUnitLabel: null,
      totalRemainingQuantity: null,
      explanation: NOT_ESTABLISHED_QTY_EXPLANATION,
    };
  }

  const reasons: string[] = [];
  const biomassTypes = new Set(records.map((r) => r.biomassTypeId));
  if (biomassTypes.size > 1) {
    reasons.push('Records have different biomass types.');
  }

  // Check explicitly specified biomass forms for compatibility
  const forms = new Set(
    records
      .map((r) => r.biomassForm?.trim().toLowerCase())
      .filter((f): f is string => Boolean(f))
  );
  if (forms.size > 1) {
    reasons.push('Records specify incompatible biomass forms.');
  }

  // Check measurement unit compatibility (no silent cross-unit aggregation)
  const unitMetas = records.map((r) => resolveUnitMetadata(r.originalUnit, referenceData));
  const unitCodes = new Set(unitMetas.map((u) => u.code));
  if (unitMetas.some((u) => !u.isRecognized) || unitCodes.size !== 1) {
    reasons.push('Measurement units are missing or incompatible across selected records.');
  }

  // Check quantity reporting basis compatibility when multiple records declare a reporting basis
  const bases = new Set(
    records
      .map((r) => r.reportingBasis?.trim().toLowerCase())
      .filter((b): b is string => Boolean(b))
  );
  if (bases.size > 1) {
    reasons.push('Records use incompatible quantity reporting bases (e.g., per-harvest vs annual estimate).');
  }

  // Check reference/reporting period compatibility when multiple records declare distinct periods
  const refPeriods = new Set(
    records
      .map((r) => r.referencePeriod?.trim().toLowerCase())
      .filter((p): p is string => Boolean(p))
  );
  if (refPeriods.size > 1) {
    reasons.push('Records belong to incompatible reporting or reference periods.');
  }

  // Check duplicate record IDs or overlapping identical source + type + window declarations
  const seenIds = new Set<string>();
  const seenSourceSignatures = new Set<string>();
  records.forEach((rec) => {
    if (seenIds.has(rec.id)) {
      reasons.push(`Duplicate record ${rec.id} cannot be counted twice.`);
    }
    seenIds.add(rec.id);

    const sig = `${rec.sourceId}|${rec.biomassTypeId}|${rec.availabilityPeriodStart || ''}|${rec.availabilityPeriodEnd || ''}|${rec.referencePeriod || ''}`;
    if (rec.referencePeriod && seenSourceSignatures.has(sig)) {
      reasons.push(`Overlapping reported quantities from the same source for ${rec.referencePeriod}.`);
    }
    seenSourceSignatures.add(sig);
  });

  let totalRemaining = 0;
  records.forEach((rec) => {
    const evaluation = evaluateRecordEligibility(rec, referenceData, undefined, undefined, referenceNow);
    if (!evaluation.isBuyerEligible) {
      reasons.push(`Record ${rec.id} is not eligible (${evaluation.ineligibilityReasons[0] || 'ineligible'}).`);
    } else if (evaluation.remainingQuantity.quantity !== null) {
      totalRemaining += evaluation.remainingQuantity.quantity;
    }
  });

  if (reasons.length > 0) {
    return {
      isCompatible: false,
      reasons: Array.from(new Set(reasons)),
      canonicalUnitCode: unitCodes.size === 1 ? unitMetas[0].code : null,
      canonicalUnitLabel: unitCodes.size === 1 ? unitMetas[0].label : null,
      totalRemainingQuantity: null,
      explanation: NOT_ESTABLISHED_QTY_EXPLANATION,
    };
  }

  const rounded = Math.round(totalRemaining * 100) / 100;
  return {
    isCompatible: true,
    reasons: [],
    canonicalUnitCode: unitMetas[0].code,
    canonicalUnitLabel: unitMetas[0].label,
    totalRemainingQuantity: rounded,
    explanation: `${rounded.toLocaleString()} ${unitMetas[0].label} consolidated remaining`,
  };
}

/**
 * Evaluate group monitoring status, historical consolidated reported quantity vs current eligible consolidated availability (Prompt 9C & 9D).
 */
export function deriveAggregationGroupMonitoring(
  group: AggregationGroup,
  memberRecords: BiomassRecord[],
  referenceData: ReferenceData[] = [],
  referenceNow: Date = new Date()
): AggregationGroupMonitoringResult {
  const unitMetas = memberRecords.map((r) => resolveUnitMetadata(r.originalUnit, referenceData));
  const unitCodes = new Set(unitMetas.map((u) => u.code).filter(Boolean));
  const singleUnitCode = unitCodes.size === 1 ? unitMetas[0].code : null;
  const singleUnitLabel = unitCodes.size === 1 ? unitMetas[0].label : unitCodes.size > 1 ? 'Mixed Units' : 'Unspecified';

  const memberAnalyses: AggregationMemberAnalysis[] = memberRecords.map((rec) => {
    const evaluation = evaluateRecordEligibility(rec, referenceData, undefined, undefined, referenceNow);
    const isEligible = evaluation.isBuyerEligible;
    return {
      record: rec,
      evaluation,
      isIncludedInCurrentTotal: isEligible && singleUnitCode !== null,
      exclusionReason: isEligible
        ? singleUnitCode === null
          ? 'Excluded: incompatible measurement unit across group members'
          : undefined
        : evaluation.ineligibilityReasons.join('; '),
    };
  });

  const eligibleMembers = memberAnalyses
    .filter((a) => a.evaluation.isBuyerEligible)
    .map((a) => a.record);

  const compatibility = evaluateAggregationCompatibility(eligibleMembers, referenceData, referenceNow);

  // Historical reported total sums originally reported quantities when units match
  let historicalReportedTotal: number | null = null;
  if (singleUnitCode && memberRecords.length > 0) {
    const sumHist = memberRecords.reduce((acc, r) => acc + (Number(r.quantity) || 0), 0);
    historicalReportedTotal = Math.round(sumHist * 100) / 100;
  }

  // Current eligible total requires at least one eligible compatible member and passes group-wide compatibility on eligible subset
  let currentEligibleTotal: number | null = null;
  if (compatibility.isCompatible && compatibility.totalRemainingQuantity !== null) {
    currentEligibleTotal = compatibility.totalRemainingQuantity;
  }

  // Derive reporting/availability window summary
  const starts = memberRecords.map((r) => r.availabilityPeriodStart).filter(Boolean) as string[];
  const ends = memberRecords.map((r) => r.availabilityPeriodEnd).filter(Boolean) as string[];
  const minStart = starts.length > 0 ? starts.slice().sort()[0] : undefined;
  const maxEnd = ends.length > 0 ? ends.slice().sort()[ends.length - 1] : undefined;
  const refPeriodLabels = Array.from(
    new Set(memberRecords.map((r) => r.referencePeriod).filter(Boolean) as string[])
  );
  const reportingPeriodLabel =
    refPeriodLabels.length === 1
      ? refPeriodLabels[0]
      : minStart && maxEnd
      ? `${minStart.slice(0, 10)} to ${maxEnd.slice(0, 10)}`
      : maxEnd
      ? `Until ${maxEnd.slice(0, 10)}`
      : minStart
      ? `From ${minStart.slice(0, 10)}`
      : 'Not specified';

  // Monitoring status (Prompt 9D)
  const hasIneligibleOrStaleMembers = memberAnalyses.some((a) => !a.evaluation.isBuyerEligible);
  const isClosedOrInactiveGroup =
    group.status === AggregationStatus.CLOSED ||
    group.status === AggregationStatus.ARCHIVED ||
    group.status === AggregationStatus.UNAVAILABLE;

  let monitoringStatus: 'Active' | 'Needs Review' | 'Inactive' = 'Active';
  let effectiveGroupStatus: AggregationStatus = group.status;
  let statusReason: string | undefined;

  if (isClosedOrInactiveGroup || memberRecords.length === 0 || eligibleMembers.length === 0) {
    monitoringStatus = 'Inactive';
    effectiveGroupStatus = isClosedOrInactiveGroup ? group.status : AggregationStatus.UNAVAILABLE;
    statusReason =
      memberRecords.length === 0
        ? 'No member records in group.'
        : eligibleMembers.length === 0
        ? 'No currently eligible member records remain in this group.'
        : `Group status is ${group.status}.`;
  } else if (
    group.status === AggregationStatus.NEEDS_UPDATE ||
    group.status === AggregationStatus.STALE ||
    hasIneligibleOrStaleMembers ||
    !compatibility.isCompatible
  ) {
    monitoringStatus = 'Needs Review';
    effectiveGroupStatus = AggregationStatus.NEEDS_UPDATE;
    statusReason = !compatibility.isCompatible
      ? compatibility.reasons[0]
      : 'One or more member records became stale, unavailable, or require revalidation.';
  } else {
    monitoringStatus = 'Active';
    effectiveGroupStatus = AggregationStatus.ACTIVE;
  }

  return {
    monitoringStatus,
    effectiveGroupStatus,
    statusReason,
    compatibility,
    historicalReportedTotal,
    currentEligibleTotal,
    unitLabel: compatibility.canonicalUnitLabel || singleUnitLabel,
    unitCode: compatibility.canonicalUnitCode || singleUnitCode,
    memberAnalyses,
    reportingPeriodLabel,
  };
}

export interface BuyerListingItem {
  id: string;
  isGroup: boolean;
  title: string;
  biomassTypeId: string;
  sourceDisplayName: string;
  sourceCategory: string;
  generalizedLocation: string;
  region: string;
  locationsList: Location[];
  totalReportedQuantity: number | null;
  remainingQuantity: number | null;
  unitCode: string;
  unitLabel: string;
  isQuantityEstablished: boolean;
  quantityExplanation: string;
  availableTonnes: number;
  conditionLabel: string;
  availableFrom?: string;
  availableTo?: string;
  lastVerifiedDate?: string;
  validationStatus: ValidationStatus;
  availabilityStatus: AvailabilityStatus;
  recordCurrency: RecordCurrency;
}

function toMetricTonnesForListing(
  quantity: number,
  unitCodeOrLabel: string
): number {
  if (!Number.isFinite(quantity) || quantity <= 0) return 0;
  const code = unitCodeOrLabel.toUpperCase();
  if (code === 'MT' || code.includes('TON') || code.includes('METRIC')) return quantity;
  if (code === 'KG' || code.includes('KILO')) return quantity / 1000;
  if (code.includes('BAG') || code === 'BAGS_50KG') return (quantity * 50) / 1000;
  if (code.includes('TRUCK')) return quantity * 5;
  return quantity >= 100 ? quantity / 1000 : quantity;
}

/**
 * Centralized Buyer listing builder ensuring Buyer Dashboard KPIs and Biomass Listings table
 * always operate on identical eligibility, compatibility, and non-double-counting rules.
 */
export function buildBuyerEligibleListings(params: {
  records: BiomassRecord[];
  sources: BiomassSource[];
  locations: Location[];
  aggregationGroups: { id: string; name: string; biomassTypeId: string; status: string; createdAt: string; updatedAt: string }[];
  aggregationMembers: { groupId: string; biomassRecordId: string; isActive: boolean }[];
  referenceData: ReferenceData[];
  referenceNow?: Date;
}): BuyerListingItem[] {
  const {
    records,
    sources,
    locations,
    aggregationGroups,
    aggregationMembers,
    referenceData,
    referenceNow = new Date(),
  } = params;

  const activeGroups = aggregationGroups.filter((g) => g.status === 'ACTIVE');
  const activeGroupIds = new Set(activeGroups.map((g) => g.id));

  const activeAggregatedRecordIds = new Set(
    aggregationMembers
      .filter((m) => m.isActive && activeGroupIds.has(m.groupId))
      .map((m) => m.biomassRecordId)
  );

  const sourceMap = new Map(sources.map((s) => [s.id, s]));
  const locationMap = new Map(locations.map((l) => [l.id, l]));
  const refMap = new Map(referenceData.map((r) => [r.id, r]));

  const individualListings: BuyerListingItem[] = [];

  records.forEach((record) => {
    if (activeAggregatedRecordIds.has(record.id)) return;
    const src = sourceMap.get(record.sourceId);
    const loc = locationMap.get(src?.locationId || record.locationId);
    const evalResult = evaluateRecordEligibility(record, referenceData, src, loc, referenceNow);

    if (!evalResult.isBuyerEligible) return;

    const typeLabel = refMap.get(record.biomassTypeId)?.label || 'Biomass';
    const remainingQty = evalResult.remainingQuantity.quantity;
    const isEstablished = evalResult.remainingQuantity.isEstablished && remainingQty !== null;
    const unitCode = evalResult.remainingQuantity.unitCode;
    const unitLabel = evalResult.remainingQuantity.unitLabel;

    individualListings.push({
      id: record.id,
      isGroup: false,
      title: typeLabel,
      biomassTypeId: record.biomassTypeId,
      sourceDisplayName: src?.name || 'Validated Biomass Source',
      sourceCategory: src?.type || 'Agricultural Source',
      generalizedLocation: loc
        ? [loc.barangay, loc.city, loc.province].filter(Boolean).join(', ')
        : 'Location not specified',
      region: loc?.region || 'Philippines',
      locationsList: loc ? [loc] : [],
      totalReportedQuantity: record.quantity,
      remainingQuantity: remainingQty,
      unitCode,
      unitLabel,
      isQuantityEstablished: isEstablished,
      quantityExplanation: evalResult.remainingQuantity.explanation,
      availableTonnes: isEstablished && remainingQty !== null ? toMetricTonnesForListing(remainingQty, unitCode || unitLabel) : 0,
      conditionLabel: record.condition || 'Not specified',
      availableFrom: record.availabilityPeriodStart,
      availableTo: record.availabilityPeriodEnd,
      lastVerifiedDate: record.validationDate || record.lastUpdatedDate,
      validationStatus: evalResult.validationStatus,
      availabilityStatus: evalResult.availabilityStatus,
      recordCurrency: evalResult.recordCurrency,
    });
  });

  const groupListings: BuyerListingItem[] = [];

  activeGroups.forEach((group) => {
    const memberIds = aggregationMembers
      .filter((m) => m.groupId === group.id && m.isActive)
      .map((m) => m.biomassRecordId);

    const eligibleMemberRecords = memberIds
      .map((id) => records.find((r) => r.id === id))
      .filter((rec): rec is BiomassRecord => {
        if (!rec) return false;
        const src = sourceMap.get(rec.sourceId);
        const loc = locationMap.get(src?.locationId || rec.locationId);
        return evaluateRecordEligibility(rec, referenceData, src, loc, referenceNow).isBuyerEligible;
      });

    if (eligibleMemberRecords.length === 0) return;

    const compatibility = evaluateAggregationCompatibility(
      eligibleMemberRecords,
      referenceData,
      referenceNow
    );

    const memberLocs: Location[] = [];
    const conditions = new Set<string>();
    let earliestStart: string | undefined;
    let earliestEnd: string | undefined;
    let latestVerified: string | undefined;

    eligibleMemberRecords.forEach((rec) => {
      const src = sourceMap.get(rec.sourceId);
      const loc = locationMap.get(src?.locationId || rec.locationId);
      if (loc) memberLocs.push(loc);
      if (rec.condition) conditions.add(rec.condition);
      if (rec.availabilityPeriodStart && (!earliestStart || rec.availabilityPeriodStart < earliestStart)) {
        earliestStart = rec.availabilityPeriodStart;
      }
      if (rec.availabilityPeriodEnd && (!earliestEnd || rec.availabilityPeriodEnd < earliestEnd)) {
        earliestEnd = rec.availabilityPeriodEnd;
      }
      const ver = rec.validationDate || rec.lastUpdatedDate;
      if (ver && (!latestVerified || ver > latestVerified)) {
        latestVerified = ver;
      }
    });

    const uniqueCities = Array.from(
      new Set(memberLocs.map((l) => [l.city, l.province].filter(Boolean).join(', ')).filter(Boolean))
    );
    const uniqueRegions = Array.from(new Set(memberLocs.map((l) => l.region).filter(Boolean)));

    const isEstablished =
      compatibility.isCompatible &&
      compatibility.totalRemainingQuantity !== null &&
      compatibility.totalRemainingQuantity > 0;

    const availableTonnes =
      isEstablished && compatibility.totalRemainingQuantity !== null
        ? toMetricTonnesForListing(
            compatibility.totalRemainingQuantity,
            compatibility.canonicalUnitCode || compatibility.canonicalUnitLabel || ''
          )
        : 0;

    const typeLabel = refMap.get(group.biomassTypeId)?.label || 'Biomass';

    groupListings.push({
      id: group.id,
      isGroup: true,
      title: `${typeLabel} — ${group.name}`,
      biomassTypeId: group.biomassTypeId,
      sourceDisplayName: `Consolidated (${eligibleMemberRecords.length} Validated Sources)`,
      sourceCategory: 'Information-Based Consolidation',
      generalizedLocation:
        uniqueCities.length > 0
          ? `${uniqueCities.slice(0, 2).join('; ')}${uniqueCities.length > 2 ? '…' : ''}`
          : 'Multiple Validated Locations',
      region: uniqueRegions.join(', ') || 'Philippines',
      locationsList: memberLocs,
      totalReportedQuantity: null,
      remainingQuantity: isEstablished ? compatibility.totalRemainingQuantity : null,
      unitCode: compatibility.canonicalUnitCode || '',
      unitLabel: compatibility.canonicalUnitLabel || 'Not Established',
      isQuantityEstablished: isEstablished,
      quantityExplanation: compatibility.explanation,
      availableTonnes,
      conditionLabel: conditions.size === 1 ? Array.from(conditions)[0] : 'Mixed Conditions',
      availableFrom: earliestStart || group.createdAt,
      availableTo: earliestEnd,
      lastVerifiedDate: latestVerified || group.updatedAt,
      validationStatus: 'Validated',
      availabilityStatus: isEstablished ? 'Available' : 'Not Established',
      recordCurrency: 'Current',
    });
  });

  return [...individualListings, ...groupListings];
}

