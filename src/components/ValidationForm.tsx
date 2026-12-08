import React, { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from './ui/Card';
import { Button } from './ui/Button';
import { StatusBadge } from './ui/StatusBadge';
import { AlertBanner } from './ui/AlertBanner';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { RecordStatus, SystemAction } from '../types';
import { useAuth } from '../store/AuthContext';
import { useData } from '../store/DataContext';
import { canValidateRecords, hasPermission, Permission } from '../utils/rbac';
import {
  CheckCircle,
  XCircle,
  RotateCcw,
  Clock,
  MapPin,
  ShieldAlert,
  ShieldCheck,
  FileCheck2,
} from 'lucide-react';
import {
  PSGCValidationResult,
  resolveLocationRegion,
  verifyLocationHierarchyAgainstPSGC,
} from '../utils/philippineLocations';

interface ValidationFormProps {
  recordId: string;
  currentStatus: RecordStatus;
  onComplete: () => void;
}

const VALIDATION_METHODS = [
  {
    value: 'Source Declaration Review',
    label: 'Source Declaration Review (submitted statement / contact confirmation)',
  },
  {
    value: 'Document Review',
    label: 'Document Review (farm/mill log, permit, or supporting records)',
  },
  {
    value: 'Completed Field Inspection',
    label: 'Completed Field Inspection (documented on-site visit)',
  },
  {
    value: 'Other Defined Verification Method',
    label: 'Other Defined Verification Method (specify in evidence & notes)',
  },
];

export const ValidationForm: React.FC<ValidationFormProps> = ({
  recordId,
  currentStatus,
  onComplete,
}) => {
  const { user } = useAuth();
  const { addValidation, updateRecord, getRecord, getSource, getLocation } = useData();

  const [validationMethod, setValidationMethod] = useState('Source Declaration Review');
  const [supportingEvidence, setSupportingEvidence] = useState('');
  const [confirmedResponsibility, setConfirmedResponsibility] = useState(false);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [psgcCheck, setPsgcCheck] = useState<PSGCValidationResult | null>(null);

  // Confirmation modal state
  const [pendingAction, setPendingAction] = useState<
    | { type: 'UNDER_REVIEW' }
    | { type: 'DECISION'; decision: RecordStatus }
    | null
  >(null);

  const record = getRecord(recordId);
  const source = record ? getSource(record.sourceId) : undefined;
  const location = source
    ? getLocation(source.locationId)
    : record
    ? getLocation(record.locationId)
    : undefined;

  useEffect(() => {
    let active = true;
    verifyLocationHierarchyAgainstPSGC(location).then((res) => {
      if (active) setPsgcCheck(res);
    });
    return () => {
      active = false;
    };
  }, [location]);

  if (!user || !hasPermission(user.role, Permission.VALIDATE_BIOMASS_RECORD)) {
    return null;
  }

  const validatorAuthorized = canValidateRecords(user);
  const validatorOffice =
    user.lguOffice || user.organizationName || 'Municipal / City LGU Agriculture Office';

  const requestDecision = (decision: RecordStatus) => {
    setError('');

    if (!validatorAuthorized) {
      setError(
        'Your Coordinator account does not hold explicit validation authority. Contact an authorized validating Coordinator.'
      );
      return;
    }

    if (decision === RecordStatus.VALIDATED) {
      if (!confirmedResponsibility) {
        setError(
          'You must confirm responsibility for reviewing this source and biomass category before validating.'
        );
        return;
      }
      if (!validationMethod) {
        setError('A validation method must be selected.');
        return;
      }
      if (!supportingEvidence.trim()) {
        setError(
          validationMethod === 'Completed Field Inspection'
            ? 'Field inspection documentation (inspector name, inspection date, and site observation) is required before claiming a completed field inspection.'
            : 'Supporting verification evidence or review reference is required before validating a record.'
        );
        return;
      }
    }

    if (
      (decision === RecordStatus.RETURNED || decision === RecordStatus.REJECTED) &&
      !notes.trim()
    ) {
      setError(
        `A clear explanatory note is mandatory when ${
          decision === RecordStatus.RETURNED ? 'returning a record for correction' : 'rejecting a record'
        }.`
      );
      return;
    }

    setPendingAction({ type: 'DECISION', decision });
  };

  const executePendingAction = async () => {
    if (!pendingAction) return;
    setError('');
    setIsSubmitting(true);

    try {
      if (pendingAction.type === 'UNDER_REVIEW') {
        await updateRecord(recordId, { status: RecordStatus.UNDER_REVIEW }, SystemAction.REVIEW);
      } else {
        const { decision } = pendingAction;
        await addValidation(
          recordId,
          decision,
          validationMethod,
          notes.trim() ||
            (decision === RecordStatus.VALIDATED
              ? `Validated via ${validationMethod} by ${user.name} (${validatorOffice}).`
              : 'Not specified'),
          {
            validatorOffice,
            confirmedResponsibility,
            supportingEvidence: supportingEvidence.trim() || undefined,
          }
        );
      }
      setPendingAction(null);
      onComplete();
    } catch (err: any) {
      setError(err?.message || 'Failed to save validation action.');
      setPendingAction(null);
    } finally {
      setIsSubmitting(false);
    }
  };

  const confirmDialogConfig = (() => {
    if (!pendingAction) return null;
    if (pendingAction.type === 'UNDER_REVIEW') {
      return {
        title: 'Mark Record as Under Review',
        description: `Move record ${recordId} into active Coordinator evaluation? The record will remain unlisted to Buyers until explicitly validated.`,
        confirmLabel: 'Mark Under Review',
        variant: 'primary' as const,
      };
    }
    if (pendingAction.decision === RecordStatus.VALIDATED) {
      return {
        title: 'Confirm Manual Record Validation',
        description: `Validate record ${recordId} using "${validationMethod}"? This confirms documentary/administrative review and updates its Validation Status to Validated.`,
        confirmLabel: 'Confirm Validate Record',
        variant: 'primary' as const,
      };
    }
    if (pendingAction.decision === RecordStatus.RETURNED) {
      return {
        title: 'Return Record for Correction',
        description: `Return record ${recordId} for source or quantity correction? It will remain excluded from Buyer listings until corrected and re-submitted.`,
        confirmLabel: 'Confirm Return',
        variant: 'danger' as const,
      };
    }
    return {
      title: 'Reject Biomass Record',
      description: `Reject record ${recordId}? Rejected records are permanently excluded from Buyer listings and availability summaries.`,
      confirmLabel: 'Confirm Reject Record',
      variant: 'danger' as const,
    };
  })();

  return (
    <Card className="border-[#C3DFC8] bg-white">
      <CardHeader className="bg-[#EAF4EC]/50 border-b border-[#E2EAE3] pb-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base font-semibold text-[#1E3328] flex items-center gap-2">
            <ShieldCheck size={18} className="text-[#006B45]" />
            LGU Biomass Coordinator Validation Action
          </CardTitle>
          <StatusBadge status={currentStatus} />
        </div>
        <CardDescription className="text-xs text-[#64756A]">
          Manual administrative verification only. Do not mark Completed Field Inspection unless an on-site visit was documented. Source declarations and field inspections must remain distinct.
        </CardDescription>
      </CardHeader>

      <CardContent className="pt-4 space-y-4">
        {!validatorAuthorized && (
          <AlertBanner variant="error" title="Validation Authority Not Assigned">
            Your Coordinator profile does not hold explicit validation authority. You can inspect this record, but final validation decisions are restricted.
          </AlertBanner>
        )}

        {error && <AlertBanner variant="error">{error}</AlertBanner>}

        {/* Validator Identity Summary */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl border border-[#E2EAE3] bg-[#F7FAF7] text-xs">
          <div>
            <span className="text-[#64756A] block">Validating Coordinator</span>
            <span className="font-semibold text-[#1E3328] mt-0.5 block">{user.name}</span>
          </div>
          <div>
            <span className="text-[#64756A] block">Office / Organization</span>
            <span className="font-semibold text-[#1E3328] mt-0.5 block">{validatorOffice}</span>
          </div>
        </div>

        {/* Location Verification Check */}
        <div className="p-3.5 rounded-xl border border-[#E2EAE3] bg-[#F7FAF7] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1E3328]">
              <MapPin size={14} className="text-[#006B45]" />
              <span>Submitted Location Verification (PSGC)</span>
            </div>
            {psgcCheck && (
              <span
                className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${
                  psgcCheck.status === 'VERIFIED'
                    ? 'bg-[#EAF5EF] text-[#146B4A] border-[#C3DFC8]'
                    : 'bg-amber-50 text-amber-800 border-amber-200'
                }`}
              >
                {psgcCheck.status === 'VERIFIED'
                  ? 'PSGC Hierarchy Match'
                  : psgcCheck.status === 'INCOMPLETE'
                  ? 'Incomplete Location'
                  : 'Needs Location Verification'}
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="bg-white p-2 rounded-md border border-[#E2EAE3]">
              <span className="text-[11px] text-[#64756A] block">Region</span>
              <span className="font-semibold text-[#1E3328]">
                {resolveLocationRegion(location) || 'Missing'}
              </span>
            </div>
            <div className="bg-white p-2 rounded-md border border-[#E2EAE3]">
              <span className="text-[11px] text-[#64756A] block">Province</span>
              <span className="font-semibold text-[#1E3328]">{location?.province || 'Missing'}</span>
            </div>
            <div className="bg-white p-2 rounded-md border border-[#E2EAE3]">
              <span className="text-[11px] text-[#64756A] block">City / Municipality</span>
              <span className="font-semibold text-[#1E3328]">{location?.city || 'Missing'}</span>
            </div>
            <div className="bg-white p-2 rounded-md border border-[#E2EAE3]">
              <span className="text-[11px] text-[#64756A] block">Barangay</span>
              <span className="font-semibold text-[#1E3328]">{location?.barangay || 'Missing'}</span>
            </div>
          </div>

          {psgcCheck && (
            <div
              className={`text-[11px] flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1 ${
                psgcCheck.status === 'VERIFIED' ? 'text-[#146B4A]' : 'text-amber-800'
              }`}
            >
              <span className="flex items-center gap-1.5">
                {psgcCheck.status !== 'VERIFIED' && <ShieldAlert size={13} className="shrink-0" />}
                {psgcCheck.message}
              </span>
              {psgcCheck.status !== 'VERIFIED' && (
                <button
                  type="button"
                  onClick={() =>
                    setNotes((prev) =>
                      prev.trim()
                        ? `${prev.trim()}\nLocation issue: ${psgcCheck.message}`
                        : `Location verification issue: ${psgcCheck.message}`
                    )
                  }
                  className="text-[11px] font-semibold underline text-amber-900 hover:text-amber-700 shrink-0 text-left cursor-pointer"
                >
                  Insert location issue into notes
                </button>
              )}
            </div>
          )}
        </div>

        {/* Step 1: Mark Under Review if Submitted */}
        {currentStatus === RecordStatus.SUBMITTED && (
          <div className="p-3.5 bg-sky-50 border border-sky-200 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-sky-900">
              <p className="font-semibold">Begin Review</p>
              <p className="text-sky-800 mt-0.5">
                Mark this submission as Under Review to signal active Coordinator evaluation.
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="bg-white border-sky-300 text-sky-800 hover:bg-sky-100 shrink-0"
              icon={<Clock size={14} />}
              disabled={!validatorAuthorized || isSubmitting}
              onClick={() => setPendingAction({ type: 'UNDER_REVIEW' })}
            >
              Mark Under Review
            </Button>
          </div>
        )}

        {/* Evaluation Controls */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-[#1E3328]">
              Validation Method <span className="text-red-600">*</span>
            </label>
            <select
              className="w-full h-10 px-3 border border-[#E2EAE3] rounded-lg text-sm bg-white text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
              value={validationMethod}
              onChange={(e) => setValidationMethod(e.target.value)}
            >
              {VALIDATION_METHODS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
            <p className="text-xs text-[#64756A]">
              Clearly distinguish source declarations from document reviews or completed field inspections.
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-[#1E3328]">
              Supporting Evidence / Verification Reference{' '}
              <span className="text-xs font-normal text-[#64756A]">(Required to validate)</span>
            </label>
            <input
              type="text"
              className="w-full h-10 px-3 border border-[#E2EAE3] rounded-lg text-sm bg-white text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
              placeholder={
                validationMethod === 'Completed Field Inspection'
                  ? 'e.g. Site visit log #2026-14, verified stockpiles on Dec 8'
                  : 'e.g. Signed source declaration form / Barangay clearance ref'
              }
              value={supportingEvidence}
              onChange={(e) => setSupportingEvidence(e.target.value)}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="block text-sm font-medium text-[#1E3328]">
            Validation Notes / Correction Reason
          </label>
          <textarea
            className="w-full p-3 border border-[#E2EAE3] rounded-lg text-sm bg-white text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
            rows={3}
            placeholder="Document verification findings, inconsistencies, or mandatory correction instructions when returning/rejecting..."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        {/* Confirmed Responsibility */}
        <label className="flex items-start gap-2.5 p-3 rounded-lg border border-[#E2EAE3] bg-[#F7FAF7] cursor-pointer">
          <input
            type="checkbox"
            checked={confirmedResponsibility}
            onChange={(e) => setConfirmedResponsibility(e.target.checked)}
            className="mt-0.5 rounded border-[#C3DFC8] text-[#006B45] focus:ring-[#006B45]"
          />
          <div className="text-xs text-[#1E3328]">
            <span className="font-semibold flex items-center gap-1">
              <FileCheck2 size={13} className="text-[#006B45]" />
              Confirm Source &amp; Category Responsibility (Required for Validation)
            </span>
            <span className="text-[#64756A] block mt-0.5">
              I confirm that this record falls within my authorized LGU Coordinator scope and that the recorded verification method and evidence accurately reflect the review performed.
            </span>
          </div>
        </label>

        {/* Action Buttons */}
        <div className="flex flex-wrap gap-2.5 justify-end pt-3 border-t border-[#E2EAE3]">
          <Button
            type="button"
            variant="danger"
            size="sm"
            icon={<XCircle size={15} />}
            disabled={!validatorAuthorized || isSubmitting}
            onClick={() => requestDecision(RecordStatus.REJECTED)}
          >
            Reject Record
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="text-orange-800 border-orange-200 hover:bg-orange-50"
            icon={<RotateCcw size={15} />}
            disabled={!validatorAuthorized || isSubmitting}
            onClick={() => requestDecision(RecordStatus.RETURNED)}
          >
            Return for Correction
          </Button>
          <Button
            type="button"
            size="sm"
            icon={<CheckCircle size={15} />}
            disabled={!validatorAuthorized || isSubmitting}
            isLoading={isSubmitting}
            onClick={() => requestDecision(RecordStatus.VALIDATED)}
          >
            Validate Record
          </Button>
        </div>
      </CardContent>

      {confirmDialogConfig && (
        <ConfirmDialog
          isOpen={Boolean(pendingAction)}
          title={confirmDialogConfig.title}
          description={confirmDialogConfig.description}
          confirmLabel={confirmDialogConfig.confirmLabel}
          variant={confirmDialogConfig.variant}
          isLoading={isSubmitting}
          onConfirm={executePendingAction}
          onCancel={() => setPendingAction(null)}
        />
      )}
    </Card>
  );
};
