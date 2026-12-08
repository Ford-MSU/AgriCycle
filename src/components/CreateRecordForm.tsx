import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Lock,
  MapPin,
  Search,
  UserCheck,
} from 'lucide-react';
import { BiomassRecord, RecordStatus } from '../types';
import { useAuth } from '../store/AuthContext';
import { useData } from '../store/DataContext';
import { hasPermission, Permission } from '../utils/rbac';
import {
  calculateRemainingReportedQuantity,
  NOT_ESTABLISHED_QTY_EXPLANATION,
} from '../utils/biomassRules';
import { LocationSelector } from './LocationSelector';
import {
  PhilippineHierarchySelection,
  formatLocationHierarchy,
  isLocationHierarchyComplete,
  normalizeLocationPart,
  normalizeRegionName,
  resolveLocationRegion,
} from '../utils/philippineLocations';
import { PageHeader } from './ui/PageHeader';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/Card';
import { Button } from './ui/Button';
import { FormField } from './ui/FormField';
import { AlertBanner } from './ui/AlertBanner';
import { StatusBadge } from './ui/StatusBadge';

interface CreateRecordFormProps {
  initialRecord?: BiomassRecord;
  onCancel: () => void;
  onSuccess: (recordId: string) => void;
}

const STEPS = [
  { id: 1, title: 'Source Information', subtitle: 'Select or register source' },
  { id: 2, title: 'Biomass Information', subtitle: 'Type, quantity & condition' },
  { id: 3, title: 'Utilization & Availability', subtitle: 'Usage & availability dates' },
  { id: 4, title: 'Review & Submit', subtitle: 'Verify & submit for review' },
] as const;

