import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { format } from 'date-fns';
import {
  AlertTriangle,
  Bell,
  Building,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  Filter,
  Layers,
  MapPin,
  MessageSquare,
  Plus,
  RefreshCw,
  Scale,
  ShieldCheck,
} from 'lucide-react';
import { AggregationStatus, RecordStatus, Role } from '../types';
import { useAuth } from '../store/AuthContext';
import { useData } from '../store/DataContext';
import { canValidateRecords } from '../utils/rbac';
import { calculateCoreMetrics, convertToMetricTonnes } from '../utils/analytics';
import {
  calculateRemainingReportedQuantity,
  evaluateAggregationCompatibility,
  evaluateRecordEligibility,
  NOT_ESTABLISHED_QTY_EXPLANATION,
} from '../utils/biomassRules';
import { formatShortLocation, getLocationHierarchyKey } from '../utils/philippineLocations';
import { PageHeader } from './ui/PageHeader';
import { KpiCard } from './ui/KpiCard';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/Card';
import { Button } from './ui/Button';
import { StatusBadge } from './ui/StatusBadge';
import { AlertBanner } from './ui/AlertBanner';
import { EmptyState } from './ui/EmptyState';

const safeFormatDate = (iso?: string, fallback = 'N/A'): string => {
  if (!iso) return fallback;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? fallback : format(d, 'MMM d, yyyy');
};

