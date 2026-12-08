import React, { useMemo, useState } from 'react';
import { MapContainer, TileLayer, Marker, Popup } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { SafeMapController } from '../components/SafeMapController';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/Card';
import { StatusBadge } from '../components/ui/StatusBadge';
import { Button } from '../components/ui/Button';
import { PageHeader } from '../components/ui/PageHeader';
import { AlertBanner } from '../components/ui/AlertBanner';
import { Location, RecordStatus, Role } from '../types';
import { useAuth } from '../store/AuthContext';
import { useData } from '../store/DataContext';
import { hasPermission, Permission } from '../utils/rbac';
import {
  evaluateRecordEligibility,
  generalizeCoordinates,
  isCoordinatorOperationalRecord,
} from '../utils/biomassRules';
import { LocationFilterSelects } from '../components/LocationSelector';
import { formatLocationHierarchy, normalizeRegionName } from '../utils/philippineLocations';
import { Filter, MapPin, Edit3, X, AlertCircle, RotateCcw, Shield } from 'lucide-react';
import { format } from 'date-fns';
import { useSearchParams, Link } from 'react-router-dom';
import L from 'leaflet';

delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

const createStatusIcon = (status: RecordStatus, isBuyerEligible: boolean) => {
  let color = '#64756A';
  if (isBuyerEligible && status === RecordStatus.VALIDATED) {
    color = '#006B45';
  } else if (status === RecordStatus.VALIDATED) {
    color = '#0284C7';
  } else if (status === RecordStatus.UNDER_REVIEW || status === RecordStatus.SUBMITTED) {
    color = '#D97706';
  } else if (status === RecordStatus.STALE || status === RecordStatus.RETURNED) {
    color = '#BE123C';
  } else if (status === RecordStatus.UNAVAILABLE || status === RecordStatus.REJECTED) {
    color = '#6B7280';
  }

  return L.divIcon({
    className: 'custom-leaflet-marker',
    html: `<div style="width:22px;height:22px;border-radius:9999px;background:${color};border:2.5px solid #FFFFFF;box-shadow:0 2px 6px rgba(0,45,28,0.32);"></div>`,
    iconSize: [22, 22],
    iconAnchor: [11, 11],
    popupAnchor: [0, -11],
  });
};

const formatSafeDate = (iso?: string, fallback = 'Flexible') => {
  if (!iso) return fallback;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? fallback : format(d, 'MMM d, yyyy');
};

// Philippines geographic center and nationwide zoom
const INITIAL_CENTER: [number, number] = [12.8797, 121.7740];
const INITIAL_ZOOM = 6;

