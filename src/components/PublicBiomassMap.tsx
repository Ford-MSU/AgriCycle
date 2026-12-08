import React, { useMemo, useState } from 'react';
import { MapContainer, TileLayer, Marker, Popup } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { SafeMapController } from './SafeMapController';
import L from 'leaflet';
import { format } from 'date-fns';
import { Filter, MapPin, RotateCcw, Shield } from 'lucide-react';
import { BiomassRecord, BiomassSource, Location, ReferenceData } from '../types';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/Card';
import { Button } from './ui/Button';
import { StatusBadge } from './ui/StatusBadge';
import { LocationFilterSelects } from './LocationSelector';
import { formatLocationHierarchy, normalizeRegionName } from '../utils/philippineLocations';
import { evaluateRecordEligibility, isPubliclyVisibleRecord } from '../utils/biomassRules';

delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

const PUBLIC_MARKER_ICON = L.divIcon({
  className: 'custom-leaflet-marker',
  html: `<div style="width:20px;height:20px;border-radius:9999px;background:#146B4A;border:2.5px solid #FFFFFF;box-shadow:0 2px 6px rgba(0,45,28,0.35);"></div>`,
  iconSize: [20, 20],
  iconAnchor: [10, 10],
  popupAnchor: [0, -10],
});

const DEFAULT_CENTER: [number, number] = [8.9475, 125.5406]; // Initial Mindanao coverage baseline
const DEFAULT_ZOOM = 10;

interface PublicBiomassMapProps {
  records: BiomassRecord[];
  sources: BiomassSource[];
  locations: Location[];
  referenceData: ReferenceData[];
}

/**
 * Generalizes exact site coordinates to a ~1.1 km barangay-area centroid grid
 * so precise private farm or establishment coordinates are never exposed publicly.
 */
function generalizeCoordinates(
  lat: number,
  lng: number,
  precision?: Location['coordinatePrecision']
): [number, number] {
  if (precision === 'BARANGAY_CENTROID') {
    return [Math.round(lat * 100) / 100, Math.round(lng * 100) / 100];
  }
  return [Math.round(lat * 100) / 100, Math.round(lng * 100) / 100];
}

