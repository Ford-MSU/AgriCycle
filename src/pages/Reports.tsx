import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { format } from 'date-fns';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Layers,
  MapPin,
  MessageSquare,
  RefreshCw,
  Scale,
  ShieldCheck,
} from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import {
  AggregationGroup,
  AvailabilityStatus,
  BiomassRecord,
  Location,
  RecordCurrency,
  RecordStatus,
  Role,
  ValidationStatus,
} from '../types';
import { useAuth } from '../store/AuthContext';
import { useData } from '../store/DataContext';
import { hasPermission, Permission, getRoleDisplayName } from '../utils/rbac';
import {
  deriveAggregationGroupMonitoring,
  evaluateRecordEligibility,
  NOT_ESTABLISHED_QTY_EXPLANATION,
} from '../utils/biomassRules';
import {
  calculateBarangayRankings,
  calculateCategoryBreakdown,
  convertToMetricTonnes,
} from '../utils/analytics';
import { formatShortLocation, normalizeRegionName } from '../utils/philippineLocations';
import { LocationFilterSelects } from '../components/LocationSelector';
import { PageHeader } from '../components/ui/PageHeader';
import { FilterPanel } from '../components/ui/FilterPanel';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { StatusBadge } from '../components/ui/StatusBadge';
import { AlertBanner } from '../components/ui/AlertBanner';
import { DataTable, DataTableColumn } from '../components/ui/DataTable';
import { EmptyState } from '../components/ui/EmptyState';
import { LoadingState } from '../components/ui/LoadingState';
import { cn } from '../utils/cn';

type ReportCategoryId =
  | 'ALL'
  | 'AVAILABILITY'
  | 'CATEGORY'
  | 'GEOGRAPHIC'
  | 'VALIDATION'
  | 'FRESHNESS'
  | 'AGGREGATION'
  | 'INQUIRIES';

const REPORT_CATEGORIES: Array<{
  id: ReportCategoryId;
  label: string;
  title: string;
  description: string;
}> = [
  {
    id: 'ALL',
    label: 'All Reports Overview',
    title: 'Comprehensive Biomass Monitoring Overview',
    description: 'Combined Coordinator view across all seven approved system reporting categories.',
  },
  {
    id: 'AVAILABILITY',
    label: 'Biomass Availability Summary',
    title: 'Biomass Availability Summary Report',
    description: 'Distinguishes historical reported volumes from current validated eligible availability by reporting basis and period.',
  },
  {
    id: 'CATEGORY',
    label: 'Biomass Volume by Category',
    title: 'Biomass Volume by Category Report',
    description: 'Recorded and currently eligible Metric Tonne (MT) distribution across feedstock categories.',
  },
  {
    id: 'GEOGRAPHIC',
    label: 'Geographic Distribution',
    title: 'Geographic Biomass Distribution Report',
    description: 'Disambiguated administrative distribution across Philippine barangays, cities, provinces, and regions.',
  },
  {
    id: 'VALIDATION',
    label: 'Validation Status Distribution',
    title: 'Validation Status Distribution Report',
    description: 'Verification workflow breakdown across Draft, Pending Validation, Under Review, Validated, Returned, and Rejected records.',
  },
  {
    id: 'FRESHNESS',
    label: 'Record Freshness & Revalidation',
    title: 'Record Freshness and Revalidation Monitoring Report',
    description: 'Flags stale, expired, unrenewed, or returned records requiring Coordinator follow-up or revalidation.',
  },
  {
    id: 'AGGREGATION',
    label: 'Aggregation Summaries',
    title: 'Information-Based Aggregation Summaries Report',
    description: 'Group monitoring status, member compatibility, historical vs. current eligible totals without physical warehousing.',
  },
  {
    id: 'INQUIRIES',
    label: 'Buyer Inquiry Status',
    title: 'Buyer Inquiry Status Coordination Report',
    description: 'Non-binding buyer inquiry lifecycle distribution; inquiries never deduct or reserve reported biomass quantities.',
  },
];

const CHART_COLORS = [
  '#006B45',
  '#48A818',
  '#E8A800',
  '#0284C7',
  '#EA580C',
  '#BE123C',
  '#64756A',
];

const safeFormatDate = (value?: string, fallback = 'Not Recorded'): string => {
  if (!value) return fallback;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return fallback;
  return format(parsed, 'MMM d, yyyy');
};

const formatAvailabilityWindow = (start?: string, end?: string): string => {
  if (start && end) {
    return `${safeFormatDate(start, 'N/A')} – ${safeFormatDate(end, 'N/A')}`;
  }
  if (start) return `From ${safeFormatDate(start, 'N/A')}`;
  if (end) return `Until ${safeFormatDate(end, 'N/A')}`;
  return 'Not specified';
};

const csvEscape = (val: unknown): string => {
  const s = String(val ?? '');
  return `"${s.replace(/"/g, '""')}"`;
};

interface EvaluatedReportItem {
  record: BiomassRecord;
  biomassTypeLabel: string;
  sourceName: string;
  sourceType: string;
  location?: Location;
  locationLabel: string;
  regionLabel: string;
  unitLabel: string;
  evaluation: ReturnType<typeof evaluateRecordEligibility>;
  lastVerifiedDate?: string;
}

interface FreshnessQueueRow {
  id: string;
  biomassType: string;
  sourceName: string;
  locationLabel: string;
  lastUpdated: string;
  lastVerified: string;
  availabilityPeriod: string;
  validationStatus: ValidationStatus;
  availabilityStatus: AvailabilityStatus;
  recordCurrency: RecordCurrency;
  requiredAction: string;
  actionLink: string;
  severityOrder: number;
}

interface BasisPeriodGroupSummary {
  key: string;
  reportingBasis: string;
  referencePeriod: string;
  recordCount: number;
  eligibleCount: number;
  historicalReportedTonnes: number;
  currentEligibleTonnes: number;
  hasUnestablished: boolean;
}

