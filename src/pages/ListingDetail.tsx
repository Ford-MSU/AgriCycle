import React, { useMemo, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { format } from 'date-fns';
import { ArrowLeft, Info, Lock, MapPin, Send } from 'lucide-react';
import { BiomassRecord, AggregationGroup, RecordStatus } from '../types';
import { useAuth } from '../store/AuthContext';
import { useData } from '../store/DataContext';
import { hasPermission, Permission } from '../utils/rbac';
import { formatLocationHierarchy } from '../utils/philippineLocations';
import {
  evaluateAggregationCompatibility,
  evaluateRecordEligibility,
  NOT_ESTABLISHED_QTY_EXPLANATION,
} from '../utils/biomassRules';
import { PageHeader } from '../components/ui/PageHeader';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { StatusBadge } from '../components/ui/StatusBadge';
import { AlertBanner } from '../components/ui/AlertBanner';
import { EmptyState } from '../components/ui/EmptyState';

const formatSafeDate = (iso?: string, fallback = 'Flexible') => {
  if (!iso) return fallback;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? fallback : format(d, 'MMM d, yyyy');
};

export const ListingDetail: React.FC = () => {
  const { type, id } = useParams<{ type: 'record' | 'group'; id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const {
    referenceData,
    aggregationMembers,
    getRecord,
    getSource,
    getLocation,
    getAggregationGroup,
    getAggregationMembers,
    addInquiry,
  } = useData();

  const [showInquiryForm, setShowInquiryForm] = useState(false);
  const [inquiryQty, setInquiryQty] = useState<number | ''>('');
  const [inquiryUse, setInquiryUse] = useState('');
  const [inquiryPeriod, setInquiryPeriod] = useState('');
  const [inquiryNotes, setInquiryNotes] = useState('');
  const [formError, setFormError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const record: BiomassRecord | undefined = type === 'record' && id ? getRecord(id) : undefined;
  const group: AggregationGroup | undefined = type === 'group' && id ? getAggregationGroup(id) : undefined;

  const activeAggregationMembership = useMemo(() => {
    if (type !== 'record' || !record) return undefined;
    return aggregationMembers.find((m) => m.biomassRecordId === record.id && m.isActive);
  }, [type, record, aggregationMembers]);

  const parentAggregationGroup = useMemo(() => {
    if (!activeAggregationMembership) return undefined;
    const grp = getAggregationGroup(activeAggregationMembership.groupId);
    return grp && grp.status === 'ACTIVE' ? grp : undefined;
  }, [activeAggregationMembership, getAggregationGroup]);

  const recordSource = record ? getSource(record.sourceId) : undefined;
  const recordLocation = recordSource
    ? getLocation(recordSource.locationId)
    : record
    ? getLocation(record.locationId)
    : undefined;

  const recordEvaluation = useMemo(() => {
    if (!record) return null;
    return evaluateRecordEligibility(record, referenceData, recordSource, recordLocation);
  }, [record, referenceData, recordSource, recordLocation]);

  const groupMemberRecords = useMemo(() => {
    if (!group) return [];
    return getAggregationMembers(group.id)
      .filter((m) => m.isActive)
      .map((m) => getRecord(m.biomassRecordId))
      .filter((r): r is BiomassRecord => Boolean(r));
  }, [group, getAggregationMembers, getRecord]);

  const groupCompatibility = useMemo(() => {
    if (!group) return null;
    return evaluateAggregationCompatibility(groupMemberRecords, referenceData);
  }, [group, groupMemberRecords, referenceData]);

  if (!user || !id || !type) return null;

  const canSubmitInquiry = hasPermission(user.role, Permission.SUBMIT_INQUIRY);

  if (!record && !group) {
    return (
      <div className="max-w-4xl mx-auto py-10">
        <EmptyState
          title="Listing Not Found"
          description="This biomass listing is no longer available or has been archived."
          action={
            <Button variant="outline" onClick={() => navigate('/listings')}>
              Back to Biomass Listings
            </Button>
          }
        />
      </div>
    );
  }

  const isEligibleForInquiry =
    type === 'record'
      ? Boolean(recordEvaluation?.isBuyerEligible && !parentAggregationGroup)
      : Boolean(groupCompatibility?.isCompatible && group?.status === 'ACTIVE');

  const handleSubmitInquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (!canSubmitInquiry) {
      setFormError('Unauthorized: Only Buyer accounts may submit biomass inquiries.');
      return;
    }

    if (type === 'record' && parentAggregationGroup) {
      setFormError(
        'This biomass record is consolidated into an active aggregation group and cannot receive independent buyer inquiries.'
      );
      return;
    }

    if (!isEligibleForInquiry) {
      setFormError(
        'Inquiries are disabled because this listing does not currently meet eligibility or quantity compatibility criteria.'
      );
      return;
    }

    if (!inquiryQty || Number.isNaN(Number(inquiryQty)) || Number(inquiryQty) <= 0) {
      setFormError('Please enter a valid positive requested quantity.');
      return;
    }

    const biomassTypeId = type === 'record' ? record!.biomassTypeId : group!.biomassTypeId;
    let requestedUnitId = 'ref-unit-1';
    if (type === 'record' && record) {
      requestedUnitId = record.originalUnit;
    } else if (type === 'group' && groupMemberRecords.length > 0) {
      requestedUnitId = groupMemberRecords[0].originalUnit;
    }

    setIsSubmitting(true);
    try {
      await addInquiry({
        targetType: type === 'record' ? 'RECORD' : 'GROUP',
        targetId: id,
        biomassTypeId,
        requestedQuantity: Number(inquiryQty),
        requestedUnit: requestedUnitId,
        intendedUse: inquiryUse.trim() || undefined,
        preferredAvailabilityPeriod: inquiryPeriod.trim() || undefined,
        additionalRequirements: inquiryNotes.trim() || undefined,
      });
      navigate('/inquiries');
    } catch (err: any) {
      setFormError(err?.message || 'Failed to submit inquiry.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderRecordDetails = () => {
    if (!record || !recordEvaluation) return null;
    const typeLabel = referenceData.find((r) => r.id === record.biomassTypeId)?.label || 'Biomass';
    const unitLabel = referenceData.find((r) => r.id === record.originalUnit)?.label || '';
    const rem = recordEvaluation.remainingQuantity;

    return (
      <div className="space-y-6">
        {/* Source-Reported Information vs System-Calculated Information */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card>
            <CardHeader className="border-b border-[#E2EAE3] pb-4">
              <CardTitle className="text-base">Source-Reported Information</CardTitle>
              <CardDescription>
                Operational attributes reported at the biomass source and checked during verification.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-4 space-y-4 text-sm">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-xs text-[#64756A]">Biomass Type</p>
                  <p className="font-semibold text-[#1E3328] mt-0.5">{typeLabel}</p>
                </div>
                <div>
                  <p className="text-xs text-[#64756A]">Source Label</p>
                  <p className="font-semibold text-[#1E3328] mt-0.5">
                    {recordSource?.name || 'Validated Biomass Source'}
                  </p>
                  <p className="text-xs text-[#64756A]">{recordSource?.type || 'Agricultural Source'}</p>
                </div>
                <div>
                  <p className="text-xs text-[#64756A]">Total Reported Quantity</p>
                  <p className="font-semibold text-[#1E3328] mt-0.5 tabular-nums">
                    {record.quantity.toLocaleString()} {unitLabel}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#64756A]">Current Internal Use</p>
                  <p className="font-medium text-[#1E3328] mt-0.5">
                    {record.currentUse}
                    {record.currentUseQuantity !== undefined && record.currentUseQuantity > 0
                      ? ` (${record.currentUseQuantity.toLocaleString()} ${unitLabel})`
                      : ''}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#64756A]">Reserved / Committed Quantity</p>
                  <p className="font-medium text-[#1E3328] mt-0.5 tabular-nums">
                    {record.reservedQuantity !== undefined
                      ? `${record.reservedQuantity.toLocaleString()} ${unitLabel}`
                      : 'None reported'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#64756A]">Condition &amp; Storage</p>
                  <p className="font-medium text-[#1E3328] mt-0.5">
                    {record.condition} &middot; {record.storage}
                  </p>
                  {record.conditionNote && (
                    <p className="text-xs text-[#64756A] mt-0.5">{record.conditionNote}</p>
                  )}
                </div>
                <div>
                  <p className="text-xs text-[#64756A]">Reported Availability Period</p>
                  <p className="font-medium text-[#1E3328] mt-0.5 tabular-nums">
                    {record.availabilityPeriodStart && record.availabilityPeriodEnd
                      ? `${formatSafeDate(record.availabilityPeriodStart)} – ${formatSafeDate(
                          record.availabilityPeriodEnd
                        )}`
                      : record.availabilityPeriodStart
                      ? `From ${formatSafeDate(record.availabilityPeriodStart)}`
                      : record.availabilityPeriodEnd
                      ? `Until ${formatSafeDate(record.availabilityPeriodEnd)}`
                      : 'Not Specified'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#64756A]">Generalized Location</p>
                  <p className="font-medium text-[#1E3328] mt-0.5 flex items-start gap-1.5">
                    <MapPin size={14} className="text-[#006B45] shrink-0 mt-0.5" />
                    <span>{formatLocationHierarchy(recordLocation)}</span>
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="border-[#C3DFC8]">
            <CardHeader className="border-b border-[#E2EAE3] pb-4">
              <CardTitle className="text-base">System-Calculated &amp; Verification Status</CardTitle>
              <CardDescription>
                Derived from centralized eligibility, unit compatibility, and currency rules.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-4 space-y-4 text-sm">
              <div className="p-4 rounded-xl bg-[#EAF4EC]/60 border border-[#C3DFC8]">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#64756A]">
                  Remaining Reported Quantity
                </p>
                {rem.isEstablished && rem.quantity !== null ? (
                  <p className="text-2xl font-bold text-[#146B4A] mt-1 tabular-nums">
                    {rem.quantity.toLocaleString()}{' '}
                    <span className="text-sm font-semibold text-[#64756A]">{rem.unitLabel}</span>
                  </p>
                ) : (
                  <div className="mt-1 space-y-1">
                    <p className="text-lg font-bold text-[#1E3328]">Not Established</p>
                    <p className="text-xs text-[#64756A]">{NOT_ESTABLISHED_QTY_EXPLANATION}</p>
                  </div>
                )}
                <p className="text-xs text-[#64756A] mt-2">
                  Quantities reflect validated reported information only and do not imply guaranteed physical stock.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="text-xs text-[#64756A] mb-1">Validation Status</p>
                  <StatusBadge status={recordEvaluation.validationStatus} />
                </div>
                <div>
                  <p className="text-xs text-[#64756A] mb-1">Availability Status</p>
                  <StatusBadge status={recordEvaluation.availabilityStatus} />
                </div>
                <div>
                  <p className="text-xs text-[#64756A] mb-1">Record Currency</p>
                  <StatusBadge status={recordEvaluation.recordCurrency} />
                </div>
                <div>
                  <p className="text-xs text-[#64756A] mb-1">Last Verified</p>
                  <p className="font-medium text-[#1E3328] tabular-nums">
                    {formatSafeDate(record.validationDate || record.lastUpdatedDate, 'Not Recorded')}
                  </p>
                </div>
              </div>

              <div className="pt-3 border-t border-[#E2EAE3] text-xs text-[#64756A]">
                <p className="font-semibold text-[#1E3328] mb-0.5">Information Coordination Desk</p>
                <p>
                  Inquiries are reviewed by the LGU Biomass Coordinator before source contact coordination. Private site access notes and source phone numbers are not exposed publicly.
                </p>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  };

  const renderGroupDetails = () => {
    if (!group || !groupCompatibility) return null;
    const typeLabel = referenceData.find((r) => r.id === group.biomassTypeId)?.label || 'Biomass';

    const locationsSet = new Set<string>();
    const conditionsSet = new Set<string>();
    let latestVerified: string | undefined;

    groupMemberRecords.forEach((rec) => {
      const src = getSource(rec.sourceId);
      const loc = src ? getLocation(src.locationId) : getLocation(rec.locationId);
      if (loc) {
        locationsSet.add([loc.barangay, loc.city, loc.province].filter(Boolean).join(', '));
      }
      if (rec.condition) conditionsSet.add(rec.condition);
      const ver = rec.validationDate || rec.lastUpdatedDate;
      if (ver && (!latestVerified || ver > latestVerified)) latestVerified = ver;
    });

    return (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader className="border-b border-[#E2EAE3] pb-4">
            <CardTitle className="text-base">Aggregated Availability Summary</CardTitle>
            <CardDescription>
              Information-level consolidation of compatible validated biomass sources. It does not confirm physical collection or warehousing.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-4 space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-xs text-[#64756A]">Biomass Type</p>
                <p className="font-semibold text-[#1E3328] mt-0.5">{typeLabel}</p>
              </div>
              <div>
                <p className="text-xs text-[#64756A]">Consolidation Label</p>
                <p className="font-semibold text-[#1E3328] mt-0.5">{group.name}</p>
              </div>
              <div>
                <p className="text-xs text-[#64756A]">Member Sources</p>
                <p className="font-medium text-[#1E3328] mt-0.5 tabular-nums">
                  {groupMemberRecords.length} Validated Sources
                </p>
              </div>
              <div>
                <p className="text-xs text-[#64756A]">Conditions Reported</p>
                <p className="font-medium text-[#1E3328] mt-0.5">
                  {conditionsSet.size > 0 ? Array.from(conditionsSet).join(', ') : 'Not specified'}
                </p>
              </div>
              <div className="col-span-2">
                <p className="text-xs text-[#64756A]">Generalized Coverage Areas</p>
                <p className="font-medium text-[#1E3328] mt-0.5">
                  {locationsSet.size > 0
                    ? Array.from(locationsSet).join(' · ')
                    : 'Multiple Validated Locations'}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="border-[#C3DFC8]">
          <CardHeader className="border-b border-[#E2EAE3] pb-4">
            <CardTitle className="text-base">Calculated Group Availability</CardTitle>
            <CardDescription>
              Total remaining quantity is calculated only when all active members share compatible units and current eligibility.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-4 space-y-4 text-sm">
            <div className="p-4 rounded-xl bg-[#EAF4EC]/60 border border-[#C3DFC8]">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#64756A]">
                Consolidated Remaining Quantity
              </p>
              {groupCompatibility.isCompatible &&
              groupCompatibility.totalRemainingQuantity !== null ? (
                <p className="text-2xl font-bold text-[#146B4A] mt-1 tabular-nums">
                  {groupCompatibility.totalRemainingQuantity.toLocaleString()}{' '}
                  <span className="text-sm font-semibold text-[#64756A]">
                    {groupCompatibility.canonicalUnitLabel}
                  </span>
                </p>
              ) : (
                <div className="mt-1 space-y-1">
                  <p className="text-lg font-bold text-[#1E3328]">Not Established</p>
                  <p className="text-xs text-[#64756A]">{NOT_ESTABLISHED_QTY_EXPLANATION}</p>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <p className="text-xs text-[#64756A] mb-1">Group Status</p>
                <StatusBadge status={group.status} />
              </div>
              <div>
                <p className="text-xs text-[#64756A] mb-1">Last Verified</p>
                <p className="font-medium text-[#1E3328] tabular-nums">
                  {formatSafeDate(latestVerified || group.updatedAt, 'Not Recorded')}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  };

  return (
    <div className="max-w-5xl mx-auto pb-10 space-y-6">
      <div className="flex items-center gap-3">
        <Button variant="outline" size="sm" onClick={() => navigate(-1)} icon={<ArrowLeft size={15} />}>
          Back
        </Button>
      </div>

      <PageHeader
        title={type === 'group' ? 'Aggregated Listing Details' : 'Biomass Listing Details'}
        subtitle="Review source-reported information and calculated availability prior to submitting a non-binding inquiry."
      />

      {(recordEvaluation?.recordCurrency === 'Stale' ||
        recordEvaluation?.recordCurrency === 'Expired' ||
        group?.status === 'STALE') && (
        <AlertBanner variant="warning" title="Record Requires Revalidation">
          Availability should be revalidated before relying on this information. The underlying record is marked stale or past its availability window.
        </AlertBanner>
      )}

      {parentAggregationGroup && (
        <AlertBanner
          variant="warning"
          title={`Consolidated into Aggregation Group: ${parentAggregationGroup.name}`}
          action={
            <Button
              size="sm"
              variant="outline"
              onClick={() => navigate(`/listings/group/${parentAggregationGroup.id}`)}
            >
              View Group Listing
            </Button>
          }
        >
          <span className="inline-flex items-center gap-1.5">
            <Lock size={13} className="shrink-0" />
            This biomass record is included in an active aggregation group and cannot receive independent buyer inquiries.
          </span>
        </AlertBanner>
      )}

      {type === 'record' ? renderRecordDetails() : renderGroupDetails()}

      {canSubmitInquiry && !parentAggregationGroup && (
        <>
          {!isEligibleForInquiry ? (
            <AlertBanner variant="info" title="Inquiries Currently Closed for This Listing">
              {type === 'record'
                ? recordEvaluation?.ineligibilityReasons[0] ||
                  'This record does not currently meet buyer inquiry eligibility criteria.'
                : groupCompatibility?.reasons[0] ||
                  'This aggregated group is not currently eligible for buyer inquiries.'}
            </AlertBanner>
          ) : !showInquiryForm ? (
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-white border border-[#E2EAE3] rounded-xl p-5">
              <div className="flex items-start gap-2.5 text-xs text-[#64756A]">
                <Info size={16} className="text-[#006B45] shrink-0 mt-0.5" />
                <p>
                  Submitting an inquiry does not reserve or deduct biomass quantities. It is a non-binding request for further information and coordination.
                </p>
              </div>
              <Button
                onClick={() => setShowInquiryForm(true)}
                icon={<Send size={15} />}
                className="shrink-0"
              >
                Submit Inquiry
              </Button>
            </div>
          ) : (
            <Card className="border-[#C3DFC8]">
              <CardHeader className="bg-[#EAF4EC]/50 border-b border-[#E2EAE3]">
                <CardTitle className="text-base">Submit Non-Binding Inquiry</CardTitle>
                <CardDescription>
                  Request further information and coordination through the LGU Biomass Coordinator.
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-5">
                <form onSubmit={handleSubmitInquiry} className="space-y-4">
                  {formError && (
                    <AlertBanner variant="error">{formError}</AlertBanner>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-[#1E3328] mb-1">
                        Requested Quantity *
                      </label>
                      <input
                        type="number"
                        min="1"
                        step="any"
                        required
                        className="w-full h-10 px-3 border border-[#E2EAE3] rounded-lg text-sm text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                        value={inquiryQty}
                        onChange={(e) => setInquiryQty(e.target.value ? Number(e.target.value) : '')}
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-[#1E3328] mb-1">
                        Intended Use (Optional)
                      </label>
                      <input
                        type="text"
                        className="w-full h-10 px-3 border border-[#E2EAE3] rounded-lg text-sm text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                        placeholder="e.g. Organic Fertilizer, Biomass Fuel, Biochar"
                        value={inquiryUse}
                        onChange={(e) => setInquiryUse(e.target.value)}
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-sm font-medium text-[#1E3328] mb-1">
                        Preferred Availability Period / Timeline Notes (Optional)
                      </label>
                      <input
                        type="text"
                        className="w-full h-10 px-3 border border-[#E2EAE3] rounded-lg text-sm text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                        placeholder="e.g. Interested during Q4 2026 availability window"
                        value={inquiryPeriod}
                        onChange={(e) => setInquiryPeriod(e.target.value)}
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-sm font-medium text-[#1E3328] mb-1">
                        Additional Information / Notes
                      </label>
                      <textarea
                        className="w-full p-3 border border-[#E2EAE3] rounded-lg text-sm text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45] h-24"
                        placeholder="Specify feedstock requirements or questions for the LGU Biomass Coordinator..."
                        value={inquiryNotes}
                        onChange={(e) => setInquiryNotes(e.target.value)}
                      />
                    </div>
                  </div>

                  <AlertBanner variant="warning" title="Non-Binding Inquiry Notice">
                    Submitting an inquiry does not reserve or deduct biomass quantities. It is a non-binding request for further information and coordination.
                  </AlertBanner>

                  <div className="flex justify-end gap-3 pt-4 border-t border-[#E2EAE3]">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setShowInquiryForm(false)}
                    >
                      Cancel
                    </Button>
                    <Button type="submit" icon={<Send size={15} />} isLoading={isSubmitting}>
                      Submit Inquiry
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
};
