import React, { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { format } from 'date-fns';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import {
  Scale,
  FileCheck2,
  Tractor,
  MapPin,
  Layers,
  Download,
  Building2,
  LogIn,
  BarChart3,
  Sprout,
} from 'lucide-react';
import { AggregationStatus, Location, RecordStatus } from '../types';
import { useData } from '../store/DataContext';
import {
  calculateBarangayRankings,
  calculateCategoryBreakdown,
  calculateCoreMetrics,
  convertToMetricTonnes,
} from '../utils/analytics';
import {
  evaluateAggregationCompatibility,
  evaluateRecordEligibility,
  isPubliclyVisibleRecord,
} from '../utils/biomassRules';
import {
  formatLocationHierarchy,
  normalizeRegionName,
  resolveLocationRegion,
} from '../utils/philippineLocations';
import { PublicHeader } from '../components/PublicHeader';
import { PublicBiomassMap } from '../components/PublicBiomassMap';
import { BrandLogo } from '../components/BrandLogo';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { StatusBadge } from '../components/ui/StatusBadge';
import { KpiCard } from '../components/ui/KpiCard';
import { SearchBar } from '../components/ui/SearchBar';
import { FilterPanel } from '../components/ui/FilterPanel';
import { DataTable, DataTableColumn } from '../components/ui/DataTable';
import { AlertBanner } from '../components/ui/AlertBanner';
import { EmptyState } from '../components/ui/EmptyState';
import { LoadingState } from '../components/ui/LoadingState';
import { LocationFilterSelects } from '../components/LocationSelector';

const safeFormatDate = (value?: string, fmt = 'MMM d, yyyy'): string => {
  if (!value) return 'Flexible';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? 'Flexible' : format(d, fmt);
};

const PAGE_SIZE = 8;

interface PublicDirectoryRow {
  id: string;
  typeLabel: string;
  sourceCategory: string;
  generalizedLocation: string;
  region: string;
  totalReportedQty: number;
  unitLabel: string;
  remainingEstablished: boolean;
  remainingQty: number | null;
  periodText: string;
  availabilityStatus: string;
  recordCurrency: string;
  lastUpdated: string;
}

export const PublicDashboard: React.FC = () => {
  const { publicDataset, isPublicLoading, publicError } = useData();
  const location = useLocation();
  const navigate = useNavigate();

  const [activeSection, setActiveSection] = useState<string>('overview');
  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [locationFilter, setLocationFilter] = useState({
    region: 'ALL',
    province: 'ALL',
    city: 'ALL',
    barangay: 'ALL',
  });
  const [currentPage, setCurrentPage] = useState(1);

  const scrollToSection = (sectionId: string) => {
    setActiveSection(sectionId);
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  useEffect(() => {
    const state = location.state as { targetSection?: string } | null;
    if (state?.targetSection) {
      const target = state.targetSection;
      const timer = setTimeout(() => {
        scrollToSection(target);
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [location.state]);

  const {
    records,
    sources,
    locations,
    referenceData,
    aggregationGroups,
    aggregationMembers,
  } = publicDataset;

  // Strictly enforce public visibility rules (validated records only)
  const publicApprovedRecords = useMemo(
    () => records.filter((r) => isPubliclyVisibleRecord(r)),
    [records]
  );

  const sourceMap = useMemo(() => new Map(sources.map((s) => [s.id, s])), [sources]);
  const locationMap = useMemo(() => new Map(locations.map((l) => [l.id, l])), [locations]);
  const refMap = useMemo(() => new Map(referenceData.map((r) => [r.id, r])), [referenceData]);

  const biomassTypes = useMemo(
    () => referenceData.filter((r) => r.category === 'BIOMASS_TYPE' && r.isActive),
    [referenceData]
  );

  const evaluatedRecords = useMemo(
    () =>
      publicApprovedRecords.map((record) => {
        const source = sourceMap.get(record.sourceId);
        const loc = locationMap.get(source?.locationId || record.locationId);
        const eligibility = evaluateRecordEligibility(record, referenceData, source, loc);
        return { record, source, location: loc, eligibility };
      }),
    [publicApprovedRecords, sourceMap, locationMap, referenceData]
  );

  const eligibleForInquiryCount = useMemo(
    () => evaluatedRecords.filter((item) => item.eligibility.isBuyerEligible).length,
    [evaluatedRecords]
  );

  const coreMetrics = useMemo(
    () => calculateCoreMetrics(publicApprovedRecords, referenceData),
    [publicApprovedRecords, referenceData]
  );

  const validatedSourceCount = useMemo(
    () => new Set(publicApprovedRecords.map((r) => r.sourceId)).size,
    [publicApprovedRecords]
  );

  const recordedBiomassTypesCount = useMemo(
    () => new Set(publicApprovedRecords.map((r) => r.biomassTypeId)).size,
    [publicApprovedRecords]
  );

  const utilizationStats = useMemo(() => {
    let availableTonnes = 0;
    let internalTonnes = 0;
    let reservedTonnes = 0;

    evaluatedRecords.forEach(({ record, eligibility }) => {
      const totalT = convertToMetricTonnes(record.quantity, record.originalUnit, referenceData);
      const reservedT =
        record.reservedQuantity !== undefined
          ? convertToMetricTonnes(record.reservedQuantity, record.originalUnit, referenceData)
          : 0;

      const currentUseT =
        record.currentUseQuantity !== undefined && record.currentUseQuantity > 0
          ? convertToMetricTonnes(record.currentUseQuantity, record.originalUnit, referenceData)
          : record.externalAvailability === 'NOT_AVAILABLE'
          ? totalT
          : 0;

      internalTonnes += currentUseT;
      reservedTonnes += reservedT;

      if (
        eligibility.isBuyerEligible &&
        eligibility.remainingQuantity.isEstablished &&
        eligibility.remainingQuantity.quantity !== null
      ) {
        availableTonnes += convertToMetricTonnes(
          eligibility.remainingQuantity.quantity,
          record.originalUnit,
          referenceData
        );
      }
    });

    const totalT = Math.round((availableTonnes + internalTonnes + reservedTonnes) * 10) / 10;
    return {
      availableTonnes: Math.round(availableTonnes * 10) / 10,
      internalTonnes: Math.round(internalTonnes * 10) / 10,
      reservedTonnes: Math.round(reservedTonnes * 10) / 10,
      totalT,
      availablePercent: totalT > 0 ? Math.round((availableTonnes / totalT) * 100) : 0,
      internalPercent: totalT > 0 ? Math.round((internalTonnes / totalT) * 100) : 0,
      reservedPercent: totalT > 0 ? Math.round((reservedTonnes / totalT) * 100) : 0,
    };
  }, [evaluatedRecords, referenceData]);

  const categoryBreakdown = useMemo(
    () => calculateCategoryBreakdown(publicApprovedRecords, referenceData),
    [publicApprovedRecords, referenceData]
  );

  const aggregationSummary = useMemo(() => {
    const activeGroups = aggregationGroups.filter((g) => g.status === AggregationStatus.ACTIVE);
    const seenRecordIds = new Set<string>();
    let uniqueTotalTonnes = 0;

    const groupRows = activeGroups.map((group) => {
      const members = aggregationMembers.filter((m) => m.groupId === group.id && m.isActive);
      const memberRecords = members
        .map((m) => publicApprovedRecords.find((r) => r.id === m.biomassRecordId))
        .filter((r): r is NonNullable<typeof r> => Boolean(r));

      const compatibility = evaluateAggregationCompatibility(memberRecords, referenceData);
      let groupTonnes = 0;

      if (compatibility.isCompatible) {
        memberRecords.forEach((rec) => {
          const src = sourceMap.get(rec.sourceId);
          const loc = locationMap.get(src?.locationId || rec.locationId);
          const rem = evaluateRecordEligibility(rec, referenceData, src, loc).remainingQuantity;
          if (rem.isEstablished && rem.quantity !== null) {
            const t = convertToMetricTonnes(rem.quantity, rec.originalUnit, referenceData);
            groupTonnes += t;
            if (!seenRecordIds.has(rec.id)) {
              seenRecordIds.add(rec.id);
              uniqueTotalTonnes += t;
            }
          }
        });
      }

      return {
        id: group.id,
        name: group.name,
        biomassType: refMap.get(group.biomassTypeId)?.label || 'Biomass',
        memberCount: memberRecords.length,
        displayTotal:
          compatibility.isCompatible && compatibility.totalRemainingQuantity !== null
            ? `${compatibility.totalRemainingQuantity.toLocaleString()} ${compatibility.canonicalUnitLabel}`
            : 'Not Established',
        totalTonnes: Math.round(groupTonnes * 10) / 10,
        updatedAt: group.updatedAt,
      };
    });

    return {
      groupCount: activeGroups.length,
      uniqueTotalTonnes: Math.round(uniqueTotalTonnes * 10) / 10,
      groupRows,
    };
  }, [aggregationGroups, aggregationMembers, publicApprovedRecords, refMap, referenceData]);

  const barangayRankings = useMemo(
    () => calculateBarangayRankings(publicApprovedRecords, locations, sources, referenceData),
    [publicApprovedRecords, locations, sources, referenceData]
  );

  const availableFilterLocations = useMemo(() => {
    const map = new Map<string, Location>();
    evaluatedRecords.forEach(({ location: loc }) => {
      if (loc) map.set(loc.id, loc);
    });
    return Array.from(map.values());
  }, [evaluatedRecords]);

  const filteredRecords = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    return evaluatedRecords
      .map((item) => {
        const typeLabel = refMap.get(item.record.biomassTypeId)?.label || 'Biomass';
        const unitLabel = refMap.get(item.record.originalUnit)?.label || '';
        return { ...item, typeLabel, unitLabel };
      })
      .filter(({ typeLabel, source, location: loc, record }) => {
        if (typeFilter !== 'ALL' && record.biomassTypeId !== typeFilter) return false;

        const hasLocFilter =
          locationFilter.region !== 'ALL' ||
          locationFilter.province !== 'ALL' ||
          locationFilter.city !== 'ALL' ||
          locationFilter.barangay !== 'ALL';
        if (hasLocFilter) {
          if (!loc) return false;
          if (
            locationFilter.region !== 'ALL' &&
            normalizeRegionName(loc.region) !== locationFilter.region
          ) {
            return false;
          }
          if (locationFilter.province !== 'ALL' && loc.province !== locationFilter.province) {
            return false;
          }
          if (locationFilter.city !== 'ALL' && loc.city !== locationFilter.city) {
            return false;
          }
          if (locationFilter.barangay !== 'ALL' && loc.barangay !== locationFilter.barangay) {
            return false;
          }
        }

        if (!query) return true;
        const locStr = formatLocationHierarchy(loc).toLowerCase();
        return (
          typeLabel.toLowerCase().includes(query) ||
          (source?.type || '').toLowerCase().includes(query) ||
          locStr.includes(query)
        );
      });
  }, [evaluatedRecords, refMap, typeFilter, locationFilter, searchTerm]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, typeFilter, locationFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / PAGE_SIZE));
  const paginatedRows: PublicDirectoryRow[] = filteredRecords
    .slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)
    .map(({ record, typeLabel, unitLabel, source, location: loc, eligibility }) => {
      const periodText =
        record.availabilityPeriodStart && record.availabilityPeriodEnd
          ? `${safeFormatDate(record.availabilityPeriodStart, 'MMM d')} – ${safeFormatDate(
              record.availabilityPeriodEnd,
              'MMM d, yyyy'
            )}`
          : record.availabilityPeriodStart
          ? `From ${safeFormatDate(record.availabilityPeriodStart)}`
          : 'Flexible / Ongoing';

      return {
        id: record.id,
        typeLabel,
        sourceCategory: source?.type || 'Approved Source',
        generalizedLocation: loc
          ? `${loc.barangay}, ${loc.city}, ${loc.province}`
          : 'Location not specified',
        region: loc ? resolveLocationRegion(loc) : 'Philippines',
        totalReportedQty: record.quantity,
        unitLabel: eligibility.remainingQuantity.unitLabel || unitLabel,
        remainingEstablished: eligibility.remainingQuantity.isEstablished,
        remainingQty: eligibility.remainingQuantity.quantity,
        periodText,
        availabilityStatus: eligibility.availabilityStatus,
        recordCurrency: eligibility.recordCurrency,
        lastUpdated: safeFormatDate(record.validationDate || record.lastUpdatedDate),
      };
    });

  const hasActiveFilters =
    searchTerm.trim() !== '' ||
    typeFilter !== 'ALL' ||
    locationFilter.region !== 'ALL' ||
    locationFilter.province !== 'ALL' ||
    locationFilter.city !== 'ALL' ||
    locationFilter.barangay !== 'ALL';

  const resetAllFilters = () => {
    setSearchTerm('');
    setTypeFilter('ALL');
    setLocationFilter({ region: 'ALL', province: 'ALL', city: 'ALL', barangay: 'ALL' });
  };

  const directoryColumns: DataTableColumn<PublicDirectoryRow>[] = [
    {
      key: 'type',
      header: 'Biomass Type',
      render: (row) => (
        <div>
          <p className="font-semibold text-[#1F2933]">{row.typeLabel}</p>
          <p className="text-xs text-[#647067]">{row.sourceCategory}</p>
        </div>
      ),
    },
    {
      key: 'location',
      header: 'Generalized Location',
      render: (row) => (
        <div>
          <p className="font-medium text-[#1F2933]">{row.generalizedLocation}</p>
          <p className="text-xs text-[#647067]">{row.region}</p>
        </div>
      ),
    },
    {
      key: 'quantity',
      header: 'Approved Quantity',
      align: 'right',
      render: (row) => (
        <div className="whitespace-nowrap">
          {row.remainingEstablished && row.remainingQty !== null ? (
            <p className="font-bold text-[#146B4A] tabular-nums">
              {row.remainingQty.toLocaleString()} {row.unitLabel}
            </p>
          ) : (
            <p className="text-xs font-medium text-[#647067]">Not Established</p>
          )}
          <p className="text-[11px] text-[#647067] tabular-nums">
            Reported: {row.totalReportedQty.toLocaleString()} {row.unitLabel}
          </p>
        </div>
      ),
    },
    {
      key: 'period',
      header: 'Availability Period',
      render: (row) => (
        <span className="text-xs text-[#647067] whitespace-nowrap">{row.periodText}</span>
      ),
    },
    {
      key: 'status',
      header: 'Availability & Currency',
      render: (row) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusBadge status={row.availabilityStatus} />
          <StatusBadge status={row.recordCurrency} />
        </div>
      ),
    },
    {
      key: 'updated',
      header: 'Last Relevant Update',
      render: (row) => (
        <span className="text-xs text-[#647067] tabular-nums whitespace-nowrap">
          {row.lastUpdated}
        </span>
      ),
    },
  ];

  const exportSanitizedPublicCSV = (
    items: typeof evaluatedRecords,
    filenamePrefix: string
  ) => {
    const headers = [
      'Biomass Type',
      'Source Category',
      'Barangay',
      'City/Municipality',
      'Province',
      'Region',
      'Total Reported Quantity',
      'Remaining Reported Quantity',
      'Unit',
      'Availability Status',
      'Record Currency',
      'Availability Start',
      'Availability End',
      'Last Relevant Update',
    ];
    const rows = items.map(({ record, source, location: loc, eligibility }) => {
      const typeLabel = refMap.get(record.biomassTypeId)?.label || 'Biomass';
      const unitLabel = refMap.get(record.originalUnit)?.label || '';
      return [
        `"${typeLabel.replace(/"/g, '""')}"`,
        `"${(source?.type || 'Approved Source').replace(/"/g, '""')}"`,
        `"${(loc?.barangay || '').replace(/"/g, '""')}"`,
        `"${(loc?.city || '').replace(/"/g, '""')}"`,
        `"${(loc?.province || '').replace(/"/g, '""')}"`,
        `"${(loc ? resolveLocationRegion(loc) : '').replace(/"/g, '""')}"`,
        String(record.quantity),
        eligibility.remainingQuantity.isEstablished && eligibility.remainingQuantity.quantity !== null
          ? String(eligibility.remainingQuantity.quantity)
          : 'Not Established',
        `"${(eligibility.remainingQuantity.unitLabel || unitLabel).replace(/"/g, '""')}"`,
        eligibility.availabilityStatus,
        eligibility.recordCurrency,
        safeFormatDate(record.availabilityPeriodStart),
        safeFormatDate(record.availabilityPeriodEnd),
        safeFormatDate(record.validationDate || record.lastUpdatedDate),
      ];
    });

    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute(
      'download',
      `${filenamePrefix}_${new Date().toISOString().split('T')[0]}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const asOfLabel = format(new Date(), 'MMM d, yyyy');

  return (
    <div className="min-h-screen bg-[#F7F9F7] text-[#1F2933] flex flex-col">
      <PublicHeader onNavigateSection={scrollToSection} activeSection={activeSection} />

      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-8 sm:space-y-10">
        {/* 2. HERO SECTION */}
        <section id="overview" className="scroll-mt-24">
          <div className="bg-white border border-[#E4E9E5] rounded-2xl p-6 sm:p-8 lg:p-10">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
              <div className="lg:col-span-8 flex flex-col justify-between space-y-5">
                <div className="flex flex-wrap items-center gap-3 text-xs text-[#647067]">
                  <BrandLogo variant="icon" size="md" />
                  <span>AgriCycle Public Biomass Portal</span>
                  <span aria-hidden="true">&middot;</span>
                  <span>Philippines-Wide Structure (Initial Focus: Butuan City &amp; Mindanao)</span>
                </div>

                <div className="space-y-3">
                  <h1 className="text-3xl sm:text-4xl font-extrabold text-[#1F2933] tracking-tight text-balance max-w-2xl leading-tight">
                    Biomass Information for Better Resource Coordination
                  </h1>
                  <p className="text-base text-[#647067] max-w-2xl leading-relaxed">
                    Explore recorded biomass information, discover potential sources, and understand reported availability through an organized information platform.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <Button
                    type="button"
                    onClick={() => scrollToSection('gis-map')}
                    icon={<MapPin size={16} />}
                  >
                    Explore Biomass Map
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => scrollToSection('validated-records')}
                  >
                    View Biomass Information
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => navigate('/login')}
                    icon={<LogIn size={15} />}
                  >
                    Sign In
                  </Button>
                </div>
              </div>

              <div className="lg:col-span-4 bg-[#F7F9F7] border border-[#E4E9E5] rounded-xl p-5 flex flex-col justify-between space-y-4">
                <div className="space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-[#146B4A]">
                    Public Information Scope
                  </p>
                  <p className="text-sm font-semibold text-[#1F2933]">
                    Read-Only Approved Records
                  </p>
                  <p className="text-xs text-[#647067] leading-relaxed">
                    Only coordinator-validated records are summarized here. Unvalidated drafts, precise private coordinates, source contact details, and internal notes are excluded.
                  </p>
                </div>
                <div className="pt-3 border-t border-[#E4E9E5] space-y-1.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[#647067]">Standard Unit</span>
                    <span className="font-semibold text-[#146B4A]">Metric Tonnes (MT)</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[#647067]">As of Date</span>
                    <span className="font-medium text-[#1F2933] tabular-nums">{asOfLabel}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {publicError && (
            <AlertBanner variant="warning" title="Public Overview Notice" className="mt-4">
              {publicError}
            </AlertBanner>
          )}
        </section>

        {/* 3. ABOUT AGRICYCLE */}
        <section id="about-agricycle" aria-labelledby="about-agricycle-heading" className="scroll-mt-24">
          <div className="bg-white border border-[#E4E9E5] rounded-2xl p-6 sm:p-8">
            <div className="max-w-4xl space-y-3">
              <h2
                id="about-agricycle-heading"
                className="text-lg sm:text-xl font-bold text-[#1F2933] tracking-tight"
              >
                About AgriCycle
              </h2>
              <p className="text-sm sm:text-[15px] text-[#647067] leading-relaxed">
                AgriCycle is a community-based Biomass Information Management and Inquiry-Based Market Linkage System designed to organize and present information about biomass resources. It helps make information about biomass sources, reported quantities, existing uses, availability periods, and locations easier to access and understand.
              </p>
              <p className="text-sm sm:text-[15px] text-[#647067] leading-relaxed">
                By bringing these details together in one platform, AgriCycle supports better information sharing and helps connect potential biomass suppliers with interested buyers and institutions.
              </p>
            </div>
          </div>
        </section>

        {/* 4. APPROVED PUBLIC BIOMASS STATISTICS */}
        <section aria-label="Approved Public Biomass Statistics" className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <h2 className="text-lg font-bold text-[#1F2933]">Approved Public Biomass Statistics</h2>
            <p className="text-xs text-[#647067] tabular-nums">
              Derived from validated public records &middot; As of {asOfLabel}
            </p>
          </div>

          {publicApprovedRecords.length === 0 && !isPublicLoading ? (
            <EmptyState
              icon={<Scale size={20} />}
              title="No approved records available."
              description="Approved public statistics will appear once LGU Biomass Coordinators complete validation of submitted records."
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
              <KpiCard
                tone="green"
                label="Available for Inquiry"
                value={isPublicLoading ? '—' : coreMetrics.availableVolumeTonnes.toLocaleString()}
                unit="MT"
                helperText={`${eligibleForInquiryCount} current eligible records (${asOfLabel})`}
                icon={<Scale size={20} />}
              />
              <KpiCard
                tone="default"
                label="Validated Biomass Sources"
                value={isPublicLoading ? '—' : validatedSourceCount.toLocaleString()}
                helperText="Distinct participating sources with approved records"
                icon={<Tractor size={20} />}
              />
              <KpiCard
                tone="neutral"
                label="Total Validated Reported"
                value={isPublicLoading ? '—' : coreMetrics.totalVolumeTonnes.toLocaleString()}
                unit="MT"
                helperText={`Gross reported across ${coreMetrics.validatedCount} validated records`}
                icon={<FileCheck2 size={20} />}
              />
              <KpiCard
                tone="amber"
                label="Biomass Types Recorded"
                value={isPublicLoading ? '—' : recordedBiomassTypesCount.toLocaleString()}
                helperText="Distinct agricultural feedstock types validated"
                icon={<Sprout size={20} />}
              />
            </div>
          )}
        </section>

        {/* 5. PUBLIC BIOMASS DISTRIBUTION MAP */}
        <section id="gis-map" className="scroll-mt-24">
          <PublicBiomassMap
            records={publicApprovedRecords}
            sources={sources}
            locations={locations}
            referenceData={referenceData}
          />
        </section>

        {/* 6. APPROVED PUBLIC BIOMASS INFORMATION */}
        <section id="validated-records" className="scroll-mt-24 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-[#1F2933]">
                Approved Public Biomass Information
              </h2>
              <p className="text-xs sm:text-sm text-[#647067] mt-0.5">
                Searchable summary of coordinator-validated records with separated validation, availability, and currency statuses.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <span className="text-xs font-semibold text-[#146B4A] tabular-nums whitespace-nowrap">
                {filteredRecords.length} approved {filteredRecords.length === 1 ? 'record' : 'records'}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                icon={<Download size={14} />}
                onClick={() =>
                  exportSanitizedPublicCSV(filteredRecords, 'agricycle_public_approved_directory')
                }
                disabled={filteredRecords.length === 0}
              >
                Export Filtered Directory
              </Button>
            </div>
          </div>

          <FilterPanel
            title="Filter Approved Information"
            hasActiveFilters={hasActiveFilters}
            onReset={resetAllFilters}
          >
            <div className="space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <SearchBar
                  value={searchTerm}
                  onChange={setSearchTerm}
                  placeholder="Search biomass type, source category, barangay, or city..."
                  ariaLabel="Search approved biomass information"
                  className="md:col-span-2"
                />
                <select
                  value={typeFilter}
                  onChange={(e) => setTypeFilter(e.target.value)}
                  aria-label="Filter by biomass type"
                  className="h-10 px-3 rounded-lg border border-[#E4E9E5] bg-white text-sm text-[#1F2933] focus:outline-none focus:ring-2 focus:ring-[#146B4A]"
                >
                  <option value="ALL">All Biomass Types</option>
                  {biomassTypes.map((bt) => (
                    <option key={bt.id} value={bt.id}>
                      {bt.label}
                    </option>
                  ))}
                </select>
              </div>

              {availableFilterLocations.length > 0 && (
                <LocationFilterSelects
                  locations={availableFilterLocations}
                  value={locationFilter}
                  onChange={setLocationFilter}
                  compact
                />
              )}
            </div>
          </FilterPanel>

          {isPublicLoading && paginatedRows.length === 0 ? (
            <LoadingState label="Loading approved public biomass information..." />
          ) : (
            <DataTable
              columns={directoryColumns}
              data={paginatedRows}
              keyExtractor={(row) => row.id}
              emptyState={
                <EmptyState
                  icon={<Layers size={20} />}
                  title="No approved records match your filters"
                  description="Try clearing the search or administrative location filters to inspect all approved records."
                  action={
                    hasActiveFilters ? (
                      <Button variant="outline" size="sm" onClick={resetAllFilters}>
                        Reset Filters
                      </Button>
                    ) : undefined
                  }
                />
              }
            />
          )}

          {filteredRecords.length > PAGE_SIZE && (
            <div className="px-4 py-3 bg-white border border-[#E4E9E5] rounded-xl flex items-center justify-between text-xs text-[#647067]">
              <span className="tabular-nums">
                Showing {(currentPage - 1) * PAGE_SIZE + 1}–
                {Math.min(currentPage * PAGE_SIZE, filteredRecords.length)} of{' '}
                {filteredRecords.length} records
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={currentPage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <span className="font-semibold text-[#1F2933] tabular-nums">
                  Page {currentPage} of {totalPages}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={currentPage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </section>

        {/* 7. PUBLIC REPORTS AND CHARTS */}
        <section id="planning-reports" className="scroll-mt-24 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-[#1F2933]">
                Public Reports &amp; Summaries
              </h2>
              <p className="text-xs sm:text-sm text-[#647067] mt-0.5">
                Standardized in Metric Tonnes (MT) across validated reporting periods &middot; As of {asOfLabel}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              icon={<Download size={14} />}
              onClick={() =>
                exportSanitizedPublicCSV(evaluatedRecords, 'agricycle_public_approved_summary')
              }
              disabled={evaluatedRecords.length === 0}
            >
              Export Approved Summary CSV
            </Button>
          </div>

          <Card>
            <CardHeader className="border-b border-[#E4E9E5] pb-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Layers size={18} className="text-[#146B4A]" />
                  Validated Utilization vs. External Availability
                </CardTitle>
                <CardDescription className="mt-1">
                  Distinguishes biomass available for external inquiry from internal producer reuse and prior commitments.
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-4 text-xs font-medium text-[#647067]">
                <span className="flex items-center gap-1.5 text-[#146B4A]">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#146B4A] inline-block" />
                  Available ({utilizationStats.availablePercent}%)
                </span>
                <span className="flex items-center gap-1.5 text-[#9C6E00]">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#E8A800] inline-block" />
                  Internal Use ({utilizationStats.internalPercent}%)
                </span>
                <span className="flex items-center gap-1.5 text-[#008838]">
                  <span className="w-2.5 h-2.5 rounded-xs bg-[#48A818] inline-block" />
                  Reserved ({utilizationStats.reservedPercent}%)
                </span>
              </div>
            </CardHeader>

            <CardContent className="pt-5 space-y-5">
              <div className="w-full h-3 bg-[#EAF5EF] rounded-md overflow-hidden flex">
                <div
                  style={{ width: `${utilizationStats.availablePercent}%` }}
                  className="bg-[#146B4A]"
                  title={`Available for Inquiry: ${utilizationStats.availableTonnes} MT`}
                />
                <div
                  style={{ width: `${utilizationStats.internalPercent}%` }}
                  className="bg-[#E8A800]"
                  title={`Internal Producer Use: ${utilizationStats.internalTonnes} MT`}
                />
                <div
                  style={{ width: `${utilizationStats.reservedPercent}%` }}
                  className="bg-[#48A818]"
                  title={`Reserved / Committed: ${utilizationStats.reservedTonnes} MT`}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="p-4 rounded-xl bg-[#EAF5EF]/60 border border-[#C3DFC8]">
                  <p className="text-xs font-semibold text-[#146B4A]">Available for Inquiry</p>
                  <p className="text-xl font-bold text-[#1F2933] mt-1 tabular-nums">
                    {utilizationStats.availableTonnes.toLocaleString()} MT
                  </p>
                  <p className="text-xs text-[#647067] mt-0.5">
                    Current validated &amp; eligible for non-binding inquiries
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-[#FFF7E2]/70 border border-[#F5DA8A]">
                  <p className="text-xs font-semibold text-[#8F6500]">Internal Producer Use</p>
                  <p className="text-xl font-bold text-[#1F2933] mt-1 tabular-nums">
                    {utilizationStats.internalTonnes.toLocaleString()} MT
                  </p>
                  <p className="text-xs text-[#647067] mt-0.5">
                    Retained for boiler fuel, mulch, or on-site use
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-[#F7F9F7] border border-[#E4E9E5]">
                  <p className="text-xs font-semibold text-[#008838]">Reserved / Committed</p>
                  <p className="text-xl font-bold text-[#1F2933] mt-1 tabular-nums">
                    {utilizationStats.reservedTonnes.toLocaleString()} MT
                  </p>
                  <p className="text-xs text-[#647067] mt-0.5">
                    Source-reported prior commitments
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card className="flex flex-col">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <BarChart3 size={18} className="text-[#146B4A]" />
                  Biomass Volume by Category (MT)
                </CardTitle>
                <CardDescription>
                  Gross validated reported volume vs. currently eligible available volume (As of {asOfLabel}).
                </CardDescription>
              </CardHeader>
              <CardContent className="flex-1 min-h-[280px]">
                {categoryBreakdown.length === 0 ? (
                  <div className="h-64 flex items-center justify-center text-sm text-[#647067]">
                    No approved category data available yet.
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height={280}>
                    <BarChart
                      data={categoryBreakdown}
                      margin={{ top: 12, right: 20, left: 4, bottom: 28 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E4E9E5" />
                      <XAxis
                        dataKey="categoryName"
                        tick={{ fontSize: 11, fill: '#647067' }}
                        axisLine={false}
                        tickLine={false}
                        interval={0}
                        angle={-18}
                        textAnchor="end"
                      />
                      <YAxis
                        tick={{ fontSize: 11, fill: '#647067' }}
                        axisLine={false}
                        tickLine={false}
                        unit=" MT"
                      />
                      <Tooltip
                        contentStyle={{
                          borderRadius: '8px',
                          border: '1px solid #E4E9E5',
                          backgroundColor: '#FFFFFF',
                          color: '#1F2933',
                        }}
                        formatter={(value: any, name: any) => [
                          `${Number(value).toLocaleString()} MT`,
                          name === 'totalQuantityTonnes'
                            ? 'Total Validated Reported'
                            : 'Available for Inquiry',
                        ]}
                      />
                      <Bar
                        dataKey="totalQuantityTonnes"
                        name="totalQuantityTonnes"
                        fill="#C3DFC8"
                        radius={[4, 4, 0, 0]}
                        maxBarSize={28}
                      />
                      <Bar
                        dataKey="availableQuantityTonnes"
                        name="availableQuantityTonnes"
                        fill="#146B4A"
                        radius={[4, 4, 0, 0]}
                        maxBarSize={28}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>

            <Card className="flex flex-col">
              <CardHeader className="border-b border-[#E4E9E5] pb-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <CardTitle className="text-base">Active Aggregation Summaries</CardTitle>
                    <CardDescription className="mt-1">
                      Information-level consolidation without physical warehousing ({aggregationSummary.uniqueTotalTonnes.toLocaleString()} MT unique total).
                    </CardDescription>
                  </div>
                  <span className="text-xs font-semibold text-[#146B4A] tabular-nums whitespace-nowrap">
                    {aggregationSummary.groupCount} Active
                  </span>
                </div>
              </CardHeader>
              <CardContent className="pt-4 flex-1 space-y-3">
                {aggregationSummary.groupRows.length === 0 ? (
                  <div className="py-10 text-center text-sm text-[#647067]">
                    No active information-level aggregation summaries published.
                  </div>
                ) : (
                  aggregationSummary.groupRows.map((group) => (
                    <div
                      key={group.id}
                      className="p-3.5 rounded-xl border border-[#E4E9E5] bg-[#F7F9F7] flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-sm text-[#1F2933] truncate">
                          {group.name}
                        </p>
                        <p className="text-xs text-[#647067] mt-0.5">
                          {group.biomassType} &middot; {group.memberCount} validated sources
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="font-bold text-sm text-[#146B4A] tabular-nums">
                          {group.displayTotal}
                        </p>
                        <p className="text-[11px] text-[#647067] tabular-nums">
                          ~{group.totalTonnes.toLocaleString()} MT
                        </p>
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="border-b border-[#E4E9E5] pb-4">
              <CardTitle className="flex items-center gap-2 text-base">
                <Building2 size={18} className="text-[#146B4A]" />
                Recorded Barangay Concentration Summary
              </CardTitle>
              <CardDescription>
                Ranked strictly from validated records (disambiguated by city/municipality and province).
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-5">
              {barangayRankings.length === 0 ? (
                <div className="py-8 text-center text-sm text-[#647067]">
                  No approved location concentration data available yet.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {barangayRankings.slice(0, 6).map((item, idx) => (
                    <div
                      key={item.locationKey}
                      className="p-4 rounded-xl border border-[#E4E9E5] bg-[#F7F9F7] flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-7 h-7 rounded-lg bg-[#EAF5EF] text-[#146B4A] border border-[#C3DFC8] text-xs font-bold flex items-center justify-center shrink-0 tabular-nums">
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <p className="font-semibold text-sm text-[#1F2933] truncate">
                            {item.barangay}
                          </p>
                          <p className="text-xs text-[#647067] truncate">
                            {[item.city, item.province, item.region].filter(Boolean).join(', ') ||
                              'Philippines'}
                          </p>
                          <p className="text-[11px] text-[#647067] mt-0.5 tabular-nums">
                            {item.recordCount} validated {item.recordCount === 1 ? 'record' : 'records'}
                          </p>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <p className="font-bold text-sm text-[#1F2933] tabular-nums">
                          {item.totalVolumeTonnes.toLocaleString()} MT
                        </p>
                        <p className="text-xs font-semibold text-[#146B4A] tabular-nums">
                          {item.availableVolumeTonnes.toLocaleString()} MT avail.
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </section>

        {/* 8. IMPORTANT INFORMATION NOTICE / PUBLIC DISCLAIMER */}
        <section aria-label="Important Information Notice">
          <AlertBanner variant="warning" title="Important Information">
            Biomass quantities and availability information shown in AgriCycle are based on reported and recorded information. They do not guarantee actual physical supply, material quality, price, ownership, or delivery. Buyer inquiries are non-binding and do not constitute a purchase or reservation.
          </AlertBanner>
        </section>
      </main>

      {/* 9. FOOTER */}
      <footer className="border-t border-[#E4E9E5] bg-white mt-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#647067]">
          <div className="flex items-center gap-2.5">
            <BrandLogo variant="icon" size="sm" />
            <span>
              <strong className="text-[#1F2933]">AgriCycle</strong> &middot; Community-Based Biomass Information Management &amp; Market Linkage System
            </span>
          </div>
          <div className="flex items-center gap-4">
            <span>Philippines-Wide Structure (Initial Focus: Butuan City)</span>
            <button
              type="button"
              onClick={() => navigate('/login')}
              className="font-semibold text-[#146B4A] hover:underline cursor-pointer whitespace-nowrap"
            >
              Sign In
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
