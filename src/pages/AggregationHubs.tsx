import React, { useMemo, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { StatusBadge } from '../components/ui/StatusBadge';
import { PageHeader } from '../components/ui/PageHeader';
import { AlertBanner } from '../components/ui/AlertBanner';
import { EmptyState } from '../components/ui/EmptyState';
import { LoadingState } from '../components/ui/LoadingState';
import { Role, AggregationGroup, AggregationStatus, BiomassRecord } from '../types';
import { useAuth } from '../store/AuthContext';
import { useData } from '../store/DataContext';
import { hasPermission, Permission } from '../utils/rbac';
import {
  deriveAggregationGroupMonitoring,
  evaluateAggregationCompatibility,
  evaluateRecordEligibility,
  NOT_ESTABLISHED_QTY_EXPLANATION,
} from '../utils/biomassRules';
import { formatLocationHierarchy, formatShortLocation } from '../utils/philippineLocations';
import { Plus, MapPin, ArrowLeft, Lock, CheckCircle2, AlertTriangle, Layers } from 'lucide-react';
import { format } from 'date-fns';
import { Link, useSearchParams } from 'react-router-dom';

const formatSafeDate = (iso?: string, fallback = 'Flexible') => {
  if (!iso) return fallback;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? fallback : format(d, 'MMM d, yyyy');
};

const formatSafeShortDate = (iso?: string, fallback = 'Flexible') => {
  if (!iso) return fallback;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? fallback : format(d, 'MMM d');
};

export const AggregationHubs: React.FC = () => {
  const { user } = useAuth();
  const {
    records,
    referenceData,
    aggregationGroups,
    aggregationMembers,
    isLoading,
    getBiomassTypes,
    getRecord,
    getSource,
    getLocation,
    getAggregationGroup,
    getAggregationMembers,
    addAggregationGroup,
  } = useData();

  const [searchParams, setSearchParams] = useSearchParams();
  const groupIdParam = searchParams.get('groupId');
  const [view, setView] = useState<'LIST' | 'CREATE' | 'DETAIL'>(groupIdParam ? 'DETAIL' : 'LIST');
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(groupIdParam);

  // Create Form State
  const [formBiomassType, setFormBiomassType] = useState('');
  const [formName, setFormName] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [selectedMembers, setSelectedMembers] = useState<string[]>([]);
  const [formError, setFormError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const selectedGroup: AggregationGroup | null = selectedGroupId
    ? getAggregationGroup(selectedGroupId) || null
    : null;

  const groupMonitoringMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof deriveAggregationGroupMonitoring>>();
    aggregationGroups.forEach((group) => {
      const members = getAggregationMembers(group.id);
      const memberRecords = members
        .map((m) => getRecord(m.biomassRecordId))
        .filter((r): r is BiomassRecord => Boolean(r));
      map.set(group.id, deriveAggregationGroupMonitoring(group, memberRecords, referenceData));
    });
    return map;
  }, [aggregationGroups, referenceData, getAggregationMembers, getRecord]);

  // Live mandatory compatibility evaluation for Creation flow (Prompt 9B)
  const selectedRecordObjects = useMemo(
    () =>
      selectedMembers
        .map((id) => getRecord(id))
        .filter((r): r is BiomassRecord => Boolean(r)),
    [selectedMembers, getRecord]
  );

  const creationCompatibility = useMemo(
    () => evaluateAggregationCompatibility(selectedRecordObjects, referenceData),
    [selectedRecordObjects, referenceData]
  );

  if (!user) return null;

  const canCreateGroup = hasPermission(user.role, Permission.CREATE_AGGREGATION_GROUP);
  const isBuyer = user.role === Role.BUYER;

  // Coordinators view all groups; Buyers only view Active eligible groups with valid consolidated totals
  const visibleGroups = aggregationGroups.filter((g) => {
    if (!isBuyer) return true;
    const mon = groupMonitoringMap.get(g.id);
    return (
      g.status === AggregationStatus.ACTIVE &&
      mon?.monitoringStatus === 'Active' &&
      mon.currentEligibleTotal !== null &&
      mon.currentEligibleTotal > 0
    );
  });

  const handleCreateSubmit = async () => {
    setFormError('');
    if (!canCreateGroup) {
      setFormError('Unauthorized: Only LGU Biomass Coordinators may create aggregation groups.');
      return;
    }

    if (!formBiomassType || !formName.trim() || selectedMembers.length === 0) {
      setFormError(
        'Please enter a Group Name, select a Biomass Type, and choose at least one compatible validated record.'
      );
      return;
    }

    if (!creationCompatibility.isCompatible) {
      setFormError(
        `Mandatory compatibility check failed: ${creationCompatibility.reasons.join(' ')}`
      );
      return;
    }

    setIsSubmitting(true);
    try {
      await addAggregationGroup(
        formName.trim(),
        formBiomassType,
        undefined,
        selectedMembers,
        formNotes.trim() || undefined
      );
      setView('LIST');
      setFormBiomassType('');
      setFormName('');
      setFormNotes('');
      setSelectedMembers([]);
    } catch (err: any) {
      setFormError(err?.message || 'Failed to create aggregation group.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderList = () => (
    <div className="space-y-6 max-w-7xl mx-auto">
      <PageHeader
        title="Biomass Aggregation"
        subtitle="Information-based consolidation of compatible validated biomass records across sources without physical warehousing."
        actions={
          canCreateGroup ? (
            <Button size="sm" icon={<Plus size={16} />} onClick={() => setView('CREATE')}>
              Create Aggregation Group
            </Button>
          ) : undefined
        }
      />

      <AlertBanner variant="info" title="Information-Level Consolidation Only">
        Totals shown reflect dynamically monitored compatible records without double counting. Aggregation groups do not represent physically collected, transported, or stored hub inventory.
      </AlertBanner>

      {isLoading && visibleGroups.length === 0 ? (
        <LoadingState label="Loading aggregation summaries..." />
      ) : visibleGroups.length === 0 ? (
        <EmptyState
          icon={<Layers size={22} />}
          title="No aggregation groups found"
          description={
            isBuyer
              ? 'No eligible consolidated biomass summaries are currently active for inquiry.'
              : 'Create an information-based aggregation group from compatible validated biomass records.'
          }
          action={
            canCreateGroup ? (
              <Button size="sm" onClick={() => setView('CREATE')}>
                Create Aggregation Group
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {visibleGroups.map((group) => {
            const biomassType =
              referenceData.find((r) => r.id === group.biomassTypeId)?.label || 'Biomass';
            const mon = groupMonitoringMap.get(group.id);
            const forms = Array.from(
              new Set(
                (mon?.memberAnalyses || [])
                  .map((a) => a.record.biomassForm)
                  .filter(Boolean) as string[]
              )
            );
            const formSuffix = forms.length === 1 ? ` (${forms[0]})` : '';
            const statusBadgeVal =
              mon?.monitoringStatus === 'Active'
                ? 'Active'
                : mon?.monitoringStatus === 'Needs Review'
                ? 'Requires Update'
                : 'Unavailable';

            return (
              <Card key={group.id} className="hover:border-[#C3DFC8] transition-colors flex flex-col">
                <CardContent className="p-5 flex-1 flex flex-col justify-between space-y-4">
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold px-2 py-0.5 bg-[#F7FAF7] border border-[#E2EAE3] text-[#64756A] rounded-md tabular-nums">
                        {group.id}
                      </span>
                      <StatusBadge status={statusBadgeVal} />
                    </div>

                    <div>
                      <h3 className="font-bold text-[#1E3328] text-base leading-snug">
                        {group.name}
                      </h3>
                      <p className="text-xs text-[#64756A] mt-0.5">
                        {biomassType}
                        {formSuffix}
                      </p>
                    </div>

                    <div className="bg-[#F7FAF7] border border-[#E2EAE3] rounded-lg p-3 space-y-1.5 text-xs">
                      <div className="flex justify-between gap-2">
                        <span className="text-[#64756A]">Member Records:</span>
                        <span className="font-semibold text-[#1E3328] tabular-nums">
                          {mon?.memberAnalyses.length || 0}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-[#64756A]">Consolidated Quantity:</span>
                        <span className="font-bold text-[#146B4A] tabular-nums">
                          {mon?.currentEligibleTotal !== null && mon?.currentEligibleTotal !== undefined
                            ? `${mon.currentEligibleTotal.toLocaleString()} ${mon.unitLabel}`
                            : 'Not Established'}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-[#64756A]">Unit:</span>
                        <span className="font-medium text-[#1E3328]">
                          {mon?.unitLabel || 'Not Established'}
                        </span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-[#64756A]">Reporting Period:</span>
                        <span className="font-medium text-[#1E3328] tabular-nums text-right">
                          {mon?.reportingPeriodLabel || 'Not specified'}
                        </span>
                      </div>
                    </div>

                    {mon?.statusReason && mon.monitoringStatus !== 'Active' && (
                      <p className="text-[11px] text-amber-800 bg-amber-50 p-2 rounded-md border border-amber-200">
                        {mon.statusReason}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#E2EAE3]">
                    <span className="text-[11px] text-[#64756A] tabular-nums">
                      Updated {formatSafeShortDate(group.updatedAt)}
                    </span>
                    <div className="flex items-center gap-2">
                      <Link to={`/map?groupId=${group.id}`}>
                        <Button variant="outline" size="sm" icon={<MapPin size={13} />}>
                          Map
                        </Button>
                      </Link>
                      <Button
                        size="sm"
                        onClick={() => {
                          setSelectedGroupId(group.id);
                          setView('DETAIL');
                          setSearchParams({ groupId: group.id }, { replace: true });
                        }}
                      >
                        Details
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );

  const renderCreate = () => {
    if (!canCreateGroup) {
      return renderList();
    }

    const activeMemberMap = new Map<string, { groupId: string; addedAt: string }>();
    aggregationMembers
      .filter((m) => m.isActive)
      .forEach((m) => {
        activeMemberMap.set(m.biomassRecordId, { groupId: m.groupId, addedAt: m.addedAt });
      });

    const candidateRecords = records.filter(
      (r) => (!formBiomassType || r.biomassTypeId === formBiomassType) && !activeMemberMap.has(r.id)
    );

    const eligibleUnaggregated = candidateRecords.filter((rec) => {
      const src = getSource(rec.sourceId);
      const loc = src ? getLocation(src.locationId) : getLocation(rec.locationId);
      return evaluateRecordEligibility(rec, referenceData, src, loc).isBuyerEligible;
    });

    const aggregatedRecords = records.filter(
      (r) => (!formBiomassType || r.biomassTypeId === formBiomassType) && activeMemberMap.has(r.id)
    );

    return (
      <div className="space-y-6 max-w-4xl mx-auto">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setView('LIST');
              setFormError('');
            }}
            aria-label="Back to aggregation list"
          >
            <ArrowLeft size={18} />
          </Button>
          <div>
            <h1 className="text-2xl font-bold text-[#1E3328] tracking-tight">
              Create Biomass Aggregation Group
            </h1>
            <p className="text-sm text-[#64756A] mt-0.5">
              Separate mandatory mathematical compatibility checks from descriptive source logistics.
            </p>
          </div>
        </div>

        {formError && <AlertBanner variant="error">{formError}</AlertBanner>}

        <Card>
          <CardHeader className="border-b border-[#E2EAE3] bg-[#F7FAF7] pb-3">
            <CardTitle className="text-base">1. Group Definition</CardTitle>
          </CardHeader>
          <CardContent className="p-5 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-[#1E3328] mb-1">
                  Group Name <span className="text-red-600">*</span>
                </label>
                <input
                  type="text"
                  className="w-full h-10 px-3 border border-[#E2EAE3] rounded-lg text-sm bg-white text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                  placeholder="e.g. Agusan Norte Rice Husk Batch A"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-[#1E3328] mb-1">
                  Biomass Type <span className="text-red-600">*</span>
                </label>
                <select
                  className="w-full h-10 px-3 border border-[#E2EAE3] rounded-lg text-sm bg-white text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                  value={formBiomassType}
                  onChange={(e) => {
                    setFormBiomassType(e.target.value);
                    setSelectedMembers([]);
                  }}
                >
                  <option value="">Select Biomass Type...</option>
                  {getBiomassTypes().map((bt) => (
                    <option key={bt.id} value={bt.id}>
                      {bt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-2">
                <label className="block text-sm font-medium text-[#1E3328] mb-1">
                  Coordination Notes (Optional)
                </label>
                <input
                  type="text"
                  className="w-full h-10 px-3 border border-[#E2EAE3] rounded-lg text-sm bg-white text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                  placeholder="Optional administrative summary for Coordinator & Buyer reference"
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Mandatory Compatibility Summary */}
        {selectedMembers.length > 0 && (
          <Card
            className={
              creationCompatibility.isCompatible
                ? 'border-[#C3DFC8] bg-[#EAF4EC]/50'
                : 'border-amber-200 bg-amber-50/50'
            }
          >
            <CardContent className="p-4 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-[#1E3328] flex items-center gap-1.5">
                  {creationCompatibility.isCompatible ? (
                    <CheckCircle2 size={15} className="text-[#006B45]" />
                  ) : (
                    <AlertTriangle size={15} className="text-amber-700" />
                  )}
                  Mandatory Compatibility Check ({selectedMembers.length} Selected)
                </span>
                <span className="font-bold text-[#146B4A] tabular-nums">
                  {creationCompatibility.isCompatible &&
                  creationCompatibility.totalRemainingQuantity !== null
                    ? `${creationCompatibility.totalRemainingQuantity.toLocaleString()} ${
                        creationCompatibility.canonicalUnitLabel
                      }`
                    : 'Not Established'}
                </span>
              </div>
              {!creationCompatibility.isCompatible ? (
                <ul className="list-disc pl-5 text-amber-900 space-y-0.5">
                  {creationCompatibility.reasons.map((r, idx) => (
                    <li key={idx}>{r}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-[#146B4A]">
                  Selected records share compatible biomass type/form, measurement unit, reporting basis, reference period, and current validated eligibility.
                </p>
              )}
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader className="border-b border-[#E2EAE3] bg-[#F7FAF7] pb-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <CardTitle className="text-base">
                  2. Select Compatible Validated Member Records
                </CardTitle>
                <CardDescription className="text-xs text-[#64756A]">
                  Mandatory compatibility (type, unit, basis, period, currency) governs numeric summation; descriptive logistics are displayed alongside for context.
                </CardDescription>
              </div>
              <span className="text-xs font-semibold px-2.5 py-0.5 bg-[#EAF5EF] text-[#146B4A] border border-[#C3DFC8] rounded-md tabular-nums">
                {eligibleUnaggregated.length} Eligible
              </span>
            </div>
          </CardHeader>
          <CardContent className="p-5">
            {!formBiomassType ? (
              <p className="text-sm text-[#64756A] py-4 text-center">
                Select a Biomass Type above to inspect eligible unaggregated records.
              </p>
            ) : eligibleUnaggregated.length === 0 ? (
              <p className="text-sm text-[#64756A] py-4 text-center">
                No currently eligible, unaggregated validated records found for this Biomass Type.
              </p>
            ) : (
              <div className="space-y-2.5">
                {eligibleUnaggregated.map((record) => {
                  const source = getSource(record.sourceId);
                  const location = source
                    ? getLocation(source.locationId)
                    : getLocation(record.locationId);
                  const ev = evaluateRecordEligibility(record, referenceData, source, location);
                  const isSelected = selectedMembers.includes(record.id);

                  return (
                    <label
                      key={record.id}
                      className={`flex items-start gap-3 p-3.5 border rounded-xl cursor-pointer transition-colors ${
                        isSelected
                          ? 'border-[#006B45] bg-[#EAF4EC]/50'
                          : 'border-[#E2EAE3] hover:bg-[#F7FAF7]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        className="mt-1 shrink-0 rounded text-[#006B45] focus:ring-[#006B45]"
                        checked={isSelected}
                        onChange={(e) => {
                          if (e.target.checked) setSelectedMembers([...selectedMembers, record.id]);
                          else setSelectedMembers(selectedMembers.filter((id) => id !== record.id));
                        }}
                      />
                      <div className="flex-1 space-y-1.5 text-xs">
                        <div className="flex flex-wrap justify-between items-start gap-2">
                          <div>
                            <p className="font-semibold text-sm text-[#1E3328]">
                              {source?.name || 'Source'} ({record.id})
                            </p>
                            <p className="text-[#64756A]">
                              Unit: <strong>{ev.remainingQuantity.unitLabel}</strong> &bull; Basis:{' '}
                              <strong>{record.reportingBasis || 'Standard Source Report'}</strong>{' '}
                              &bull; Period:{' '}
                              <strong>
                                {record.referencePeriod ||
                                  (record.availabilityPeriodEnd
                                    ? `${formatSafeShortDate(
                                        record.availabilityPeriodStart
                                      )} - ${formatSafeShortDate(record.availabilityPeriodEnd)}`
                                    : 'Flexible')}
                              </strong>
                            </p>
                          </div>
                          <p className="font-bold text-sm text-[#146B4A] tabular-nums">
                            {ev.remainingQuantity.quantity?.toLocaleString()}{' '}
                            {ev.remainingQuantity.unitLabel}
                          </p>
                        </div>

                        {/* Descriptive Source Information separated clearly */}
                        <div className="bg-white p-2 rounded-md border border-[#E2EAE3] text-[11px] text-[#64756A] flex flex-wrap gap-x-4 gap-y-1">
                          <span>
                            <strong>Location:</strong> {formatShortLocation(location)}
                          </span>
                          <span>
                            <strong>Source Type:</strong> {source?.type}
                          </span>
                          <span>
                            <strong>Condition:</strong> {record.condition}
                          </span>
                          <span>
                            <strong>Storage:</strong> {record.storage}
                          </span>
                          {record.accessLocationNotes && (
                            <span>
                              <strong>Access:</strong> {record.accessLocationNotes}
                            </span>
                          )}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="border-[#E2EAE3] bg-[#F7FAF7]">
          <CardHeader className="pb-3 border-b border-[#E2EAE3]">
            <div className="flex items-center justify-between gap-2">
              <div>
                <CardTitle className="text-sm text-[#1E3328] flex items-center gap-2">
                  <Lock size={15} className="text-[#64756A]" />
                  3. Already Aggregated Records (Excluded to Prevent Double Counting)
                </CardTitle>
              </div>
              <span className="text-xs font-semibold px-2 py-0.5 bg-white border border-[#E2EAE3] text-[#64756A] rounded-md tabular-nums">
                {aggregatedRecords.length} Locked
              </span>
            </div>
          </CardHeader>
          <CardContent className="p-4">
            {!formBiomassType ? (
              <p className="text-xs text-[#64756A] text-center py-2">
                Select a Biomass Type above to inspect locked aggregated records.
              </p>
            ) : aggregatedRecords.length === 0 ? (
              <p className="text-xs text-[#64756A] text-center py-2">
                No records of this type are currently in another active aggregation group.
              </p>
            ) : (
              <div className="space-y-2">
                {aggregatedRecords.map((record) => {
                  const source = getSource(record.sourceId);
                  const membership = activeMemberMap.get(record.id);
                  const parentGroup = membership
                    ? getAggregationGroup(membership.groupId)
                    : undefined;
                  const unit = referenceData.find((u) => u.id === record.originalUnit)?.label;
                  const availQty =
                    record.remainingQuantity !== undefined
                      ? record.remainingQuantity
                      : record.quantity;

                  return (
                    <div
                      key={record.id}
                      className="flex items-center justify-between gap-3 p-3 border border-[#E2EAE3] bg-white rounded-lg text-xs"
                    >
                      <div>
                        <p className="font-semibold text-[#1E3328]">
                          {source?.name} ({record.id})
                        </p>
                        <p className="text-[#64756A]">
                          Locked in group: <strong>{parentGroup?.name || membership?.groupId}</strong>
                        </p>
                      </div>
                      <span className="font-semibold text-[#64756A] tabular-nums">
                        {availQty.toLocaleString()} {unit}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>

        <div className="flex justify-end gap-3 pt-2">
          <Button variant="outline" onClick={() => setView('LIST')}>
            Cancel
          </Button>
          <Button
            onClick={handleCreateSubmit}
            disabled={selectedMembers.length === 0 || !creationCompatibility.isCompatible}
            isLoading={isSubmitting}
          >
            Create Aggregation Group
          </Button>
        </div>
      </div>
    );
  };

  const renderDetail = () => {
    if (!selectedGroup) return null;
    const mon =
      groupMonitoringMap.get(selectedGroup.id) ||
      deriveAggregationGroupMonitoring(selectedGroup, [], referenceData);

    const typeLabel =
      referenceData.find((r) => r.id === selectedGroup.biomassTypeId)?.label || 'Biomass';
    const statusBadgeVal =
      mon.monitoringStatus === 'Active'
        ? 'Active'
        : mon.monitoringStatus === 'Needs Review'
        ? 'Requires Update'
        : 'Unavailable';

    return (
      <div className="space-y-6 max-w-6xl mx-auto">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setView('LIST');
                setSelectedGroupId(null);
                setSearchParams({}, { replace: true });
              }}
              aria-label="Back to aggregation list"
            >
              <ArrowLeft size={18} />
            </Button>
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-2xl font-bold text-[#1E3328] tracking-tight">
                  {selectedGroup.name}
                </h1>
                <StatusBadge status={statusBadgeVal} />
              </div>
              <p className="text-sm text-[#64756A] mt-0.5 tabular-nums">
                {selectedGroup.id} &bull; {typeLabel} &bull; Information-Based Consolidation
              </p>
            </div>
          </div>

          <Link to={`/map?groupId=${selectedGroup.id}`}>
            <Button variant="outline" size="sm" icon={<MapPin size={15} />}>
              View Group on Map
            </Button>
          </Link>
        </div>

        <AlertBanner variant="warning" title="Information-Level Consolidation — Not Physical Inventory">
          Consolidated availability is derived solely from current eligible member records. This group does not represent physically pooled or warehoused stock, and Buyer inquiries never modify reported quantities.
        </AlertBanner>

        {mon.statusReason && mon.monitoringStatus !== 'Active' && (
          <AlertBanner variant="error" title={`Group Monitoring Status: ${mon.monitoringStatus}`}>
            {mon.statusReason} Historical consolidated totals are kept distinct from current eligible availability so outdated figures are never presented as active supply.
          </AlertBanner>
        )}

        {/* Distinction: Current Eligible vs Historical Consolidated Total (Prompt 9D) */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Card className="border-[#C3DFC8] bg-[#EAF4EC]/50">
            <CardContent className="p-5 space-y-1">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#146B4A] block">
                Current Eligible Consolidated Availability
              </span>
              <p className="text-3xl font-bold text-[#1E3328] tabular-nums">
                {mon.currentEligibleTotal !== null
                  ? `${mon.currentEligibleTotal.toLocaleString()} ${mon.unitLabel}`
                  : 'Not Established'}
              </p>
              <p className="text-xs text-[#64756A]">
                {mon.compatibility.isCompatible
                  ? 'Sum of verified, current, compatible remaining reported quantities.'
                  : NOT_ESTABLISHED_QTY_EXPLANATION}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-5 space-y-1">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#64756A] block">
                Historical Consolidated Reported Qty
              </span>
              <p className="text-3xl font-bold text-[#1E3328] tabular-nums">
                {mon.historicalReportedTotal !== null
                  ? `${mon.historicalReportedTotal.toLocaleString()} ${mon.unitLabel}`
                  : 'Mixed / Unestablished'}
              </p>
              <p className="text-xs text-[#64756A]">
                Original gross reported quantities across all {mon.memberAnalyses.length} member records.
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-5 space-y-1.5 text-xs">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#64756A] block">
                Group Metadata &amp; Period
              </span>
              <div className="flex justify-between">
                <span className="text-[#64756A]">Monitoring Status:</span>
                <span className="font-semibold text-[#1E3328]">{mon.monitoringStatus}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#64756A]">Reporting Period:</span>
                <span className="font-medium text-[#1E3328] tabular-nums">
                  {mon.reportingPeriodLabel}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#64756A]">Last Updated:</span>
                <span className="font-medium text-[#1E3328] tabular-nums">
                  {formatSafeDate(selectedGroup.updatedAt)}
                </span>
              </div>
              {selectedGroup.notes && (
                <p className="text-[#64756A] pt-1 border-t border-[#E2EAE3]">
                  {selectedGroup.notes}
                </p>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Member Records Traceability Table (Prompt 9C) */}
        <Card>
          <CardHeader className="border-b border-[#E2EAE3] bg-[#F7FAF7] pb-3.5">
            <CardTitle className="text-base">
              Contributing Member Source Records ({mon.memberAnalyses.length})
            </CardTitle>
            <CardDescription className="text-xs text-[#64756A]">
              Full source traceability showing original reported quantity, reporting basis, period, separated statuses, verification dates, descriptive site details, and exclusion reasons when applicable.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="bg-[#F7FAF7] border-b border-[#E2EAE3] text-[11px] uppercase text-[#64756A] font-semibold tracking-wider">
                    <th className="px-4 py-3">Source &amp; Descriptive Info</th>
                    <th className="px-4 py-3">Reported &amp; Remaining Qty</th>
                    <th className="px-4 py-3">Basis &amp; Period</th>
                    <th className="px-4 py-3">Statuses</th>
                    <th className="px-4 py-3">Verification / Updated</th>
                    <th className="px-4 py-3">Inclusion Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2EAE3]">
                  {mon.memberAnalyses.map((analysis) => {
                    const { record, evaluation, isIncludedInCurrentTotal, exclusionReason } =
                      analysis;
                    const source = getSource(record.sourceId);
                    const loc = source
                      ? getLocation(source.locationId)
                      : getLocation(record.locationId);
                    const unit = referenceData.find((u) => u.id === record.originalUnit)?.label || '';

                    return (
                      <tr
                        key={record.id}
                        className={isIncludedInCurrentTotal ? 'bg-white' : 'bg-rose-50/40'}
                      >
                        <td className="px-4 py-3.5 align-top space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-[#1E3328]">
                              {isBuyer ? `Source (${record.id})` : source?.name || record.id}
                            </span>
                            {!isBuyer && (
                              <Link
                                to={`/biomass-records?recordId=${record.id}`}
                                className="text-[11px] text-[#006B45] font-semibold hover:underline"
                              >
                                {record.id}
                              </Link>
                            )}
                          </div>
                          <p className="text-xs text-[#64756A]">
                            {formatLocationHierarchy(loc)} &bull; {source?.type}
                          </p>
                          <p className="text-[11px] text-[#64756A]">
                            Condition: {record.condition} &bull; Storage: {record.storage}
                            {!isBuyer && record.accessLocationNotes
                              ? ` • Access: ${record.accessLocationNotes}`
                              : ''}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 align-top whitespace-nowrap text-xs">
                          <p className="font-semibold text-[#1E3328] tabular-nums">
                            {record.quantity.toLocaleString()} {unit} reported
                          </p>
                          <p className="text-[#146B4A] font-bold tabular-nums mt-0.5">
                            Rem:{' '}
                            {evaluation.remainingQuantity.isEstablished &&
                            evaluation.remainingQuantity.quantity !== null
                              ? `${evaluation.remainingQuantity.quantity.toLocaleString()} ${unit}`
                              : 'Not Established'}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 align-top text-xs text-[#64756A]">
                          <p className="text-[#1E3328] font-medium">
                            {record.reportingBasis || 'Source Declaration'}
                          </p>
                          <p className="tabular-nums mt-0.5">
                            {record.referencePeriod ||
                              (record.availabilityPeriodStart && record.availabilityPeriodEnd
                                ? `${formatSafeShortDate(
                                    record.availabilityPeriodStart
                                  )} - ${formatSafeShortDate(record.availabilityPeriodEnd)}`
                                : 'Flexible')}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 align-top">
                          <div className="flex flex-col items-start gap-1">
                            <StatusBadge status={evaluation.validationStatus} />
                            <StatusBadge status={evaluation.availabilityStatus} />
                            <StatusBadge status={evaluation.recordCurrency} />
                          </div>
                        </td>
                        <td className="px-4 py-3.5 align-top text-xs text-[#64756A] tabular-nums whitespace-nowrap">
                          <p>Verified: {formatSafeDate(record.validationDate, 'Pending')}</p>
                          <p className="mt-0.5">Updated: {formatSafeDate(record.lastUpdatedDate)}</p>
                        </td>
                        <td className="px-4 py-3.5 align-top text-xs max-w-[200px]">
                          {isIncludedInCurrentTotal ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[#EAF5EF] text-[#146B4A] border border-[#C3DFC8] font-semibold">
                              Included in Total
                            </span>
                          ) : (
                            <div className="space-y-1">
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-rose-50 text-rose-800 border border-rose-200 font-semibold">
                                Excluded
                              </span>
                              {exclusionReason && (
                                <p className="text-[11px] text-rose-800 leading-snug">
                                  {exclusionReason}
                                </p>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  };

  return (
    <div className="pb-10">
      {view === 'LIST' && renderList()}
      {view === 'CREATE' && renderCreate()}
      {view === 'DETAIL' && renderDetail()}
    </div>
  );
};
