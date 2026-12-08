import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { format } from 'date-fns';
import {
  AlertCircle,
  Ban,
  Building2,
  CheckCircle2,
  Clock,
  ExternalLink,
  MapPin,
  MessageSquare,
  Send,
  User as UserIcon,
  X,
} from 'lucide-react';
import { Role, InquiryStatus, Inquiry, InquiryMessage } from '../types';
import { useAuth } from '../store/AuthContext';
import { useData } from '../store/DataContext';
import { getRoleShortName, hasPermission, Permission } from '../utils/rbac';
import { formatLocationHierarchy } from '../utils/philippineLocations';
import { PageHeader } from '../components/ui/PageHeader';
import { Card } from '../components/ui/Card';
import { Button } from '../components/ui/Button';
import { StatusBadge } from '../components/ui/StatusBadge';
import { AlertBanner } from '../components/ui/AlertBanner';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { EmptyState } from '../components/ui/EmptyState';
import { LoadingState } from '../components/ui/LoadingState';

const safeFormatDate = (iso?: string, fmt = 'MMM d, yyyy'): string => {
  if (!iso) return 'N/A';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? 'N/A' : format(d, fmt);
};

export const Inquiries: React.FC = () => {
  const { user } = useAuth();
  const {
    inquiries,
    referenceData,
    profiles,
    isLoading,
    getRecord,
    getSource,
    getLocation,
    getAggregationGroup,
    updateInquiryStatus,
    getInquiryMessages,
    addInquiryMessage,
  } = useData();

  const [selectedInquiryId, setSelectedInquiryId] = useState<string | null>(null);
  const [chatInput, setChatInput] = useState('');
  const [isSendingMessage, setIsSendingMessage] = useState(false);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [actionError, setActionError] = useState('');
  const [activeTab, setActiveTab] = useState<'CHAT' | 'DETAILS'>('CHAT');

  const [isWithdrawModalOpen, setIsWithdrawModalOpen] = useState(false);
  const [isDeclineModalOpen, setIsDeclineModalOpen] = useState(false);
  const [declineReason, setDeclineReason] = useState('');

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const chatInputRef = useRef<HTMLInputElement>(null);

  // Buyers see own inquiries only; Coordinators see all relevant inquiries.
  const visibleInquiries = useMemo(() => {
    if (!user) return [];
    if (user.role === Role.BUYER) {
      return inquiries
        .filter((i) => i.buyerUserId === user.id || i.buyerUserId === user.name)
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    }
    if (user.role === Role.COORDINATOR) {
      return [...inquiries].sort(
        (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
      );
    }
    return [];
  }, [user, inquiries]);

  useEffect(() => {
    if (!selectedInquiryId && visibleInquiries.length > 0) {
      setSelectedInquiryId(visibleInquiries[0].id);
    } else if (
      selectedInquiryId &&
      !visibleInquiries.some((i) => i.id === selectedInquiryId)
    ) {
      setSelectedInquiryId(visibleInquiries[0]?.id || null);
    }
  }, [visibleInquiries, selectedInquiryId]);

  const selectedInquiry: Inquiry | null =
    visibleInquiries.find((i) => i.id === selectedInquiryId) || null;

  const currentMessages: InquiryMessage[] = selectedInquiry
    ? getInquiryMessages(selectedInquiry.id)
    : [];

  useEffect(() => {
    setActionError('');
  }, [selectedInquiryId]);

  useEffect(() => {
    if (activeTab === 'CHAT') {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [currentMessages.length, selectedInquiryId, activeTab]);

  if (!user) return null;

  const canRespondToInquiries = hasPermission(user.role, Permission.RESPOND_TO_INQUIRIES);
  const isOwnerBuyer =
    user.role === Role.BUYER &&
    selectedInquiry !== null &&
    (selectedInquiry.buyerUserId === user.id || selectedInquiry.buyerUserId === user.name);

  const isChatEnabled =
    selectedInquiry?.status === InquiryStatus.ACCEPTED ||
    selectedInquiry?.status === InquiryStatus.IN_DISCUSSION ||
    selectedInquiry?.status === InquiryStatus.ACKNOWLEDGED ||
    selectedInquiry?.status === InquiryStatus.RESPONDED ||
    selectedInquiry?.status === InquiryStatus.FOLLOW_UP;

  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!chatInput.trim() || !selectedInquiry || !isChatEnabled) return;

    setIsSendingMessage(true);
    setActionError('');
    try {
      await addInquiryMessage(selectedInquiry.id, chatInput.trim());
      setChatInput('');
    } catch (err: any) {
      setActionError(err?.message || 'Failed to send note.');
    } finally {
      setIsSendingMessage(false);
    }
  };

  const handleAcceptInquiry = async () => {
    if (!selectedInquiry || !canRespondToInquiries) return;
    setIsUpdatingStatus(true);
    setActionError('');
    try {
      await updateInquiryStatus(
        selectedInquiry.id,
        InquiryStatus.ACCEPTED,
        `Non-binding inquiry accepted by ${user.name} (${getRoleShortName(user.role)}).`
      );
      setActiveTab('CHAT');
      setTimeout(() => {
        chatInputRef.current?.focus();
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 100);
    } catch (err: any) {
      setActionError(err?.message || 'Failed to accept inquiry.');
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleDeclineConfirm = async () => {
    if (!selectedInquiry || !canRespondToInquiries) return;
    setIsUpdatingStatus(true);
    setActionError('');
    try {
      await updateInquiryStatus(
        selectedInquiry.id,
        InquiryStatus.DECLINED,
        declineReason.trim() || 'Inquiry declined by LGU Biomass Coordinator.'
      );
      setIsDeclineModalOpen(false);
      setDeclineReason('');
    } catch (err: any) {
      setActionError(err?.message || 'Failed to decline inquiry.');
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleWithdrawConfirm = async () => {
    if (!selectedInquiry || !isOwnerBuyer) return;
    setIsUpdatingStatus(true);
    setActionError('');
    try {
      await updateInquiryStatus(
        selectedInquiry.id,
        InquiryStatus.WITHDRAWN,
        'Inquiry withdrawn by buyer.'
      );
      setIsWithdrawModalOpen(false);
    } catch (err: any) {
      setActionError(err?.message || 'Failed to withdraw inquiry.');
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const getTargetTitle = (inq: Inquiry) => {
    const typeLabel = referenceData.find((r) => r.id === inq.biomassTypeId)?.label || 'Biomass';
    if (inq.targetType === 'RECORD') {
      const rec = getRecord(inq.targetId);
      const source = rec ? getSource(rec.sourceId) : null;
      return `${typeLabel} — ${source?.name || inq.targetId}`;
    }
    const group = getAggregationGroup(inq.targetId);
    return `${typeLabel} Group — ${group?.name || inq.targetId}`;
  };

  const targetRecord =
    selectedInquiry && selectedInquiry.targetType === 'RECORD'
      ? getRecord(selectedInquiry.targetId)
      : undefined;
  const targetSource = targetRecord ? getSource(targetRecord.sourceId) : undefined;
  const sourceLocation = targetSource
    ? getLocation(targetSource.locationId)
    : targetRecord
    ? getLocation(targetRecord.locationId)
    : undefined;

  const isTerminalStatus =
    selectedInquiry?.status === InquiryStatus.CLOSED ||
    selectedInquiry?.status === InquiryStatus.WITHDRAWN ||
    selectedInquiry?.status === InquiryStatus.DECLINED ||
    selectedInquiry?.status === InquiryStatus.NO_LONGER_AVAILABLE ||
    selectedInquiry?.status === InquiryStatus.EXPIRED;

  const canCoordinatorAct =
    canRespondToInquiries &&
    selectedInquiry !== null &&
    (selectedInquiry.status === InquiryStatus.SUBMITTED ||
      selectedInquiry.status === InquiryStatus.UNDER_REVIEW);

  // Buyers only see specific contact person after inquiry is accepted; Coordinators always see source details
  const canViewSourceContact = canRespondToInquiries || isChatEnabled;

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-10">
      <PageHeader
        title={user.role === Role.BUYER ? 'My Inquiries' : 'Buyer Inquiries'}
        subtitle={
          user.role === Role.BUYER
            ? 'Review your submitted non-binding biomass inquiries, status history, and coordination notes.'
            : 'Review incoming buyer inquiries and accept or decline information linkage.'
        }
        actions={
          user.role === Role.BUYER ? (
            <Link to="/listings">
              <Button variant="outline" size="sm">
                Browse Biomass Listings
              </Button>
            </Link>
          ) : undefined
        }
      />

      <AlertBanner variant="info" title="Non-Binding Coordination Only">
        Accepting or updating an inquiry enables information coordination only. It does not deduct biomass quantities, change source availability, reserve supply, or establish a commercial contract.
      </AlertBanner>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Inquiry List */}
        <div className="lg:col-span-4 border border-[#E2EAE3] bg-white rounded-xl overflow-hidden h-[660px] flex flex-col">
          <div className="p-4 border-b border-[#E2EAE3] bg-[#F7FAF7] flex items-center justify-between">
            <h2 className="font-semibold text-[#1E3328] text-sm flex items-center gap-2">
              <MessageSquare size={16} className="text-[#006B45]" />
              <span className="tabular-nums">Inquiries ({visibleInquiries.length})</span>
            </h2>
          </div>

          <div className="overflow-y-auto flex-1 divide-y divide-[#E2EAE3]">
            {isLoading && visibleInquiries.length === 0 ? (
              <LoadingState label="Loading inquiries..." />
            ) : visibleInquiries.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<MessageSquare size={20} />}
                  title="No inquiries found"
                  description={
                    user.role === Role.BUYER
                      ? 'Submit a non-binding inquiry from any eligible biomass listing.'
                      : 'Incoming buyer inquiries will appear here for review.'
                  }
                  action={
                    user.role === Role.BUYER ? (
                      <Link to="/listings">
                        <Button size="sm">Browse Listings</Button>
                      </Link>
                    ) : undefined
                  }
                />
              </div>
            ) : (
              visibleInquiries.map((inq) => {
                const isSelected = selectedInquiry?.id === inq.id;
                const unitLabel = referenceData.find((r) => r.id === inq.requestedUnit)?.label || '';
                return (
                  <button
                    key={inq.id}
                    type="button"
                    onClick={() => setSelectedInquiryId(inq.id)}
                    className={`w-full text-left p-4 cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-[#EAF4EC]/70 ring-1 ring-inset ring-[#C3DFC8]'
                        : 'hover:bg-[#F7FAF7]'
                    }`}
                  >
                    <div className="flex justify-between items-start gap-2 mb-1.5">
                      <span className="text-xs font-semibold text-[#64756A] tabular-nums">
                        {inq.id}
                      </span>
                      <StatusBadge status={inq.status} />
                    </div>
                    <p className="font-semibold text-sm text-[#1E3328] line-clamp-1">
                      {getTargetTitle(inq)}
                    </p>
                    <div className="flex items-center justify-between mt-2 text-xs text-[#64756A]">
                      <span className="tabular-nums">
                        Requested:{' '}
                        <strong className="text-[#1E3328]">
                          {inq.requestedQuantity.toLocaleString()} {unitLabel}
                        </strong>
                      </span>
                      <span className="text-[11px] flex items-center gap-1 tabular-nums">
                        <Clock size={11} /> {safeFormatDate(inq.updatedAt, 'MMM d')}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Active Inquiry Workspace */}
        <div className="lg:col-span-8">
          {!selectedInquiry ? (
            <Card className="h-[660px] flex items-center justify-center bg-[#F7FAF7]">
              <EmptyState
                icon={<MessageSquare size={22} />}
                title="Select an Inquiry"
                description="Choose an inquiry from the list to view its details, status history, and coordination notes."
                className="border-0 bg-transparent"
              />
            </Card>
          ) : (
            <div className="bg-white border border-[#E2EAE3] rounded-xl overflow-hidden h-[660px] flex flex-col">
              {/* Header */}
              <div className="p-4 border-b border-[#E2EAE3] bg-white">
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs text-[#64756A]">
                      <span className="font-bold uppercase tracking-wider tabular-nums">
                        {selectedInquiry.id}
                      </span>
                      <span>&bull;</span>
                      <span>
                        {selectedInquiry.targetType === 'RECORD'
                          ? 'Biomass Record'
                          : 'Aggregated Availability Summary'}
                      </span>
                    </div>
                    <h3 className="text-base font-bold text-[#1E3328] mt-0.5 truncate">
                      {getTargetTitle(selectedInquiry)}
                    </h3>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap shrink-0">
                    <StatusBadge status={selectedInquiry.status} />

                    <Link
                      to={
                        user.role === Role.BUYER
                          ? `/listings/${selectedInquiry.targetType === 'GROUP' ? 'group' : 'record'}/${selectedInquiry.targetId}`
                          : selectedInquiry.targetType === 'GROUP'
                          ? `/aggregation-hubs?groupId=${selectedInquiry.targetId}`
                          : `/biomass-records?recordId=${selectedInquiry.targetId}`
                      }
                    >
                      <Button size="sm" variant="outline" icon={<ExternalLink size={13} />}>
                        {user.role === Role.BUYER
                          ? 'Open Listing'
                          : selectedInquiry.targetType === 'GROUP'
                          ? 'Open Aggregation'
                          : 'Open Record'}
                      </Button>
                    </Link>

                    {canCoordinatorAct && (
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          onClick={handleAcceptInquiry}
                          isLoading={isUpdatingStatus}
                          icon={<CheckCircle2 size={14} />}
                        >
                          Accept Inquiry
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setIsDeclineModalOpen(true)}
                          disabled={isUpdatingStatus}
                          className="border-rose-200 text-rose-700 hover:bg-rose-50"
                          icon={<Ban size={14} />}
                        >
                          Decline
                        </Button>
                      </div>
                    )}

                    {isOwnerBuyer && !isTerminalStatus && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setIsWithdrawModalOpen(true)}
                        disabled={isUpdatingStatus}
                        className="text-rose-700 border-rose-200 hover:bg-rose-50"
                        icon={<AlertCircle size={14} />}
                      >
                        Withdraw Inquiry
                      </Button>
                    )}
                  </div>
                </div>

                {/* Sub-tabs */}
                <div className="flex items-center gap-2 mt-4 border-t border-[#E2EAE3] pt-3">
                  <button
                    type="button"
                    onClick={() => setActiveTab('CHAT')}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors flex items-center gap-1.5 cursor-pointer ${
                      activeTab === 'CHAT'
                        ? 'bg-[#EAF4EC] text-[#146B4A]'
                        : 'text-[#64756A] hover:text-[#1E3328] hover:bg-[#F7FAF7]'
                    }`}
                  >
                    <MessageSquare size={13} />
                    <span className="tabular-nums">
                      Coordination Notes ({currentMessages.length})
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('DETAILS')}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors flex items-center gap-1.5 cursor-pointer ${
                      activeTab === 'DETAILS'
                        ? 'bg-[#EAF4EC] text-[#146B4A]'
                        : 'text-[#64756A] hover:text-[#1E3328] hover:bg-[#F7FAF7]'
                    }`}
                  >
                    <Building2 size={13} />
                    <span>Inquiry Details &amp; Status History</span>
                  </button>
                </div>

                {actionError && (
                  <div className="mt-3">
                    <AlertBanner variant="error">{actionError}</AlertBanner>
                  </div>
                )}
              </div>

              {/* TAB 1: COORDINATION NOTES */}
              {activeTab === 'CHAT' && (
                <div className="flex-1 flex flex-col min-h-0 bg-[#F7FAF7]">
                  <div className="flex-1 overflow-y-auto p-4 space-y-4">
                    {!isChatEnabled && (
                      <div className="h-full flex items-center justify-center p-6">
                        <div className="max-w-md bg-white border border-[#E2EAE3] rounded-xl p-6 text-center space-y-2">
                          <div className="w-10 h-10 rounded-lg bg-[#EAF4EC] text-[#006B45] flex items-center justify-center mx-auto">
                            {selectedInquiry.status === InquiryStatus.DECLINED ? (
                              <Ban size={20} className="text-rose-600" />
                            ) : (
                              <Clock size={20} />
                            )}
                          </div>
                          <h4 className="text-sm font-bold text-[#1E3328]">
                            {selectedInquiry.status === InquiryStatus.SUBMITTED ||
                            selectedInquiry.status === InquiryStatus.UNDER_REVIEW
                              ? 'Awaiting Coordinator Review'
                              : selectedInquiry.status === InquiryStatus.DECLINED
                              ? 'Inquiry Declined'
                              : selectedInquiry.status === InquiryStatus.WITHDRAWN
                              ? 'Inquiry Withdrawn'
                              : 'Inquiry Closed'}
                          </h4>
                          <p className="text-xs text-[#64756A] leading-relaxed">
                            {selectedInquiry.status === InquiryStatus.SUBMITTED ||
                            selectedInquiry.status === InquiryStatus.UNDER_REVIEW
                              ? 'Coordination notes open once an LGU Biomass Coordinator accepts this inquiry.'
                              : selectedInquiry.status === InquiryStatus.DECLINED
                              ? 'This inquiry was declined by the LGU Biomass Coordinator.'
                              : selectedInquiry.status === InquiryStatus.WITHDRAWN
                              ? 'This inquiry was withdrawn by the buyer.'
                              : 'Coordination notes are closed for this inquiry status.'}
                          </p>
                          <p className="text-[11px] text-[#64756A] tabular-nums">
                            Submitted {safeFormatDate(selectedInquiry.submittedAt, 'MMM d, yyyy h:mm a')}
                          </p>
                        </div>
                      </div>
                    )}

                    {isChatEnabled && currentMessages.length === 0 && (
                      <EmptyState
                        icon={<MessageSquare size={20} />}
                        title="Inquiry accepted for information linkage"
                        description="Share information notes regarding biomass condition, availability window, or source coordination."
                        className="my-8"
                      />
                    )}

                    {currentMessages.map((msg) => {
                      const isSelf = msg.senderId === user.id || msg.senderRole === user.role;
                      return (
                        <div
                          key={msg.id}
                          className={`flex flex-col ${isSelf ? 'items-end' : 'items-start'}`}
                        >
                          <div className="flex items-center gap-1.5 mb-1 text-[11px] text-[#64756A]">
                            <span className="font-semibold text-[#1E3328]">{msg.senderName}</span>
                            <span className="px-1.5 py-0.5 rounded bg-[#EAF4EC] text-[#146B4A] font-semibold text-[10px]">
                              {getRoleShortName(msg.senderRole)}
                            </span>
                            <span>&bull;</span>
                            <span className="tabular-nums">
                              {safeFormatDate(msg.createdAt, 'MMM d, h:mm a')}
                            </span>
                          </div>

                          <div
                            className={`max-w-[78%] px-4 py-2.5 rounded-xl text-sm leading-relaxed ${
                              isSelf
                                ? 'bg-[#006B45] text-white'
                                : 'bg-white text-[#1E3328] border border-[#E2EAE3]'
                            }`}
                          >
                            <p className="whitespace-pre-wrap">{msg.message}</p>
                          </div>
                        </div>
                      );
                    })}
                    <div ref={messagesEndRef} />
                  </div>

                  {isChatEnabled ? (
                    <form
                      onSubmit={handleSendMessage}
                      className="p-3 border-t border-[#E2EAE3] bg-white flex items-center gap-2"
                    >
                      <input
                        ref={chatInputRef}
                        type="text"
                        className="flex-1 h-10 px-3.5 text-sm border border-[#E2EAE3] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#006B45] bg-white text-[#1E3328]"
                        placeholder="Type an information coordination note..."
                        value={chatInput}
                        onChange={(e) => setChatInput(e.target.value)}
                        disabled={isSendingMessage}
                      />
                      <Button
                        type="submit"
                        disabled={!chatInput.trim() || isSendingMessage}
                        isLoading={isSendingMessage}
                        icon={<Send size={15} />}
                      >
                        Send
                      </Button>
                    </form>
                  ) : (
                    <div className="p-3 border-t border-[#E2EAE3] bg-[#F7FAF7] text-center text-xs text-[#64756A]">
                      {selectedInquiry.status === InquiryStatus.SUBMITTED ||
                      selectedInquiry.status === InquiryStatus.UNDER_REVIEW
                        ? 'Coordination notes open once the LGU Biomass Coordinator accepts the inquiry.'
                        : 'Coordination notes are closed for this inquiry status.'}
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: DETAILS & STATUS HISTORY */}
              {activeTab === 'DETAILS' && (
                <div className="flex-1 overflow-y-auto p-5 space-y-6 bg-white">
                  <div className="bg-[#F7FAF7] border border-[#E2EAE3] rounded-xl p-4">
                    <h4 className="text-xs font-bold text-[#64756A] uppercase tracking-wider mb-3">
                      Requested Biomass Parameters
                    </h4>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-sm">
                      <div>
                        <span className="text-xs text-[#64756A] block">Requested Quantity</span>
                        <span className="font-bold text-[#1E3328] text-base tabular-nums">
                          {selectedInquiry.requestedQuantity.toLocaleString()}{' '}
                          {referenceData.find((r) => r.id === selectedInquiry.requestedUnit)?.label}
                        </span>
                      </div>
                      <div>
                        <span className="text-xs text-[#64756A] block">Date Submitted</span>
                        <span className="font-medium text-[#1E3328] tabular-nums">
                          {safeFormatDate(selectedInquiry.submittedAt, 'MMM d, yyyy HH:mm')}
                        </span>
                      </div>
                      <div>
                        <span className="text-xs text-[#64756A] block">Communication Status</span>
                        <div className="mt-1">
                          <StatusBadge status={selectedInquiry.status} />
                        </div>
                      </div>
                      <div>
                        <span className="text-xs text-[#64756A] block">Buyer Account</span>
                        <span className="font-medium text-[#1E3328]">
                          {(() => {
                            const buyerProfile = profiles.find(
                              (p) =>
                                p.id === selectedInquiry.buyerUserId ||
                                p.email === selectedInquiry.buyerUserId
                            );
                            if (buyerProfile) {
                              return `${buyerProfile.name}${
                                buyerProfile.organizationName ? ` (${buyerProfile.organizationName})` : ''
                              }`;
                            }
                            return user.role === Role.BUYER ? user.name : selectedInquiry.buyerUserId;
                          })()}
                        </span>
                      </div>
                      {selectedInquiry.preferredAvailabilityPeriod && (
                        <div>
                          <span className="text-xs text-[#64756A] block">Preferred Period</span>
                          <span className="font-medium text-[#1E3328]">
                            {selectedInquiry.preferredAvailabilityPeriod}
                          </span>
                        </div>
                      )}
                      {selectedInquiry.intendedUse && (
                        <div>
                          <span className="text-xs text-[#64756A] block">Intended Use</span>
                          <span className="font-medium text-[#1E3328]">
                            {selectedInquiry.intendedUse}
                          </span>
                        </div>
                      )}
                    </div>

                    {selectedInquiry.additionalRequirements && (
                      <div className="mt-3 pt-3 border-t border-[#E2EAE3]">
                        <span className="text-xs text-[#64756A] block">Buyer Notes</span>
                        <p className="text-xs text-[#1E3328] mt-1 whitespace-pre-wrap">
                          {selectedInquiry.additionalRequirements}
                        </p>
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="border border-[#C3DFC8] bg-[#EAF4EC]/40 rounded-xl p-4">
                      <div className="flex items-center gap-2 text-[#146B4A] font-semibold text-sm mb-2">
                        <MapPin size={16} />
                        Biomass Source Information
                      </div>
                      <p className="text-sm font-bold text-[#1E3328]">
                        {targetSource?.name || 'Aggregated Availability Summary'}
                      </p>
                      {sourceLocation && (
                        <p className="text-xs text-[#64756A] mt-0.5">
                          {formatLocationHierarchy(sourceLocation)}
                        </p>
                      )}
                      {canViewSourceContact && targetSource?.contactPerson && (
                        <p className="text-xs text-[#1E3328] mt-2 flex items-center gap-1.5">
                          <UserIcon size={12} className="text-[#006B45]" />
                          Contact: {targetSource.contactPerson}
                        </p>
                      )}
                      {canRespondToInquiries && targetRecord?.accessLocationNotes && (
                        <p className="text-xs text-[#64756A] mt-2 bg-white p-2 rounded border border-[#E2EAE3]">
                          Access Note: {targetRecord.accessLocationNotes}
                        </p>
                      )}
                    </div>

                    <div className="border border-[#E2EAE3] bg-[#F7FAF7] rounded-xl p-4">
                      <div className="flex items-center gap-2 text-[#1E3328] font-semibold text-sm mb-2">
                        <Building2 size={16} className="text-[#006B45]" />
                        LGU Biomass Coordination Desk
                      </div>
                      <p className="text-sm font-bold text-[#1E3328]">
                        LGU Biomass Coordinator Office
                      </p>
                      <p className="text-xs text-[#64756A] mt-1 leading-relaxed">
                        Inquiries facilitate information exchange only and never modify reported quantities or reserve physical stock.
                      </p>
                    </div>
                  </div>

                  <div>
                    <h4 className="text-xs font-bold text-[#64756A] uppercase tracking-wider mb-3">
                      Inquiry Status History
                    </h4>
                    <div className="space-y-2.5">
                      {selectedInquiry.history.map((hist) => (
                        <div
                          key={hist.id}
                          className="p-3 bg-[#F7FAF7] rounded-lg border border-[#E2EAE3] text-xs"
                        >
                          <div className="flex justify-between items-center gap-2 mb-1">
                            <StatusBadge status={hist.newStatus} />
                            <span className="text-[11px] text-[#64756A] tabular-nums">
                              {safeFormatDate(hist.changedAt, 'MMM d, yyyy HH:mm')}
                            </span>
                          </div>
                          {hist.notes && <p className="text-[#1E3328] mt-1">{hist.notes}</p>}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Buyer Withdraw Confirmation Dialog */}
      <ConfirmDialog
        isOpen={isWithdrawModalOpen}
        title="Withdraw Inquiry"
        description={`Are you sure you want to withdraw inquiry ${selectedInquiry?.id || ''}? Withdrawing closes coordination notes without altering any biomass record quantities.`}
        confirmLabel="Withdraw Inquiry"
        cancelLabel="Keep Inquiry"
        variant="danger"
        isLoading={isUpdatingStatus}
        onConfirm={handleWithdrawConfirm}
        onCancel={() => setIsWithdrawModalOpen(false)}
      />

      {/* Coordinator Decline Modal */}
      {isDeclineModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1E3328]/40 backdrop-blur-[1px] p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="decline-dialog-title"
        >
          <div className="bg-white rounded-xl shadow-xl max-w-md w-full p-6 border border-[#E2EAE3]">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-rose-50 text-rose-700 flex items-center justify-center shrink-0">
                  <Ban size={18} />
                </div>
                <div>
                  <h3 id="decline-dialog-title" className="text-base font-bold text-[#1E3328]">
                    Decline Inquiry
                  </h3>
                  <p className="text-xs text-[#64756A] tabular-nums">
                    Inquiry {selectedInquiry?.id}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsDeclineModalOpen(false)}
                aria-label="Close modal"
                className="p-1 rounded-lg text-[#64756A] hover:text-[#1E3328] hover:bg-[#F7FAF7] cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            <p className="text-xs text-[#64756A] mb-3">
              Provide a clear coordination reason for declining this inquiry.
            </p>

            <div className="space-y-2 mb-4">
              <label className="text-xs font-semibold text-[#1E3328] block">Decline Reason</label>
              <textarea
                rows={3}
                value={declineReason}
                onChange={(e) => setDeclineReason(e.target.value)}
                placeholder="e.g. Volume committed to internal source use / Insufficient remaining reported quantity..."
                className="w-full text-xs p-2.5 border border-[#E2EAE3] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#006B45]"
              />
              <div className="flex flex-wrap gap-1.5 pt-1">
                {[
                  'Volume committed to internal source use',
                  'Insufficient remaining reported quantity',
                  'Biomass no longer externally available',
                ].map((reason) => (
                  <button
                    key={reason}
                    type="button"
                    onClick={() => setDeclineReason(reason)}
                    className="text-[11px] bg-[#F7FAF7] border border-[#E2EAE3] hover:bg-[#EAF4EC] text-[#1E3328] px-2 py-1 rounded-md cursor-pointer"
                  >
                    {reason}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2.5 pt-2 border-t border-[#E2EAE3]">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsDeclineModalOpen(false)}
                disabled={isUpdatingStatus}
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={handleDeclineConfirm}
                isLoading={isUpdatingStatus}
              >
                Decline Inquiry
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