export const MapView: React.FC = () => {
  const { user } = useAuth();
  const {
    records,
    referenceData,
    getBiomassTypes,
    getSource,
    getLocation,
    getAggregationMembers,
    updateLocationCoordinates,
  } = useData();
  const [searchParams] = useSearchParams();
  const groupIdFilter = searchParams.get('groupId');

  const [activeBiomassType, setActiveBiomassType] = useState<string>('ALL');
  const [activeStatus, setActiveStatus] = useState<string>('ALL');
  const [availabilityFilter, setAvailabilityFilter] = useState<string>('ALL');
  const [locationFilter, setLocationFilter] = useState({
    region: 'ALL',
    province: 'ALL',
    city: 'ALL',
    barangay: 'ALL',
  });
  const [resetCounter, setResetCounter] = useState(0);

  // Coordinator GIS coordinate editor modal state
  const [editingLocId, setEditingLocId] = useState<string | null>(null);
  const [editingLocLabel, setEditingLocLabel] = useState('');
  const [latInput, setLatInput] = useState('');
  const [lngInput, setLngInput] = useState('');
  const [coordError, setCoordError] = useState('');
  const [isSavingCoords, setIsSavingCoords] = useState(false);

  const isBuyerRole = user?.role === Role.BUYER;

  // Evaluate all records against role-based rules
  const roleAuthorizedItems = useMemo(() => {
    if (!user) return [];
    let list = records.filter((r) => isCoordinatorOperationalRecord(r));

    if (groupIdFilter) {
      const memberRecordIds = getAggregationMembers(groupIdFilter).map((m) => m.biomassRecordId);
      list = list.filter((r) => memberRecordIds.includes(r.id));
    }

    return list
      .map((record) => {
        const source = getSource(record.sourceId);
        const location = source ? getLocation(source.locationId) : getLocation(record.locationId);
        const eligibility = evaluateRecordEligibility(record, referenceData, source, location);
        return { record, source, location, eligibility };
      })
      .filter(({ eligibility }) => {
        if (isBuyerRole) {
          return eligibility.isBuyerEligible;
        }
        return true;
      });
  }, [user, records, groupIdFilter, isBuyerRole, referenceData, getAggregationMembers, getSource, getLocation]);

  // Unique active locations available across role-authorized records
  const availableFilterLocations = useMemo(() => {
    const locMap = new Map<string, Location>();
    roleAuthorizedItems.forEach(({ location }) => {
      if (location) locMap.set(location.id, location);
    });
    return Array.from(locMap.values());
  }, [roleAuthorizedItems]);

  const enriched = useMemo(() => {
    const now = Date.now();
    const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;

    return roleAuthorizedItems
      .filter(({ record, eligibility }) => {
        if (activeBiomassType !== 'ALL' && record.biomassTypeId !== activeBiomassType) return false;

        if (!isBuyerRole && activeStatus !== 'ALL') {
          if (activeStatus === 'ELIGIBLE_LISTING') {
            if (!eligibility.isBuyerEligible) return false;
          } else if (activeStatus === RecordStatus.STALE) {
            if (
              record.status !== RecordStatus.STALE &&
              eligibility.recordCurrency !== 'Stale' &&
              eligibility.recordCurrency !== 'Expired'
            ) {
              return false;
            }
          } else if (record.status !== activeStatus) {
            return false;
          }
        }

        if (availabilityFilter !== 'ALL') {
          const startMs = record.availabilityPeriodStart
            ? new Date(record.availabilityPeriodStart).getTime()
            : null;
          const endMs = record.availabilityPeriodEnd
            ? new Date(record.availabilityPeriodEnd).getTime()
            : null;

          if (availabilityFilter === 'ACTIVE_NOW') {
            if (startMs && startMs > now) return false;
            if (endMs && endMs < now) return false;
          } else if (availabilityFilter === 'EXPIRING_30D') {
            if (!endMs || endMs < now || endMs > now + thirtyDaysMs) return false;
          } else if (availabilityFilter === 'FLEXIBLE') {
            if (record.availabilityPeriodStart || record.availabilityPeriodEnd) return false;
          }
        }

        return true;
      })
      .filter(({ location }) => {
        const hasLocationFilter =
          locationFilter.region !== 'ALL' ||
          locationFilter.province !== 'ALL' ||
          locationFilter.city !== 'ALL' ||
          locationFilter.barangay !== 'ALL';
        if (!hasLocationFilter) return true;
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
        return true;
      });
  }, [
    roleAuthorizedItems,
    activeBiomassType,
    activeStatus,
    availabilityFilter,
    isBuyerRole,
    locationFilter,
  ]);

  const mappedPointsWithOffsets = useMemo(() => {
    const valid = enriched.filter(
      (item) =>
        item.location?.coordinates &&
        Number.isFinite(item.location.coordinates.lat) &&
        Number.isFinite(item.location.coordinates.lng)
    );

    const coordGroups = new Map<string, number>();
    valid.forEach((item) => {
      const coords = item.location!.coordinates!;
      const [baseLat, baseLng] = isBuyerRole
        ? generalizeCoordinates(coords.lat, coords.lng, item.location?.coordinatePrecision)
        : [coords.lat, coords.lng];
      const key = `${baseLat.toFixed(5)},${baseLng.toFixed(5)}`;
      coordGroups.set(key, (coordGroups.get(key) || 0) + 1);
    });

    const seenInGroup = new Map<string, number>();
    return valid.map((item) => {
      const coords = item.location!.coordinates!;
      const [baseLat, baseLng] = isBuyerRole
        ? generalizeCoordinates(coords.lat, coords.lng, item.location?.coordinatePrecision)
        : [coords.lat, coords.lng];

      const key = `${baseLat.toFixed(5)},${baseLng.toFixed(5)}`;
      const totalAtCoord = coordGroups.get(key) || 1;
      const idxInCoord = seenInGroup.get(key) || 0;
      seenInGroup.set(key, idxInCoord + 1);

      let displayLat = baseLat;
      let displayLng = baseLng;
      if (totalAtCoord > 1) {
        const angle = (2 * Math.PI * idxInCoord) / totalAtCoord;
        const radius = isBuyerRole ? 0.0012 : 0.00025;
        displayLat = baseLat + radius * Math.cos(angle);
        displayLng = baseLng + radius * Math.sin(angle);
      }

      return {
        ...item,
        displayPosition: [displayLat, displayLng] as [number, number],
        sharedCoordCount: totalAtCoord,
      };
    });
  }, [enriched, isBuyerRole]);

  const unmappedItems = useMemo(
    () =>
      enriched.filter(
        (item) =>
          !item.location?.coordinates ||
          !Number.isFinite(item.location.coordinates.lat) ||
          !Number.isFinite(item.location.coordinates.lng)
      ),
    [enriched]
  );

  const fitPoints = useMemo(
    () => mappedPointsWithOffsets.map((p) => p.displayPosition),
    [mappedPointsWithOffsets]
  );

  if (!user) return null;

  const canManageMap = hasPermission(user.role, Permission.MANAGE_MAP_INFO);
  const hasLocationFilter =
    locationFilter.region !== 'ALL' ||
    locationFilter.province !== 'ALL' ||
    locationFilter.city !== 'ALL' ||
    locationFilter.barangay !== 'ALL';

  const fitKey =
    mappedPointsWithOffsets.map((p) => p.record.id).join('|') +
    `|${locationFilter.region}|${locationFilter.province}|${locationFilter.city}|${locationFilter.barangay}|${activeBiomassType}|${activeStatus}|${availabilityFilter}`;

  const openCoordinateEditor = (
    locId: string,
    label: string,
    current?: { lat: number; lng: number }
  ) => {
    setEditingLocId(locId);
    setEditingLocLabel(label);
    setLatInput(current ? String(current.lat) : '');
    setLngInput(current ? String(current.lng) : '');
    setCoordError('');
  };

  const handleSaveCoords = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLocId) return;
    setCoordError('');
    const latNum = Number(latInput);
    const lngNum = Number(lngInput);
    if (
      !latInput.trim() ||
      !lngInput.trim() ||
      isNaN(latNum) ||
      isNaN(lngNum) ||
      latNum < -90 ||
      latNum > 90 ||
      lngNum < -180 ||
      lngNum > 180
    ) {
      setCoordError('Enter valid coordinates: Latitude (-90 to 90) and Longitude (-180 to 180).');
      return;
    }

    setIsSavingCoords(true);
    try {
      await updateLocationCoordinates(editingLocId, latNum, lngNum);
      setEditingLocId(null);
    } catch (err: any) {
      setCoordError(err?.message || 'Failed to save coordinates.');
    } finally {
      setIsSavingCoords(false);
    }
  };

  const handleResetAllFiltersAndView = () => {
    setActiveBiomassType('ALL');
    setActiveStatus('ALL');
    setAvailabilityFilter('ALL');
    setLocationFilter({ region: 'ALL', province: 'ALL', city: 'ALL', barangay: 'ALL' });
    setResetCounter((c) => c + 1);
  };

  return (
    <div className="flex flex-col md:h-[calc(100vh-8rem)] md:min-h-[580px] space-y-4">
      <PageHeader
        title={groupIdFilter ? `GIS Map: Group ${groupIdFilter}` : 'GIS & Biomass Map (Philippines)'}
        subtitle={
          isBuyerRole
            ? 'Generalized spatial visibility of eligible, current, validated biomass listings across the Philippines.'
            : 'Philippines-wide administrative GIS map with coordinate precision labels and operational validation status.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              icon={<RotateCcw size={14} />}
              onClick={handleResetAllFiltersAndView}
            >
              Reset Map &amp; Filters
            </Button>
            {groupIdFilter && (
              <Link to="/aggregation-hubs">
                <Button variant="outline" size="sm">
                  Back to Aggregation
                </Button>
              </Link>
            )}
          </div>
        }
      />

      <div className="flex flex-col md:flex-row gap-4 md:flex-1 md:min-h-0">
        {/* Sidebar Filters & Pending Coordinates */}
        <Card className="md:w-80 shrink-0 md:h-full max-h-[440px] md:max-h-none overflow-y-auto">
          <CardHeader className="pb-3 border-b border-[#E2EAE3]">
            <CardTitle className="text-sm flex items-center gap-2 text-[#1E3328] tabular-nums">
              <Filter size={15} className="text-[#006B45]" />
              Map Filters ({mappedPointsWithOffsets.length} Plotted)
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 space-y-4">
            <div className="space-y-2.5 pb-3 border-b border-[#E2EAE3]">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#1E3328] uppercase tracking-wider">
                  Philippine Hierarchy
                </span>
                {hasLocationFilter && (
                  <button
                    type="button"
                    onClick={() =>
                      setLocationFilter({
                        region: 'ALL',
                        province: 'ALL',
                        city: 'ALL',
                        barangay: 'ALL',
                      })
                    }
                    className="text-[11px] font-semibold text-[#006B45] hover:underline cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
              <LocationFilterSelects
                locations={availableFilterLocations}
                value={locationFilter}
                onChange={setLocationFilter}
                compact
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1E3328] uppercase tracking-wider mb-1.5">
                Biomass Type
              </label>
              <select
                className="w-full h-9 px-2.5 border border-[#E2EAE3] rounded-lg text-sm bg-white text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                value={activeBiomassType}
                onChange={(e) => setActiveBiomassType(e.target.value)}
              >
                <option value="ALL">All Types</option>
                {getBiomassTypes().map((type) => (
                  <option key={type.id} value={type.id}>
                    {type.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1E3328] uppercase tracking-wider mb-1.5">
                Availability Period
              </label>
              <select
                className="w-full h-9 px-2.5 border border-[#E2EAE3] rounded-lg text-sm bg-white text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                value={availabilityFilter}
                onChange={(e) => setAvailabilityFilter(e.target.value)}
              >
                <option value="ALL">All Availability Periods</option>
                <option value="ACTIVE_NOW">Currently Active Window</option>
                <option value="EXPIRING_30D">Ending Within 30 Days</option>
                <option value="FLEXIBLE">Unspecified / Flexible Window</option>
              </select>
            </div>

            {!isBuyerRole ? (
              <div>
                <label className="block text-xs font-semibold text-[#1E3328] uppercase tracking-wider mb-1.5">
                  Validation / Eligibility Status
                </label>
                <select
                  className="w-full h-9 px-2.5 border border-[#E2EAE3] rounded-lg text-sm bg-white text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
                  value={activeStatus}
                  onChange={(e) => setActiveStatus(e.target.value)}
                >
                  <option value="ALL">All Operational Records</option>
                  <option value="ELIGIBLE_LISTING">Eligible Buyer Listings Only</option>
                  <option value={RecordStatus.VALIDATED}>Validated (All Currencies)</option>
                  <option value={RecordStatus.SUBMITTED}>Pending Validation</option>
                  <option value={RecordStatus.UNDER_REVIEW}>Under Review</option>
                  <option value={RecordStatus.STALE}>Stale / Expired</option>
                  <option value={RecordStatus.RETURNED}>Returned for Correction</option>
                </select>
              </div>
            ) : (
              <div className="p-3 bg-[#EAF4EC] border border-[#C3DFC8] rounded-lg text-xs text-[#146B4A] flex items-start gap-2">
                <Shield size={14} className="shrink-0 mt-0.5" />
                <span>
                  Showing generalized locations for currently eligible, validated biomass listings only. Exact site coordinates and internal notes are hidden.
                </span>
              </div>
            )}

            {/* Map Legend */}
            <div className="pt-3 border-t border-[#E2EAE3] space-y-2.5">
              <span className="text-xs font-semibold text-[#1E3328] uppercase tracking-wider block">
                Map Legend
              </span>
              <div className="space-y-1.5 text-xs text-[#1E3328]">
                <div className="flex items-center gap-2">
                  <span className="w-3 h-3 rounded-full bg-[#006B45] border border-white shadow-sm shrink-0" />
                  <span>Validated &amp; Eligible Listing</span>
                </div>
                {!isBuyerRole && (
                  <>
                    <div className="flex items-center gap-2">
                      <span className="w-3 h-3 rounded-full bg-[#0284C7] border border-white shadow-sm shrink-0" />
                      <span>Validated (Not Listed / Expired)</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="w-3 h-3 rounded-full bg-[#D97706] border border-white shadow-sm shrink-0" />
                      <span>Pending Validation / Under Review</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="w-3 h-3 rounded-full bg-[#BE123C] border border-white shadow-sm shrink-0" />
                      <span>Stale / Returned</span>
                    </div>
                  </>
                )}
              </div>
              <p className="text-[11px] text-[#64756A] leading-relaxed">
                Only records with recorded coordinates are plotted. Coordinates are never fabricated, and map pins distinguish exact site GPS from generalized or barangay centroids.
              </p>
            </div>

            {unmappedItems.length > 0 && (
              <div className="pt-3 border-t border-[#E2EAE3] space-y-2">
                <p className="text-xs font-semibold text-[#1E3328] uppercase tracking-wider tabular-nums">
                  Missing GPS Coordinates ({unmappedItems.length})
                </p>
                <div className="space-y-2">
                  {unmappedItems.map((item) => {
                    const typeLabel = referenceData.find((r) => r.id === item.record.biomassTypeId)?.label;
                    const locDisplay = formatLocationHierarchy(item.location);
                    return (
                      <div
                        key={item.record.id}
                        className="p-2.5 bg-amber-50/70 border border-amber-200 rounded-lg text-xs space-y-1"
                      >
                        <p className="font-semibold text-[#1E3328]">
                          {isBuyerRole ? `${typeLabel} (${item.record.id})` : item.source?.name || item.record.id}
                        </p>
                        <p className="text-[#64756A]">
                          {typeLabel} &bull; {locDisplay}
                        </p>
                        <span className="inline-block text-[10px] font-semibold bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded">
                          Coordinates Not Recorded
                        </span>
                        {canManageMap && item.location && (
                          <div className="pt-1">
                            <button
                              type="button"
                              onClick={() =>
                                openCoordinateEditor(
                                  item.location!.id,
                                  `${item.source?.name || 'Source'} (${locDisplay})`,
                                  item.location!.coordinates
                                )
                              }
                              className="text-[11px] font-semibold text-[#006B45] hover:underline flex items-center gap-1 cursor-pointer"
                            >
                              <MapPin size={11} /> Add GPS Coordinates
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Map Container */}
        <div className="w-full h-[460px] shrink-0 md:w-auto md:flex-1 md:h-full md:min-h-0 bg-[#F7FAF7] rounded-xl border border-[#E2EAE3] overflow-hidden relative z-0">
          <MapContainer
            center={INITIAL_CENTER}
            zoom={INITIAL_ZOOM}
            minZoom={5}
            maxZoom={18}
            scrollWheelZoom={true}
            zoomAnimation={false}
            markerZoomAnimation={false}
            className="w-full h-full"
          >
            <TileLayer
              url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
              attribution='Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>'
              maxZoom={19}
            />

            <SafeMapController
              points={fitPoints}
              fitKey={fitKey}
              resetCounter={resetCounter}
              defaultCenter={INITIAL_CENTER}
              defaultZoom={INITIAL_ZOOM}
              singlePointZoom={isBuyerRole ? 11 : 13}
              fitBoundsPadding={[48, 48]}
              fitBoundsMaxZoom={isBuyerRole ? 12 : 14}
              resetMode="default"
            />

            {mappedPointsWithOffsets.map((item, index) => {
              if (!item.location?.coordinates) return null;

              const type = referenceData.find((r) => r.id === item.record.biomassTypeId)?.label;
              const unit = referenceData.find((r) => r.id === item.record.originalUnit)?.label;
              const fullLoc = formatLocationHierarchy(item.location);

              const precisionLabel = isBuyerRole
                ? 'Generalized Location (~1 km Area)'
                : item.location.coordinatePrecision === 'BARANGAY_CENTROID'
                ? 'Approximate Point (Barangay Centroid)'
                : 'Exact Source Coordinates';

              return (
                <Marker
                  key={`${item.record.id}-${index}`}
                  position={item.displayPosition}
                  icon={createStatusIcon(item.record.status, item.eligibility.isBuyerEligible)}
                >
                  <Popup className="agricycle-popup">
                    <div className="p-1 min-w-[240px] space-y-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge status={item.eligibility.validationStatus} />
                        <StatusBadge status={item.eligibility.availabilityStatus} />
                        <StatusBadge status={item.eligibility.recordCurrency} />
                      </div>

                      <div>
                        <h3 className="font-bold text-[#1E3328] text-sm">{type}</h3>
                        {!isBuyerRole && item.source?.name && (
                          <p className="text-xs font-semibold text-[#1E3328]">{item.source.name}</p>
                        )}
                        <p className="text-[11px] text-[#64756A]">{fullLoc}</p>
                      </div>

                      <div className="border-t border-b border-[#E2EAE3] py-1.5 space-y-1 text-xs">
                        <div className="flex justify-between gap-2">
                          <span className="text-[#64756A]">Remaining Reported:</span>
                          <span className="font-bold text-[#146B4A] tabular-nums">
                            {item.eligibility.remainingQuantity.isEstablished &&
                            item.eligibility.remainingQuantity.quantity !== null
                              ? `${item.eligibility.remainingQuantity.quantity.toLocaleString()} ${unit}`
                              : 'Not Established'}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2 text-[#64756A]">
                          <span>Total Reported:</span>
                          <span className="tabular-nums">
                            {item.record.quantity.toLocaleString()} {unit}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2 text-[#64756A]">
                          <span>Reporting / Avail:</span>
                          <span className="tabular-nums text-right">
                            {item.record.referencePeriod ||
                              (item.record.availabilityPeriodEnd
                                ? `Until ${formatSafeDate(item.record.availabilityPeriodEnd)}`
                                : 'Flexible')}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2 text-[#64756A]">
                          <span>Last Verification:</span>
                          <span className="tabular-nums">
                            {formatSafeDate(item.record.validationDate, 'Pending')}
                          </span>
                        </div>
                      </div>

                      <div className="space-y-1 text-[10px]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold px-1.5 py-0.5 rounded bg-[#F7FAF7] border border-[#E2EAE3] text-[#1E3328]">
                            {precisionLabel}
                          </span>
                          {!isBuyerRole && (
                            <span className="text-[#64756A] tabular-nums">
                              {item.location.coordinates.lat.toFixed(4)},{' '}
                              {item.location.coordinates.lng.toFixed(4)}
                            </span>
                          )}
                        </div>
                        {item.sharedCoordCount > 1 && (
                          <p className="text-sky-800 bg-sky-50 px-1.5 py-0.5 rounded border border-sky-200">
                            Marker slightly offset ({item.sharedCoordCount} records in area)
                          </p>
                        )}
                      </div>

                      <div className="space-y-1.5 pt-1">
                        <Link
                          to={
                            isBuyerRole
                              ? `/listings/record/${item.record.id}`
                              : `/biomass-records?recordId=${item.record.id}`
                          }
                        >
                          <Button size="sm" className="w-full text-xs">
                            {isBuyerRole ? 'View Listing Details' : 'Open Validation & Record Details'}
                          </Button>
                        </Link>
                        {canManageMap && item.location && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="w-full text-xs"
                            icon={<Edit3 size={12} />}
                            onClick={() =>
                              openCoordinateEditor(
                                item.location!.id,
                                `${item.source?.name || 'Source'} (${fullLoc})`,
                                item.location!.coordinates
                              )
                            }
                          >
                            Update Coordinates
                          </Button>
                        )}
                      </div>
                    </div>
                  </Popup>
                </Marker>
              );
            })}
          </MapContainer>
        </div>
      </div>

      {/* Coordinator GPS Coordinate Editor Modal */}
      {editingLocId && canManageMap && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1E3328]/40 backdrop-blur-[1px] p-4">
          <Card className="w-full max-w-md bg-white shadow-xl">
            <CardHeader className="border-b border-[#E2EAE3] flex flex-row items-center justify-between pb-3">
              <CardTitle className="text-base">Update Source GPS Coordinates</CardTitle>
              <button
                type="button"
                onClick={() => setEditingLocId(null)}
                className="text-[#64756A] hover:text-[#1E3328] cursor-pointer"
              >
                <X size={18} />
              </button>
            </CardHeader>
            <CardContent className="p-5">
              <form onSubmit={handleSaveCoords} className="space-y-4">
                <p className="text-xs text-[#64756A]">
                  Location: <strong className="text-[#1E3328]">{editingLocLabel}</strong>
                </p>
                {coordError && (
                  <AlertBanner variant="error">{coordError}</AlertBanner>
                )}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#1E3328] mb-1">
                      Latitude *
                    </label>
                    <input
                      type="number"
                      step="any"
                      className="w-full h-10 px-3 border border-[#E2EAE3] rounded-lg text-sm tabular-nums"
                      placeholder="e.g. 8.4772"
                      value={latInput}
                      onChange={(e) => setLatInput(e.target.value)}
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#1E3328] mb-1">
                      Longitude *
                    </label>
                    <input
                      type="number"
                      step="any"
                      className="w-full h-10 px-3 border border-[#E2EAE3] rounded-lg text-sm tabular-nums"
                      placeholder="e.g. 124.6361"
                      value={lngInput}
                      onChange={(e) => setLngInput(e.target.value)}
                      required
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setEditingLocId(null)}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" size="sm" isLoading={isSavingCoords}>
                    Save Coordinates
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
};