export const PublicBiomassMap: React.FC<PublicBiomassMapProps> = ({
  records,
  sources,
  locations,
  referenceData,
}) => {
  const [selectedType, setSelectedType] = useState<string>('ALL');
  const [locationFilter, setLocationFilter] = useState({
    region: 'ALL',
    province: 'ALL',
    city: 'ALL',
    barangay: 'ALL',
  });
  const [resetCounter, setResetCounter] = useState(0);

  const publicRecords = useMemo(
    () => records.filter((r) => isPubliclyVisibleRecord(r)),
    [records]
  );

  const biomassTypes = useMemo(
    () => referenceData.filter((r) => r.category === 'BIOMASS_TYPE' && r.isActive),
    [referenceData]
  );

  const sourceMap = useMemo(() => new Map(sources.map((s) => [s.id, s])), [sources]);
  const locationMap = useMemo(() => new Map(locations.map((l) => [l.id, l])), [locations]);

  const availableLocations = useMemo(() => {
    const map = new Map<string, Location>();
    publicRecords.forEach((rec) => {
      const src = sourceMap.get(rec.sourceId);
      const loc = locationMap.get(src?.locationId || rec.locationId);
      if (loc) map.set(loc.id, loc);
    });
    return Array.from(map.values());
  }, [publicRecords, sourceMap, locationMap]);

  const filteredItems = useMemo(() => {
    return publicRecords
      .filter((rec) => selectedType === 'ALL' || rec.biomassTypeId === selectedType)
      .map((record) => {
        const source = sourceMap.get(record.sourceId);
        const location = locationMap.get(source?.locationId || record.locationId);
        const eligibility = evaluateRecordEligibility(record, referenceData, source, location);
        return { record, source, location, eligibility };
      })
      .filter(({ location }) => {
        const hasFilter =
          locationFilter.region !== 'ALL' ||
          locationFilter.province !== 'ALL' ||
          locationFilter.city !== 'ALL' ||
          locationFilter.barangay !== 'ALL';
        if (!hasFilter) return true;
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
  }, [publicRecords, selectedType, locationFilter, sourceMap, locationMap, referenceData]);

  const mappedMarkers = useMemo(() => {
    const withCoords = filteredItems.filter(
      (item) =>
        item.location?.coordinates &&
        Number.isFinite(item.location.coordinates.lat) &&
        Number.isFinite(item.location.coordinates.lng)
    );

    const coordCounts = new Map<string, number>();
    withCoords.forEach((item) => {
      const [gLat, gLng] = generalizeCoordinates(
        item.location!.coordinates!.lat,
        item.location!.coordinates!.lng,
        item.location!.coordinatePrecision
      );
      const k = `${gLat.toFixed(2)},${gLng.toFixed(2)}`;
      coordCounts.set(k, (coordCounts.get(k) || 0) + 1);
    });

    const seen = new Map<string, number>();
    return withCoords.map((item) => {
      const [gLat, gLng] = generalizeCoordinates(
        item.location!.coordinates!.lat,
        item.location!.coordinates!.lng,
        item.location!.coordinatePrecision
      );
      const k = `${gLat.toFixed(2)},${gLng.toFixed(2)}`;
      const count = coordCounts.get(k) || 1;
      const idx = seen.get(k) || 0;
      seen.set(k, idx + 1);

      let displayLat = gLat;
      let displayLng = gLng;
      if (count > 1) {
        const angle = (2 * Math.PI * idx) / count;
        const radius = 0.0022;
        displayLat = gLat + radius * Math.cos(angle);
        displayLng = gLng + radius * Math.sin(angle);
      }

      return {
        ...item,
        position: [displayLat, displayLng] as [number, number],
      };
    });
  }, [filteredItems]);

  const unmappedCount = filteredItems.length - mappedMarkers.length;
  const points = useMemo(() => mappedMarkers.map((m) => m.position), [mappedMarkers]);
  const fitKey = `${mappedMarkers.map((m) => m.record.id).join('|')}-${selectedType}-${locationFilter.region}-${locationFilter.province}-${locationFilter.city}-${locationFilter.barangay}`;

  const hasLocationFilter =
    locationFilter.region !== 'ALL' ||
    locationFilter.province !== 'ALL' ||
    locationFilter.city !== 'ALL' ||
    locationFilter.barangay !== 'ALL';

  const handleReset = () => {
    setSelectedType('ALL');
    setLocationFilter({ region: 'ALL', province: 'ALL', city: 'ALL', barangay: 'ALL' });
    setResetCounter((c) => c + 1);
  };

  return (
    <Card className="overflow-hidden">
      <CardHeader className="border-b border-[#E2EAE3] pb-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <CardTitle className="flex items-center gap-2 text-lg">
            <MapPin size={19} className="text-[#146B4A]" />
            Public Biomass Distribution Map
          </CardTitle>
          <CardDescription className="mt-1">
            Generalized barangay-level distribution across the Philippines. Areas without markers currently have no approved public records.
          </CardDescription>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <span className="text-xs font-medium text-[#64756A] tabular-nums whitespace-nowrap">
            {mappedMarkers.length} generalized {mappedMarkers.length === 1 ? 'area' : 'areas'} shown
          </span>
          <Button variant="outline" size="sm" icon={<RotateCcw size={13} />} onClick={handleReset}>
            Reset View
          </Button>
        </div>
      </CardHeader>

      <CardContent className="p-0">
        <div className="grid grid-cols-1 lg:grid-cols-12">
          {/* Map Filters Column */}
          <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-[#E2EAE3] bg-[#F7F9F7] p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#1F2933] flex items-center gap-1.5">
                <Filter size={13} className="text-[#146B4A]" /> Filter Distribution
              </span>
              {(hasLocationFilter || selectedType !== 'ALL') && (
                <button
                  type="button"
                  onClick={handleReset}
                  className="text-xs font-semibold text-[#146B4A] hover:underline cursor-pointer"
                >
                  Clear all
                </button>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#647067] uppercase tracking-wider mb-1.5">
                Biomass Type
              </label>
              <select
                value={selectedType}
                onChange={(e) => setSelectedType(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-[#E4E9E5] bg-white text-sm text-[#1F2933] focus:outline-none focus:ring-2 focus:ring-[#146B4A]"
              >
                <option value="ALL">All Biomass Types</option>
                {biomassTypes.map((bt) => (
                  <option key={bt.id} value={bt.id}>
                    {bt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="pt-2 border-t border-[#E4E9E5]">
              <LocationFilterSelects
                locations={availableLocations}
                value={locationFilter}
                onChange={setLocationFilter}
                compact
              />
            </div>

            <div className="pt-3 border-t border-[#E4E9E5] space-y-2.5 text-xs text-[#647067]">
              <div className="flex items-start gap-2 text-[#1F2933]">
                <Shield size={14} className="text-[#146B4A] shrink-0 mt-0.5" />
                <p className="leading-relaxed">
                  <strong>Privacy Protection:</strong> Markers display generalized barangay areas only. Private coordinates, source contacts, and internal validation notes are hidden.
                </p>
              </div>
              {unmappedCount > 0 && (
                <div className="p-2.5 rounded-lg bg-[#FFF7E2] border border-[#F5DA8A] text-[#8F6500]">
                  <span className="font-semibold tabular-nums">{unmappedCount}</span> approved{' '}
                  {unmappedCount === 1 ? 'record is' : 'records are'} listed in the summary table without public map coordinates.
                </div>
              )}
            </div>
          </div>

          {/* Interactive Leaflet Map Canvas */}
          <div className="lg:col-span-8 h-[380px] sm:h-[440px] bg-[#EAF5EF]/40 relative">
            <MapContainer
              center={DEFAULT_CENTER}
              zoom={DEFAULT_ZOOM}
              minZoom={5}
              maxZoom={14}
              scrollWheelZoom={false}
              zoomAnimation={false}
              markerZoomAnimation={false}
              className="w-full h-full"
            >
              <TileLayer
                url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
                attribution='Map data &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>'
                maxZoom={19}
              />
              <SafeMapController
                points={points}
                fitKey={fitKey}
                resetCounter={resetCounter}
                defaultCenter={DEFAULT_CENTER}
                defaultZoom={DEFAULT_ZOOM}
                singlePointZoom={12}
                fitBoundsPadding={[40, 40]}
                fitBoundsMaxZoom={12}
                resetMode="fitOrDefault"
              />

              {mappedMarkers.map((item, idx) => {
                const typeLabel =
                  referenceData.find((r) => r.id === item.record.biomassTypeId)?.label || 'Biomass';
                const fullLoc = formatLocationHierarchy(item.location);
                const { validationStatus, availabilityStatus, recordCurrency, remainingQuantity } =
                  item.eligibility;

                return (
                  <Marker
                    key={`${item.record.id}-${idx}`}
                    position={item.position}
                    icon={PUBLIC_MARKER_ICON}
                  >
                    <Popup className="agricycle-popup">
                      <div className="p-1 min-w-[230px] text-[#1F2933] space-y-2">
                        <div className="flex items-center flex-wrap gap-1.5">
                          <StatusBadge status={validationStatus} />
                          <StatusBadge status={availabilityStatus} />
                          {recordCurrency !== 'Current' && <StatusBadge status={recordCurrency} />}
                        </div>

                        <div>
                          <h4 className="font-bold text-sm text-[#1F2933]">{typeLabel}</h4>
                          <p className="text-xs text-[#647067] mt-0.5">
                            {item.source?.type || 'Approved Source Category'} &middot; Generalized Area
                          </p>
                          <p className="text-xs font-medium text-[#1F2933] mt-1 pb-2 border-b border-[#E4E9E5]">
                            {fullLoc}
                          </p>
                        </div>

                        <div className="space-y-1 text-xs">
                          <p>
                            <span className="text-[#647067]">Remaining Reported:</span>{' '}
                            {remainingQuantity.isEstablished && remainingQuantity.quantity !== null ? (
                              <span className="font-bold text-[#146B4A] tabular-nums">
                                {remainingQuantity.quantity.toLocaleString()} {remainingQuantity.unitLabel}
                              </span>
                            ) : (
                              <span className="font-medium text-[#647067]">Not Established</span>
                            )}
                          </p>
                          <p>
                            <span className="text-[#647067]">Condition:</span>{' '}
                            <span className="font-medium">{item.record.condition}</span>
                          </p>
                          <p className="text-[11px] text-[#647067]">
                            Updated:{' '}
                            {item.record.lastUpdatedDate &&
                            !Number.isNaN(new Date(item.record.lastUpdatedDate).getTime())
                              ? format(new Date(item.record.lastUpdatedDate), 'MMM d, yyyy')
                              : 'N/A'}
                          </p>
                        </div>
                      </div>
                    </Popup>
                  </Marker>
                );
              })}
            </MapContainer>
          </div>
        </div>
      </CardContent>
    </Card>
  );
};