export const CreateRecordForm: React.FC<CreateRecordFormProps> = ({
  initialRecord,
  onCancel,
  onSuccess,
}) => {
  const { user } = useAuth();
  const {
    sources,
    referenceData,
    getSource,
    getLocation,
    addLocation,
    addSource,
    addRecord,
    updateRecord,
  } = useData();

  const isEditing = Boolean(initialRecord);
  const [currentStep, setCurrentStep] = useState<number>(1);
  const [submittedRecordId, setSubmittedRecordId] = useState<string | null>(null);

  // Step 1: Source & Identity Separation
  const initialSource = initialRecord ? getSource(initialRecord.sourceId) : undefined;
  const initialLocation = initialSource
    ? getLocation(initialSource.locationId)
    : initialRecord
    ? getLocation(initialRecord.locationId)
    : undefined;

  const [isCreatingSource, setIsCreatingSource] = useState(false);
  const [sourceSearch, setSourceSearch] = useState('');
  const [sourceId, setSourceId] = useState(initialRecord?.sourceId || '');
  const [sourceType, setSourceType] = useState(initialSource?.type || 'Farm');
  const [newSourceName, setNewSourceName] = useState('');
  const [newSourceContact, setNewSourceContact] = useState('');
  const [locationSelection, setLocationSelection] = useState<PhilippineHierarchySelection>({
    region: initialLocation ? resolveLocationRegion(initialLocation) : '',
    province: initialLocation?.province || '',
    city: initialLocation?.city || '',
    barangay: initialLocation?.barangay || '',
  });
  const [addressDetails, setAddressDetails] = useState('');
  const [newLat, setNewLat] = useState('');
  const [newLng, setNewLng] = useState('');
  const [accessLocationNotes, setAccessLocationNotes] = useState(
    initialRecord?.accessLocationNotes || ''
  );
  const [contributorName, setContributorName] = useState(
    initialRecord?.contributorName || initialSource?.contactPerson || ''
  );

  // Step 2: Biomass Information
  const [biomassTypeId, setBiomassTypeId] = useState(initialRecord?.biomassTypeId || '');
  const [biomassForm, setBiomassForm] = useState(
    initialRecord?.biomassForm || 'Raw / Unprocessed'
  );
  const [quantity, setQuantity] = useState(initialRecord ? String(initialRecord.quantity) : '');
  const [originalUnit, setOriginalUnit] = useState(initialRecord?.originalUnit || 'ref-unit-1');
  const [reportingBasis, setReportingBasis] = useState(
    initialRecord?.reportingBasis || 'Single Harvest / Batch Report'
  );
  const [referencePeriod, setReferencePeriod] = useState(initialRecord?.referencePeriod || '');
  const [condition, setCondition] = useState(initialRecord?.condition || 'Dry');
  const [storage, setStorage] = useState(
    initialRecord?.storage || 'Covered Shed (Source Site)'
  );
  const [conditionNote, setConditionNote] = useState(initialRecord?.conditionNote || '');

  // Step 3: Utilization & Availability
  const [currentUseQuantity, setCurrentUseQuantity] = useState(
    initialRecord?.currentUseQuantity !== undefined ? String(initialRecord.currentUseQuantity) : '0'
  );
  const [currentUseDescription, setCurrentUseDescription] = useState(
    initialRecord?.currentUse || 'Available / not currently used'
  );
  const [reservedQuantity, setReservedQuantity] = useState(
    initialRecord?.reservedQuantity !== undefined ? String(initialRecord.reservedQuantity) : '0'
  );
  const [sourceReportedRemaining, setSourceReportedRemaining] = useState(
    initialRecord?.sourceReportedRemainingQuantity !== undefined
      ? String(initialRecord.sourceReportedRemainingQuantity)
      : ''
  );
  const [externalAvailability, setExternalAvailability] = useState<
    'AVAILABLE_TO_OTHERS' | 'NOT_AVAILABLE'
  >(initialRecord?.externalAvailability || 'AVAILABLE_TO_OTHERS');
  const [availabilityPeriodStart, setAvailabilityPeriodStart] = useState(
    initialRecord?.availabilityPeriodStart ? initialRecord.availabilityPeriodStart.slice(0, 10) : ''
  );
  const [availabilityPeriodEnd, setAvailabilityPeriodEnd] = useState(
    initialRecord?.availabilityPeriodEnd ? initialRecord.availabilityPeriodEnd.slice(0, 10) : ''
  );
  const [availabilityNotes, setAvailabilityNotes] = useState(
    initialRecord?.availabilityNotes || ''
  );

  // Step 4: Supporting Info
  const [supportingEvidence, setSupportingEvidence] = useState(
    initialRecord?.supportingEvidence || ''
  );

  const [stepError, setStepError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const filteredSources = useMemo(() => {
    const q = sourceSearch.trim().toLowerCase();
    if (!q) return sources;
    return sources.filter((s) => {
      const loc = formatLocationHierarchy(getLocation(s.locationId)).toLowerCase();
      return (
        s.name.toLowerCase().includes(q) ||
        s.type.toLowerCase().includes(q) ||
        loc.includes(q)
      );
    });
  }, [sources, sourceSearch, getLocation]);

  const selectedExistingSource = useMemo(
    () => (!isCreatingSource && sourceId ? getSource(sourceId) : undefined),
    [isCreatingSource, sourceId, getSource]
  );

  const selectedExistingLocation = useMemo(
    () => (selectedExistingSource ? getLocation(selectedExistingSource.locationId) : undefined),
    [selectedExistingSource, getLocation]
  );

  if (!user || !hasPermission(user.role, Permission.MANAGE_BIOMASS_RECORDS)) {
    return (
      <div className="max-w-2xl mx-auto py-12">
        <Card className="border-red-200 bg-red-50/40">
          <CardContent className="p-6 text-center space-y-3">
            <Lock size={32} className="mx-auto text-red-600" />
            <h3 className="text-lg font-bold text-[#1E3328]">Access Denied</h3>
            <p className="text-sm text-[#64756A]">
              Only an authorized LGU Biomass Coordinator may register sources or create and edit biomass records.
            </p>
            <Button variant="outline" onClick={onCancel}>
              Back
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const numQuantity = Number(quantity);
  const numCurrentUse = currentUseQuantity.trim() === '' ? 0 : Number(currentUseQuantity);
  const numReserved = reservedQuantity.trim() === '' ? 0 : Number(reservedQuantity);

  const previewCalculation = calculateRemainingReportedQuantity(
    {
      id: 'preview',
      biomassTypeId,
      quantity: Number.isFinite(numQuantity) ? numQuantity : 0,
      originalUnit,
      sourceId: sourceId || 'preview',
      locationId: 'preview',
      status: RecordStatus.SUBMITTED,
      externalAvailability,
      currentUse: currentUseDescription,
      currentUseQuantity: Number.isFinite(numCurrentUse) ? numCurrentUse : -1,
      reservedQuantity: Number.isFinite(numReserved) ? numReserved : -1,
      condition,
      storage,
      accessLocationNotes,
      submitterId: user.id,
      createdAt: new Date().toISOString(),
      lastUpdatedDate: new Date().toISOString(),
    },
    referenceData
  );

  const unitLabel = referenceData.find((r) => r.id === originalUnit)?.label || 'Not specified';
  const biomassTypeLabel =
    referenceData.find((r) => r.id === biomassTypeId)?.label || 'Not selected';

  const getSourceNameLabel = (type: string) => {
    switch (type) {
      case 'Farm':
        return 'Farm Name';
      case 'Rice Mill':
        return 'Rice Mill Name';
      case 'Coconut Processor':
        return 'Coconut Processing Facility Name';
      case 'Wood-based Establishment':
        return 'Wood-Based Establishment Name';
      case 'Agricultural Processor':
        return 'Agricultural Processing Facility Name';
      default:
        return 'Biomass Source Name';
    }
  };

  const handleSourceSelect = (selectedId: string) => {
    setSourceId(selectedId);
    const src = getSource(selectedId);
    if (src) {
      setSourceType(src.type);
      if (!contributorName.trim() && src.contactPerson) {
        setContributorName(src.contactPerson);
      }
      const loc = getLocation(src.locationId);
      if (loc) {
        setLocationSelection({
          region: resolveLocationRegion(loc),
          province: loc.province || '',
          city: loc.city || '',
          barangay: loc.barangay || '',
        });
      }
    }
  };

  const validateStep = (step: number): string => {
    if (step === 1) {
      if (!isCreatingSource) {
        if (!sourceId) {
          return 'Please select an existing registered biomass source or choose Register New Source.';
        }
      } else {
        if (!newSourceName.trim()) {
          return 'Please enter the Biomass Source name.';
        }
        if (!isLocationHierarchyComplete(locationSelection)) {
          return 'Please select the complete administrative location (Region, Province, City/Municipality, and Barangay).';
        }
        if (newLat.trim() || newLng.trim()) {
          const latNum = Number(newLat);
          const lngNum = Number(newLng);
          if (
            !newLat.trim() ||
            !newLng.trim() ||
            Number.isNaN(latNum) ||
            Number.isNaN(lngNum) ||
            latNum < -90 ||
            latNum > 90 ||
            lngNum < -180 ||
            lngNum > 180
          ) {
            return 'Enter both valid Latitude (-90 to 90) and Longitude (-180 to 180), or leave both blank.';
          }
        }
      }
      return '';
    }

    if (step === 2) {
      if (!biomassTypeId) {
        return 'Please select a Biomass Category.';
      }
      if (!quantity.trim() || Number.isNaN(numQuantity) || numQuantity <= 0) {
        return 'Total Reported Quantity must be a positive number.';
      }
      if (!originalUnit) {
        return 'Please select a Unit of Measurement.';
      }
      return '';
    }

    if (step === 3) {
      if (Number.isNaN(numCurrentUse) || numCurrentUse < 0) {
        return 'Quantity Currently Used cannot be negative.';
      }
      if (Number.isNaN(numReserved) || numReserved < 0) {
        return 'Reserved / Committed Quantity cannot be negative.';
      }
      if (numCurrentUse + numReserved > numQuantity) {
        return 'The sum of Currently Used and Reserved/Committed quantities cannot exceed Total Reported Quantity.';
      }
      if (availabilityPeriodStart && availabilityPeriodEnd) {
        if (new Date(availabilityPeriodEnd) < new Date(availabilityPeriodStart)) {
          return 'Availability End Date cannot be earlier than Availability Start Date.';
        }
      }
      return '';
    }

    return '';
  };

  const handleNext = () => {
    const err = validateStep(currentStep);
    if (err) {
      setStepError(err);
      return;
    }
    setStepError('');
    setCurrentStep((prev) => Math.min(4, prev + 1));
  };

  const handleBack = () => {
    setStepError('');
    setCurrentStep((prev) => Math.max(1, prev - 1));
  };

  const isSubmitDisabled =
    Boolean(validateStep(1)) || Boolean(validateStep(2)) || Boolean(validateStep(3));

  const hasMaterialChangeOnValidated = Boolean(
    isEditing &&
      initialRecord?.status === RecordStatus.VALIDATED &&
      (initialRecord.quantity !== numQuantity ||
        (initialRecord.currentUseQuantity ?? 0) !== numCurrentUse ||
        (initialRecord.reservedQuantity ?? 0) !== numReserved ||
        initialRecord.currentUse !== currentUseDescription.trim() ||
        initialRecord.condition !== condition.trim() ||
        initialRecord.externalAvailability !== externalAvailability ||
        (initialRecord.availabilityPeriodStart?.slice(0, 10) || '') !== availabilityPeriodStart ||
        (initialRecord.availabilityPeriodEnd?.slice(0, 10) || '') !== availabilityPeriodEnd ||
        initialRecord.sourceId !== sourceId)
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    for (const s of [1, 2, 3]) {
      const err = validateStep(s);
      if (err) {
        setStepError(err);
        setCurrentStep(s);
        return;
      }
    }

    setStepError('');
    setIsSubmitting(true);

    try {
      let finalSourceId = sourceId;
      let finalLocationId = initialRecord?.locationId || '';

      if (isCreatingSource) {
        const parsedCoords =
          newLat.trim() && newLng.trim()
            ? { lat: Number(newLat), lng: Number(newLng) }
            : undefined;

        const loc = await addLocation({
          region: normalizeRegionName(locationSelection.region),
          province: normalizeLocationPart(locationSelection.province),
          city: normalizeLocationPart(locationSelection.city),
          barangay: normalizeLocationPart(locationSelection.barangay),
          coordinates: parsedCoords,
          coordinatePrecision: parsedCoords ? 'EXACT_SITE' : undefined,
        });
        finalLocationId = loc.id;

        const createdSource = await addSource({
          name: newSourceName.trim(),
          type: sourceType,
          locationId: loc.id,
          contactPerson:
            newSourceContact.trim() || contributorName.trim() || 'Source Representative',
        });
        finalSourceId = createdSource.id;
      } else {
        const src = getSource(finalSourceId);
        if (src) {
          finalLocationId = src.locationId;
        }
      }

      const finalStartDate = availabilityPeriodStart
        ? new Date(availabilityPeriodStart).toISOString()
        : undefined;
      const finalEndDate = availabilityPeriodEnd
        ? new Date(availabilityPeriodEnd).toISOString()
        : undefined;

      const combinedAccessNotes = [addressDetails.trim(), accessLocationNotes.trim()]
        .filter(Boolean)
        .join(' · ');

      const remainingQtyToSave =
        previewCalculation.isEstablished && previewCalculation.quantity !== null
          ? previewCalculation.quantity
          : Math.max(0, numQuantity - numCurrentUse - numReserved);

      if (isEditing && initialRecord) {
        const nextStatus =
          initialRecord.status === RecordStatus.RETURNED || hasMaterialChangeOnValidated
            ? RecordStatus.SUBMITTED
            : initialRecord.status;

        await updateRecord(initialRecord.id, {
          biomassTypeId,
          biomassForm,
          quantity: numQuantity,
          originalUnit,
          reportingBasis,
          referencePeriod: referencePeriod.trim() || undefined,
          sourceId: finalSourceId,
          locationId: finalLocationId,
          contributorName: contributorName.trim() || undefined,
          status: nextStatus,
          externalAvailability,
          isTheoreticalEstimate: initialRecord.isTheoreticalEstimate || false,
          availabilityPeriodStart: finalStartDate,
          availabilityPeriodEnd: finalEndDate,
          availabilityNotes: availabilityNotes.trim() || undefined,
          currentUse: currentUseDescription.trim() || 'Not specified',
          currentUseQuantity: numCurrentUse,
          reservedQuantity: numReserved,
          remainingQuantity: remainingQtyToSave,
          sourceReportedRemainingQuantity: sourceReportedRemaining.trim()
            ? Number(sourceReportedRemaining)
            : undefined,
          condition: condition.trim() || 'Dry',
          conditionNote: conditionNote.trim(),
          storage: storage.trim() || 'Covered Shed (Source Site)',
          accessLocationNotes: combinedAccessNotes || 'Accessible location',
          supportingEvidence: supportingEvidence.trim() || undefined,
        });
        setSubmittedRecordId(initialRecord.id);
      } else {
        const created = await addRecord({
          biomassTypeId,
          biomassForm,
          quantity: numQuantity,
          originalUnit,
          reportingBasis,
          referencePeriod: referencePeriod.trim() || undefined,
          sourceId: finalSourceId,
          locationId: finalLocationId,
          contributorName: contributorName.trim() || undefined,
          status: RecordStatus.SUBMITTED,
          externalAvailability,
          isTheoreticalEstimate: false,
          availabilityPeriodStart: finalStartDate,
          availabilityPeriodEnd: finalEndDate,
          availabilityNotes: availabilityNotes.trim() || undefined,
          currentUse: currentUseDescription.trim() || 'Not specified',
          currentUseQuantity: numCurrentUse,
          reservedQuantity: numReserved,
          remainingQuantity: remainingQtyToSave,
          sourceReportedRemainingQuantity: sourceReportedRemaining.trim()
            ? Number(sourceReportedRemaining)
            : undefined,
          condition: condition.trim() || 'Dry',
          conditionNote: conditionNote.trim(),
          storage: storage.trim() || 'Covered Shed (Source Site)',
          accessLocationNotes: combinedAccessNotes || 'Accessible location',
          supportingEvidence: supportingEvidence.trim() || undefined,
          submitterId: user.id,
        });
        setSubmittedRecordId(created.id);
      }
    } catch (err: any) {
      setStepError(err?.message || 'Failed to save biomass record.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (submittedRecordId) {
    return (
      <div className="max-w-3xl mx-auto py-8 space-y-6">
        <Card className="border-[#C3DFC8]">
          <CardContent className="p-8 text-center space-y-4">
            <div className="w-12 h-12 rounded-xl bg-[#EAF5EF] text-[#146B4A] flex items-center justify-center mx-auto">
              <CheckCircle2 size={26} />
            </div>
            <div className="space-y-1">
              <h2 className="text-xl font-bold text-[#1E3328]">
                {isEditing ? 'Biomass Record Updated' : 'Biomass Record Submitted for Validation'}
              </h2>
              <p className="text-sm text-[#64756A] max-w-lg mx-auto">
                Record <strong className="text-[#1E3328] tabular-nums">{submittedRecordId}</strong> has
                been saved with encoder attribution ({user.name}) and placed in the validation queue. It is not yet listed for Buyers until formally validated.
              </p>
            </div>
            <div className="flex justify-center">
              <StatusBadge status={RecordStatus.SUBMITTED} />
            </div>
            <div className="flex flex-wrap justify-center gap-3 pt-4">
              <Button variant="outline" onClick={onCancel}>
                Back to Records
              </Button>
              <Button onClick={() => onSuccess(submittedRecordId)}>View Record Details</Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-4xl mx-auto pb-10">
      <div className="flex items-center gap-3">
        <Button variant="outline" size="sm" onClick={onCancel} icon={<ArrowLeft size={15} />}>
          Cancel
        </Button>
      </div>

      <PageHeader
        title={isEditing ? 'Edit Biomass Record' : 'Add New Biomass Record'}
        subtitle="Complete the four-step guided workflow to encode source, biomass, and availability information for Coordinator review."
      />

      {/* 4-Step Progress Indicator */}
      <nav aria-label="Biomass record entry steps" className="bg-white border border-[#E2EAE3] rounded-xl p-4">
        <ol className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {STEPS.map((step) => {
            const isActive = currentStep === step.id;
            const isCompleted = currentStep > step.id;
            return (
              <li key={step.id}>
                <button
                  type="button"
                  onClick={() => {
                    if (step.id < currentStep) {
                      setStepError('');
                      setCurrentStep(step.id);
                    }
                  }}
                  disabled={step.id > currentStep}
                  className={`w-full text-left p-3 rounded-lg border transition-colors flex items-start gap-2.5 ${
                    isActive
                      ? 'bg-[#EAF4EC] border-[#006B45] text-[#1E3328]'
                      : isCompleted
                      ? 'bg-[#F7FAF7] border-[#C3DFC8] text-[#1E3328] cursor-pointer hover:bg-[#EAF4EC]/50'
                      : 'bg-white border-[#E2EAE3] text-[#64756A] opacity-75 cursor-default'
                  }`}
                >
                  <span
                    className={`w-6 h-6 rounded-md text-xs font-bold flex items-center justify-center shrink-0 tabular-nums ${
                      isActive
                        ? 'bg-[#006B45] text-white'
                        : isCompleted
                        ? 'bg-[#146B4A] text-white'
                        : 'bg-[#F7FAF7] text-[#64756A] border border-[#E2EAE3]'
                    }`}
                  >
                    {isCompleted ? <Check size={13} /> : step.id}
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold truncate">{step.title}</p>
                    <p className="text-[11px] text-[#64756A] truncate">{step.subtitle}</p>
                  </div>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      {stepError && (
        <AlertBanner variant="error" title="Please Review Step Requirements">
          {stepError}
        </AlertBanner>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* STEP 1 — SOURCE INFORMATION */}
        {currentStep === 1 && (
          <Card>
            <CardHeader className="border-b border-[#E2EAE3] pb-4">
              <CardTitle className="text-base">Step 1: Source Information</CardTitle>
              <CardDescription>
                Select an existing registered source or register a new source using the Philippines administrative location hierarchy.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-5 space-y-5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsCreatingSource(false)}
                  className={`px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                    !isCreatingSource
                      ? 'bg-[#EAF4EC] border-[#006B45] text-[#146B4A]'
                      : 'bg-white border-[#E2EAE3] text-[#64756A] hover:bg-[#F7FAF7]'
                  }`}
                >
                  Choose Existing Source
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsCreatingSource(true);
                    if (!isEditing) {
                      setLocationSelection({ region: '', province: '', city: '', barangay: '' });
                    }
                  }}
                  className={`px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                    isCreatingSource
                      ? 'bg-[#EAF4EC] border-[#006B45] text-[#146B4A]'
                      : 'bg-white border-[#E2EAE3] text-[#64756A] hover:bg-[#F7FAF7]'
                  }`}
                >
                  Register New Source
                </button>
              </div>

              {!isCreatingSource ? (
                <div className="space-y-4">
                  <FormField
                    label="Search Registered Sources"
                    htmlFor="source-search"
                    helperText="Filter saved farms, rice mills, or processors by name, type, or location."
                  >
                    <div className="relative">
                      <Search
                        size={15}
                        className="absolute left-3 top-1/2 -translate-y-1/2 text-[#64756A]"
                      />
                      <input
                        id="source-search"
                        type="text"
                        placeholder="Type source name, barangay, city, or province..."
                        className="w-full h-10 pl-9 pr-3 border border-[#E2EAE3] rounded-lg text-sm text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                        value={sourceSearch}
                        onChange={(e) => setSourceSearch(e.target.value)}
                      />
                    </div>
                  </FormField>

                  <FormField label="Registered Biomass Source" htmlFor="existing-source-select" required>
                    <select
                      id="existing-source-select"
                      className="w-full h-10 px-3 border border-[#E2EAE3] rounded-lg text-sm bg-white text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                      value={sourceId}
                      onChange={(e) => handleSourceSelect(e.target.value)}
                    >
                      <option value="">-- Select a Registered Source --</option>
                      {filteredSources.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.type}) — {formatLocationHierarchy(getLocation(s.locationId))}
                        </option>
                      ))}
                    </select>
                  </FormField>

                  {selectedExistingSource && (
                    <div className="p-4 bg-[#EAF4EC]/50 border border-[#C3DFC8] rounded-xl text-xs space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[#1E3328] flex items-center gap-1.5">
                          <MapPin size={14} className="text-[#006B45]" />
                          Saved Source Record: {selectedExistingSource.name} ({selectedExistingSource.type})
                        </span>
                        {selectedExistingSource.contactPerson && (
                          <span className="text-[#64756A]">
                            Representative: <strong className="text-[#1E3328]">{selectedExistingSource.contactPerson}</strong>
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-[#C3DFC8]/70">
                        <div>
                          <span className="text-[#64756A] block">Region</span>
                          <span className="font-semibold text-[#1E3328]">
                            {resolveLocationRegion(selectedExistingLocation) || 'Not specified'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[#64756A] block">Province</span>
                          <span className="font-semibold text-[#1E3328]">
                            {selectedExistingLocation?.province || 'Not specified'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[#64756A] block">City / Municipality</span>
                          <span className="font-semibold text-[#1E3328]">
                            {selectedExistingLocation?.city || 'Not specified'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[#64756A] block">Barangay</span>
                          <span className="font-semibold text-[#1E3328]">
                            {selectedExistingLocation?.barangay || 'Not specified'}
                          </span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-4 bg-[#F7FAF7] border border-[#E2EAE3] rounded-xl space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <FormField label="Source Type" htmlFor="new-source-type" required>
                      <select
                        id="new-source-type"
                        className="w-full h-10 px-3 border border-[#E2EAE3] rounded-lg text-sm bg-white text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                        value={sourceType}
                        onChange={(e) => setSourceType(e.target.value)}
                      >
                        <option value="Farm">Farm</option>
                        <option value="Rice Mill">Rice Mill</option>
                        <option value="Coconut Processor">Coconut Processor</option>
                        <option value="Wood-based Establishment">Wood-based Establishment</option>
                        <option value="Agricultural Processor">Agricultural Processor</option>
                        <option value="Other">Other Agricultural Source</option>
                      </select>
                    </FormField>

                    <FormField label={getSourceNameLabel(sourceType)} htmlFor="new-source-name" required>
                      <input
                        id="new-source-name"
                        type="text"
                        className="w-full h-10 px-3 border border-[#E2EAE3] rounded-lg text-sm bg-white text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                        placeholder={`e.g. ${
                          sourceType === 'Farm' ? 'Green Valley Farm' : 'San Isidro Community Mill'
                        }`}
                        value={newSourceName}
                        onChange={(e) => setNewSourceName(e.target.value)}
                      />
                    </FormField>
                  </div>

                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-[#1E3328]">
                      Philippines Administrative Location Hierarchy *
                    </p>
                    <LocationSelector value={locationSelection} onChange={setLocationSelection} />
                    <p className="text-xs text-[#64756A]">
                      Changing a parent region, province, or city automatically resets dependent child selections.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <FormField
                      label="Street / Sitio / Address Details"
                      htmlFor="address-details"
                      helperText="Optional local landmark or road reference (kept restricted from public listings)."
                    >
                      <input
                        id="address-details"
                        type="text"
                        className="w-full h-10 px-3 border border-[#E2EAE3] rounded-lg text-sm bg-white text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                        placeholder="e.g. Purok 3, National Highway"
                        value={addressDetails}
                        onChange={(e) => setAddressDetails(e.target.value)}
                      />
                    </FormField>

                    <FormField
                      label="Source Representative"
                      htmlFor="source-rep"
                      helperText="Optional on-site representative (never shown on Public Dashboard)."
                    >
                      <input
                        id="source-rep"
                        type="text"
                        className="w-full h-10 px-3 border border-[#E2EAE3] rounded-lg text-sm bg-white text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                        placeholder="e.g. Juan dela Cruz"
                        value={newSourceContact}
                        onChange={(e) => setNewSourceContact(e.target.value)}
                      />
                    </FormField>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <FormField
                      label="GPS Latitude (Optional)"
                      htmlFor="gps-lat"
                      helperText="Leave blank if exact site GPS is not yet verified."
                    >
                      <input
                        id="gps-lat"
                        type="number"
                        step="any"
                        className="w-full h-10 px-3 border border-[#E2EAE3] rounded-lg text-sm bg-white text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                        placeholder="e.g. 8.4772"
                        value={newLat}
                        onChange={(e) => setNewLat(e.target.value)}
                      />
                    </FormField>

                    <FormField label="GPS Longitude (Optional)" htmlFor="gps-lng">
                      <input
                        id="gps-lng"
                        type="number"
                        step="any"
                        className="w-full h-10 px-3 border border-[#E2EAE3] rounded-lg text-sm bg-white text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                        placeholder="e.g. 124.6361"
                        value={newLng}
                        onChange={(e) => setNewLng(e.target.value)}
                      />
                    </FormField>
                  </div>
                </div>
              )}

              <FormField
                label="Access & Location Notes"
                htmlFor="access-notes"
                helperText="Coordinator-only access or road condition notes (excluded from public listings)."
              >
                <input
                  id="access-notes"
                  type="text"
                  className="w-full h-10 px-3 border border-[#E2EAE3] rounded-lg text-sm bg-white text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                  placeholder="e.g. Accessible via barangay road, 6-wheeler clearance"
                  value={accessLocationNotes}
                  onChange={(e) => setAccessLocationNotes(e.target.value)}
                />
              </FormField>

              {/* Identity Separation */}
              <div className="p-4 rounded-xl bg-[#F7FAF7] border border-[#E2EAE3] space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#1E3328]">
                  <UserCheck size={15} className="text-[#006B45]" />
                  <span>Identity &amp; Attribution Separation</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <FormField
                    label="Information Contributor"
                    htmlFor="info-contributor"
                    helperText="Person who reported the biomass data (not automatically a system user)."
                  >
                    <input
                      id="info-contributor"
                      type="text"
                      className="w-full h-10 px-3 border border-[#E2EAE3] rounded-lg text-sm bg-white text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                      placeholder="e.g. Barangay Representative / Mill Operator"
                      value={contributorName}
                      onChange={(e) => setContributorName(e.target.value)}
                    />
                  </FormField>

                  <FormField
                    label="System Encoder (Authenticated)"
                    helperText="Recorded automatically from your active Coordinator session."
                  >
                    <div className="h-10 px-3 rounded-lg border border-[#E2EAE3] bg-white flex items-center text-sm text-[#1E3328] font-medium">
                      {user.name} ({user.lguOffice || 'LGU Biomass Coordinator'})
                    </div>
                  </FormField>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {/* STEP 2 — BIOMASS INFORMATION */}
        {currentStep === 2 && (
          <Card>
            <CardHeader className="border-b border-[#E2EAE3] pb-4">
              <CardTitle className="text-base">Step 2: Biomass Information</CardTitle>
              <CardDescription>
                Record exact source-reported biomass type, form, quantity, unit, reporting basis, and storage condition without silent unit conversion.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-5 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField label="Biomass Category" htmlFor="biomass-category" required>
                  <select
                    id="biomass-category"
                    className="w-full h-10 px-3 border border-[#E2EAE3] rounded-lg text-sm bg-white text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                    value={biomassTypeId}
                    onChange={(e) => setBiomassTypeId(e.target.value)}
                  >
                    <option value="">-- Choose Biomass Category --</option>
                    {referenceData
                      .filter((r) => r.category === 'BIOMASS_TYPE' && (r.isActive || r.id === biomassTypeId))
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.label}
                        </option>
                      ))}
                  </select>
                </FormField>

                <FormField
                  label="Biomass Form or Type"
                  htmlFor="biomass-form"
                  helperText="Physical form affects compatibility during information aggregation."
                >
                  <select
                    id="biomass-form"
                    className="w-full h-10 px-3 border border-[#E2EAE3] rounded-lg text-sm bg-white text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                    value={biomassForm}
                    onChange={(e) => setBiomassForm(e.target.value)}
                  >
                    <option value="Raw / Unprocessed">Raw / Unprocessed</option>
                    <option value="Baled / Compacted">Baled / Compacted</option>
                    <option value="Chipped / Shredded">Chipped / Shredded</option>
                    <option value="Milled / Powdered">Milled / Powdered</option>
                    <option value="Pelletized">Pelletized</option>
                    <option value="Whole / Loose">Whole / Loose</option>
                  </select>
                </FormField>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField
                  label="Total Reported Quantity"
                  htmlFor="total-qty"
                  required
                  helperText="Enter the exact figure reported by the source; it will not be silently converted."
                >
                  <input
                    id="total-qty"
                    type="number"
                    min="0.01"
                    step="any"
                    className="w-full h-10 px-3 border border-[#E2EAE3] rounded-lg text-sm bg-white text-[#1E3328] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                    placeholder="e.g. 500"
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                  />
                </FormField>

                <FormField
                  label="Unit of Measurement"
                  htmlFor="unit-measure"
                  required
                  helperText="Stored in original unit for traceability."
                >
                  <select
                    id="unit-measure"
                    className="w-full h-10 px-3 border border-[#E2EAE3] rounded-lg text-sm bg-white text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                    value={originalUnit}
                    onChange={(e) => setOriginalUnit(e.target.value)}
                  >
                    {referenceData
                      .filter((r) => r.category === 'UNIT' && (r.isActive || r.id === originalUnit))
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.label}
                        </option>
                      ))}
                  </select>
                </FormField>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField
                  label="Reporting Basis"
                  htmlFor="reporting-basis"
                  helperText="Defines whether the quantity represents a single harvest batch or recurring rate."
                >
                  <select
                    id="reporting-basis"
                    className="w-full h-10 px-3 border border-[#E2EAE3] rounded-lg text-sm bg-white text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                    value={reportingBasis}
                    onChange={(e) => setReportingBasis(e.target.value)}
                  >
                    <option value="Single Harvest / Batch Report">Single Harvest / Batch Report</option>
                    <option value="Standing Stock">Standing Stock</option>
                    <option value="Monthly Generation">Monthly Generation</option>
                    <option value="Quarterly Estimate">Quarterly Estimate</option>
                    <option value="Seasonal Cycle">Seasonal Cycle</option>
                  </select>
                </FormField>

                <FormField
                  label="Reference Period"
                  htmlFor="reference-period"
                  helperText="Optional harvest or production period this report refers to."
                >
                  <input
                    id="reference-period"
                    type="text"
                    className="w-full h-10 px-3 border border-[#E2EAE3] rounded-lg text-sm bg-white text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                    placeholder="e.g. Q4 2026 Harvest / October 2026"
                    value={referencePeriod}
                    onChange={(e) => setReferencePeriod(e.target.value)}
                  />
                </FormField>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField label="Condition" htmlFor="condition-select">
                  <select
                    id="condition-select"
                    className="w-full h-10 px-3 border border-[#E2EAE3] rounded-lg text-sm bg-white text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                    value={condition}
                    onChange={(e) => setCondition(e.target.value)}
                  >
                    <option value="Dry">Dry (&lt;14% moisture)</option>
                    <option value="Semi-Dry">Semi-Dry (15–25% moisture)</option>
                    <option value="Wet / Fresh">Wet / Fresh (&gt;25% moisture)</option>
                    <option value="Baled">Baled / Compacted</option>
                    <option value="Loose / Bulk">Loose / Bulk Pile</option>
                  </select>
                </FormField>

                <FormField label="Storage Arrangement" htmlFor="storage-select">
                  <select
                    id="storage-select"
                    className="w-full h-10 px-3 border border-[#E2EAE3] rounded-lg text-sm bg-white text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                    value={storage}
                    onChange={(e) => setStorage(e.target.value)}
                  >
                    <option value="Covered Shed (Source Site)">Covered Shed (Source Site)</option>
                    <option value="Open Shed (Roof only)">Open Shed (Roof only)</option>
                    <option value="Open Field Tarpaulin">Open Field (Tarpaulin covered)</option>
                    <option value="Open Air Pile">Open Air Pile</option>
                  </select>
                </FormField>
              </div>

              <FormField label="Condition Notes (Optional)" htmlFor="condition-notes">
                <input
                  id="condition-notes"
                  type="text"
                  className="w-full h-10 px-3 border border-[#E2EAE3] rounded-lg text-sm bg-white text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                  placeholder="e.g. Free of soil debris, stacked off-ground"
                  value={conditionNote}
                  onChange={(e) => setConditionNote(e.target.value)}
                />
              </FormField>
            </CardContent>
          </Card>
        )}

        {/* STEP 3 — UTILIZATION AND AVAILABILITY */}
        {currentStep === 3 && (
          <Card>
            <CardHeader className="border-b border-[#E2EAE3] pb-4">
              <CardTitle className="text-base">Step 3: Utilization and Availability</CardTitle>
              <CardDescription>
                Distinguish source utilization and committed amounts from remaining reported quantities. Buyer inquiries never count as reservations.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-5 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField
                  label={`Quantity Currently Used (${unitLabel})`}
                  htmlFor="current-use-qty"
                  helperText="Enter in the same unit as Total Reported Quantity."
                >
                  <input
                    id="current-use-qty"
                    type="number"
                    min="0"
                    step="any"
                    className="w-full h-10 px-3 border border-[#E2EAE3] rounded-lg text-sm bg-white text-[#1E3328] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                    value={currentUseQuantity}
                    onChange={(e) => setCurrentUseQuantity(e.target.value)}
                  />
                </FormField>

                <FormField
                  label="Description of Current Use"
                  htmlFor="current-use-desc"
                  helperText="How the biomass is currently utilized on-site."
                >
                  <input
                    id="current-use-desc"
                    type="text"
                    className="w-full h-10 px-3 border border-[#E2EAE3] rounded-lg text-sm bg-white text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                    placeholder="e.g. Farm mulching, boiler fuel, or unused"
                    value={currentUseDescription}
                    onChange={(e) => setCurrentUseDescription(e.target.value)}
                  />
                </FormField>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField
                  label={`Reserved / Committed Quantity (${unitLabel})`}
                  htmlFor="reserved-qty"
                  helperText="Only record formal source commitments—never count buyer inquiries."
                >
                  <input
                    id="reserved-qty"
                    type="number"
                    min="0"
                    step="any"
                    className="w-full h-10 px-3 border border-[#E2EAE3] rounded-lg text-sm bg-white text-[#1E3328] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                    value={reservedQuantity}
                    onChange={(e) => setReservedQuantity(e.target.value)}
                  />
                </FormField>

                <FormField
                  label={`Source-Reported Remaining Quantity (${unitLabel})`}
                  htmlFor="source-reported-rem"
                  helperText="Optional figure stated directly by the source, distinct from system calculation."
                >
                  <input
                    id="source-reported-rem"
                    type="number"
                    min="0"
                    step="any"
                    className="w-full h-10 px-3 border border-[#E2EAE3] rounded-lg text-sm bg-white text-[#1E3328] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                    placeholder="Optional"
                    value={sourceReportedRemaining}
                    onChange={(e) => setSourceReportedRemaining(e.target.value)}
                  />
                </FormField>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <FormField label="Source-Reported Availability" htmlFor="ext-avail">
                  <select
                    id="ext-avail"
                    className="w-full h-10 px-3 border border-[#E2EAE3] rounded-lg text-sm bg-white text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                    value={externalAvailability}
                    onChange={(e) =>
                      setExternalAvailability(
                        e.target.value as 'AVAILABLE_TO_OTHERS' | 'NOT_AVAILABLE'
                      )
                    }
                  >
                    <option value="AVAILABLE_TO_OTHERS">Available to Others</option>
                    <option value="NOT_AVAILABLE">Not Available (Internal Only)</option>
                  </select>
                </FormField>

                <FormField label="Availability Start Date" htmlFor="avail-start">
                  <input
                    id="avail-start"
                    type="date"
                    className="w-full h-10 px-3 border border-[#E2EAE3] rounded-lg text-sm bg-white text-[#1E3328] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                    value={availabilityPeriodStart}
                    onChange={(e) => setAvailabilityPeriodStart(e.target.value)}
                  />
                </FormField>

                <FormField
                  label="Availability End Date"
                  htmlFor="avail-end"
                  helperText="Required later for active Buyer listing eligibility."
                >
                  <input
                    id="avail-end"
                    type="date"
                    className="w-full h-10 px-3 border border-[#E2EAE3] rounded-lg text-sm bg-white text-[#1E3328] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                    value={availabilityPeriodEnd}
                    onChange={(e) => setAvailabilityPeriodEnd(e.target.value)}
                  />
                </FormField>
              </div>

              <FormField label="Availability Notes (Optional)" htmlFor="avail-notes">
                <input
                  id="avail-notes"
                  type="text"
                  className="w-full h-10 px-3 border border-[#E2EAE3] rounded-lg text-sm bg-white text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                  placeholder="e.g. Seasonal harvest window dependent on weather"
                  value={availabilityNotes}
                  onChange={(e) => setAvailabilityNotes(e.target.value)}
                />
              </FormField>

              {/* Distinction Panel: Source-Reported vs System-Calculated vs Available for Inquiry */}
              <div className="p-4 rounded-xl bg-[#EAF4EC]/60 border border-[#C3DFC8] space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
                  <div>
                    <p className="text-xs font-semibold text-[#64756A]">Source-Reported Remaining</p>
                    <p className="text-base font-bold text-[#1E3328] mt-0.5 tabular-nums">
                      {sourceReportedRemaining.trim()
                        ? `${Number(sourceReportedRemaining).toLocaleString()} ${unitLabel}`
                        : 'Not separately stated'}
                    </p>
                  </div>

                  <div>
                    <p className="text-xs font-semibold text-[#64756A]">
                      System-Calculated Remaining
                    </p>
                    {previewCalculation.isEstablished && previewCalculation.quantity !== null ? (
                      <p className="text-base font-bold text-[#146B4A] mt-0.5 tabular-nums">
                        {previewCalculation.quantity.toLocaleString()} {unitLabel}
                      </p>
                    ) : (
                      <p className="text-sm font-bold text-[#8F6500] mt-0.5">Not Established</p>
                    )}
                  </div>

                  <div>
                    <p className="text-xs font-semibold text-[#64756A]">Available for Inquiry</p>
                    <p className="text-xs font-semibold text-[#1E3328] mt-1">
                      Pending Validation (Not yet eligible)
                    </p>
                  </div>
                </div>

                {!previewCalculation.isEstablished && (
                  <p className="text-xs text-[#8F6500]">
                    {NOT_ESTABLISHED_QTY_EXPLANATION} {previewCalculation.explanation}
                  </p>
                )}
                <p className="text-xs text-[#64756A]">
                  System-determined <strong>Available for Inquiry</strong> is only granted after formal Coordinator validation, current availability period checks, and external availability confirmation.
                </p>
              </div>
            </CardContent>
          </Card>
        )}

        {/* STEP 4 — REVIEW AND SUBMIT */}
        {currentStep === 4 && (
          <Card>
            <CardHeader className="border-b border-[#E2EAE3] pb-4">
              <CardTitle className="text-base">Step 4: Review and Submit</CardTitle>
              <CardDescription>
                Verify all encoded details before submitting this record to the validation queue.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-5 space-y-5">
              {hasMaterialChangeOnValidated && (
                <AlertBanner variant="warning" title="Material Change Requires Revalidation">
                  You modified a previously validated quantity, condition, source, or availability window. Saving will return this record to <strong>Pending Validation</strong> while preserving its verification history.
                </AlertBanner>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                <div className="p-4 rounded-xl bg-[#F7FAF7] border border-[#E2EAE3] space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[#64756A]">
                      1. Source &amp; Attribution
                    </h4>
                    <button
                      type="button"
                      onClick={() => setCurrentStep(1)}
                      className="text-xs font-semibold text-[#006B45] hover:underline cursor-pointer"
                    >
                      Edit
                    </button>
                  </div>
                  <p className="font-semibold text-[#1E3328]">
                    {isCreatingSource
                      ? `${newSourceName || 'New Source'} (${sourceType})`
                      : `${selectedExistingSource?.name || 'Selected Source'} (${
                          selectedExistingSource?.type || ''
                        })`}
                  </p>
                  <p className="text-xs text-[#64756A]">
                    Location:{' '}
                    {isCreatingSource
                      ? [
                          locationSelection.barangay,
                          locationSelection.city,
                          locationSelection.province,
                          locationSelection.region,
                        ]
                          .filter(Boolean)
                          .join(', ')
                      : formatLocationHierarchy(selectedExistingLocation)}
                  </p>
                  <p className="text-xs text-[#64756A]">
                    Contributor: {contributorName.trim() || 'Not specified'} · Encoder: {user.name}
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-[#F7FAF7] border border-[#E2EAE3] space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[#64756A]">
                      2. Biomass Information
                    </h4>
                    <button
                      type="button"
                      onClick={() => setCurrentStep(2)}
                      className="text-xs font-semibold text-[#006B45] hover:underline cursor-pointer"
                    >
                      Edit
                    </button>
                  </div>
                  <p className="font-semibold text-[#1E3328]">
                    {biomassTypeLabel} ({biomassForm})
                  </p>
                  <p className="text-xs text-[#1E3328] tabular-nums">
                    Total Reported: <strong>{numQuantity.toLocaleString()} {unitLabel}</strong>
                  </p>
                  <p className="text-xs text-[#64756A]">
                    Basis: {reportingBasis}
                    {referencePeriod ? ` · Period: ${referencePeriod}` : ''}
                  </p>
                  <p className="text-xs text-[#64756A]">
                    Condition: {condition} · Storage: {storage}
                  </p>
                </div>

                <div className="p-4 rounded-xl bg-[#F7FAF7] border border-[#E2EAE3] space-y-2 md:col-span-2">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[#64756A]">
                      3. Utilization &amp; Availability
                    </h4>
                    <button
                      type="button"
                      onClick={() => setCurrentStep(3)}
                      className="text-xs font-semibold text-[#006B45] hover:underline cursor-pointer"
                    >
                      Edit
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div>
                      <span className="text-[#64756A] block">Current Use</span>
                      <span className="font-semibold text-[#1E3328] tabular-nums">
                        {numCurrentUse.toLocaleString()} {unitLabel}
                      </span>
                      <span className="block text-[#64756A] truncate">{currentUseDescription}</span>
                    </div>
                    <div>
                      <span className="text-[#64756A] block">Reserved / Committed</span>
                      <span className="font-semibold text-[#1E3328] tabular-nums">
                        {numReserved.toLocaleString()} {unitLabel}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#64756A] block">Remaining Reported</span>
                      <span className="font-bold text-[#146B4A] tabular-nums">
                        {previewCalculation.isEstablished && previewCalculation.quantity !== null
                          ? `${previewCalculation.quantity.toLocaleString()} ${unitLabel}`
                          : 'Not Established'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#64756A] block">Availability Period</span>
                      <span className="font-semibold text-[#1E3328] tabular-nums">
                        {availabilityPeriodStart || availabilityPeriodEnd
                          ? `${availabilityPeriodStart || 'Immediate'} to ${
                              availabilityPeriodEnd || 'Ongoing'
                            }`
                          : 'Flexible / Not Specified'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <FormField
                label="Supporting Information / Evidence Reference (Optional)"
                htmlFor="supporting-evidence"
                helperText="Reference barangay declaration log, weighbridge slip, or site intake reference for the validating Coordinator."
              >
                <input
                  id="supporting-evidence"
                  type="text"
                  className="w-full h-10 px-3 border border-[#E2EAE3] rounded-lg text-sm bg-white text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                  placeholder="e.g. Brgy. Harvest Declaration Log #2026-14"
                  value={supportingEvidence}
                  onChange={(e) => setSupportingEvidence(e.target.value)}
                />
              </FormField>

              <AlertBanner variant="warning" title="Submission & Validation Notice">
                Submitted information must undergo the applicable review and validation process before it can appear as an eligible Buyer listing or contribute to validated availability summaries.
              </AlertBanner>
            </CardContent>
          </Card>
        )}

        {/* Navigation Buttons */}
        <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#E2EAE3]">
          <div className="flex items-center gap-2">
            {currentStep > 1 && (
              <Button
                type="button"
                variant="outline"
                onClick={handleBack}
                disabled={isSubmitting}
                icon={<ArrowLeft size={15} />}
              >
                Back
              </Button>
            )}
            <Button type="button" variant="outline" onClick={onCancel} disabled={isSubmitting}>
              Cancel
            </Button>
          </div>

          {currentStep < 4 ? (
            <Button type="button" onClick={handleNext} icon={<ArrowRight size={15} />}>
              Continue
            </Button>
          ) : (
            <Button
              type="submit"
              isLoading={isSubmitting}
              disabled={isSubmitDisabled}
              icon={<CheckCircle2 size={15} />}
            >
              {isEditing ? 'Save & Submit Changes' : 'Submit Biomass Record'}
            </Button>
          )}
        </div>
      </form>
    </div>
  );
};
