import React, { useState, useEffect, useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { StatusBadge } from '../components/ui/StatusBadge';
import { PageHeader } from '../components/ui/PageHeader';
import { FilterPanel } from '../components/ui/FilterPanel';
import { SearchBar } from '../components/ui/SearchBar';
import { AlertBanner } from '../components/ui/AlertBanner';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { EmptyState } from '../components/ui/EmptyState';
import { LoadingState } from '../components/ui/LoadingState';
import { RecordStatus, Role, SystemAction } from '../types';
import { useAuth } from '../store/AuthContext';
import { useData } from '../store/DataContext';
import { canValidateRecords, getRoleDisplayName, hasPermission, Permission } from '../utils/rbac';
import {
  evaluateRecordEligibility,
  NOT_ESTABLISHED_QTY_EXPLANATION,
} from '../utils/biomassRules';
import {
  Plus,
  AlertTriangle,
  ArrowLeft,
  ShieldCheck,
  Layers,
  Building2,
  Edit3,
  X,
  ClipboardList,
  Clock,
  RefreshCw,
} from 'lucide-react';
import { format } from 'date-fns';
import { useSearchParams, Link } from 'react-router-dom';
import { CreateRecordForm } from '../components/CreateRecordForm';
import { ValidationForm } from '../components/ValidationForm';
import { LocationSelector } from '../components/LocationSelector';
import {
  PhilippineHierarchySelection,
  formatLocationHierarchy,
  formatShortLocation,
  isLocationHierarchyComplete,
  normalizeLocationPart,
  normalizeRegionName,
  resolveLocationRegion,
} from '../utils/philippineLocations';

const formatSafeDate = (iso?: string, fallback = 'Flexible') => {
  if (!iso) return fallback;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? fallback : format(d, 'MMM d, yyyy');
};

const formatSafeDateTime = (iso?: string, fallback = 'Not recorded') => {
  if (!iso) return fallback;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? fallback : format(d, 'MMM d, yyyy HH:mm');
};

export const BiomassRecords: React.FC = () => {
  const { user } = useAuth();
  const {
    records,
    sources,
    referenceData,
    validationRecords,
    aggregationGroups,
    aggregationMembers,
    profiles,
    isLoading,
    getSource,
    getLocation,
    getRecord,
    addLocation,
    updateRecord,
    updateSource,
  } = useData();
  const [searchParams, setSearchParams] = useSearchParams();

  const tabParam = searchParams.get('tab');
  const actionParam = searchParams.get('action');
  const statusParam = searchParams.get('status');
  const isValidationTab = tabParam === 'validation';

  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>(
    isValidationTab ? 'VALIDATION_QUEUE' : statusParam || 'ALL'
  );
  const [isCreating, setIsCreating] = useState(actionParam === 'create');
  const [editingRecordId, setEditingRecordId] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');
  const [isUpdating, setIsUpdating] = useState(false);

  // Confirm dialog for Flag Stale / Mark Unavailable / Submit
  const [pendingStatusAction, setPendingStatusAction] = useState<{
    recordId: string;
    newStatus: RecordStatus;
    action: SystemAction;
    title: string;
    description: string;
    confirmLabel: string;
    variant: 'primary' | 'danger';
  } | null>(null);

  // Source Directory / Edit Modal for Coordinators
  const [showSourcesModal, setShowSourcesModal] = useState(false);
  const [editingSourceId, setEditingSourceId] = useState<string | null>(null);
  const [editSourceName, setEditSourceName] = useState('');
  const [editSourceType, setEditSourceType] = useState('Farm');
  const [editSourceContact, setEditSourceContact] = useState('');
  const [editSourceLocation, setEditSourceLocation] = useState<PhilippineHierarchySelection>({
    region: '',
    province: '',
    city: '',
    barangay: '',
  });
  const [sourceSaveError, setSourceSaveError] = useState('');
  const [isSavingSource, setIsSavingSource] = useState(false);

  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(
    searchParams.get('recordId')
  );

  useEffect(() => {
    if (actionParam === 'create') {
      setIsCreating(true);
    }
  }, [actionParam]);

  useEffect(() => {
    if (isValidationTab) {
      setStatusFilter('VALIDATION_QUEUE');
    } else if (statusParam) {
      setStatusFilter(statusParam);
    } else if (statusFilter === 'VALIDATION_QUEUE') {
      setStatusFilter('ALL');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isValidationTab, statusParam]);

  useEffect(() => {
    const nextParams: Record<string, string> = {};
    if (tabParam) nextParams.tab = tabParam;
    if (selectedRecordId) nextParams.recordId = selectedRecordId;
    if (statusFilter && statusFilter !== 'ALL' && statusFilter !== 'VALIDATION_QUEUE') {
      nextParams.status = statusFilter;
    }
    setSearchParams(nextParams, { replace: true });
  }, [selectedRecordId, tabParam, statusFilter, setSearchParams]);

  const recordEvaluations = useMemo(() => {
    const map = new Map<string, ReturnType<typeof evaluateRecordEligibility>>();
    records.forEach((rec) => {
      const src = getSource(rec.sourceId);
      const loc = src ? getLocation(src.locationId) : getLocation(rec.locationId);
      map.set(rec.id, evaluateRecordEligibility(rec, referenceData, src, loc));
    });
    return map;
  }, [records, referenceData, getSource, getLocation]);

  if (!user) return null;

  const canManageRecords = hasPermission(user.role, Permission.MANAGE_BIOMASS_RECORDS);
  const canRegisterSources = hasPermission(user.role, Permission.REGISTER_BIOMASS_SOURCE);
  const canValidate = canValidateRecords(user);

  if (isCreating && canManageRecords) {
    return (
      <CreateRecordForm
        onCancel={() => setIsCreating(false)}
        onSuccess={(newId) => {
          setIsCreating(false);
          setSelectedRecordId(newId);
        }}
      />
    );
  }

  if (editingRecordId && canManageRecords) {
    const recordToEdit = getRecord(editingRecordId);
    return (
      <CreateRecordForm
        initialRecord={recordToEdit}
        onCancel={() => setEditingRecordId(null)}
        onSuccess={(id) => {
          setEditingRecordId(null);
          setSelectedRecordId(id);
        }}
      />
    );
  }

  const openEditSource = (srcId: string) => {
    const src = getSource(srcId);
    if (!src) return;
    const loc = getLocation(src.locationId);
    setEditingSourceId(src.id);
    setEditSourceName(src.name);
    setEditSourceType(src.type);
    setEditSourceContact(src.contactPerson || '');
    setEditSourceLocation({
      region: loc ? resolveLocationRegion(loc) : '',
      province: loc?.province || '',
      city: loc?.city || '',
      barangay: loc?.barangay || '',
    });
    setSourceSaveError('');
    setShowSourcesModal(true);
  };

  const handleSaveSourceEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSourceId || !editSourceName.trim()) {
      setSourceSaveError('Source name is required.');
      return;
    }
    if (!isLocationHierarchyComplete(editSourceLocation)) {
      setSourceSaveError(
        'Complete administrative location (Region, Province, City/Municipality, and Barangay) is required.'
      );
      return;
    }

    setIsSavingSource(true);
    setSourceSaveError('');
    try {
      const resolvedLocation = await addLocation({
        region: normalizeRegionName(editSourceLocation.region),
        province: normalizeLocationPart(editSourceLocation.province),
        city: normalizeLocationPart(editSourceLocation.city),
        barangay: normalizeLocationPart(editSourceLocation.barangay),
      });

      await updateSource(editingSourceId, {
        name: editSourceName.trim(),
        type: editSourceType,
        contactPerson: editSourceContact.trim() || 'Source Contact',
        locationId: resolvedLocation.id,
      });
      setEditingSourceId(null);
    } catch (err: any) {
      setSourceSaveError(err?.message || 'Failed to update source.');
    } finally {
      setIsSavingSource(false);
    }
  };

  const executeStatusChange = async () => {
    if (!pendingStatusAction) return;
    setActionError('');
    setIsUpdating(true);
    try {
      await updateRecord(
        pendingStatusAction.recordId,
        { status: pendingStatusAction.newStatus },
        pendingStatusAction.action
      );
      setPendingStatusAction(null);
    } catch (err: any) {
      setActionError(err?.message || 'Failed to update record status.');
      setPendingStatusAction(null);
    } finally {
      setIsUpdating(false);
    }
  };

  // Detail View (Prompt 7B & 7D)
  if (selectedRecordId) {
    const record = getRecord(selectedRecordId);

    if (!record) {
      return (
        <div className="max-w-4xl mx-auto py-10">
          <EmptyState
            icon={<ClipboardList size={22} />}
            title="Record Not Found"
            description="The requested biomass record could not be found or is outside your access scope."
            action={
              <Button variant="outline" onClick={() => setSelectedRecordId(null)}>
                Back to Records
              </Button>
            }
          />
        </div>
      );
    }

    const typeLabel = referenceData.find((r) => r.id === record.biomassTypeId)?.label || 'Biomass';
    const source = getSource(record.sourceId);
    const location = source ? getLocation(source.locationId) : getLocation(record.locationId);
    const unitLabel = referenceData.find((r) => r.id === record.originalUnit)?.label || '';
    const recordValidations = validationRecords
      .filter((v) => v.biomassRecordId === record.id)
      .sort((a, b) => new Date(b.validationDate).getTime() - new Date(a.validationDate).getTime());

    const eligibility =
      recordEvaluations.get(record.id) ||
      evaluateRecordEligibility(record, referenceData, source, location);

    const isSubmitter = record.submitterId === user.id || record.submitterId === user.name;
    const showValidationControls =
      canValidate &&
      (record.status === RecordStatus.SUBMITTED || record.status === RecordStatus.UNDER_REVIEW);
    const canResubmit =
      canManageRecords &&
      (record.status === RecordStatus.DRAFT || record.status === RecordStatus.RETURNED);

    const activeMembership = aggregationMembers.find(
      (m) => m.biomassRecordId === record.id && m.isActive
    );
    const parentGroup = activeMembership
      ? aggregationGroups.find((g) => g.id === activeMembership.groupId)
      : undefined;

    const submitterUser = profiles.find(
      (p) => p.id === record.submitterId || p.email === record.submitterId
    );
    const submitterDisplay = submitterUser
      ? `${submitterUser.name} (${getRoleDisplayName(submitterUser.role)})`
      : record.submitterId === 'user-coord'
      ? `Nitronford Beatingo (${getRoleDisplayName(Role.COORDINATOR)})`
      : record.submitterId === 'user-coord-2'
      ? `Maria Clara (${getRoleDisplayName(Role.COORDINATOR)})`
      : record.submitterId;

    return (
      <div className="space-y-6 max-w-5xl mx-auto pb-10">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setSelectedRecordId(null);
                setActionError('');
              }}
              className="mt-0.5"
              aria-label="Back to records list"
            >
              <ArrowLeft size={18} />
            </Button>
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-2xl font-bold text-[#1E3328] tracking-tight">
                  {typeLabel}
                </h1>
                <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-[#F7FAF7] border border-[#E2EAE3] text-[#64756A] tabular-nums">
                  {record.id}
                </span>
              </div>
              <p className="text-sm text-[#64756A] mt-1">
                Submitted information, independent status assessment, and validation audit history.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {canManageRecords && record.status !== RecordStatus.ARCHIVED && (
              <Button
                variant="outline"
                size="sm"
                icon={<Edit3 size={15} />}
                onClick={() => setEditingRecordId(record.id)}
              >
                Edit Record
              </Button>
            )}
          </div>
        </div>

        {actionError && <AlertBanner variant="error">{actionError}</AlertBanner>}

        {/* Independent Status Strip (Prompt 7D) */}
        <Card>
          <CardContent className="p-4 sm:p-5">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 items-start">
              <div className="space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64756A] block">
                  1. Validation Status
                </span>
                <StatusBadge status={eligibility.validationStatus} />
              </div>
              <div className="space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64756A] block">
                  2. Availability Status
                </span>
                <StatusBadge status={eligibility.availabilityStatus} />
              </div>
              <div className="space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64756A] block">
                  3. Record Currency
                </span>
                <StatusBadge status={eligibility.recordCurrency} />
              </div>
              <div className="space-y-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#64756A] block">
                  Buyer Listing Eligibility
                </span>
                <span
                  className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold border ${
                    eligibility.isBuyerEligible && !parentGroup
                      ? 'bg-[#EAF5EF] text-[#146B4A] border-[#C3DFC8]'
                      : 'bg-gray-100 text-gray-700 border-gray-300'
                  }`}
                >
                  {parentGroup
                    ? 'Listed via Aggregation Group'
                    : eligibility.isBuyerEligible
                    ? 'Eligible for Buyer Discovery'
                    : 'Not Listed to Buyers'}
                </span>
              </div>
            </div>

            {eligibility.validationStatus === 'Validated' &&
              (eligibility.recordCurrency === 'Stale' ||
                eligibility.recordCurrency === 'Expired' ||
                eligibility.recordCurrency === 'Requires Update') && (
                <div className="mt-4">
                  <AlertBanner variant="warning" title="Validated Record Requires Currency Review">
                    This record was previously validated ({formatSafeDate(record.validationDate, 'Date recorded')}), but its current Record Currency is{' '}
                    <strong>{eligibility.recordCurrency}</strong>. Validation does not automatically guarantee ongoing availability.
                  </AlertBanner>
                </div>
              )}

            {!eligibility.isBuyerEligible && eligibility.ineligibilityReasons.length > 0 && (
              <p className="text-xs text-[#64756A] mt-3 pt-3 border-t border-[#E2EAE3]">
                <strong>Listing Gate Note:</strong> {eligibility.ineligibilityReasons.join(' • ')}
              </p>
            )}
          </CardContent>
        </Card>

        {record.status === RecordStatus.RETURNED && canManageRecords && (
          <AlertBanner variant="warning" title="Returned for Correction">
            <p>
              <strong>Coordinator Notes:</strong>{' '}
              {recordValidations[0]?.validationNotes ||
                record.returnReason ||
                'Please review and correct source or quantity entries before resubmitting.'}
            </p>
            <div className="mt-2.5">
              <Button size="sm" onClick={() => setEditingRecordId(record.id)}>
                Edit and Fix Record
              </Button>
            </div>
          </AlertBanner>
        )}

        {record.status === RecordStatus.REJECTED && (
          <AlertBanner variant="error" title="Record Rejected During Validation">
            <strong>Official Rejection Basis:</strong>{' '}
            {recordValidations[0]?.validationNotes ||
              record.rejectionReason ||
              'Record did not satisfy biomass reporting and verification requirements.'}
          </AlertBanner>
        )}

        {parentGroup && (
          <div className="bg-[#EAF4EC] border border-[#C3DFC8] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[#1E3328]">
            <div className="flex items-start gap-3">
              <div className="p-2 bg-white text-[#006B45] rounded-lg border border-[#C3DFC8] shrink-0">
                <Layers size={18} />
              </div>
              <div>
                <p className="font-semibold text-sm text-[#1E3328]">
                  Consolidated into Aggregation Group: {parentGroup.name}
                </p>
                <p className="text-[#64756A] text-xs mt-0.5">
                  This record is actively grouped for information consolidation. Individual Buyer listing is suppressed to prevent double counting.
                </p>
              </div>
            </div>
            <Link to="/aggregation-hubs" className="shrink-0">
              <Button variant="outline" size="sm">
                View Aggregation
              </Button>
            </Link>
          </div>
        )}

        {/* Section 1: Submitted Information (Prompt 7B.1) */}
        <Card>
          <CardHeader className="border-b border-[#E2EAE3] bg-[#F7FAF7] pb-3.5">
            <CardTitle className="text-base font-semibold text-[#1E3328]">
              1. Submitted Information
            </CardTitle>
            <CardDescription className="text-xs text-[#64756A]">
              Source-reported quantities, biomass classification, utilization, and site conditions recorded at submission.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6 text-sm">
            {/* Source & Location */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#64756A]">
                  Source &amp; Location Details
                </h4>
                {canRegisterSources && source && (
                  <button
                    type="button"
                    onClick={() => openEditSource(source.id)}
                    className="text-xs font-semibold text-[#006B45] hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <Edit3 size={12} /> Edit Source
                  </button>
                )}
              </div>
              <div className="p-3.5 rounded-lg bg-[#F7FAF7] border border-[#E2EAE3] space-y-1.5 text-xs">
                <p className="text-sm font-bold text-[#1E3328]">{source?.name || 'Source not found'}</p>
                <p className="text-[#64756A]">{source?.type}</p>
                <div className="pt-2 border-t border-[#E2EAE3] space-y-1 text-[#1E3328]">
                  <p>
                    <span className="text-[#64756A]">Barangay:</span>{' '}
                    <span className="font-medium">{location?.barangay || 'Not specified'}</span>
                  </p>
                  <p>
                    <span className="text-[#64756A]">City / Municipality:</span>{' '}
                    <span className="font-medium">{location?.city || 'Not specified'}</span>
                  </p>
                  <p>
                    <span className="text-[#64756A]">Province:</span>{' '}
                    <span className="font-medium">{location?.province || 'Not specified'}</span>
                  </p>
                  <p>
                    <span className="text-[#64756A]">Region:</span>{' '}
                    <span className="font-medium">{resolveLocationRegion(location) || 'Not specified'}</span>
                  </p>
                </div>
                {source?.contactPerson && (
                  <p className="pt-1 text-[#64756A]">Source Contact: {source.contactPerson}</p>
                )}
              </div>

              <div className="p-3.5 rounded-lg bg-[#F7FAF7] border border-[#E2EAE3] space-y-1 text-xs">
                <p className="font-semibold text-[#1E3328]">Attribution &amp; Evidence</p>
                {record.contributorName && (
                  <p className="text-[#64756A]">
                    Information Contributor:{' '}
                    <span className="text-[#1E3328] font-medium">{record.contributorName}</span>
                  </p>
                )}
                <p className="text-[#64756A]">
                  System Encoder:{' '}
                  <span className="text-[#1E3328] font-medium">{submitterDisplay}</span>
                </p>
                <p className="text-[#64756A] tabular-nums">
                  Submitted / Created: {formatSafeDateTime(record.createdAt)}
                </p>
                <p className="text-[#64756A] tabular-nums">
                  Last Updated: {formatSafeDateTime(record.lastUpdatedDate)}
                </p>
                {record.supportingEvidence && (
                  <p className="text-[#64756A] pt-1">
                    Submitted Evidence:{' '}
                    <span className="text-[#1E3328]">{record.supportingEvidence}</span>
                  </p>
                )}
              </div>
            </div>

            {/* Quantities, Utilization & Condition */}
            <div className="space-y-4">
              <div className="p-3.5 rounded-lg bg-[#F7FAF7] border border-[#E2EAE3] space-y-2 text-xs">
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#64756A]">
                  Biomass &amp; Reported Quantities
                </h4>
                <div className="flex justify-between">
                  <span className="text-[#64756A]">Biomass Category &amp; Form:</span>
                  <span className="font-semibold text-[#1E3328]">
                    {typeLabel}
                    {record.biomassForm ? ` (${record.biomassForm})` : ''}
                  </span>
                </div>
                {record.reportingBasis && (
                  <div className="flex justify-between">
                    <span className="text-[#64756A]">Reporting Basis:</span>
                    <span className="font-medium text-[#1E3328]">{record.reportingBasis}</span>
                  </div>
                )}
                {record.referencePeriod && (
                  <div className="flex justify-between">
                    <span className="text-[#64756A]">Reference Period:</span>
                    <span className="font-medium text-[#1E3328]">{record.referencePeriod}</span>
                  </div>
                )}
                <div className="flex justify-between pt-2 border-t border-[#E2EAE3]">
                  <span className="text-[#64756A]">Total Reported Quantity:</span>
                  <span className="font-bold text-[#1E3328] tabular-nums">
                    {record.quantity.toLocaleString()} {unitLabel}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#64756A]">Current Internal Use:</span>
                  <span className="font-medium text-[#1E3328] tabular-nums">
                    {(record.currentUseQuantity || 0).toLocaleString()} {unitLabel}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#64756A]">Reserved / Committed:</span>
                  <span className="font-medium text-[#1E3328] tabular-nums">
                    {(record.reservedQuantity || 0).toLocaleString()} {unitLabel}
                  </span>
                </div>
                <div className="flex justify-between pt-2 border-t border-[#E2EAE3]">
                  <span className="font-semibold text-[#146B4A]">Remaining Reported Quantity:</span>
                  <span className="font-bold text-[#146B4A] tabular-nums">
                    {eligibility.remainingQuantity.isEstablished &&
                    eligibility.remainingQuantity.quantity !== null
                      ? `${eligibility.remainingQuantity.quantity.toLocaleString()} ${eligibility.remainingQuantity.unitLabel}`
                      : 'Not Established'}
                  </span>
                </div>
                {!eligibility.remainingQuantity.isEstablished && (
                  <p className="text-[11px] text-amber-800 bg-amber-50 p-2 rounded border border-amber-200">
                    {NOT_ESTABLISHED_QTY_EXPLANATION}
                  </p>
                )}
                {record.isTheoreticalEstimate && (
                  <span className="inline-block bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-semibold px-2 py-0.5 rounded-md mt-1">
                    Theoretical Estimate — Excluded from Buyer Supply
                  </span>
                )}
              </div>

              <div className="p-3.5 rounded-lg bg-[#F7FAF7] border border-[#E2EAE3] space-y-1.5 text-xs">
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#64756A]">
                  Availability, Condition &amp; Storage
                </h4>
                <p>
                  <span className="text-[#64756A]">Availability Window:</span>{' '}
                  <span className="font-medium text-[#1E3328] tabular-nums">
                    {record.availabilityPeriodStart && record.availabilityPeriodEnd
                      ? `${formatSafeDate(record.availabilityPeriodStart)} to ${formatSafeDate(
                          record.availabilityPeriodEnd
                        )}`
                      : record.availabilityPeriodStart
                      ? `From ${formatSafeDate(record.availabilityPeriodStart)}`
                      : record.availabilityPeriodEnd
                      ? `Until ${formatSafeDate(record.availabilityPeriodEnd)}`
                      : 'Unspecified / Flexible'}
                  </span>
                </p>
                <p>
                  <span className="text-[#64756A]">External Availability:</span>{' '}
                  <span className="font-medium text-[#1E3328]">
                    {record.externalAvailability === 'NOT_AVAILABLE'
                      ? 'Internal / Not Externally Available'
                      : 'Reported Available for External Coordination'}
                  </span>
                </p>
                <p>
                  <span className="text-[#64756A]">Current Use Description:</span>{' '}
                  <span className="text-[#1E3328]">{record.currentUse || 'None specified'}</span>
                </p>
                <p>
                  <span className="text-[#64756A]">Material Condition:</span>{' '}
                  <span className="text-[#1E3328]">
                    {record.condition}
                    {record.conditionNote ? ` (${record.conditionNote})` : ''}
                  </span>
                </p>
                <p>
                  <span className="text-[#64756A]">Storage Arrangement:</span>{' '}
                  <span className="text-[#1E3328]">{record.storage}</span>
                </p>
                {record.accessLocationNotes && (
                  <p>
                    <span className="text-[#64756A]">Access Notes:</span>{' '}
                    <span className="text-[#1E3328]">{record.accessLocationNotes}</span>
                  </p>
                )}
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Section 2: Validation Information & Audit Trail (Prompt 7B.2) */}
        <Card>
          <CardHeader className="border-b border-[#E2EAE3] bg-[#F7FAF7] pb-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-base font-semibold text-[#1E3328] flex items-center gap-2">
                  <ShieldCheck size={18} className="text-[#006B45]" />
                  2. Validation Information &amp; Verification History
                </CardTitle>
                <CardDescription className="text-xs text-[#64756A]">
                  Independent verification log showing Validator, Office, Responsibility Confirmation, Method, Evidence, and Date.
                </CardDescription>
              </div>
              {record.validationDate && (
                <span className="text-xs font-medium text-[#64756A] tabular-nums">
                  Last Verified: {formatSafeDateTime(record.validationDate)}
                </span>
              )}
            </div>
          </CardHeader>
          <CardContent className="p-5 space-y-3">
            {recordValidations.length === 0 ? (
              <EmptyState
                icon={<Clock size={20} />}
                title="No Validation Record Yet"
                description="This record has not yet completed formal Coordinator validation."
              />
            ) : (
              recordValidations.map((val) => {
                const validatorUser = profiles.find(
                  (p) => p.id === val.validatorId || p.email === val.validatorId
                );
                const validatorName = validatorUser
                  ? validatorUser.name
                  : val.validatorId === 'user-coord'
                  ? 'Nitronford Beatingo'
                  : val.validatorId === 'user-coord-2'
                  ? 'Maria Clara'
                  : val.validatorId;
                const officeDisplay =
                  val.validatorOffice ||
                  validatorUser?.lguOffice ||
                  validatorUser?.organizationName ||
                  'LGU Biomass Coordinator Office';

                return (
                  <div
                    key={val.id}
                    className="p-4 bg-[#F7FAF7] rounded-xl border border-[#E2EAE3] text-xs space-y-2.5"
                  >
                    <div className="flex flex-wrap justify-between items-center gap-2 pb-2 border-b border-[#E2EAE3]">
                      <div className="flex items-center gap-2">
                        <StatusBadge status={val.decision} />
                        <span className="font-semibold text-[#1E3328]">{val.validationBasis}</span>
                      </div>
                      <span className="text-[#64756A] tabular-nums">
                        Verification Date: {formatSafeDateTime(val.validationDate)}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <span className="text-[#64756A] block">Validator Name</span>
                        <span className="font-semibold text-[#1E3328]">{validatorName}</span>
                      </div>
                      <div>
                        <span className="text-[#64756A] block">Office / Organization</span>
                        <span className="font-medium text-[#1E3328]">{officeDisplay}</span>
                      </div>
                      <div>
                        <span className="text-[#64756A] block">Confirmed Responsibility</span>
                        <span className="font-medium text-[#1E3328]">
                          {val.confirmedResponsibility !== false
                            ? 'Confirmed Source & Category Scope'
                            : 'Not explicitly recorded'}
                        </span>
                      </div>
                    </div>

                    {val.supportingEvidence && (
                      <div>
                        <span className="text-[#64756A] block">Supporting Evidence</span>
                        <span className="font-medium text-[#1E3328]">{val.supportingEvidence}</span>
                      </div>
                    )}

                    {val.validationNotes && (
                      <div>
                        <span className="text-[#64756A] block">Validation Notes</span>
                        <p className="text-[#1E3328] mt-0.5 whitespace-pre-wrap font-medium">
                          {val.validationNotes}
                        </p>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>

        {/* Coordinator Action & Validation Controls */}
        <div className="flex flex-col gap-3">
          {canResubmit && (
            <Card className="border-[#C3DFC8] bg-[#EAF4EC]/40">
              <CardContent className="p-4 flex flex-col sm:flex-row justify-between sm:items-center gap-3">
                <div>
                  <p className="font-semibold text-sm text-[#1E3328]">Submit for Validation</p>
                  <p className="text-xs text-[#64756A]">
                    Send this record to the LGU Biomass Validation Queue for Coordinator review.
                  </p>
                </div>
                <Button
                  size="sm"
                  isLoading={isUpdating}
                  onClick={() =>
                    setPendingStatusAction({
                      recordId: record.id,
                      newStatus: RecordStatus.SUBMITTED,
                      action: SystemAction.SUBMIT,
                      title: 'Submit Record for Validation',
                      description: `Submit record ${record.id} for Coordinator validation? It will enter Pending Validation status.`,
                      confirmLabel: 'Submit for Validation',
                      variant: 'primary',
                    })
                  }
                >
                  Submit for Validation
                </Button>
              </CardContent>
            </Card>
          )}

          {showValidationControls &&
            (isSubmitter ? (
              <AlertBanner variant="error" title="Self-Validation Prohibited">
                You submitted record {record.id}. A different authorized LGU Biomass Coordinator must review and validate your submissions.
              </AlertBanner>
            ) : (
              <ValidationForm
                recordId={record.id}
                currentStatus={record.status}
                onComplete={() => {}}
              />
            ))}

          {canManageRecords && record.status === RecordStatus.VALIDATED && (
            <Card>
              <CardContent className="p-4 flex flex-col sm:flex-row justify-between sm:items-center gap-3">
                <div>
                  <p className="font-semibold text-sm text-[#1E3328]">
                    Data Currency &amp; Availability Governance
                  </p>
                  <p className="text-xs text-[#64756A]">
                    Flag this record as stale if verification has lapsed, or mark unavailable if external supply ended. Material edits automatically trigger revalidation while preserving verification history.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2 shrink-0">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isUpdating}
                    onClick={() =>
                      setPendingStatusAction({
                        recordId: record.id,
                        newStatus: RecordStatus.UNAVAILABLE,
                        action: SystemAction.MARK_UNAVAILABLE,
                        title: 'Mark Record Unavailable',
                        description: `Mark record ${record.id} as Unavailable? It will immediately be removed from Buyer discovery while preserving its history.`,
                        confirmLabel: 'Mark Unavailable',
                        variant: 'danger',
                      })
                    }
                  >
                    Mark Unavailable
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={isUpdating}
                    icon={<RefreshCw size={14} />}
                    className="text-amber-800 border-amber-200 hover:bg-amber-50"
                    onClick={() =>
                      setPendingStatusAction({
                        recordId: record.id,
                        newStatus: RecordStatus.STALE,
                        action: SystemAction.MARK_STALE,
                        title: 'Flag Record as Stale',
                        description: `Flag record ${record.id} as Stale? Stale records are excluded from Buyer listings and trigger revalidation alerts.`,
                        confirmLabel: 'Flag as Stale',
                        variant: 'danger',
                      })
                    }
                  >
                    Flag as Stale
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}
        </div>

        {pendingStatusAction && (
          <ConfirmDialog
            isOpen={Boolean(pendingStatusAction)}
            title={pendingStatusAction.title}
            description={pendingStatusAction.description}
            confirmLabel={pendingStatusAction.confirmLabel}
            variant={pendingStatusAction.variant}
            isLoading={isUpdating}
            onConfirm={executeStatusChange}
            onCancel={() => setPendingStatusAction(null)}
          />
        )}
      </div>
    );
  }

  // Filter records strictly by role
  let visibleRecords = records;

  if (user.role === Role.BUYER) {
    visibleRecords = records.filter((r) => r.status === RecordStatus.VALIDATED);
  }

  // Validation Queue & Status Filters (Prompt 7A)
  if (statusFilter === 'VALIDATION_QUEUE') {
    visibleRecords = visibleRecords.filter(
      (r) => r.status === RecordStatus.SUBMITTED || r.status === RecordStatus.UNDER_REVIEW
    );
  } else if (statusFilter === 'NEEDS_REVALIDATION' || statusFilter === RecordStatus.STALE) {
    visibleRecords = visibleRecords.filter((r) => {
      const ev = recordEvaluations.get(r.id);
      return (
        r.status === RecordStatus.STALE ||
        ev?.recordCurrency === 'Stale' ||
        ev?.recordCurrency === 'Expired' ||
        ev?.recordCurrency === 'Requires Update' ||
        (statusFilter === 'NEEDS_REVALIDATION' && r.status === RecordStatus.RETURNED)
      );
    });
  } else if (statusFilter !== 'ALL') {
    visibleRecords = visibleRecords.filter((r) => r.status === statusFilter);
  }

  if (searchTerm) {
    const term = searchTerm.toLowerCase();
    visibleRecords = visibleRecords.filter((r) => {
      const type =
        referenceData.find((ref) => ref.id === r.biomassTypeId)?.label?.toLowerCase() || '';
      const src = getSource(r.sourceId);
      const sourceName = src?.name?.toLowerCase() || '';
      const loc = src ? getLocation(src.locationId) : getLocation(r.locationId);
      const fullLoc = formatLocationHierarchy(loc).toLowerCase();
      return (
        type.includes(term) ||
        sourceName.includes(term) ||
        fullLoc.includes(term) ||
        r.id.toLowerCase().includes(term)
      );
    });
  }

  const hasActiveFilters = searchTerm.trim().length > 0 || statusFilter !== 'ALL';

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-10">
      <PageHeader
        title={
          isValidationTab && canValidate
            ? 'Biomass Validation & Revalidation Queue'
            : 'Biomass Sources & Records'
        }
        subtitle={
          isValidationTab && canValidate
            ? 'Review submitted records, inspect verification status separately from availability and currency, and document validation decisions.'
            : 'Manage registered biomass sources, reported quantities, and validation lifecycle status.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canRegisterSources && (
              <Button
                variant="outline"
                size="sm"
                icon={<Building2 size={16} />}
                onClick={() => {
                  setEditingSourceId(null);
                  setShowSourcesModal(true);
                }}
              >
                Manage Sources ({sources.length})
              </Button>
            )}
            {canManageRecords && (
              <Button size="sm" icon={<Plus size={16} />} onClick={() => setIsCreating(true)}>
                Add Biomass Record
              </Button>
            )}
          </div>
        }
      />

      <FilterPanel
        title="Queue & Record Filters"
        hasActiveFilters={hasActiveFilters}
        onReset={() => {
          setSearchTerm('');
          setStatusFilter('ALL');
        }}
      >
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
          <div className="md:col-span-7">
            <SearchBar
              value={searchTerm}
              onChange={setSearchTerm}
              placeholder="Search by record ID, biomass type, source name, or location..."
              ariaLabel="Search biomass records"
            />
          </div>
          <div className="md:col-span-5">
            <select
              aria-label="Filter by validation or currency status"
              className="w-full h-10 px-3 border border-[#E2EAE3] rounded-lg text-sm bg-white text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="ALL">All Records</option>
              <option value="VALIDATION_QUEUE">Validation Queue (Pending / Under Review)</option>
              <option value={RecordStatus.SUBMITTED}>Pending Validation</option>
              <option value={RecordStatus.UNDER_REVIEW}>Under Review</option>
              <option value={RecordStatus.VALIDATED}>Validated</option>
              <option value={RecordStatus.RETURNED}>Returned for Correction</option>
              <option value={RecordStatus.REJECTED}>Rejected</option>
              <option value="NEEDS_REVALIDATION">Stale or Requires Revalidation</option>
              <option value={RecordStatus.UNAVAILABLE}>Unavailable</option>
            </select>
          </div>
        </div>
      </FilterPanel>

      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F7FAF7] border-b border-[#E2EAE3] text-[11px] uppercase text-[#64756A] font-semibold tracking-wider">
                  <th className="px-4 py-3.5">Record ID</th>
                  <th className="px-4 py-3.5">Biomass Type</th>
                  <th className="px-4 py-3.5">Source</th>
                  <th className="px-4 py-3.5">Location</th>
                  <th className="px-4 py-3.5">Reported Qty</th>
                  <th className="px-4 py-3.5">Submission Date</th>
                  <th className="px-4 py-3.5">Validation Status</th>
                  <th className="px-4 py-3.5">Availability</th>
                  <th className="px-4 py-3.5">Currency</th>
                  <th className="px-4 py-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2EAE3] text-sm">
                {isLoading && visibleRecords.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="p-6">
                      <LoadingState label="Loading biomass records..." />
                    </td>
                  </tr>
                ) : visibleRecords.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="p-6">
                      <EmptyState
                        icon={<ClipboardList size={22} />}
                        title="No matching records"
                        description="Adjust your search term or status filter to view records."
                      />
                    </td>
                  </tr>
                ) : (
                  visibleRecords.map((record) => {
                    const type = referenceData.find((r) => r.id === record.biomassTypeId)?.label;
                    const source = getSource(record.sourceId);
                    const location = source
                      ? getLocation(source.locationId)
                      : getLocation(record.locationId);
                    const unit = referenceData.find((r) => r.id === record.originalUnit)?.label;
                    const ev =
                      recordEvaluations.get(record.id) ||
                      evaluateRecordEligibility(record, referenceData, source, location);

                    const activeMember = aggregationMembers.find(
                      (m) => m.biomassRecordId === record.id && m.isActive
                    );
                    const group = activeMember
                      ? aggregationGroups.find((g) => g.id === activeMember.groupId)
                      : undefined;

                    const needsCoordinatorReview =
                      canValidate &&
                      (record.status === RecordStatus.SUBMITTED ||
                        record.status === RecordStatus.UNDER_REVIEW);

                    return (
                      <tr
                        key={record.id}
                        className="hover:bg-[#F7FAF7] transition-colors cursor-pointer"
                        onClick={() => setSelectedRecordId(record.id)}
                      >
                        <td className="px-4 py-3.5 font-semibold text-xs text-[#1E3328] tabular-nums whitespace-nowrap">
                          {record.id}
                        </td>
                        <td className="px-4 py-3.5">
                          <p className="font-semibold text-[#1E3328]">{type}</p>
                          {record.biomassForm && (
                            <p className="text-xs text-[#64756A]">{record.biomassForm}</p>
                          )}
                          {record.isTheoreticalEstimate && (
                            <span className="inline-block text-[10px] text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded mt-0.5 font-semibold">
                              Theoretical
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3.5">
                          <p className="font-medium text-[#1E3328]">{source?.name || 'Unknown Source'}</p>
                          {group && (
                            <span className="inline-block mt-0.5 text-[10px] font-semibold text-[#146B4A] bg-[#EAF5EF] border border-[#C3DFC8] px-1.5 py-0.5 rounded truncate max-w-[160px]">
                              Group: {group.name}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-[#64756A]">
                          {location ? (
                            <>
                              <p className="text-[#1E3328] font-medium">
                                {formatShortLocation(location)}
                              </p>
                              <p>{resolveLocationRegion(location)}</p>
                            </>
                          ) : (
                            'Not specified'
                          )}
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <p className="font-semibold text-[#1E3328] tabular-nums">
                            {record.quantity.toLocaleString()} {unit}
                          </p>
                          <p className="text-[11px] text-[#64756A] tabular-nums">
                            Rem:{' '}
                            {ev.remainingQuantity.isEstablished &&
                            ev.remainingQuantity.quantity !== null
                              ? `${ev.remainingQuantity.quantity.toLocaleString()} ${unit}`
                              : 'Not Established'}
                          </p>
                        </td>
                        <td className="px-4 py-3.5 text-xs text-[#64756A] tabular-nums whitespace-nowrap">
                          {formatSafeDate(record.createdAt, 'Not recorded')}
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusBadge status={ev.validationStatus} />
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusBadge status={ev.availabilityStatus} />
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusBadge status={ev.recordCurrency} />
                        </td>
                        <td className="px-4 py-3.5 text-right whitespace-nowrap">
                          <Button
                            variant={needsCoordinatorReview ? 'primary' : 'outline'}
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedRecordId(record.id);
                            }}
                          >
                            {needsCoordinatorReview ? 'Review' : 'View'}
                          </Button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Coordinator Source Management Modal */}
      {showSourcesModal && canRegisterSources && (
        <div className="fixed inset-0 z-50 bg-[#1E3328]/40 backdrop-blur-[1px] flex items-center justify-center p-4">
          <Card className="w-full max-w-2xl shadow-xl bg-white max-h-[85vh] flex flex-col">
            <CardHeader className="border-b border-[#E2EAE3] flex flex-row items-center justify-between pb-3">
              <div>
                <CardTitle className="text-lg">Registered Biomass Sources</CardTitle>
                <CardDescription>
                  View or update farm, mill, and processor profiles managed by Coordinators.
                </CardDescription>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowSourcesModal(false);
                  setEditingSourceId(null);
                }}
                className="p-1.5 rounded-md text-[#64756A] hover:text-[#1E3328] hover:bg-[#F7FAF7] cursor-pointer"
              >
                <X size={18} />
              </button>
            </CardHeader>
            <CardContent className="p-5 overflow-y-auto space-y-4">
              {editingSourceId ? (
                <form
                  onSubmit={handleSaveSourceEdit}
                  className="space-y-4 bg-[#F7FAF7] p-4 rounded-xl border border-[#E2EAE3]"
                >
                  <h4 className="font-semibold text-sm text-[#1E3328]">Edit Source Profile</h4>
                  {sourceSaveError && <AlertBanner variant="error">{sourceSaveError}</AlertBanner>}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-[#1E3328] mb-1">
                        Source Name *
                      </label>
                      <input
                        type="text"
                        className="w-full p-2 border border-[#E2EAE3] rounded-lg text-sm bg-white"
                        value={editSourceName}
                        onChange={(e) => setEditSourceName(e.target.value)}
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#1E3328] mb-1">
                        Source Type *
                      </label>
                      <select
                        className="w-full p-2 border border-[#E2EAE3] rounded-lg text-sm bg-white"
                        value={editSourceType}
                        onChange={(e) => setEditSourceType(e.target.value)}
                      >
                        <option value="Farm">Farm</option>
                        <option value="Rice Mill">Rice Mill</option>
                        <option value="Coconut Processor">Coconut Processor</option>
                        <option value="Wood-based Establishment">Wood-based Establishment</option>
                        <option value="Agricultural Processor">Agricultural Processor</option>
                        <option value="Other">Other</option>
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-[#1E3328] mb-1">
                        Contact Person
                      </label>
                      <input
                        type="text"
                        className="w-full p-2 border border-[#E2EAE3] rounded-lg text-sm bg-white"
                        value={editSourceContact}
                        onChange={(e) => setEditSourceContact(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="pt-2 border-t border-[#E2EAE3]">
                    <LocationSelector value={editSourceLocation} onChange={setEditSourceLocation} />
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setEditingSourceId(null)}
                    >
                      Cancel
                    </Button>
                    <Button type="submit" size="sm" isLoading={isSavingSource}>
                      Save Source
                    </Button>
                  </div>
                </form>
              ) : null}

              <div className="divide-y divide-[#E2EAE3] border border-[#E2EAE3] rounded-xl">
                {sources.map((src) => {
                  const loc = getLocation(src.locationId);
                  return (
                    <div key={src.id} className="p-3.5 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-[#1E3328]">{src.name}</p>
                        <p className="text-xs text-[#64756A]">
                          {src.type} &bull; {formatLocationHierarchy(loc)} &bull; Contact:{' '}
                          {src.contactPerson}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        icon={<Edit3 size={13} />}
                        onClick={() => openEditSource(src.id)}
                      >
                        Edit
                      </Button>
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
};
