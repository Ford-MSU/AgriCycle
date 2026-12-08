import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { format } from 'date-fns';
import {
  ArrowRight,
  Layers,
  MapPin,
  MessageSquare,
  PackageSearch,
  Scale,
} from 'lucide-react';
import { InquiryStatus, Role } from '../types';
import { useAuth } from '../store/AuthContext';
import { useData } from '../store/DataContext';
import { buildBuyerEligibleListings } from '../utils/biomassRules';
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

export const BuyerDashboardView: React.FC = () => {
  const { user } = useAuth();
  const {
    records,
    sources,
    locations,
    inquiries,
    aggregationGroups,
    aggregationMembers,
    referenceData,
    getRecord,
    getSource,
    getAggregationGroup,
  } = useData();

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

  const totalEligibleTonnes = useMemo(() => {
    const sum = eligibleListings.reduce((acc, item) => acc + item.availableTonnes, 0);
    return Math.round(sum * 10) / 10;
  }, [eligibleListings]);

  const myInquiries = useMemo(() => {
    if (!user) return [];
    return inquiries
      .filter((i) => i.buyerUserId === user.id || i.buyerUserId === user.name)
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  }, [user, inquiries]);

  const activeInquiriesCount = useMemo(
    () =>
      myInquiries.filter(
        (i) =>
          i.status === InquiryStatus.SUBMITTED ||
          i.status === InquiryStatus.UNDER_REVIEW ||
          i.status === InquiryStatus.ACCEPTED ||
          i.status === InquiryStatus.ACKNOWLEDGED ||
          i.status === InquiryStatus.IN_DISCUSSION ||
          i.status === InquiryStatus.RESPONDED ||
          i.status === InquiryStatus.FOLLOW_UP
      ).length,
    [myInquiries]
  );

  if (!user || user.role !== Role.BUYER) return null;

  const getTargetLabel = (targetType: 'RECORD' | 'GROUP', targetId: string, biomassTypeId: string) => {
    const typeLabel = referenceData.find((r) => r.id === biomassTypeId)?.label || 'Biomass';
    if (targetType === 'GROUP') {
      const group = getAggregationGroup(targetId);
      return `${typeLabel} — ${group?.name || targetId}`;
    }
    const rec = getRecord(targetId);
    const src = rec ? getSource(rec.sourceId) : undefined;
    return `${typeLabel} — ${src?.name || targetId}`;
  };

  const asOfLabel = format(new Date(), 'MMM d, yyyy');

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-10">
      <PageHeader
        title={`Welcome, ${user.name}`}
        subtitle={`${user.organizationName ? `${user.organizationName} · ` : ''}Buyer Biomass Discovery & Non-Binding Inquiry Portal`}
        actions={
          <>
            <Link to="/listings">
              <Button size="sm" icon={<PackageSearch size={15} />}>
                Browse Biomass Listings
              </Button>
            </Link>
            <Link to="/map">
              <Button variant="outline" size="sm" icon={<MapPin size={15} />}>
                Open GIS Map
              </Button>
            </Link>
            <Link to="/inquiries">
              <Button variant="outline" size="sm" icon={<MessageSquare size={15} />}>
                My Inquiries
              </Button>
            </Link>
          </>
        }
      />

      <AlertBanner variant="info" title="Information-Based Inquiry Portal">
        Figures below reflect validated, current biomass listings eligible for inquiry as of {asOfLabel}. Submitting an inquiry is non-binding and does not reserve or deduct biomass quantities.
      </AlertBanner>

      {/* Buyer KPI Cards — derived strictly from buildBuyerEligibleListings */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-5">
        <KpiCard
          tone="green"
          label="Available Listings"
          value={eligibleListings.length.toLocaleString()}
          helperText={`Current validated individual & grouped listings (${asOfLabel})`}
          icon={<Layers size={20} />}
        />
        <KpiCard
          tone="default"
          label="Available Biomass Information"
          value={totalEligibleTonnes.toLocaleString()}
          unit="MT"
          helperText="Consolidated across compatible eligible listings"
          icon={<Scale size={20} />}
        />
        <KpiCard
          tone="amber"
          label="My Active Inquiries"
          value={activeInquiriesCount.toLocaleString()}
          helperText={`${myInquiries.length} total non-binding inquiries submitted`}
          icon={<MessageSquare size={20} />}
        />
      </div>

      {/* Quick Module Shortcuts */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Link
          to="/listings"
          className="group bg-white border border-[#E4E9E5] hover:border-[#146B4A] rounded-xl p-5 transition-colors flex items-start justify-between gap-3"
        >
          <div className="space-y-1">
            <p className="font-semibold text-sm text-[#1F2933] group-hover:text-[#146B4A]">
              Biomass Listings
            </p>
            <p className="text-xs text-[#647067] leading-relaxed">
              Search and filter validated biomass availability by feedstock, condition, period, and location.
            </p>
          </div>
          <ArrowRight size={16} className="text-[#647067] group-hover:text-[#146B4A] shrink-0 mt-1" />
        </Link>

        <Link
          to="/map"
          className="group bg-white border border-[#E4E9E5] hover:border-[#146B4A] rounded-xl p-5 transition-colors flex items-start justify-between gap-3"
        >
          <div className="space-y-1">
            <p className="font-semibold text-sm text-[#1F2933] group-hover:text-[#146B4A]">
              Explore GIS Map
            </p>
            <p className="text-xs text-[#647067] leading-relaxed">
              Inspect permitted barangay and municipality distribution across the Philippines.
            </p>
          </div>
          <ArrowRight size={16} className="text-[#647067] group-hover:text-[#146B4A] shrink-0 mt-1" />
        </Link>

        <Link
          to="/inquiries"
          className="group bg-white border border-[#E4E9E5] hover:border-[#146B4A] rounded-xl p-5 transition-colors flex items-start justify-between gap-3"
        >
          <div className="space-y-1">
            <p className="font-semibold text-sm text-[#1F2933] group-hover:text-[#146B4A]">
              My Inquiries
            </p>
            <p className="text-xs text-[#647067] leading-relaxed">
              Follow Coordinator responses, status history, and coordination notes on your requests.
            </p>
          </div>
          <ArrowRight size={16} className="text-[#647067] group-hover:text-[#146B4A] shrink-0 mt-1" />
        </Link>
      </div>

      {/* Two-Column Operational Split: Eligible Listings Preview & Recent Inquiry Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        <Card className="flex flex-col">
          <CardHeader className="border-b border-[#E4E9E5] pb-4 flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">Eligible Biomass Listings</CardTitle>
              <CardDescription>
                Current validated availability ready for non-binding buyer inquiries.
              </CardDescription>
            </div>
            <Link
              to="/listings"
              className="text-xs font-semibold text-[#146B4A] hover:underline whitespace-nowrap shrink-0"
            >
              View All &rarr;
            </Link>
          </CardHeader>
          <CardContent className="pt-4 flex-1">
            {eligibleListings.length === 0 ? (
              <EmptyState
                icon={<PackageSearch size={20} />}
                title="No eligible listings available"
                description="Validated, current biomass records open for external inquiries will appear here."
              />
            ) : (
              <div className="divide-y divide-[#E4E9E5]">
                {eligibleListings.slice(0, 5).map((item) => (
                  <div
                    key={item.id}
                    className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-[#1F2933] truncate">
                        {item.title}
                      </p>
                      <p className="text-xs text-[#647067] truncate mt-0.5">
                        {item.sourceDisplayName} &middot; {item.generalizedLocation}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right">
                        {item.isQuantityEstablished && item.remainingQuantity !== null ? (
                          <p className="text-sm font-bold text-[#146B4A] tabular-nums">
                            {item.remainingQuantity.toLocaleString()} {item.unitLabel}
                          </p>
                        ) : (
                          <p className="text-xs text-[#647067]">Not Established</p>
                        )}
                        <p className="text-[11px] text-[#647067]">{item.conditionLabel}</p>
                      </div>
                      <Link to={`/listings/${item.isGroup ? 'group' : 'record'}/${item.id}`}>
                        <Button variant="outline" size="sm">
                          View
                        </Button>
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="flex flex-col">
          <CardHeader className="border-b border-[#E4E9E5] pb-4 flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">Recent Inquiry Activity</CardTitle>
              <CardDescription>
                Latest updates across your submitted non-binding inquiries.
              </CardDescription>
            </div>
            <Link
              to="/inquiries"
              className="text-xs font-semibold text-[#146B4A] hover:underline whitespace-nowrap shrink-0"
            >
              View All &rarr;
            </Link>
          </CardHeader>
          <CardContent className="pt-4 flex-1">
            {myInquiries.length === 0 ? (
              <EmptyState
                icon={<MessageSquare size={20} />}
                title="No inquiries submitted yet"
                description="Browse eligible biomass listings and submit a non-binding inquiry to begin coordination."
                action={
                  <Link to="/listings">
                    <Button size="sm">Browse Listings</Button>
                  </Link>
                }
              />
            ) : (
              <div className="divide-y divide-[#E4E9E5]">
                {myInquiries.slice(0, 5).map((inq) => {
                  const unitLabel =
                    referenceData.find((r) => r.id === inq.requestedUnit)?.label || '';
                  return (
                    <div
                      key={inq.id}
                      className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-sm text-[#1F2933] truncate">
                          {getTargetLabel(inq.targetType, inq.targetId, inq.biomassTypeId)}
                        </p>
                        <p className="text-xs text-[#647067] mt-0.5 tabular-nums">
                          Requested: {inq.requestedQuantity.toLocaleString()} {unitLabel} &middot;{' '}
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
      </div>
    </div>
  );
};
