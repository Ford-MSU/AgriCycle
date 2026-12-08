import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { format } from 'date-fns';
import { Layers, MapPin, PackageSearch } from 'lucide-react';
import { Location } from '../types';
import { useAuth } from '../store/AuthContext';
import { useData } from '../store/DataContext';
import { LocationFilterSelects } from '../components/LocationSelector';
import { normalizeRegionName } from '../utils/philippineLocations';
import { buildBuyerEligibleListings, BuyerListingItem } from '../utils/biomassRules';
import { PageHeader } from '../components/ui/PageHeader';
import { AlertBanner } from '../components/ui/AlertBanner';
import { SearchBar } from '../components/ui/SearchBar';
import { FilterPanel } from '../components/ui/FilterPanel';
import { DataTable, DataTableColumn } from '../components/ui/DataTable';
import { StatusBadge } from '../components/ui/StatusBadge';
import { Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/EmptyState';
import { LoadingState } from '../components/ui/LoadingState';

const formatSafeDate = (iso?: string, fallback = 'Flexible') => {
  if (!iso) return fallback;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? fallback : format(d, 'MMM d, yyyy');
};

type AvailabilityPeriodFilter = 'ALL' | 'ACTIVE_NOW' | 'EXPIRING_30D' | 'FLEXIBLE';

export const BiomassListings: React.FC = () => {
  const { user } = useAuth();
  const {
    records,
    sources,
    locations,
    aggregationGroups,
    aggregationMembers,
    referenceData,
    isLoading,
    getBiomassTypes,
  } = useData();

  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [periodFilter, setPeriodFilter] = useState<AvailabilityPeriodFilter>('ALL');
  const [conditionFilter, setConditionFilter] = useState('ALL');
  const [locationFilter, setLocationFilter] = useState({
    region: 'ALL',
    province: 'ALL',
    city: 'ALL',
    barangay: 'ALL',
  });

  // Centralized eligibility + non-double-counting + compatibility rules (shared with Buyer Dashboard)
  const eligibleListings = useMemo(
    () =>
      buildBuyerEligibleListings({
        records,
        sources,
        locations,
        aggregationGroups,
        aggregationMembers,
        referenceData,
      }),
    [records, sources, locations, aggregationGroups, aggregationMembers, referenceData]
  );

  const availableLocations = useMemo(() => {
    const locMap = new Map<string, Location>();
    eligibleListings.forEach((item) => {
      item.locationsList.forEach((loc) => {
        if (loc) locMap.set(loc.id, loc);
      });
    });
    return Array.from(locMap.values());
  }, [eligibleListings]);

  const conditionOptions = useMemo(() => {
    const set = new Set<string>();
    eligibleListings.forEach((item) => {
      if (item.conditionLabel && item.conditionLabel !== 'Not specified') {
        set.add(item.conditionLabel);
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [eligibleListings]);

  const hasLocationFilter =
    locationFilter.region !== 'ALL' ||
    locationFilter.province !== 'ALL' ||
    locationFilter.city !== 'ALL' ||
    locationFilter.barangay !== 'ALL';

  const hasActiveFilters =
    searchTerm.trim() !== '' ||
    typeFilter !== 'ALL' ||
    periodFilter !== 'ALL' ||
    conditionFilter !== 'ALL' ||
    hasLocationFilter;

  const resetAllFilters = () => {
    setSearchTerm('');
    setTypeFilter('ALL');
    setPeriodFilter('ALL');
    setConditionFilter('ALL');
    setLocationFilter({ region: 'ALL', province: 'ALL', city: 'ALL', barangay: 'ALL' });
  };

  const filteredListings = useMemo(() => {
    const nowMs = Date.now();
    const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
    const term = searchTerm.trim().toLowerCase();

    return eligibleListings.filter((listing) => {
      const matchesSearch =
        !term ||
        listing.title.toLowerCase().includes(term) ||
        listing.sourceDisplayName.toLowerCase().includes(term) ||
        listing.generalizedLocation.toLowerCase().includes(term) ||
        listing.region.toLowerCase().includes(term);

      const matchesType = typeFilter === 'ALL' || listing.biomassTypeId === typeFilter;

      const matchesCondition =
        conditionFilter === 'ALL' || listing.conditionLabel === conditionFilter;

      let matchesPeriod = true;
      if (periodFilter === 'ACTIVE_NOW') {
        const startMs = listing.availableFrom ? new Date(listing.availableFrom).getTime() : null;
        const endMs = listing.availableTo ? new Date(listing.availableTo).getTime() : null;
        matchesPeriod =
          (startMs === null || Number.isNaN(startMs) || startMs <= nowMs) &&
          (endMs === null || Number.isNaN(endMs) || endMs >= nowMs);
      } else if (periodFilter === 'EXPIRING_30D') {
        const endMs = listing.availableTo ? new Date(listing.availableTo).getTime() : null;
        matchesPeriod =
          endMs !== null && !Number.isNaN(endMs) && endMs >= nowMs && endMs - nowMs <= thirtyDaysMs;
      } else if (periodFilter === 'FLEXIBLE') {
        matchesPeriod = !listing.availableFrom && !listing.availableTo;
      }

      let matchesLocation = true;
      if (hasLocationFilter) {
        matchesLocation = listing.locationsList.some(
          (loc) =>
            (locationFilter.region === 'ALL' ||
              normalizeRegionName(loc.region) === locationFilter.region) &&
            (locationFilter.province === 'ALL' || loc.province === locationFilter.province) &&
            (locationFilter.city === 'ALL' || loc.city === locationFilter.city) &&
            (locationFilter.barangay === 'ALL' || loc.barangay === locationFilter.barangay)
        );
      }

      return matchesSearch && matchesType && matchesCondition && matchesPeriod && matchesLocation;
    });
  }, [
    eligibleListings,
    searchTerm,
    typeFilter,
    conditionFilter,
    periodFilter,
    hasLocationFilter,
    locationFilter,
  ]);

  if (!user) return null;

  const columns: DataTableColumn<BuyerListingItem>[] = [
    {
      key: 'type',
      header: 'Biomass Type',
      render: (listing) => (
        <div className="space-y-0.5 min-w-[160px]">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-[#1E3328]">{listing.title}</span>
            {listing.isGroup && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[#EAF4EC] text-[#146B4A] border border-[#C3DFC8] text-[11px] font-semibold">
                <Layers size={11} />
                Aggregated
              </span>
            )}
          </div>
          <p className="text-xs text-[#64756A]">Condition: {listing.conditionLabel}</p>
        </div>
      ),
    },
    {
      key: 'source',
      header: 'Source',
      render: (listing) => (
        <div className="min-w-[140px]">
          <p className="font-medium text-[#1E3328]">{listing.sourceDisplayName}</p>
          <p className="text-xs text-[#64756A]">{listing.sourceCategory}</p>
        </div>
      ),
    },
    {
      key: 'location',
      header: 'Generalized Location',
      render: (listing) => (
        <div className="min-w-[160px] flex items-start gap-1.5 text-xs text-[#1E3328]">
          <MapPin size={13} className="text-[#006B45] shrink-0 mt-0.5" />
          <span>{listing.generalizedLocation}</span>
        </div>
      ),
    },
    {
      key: 'quantity',
      header: 'Available Quantity',
      render: (listing) =>
        listing.isQuantityEstablished && listing.remainingQuantity !== null ? (
          <div className="tabular-nums whitespace-nowrap">
            <span className="font-bold text-[#146B4A]">
              {listing.remainingQuantity.toLocaleString()}
            </span>{' '}
            <span className="text-xs text-[#64756A] font-medium">{listing.unitLabel}</span>
          </div>
        ) : (
          <span className="text-xs font-medium text-[#64756A]">Not Established</span>
        ),
    },
    {
      key: 'period',
      header: 'Availability Period',
      render: (listing) => (
        <span className="text-xs text-[#64756A] tabular-nums whitespace-nowrap">
          {listing.availableFrom && listing.availableTo
            ? `${formatSafeDate(listing.availableFrom)} – ${formatSafeDate(listing.availableTo)}`
            : listing.availableFrom
            ? `From ${formatSafeDate(listing.availableFrom)}`
            : listing.availableTo
            ? `Until ${formatSafeDate(listing.availableTo)}`
            : 'Flexible'}
        </span>
      ),
    },
    {
      key: 'verified',
      header: 'Last Verified',
      render: (listing) => (
        <span className="text-xs text-[#64756A] tabular-nums whitespace-nowrap">
          {formatSafeDate(listing.lastVerifiedDate, 'Not Recorded')}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (listing) => (
        <div className="flex flex-wrap gap-1.5 min-w-[150px]">
          <StatusBadge status={listing.validationStatus} />
          <StatusBadge status={listing.availabilityStatus} />
        </div>
      ),
    },
    {
      key: 'action',
      header: 'Action',
      align: 'right',
      render: (listing) => (
        <Link to={`/listings/${listing.isGroup ? 'group' : 'record'}/${listing.id}`}>
          <Button variant="outline" size="sm">
            View Details
          </Button>
        </Link>
      ),
    },
  ];

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-10">
      <PageHeader
        title="Biomass Listings"
        subtitle="Discover validated, current biomass availability eligible for non-binding coordination inquiries."
        actions={
          <Link to="/map">
            <Button variant="outline" size="sm" icon={<MapPin size={15} />}>
              View on GIS Map
            </Button>
          </Link>
        }
      />

      <AlertBanner variant="info" title="Information Purpose & Non-Binding Inquiries">
        Quantities displayed represent validated remaining reported information only—not guaranteed physical stock. Submitting an inquiry does not reserve or deduct biomass quantities or create a commercial contract.
      </AlertBanner>

      <FilterPanel
        title="Search & Filter Eligible Listings"
        hasActiveFilters={hasActiveFilters}
        onReset={resetAllFilters}
      >
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="lg:col-span-2">
            <SearchBar
              value={searchTerm}
              onChange={setSearchTerm}
              placeholder="Search by biomass type, source label, barangay, city, or province..."
              ariaLabel="Search biomass listings"
            />
          </div>

          <div>
            <select
              aria-label="Filter by Biomass Type"
              className="w-full h-10 px-3 text-sm border border-[#E2EAE3] rounded-lg bg-white text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
            >
              <option value="ALL">All Biomass Types</option>
              {getBiomassTypes().map((bt) => (
                <option key={bt.id} value={bt.id}>
                  {bt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <select
              aria-label="Filter by Availability Period"
              className="w-full h-10 px-2.5 text-sm border border-[#E2EAE3] rounded-lg bg-white text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
              value={periodFilter}
              onChange={(e) => setPeriodFilter(e.target.value as AvailabilityPeriodFilter)}
            >
              <option value="ALL">All Periods</option>
              <option value="ACTIVE_NOW">Active Now</option>
              <option value="EXPIRING_30D">Within 30 Days</option>
              <option value="FLEXIBLE">Flexible Period</option>
            </select>

            <select
              aria-label="Filter by Condition"
              className="w-full h-10 px-2.5 text-sm border border-[#E2EAE3] rounded-lg bg-white text-[#1E3328] focus:outline-none focus:ring-2 focus:ring-[#006B45]"
              value={conditionFilter}
              onChange={(e) => setConditionFilter(e.target.value)}
            >
              <option value="ALL">All Conditions</option>
              {conditionOptions.map((cond) => (
                <option key={cond} value={cond}>
                  {cond}
                </option>
              ))}
            </select>
          </div>
        </div>

        {availableLocations.length > 0 && (
          <div className="pt-3 mt-3 border-t border-[#E2EAE3]">
            <p className="text-xs font-semibold text-[#64756A] uppercase tracking-wider mb-2">
              Filter by Location
            </p>
            <LocationFilterSelects
              locations={availableLocations}
              value={locationFilter}
              onChange={setLocationFilter}
            />
          </div>
        )}
      </FilterPanel>

      <div className="flex items-center justify-between text-xs text-[#64756A]">
        <span className="tabular-nums">
          Showing <strong className="text-[#1E3328]">{filteredListings.length}</strong> of{' '}
          <strong className="text-[#1E3328]">{eligibleListings.length}</strong> eligible listings
        </span>
        <span>Validated &middot; Current &middot; Externally Available</span>
      </div>

      {isLoading && eligibleListings.length === 0 ? (
        <LoadingState label="Loading eligible biomass listings..." />
      ) : (
        <DataTable
          columns={columns}
          data={filteredListings}
          keyExtractor={(item) => `${item.isGroup ? 'group' : 'record'}-${item.id}`}
          emptyState={
            <EmptyState
              icon={<PackageSearch size={22} />}
              title="No matching eligible listings"
              description="Only validated, current biomass listings with compatible availability information are shown here. Try adjusting or resetting your filters."
              action={
                hasActiveFilters ? (
                  <Button variant="outline" size="sm" onClick={resetAllFilters}>
                    Reset All Filters
                  </Button>
                ) : undefined
              }
            />
          }
        />
      )}
    </div>
  );
};