export const CoordinatorDashboardView: React.FC = () => {
  const { user } = useAuth();
  const {
    records,
    sources,
    inquiries,
    aggregationGroups,
    referenceData,
    notifications,
    getSource,
    getLocation,
    getRecord,
    getAggregationMembers,
  } = useData();

  const [selectedBiomassCategory, setSelectedBiomassCategory] = useState<string>('ALL');

  const operationalRecords = useMemo(
    () => records.filter((r) => r.status !== RecordStatus.ARCHIVED),
    [records]
  );

  const coreMetrics = useMemo(
    () => calculateCoreMetrics(operationalRecords, referenceData),
    [operationalRecords, referenceData]
  );

  const validatedReportedTonnes = useMemo(() => {
    const sum = operationalRecords
      .filter((r) => r.status === RecordStatus.VALIDATED)
      .reduce((acc, r) => acc + convertToMetricTonnes(r.quantity, r.originalUnit, referenceData), 0);
    return Math.round(sum * 10) / 10;
  }, [operationalRecords, referenceData]);

  // 5 distinct quantity concepts + incompatible record tracking (Prompt 5C)
  const availabilityBreakdown = useMemo(() => {
    let totalReportedTonnes = 0;
    let currentlyUsedTonnes = 0;
    let reservedTonnes = 0;
    let remainingReportedTonnes = 0;
    let availableForInquiryTonnes = 0;
    let compatibleRecordCount = 0;
    let notEstablishedCount = 0;

    operationalRecords.forEach((rec) => {
      const src = getSource(rec.sourceId);
      const loc = getLocation(src?.locationId || rec.locationId);
      const evaluation = evaluateRecordEligibility(rec, referenceData, src, loc);
      const rem = calculateRemainingReportedQuantity(rec, referenceData);

      if (!rem.isEstablished || rem.quantity === null) {
        notEstablishedCount++;
        return;
      }

      compatibleRecordCount++;
      const totalT = convertToMetricTonnes(rec.quantity, rec.originalUnit, referenceData);
      const reservedT =
        rec.reservedQuantity !== undefined
          ? convertToMetricTonnes(rec.reservedQuantity, rec.originalUnit, referenceData)
          : 0;
      const usedT =
        rec.currentUseQuantity !== undefined
          ? convertToMetricTonnes(rec.currentUseQuantity, rec.originalUnit, referenceData)
          : rec.externalAvailability === 'NOT_AVAILABLE'
          ? Math.max(0, totalT - reservedT)
          : Math.max(
              0,
              totalT -
                convertToMetricTonnes(rem.quantity, rec.originalUnit, referenceData) -
                reservedT
            );
      const remainingT = convertToMetricTonnes(rem.quantity, rec.originalUnit, referenceData);

      totalReportedTonnes += totalT;
      currentlyUsedTonnes += usedT;
      reservedTonnes += reservedT;
      remainingReportedTonnes += remainingT;

      if (evaluation.isBuyerEligible) {
        availableForInquiryTonnes += remainingT;
      }
    });

    const round1 = (v: number) => Math.round(v * 10) / 10;
    const totalR = round1(totalReportedTonnes);
    const usedR = round1(currentlyUsedTonnes);
    const reservedR = round1(reservedTonnes);
    const remainingR = round1(remainingReportedTonnes);
    const inquiryR = round1(availableForInquiryTonnes);

    return {
      totalReportedTonnes: totalR,
      currentlyUsedTonnes: usedR,
      reservedTonnes: reservedR,
      remainingReportedTonnes: remainingR,
      availableForInquiryTonnes: inquiryR,
      compatibleRecordCount,
      notEstablishedCount,
      inquirySharePct: totalR > 0 ? Math.min(100, Math.round((inquiryR / totalR) * 100)) : 0,
      usedSharePct: totalR > 0 ? Math.min(100, Math.round((usedR / totalR) * 100)) : 0,
      reservedSharePct: totalR > 0 ? Math.min(100, Math.round((reservedR / totalR) * 100)) : 0,
    };
  }, [operationalRecords, referenceData, getSource, getLocation]);

  const recentRecords = useMemo(
    () =>
      [...operationalRecords]
        .sort((a, b) => new Date(b.lastUpdatedDate).getTime() - new Date(a.lastUpdatedDate).getTime())
        .slice(0, 5),
    [operationalRecords]
  );

  const pendingValidationRecords = useMemo(
    () =>
      operationalRecords
        .filter(
          (r) => r.status === RecordStatus.SUBMITTED || r.status === RecordStatus.UNDER_REVIEW
        )
        .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()),
    [operationalRecords]
  );

  const revalidationRecords = useMemo(
    () =>
      operationalRecords.filter((r) => {
        const src = getSource(r.sourceId);
        const loc = getLocation(src?.locationId || r.locationId);
        const ev = evaluateRecordEligibility(r, referenceData, src, loc);
        return (
          ev.recordCurrency === 'Stale' ||
          ev.recordCurrency === 'Expired' ||
          ev.recordCurrency === 'Requires Update' ||
          ev.validationStatus === 'Returned for Correction'
        );
      }),
    [operationalRecords, referenceData, getSource, getLocation]
  );

  const biomassCategories = useMemo(
    () => referenceData.filter((r) => r.category === 'BIOMASS_TYPE' && r.isActive),
    [referenceData]
  );

  const locationDistribution = useMemo(() => {
    const filtered =
      selectedBiomassCategory === 'ALL'
        ? operationalRecords
        : operationalRecords.filter((r) => r.biomassTypeId === selectedBiomassCategory);

    const map = new Map<
      string,
      {
        locationKey: string;
        barangay: string;
        city: string;
        province: string;
        totalTonnes: number;
        availableTonnes: number;
        recordCount: number;
      }
    >();

    filtered.forEach((rec) => {
      const src = getSource(rec.sourceId);
      const loc = getLocation(src?.locationId || rec.locationId);
      const locationKey = loc ? getLocationHierarchyKey(loc) || loc.id : 'unspecified';
      const ev = evaluateRecordEligibility(rec, referenceData, src, loc);
      const totalT = convertToMetricTonnes(rec.quantity, rec.originalUnit, referenceData);
      const availT =
        ev.isBuyerEligible &&
        ev.remainingQuantity.isEstablished &&
        ev.remainingQuantity.quantity !== null
          ? convertToMetricTonnes(ev.remainingQuantity.quantity, rec.originalUnit, referenceData)
          : 0;

      if (!map.has(locationKey)) {
        map.set(locationKey, {
          locationKey,
          barangay: loc?.barangay || 'Location not specified',
          city: loc?.city || '',
          province: loc?.province || '',
          totalTonnes: 0,
          availableTonnes: 0,
          recordCount: 0,
        });
      }

      const item = map.get(locationKey)!;
      item.recordCount++;
      item.totalTonnes += totalT;
      item.availableTonnes += availT;
    });

    return Array.from(map.values())
      .map((item) => ({
        ...item,
        totalTonnes: Math.round(item.totalTonnes * 10) / 10,
        availableTonnes: Math.round(item.availableTonnes * 10) / 10,
      }))
      .sort((a, b) => b.totalTonnes - a.totalTonnes)
      .slice(0, 5);
  }, [operationalRecords, selectedBiomassCategory, referenceData, getSource, getLocation]);

  const recordedSourcesSummary = useMemo(() => {
    return sources
      .map((src) => {
        const srcRecords = operationalRecords.filter((r) => r.sourceId === src.id);
        const loc = getLocation(src.locationId);
        const totalTonnes =
          Math.round(
            srcRecords.reduce(
              (acc, r) => acc + convertToMetricTonnes(r.quantity, r.originalUnit, referenceData),
              0
            ) * 10
          ) / 10;
        return {
          id: src.id,
          name: src.name,
          type: src.type,
          locationLabel: formatShortLocation(loc),
          recordCount: srcRecords.length,
          totalTonnes,
        };
      })
      .sort((a, b) => b.recordCount - a.recordCount || b.totalTonnes - a.totalTonnes)
      .slice(0, 5);
  }, [sources, operationalRecords, getLocation, referenceData]);

  const recentInquiries = useMemo(
    () =>
      [...inquiries]
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
        .slice(0, 5),
    [inquiries]
  );

  const activeAggregations = useMemo(() => {
    return aggregationGroups
      .filter((g) => g.status === AggregationStatus.ACTIVE)
      .map((group) => {
        const memberRecords = getAggregationMembers(group.id)
          .filter((m) => m.isActive)
          .map((m) => getRecord(m.biomassRecordId))
          .filter((r): r is NonNullable<typeof r> => Boolean(r));
        const compatibility = evaluateAggregationCompatibility(memberRecords, referenceData);
        const typeLabel =
          referenceData.find((r) => r.id === group.biomassTypeId)?.label || 'Biomass';
        return {
          group,
          typeLabel,
          memberCount: memberRecords.length,
          compatibility,
        };
      })
      .slice(0, 5);
  }, [aggregationGroups, getAggregationMembers, getRecord, referenceData]);

  const unreadNotificationsCount = useMemo(() => {
    if (!user) return 0;
    return notifications.filter(
      (n) =>
        !n.isRead &&
        (!n.recipientRole || n.recipientRole === Role.COORDINATOR) &&
        (!n.recipientUserId || n.recipientUserId === user.id)
    ).length;
  }, [notifications, user]);

  if (!user || user.role !== Role.COORDINATOR) return null;

  const canValidate = canValidateRecords(user);
  const asOfLabel = format(new Date(), 'MMM d, yyyy');
  const openInquiriesCount = inquiries.filter(
    (i) => i.status === 'SUBMITTED' || i.status === 'UNDER_REVIEW'
  ).length;

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-10">
      {/* 5A. Dashboard Header */}
      <PageHeader
        title="Biomass Information Overview"
        subtitle={`LGU Biomass Coordinator · ${
          user.lguOffice || user.organizationName || 'Assigned LGU Office'
        }${user.assignedScope ? ` · Scope: ${user.assignedScope}` : ''}`}
        badge={
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-semibold bg-[#EAF4EC] text-[#146B4A] border border-[#C3DFC8]">
            <ShieldCheck size={13} />
            LGU Biomass Coordinator
          </span>
        }
        actions={
          <>
            <Link
              to="/inquiries"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E2EAE3] bg-white text-xs font-semibold text-[#1E3328] hover:bg-[#F7FAF7] transition-colors"
              aria-label="Coordination notifications and pending inquiries"
            >
              <Bell size={14} className="text-[#006B45]" />
              <span className="tabular-nums">
                {unreadNotificationsCount > 0
                  ? `${unreadNotificationsCount} Unread Alerts`
                  : `${openInquiriesCount} Open Inquiries`}
              </span>
            </Link>
            <Link to="/biomass-records?action=create">
              <Button size="sm" icon={<Plus size={15} />}>
                Add New Biomass Record
              </Button>
            </Link>
          </>
        }
      />

      {/* 5E. Coordinator Permissions & Authority Banner */}
      <AlertBanner
        variant={canValidate ? 'info' : 'warning'}
        title={
          canValidate
            ? 'Confirmed Coordinator Validation Authority'
            : 'Validation Authority Pending Assignment'
        }
      >
        {canValidate
          ? 'You may register sources, assist record entry, aggregate compatible records, coordinate buyer inquiries, and validate records submitted by other personnel with documented verification (self-validation is restricted).'
          : 'Your account may manage assigned records and buyer inquiries, but formal record validation requires confirmed validation authority and documented verification.'}
      </AlertBanner>

      {/* 5B. KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          tone="green"
          label="Available for Inquiry"
          value={coreMetrics.availableVolumeTonnes.toLocaleString()}
          unit="MT"
          helperText={`Validated, current, externally available remaining (${asOfLabel})`}
          icon={<Scale size={20} />}
        />
        <KpiCard
          tone="default"
          label="Total Validated Reported"
          value={validatedReportedTonnes.toLocaleString()}
          unit="MT"
          helperText={`Gross reported across ${coreMetrics.validatedCount} validated records (${asOfLabel})`}
          icon={<FileText size={20} />}
        />
        <KpiCard
          tone="amber"
          label="Pending Validation"
          value={coreMetrics.pendingValidationCount.toLocaleString()}
          helperText={`Submitted or under review · ${revalidationRecords.length} require update/revalidation`}
          icon={<ClipboardCheck size={20} />}
        />
        <KpiCard
          tone="neutral"
          label="Buyer Inquiries"
          value={inquiries.length.toLocaleString()}
          helperText={`${openInquiriesCount} awaiting Coordinator review (${asOfLabel})`}
          icon={<MessageSquare size={20} />}
        />
      </div>

      {/* 5C. Biomass Availability Summary — 5 distinct concepts */}
      <Card>
        <CardHeader className="border-b border-[#E2EAE3] pb-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <CardTitle className="text-base">Biomass Availability Summary</CardTitle>
            <CardDescription>
              Distinguishes gross reported biomass from internal usage, committed quantities, remaining reported volume, and strictly eligible inquiry availability.
            </CardDescription>
          </div>
          <span className="text-xs font-medium text-[#64756A] tabular-nums shrink-0">
            Basis: {availabilityBreakdown.compatibleRecordCount} unit-compatible operational records (MT)
          </span>
        </CardHeader>
        <CardContent className="pt-5 space-y-4">
          <div className="w-full bg-[#EAF4EC] h-3 rounded-lg overflow-hidden flex">
            <div
              style={{ width: `${availabilityBreakdown.inquirySharePct}%` }}
              className="bg-[#006B45]"
              title={`Available for Inquiry: ${availabilityBreakdown.availableForInquiryTonnes} MT`}
            />
            <div
              style={{ width: `${availabilityBreakdown.usedSharePct}%` }}
              className="bg-[#C98A00]"
              title={`Currently Used: ${availabilityBreakdown.currentlyUsedTonnes} MT`}
            />
            <div
              style={{ width: `${availabilityBreakdown.reservedSharePct}%` }}
              className="bg-[#48A818]"
              title={`Reserved / Committed: ${availabilityBreakdown.reservedTonnes} MT`}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="p-3.5 rounded-xl bg-[#F7FAF7] border border-[#E2EAE3]">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64756A]">
                1. Total Reported
              </p>
              <p className="text-lg font-bold text-[#1E3328] mt-1 tabular-nums">
                {availabilityBreakdown.totalReportedTonnes.toLocaleString()} MT
              </p>
              <p className="text-[11px] text-[#64756A] mt-0.5">
                Gross reported across compatible records
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-[#FFF7E2]/70 border border-[#F5DA8A]">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#8F6500]">
                2. Currently Used
              </p>
              <p className="text-lg font-bold text-[#1E3328] mt-1 tabular-nums">
                {availabilityBreakdown.currentlyUsedTonnes.toLocaleString()} MT
              </p>
              <p className="text-[11px] text-[#64756A] mt-0.5">
                Retained for farm, mill, or internal use
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-[#F7FAF7] border border-[#E2EAE3]">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64756A]">
                3. Reserved / Committed
              </p>
              <p className="text-lg font-bold text-[#1E3328] mt-1 tabular-nums">
                {availabilityBreakdown.reservedTonnes.toLocaleString()} MT
              </p>
              <p className="text-[11px] text-[#64756A] mt-0.5">
                Committed under prior arrangements
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-[#F7FAF7] border border-[#E2EAE3]">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64756A]">
                4. Remaining Reported
              </p>
              <p className="text-lg font-bold text-[#1E3328] mt-1 tabular-nums">
                {availabilityBreakdown.remainingReportedTonnes.toLocaleString()} MT
              </p>
              <p className="text-[11px] text-[#64756A] mt-0.5">
                Includes unvalidated or restricted records
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-[#EAF4EC] border border-[#C3DFC8]">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#146B4A]">
                5. Available for Inquiry
              </p>
              <p className="text-lg font-bold text-[#146B4A] mt-1 tabular-nums">
                {availabilityBreakdown.availableForInquiryTonnes.toLocaleString()} MT
              </p>
              <p className="text-[11px] text-[#146B4A]/90 mt-0.5">
                Validated, current &amp; open for inquiry
              </p>
            </div>
          </div>

          {availabilityBreakdown.notEstablishedCount > 0 && (
            <AlertBanner variant="warning" title="Records Excluded from Quantity Totals">
              <span className="tabular-nums">
                {availabilityBreakdown.notEstablishedCount} record(s) have quantity marked as{' '}
                <strong>Not Established</strong> ({NOT_ESTABLISHED_QTY_EXPLANATION}) and are excluded from combined tonnage figures.
              </span>
            </AlertBanner>
          )}
        </CardContent>
      </Card>

      {/* 5D Sections 1 & 2: Recent Biomass Records & Pending Validation */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="flex flex-col">
          <CardHeader className="border-b border-[#E2EAE3] pb-4 flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">Recent Biomass Records</CardTitle>
              <CardDescription>
                Latest source-reported biomass records and separated verification statuses.
              </CardDescription>
            </div>
            <Link
              to="/biomass-records"
              className="text-xs font-semibold text-[#146B4A] hover:underline whitespace-nowrap shrink-0"
            >
              View All &rarr;
            </Link>
          </CardHeader>
          <CardContent className="pt-4 flex-1">
            {recentRecords.length === 0 ? (
              <EmptyState
                icon={<FileText size={20} />}
                title="No biomass records yet"
                description="Add a new biomass record to begin tracking availability."
              />
            ) : (
              <div className="divide-y divide-[#E2EAE3]">
                {recentRecords.map((rec) => {
                  const typeLabel =
                    referenceData.find((r) => r.id === rec.biomassTypeId)?.label || 'Biomass';
                  const unitLabel =
                    referenceData.find((r) => r.id === rec.originalUnit)?.label || '';
                  const src = getSource(rec.sourceId);
                  const loc = getLocation(src?.locationId || rec.locationId);
                  const ev = evaluateRecordEligibility(rec, referenceData, src, loc);
                  return (
                    <Link
                      key={rec.id}
                      to={`/biomass-records?recordId=${rec.id}`}
                      className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3 hover:bg-[#F7FAF7] px-2 -mx-2 rounded-lg transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-sm text-[#1E3328] truncate">
                          {typeLabel} &middot; {src?.name || 'Source'}
                        </p>
                        <p className="text-xs text-[#64756A] mt-0.5 tabular-nums">
                          Reported: {rec.quantity.toLocaleString()} {unitLabel} &middot; Updated{' '}
                          {safeFormatDate(rec.lastUpdatedDate)}
                        </p>
                      </div>
                      <StatusBadge status={ev.validationStatus} />
                    </Link>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="flex flex-col">
          <CardHeader className="border-b border-[#E2EAE3] pb-4 flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">Pending Validation</CardTitle>
              <CardDescription>
                Submitted records awaiting documented Coordinator review and verification.
              </CardDescription>
            </div>
            <Link
              to="/biomass-records?tab=validation"
              className="text-xs font-semibold text-[#146B4A] hover:underline whitespace-nowrap shrink-0"
            >
              View All &rarr;
            </Link>
          </CardHeader>
          <CardContent className="pt-4 flex-1">
            {pendingValidationRecords.length === 0 ? (
              <EmptyState
                icon={<CheckCircle2 size={20} />}
                title="Validation queue is clear"
                description="All submitted biomass records have been reviewed."
              />
            ) : (
              <div className="divide-y divide-[#E2EAE3]">
                {pendingValidationRecords.slice(0, 5).map((rec) => {
                  const typeLabel =
                    referenceData.find((r) => r.id === rec.biomassTypeId)?.label || 'Biomass';
                  const unitLabel =
                    referenceData.find((r) => r.id === rec.originalUnit)?.label || '';
                  const src = getSource(rec.sourceId);
                  return (
                    <div
                      key={rec.id}
                      className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-sm text-[#1E3328] truncate">
                          {typeLabel} &middot; {src?.name || 'Source'}
                        </p>
                        <p className="text-xs text-[#64756A] mt-0.5 tabular-nums">
                          {rec.quantity.toLocaleString()} {unitLabel} &middot; Submitted{' '}
                          {safeFormatDate(rec.createdAt)}
                        </p>
                      </div>
                      <Link to={`/biomass-records?recordId=${rec.id}`}>
                        <Button variant="outline" size="sm">
                          Review
                        </Button>
                      </Link>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* 5D Sections 3 & 4: Records Requiring Updates/Revalidation & Location Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="flex flex-col">
          <CardHeader className="border-b border-[#E2EAE3] pb-4 flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base flex items-center gap-2">
                <RefreshCw size={16} className="text-[#9C6E00]" />
                <span>Records Requiring Updates or Revalidation</span>
              </CardTitle>
              <CardDescription>
                Stale, expired, or returned records needing source follow-up before inquiry display.
              </CardDescription>
            </div>
            <Link
              to="/biomass-records?status=STALE"
              className="text-xs font-semibold text-[#146B4A] hover:underline whitespace-nowrap shrink-0"
            >
              View All &rarr;
            </Link>
          </CardHeader>
          <CardContent className="pt-4 flex-1">
            {revalidationRecords.length === 0 ? (
              <EmptyState
                icon={<CheckCircle2 size={20} />}
                title="All active records are current"
                description="No stale, expired, or returned records require follow-up right now."
              />
            ) : (
              <div className="divide-y divide-[#E2EAE3]">
                {revalidationRecords.slice(0, 5).map((rec) => {
                  const typeLabel =
                    referenceData.find((r) => r.id === rec.biomassTypeId)?.label || 'Biomass';
                  const src = getSource(rec.sourceId);
                  const loc = getLocation(src?.locationId || rec.locationId);
                  const ev = evaluateRecordEligibility(rec, referenceData, src, loc);
                  const badgeStatus =
                    ev.validationStatus === 'Returned for Correction'
                      ? ev.validationStatus
                      : ev.recordCurrency;
                  return (
                    <Link
                      key={rec.id}
                      to={`/biomass-records?recordId=${rec.id}`}
                      className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3 hover:bg-[#F7FAF7] px-2 -mx-2 rounded-lg transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-sm text-[#1E3328] truncate">
                          {typeLabel} &middot; {src?.name || 'Source'}
                        </p>
                        <p className="text-xs text-[#64756A] mt-0.5 tabular-nums">
                          Last updated {safeFormatDate(rec.lastUpdatedDate)}
                          {rec.availabilityPeriodEnd
                            ? ` · End ${safeFormatDate(rec.availabilityPeriodEnd)}`
                            : ''}
                        </p>
                      </div>
                      <StatusBadge status={badgeStatus} />
                    </Link>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="flex flex-col">
          <CardHeader className="border-b border-[#E2EAE3] pb-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <CardTitle className="text-base flex items-center gap-2">
                <MapPin size={16} className="text-[#006B45]" />
                <span>Biomass Distribution by Location</span>
              </CardTitle>
              <CardDescription>
                Disambiguated by Barangay, City/Municipality, and Province.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <div className="flex items-center gap-1.5 bg-[#F7FAF7] px-2 py-1 rounded-lg border border-[#E2EAE3]">
                <Filter size={12} className="text-[#64756A]" />
                <select
                  aria-label="Filter distribution by biomass type"
                  value={selectedBiomassCategory}
                  onChange={(e) => setSelectedBiomassCategory(e.target.value)}
                  className="bg-transparent text-xs font-medium text-[#1E3328] focus:outline-none cursor-pointer"
                >
                  <option value="ALL">All Categories</option>
                  {biomassCategories.map((bc) => (
                    <option key={bc.id} value={bc.id}>
                      {bc.label}
                    </option>
                  ))}
                </select>
              </div>
              <Link
                to="/reports"
                className="text-xs font-semibold text-[#146B4A] hover:underline whitespace-nowrap"
              >
                View All &rarr;
              </Link>
            </div>
          </CardHeader>
          <CardContent className="pt-4 flex-1">
            {locationDistribution.length === 0 ? (
              <EmptyState
                icon={<MapPin size={20} />}
                title="No location records match"
                description="Try selecting a different biomass category."
              />
            ) : (
              <div className="divide-y divide-[#E2EAE3]">
                {locationDistribution.map((loc) => (
                  <div
                    key={loc.locationKey}
                    className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-[#1E3328] truncate">
                        {loc.barangay}
                      </p>
                      <p className="text-xs text-[#64756A] truncate">
                        {[loc.city, loc.province].filter(Boolean).join(', ')} &middot;{' '}
                        <span className="tabular-nums">{loc.recordCount} records</span>
                      </p>
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <p className="text-sm font-bold text-[#1E3328]">
                        {loc.totalTonnes.toLocaleString()} MT
                      </p>
                      <p className="text-xs text-[#146B4A] font-medium">
                        {loc.availableTonnes.toLocaleString()} MT inquiry-ready
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* 5D Sections 5, 6 & 7: Recorded Sources, Recent Inquiries, Active Aggregations */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="flex flex-col">
          <CardHeader className="border-b border-[#E2EAE3] pb-4 flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base flex items-center gap-2">
                <Building size={16} className="text-[#006B45]" />
                <span>Recorded Biomass Sources</span>
              </CardTitle>
              <CardDescription>Registered farms, mills, and cooperatives.</CardDescription>
            </div>
            <Link
              to="/biomass-records"
              className="text-xs font-semibold text-[#146B4A] hover:underline whitespace-nowrap shrink-0"
            >
              View All &rarr;
            </Link>
          </CardHeader>
          <CardContent className="pt-4 flex-1">
            {recordedSourcesSummary.length === 0 ? (
              <EmptyState
                icon={<Building size={20} />}
                title="No biomass sources registered"
                description="Register a farm, rice mill, or processing cooperative when adding a record."
              />
            ) : (
              <div className="divide-y divide-[#E2EAE3]">
                {recordedSourcesSummary.map((src) => (
                  <div
                    key={src.id}
                    className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-[#1E3328] truncate">{src.name}</p>
                      <p className="text-xs text-[#64756A] truncate">
                        {src.type} &middot; {src.locationLabel}
                      </p>
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <p className="text-sm font-bold text-[#1E3328]">
                        {src.totalTonnes.toLocaleString()} MT
                      </p>
                      <p className="text-xs text-[#64756A]">{src.recordCount} records</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="flex flex-col">
          <CardHeader className="border-b border-[#E2EAE3] pb-4 flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base flex items-center gap-2">
                <MessageSquare size={16} className="text-[#006B45]" />
                <span>Recent Buyer Inquiries</span>
              </CardTitle>
              <CardDescription>Latest non-binding coordination requests.</CardDescription>
            </div>
            <Link
              to="/inquiries"
              className="text-xs font-semibold text-[#146B4A] hover:underline whitespace-nowrap shrink-0"
            >
              View All &rarr;
            </Link>
          </CardHeader>
          <CardContent className="pt-4 flex-1">
            {recentInquiries.length === 0 ? (
              <EmptyState
                icon={<MessageSquare size={20} />}
                title="No buyer inquiries yet"
                description="Incoming inquiries from registered Buyers will appear here."
              />
            ) : (
              <div className="divide-y divide-[#E2EAE3]">
                {recentInquiries.map((inq) => {
                  const typeLabel =
                    referenceData.find((r) => r.id === inq.biomassTypeId)?.label || 'Biomass';
                  const unitLabel =
                    referenceData.find((r) => r.id === inq.requestedUnit)?.label || '';
                  return (
                    <div
                      key={inq.id}
                      className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-sm text-[#1E3328] truncate">
                          {typeLabel} &middot; {inq.id}
                        </p>
                        <p className="text-xs text-[#64756A] tabular-nums">
                          {inq.requestedQuantity.toLocaleString()} {unitLabel} &middot;{' '}
                          {safeFormatDate(inq.updatedAt)}
                        </p>
                      </div>
                      <StatusBadge status={inq.status} />
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="flex flex-col">
          <CardHeader className="border-b border-[#E2EAE3] pb-4 flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base flex items-center gap-2">
                <Layers size={16} className="text-[#006B45]" />
                <span>Active Aggregated Summaries</span>
              </CardTitle>
              <CardDescription>Information-level source groupings.</CardDescription>
            </div>
            <Link
              to="/aggregation-hubs"
              className="text-xs font-semibold text-[#146B4A] hover:underline whitespace-nowrap shrink-0"
            >
              View All &rarr;
            </Link>
          </CardHeader>
          <CardContent className="pt-4 flex-1">
            {activeAggregations.length === 0 ? (
              <EmptyState
                icon={<Layers size={20} />}
                title="No active aggregations"
                description="Compatible validated records can be grouped in Aggregated Availability."
              />
            ) : (
              <div className="divide-y divide-[#E2EAE3]">
                {activeAggregations.map(({ group, typeLabel, memberCount, compatibility }) => (
                  <div
                    key={group.id}
                    className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-[#1E3328] truncate">{group.name}</p>
                      <p className="text-xs text-[#64756A] tabular-nums">
                        {typeLabel} &middot; {memberCount} sources
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      {compatibility.isCompatible &&
                      compatibility.totalRemainingQuantity !== null ? (
                        <p className="text-sm font-bold text-[#146B4A] tabular-nums">
                          {compatibility.totalRemainingQuantity.toLocaleString()}{' '}
                          {compatibility.canonicalUnitLabel}
                        </p>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-[#8F6500]">
                          <AlertTriangle size={12} />
                          Not Established
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
};