export const Reports: React.FC = () => {
  const { user } = useAuth();
  const {
    records,
    locations,
    sources,
    inquiries,
    aggregationGroups,
    aggregationMembers,
    referenceData,
    isLoading,
    getBiomassTypes,
    getSource,
    getLocation,
    getRecord,
    getAggregationMembers,
  } = useData();

  const [activeCategory, setActiveCategory] = useState<ReportCategoryId>('ALL');

  // Prompt 11B: Full 9-filter state
  const [locationFilter, setLocationFilter] = useState({
    region: 'ALL',
    province: 'ALL',
    city: 'ALL',
    barangay: 'ALL',
  });
  const [biomassTypeFilter, setBiomassTypeFilter] = useState<string>('ALL');
  const [validationFilter, setValidationFilter] = useState<string>('ALL');
  const [availabilityFilter, setAvailabilityFilter] = useState<string>('ALL');
  const [currencyFilter, setCurrencyFilter] = useState<string>('ALL');
  const [periodFilter, setPeriodFilter] = useState<string>('ALL');

  const canGenerateReports = hasPermission(user?.role, Permission.GENERATE_REPORTS);
  const canViewInquiries = hasPermission(user?.role, Permission.VIEW_INQUIRIES);

  // Operational records (exclude permanently archived unless explicitly inspecting historical records)
  const operationalRecords = useMemo(
    () => records.filter((r) => r.status !== RecordStatus.ARCHIVED),
    [records]
  );

  // Evaluate all operational records once with centralized rules
  const evaluatedAll = useMemo<EvaluatedReportItem[]>(() => {
    return operationalRecords.map((record) => {
      const source = getSource(record.sourceId);
      const location = getLocation(source?.locationId || record.locationId);
      const evaluation = evaluateRecordEligibility(record, referenceData, source, location);
      const biomassTypeLabel =
        referenceData.find((ref) => ref.id === record.biomassTypeId)?.label || 'Biomass';
      const unitLabel =
        evaluation.remainingQuantity.unitLabel ||
        referenceData.find((ref) => ref.id === record.originalUnit)?.label ||
        record.originalUnit;

      return {
        record,
        biomassTypeLabel,
        sourceName: source?.name || 'Recorded Biomass Source',
        sourceType: source?.type || 'Agricultural Source',
        location,
        locationLabel: formatShortLocation(location),
        regionLabel: location?.region ? normalizeRegionName(location.region) : 'Unspecified',
        unitLabel,
        evaluation,
        lastVerifiedDate:
          record.validationDate ||
          (evaluation.validationStatus === 'Validated' ? record.lastUpdatedDate : undefined),
      };
    });
  }, [operationalRecords, referenceData, getSource, getLocation]);

  // Distinct declared reference periods for the Reporting Period filter
  const declaredReferencePeriods = useMemo(() => {
    const set = new Set<string>();
    operationalRecords.forEach((r) => {
      if (r.referencePeriod && r.referencePeriod.trim()) {
        set.add(r.referencePeriod.trim());
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [operationalRecords]);

  // Available locations derived from operational records
  const availableLocations = useMemo(() => {
    const map = new Map<string, Location>();
    evaluatedAll.forEach((item) => {
      if (item.location) map.set(item.location.id, item.location);
    });
    return Array.from(map.values());
  }, [evaluatedAll]);

  const hasLocationFilter =
    locationFilter.region !== 'ALL' ||
    locationFilter.province !== 'ALL' ||
    locationFilter.city !== 'ALL' ||
    locationFilter.barangay !== 'ALL';

  const hasActiveFilters =
    hasLocationFilter ||
    biomassTypeFilter !== 'ALL' ||
    validationFilter !== 'ALL' ||
    availabilityFilter !== 'ALL' ||
    currencyFilter !== 'ALL' ||
    periodFilter !== 'ALL';

  const resetAllFilters = () => {
    setLocationFilter({ region: 'ALL', province: 'ALL', city: 'ALL', barangay: 'ALL' });
    setBiomassTypeFilter('ALL');
    setValidationFilter('ALL');
    setAvailabilityFilter('ALL');
    setCurrencyFilter('ALL');
    setPeriodFilter('ALL');
  };

  // Apply all 9 filters consistently
  const filteredItems = useMemo(() => {
    const nowMs = Date.now();
    const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;

    return evaluatedAll.filter(({ record, location, evaluation }) => {
      if (hasLocationFilter) {
        if (!location) return false;
        if (
          locationFilter.region !== 'ALL' &&
          normalizeRegionName(location.region) !== locationFilter.region
        ) {
          return false;
        }
        if (locationFilter.province !== 'ALL' && location.province !== locationFilter.province) {
          return false;
        }
        if (locationFilter.city !== 'ALL' && location.city !== locationFilter.city) {
          return false;
        }
        if (locationFilter.barangay !== 'ALL' && location.barangay !== locationFilter.barangay) {
          return false;
        }
      }

      if (biomassTypeFilter !== 'ALL' && record.biomassTypeId !== biomassTypeFilter) {
        return false;
      }

      if (validationFilter !== 'ALL' && evaluation.validationStatus !== validationFilter) {
        return false;
      }

      if (availabilityFilter !== 'ALL' && evaluation.availabilityStatus !== availabilityFilter) {
        return false;
      }

      if (currencyFilter !== 'ALL' && evaluation.recordCurrency !== currencyFilter) {
        return false;
      }

      if (periodFilter !== 'ALL') {
        const startMs = record.availabilityPeriodStart
          ? new Date(record.availabilityPeriodStart).getTime()
          : null;
        const endMs = record.availabilityPeriodEnd
          ? new Date(record.availabilityPeriodEnd).getTime()
          : null;

        if (periodFilter === 'ACTIVE_NOW') {
          if (startMs !== null && !Number.isNaN(startMs) && startMs > nowMs) return false;
          if (endMs !== null && !Number.isNaN(endMs) && endMs < nowMs) return false;
        } else if (periodFilter === 'EXPIRING_30D') {
          if (
            endMs === null ||
            Number.isNaN(endMs) ||
            endMs < nowMs ||
            endMs - nowMs > thirtyDaysMs
          ) {
            return false;
          }
        } else if (periodFilter === 'EXPIRED_WINDOW') {
          if (endMs === null || Number.isNaN(endMs) || endMs >= nowMs) return false;
        } else if (periodFilter === 'FLEXIBLE') {
          if (record.availabilityPeriodStart || record.availabilityPeriodEnd) return false;
        } else if (periodFilter.startsWith('REF_PERIOD:')) {
          const targetRef = periodFilter.slice('REF_PERIOD:'.length);
          if ((record.referencePeriod || '').trim() !== targetRef) return false;
        }
      }

      return true;
    });
  }, [
    evaluatedAll,
    hasLocationFilter,
    locationFilter,
    biomassTypeFilter,
    validationFilter,
    availabilityFilter,
    currencyFilter,
    periodFilter,
  ]);

  const filteredRecords = useMemo(() => filteredItems.map((i) => i.record), [filteredItems]);
  const filteredRecordIds = useMemo(
    () => new Set(filteredRecords.map((r) => r.id)),
    [filteredRecords]
  );

  // Prompt 11C: Detect distinct reporting bases & reference periods so incompatible totals are never silently merged
  const basisAndPeriodAnalysis = useMemo(() => {
    const distinctBases = new Set<string>();
    const distinctPeriods = new Set<string>();
    const groupMap = new Map<string, BasisPeriodGroupSummary>();

    let historicalGrossTonnes = 0;
    let currentEligibleTonnes = 0;
    let currentEligibleCount = 0;
    let historicalValidatedCount = 0;
    let unestablishedCount = 0;
    let theoreticalCount = 0;

    filteredItems.forEach(({ record, evaluation }) => {
      const basisLabel = record.reportingBasis?.trim() || 'Unspecified Basis';
      const periodLabel = record.referencePeriod?.trim() || 'Unspecified Period';

      if (record.reportingBasis?.trim()) {
        distinctBases.add(record.reportingBasis.trim().toLowerCase());
      }
      if (record.referencePeriod?.trim()) {
        distinctPeriods.add(record.referencePeriod.trim().toLowerCase());
      }
      if (record.isTheoreticalEstimate) {
        theoreticalCount++;
      }

      const histT = convertToMetricTonnes(record.quantity, record.originalUnit, referenceData);
      const isRemEst =
        evaluation.remainingQuantity.isEstablished && evaluation.remainingQuantity.quantity !== null;
      if (!isRemEst) unestablishedCount++;

      const eligT =
        evaluation.isBuyerEligible && isRemEst && evaluation.remainingQuantity.quantity !== null
          ? convertToMetricTonnes(
              evaluation.remainingQuantity.quantity,
              record.originalUnit,
              referenceData
            )
          : 0;

      historicalGrossTonnes += histT;
      if (evaluation.validationStatus === 'Validated') {
        historicalValidatedCount++;
      }
      if (evaluation.isBuyerEligible) {
        currentEligibleCount++;
        currentEligibleTonnes += eligT;
      }

      const key = `${basisLabel}|${periodLabel}`;
      if (!groupMap.has(key)) {
        groupMap.set(key, {
          key,
          reportingBasis: basisLabel,
          referencePeriod: periodLabel,
          recordCount: 0,
          eligibleCount: 0,
          historicalReportedTonnes: 0,
          currentEligibleTonnes: 0,
          hasUnestablished: false,
        });
      }
      const entry = groupMap.get(key)!;
      entry.recordCount++;
      if (evaluation.isBuyerEligible) entry.eligibleCount++;
      entry.historicalReportedTonnes += histT;
      entry.currentEligibleTonnes += eligT;
      if (!isRemEst) entry.hasUnestablished = true;
    });

    const hasMixedBases = distinctBases.size > 1;
    const hasMixedPeriods = distinctPeriods.size > 1;
    const hasIncompatibleComparison = hasMixedBases || hasMixedPeriods;

    const round1 = (n: number) => Math.round(n * 10) / 10;
    const groups = Array.from(groupMap.values())
      .map((g) => ({
        ...g,
        historicalReportedTonnes: round1(g.historicalReportedTonnes),
        currentEligibleTonnes: round1(g.currentEligibleTonnes),
      }))
      .sort((a, b) => b.currentEligibleTonnes - a.currentEligibleTonnes);

    return {
      distinctBases: Array.from(distinctBases),
      distinctPeriods: Array.from(distinctPeriods),
      hasMixedBases,
      hasMixedPeriods,
      hasIncompatibleComparison,
      historicalGrossTonnes: round1(historicalGrossTonnes),
      currentEligibleTonnes: round1(currentEligibleTonnes),
      currentEligibleCount,
      historicalValidatedCount,
      unestablishedCount,
      theoreticalCount,
      groups,
    };
  }, [filteredItems, referenceData]);

  // Category breakdown (respecting active filters)
  const categoryBreakdown = useMemo(
    () => calculateCategoryBreakdown(filteredRecords, referenceData),
    [filteredRecords, referenceData]
  );

  // Geographic rankings (respecting active filters)
  const barangayRankings = useMemo(
    () => calculateBarangayRankings(filteredRecords, locations, sources, referenceData),
    [filteredRecords, locations, sources, referenceData]
  );

  // Validation status distribution (using separated deriveValidationStatus)
  const validationDistribution = useMemo(() => {
    const order: ValidationStatus[] = [
      'Validated',
      'Pending Validation',
      'Under Review',
      'Returned for Correction',
      'Draft',
      'Rejected',
    ];
    const counts = new Map<ValidationStatus, number>();
    filteredItems.forEach(({ evaluation }) => {
      counts.set(
        evaluation.validationStatus,
        (counts.get(evaluation.validationStatus) || 0) + 1
      );
    });
    return order
      .map((status) => ({ name: status, value: counts.get(status) || 0 }))
      .filter((d) => d.value > 0);
  }, [filteredItems]);

  const currencyDistribution = useMemo(() => {
    const order: RecordCurrency[] = ['Current', 'Requires Update', 'Stale', 'Expired'];
    const counts = new Map<RecordCurrency, number>();
    filteredItems.forEach(({ evaluation }) => {
      counts.set(evaluation.recordCurrency, (counts.get(evaluation.recordCurrency) || 0) + 1);
    });
    return order
      .map((cur) => ({ name: cur, value: counts.get(cur) || 0 }))
      .filter((d) => d.value > 0);
  }, [filteredItems]);

  // Prompt 11D: Freshness & Revalidation Queue (respecting active filters)
  const freshnessQueue = useMemo<FreshnessQueueRow[]>(() => {
    const rows: FreshnessQueueRow[] = [];

    filteredItems.forEach(
      ({
        record,
        biomassTypeLabel,
        sourceName,
        locationLabel,
        evaluation,
        lastVerifiedDate,
      }) => {
        const isExpired = evaluation.recordCurrency === 'Expired';
        const isStale = evaluation.recordCurrency === 'Stale';
        const isReturned = evaluation.validationStatus === 'Returned for Correction';
        const needsUpdate = evaluation.recordCurrency === 'Requires Update';
        const missingWindowOnValidated =
          evaluation.validationStatus === 'Validated' && !record.availabilityPeriodEnd;

        if (!isExpired && !isStale && !isReturned && !needsUpdate && !missingWindowOnValidated) {
          return;
        }

        let requiredAction = 'Review record details';
        let severityOrder = 4;
        if (isExpired) {
          requiredAction = 'Revalidate & renew expired availability window';
          severityOrder = 1;
        } else if (isStale) {
          requiredAction = 'Confirm current quantity & revalidate record';
          severityOrder = 2;
        } else if (isReturned) {
          requiredAction = 'Address Coordinator return feedback & resubmit';
          severityOrder = 3;
        } else if (missingWindowOnValidated) {
          requiredAction = 'Add availability end date for buyer listing eligibility';
          severityOrder = 3;
        } else if (needsUpdate) {
          requiredAction = 'Follow up with source for freshness confirmation';
          severityOrder = 4;
        }

        rows.push({
          id: record.id,
          biomassType: biomassTypeLabel,
          sourceName,
          locationLabel,
          lastUpdated: safeFormatDate(record.lastUpdatedDate || record.createdAt),
          lastVerified: safeFormatDate(lastVerifiedDate, 'Not Verified'),
          availabilityPeriod: formatAvailabilityWindow(
            record.availabilityPeriodStart,
            record.availabilityPeriodEnd
          ),
          validationStatus: evaluation.validationStatus,
          availabilityStatus: evaluation.availabilityStatus,
          recordCurrency: evaluation.recordCurrency,
          requiredAction,
          actionLink: `/biomass-records?recordId=${encodeURIComponent(record.id)}`,
          severityOrder,
        });
      }
    );

    return rows.sort((a, b) => a.severityOrder - b.severityOrder);
  }, [filteredItems]);

  // Prompt 11A: Aggregation Summaries using centralized monitoring helper & filtered by matching records
  const aggregationMonitoringRows = useMemo(() => {
    return aggregationGroups
      .filter((g) => g.status !== 'ARCHIVED')
      .map((group) => {
        const members = getAggregationMembers(group.id).filter((m) => m.isActive);
        const memberRecords = members
          .map((m) => getRecord(m.biomassRecordId))
          .filter((r): r is BiomassRecord => Boolean(r));
        const monitoring = deriveAggregationGroupMonitoring(group, memberRecords, referenceData);
        const biomassTypeLabel =
          referenceData.find((r) => r.id === group.biomassTypeId)?.label || 'Biomass';

        const matchesFilters =
          (biomassTypeFilter === 'ALL' || group.biomassTypeId === biomassTypeFilter) &&
          (!hasActiveFilters ||
            memberRecords.some((mr) => filteredRecordIds.has(mr.id)));

        return {
          group,
          biomassTypeLabel,
          memberCount: memberRecords.length,
          eligibleCount: monitoring.memberAnalyses.filter((a) => a.evaluation.isBuyerEligible)
            .length,
          monitoring,
          matchesFilters,
        };
      })
      .filter((row) => row.matchesFilters);
  }, [
    aggregationGroups,
    referenceData,
    biomassTypeFilter,
    hasActiveFilters,
    filteredRecordIds,
    getAggregationMembers,
    getRecord,
  ]);

  // Prompt 11A: Buyer Inquiry Status (filtered consistently with screen filters)
  const filteredInquiries = useMemo(() => {
    if (!canViewInquiries) return [];
    const matchingGroupIds = new Set(aggregationMonitoringRows.map((row) => row.group.id));

    return inquiries.filter((inq) => {
      if (biomassTypeFilter !== 'ALL' && inq.biomassTypeId !== biomassTypeFilter) {
        return false;
      }
      if (!hasActiveFilters) return true;
      if (inq.targetType === 'RECORD') {
        return filteredRecordIds.has(inq.targetId);
      }
      return matchingGroupIds.has(inq.targetId);
    });
  }, [
    canViewInquiries,
    inquiries,
    biomassTypeFilter,
    hasActiveFilters,
    filteredRecordIds,
    aggregationMonitoringRows,
  ]);

  const inquiryStatusDistribution = useMemo(() => {
    const counts: Record<string, number> = {};
    filteredInquiries.forEach((curr) => {
      counts[curr.status] = (counts[curr.status] || 0) + 1;
    });
    return Object.keys(counts)
      .map((name) => ({ name, value: counts[name] }))
      .sort((a, b) => b.value - a.value);
  }, [filteredInquiries]);

  // Prompt 11C: Build exact Report Metadata dynamically from active category & filters
  const reportMetadata = useMemo(() => {
    const cat = REPORT_CATEGORIES.find((c) => c.id === activeCategory) || REPORT_CATEGORIES[0];
    const generatedAt = format(new Date(), 'MMM d, yyyy • h:mm a');

    const activeFilterParts: string[] = [];
    if (locationFilter.region !== 'ALL') activeFilterParts.push(`Region: ${locationFilter.region}`);
    if (locationFilter.province !== 'ALL') {
      activeFilterParts.push(`Province: ${locationFilter.province}`);
    }
    if (locationFilter.city !== 'ALL') activeFilterParts.push(`City/Mun: ${locationFilter.city}`);
    if (locationFilter.barangay !== 'ALL') {
      activeFilterParts.push(`Barangay: ${locationFilter.barangay}`);
    }
    if (biomassTypeFilter !== 'ALL') {
      const label = referenceData.find((r) => r.id === biomassTypeFilter)?.label || biomassTypeFilter;
      activeFilterParts.push(`Biomass Type: ${label}`);
    }
    if (validationFilter !== 'ALL') activeFilterParts.push(`Validation: ${validationFilter}`);
    if (availabilityFilter !== 'ALL') activeFilterParts.push(`Availability: ${availabilityFilter}`);
    if (currencyFilter !== 'ALL') activeFilterParts.push(`Currency: ${currencyFilter}`);
    if (periodFilter !== 'ALL') {
      activeFilterParts.push(
        `Reporting Period: ${periodFilter.replace('REF_PERIOD:', '')}`
      );
    }

    const appliedFiltersText =
      activeFilterParts.length > 0
        ? activeFilterParts.join(' | ')
        : 'None (All Active Operational System Records)';

    const reportingPeriodText =
      periodFilter !== 'ALL'
        ? periodFilter.replace('REF_PERIOD:', '')
        : basisAndPeriodAnalysis.distinctPeriods.length === 1
        ? Array.from(
            new Set(
              filteredRecords.map((r) => r.referencePeriod?.trim()).filter(Boolean) as string[]
            )
          )[0]
        : basisAndPeriodAnalysis.distinctPeriods.length > 1
        ? `Multiple (${basisAndPeriodAnalysis.distinctPeriods.length} declared periods — see breakdown)`
        : 'All Recorded Availability Windows';

    const quantityUnitText =
      activeCategory === 'VALIDATION' || activeCategory === 'INQUIRIES' || activeCategory === 'FRESHNESS'
        ? 'Record / Inquiry Counts (with source-reported units per row)'
        : activeCategory === 'AGGREGATION'
        ? 'Original Source Unit per Compatible Group'
        : 'Original Source Units + Metric Tonnes (MT) Standardized Summary';

    const basisLabels = Array.from(
      new Set(
        filteredRecords.map((r) => r.reportingBasis?.trim()).filter(Boolean) as string[]
      )
    );
    const quantityBasisText =
      basisLabels.length === 0
        ? 'Source-reported quantities (basis unspecified on legacy records)'
        : basisLabels.length === 1
        ? basisLabels[0]
        : `Multiple Reporting Bases (${basisLabels.join('; ')}) — NOT combined into a single total`;

    const includedValidation = Array.from(
      new Set(filteredItems.map((i) => i.evaluation.validationStatus))
    );
    const includedCurrency = Array.from(
      new Set(filteredItems.map((i) => i.evaluation.recordCurrency))
    );
    const includedStatusesText =
      filteredItems.length === 0
        ? 'No matching records'
        : `Validation: ${includedValidation.join(', ')} | Currency: ${includedCurrency.join(', ')} (Archived records excluded)`;

    const limitations: string[] = [
      'Quantities represent source-reported information only—not guaranteed physical stock.',
      'Theoretical estimates, stale/expired records, and unvalidated submissions are excluded from current eligible buyer availability.',
    ];
    if (basisAndPeriodAnalysis.hasIncompatibleComparison) {
      limitations.push(
        'Selected records span multiple reporting bases or reference periods; cross-basis/cross-period totals are intentionally separated.'
      );
    }
    if (basisAndPeriodAnalysis.unestablishedCount > 0) {
      limitations.push(
        `${basisAndPeriodAnalysis.unestablishedCount} record(s) have "Not Established" remaining quantities and are excluded from eligible availability totals.`
      );
    }

    return {
      title: cat.title,
      generatedAt,
      appliedFiltersText,
      reportingPeriodText,
      quantityUnitText,
      quantityBasisText,
      includedStatusesText,
      limitationsText: limitations.join(' '),
    };
  }, [
    activeCategory,
    locationFilter,
    biomassTypeFilter,
    validationFilter,
    availabilityFilter,
    currencyFilter,
    periodFilter,
    referenceData,
    basisAndPeriodAnalysis,
    filteredRecords,
    filteredItems,
  ]);

  if (!user || !canGenerateReports || user.role !== Role.COORDINATOR) {
    return (
      <div className="max-w-3xl mx-auto py-12">
        <EmptyState
          title="Authorized Coordinator Access Required"
          description="Reports and monitoring views are restricted to LGU Biomass Coordinator accounts."
        />
      </div>
    );
  }

  // Prompt 11E: Filtered CSV export matching exact screen category, filters, and inclusion rules
  const handleExportReportCSV = () => {
    const metadataHeaderRows = [
      ['Report Title', reportMetadata.title],
      ['Generation Date', reportMetadata.generatedAt],
      ['Applied Filters', reportMetadata.appliedFiltersText],
      ['Reporting Period', reportMetadata.reportingPeriodText],
      ['Quantity Unit', reportMetadata.quantityUnitText],
      ['Quantity Basis', reportMetadata.quantityBasisText],
      ['Included Record Statuses', reportMetadata.includedStatusesText],
      ['Relevant Data Limitations', reportMetadata.limitationsText],
      [],
    ];

    let tableHeaders: string[] = [];
    let tableRows: string[][] = [];
    let filenameSlug = activeCategory.toLowerCase();

    if (activeCategory === 'CATEGORY') {
      tableHeaders = [
        'Biomass Category',
        'Matching Records',
        'Historical Gross Reported (MT)',
        'Current Eligible Available (MT)',
      ];
      tableRows = categoryBreakdown.map((c) => [
        c.categoryName,
        String(c.recordCount),
        String(c.totalQuantityTonnes),
        String(c.availableQuantityTonnes),
      ]);
    } else if (activeCategory === 'GEOGRAPHIC') {
      tableHeaders = [
        'Barangay',
        'City/Municipality',
        'Province',
        'Region',
        'Matching Records',
        'Historical Gross Reported (MT)',
        'Current Eligible Available (MT)',
      ];
      tableRows = barangayRankings.map((b) => [
        b.barangay,
        b.city,
        b.province,
        b.region,
        String(b.recordCount),
        String(b.totalVolumeTonnes),
        String(b.availableVolumeTonnes),
      ]);
    } else if (activeCategory === 'VALIDATION') {
      tableHeaders = [
        'Record ID',
        'Biomass Type',
        'Source',
        'Location',
        'Validation Status',
        'Availability Status',
        'Record Currency',
        'Last Verified',
        'Last Updated',
      ];
      tableRows = filteredItems.map((i) => [
        i.record.id,
        i.biomassTypeLabel,
        i.sourceName,
        i.locationLabel,
        i.evaluation.validationStatus,
        i.evaluation.availabilityStatus,
        i.evaluation.recordCurrency,
        safeFormatDate(i.lastVerifiedDate, 'Not Verified'),
        safeFormatDate(i.record.lastUpdatedDate),
      ]);
    } else if (activeCategory === 'FRESHNESS') {
      tableHeaders = [
        'Record ID',
        'Biomass Type',
        'Source',
        'Location',
        'Last Updated',
        'Last Verified',
        'Availability Period',
        'Validation Status',
        'Availability Status',
        'Record Currency',
        'Required Action',
      ];
      tableRows = freshnessQueue.map((row) => [
        row.id,
        row.biomassType,
        row.sourceName,
        row.locationLabel,
        row.lastUpdated,
        row.lastVerified,
        row.availabilityPeriod,
        row.validationStatus,
        row.availabilityStatus,
        row.recordCurrency,
        row.requiredAction,
      ]);
    } else if (activeCategory === 'AGGREGATION') {
      tableHeaders = [
        'Group ID',
        'Group Name',
        'Biomass Type',
        'Monitoring Status',
        'Member Records',
        'Eligible Members',
        'Historical Reported Total',
        'Current Eligible Total',
        'Unit',
        'Compatibility / Review Note',
      ];
      tableRows = aggregationMonitoringRows.map((row) => [
        row.group.id,
        row.group.name,
        row.biomassTypeLabel,
        row.monitoring.monitoringStatus,
        String(row.memberCount),
        String(row.eligibleCount),
        row.monitoring.historicalReportedTotal !== null
          ? String(row.monitoring.historicalReportedTotal)
          : 'Mixed Units',
        row.monitoring.currentEligibleTotal !== null
          ? String(row.monitoring.currentEligibleTotal)
          : 'Not Established',
        row.monitoring.unitLabel,
        row.monitoring.statusReason || 'Compatible',
      ]);
    } else if (activeCategory === 'INQUIRIES') {
      tableHeaders = [
        'Inquiry ID',
        'Biomass Type',
        'Target Type',
        'Target ID',
        'Requested Quantity',
        'Unit',
        'Inquiry Status',
        'Submitted Date',
        'Last Updated',
      ];
      tableRows = filteredInquiries.map((inq) => [
        inq.id,
        referenceData.find((r) => r.id === inq.biomassTypeId)?.label || inq.biomassTypeId,
        inq.targetType,
        inq.targetId,
        String(inq.requestedQuantity),
        referenceData.find((r) => r.id === inq.requestedUnit)?.label || inq.requestedUnit,
        inq.status,
        safeFormatDate(inq.submittedAt),
        safeFormatDate(inq.updatedAt),
      ]);
    } else {
      // ALL or AVAILABILITY: export full filtered record-level availability ledger with basis & period separation
      filenameSlug = activeCategory === 'ALL' ? 'monitoring_overview' : 'availability_summary';
      tableHeaders = [
        'Record ID',
        'Biomass Type',
        'Source',
        'Location',
        'Reporting Basis',
        'Reference Period',
        'Historical Gross Reported Qty',
        'Remaining Eligible Qty',
        'Unit',
        'Validation Status',
        'Availability Status',
        'Record Currency',
        'Buyer Listing Eligible',
        'Availability Period',
        'Last Verified',
      ];
      tableRows = filteredItems.map((item) => [
        item.record.id,
        item.biomassTypeLabel,
        item.sourceName,
        item.locationLabel,
        item.record.reportingBasis || 'Unspecified',
        item.record.referencePeriod || 'Unspecified',
        String(item.record.quantity),
        item.evaluation.remainingQuantity.isEstablished &&
        item.evaluation.remainingQuantity.quantity !== null
          ? String(item.evaluation.remainingQuantity.quantity)
          : 'Not Established',
        item.unitLabel,
        item.evaluation.validationStatus,
        item.evaluation.availabilityStatus,
        item.evaluation.recordCurrency,
        item.evaluation.isBuyerEligible ? 'Yes' : 'No',
        formatAvailabilityWindow(
          item.record.availabilityPeriodStart,
          item.record.availabilityPeriodEnd
        ),
        safeFormatDate(item.lastVerifiedDate, 'Not Verified'),
      ]);
    }

    const lines = [
      ...metadataHeaderRows.map((row) => row.map(csvEscape).join(',')),
      tableHeaders.map(csvEscape).join(','),
      ...tableRows.map((row) => row.map(csvEscape).join(',')),
    ];

    const csvContent = lines.join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute(
      'download',
      `agricycle_${filenameSlug}_${new Date().toISOString().split('T')[0]}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const freshnessColumns: DataTableColumn<FreshnessQueueRow>[] = [
    {
      key: 'id',
      header: 'Record ID',
      render: (row) => (
        <span className="font-mono text-xs font-semibold text-[#1E3328] whitespace-nowrap">
          {row.id}
        </span>
      ),
    },
    {
      key: 'type',
      header: 'Biomass Type',
      render: (row) => (
        <span className="font-medium text-[#1E3328]">{row.biomassType}</span>
      ),
    },
    {
      key: 'source',
      header: 'Source',
      render: (row) => (
        <div className="min-w-[140px]">
          <p className="font-medium text-[#1E3328]">{row.sourceName}</p>
          <p className="text-xs text-[#64756A]">{row.locationLabel}</p>
        </div>
      ),
    },
    {
      key: 'updated',
      header: 'Last Updated',
      render: (row) => (
        <span className="text-xs text-[#64756A] tabular-nums whitespace-nowrap">
          {row.lastUpdated}
        </span>
      ),
    },
    {
      key: 'verified',
      header: 'Last Verified',
      render: (row) => (
        <span className="text-xs text-[#64756A] tabular-nums whitespace-nowrap">
          {row.lastVerified}
        </span>
      ),
    },
    {
      key: 'period',
      header: 'Availability Period',
      render: (row) => (
        <span className="text-xs text-[#64756A] tabular-nums whitespace-nowrap">
          {row.availabilityPeriod}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Current Status',
      render: (row) => (
        <div className="flex flex-wrap gap-1 min-w-[170px]">
          <StatusBadge status={row.validationStatus} />
          <StatusBadge status={row.availabilityStatus} />
          <StatusBadge status={row.recordCurrency} />
        </div>
      ),
    },
    {
      key: 'action',
      header: 'Required Action',
      render: (row) => (
        <div className="flex items-center justify-between gap-3 min-w-[220px]">
          <span className="text-xs text-[#1E3328] font-medium">{row.requiredAction}</span>
          <Link to={row.actionLink} className="shrink-0">
            <Button variant="outline" size="sm" icon={<ExternalLink size={12} />}>
              Review
            </Button>
          </Link>
        </div>
      ),
    },
  ];

  const showSection = (id: Exclude<ReportCategoryId, 'ALL'>) =>
    activeCategory === 'ALL' || activeCategory === id;

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-10">
      <PageHeader
        title="Reports & Monitoring"
        subtitle={`${getRoleDisplayName(user.role)} · Quality, validation status, availability currency, and aggregation monitoring from recorded system data.`}
        actions={
          <Button
            type="button"
            variant="primary"
            size="sm"
            icon={<Download size={14} />}
            onClick={handleExportReportCSV}
          >
            Export Active Report (CSV)
          </Button>
        }
      />

      {/* Prompt 11A: Report Categories Navigation */}
      <div
        role="tablist"
        aria-label="Report Categories"
        className="bg-white border border-[#E2EAE3] rounded-xl p-2 flex flex-wrap gap-1.5"
      >
        {REPORT_CATEGORIES.map((cat) => {
          const isActive = activeCategory === cat.id;
          return (
            <button
              key={cat.id}
              role="tab"
              type="button"
              aria-selected={isActive}
              onClick={() => setActiveCategory(cat.id)}
              className={cn(
                'px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap',
                isActive
                  ? 'bg-[#006B45] text-white'
                  : 'text-[#64756A] hover:bg-[#EAF4EC] hover:text-[#1E3328]'
              )}
            >
              {cat.label}
            </button>
          );
        })}
      </div>

      {/* Prompt 11B: Report Filters */}
      <FilterPanel
        title="Report Filters"
        hasActiveFilters={hasActiveFilters}
        onReset={resetAllFilters}
      >
        <div className="space-y-4">
          {availableLocations.length > 0 && (
            <LocationFilterSelects
              locations={availableLocations}
              value={locationFilter}
              onChange={setLocationFilter}
            />
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-3 border-t border-[#E2EAE3]">
            <div>
              <label
                htmlFor="report-filter-type"
                className="block text-xs font-medium text-[#64756A] mb-1"
              >
                Biomass Type
              </label>
              <select
                id="report-filter-type"
                className="w-full h-10 px-2.5 text-sm border border-[#E2EAE3] rounded-lg bg-white text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                value={biomassTypeFilter}
                onChange={(e) => setBiomassTypeFilter(e.target.value)}
              >
                <option value="ALL">All Biomass Types</option>
                {getBiomassTypes().map((bt) => (
                  <option key={bt.id} value={bt.id}>
                    {bt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="report-filter-validation"
                className="block text-xs font-medium text-[#64756A] mb-1"
              >
                Validation Status
              </label>
              <select
                id="report-filter-validation"
                className="w-full h-10 px-2.5 text-sm border border-[#E2EAE3] rounded-lg bg-white text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                value={validationFilter}
                onChange={(e) => setValidationFilter(e.target.value)}
              >
                <option value="ALL">All Validation Statuses</option>
                <option value="Validated">Validated</option>
                <option value="Pending Validation">Pending Validation</option>
                <option value="Under Review">Under Review</option>
                <option value="Returned for Correction">Returned for Correction</option>
                <option value="Draft">Draft</option>
                <option value="Rejected">Rejected</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="report-filter-availability"
                className="block text-xs font-medium text-[#64756A] mb-1"
              >
                Availability Status
              </label>
              <select
                id="report-filter-availability"
                className="w-full h-10 px-2.5 text-sm border border-[#E2EAE3] rounded-lg bg-white text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                value={availabilityFilter}
                onChange={(e) => setAvailabilityFilter(e.target.value)}
              >
                <option value="ALL">All Availability Statuses</option>
                <option value="Available">Available</option>
                <option value="Partly Available">Partly Available</option>
                <option value="Unavailable">Unavailable</option>
                <option value="Not Established">Not Established</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="report-filter-currency"
                className="block text-xs font-medium text-[#64756A] mb-1"
              >
                Record Currency
              </label>
              <select
                id="report-filter-currency"
                className="w-full h-10 px-2.5 text-sm border border-[#E2EAE3] rounded-lg bg-white text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                value={currencyFilter}
                onChange={(e) => setCurrencyFilter(e.target.value)}
              >
                <option value="ALL">All Currencies</option>
                <option value="Current">Current</option>
                <option value="Requires Update">Requires Update</option>
                <option value="Stale">Stale</option>
                <option value="Expired">Expired</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="report-filter-period"
                className="block text-xs font-medium text-[#64756A] mb-1"
              >
                Reporting Period
              </label>
              <select
                id="report-filter-period"
                className="w-full h-10 px-2.5 text-sm border border-[#E2EAE3] rounded-lg bg-white text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                value={periodFilter}
                onChange={(e) => setPeriodFilter(e.target.value)}
              >
                <option value="ALL">All Periods</option>
                <option value="ACTIVE_NOW">Active Availability Window</option>
                <option value="EXPIRING_30D">Expiring Within 30 Days</option>
                <option value="EXPIRED_WINDOW">Expired Availability Window</option>
                <option value="FLEXIBLE">No Dates Specified</option>
                {declaredReferencePeriods.map((rp) => (
                  <option key={rp} value={`REF_PERIOD:${rp}`}>
                    Period: {rp}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </FilterPanel>

      {/* Prompt 11C: Report Metadata Panel */}
      <Card className="border-[#C3DFC8] bg-white">
        <CardHeader className="border-b border-[#E2EAE3] pb-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <CardTitle className="text-base flex items-center gap-2">
              <FileSpreadsheet size={18} className="text-[#006B45]" />
              <span>Report Metadata — {reportMetadata.title}</span>
            </CardTitle>
            <CardDescription className="mt-0.5">
              Audit-aligned scope, quantity basis, included statuses, and known data limitations for this view and CSV export.
            </CardDescription>
          </div>
          <span className="text-xs font-semibold text-[#006B45] tabular-nums whitespace-nowrap">
            {filteredItems.length} matching {filteredItems.length === 1 ? 'record' : 'records'}
          </span>
        </CardHeader>
        <CardContent className="pt-4">
          <dl className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
            <div>
              <dt className="font-semibold uppercase tracking-wider text-[#64756A]">Report Title</dt>
              <dd className="text-[#1E3328] font-semibold mt-1">{reportMetadata.title}</dd>
            </div>
            <div>
              <dt className="font-semibold uppercase tracking-wider text-[#64756A]">Generation Date</dt>
              <dd className="text-[#1E3328] font-medium mt-1 tabular-nums">{reportMetadata.generatedAt}</dd>
            </div>
            <div>
              <dt className="font-semibold uppercase tracking-wider text-[#64756A]">Reporting Period</dt>
              <dd className="text-[#1E3328] font-medium mt-1">{reportMetadata.reportingPeriodText}</dd>
            </div>
            <div>
              <dt className="font-semibold uppercase tracking-wider text-[#64756A]">Quantity Unit</dt>
              <dd className="text-[#1E3328] font-medium mt-1">{reportMetadata.quantityUnitText}</dd>
            </div>
            <div className="md:col-span-2">
              <dt className="font-semibold uppercase tracking-wider text-[#64756A]">Applied Filters</dt>
              <dd className="text-[#1E3328] font-medium mt-1">{reportMetadata.appliedFiltersText}</dd>
            </div>
            <div className="md:col-span-2">
              <dt className="font-semibold uppercase tracking-wider text-[#64756A]">Quantity Basis</dt>
              <dd className="text-[#1E3328] font-medium mt-1">{reportMetadata.quantityBasisText}</dd>
            </div>
            <div className="md:col-span-2">
              <dt className="font-semibold uppercase tracking-wider text-[#64756A]">Included Record Statuses</dt>
              <dd className="text-[#1E3328] font-medium mt-1">{reportMetadata.includedStatusesText}</dd>
            </div>
            <div className="md:col-span-2">
              <dt className="font-semibold uppercase tracking-wider text-[#64756A]">Relevant Data Limitations</dt>
              <dd className="text-[#64756A] mt-1 leading-relaxed">{reportMetadata.limitationsText}</dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      {isLoading && records.length === 0 ? (
        <LoadingState label="Generating monitoring report..." />
      ) : (
        <>
          {/* 1. BIOMASS AVAILABILITY SUMMARY */}
          {showSection('AVAILABILITY') && (
            <section aria-label="Biomass Availability Summary" className="space-y-4">
              {basisAndPeriodAnalysis.hasIncompatibleComparison && (
                <AlertBanner variant="warning" title="Different Reporting Bases or Periods Detected">
                  The filtered dataset includes records with different quantity reporting bases or reference periods. To prevent misleading totals, a single combined operational volume is withheld—review the separated basis/period table below or filter by a specific Reporting Period.
                </AlertBanner>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <Card className="border-[#C3DFC8] bg-white">
                  <CardContent className="p-5 flex items-center">
                    <div className="w-11 h-11 rounded-xl bg-[#EAF4EC] flex items-center justify-center text-[#006B45] mr-3.5 shrink-0">
                      <Scale size={21} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#64756A] uppercase tracking-wider">
                        Current Validated Eligible
                      </p>
                      {basisAndPeriodAnalysis.hasIncompatibleComparison ? (
                        <p className="text-base font-bold text-[#9C6E00] mt-1">
                          Not Combined (Mixed Basis)
                        </p>
                      ) : (
                        <p className="text-2xl font-extrabold text-[#006B45] mt-0.5 tabular-nums">
                          {basisAndPeriodAnalysis.currentEligibleTonnes.toLocaleString()}{' '}
                          <span className="text-sm font-semibold text-[#48A818]">MT</span>
                        </p>
                      )}
                      <p className="text-[11px] text-[#64756A] mt-0.5 tabular-nums">
                        {basisAndPeriodAnalysis.currentEligibleCount} currently eligible records
                      </p>
                    </div>
                  </CardContent>
                </Card>

                <Card className="border-[#E2EAE3] bg-white">
                  <CardContent className="p-5 flex items-center">
                    <div className="w-11 h-11 rounded-xl bg-[#F7FAF7] border border-[#E2EAE3] flex items-center justify-center text-[#1E3328] mr-3.5 shrink-0">
                      <Layers size={21} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#64756A] uppercase tracking-wider">
                        Historical Gross Reported
                      </p>
                      {basisAndPeriodAnalysis.hasIncompatibleComparison ? (
                        <p className="text-base font-bold text-[#9C6E00] mt-1">
                          See Basis Breakdown
                        </p>
                      ) : (
                        <p className="text-2xl font-extrabold text-[#1E3328] mt-0.5 tabular-nums">
                          {basisAndPeriodAnalysis.historicalGrossTonnes.toLocaleString()}{' '}
                          <span className="text-sm font-semibold text-[#64756A]">MT</span>
                        </p>
                      )}
                      <p className="text-[11px] text-[#64756A] mt-0.5 tabular-nums">
                        Across {filteredItems.length} matching records (incl. non-eligible)
                      </p>
                    </div>
                  </CardContent>
                </Card>

                <Card className="border-[#E2EAE3] bg-white">
                  <CardContent className="p-5 flex items-center">
                    <div className="w-11 h-11 rounded-xl bg-[#EAF4EC] flex items-center justify-center text-[#006B45] mr-3.5 shrink-0">
                      <ShieldCheck size={21} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#64756A] uppercase tracking-wider">
                        Validated Records
                      </p>
                      <p className="text-2xl font-extrabold text-[#1E3328] mt-0.5 tabular-nums">
                        {basisAndPeriodAnalysis.historicalValidatedCount}
                      </p>
                      <p className="text-[11px] text-[#64756A] mt-0.5 tabular-nums">
                        {basisAndPeriodAnalysis.theoreticalCount} marked theoretical estimate
                      </p>
                    </div>
                  </CardContent>
                </Card>

                <Card className="border-[#E2EAE3] bg-white">
                  <CardContent className="p-5 flex items-center">
                    <div className="w-11 h-11 rounded-xl bg-[#FFF7E2] flex items-center justify-center text-[#9C6E00] mr-3.5 shrink-0">
                      <AlertTriangle size={21} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#8F6500] uppercase tracking-wider">
                        Freshness Follow-Up
                      </p>
                      <p className="text-2xl font-extrabold text-[#1E3328] mt-0.5 tabular-nums">
                        {freshnessQueue.length}
                      </p>
                      <p className="text-[11px] text-[#64756A] mt-0.5 tabular-nums">
                        {basisAndPeriodAnalysis.unestablishedCount} not-established quantities
                      </p>
                    </div>
                  </CardContent>
                </Card>
              </div>

              {/* Separated Reporting Basis & Reference Period Table */}
              <Card>
                <CardHeader className="border-b border-[#E2EAE3] pb-4">
                  <CardTitle className="text-base">
                    Historical Gross Reported vs. Current Eligible Availability by Basis &amp; Period
                  </CardTitle>
                  <CardDescription>
                    Prevents combining incompatible reporting bases or periods while clearly separating historical gross entries from current buyer-eligible availability.
                  </CardDescription>
                </CardHeader>
                <CardContent className="p-0">
                  {basisAndPeriodAnalysis.groups.length === 0 ? (
                    <div className="p-8 text-center text-sm text-[#64756A]">
                      No matching biomass records for the current filter selection.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse">
                        <thead className="bg-[#F7FAF7] border-b border-[#E2EAE3]">
                          <tr className="text-xs font-semibold uppercase tracking-wider text-[#64756A]">
                            <th className="px-4 py-3">Quantity Reporting Basis</th>
                            <th className="px-4 py-3">Reference Period</th>
                            <th className="px-4 py-3 text-right">Matching Records</th>
                            <th className="px-4 py-3 text-right">Eligible Records</th>
                            <th className="px-4 py-3 text-right">Historical Gross Reported (MT)</th>
                            <th className="px-4 py-3 text-right">Current Eligible Available (MT)</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E2EAE3] text-sm">
                          {basisAndPeriodAnalysis.groups.map((grp) => (
                            <tr key={grp.key} className="hover:bg-[#F7FAF7]/60">
                              <td className="px-4 py-3 font-medium text-[#1E3328]">
                                {grp.reportingBasis}
                              </td>
                              <td className="px-4 py-3 text-[#64756A]">{grp.referencePeriod}</td>
                              <td className="px-4 py-3 text-right tabular-nums text-[#1E3328]">
                                {grp.recordCount}
                              </td>
                              <td className="px-4 py-3 text-right tabular-nums text-[#006B45] font-semibold">
                                {grp.eligibleCount}
                              </td>
                              <td className="px-4 py-3 text-right tabular-nums text-[#1E3328]">
                                {grp.historicalReportedTonnes.toLocaleString()} MT
                              </td>
                              <td className="px-4 py-3 text-right tabular-nums font-bold text-[#006B45]">
                                {grp.currentEligibleTonnes.toLocaleString()} MT
                                {grp.hasUnestablished && (
                                  <span className="block text-[11px] font-normal text-[#64756A]">
                                    Excludes Not Established qty
                                  </span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </CardContent>
              </Card>
            </section>
          )}

          {/* 2 & 3. BIOMASS VOLUME BY CATEGORY + VALIDATION STATUS DISTRIBUTION */}
          {(showSection('CATEGORY') || showSection('VALIDATION')) && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {showSection('CATEGORY') && (
                <Card className="flex flex-col">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <BarChart3 size={18} className="text-[#006B45]" />
                      <span>Biomass Volume by Category (MT)</span>
                    </CardTitle>
                    <CardDescription>
                      Historical gross reported volume vs. current validated eligible availability per biomass category.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex-1 min-h-[300px]">
                    {categoryBreakdown.length === 0 ? (
                      <div className="h-64 flex items-center justify-center text-sm text-[#64756A]">
                        No category records match the current filters.
                      </div>
                    ) : basisAndPeriodAnalysis.hasIncompatibleComparison ? (
                      <div className="space-y-3">
                        <AlertBanner variant="info">
                          Cross-basis comparison active: category counts are shown without combining incompatible bases. Filter by Reporting Period to view summed MT charts.
                        </AlertBanner>
                        <div className="divide-y divide-[#E2EAE3] border border-[#E2EAE3] rounded-xl">
                          {categoryBreakdown.map((cat) => (
                            <div
                              key={cat.typeId}
                              className="px-4 py-2.5 flex items-center justify-between text-sm"
                            >
                              <span className="font-medium text-[#1E3328]">{cat.categoryName}</span>
                              <span className="text-xs text-[#64756A] tabular-nums">
                                {cat.recordCount} {cat.recordCount === 1 ? 'record' : 'records'}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <ResponsiveContainer width="100%" height={300}>
                        <BarChart
                          data={categoryBreakdown}
                          margin={{ top: 16, right: 24, left: 8, bottom: 28 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2EAE3" />
                          <XAxis
                            dataKey="categoryName"
                            tick={{ fontSize: 11, fill: '#64756A' }}
                            axisLine={false}
                            tickLine={false}
                            interval={0}
                            angle={-18}
                            textAnchor="end"
                          />
                          <YAxis
                            tick={{ fontSize: 11, fill: '#64756A' }}
                            axisLine={false}
                            tickLine={false}
                            unit=" MT"
                          />
                          <Tooltip
                            formatter={(value: any, name: any) => [
                              `${Number(value).toLocaleString()} MT`,
                              name === 'totalQuantityTonnes'
                                ? 'Historical Gross Reported'
                                : 'Current Eligible Available',
                            ]}
                          />
                          <Bar
                            dataKey="totalQuantityTonnes"
                            name="totalQuantityTonnes"
                            fill="#C3DFC8"
                            radius={[4, 4, 0, 0]}
                            maxBarSize={32}
                          />
                          <Bar
                            dataKey="availableQuantityTonnes"
                            name="availableQuantityTonnes"
                            fill="#006B45"
                            radius={[4, 4, 0, 0]}
                            maxBarSize={32}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    )}
                  </CardContent>
                </Card>
              )}

              {showSection('VALIDATION') && (
                <Card className="flex flex-col">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <CheckCircle2 size={18} className="text-[#006B45]" />
                      <span>Validation Status &amp; Record Currency Distribution</span>
                    </CardTitle>
                    <CardDescription>
                      Separated verification state and currency breakdown across matching records.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex-1 space-y-4">
                    {validationDistribution.length === 0 ? (
                      <div className="h-64 flex items-center justify-center text-sm text-[#64756A]">
                        No records match the current filters.
                      </div>
                    ) : (
                      <>
                        <ResponsiveContainer width="100%" height={220}>
                          <PieChart>
                            <Pie
                              data={validationDistribution}
                              cx="50%"
                              cy="50%"
                              innerRadius={52}
                              outerRadius={84}
                              paddingAngle={2}
                              dataKey="value"
                              label={({ name, value }) => `${name} (${value})`}
                              labelLine={{ stroke: '#C3DFC8', strokeWidth: 1 }}
                            >
                              {validationDistribution.map((_, index) => (
                                <Cell
                                  key={`val-cell-${index}`}
                                  fill={CHART_COLORS[index % CHART_COLORS.length]}
                                />
                              ))}
                            </Pie>
                            <Tooltip />
                          </PieChart>
                        </ResponsiveContainer>

                        <div className="pt-3 border-t border-[#E2EAE3] space-y-2">
                          <p className="text-xs font-semibold uppercase tracking-wider text-[#64756A]">
                            Currency Breakdown
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {currencyDistribution.map((cur) => (
                              <div
                                key={cur.name}
                                className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg border border-[#E2EAE3] bg-[#F7FAF7]"
                              >
                                <StatusBadge status={cur.name} />
                                <span className="text-xs font-bold text-[#1E3328] tabular-nums">
                                  {cur.value}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      </>
                    )}
                  </CardContent>
                </Card>
              )}
            </div>
          )}

          {/* 4 & 7. GEOGRAPHIC DISTRIBUTION + BUYER INQUIRY STATUS */}
          {(showSection('GEOGRAPHIC') || showSection('INQUIRIES')) && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {showSection('GEOGRAPHIC') && (
                <Card className="flex flex-col">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <MapPin size={18} className="text-[#006B45]" />
                      <span>Geographic Distribution</span>
                    </CardTitle>
                    <CardDescription>
                      Barangay-level breakdown disambiguated by city/municipality, province, and region.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex-1">
                    {barangayRankings.length === 0 ? (
                      <div className="py-10 text-center text-sm text-[#64756A]">
                        No location distribution data matches the current filters.
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {barangayRankings.slice(0, activeCategory === 'GEOGRAPHIC' ? 20 : 6).map((b, idx) => (
                          <div
                            key={b.locationKey}
                            className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#F7FAF7] border border-[#E2EAE3]"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <span className="w-6 h-6 rounded-md bg-[#EAF4EC] border border-[#C3DFC8] text-[#006B45] text-xs font-bold flex items-center justify-center shrink-0 tabular-nums">
                                {idx + 1}
                              </span>
                              <div className="min-w-0">
                                <p className="font-semibold text-[#1E3328] text-sm truncate">
                                  {b.barangay}
                                </p>
                                <p className="text-xs text-[#64756A] truncate">
                                  {[b.city, b.province, b.region].filter(Boolean).join(', ') ||
                                    'Unspecified hierarchy'}
                                </p>
                                <p className="text-[11px] text-[#64756A] tabular-nums">
                                  {b.recordCount} {b.recordCount === 1 ? 'record' : 'records'}
                                </p>
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              {basisAndPeriodAnalysis.hasIncompatibleComparison ? (
                                <span className="text-xs font-medium text-[#64756A]">
                                  Mixed bases
                                </span>
                              ) : (
                                <>
                                  <p className="font-bold text-[#1E3328] text-sm tabular-nums">
                                    {b.totalVolumeTonnes.toLocaleString()} MT
                                  </p>
                                  <p className="text-xs text-[#006B45] font-semibold tabular-nums">
                                    {b.availableVolumeTonnes.toLocaleString()} MT eligible
                                  </p>
                                </>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              )}

              {showSection('INQUIRIES') && canViewInquiries && (
                <Card className="flex flex-col">
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <MessageSquare size={18} className="text-[#006B45]" />
                      <span>Buyer Inquiry Status</span>
                    </CardTitle>
                    <CardDescription>
                      Non-binding inquiry counts aligned with current filters; status changes never alter reported biomass quantities.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex-1 space-y-4">
                    {inquiryStatusDistribution.length === 0 ? (
                      <div className="py-12 text-center text-sm text-[#64756A]">
                        No buyer inquiries match the current filters.
                      </div>
                    ) : (
                      <>
                        <ResponsiveContainer width="100%" height={220}>
                          <PieChart>
                            <Pie
                              data={inquiryStatusDistribution}
                              cx="50%"
                              cy="50%"
                              innerRadius={52}
                              outerRadius={84}
                              paddingAngle={2}
                              dataKey="value"
                              label={({ name, value }) => `${name} (${value})`}
                              labelLine={{ stroke: '#C3DFC8', strokeWidth: 1 }}
                            >
                              {inquiryStatusDistribution.map((_, index) => (
                                <Cell
                                  key={`inq-cell-${index}`}
                                  fill={CHART_COLORS[(index + 1) % CHART_COLORS.length]}
                                />
                              ))}
                            </Pie>
                            <Tooltip />
                          </PieChart>
                        </ResponsiveContainer>

                        <div className="pt-3 border-t border-[#E2EAE3] flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="text-[#64756A] tabular-nums">
                            Total Matching Inquiries:{' '}
                            <strong className="text-[#1E3328]">{filteredInquiries.length}</strong>
                          </span>
                          <Link
                            to="/inquiries"
                            className="font-semibold text-[#006B45] hover:underline"
                          >
                            Open Buyer Inquiries &rarr;
                          </Link>
                        </div>
                      </>
                    )}
                  </CardContent>
                </Card>
              )}
            </div>
          )}

          {/* 5. RECORD FRESHNESS AND REVALIDATION QUEUE (Prompt 11D) */}
          {showSection('FRESHNESS') && (
            <section aria-label="Record Freshness and Revalidation Queue" className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold text-[#1E3328] flex items-center gap-2">
                    <RefreshCw size={18} className="text-[#9C6E00]" />
                    <span>Freshness &amp; Revalidation Queue</span>
                  </h2>
                  <p className="text-xs sm:text-sm text-[#64756A]">
                    Records flagged for Coordinator follow-up, availability window renewal, correction, or revalidation.
                  </p>
                </div>
                <span className="text-xs font-semibold text-[#8F6500] bg-[#FFF7E2] border border-[#F5DA8A] px-2.5 py-1 rounded-md tabular-nums whitespace-nowrap">
                  {freshnessQueue.length} flagged {freshnessQueue.length === 1 ? 'record' : 'records'}
                </span>
              </div>

              <DataTable
                columns={freshnessColumns}
                data={freshnessQueue}
                keyExtractor={(row) => row.id}
                emptyState={
                  <EmptyState
                    icon={<CheckCircle2 size={20} />}
                    title="No records currently require freshness review"
                    description="All matching operational records are current, verified, and within valid availability windows."
                  />
                }
              />
            </section>
          )}

          {/* 6. INFORMATION-BASED AGGREGATION SUMMARIES */}
          {showSection('AGGREGATION') && (
            <Card>
              <CardHeader className="border-b border-[#E2EAE3] pb-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <CardTitle className="text-base flex items-center gap-2">
                    <ClipboardList size={18} className="text-[#006B45]" />
                    <span>Information-Based Aggregation Summaries</span>
                  </CardTitle>
                  <CardDescription className="mt-0.5">
                    Distinguishes historical consolidated reported quantities from current eligible consolidated availability without physical warehousing.
                  </CardDescription>
                </div>
                <Link
                  to="/aggregation-hubs"
                  className="text-xs font-semibold text-[#006B45] hover:underline whitespace-nowrap"
                >
                  Open Aggregation Workspace &rarr;
                </Link>
              </CardHeader>
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-[#F7FAF7] border-b border-[#E2EAE3] text-xs uppercase text-[#64756A] font-semibold tracking-wider">
                        <th className="px-4 py-3">Group</th>
                        <th className="px-4 py-3">Biomass Type</th>
                        <th className="px-4 py-3">Monitoring Status</th>
                        <th className="px-4 py-3 text-right">Members (Eligible / Total)</th>
                        <th className="px-4 py-3 text-right">Historical Reported</th>
                        <th className="px-4 py-3 text-right">Current Eligible Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2EAE3] text-sm">
                      {aggregationMonitoringRows.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-4 py-8 text-center text-[#64756A]">
                            No aggregation groups match the current filters.
                          </td>
                        </tr>
                      ) : (
                        aggregationMonitoringRows.map((row) => (
                          <tr key={row.group.id} className="hover:bg-[#F7FAF7]/60 transition-colors">
                            <td className="px-4 py-3">
                              <Link
                                to={`/aggregation-hubs?groupId=${encodeURIComponent(row.group.id)}`}
                                className="font-semibold text-[#006B45] hover:underline block"
                              >
                                {row.group.name}
                              </Link>
                              <span className="font-mono text-[11px] text-[#64756A]">
                                {row.group.id} · {row.monitoring.reportingPeriodLabel}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-[#1E3328]">{row.biomassTypeLabel}</td>
                            <td className="px-4 py-3">
                              <div className="space-y-1">
                                <StatusBadge
                                  status={
                                    row.monitoring.monitoringStatus === 'Active'
                                      ? 'Active'
                                      : row.monitoring.monitoringStatus === 'Needs Review'
                                      ? 'Requires Update'
                                      : 'Unavailable'
                                  }
                                />
                                {row.monitoring.statusReason && (
                                  <p className="text-[11px] text-[#64756A] max-w-xs">
                                    {row.monitoring.statusReason}
                                  </p>
                                )}
                              </div>
                            </td>
                            <td className="px-4 py-3 text-right tabular-nums text-[#1E3328]">
                              {row.eligibleCount} / {row.memberCount}
                            </td>
                            <td className="px-4 py-3 text-right tabular-nums text-[#64756A]">
                              {row.monitoring.historicalReportedTotal !== null
                                ? `${row.monitoring.historicalReportedTotal.toLocaleString()} ${row.monitoring.unitLabel}`
                                : 'Mixed Units'}
                            </td>
                            <td className="px-4 py-3 text-right tabular-nums font-bold text-[#006B45]">
                              {row.monitoring.currentEligibleTotal !== null ? (
                                `${row.monitoring.currentEligibleTotal.toLocaleString()} ${row.monitoring.unitLabel}`
                              ) : (
                                <span
                                  className="text-xs font-medium text-[#64756A]"
                                  title={NOT_ESTABLISHED_QTY_EXPLANATION}
                                >
                                  Not Established
                                </span>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
};
