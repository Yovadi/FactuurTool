import { useState, useEffect, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { AlertCircle, Calendar, Clock, FileText, DollarSign, CheckCircle, Check, XCircle, AlertTriangle, Home, ChevronDown, ChevronUp, ArrowRight } from 'lucide-react';
import { SkeletonDashboard } from './SkeletonLoader';
import { NightJobStatusPanel } from './NightJobStatusPanel';
import { createAdminNotification } from '../utils/notificationHelper';
import { useUnbilledItems } from './UnbilledItemsReminder';
import { addBusinessDays, businessMonth, businessMonthRange } from '../utils/businessClock';
import { splitBookingIncome } from '../utils/bookingIncome';
import {
  dashboardInvoiceKind,
  dashboardInvoiceKindLabel,
  invoiceRevenueTotal,
  splitInvoiceRevenue,
  type InvoiceRevenueSplit,
} from '../utils/dashboardInvoiceKind';
import { getCurrentDateString } from '../utils/dateHelpers';
import { shiftYearMonth } from '../utils/leaseInvoiceEligibility';
import { buildAttentionTiles, type AttentionTile, type AttentionTileTone } from '../utils/dashboardAttentionTiles';
import { useNightJobSummary } from '../utils/useNightJobSummary';

const attentionBadgeClass: Record<AttentionTileTone, string> = {
  danger: 'bg-red-900/50 text-red-300 border-red-800/60',
  warning: 'bg-amber-900/40 text-amber-300 border-amber-800/50',
  info: 'bg-blue-900/40 text-blue-300 border-blue-800/50',
  success: 'bg-green-900/40 text-green-300 border-green-800/50',
  neutral: 'bg-dark-700 text-gray-300 border-dark-600',
};

const emptyRevenueSplit: InvoiceRevenueSplit = { huur: 0, boeking: 0, borg: 0, overig: 0 };

function InvoiceKindBadge({ invoice }: { invoice: { lease_id?: string | null; notes?: string | null } }) {
  const kind = dashboardInvoiceKind(invoice);
  const tone = kind === 'huur'
    ? 'bg-emerald-900/40 text-emerald-400'
    : kind === 'boeking'
      ? 'bg-blue-900/40 text-blue-400'
      : kind === 'borg'
        ? 'bg-amber-900/40 text-amber-400'
        : 'bg-dark-700 text-gray-300';
  return (
    <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${tone}`}>
      {dashboardInvoiceKindLabel(kind)}
    </span>
  );
}

const receivableKindOrder: Array<'huur' | 'boeking' | 'borg' | 'overig'> = ['huur', 'boeking', 'borg', 'overig'];

function groupInvoicesByKind<T extends { lease_id?: string | null; notes?: string | null }>(invoices: T[]) {
  return receivableKindOrder
    .map((kind) => ({ kind, items: invoices.filter((invoice) => dashboardInvoiceKind(invoice) === kind) }))
    .filter((group) => group.items.length > 0);
}

function LateShareBar({ total, late }: { total: number; late: number }) {
  if (total <= 0 || late <= 0) return null;
  const latePct = Math.min(100, (late / total) * 100);
  return (
    <div className="mt-2 h-1 rounded-full bg-dark-700 overflow-hidden">
      <div className="h-full bg-red-400" style={{ width: `${latePct}%` }} />
    </div>
  );
}

type DashboardStats = {
  revenueThisMonth: number;
  revenuePreviousMonth: number;
  totalReceivable: number;
  overdueReceivable: number;
  todayMeetingBookings: number;
  weekMeetingBookings: number;
  activeLeases: number;
  expiringLeases: number;
  expiredLeases: number;
  bookingIncomeInternal: number;
  bookingIncomeExternal: number;
  bookingIncomeInternalPrevious: number;
  bookingIncomeExternalPrevious: number;
  revenueSplit: InvoiceRevenueSplit;
  revenueSplitPrevious: InvoiceRevenueSplit;
};

type PendingBooking = {
  id: string;
  booking_date: string;
  start_time: string;
  end_time?: string;
  booking_type: 'meeting_room';
  tenant_id?: string | null;
  external_customer_id?: string | null;
  space: {
    space_number: string;
  };
  tenants?: {
    company_name: string;
  };
  external_customers?: {
    company_name: string;
  };
};

type Invoice = {
  invoice_number: string;
  amount: number;
  status: string;
  due_date: string;
  tenant_id?: string | null;
  external_customer_id?: string | null;
  lease_id?: string | null;
  notes?: string | null;
  tenants?: {
    company_name: string;
  };
  external_customers?: {
    company_name: string;
  };
};

type Lease = {
  id: string;
  end_date: string;
  status: string;
  tenant_id: string;
  tenants?: {
    name: string;
  };
};

type DashboardProps = {
  onNavigateToDebtors?: (subTab: 'te-factureren' | 'outstanding') => void;
  onNavigateToInvoicing?: (month: string) => void;
  onNavigateToAutomations?: () => void;
  isActive?: boolean;
};

export function Dashboard({ onNavigateToDebtors, onNavigateToInvoicing, onNavigateToAutomations, isActive = true }: DashboardProps) {
  const [stats, setStats] = useState<DashboardStats>({
    revenueThisMonth: 0,
    revenuePreviousMonth: 0,
    totalReceivable: 0,
    overdueReceivable: 0,
    todayMeetingBookings: 0,
    weekMeetingBookings: 0,
    activeLeases: 0,
    expiringLeases: 0,
    expiredLeases: 0,
    bookingIncomeInternal: 0,
    bookingIncomeExternal: 0,
    bookingIncomeInternalPrevious: 0,
    bookingIncomeExternalPrevious: 0,
    revenueSplit: emptyRevenueSplit,
    revenueSplitPrevious: emptyRevenueSplit,
  });
  const [pendingBookings, setPendingBookings] = useState<PendingBooking[]>([]);
  const [loading, setLoading] = useState(true);
  const [notification, setNotification] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);

  const [overdueInvoices, setOverdueInvoices] = useState<Invoice[]>([]);
  const [outstandingInvoices, setOutstandingInvoices] = useState<Invoice[]>([]);
  const [draftInvoices, setDraftInvoices] = useState<Invoice[]>([]);
  const [expiredLeases, setExpiredLeases] = useState<Lease[]>([]);
  const [expiringLeases, setExpiringLeases] = useState<Lease[]>([]);
  const [overdueAmount, setOverdueAmount] = useState(0);
  const [draftAmount, setDraftAmount] = useState(0);
  const [outstandingAmount, setOutstandingAmount] = useState(0);
  const { totalItems: unbilledCount, totalAmount: unbilledAmount, groups: unbilledGroups } = useUnbilledItems();
  const {
    summary: nightJobSummary,
    loadError: nightJobLoadError,
    fetchGeneration: nightJobFetchGeneration,
  } = useNightJobSummary(isActive);
  const pendingSectionRef = useRef<HTMLDivElement | null>(null);
  const [unbilledExpanded, setUnbilledExpanded] = useState(false);
  const [overdueExpanded, setOverdueExpanded] = useState(false);
  const [outstandingExpanded, setOutstandingExpanded] = useState(false);
  const [draftExpanded, setDraftExpanded] = useState(false);

  useEffect(() => {
    loadDashboardStats();

    const meetingChannel = supabase
      .channel('dashboard-meeting-bookings')
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'meeting_room_bookings'
      }, () => {
        loadDashboardStats();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(meetingChannel);
    };
  }, []);

  const showNotification = (message: string, type: 'success' | 'error' | 'info') => {
    setNotification({ message, type });
    setTimeout(() => setNotification(null), 3000);
  };

  const handleStatusChange = async (booking: PendingBooking, newStatus: 'confirmed' | 'cancelled') => {
    const { error } = await supabase
      .from('meeting_room_bookings')
      .update({ status: newStatus })
      .eq('id', booking.id);

    if (error) {
      console.error('Error updating status:', error);
      showNotification('Fout bij het bijwerken van de status.', 'error');
      return;
    }

    if (newStatus === 'cancelled') {
      const customerName = booking.tenant_id
        ? (booking.tenants?.company_name || 'Onbekende huurder')
        : (booking.external_customers?.company_name || 'Onbekende klant');

      const bookingDetails = `${booking.space.space_number} op ${new Date(booking.booking_date).toLocaleDateString('nl-NL')} ${booking.start_time.substring(0, 5)}-${booking.end_time?.substring(0, 5)}`;

      await createAdminNotification(
        'booking_cancelled',
        booking.booking_type,
        booking.id,
        customerName,
        bookingDetails,
        booking.tenant_id || undefined,
        booking.external_customer_id || undefined
      );
    }

    setPendingBookings(prev => prev.filter(b => b.id !== booking.id));

    const statusText = newStatus === 'confirmed' ? 'geaccepteerd' : 'geweigerd';
    showNotification(`Boeking is ${statusText}.`, 'success');
  };

  const loadDashboardStats = async () => {
    setLoading(true);

    const todayStr = await getCurrentDateString();
    const fourteenDaysStr = addBusinessDays(todayStr, 14);
    const sevenDaysStr = addBusinessDays(todayStr, 7);
    const thisMonthDates = businessMonth(todayStr);
    const prevMonthDates = businessMonth(`${shiftYearMonth(thisMonthDates.yearMonth, -1)}-01`);
    const thisMonth = businessMonthRange(todayStr);
    const prevMonth = businessMonthRange(`${prevMonthDates.yearMonth}-01`);

    const [
      { data: activeLeases },
      { data: invoices },
      { data: thisMonthInvoices },
      { data: prevMonthInvoices },
      { count: todayMeetingCount },
      { count: weekMeetingCount },
      { data: pendingMeetingRooms },
      { data: thisMonthBookings },
      { data: prevMonthBookings },
    ] = await Promise.all([
      supabase.from('leases').select('id, end_date, status, tenant_id, tenants(name)').eq('status', 'active'),
      supabase.from('invoices').select(`
        invoice_number, amount, status, due_date, tenant_id, external_customer_id, lease_id, notes,
        tenants(company_name), external_customers(company_name)
      `).in('status', ['draft', 'sent', 'overdue']),
      supabase.from('invoices').select('amount, lease_id, notes').gte('created_at', thisMonth.start).lte('created_at', thisMonth.end),
      supabase.from('invoices').select('amount, lease_id, notes').gte('created_at', prevMonth.start).lte('created_at', prevMonth.end),
      supabase.from('meeting_room_bookings').select('*', { count: 'exact', head: true }).eq('booking_date', todayStr).neq('status', 'cancelled'),
      supabase.from('meeting_room_bookings').select('*', { count: 'exact', head: true }).gte('booking_date', todayStr).lte('booking_date', sevenDaysStr).neq('status', 'cancelled'),
      supabase
        .from('meeting_room_bookings')
        .select(`
          id, booking_date, start_time, end_time, tenant_id, external_customer_id,
          space:office_spaces(space_number), tenants(company_name), external_customers(company_name)
        `)
        .eq('status', 'pending')
        .order('booking_date', { ascending: true })
        .order('start_time', { ascending: true })
        .limit(10),
      supabase.from('meeting_room_bookings')
        .select('total_amount, tenant_id, external_customer_id')
        .gte('booking_date', thisMonthDates.start)
        .lte('booking_date', thisMonthDates.end)
        .in('status', ['confirmed', 'completed']),
      supabase.from('meeting_room_bookings')
        .select('total_amount, tenant_id, external_customer_id')
        .gte('booking_date', prevMonthDates.start)
        .lte('booking_date', prevMonthDates.end)
        .in('status', ['confirmed', 'completed']),
    ]);

    const allPendingBookings: PendingBooking[] = [
      ...(pendingMeetingRooms || []).map(b => ({ ...b, booking_type: 'meeting_room' as const })),
    ].sort((a, b) => new Date(a.booking_date).getTime() - new Date(b.booking_date).getTime());

    const expiringLeasesData = activeLeases?.filter(
      lease => lease.end_date >= todayStr && lease.end_date <= fourteenDaysStr
    ) || [];

    const expiredLeasesData = activeLeases?.filter(
      lease => lease.end_date < todayStr
    ) || [];

    const sortByInvoiceNumber = (a: Invoice, b: Invoice) => (a.invoice_number || '').localeCompare(b.invoice_number || '');
    const draftInvoicesData = (invoices?.filter(inv => inv.status === 'draft') || []).sort(sortByInvoiceNumber);
    // Openstaand on the dashboard is only sent (not yet due). Draft borgfacturen stay under Concept.
    const outstandingInvoicesData = (invoices?.filter(inv => inv.status === 'sent' && inv.due_date >= todayStr) || []).sort(sortByInvoiceNumber);
    // Achterstallig excludes drafts: a new borg concept is not yet an overdue receivable.
    const overdueInvoicesData = (invoices?.filter(inv =>
      inv.status !== 'paid' && inv.status !== 'credited' && inv.status !== 'draft' && inv.due_date < todayStr
    ) || []).sort(sortByInvoiceNumber);

    const overdueAmt = overdueInvoicesData.reduce((sum, inv) => sum + Number(inv.amount), 0);
    const draftAmt = draftInvoicesData.reduce((sum, inv) => sum + Number(inv.amount), 0);
    const outstandingAmt = outstandingInvoicesData.reduce((sum, inv) => sum + Number(inv.amount), 0);

    const revenueSplit = splitInvoiceRevenue(thisMonthInvoices);
    const revenueSplitPrevious = splitInvoiceRevenue(prevMonthInvoices);
    const revenueThisMonth = invoiceRevenueTotal(revenueSplit);
    const revenuePrevMonth = invoiceRevenueTotal(revenueSplitPrevious);
    const bookingIncome = splitBookingIncome(thisMonthBookings);
    const bookingIncomePrevious = splitBookingIncome(prevMonthBookings);

    setPendingBookings(allPendingBookings);
    setExpiringLeases(expiringLeasesData);
    setExpiredLeases(expiredLeasesData);
    setDraftInvoices(draftInvoicesData);
    setOutstandingInvoices(outstandingInvoicesData);
    setOverdueInvoices(overdueInvoicesData);
    setOverdueAmount(overdueAmt);
    setDraftAmount(draftAmt);
    setOutstandingAmount(outstandingAmt);
    setStats({
      revenueThisMonth,
      revenuePreviousMonth: revenuePrevMonth,
      totalReceivable: outstandingAmt + overdueAmt,
      overdueReceivable: overdueAmt,
      todayMeetingBookings: todayMeetingCount || 0,
      weekMeetingBookings: weekMeetingCount || 0,
      activeLeases: activeLeases?.length || 0,
      expiringLeases: expiringLeasesData.length,
      expiredLeases: expiredLeasesData.length,
      bookingIncomeInternal: bookingIncome.internal,
      bookingIncomeExternal: bookingIncome.external,
      bookingIncomeInternalPrevious: bookingIncomePrevious.internal,
      bookingIncomeExternalPrevious: bookingIncomePrevious.external,
      revenueSplit,
      revenueSplitPrevious,
    });

    setLoading(false);
  };

  const todayTotalBookings = stats.todayMeetingBookings;
  const weekTotalBookings = stats.weekMeetingBookings;
  const euro = (amount: number) => '\u20AC' + amount.toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const overdueSplit = splitInvoiceRevenue(overdueInvoices);
  const currentSplit = splitInvoiceRevenue(outstandingInvoices);
  const receivableSplit: InvoiceRevenueSplit = {
    huur: overdueSplit.huur + currentSplit.huur,
    boeking: overdueSplit.boeking + currentSplit.boeking,
    borg: overdueSplit.borg + currentSplit.borg,
    overig: overdueSplit.overig + currentSplit.overig,
  };
  const bookingIncomeTotal = stats.bookingIncomeInternal + stats.bookingIncomeExternal;
  const bookingIncomePreviousTotal = stats.bookingIncomeInternalPrevious + stats.bookingIncomeExternalPrevious;
  const attentionTiles = buildAttentionTiles({
    overdueCount: overdueInvoices.length,
    overdueAmount: overdueAmount,
    outstandingCount: outstandingInvoices.length,
    outstandingAmount: outstandingAmount,
    draftCount: draftInvoices.length,
    draftAmount: draftAmount,
    unbilledCount,
    unbilledAmount,
    unbilledMonthLabel: unbilledGroups[0]?.monthLabel?.split(' ')[0]?.toLowerCase() || null,
    pendingCount: pendingBookings.length,
    nightJobSummary,
    nightJobLoadError,
  });

  const handleAttentionTile = (tile: AttentionTile) => {
    switch (tile.navigate) {
      case 'outstanding':
        onNavigateToDebtors?.('outstanding');
        break;
      case 'te-factureren': {
        const month = unbilledGroups[0]?.month;
        if (month && onNavigateToInvoicing) onNavigateToInvoicing(month);
        else onNavigateToDebtors?.('te-factureren');
        break;
      }
      case 'automations':
        onNavigateToAutomations?.();
        break;
      case 'pending':
        pendingSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        break;
    }
  };

  if (loading) {
    return <SkeletonDashboard />;
  }

  return (
    <div className="h-full overflow-y-auto">
      {notification && (
        <div className={`fixed top-4 right-4 px-6 py-3 rounded-lg shadow-lg z-50 ${
          notification.type === 'success' ? 'bg-green-600' :
          notification.type === 'error' ? 'bg-red-600' : 'bg-blue-600'
        } text-white`}>
          {notification.message}
        </div>
      )}

      {attentionTiles.length > 0 && (
        <section className="mb-6">
          <p className="text-xs uppercase tracking-wider text-gold-500 font-medium mb-3">Wat vraagt aandacht?</p>
          <div className={`grid grid-cols-1 sm:grid-cols-2 gap-3 ${
            attentionTiles.length >= 5 ? 'xl:grid-cols-5' : attentionTiles.length === 4 ? 'xl:grid-cols-4' : 'xl:grid-cols-3'
          }`}>
            {attentionTiles.map((tile, index) => (
              <button
                key={tile.id}
                type="button"
                onClick={() => handleAttentionTile(tile)}
                className={`text-left bg-dark-900 rounded-xl border p-4 transition-all duration-150 hover:border-gold-500/70 active:scale-[0.99] focus:outline-none focus-visible:ring-2 focus-visible:ring-gold-500 ${
                  index === 0 ? 'border-gold-500/80' : 'border-dark-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-3">
                  <span className="text-sm font-semibold text-gray-100">{tile.title}</span>
                  <span className={`text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded border font-medium ${attentionBadgeClass[tile.tone]}`}>
                    {tile.badge}
                  </span>
                </div>
                <p className="text-3xl font-semibold text-gray-50 tabular-nums leading-none">{tile.countLabel}</p>
                <p className="text-xs text-gray-400 mt-2">{tile.detail}</p>
                <p className="mt-3 text-xs font-medium text-gold-500 inline-flex items-center gap-1">
                  → {tile.cta}
                </p>
              </button>
            ))}
          </div>
        </section>
      )}

      <section className="bg-dark-900 rounded-xl border border-dark-700 mb-6 overflow-hidden">
        <div className="px-5 sm:px-6 pt-4 pb-1">
          <p className="text-xs uppercase tracking-wider text-gray-500 font-medium">Context</p>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2">
          <div className="p-5 sm:p-6 pt-3">
            <p className="text-xs uppercase tracking-wider text-gold-500 font-medium">Gefactureerd deze maand</p>
            <p className="text-xs text-gray-500 mt-1">Facturen die deze maand zijn gemaakt · {euro(stats.revenueThisMonth)}</p>
            <div className="mt-2 divide-y divide-dark-800">
              <div className="flex items-baseline justify-between gap-4 py-3">
                <div className="min-w-0">
                  <p className="text-sm text-gray-100"><span className="inline-block w-2 h-2 rounded-full bg-emerald-400 mr-2 align-middle" />Huur</p>
                  <p className="text-xs text-gray-500 mt-1 pl-4">Vorige maand {euro(stats.revenueSplitPrevious.huur)}</p>
                </div>
                <p className="text-xl font-semibold text-gray-100 tabular-nums">{euro(stats.revenueSplit.huur)}</p>
              </div>
              <div className="flex items-baseline justify-between gap-4 py-3">
                <div className="min-w-0">
                  <p className="text-sm text-gray-100"><span className="inline-block w-2 h-2 rounded-full bg-blue-400 mr-2 align-middle" />Boekingen</p>
                  <p className="text-xs text-gray-500 mt-1 pl-4">Vorige maand {euro(stats.revenueSplitPrevious.boeking)}</p>
                </div>
                <p className="text-xl font-semibold text-gray-100 tabular-nums">{euro(stats.revenueSplit.boeking)}</p>
              </div>
              {(stats.revenueSplit.borg > 0 || stats.revenueSplitPrevious.borg > 0) && (
                <div className="flex items-baseline justify-between gap-4 py-3">
                  <div className="min-w-0">
                    <p className="text-sm text-gray-100"><span className="inline-block w-2 h-2 rounded-full bg-amber-400 mr-2 align-middle" />Borg</p>
                    <p className="text-xs text-gray-500 mt-1 pl-4">Vorige maand {euro(stats.revenueSplitPrevious.borg)}</p>
                  </div>
                  <p className="text-xl font-semibold text-gray-100 tabular-nums">{euro(stats.revenueSplit.borg)}</p>
                </div>
              )}
              {(stats.revenueSplit.overig > 0 || stats.revenueSplitPrevious.overig > 0) && (
                <div className="flex items-baseline justify-between gap-4 py-3">
                  <div className="min-w-0">
                    <p className="text-sm text-gray-100"><span className="inline-block w-2 h-2 rounded-full bg-gray-500 mr-2 align-middle" />Overig</p>
                    <p className="text-xs text-gray-500 mt-1 pl-4">Vorige maand {euro(stats.revenueSplitPrevious.overig)}</p>
                  </div>
                  <p className="text-xl font-semibold text-gray-100 tabular-nums">{euro(stats.revenueSplit.overig)}</p>
                </div>
              )}
            </div>
          </div>

          <div className="p-5 sm:p-6 border-t lg:border-t-0 lg:border-l border-dark-700">
            <p className="text-xs uppercase tracking-wider text-gold-500 font-medium">Nog te innen</p>
            <p className="text-xs text-gray-500 mt-1">
              Openstaande facturen · <span className="text-gold-500 font-medium tabular-nums">{euro(stats.totalReceivable)}</span>
              {stats.overdueReceivable > 0 ? ` · waarvan ${euro(stats.overdueReceivable)} te laat` : ''}
            </p>
            <div className="mt-2 divide-y divide-dark-800">
              <div onClick={() => onNavigateToDebtors?.('outstanding')} className="py-3 cursor-pointer">
                <div className="flex items-baseline justify-between gap-4">
                  <p className="text-sm text-gray-100"><span className="inline-block w-2 h-2 rounded-full bg-emerald-400 mr-2 align-middle" />Huur</p>
                  <p className="text-xl font-semibold text-gray-100 tabular-nums">{euro(receivableSplit.huur)}</p>
                </div>
                <LateShareBar total={receivableSplit.huur} late={overdueSplit.huur} />
                <p className={`text-xs mt-1 pl-4 ${overdueSplit.huur > 0 ? 'text-red-300' : 'text-gray-500'}`}>
                  {overdueSplit.huur > 0 ? `${euro(overdueSplit.huur)} te laat` : 'Niets te laat'}
                </p>
              </div>
              <div onClick={() => onNavigateToDebtors?.('outstanding')} className="py-3 cursor-pointer">
                <div className="flex items-baseline justify-between gap-4">
                  <p className="text-sm text-gray-100"><span className="inline-block w-2 h-2 rounded-full bg-blue-400 mr-2 align-middle" />Boekingen</p>
                  <p className="text-xl font-semibold text-gray-100 tabular-nums">{euro(receivableSplit.boeking)}</p>
                </div>
                <LateShareBar total={receivableSplit.boeking} late={overdueSplit.boeking} />
                <p className={`text-xs mt-1 pl-4 ${overdueSplit.boeking > 0 ? 'text-red-300' : 'text-gray-500'}`}>
                  {overdueSplit.boeking > 0 ? `${euro(overdueSplit.boeking)} te laat` : 'Niets te laat'}
                </p>
              </div>
              {receivableSplit.borg > 0 && (
                <div onClick={() => onNavigateToDebtors?.('outstanding')} className="py-3 cursor-pointer">
                  <div className="flex items-baseline justify-between gap-4">
                    <p className="text-sm text-gray-100"><span className="inline-block w-2 h-2 rounded-full bg-amber-400 mr-2 align-middle" />Borg</p>
                    <p className="text-xl font-semibold text-gray-100 tabular-nums">{euro(receivableSplit.borg)}</p>
                  </div>
                  <LateShareBar total={receivableSplit.borg} late={overdueSplit.borg} />
                  <p className={`text-xs mt-1 pl-4 ${overdueSplit.borg > 0 ? 'text-red-300' : 'text-gray-500'}`}>
                    {overdueSplit.borg > 0 ? `${euro(overdueSplit.borg)} te laat` : 'Niets te laat'}
                  </p>
                </div>
              )}
              {receivableSplit.overig > 0 && (
                <div onClick={() => onNavigateToDebtors?.('outstanding')} className="py-3 cursor-pointer">
                  <div className="flex items-baseline justify-between gap-4">
                    <p className="text-sm text-gray-100"><span className="inline-block w-2 h-2 rounded-full bg-gray-500 mr-2 align-middle" />Overig</p>
                    <p className="text-xl font-semibold text-gray-100 tabular-nums">{euro(receivableSplit.overig)}</p>
                  </div>
                  <LateShareBar total={receivableSplit.overig} late={overdueSplit.overig} />
                  <p className={`text-xs mt-1 pl-4 ${overdueSplit.overig > 0 ? 'text-red-300' : 'text-gray-500'}`}>
                    {overdueSplit.overig > 0 ? `${euro(overdueSplit.overig)} te laat` : 'Niets te laat'}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
        <div className="px-5 sm:px-6 py-3 border-t border-dark-700 flex flex-wrap gap-x-6 gap-y-1 text-xs text-gray-400">
          <span><span className="text-gray-200 font-medium">{stats.activeLeases}</span> contracten{stats.expiringLeases > 0 ? ` · ${stats.expiringLeases} verloopt binnenkort` : ''}{stats.expiredLeases > 0 ? ` · ${stats.expiredLeases} verlopen` : ''}</span>
          <span><span className="text-gray-200 font-medium">{todayTotalBookings}</span> zalen vandaag · {weekTotalBookings} deze week</span>
          <span>Zaalopbrengst <span className="text-gray-200 font-medium">{euro(bookingIncomeTotal)}</span> · vorige maand {euro(bookingIncomePreviousTotal)}{stats.bookingIncomeExternal > 0 ? ` · huurders ${euro(stats.bookingIncomeInternal)} · extern ${euro(stats.bookingIncomeExternal)}` : bookingIncomeTotal > 0 ? ' · allemaal van huurders' : ''}</span>
        </div>
      </section>

      <NightJobStatusPanel
        onNavigateToAutomations={onNavigateToAutomations}
        isActive={isActive}
        summary={nightJobSummary}
        loadError={nightJobLoadError}
        fetchGeneration={nightJobFetchGeneration}
      />

      <div ref={pendingSectionRef} className={`grid grid-cols-1 gap-6 mb-6 items-start ${pendingBookings.length > 0 ? 'lg:grid-cols-2' : ''}`}>
      {pendingBookings.length > 0 ? (
      <div className="bg-dark-900 rounded-lg shadow-sm border border-dark-700 p-6">
        <div className="flex items-center gap-3 mb-4">
          <div className="p-2 bg-dark-700 rounded-lg">
            <AlertCircle className="text-orange-400" size={20} />
          </div>
          <h3 className="text-lg font-semibold text-gray-100">Boekingen In Afwachting</h3>
          {pendingBookings.length > 0 && (
            <span className="ml-auto bg-orange-900 text-orange-400 px-3 py-1 rounded-full text-sm font-medium">
              {pendingBookings.length}
            </span>
          )}
        </div>
        <p className="text-sm text-gray-400 mb-4">Een boeking komt op de maandfactuur nadat je hem accepteert.</p>

          <div className="space-y-3">
            {pendingBookings.map((booking) => (
              <div
                key={booking.id}
                className="bg-dark-800 rounded-lg border border-dark-700 p-4 hover:border-dark-600 transition-colors"
              >
                <div className="flex items-center justify-between gap-4 flex-wrap">
                  <div className="flex items-center gap-4 min-w-0 flex-1">
                    <span className="shrink-0 px-2.5 py-1 rounded text-xs font-semibold bg-blue-900/60 text-blue-400">
                      Vergader
                    </span>
                    <span className="text-gray-100 font-semibold truncate">
                      {booking.tenant_id ? booking.tenants?.company_name : booking.external_customers?.company_name}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => handleStatusChange(booking, 'confirmed')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-green-600 hover:bg-green-700 text-white text-sm font-medium rounded-lg transition-colors"
                      title="Accepteren"
                    >
                      <Check size={14} />
                      Accepteren
                    </button>
                    <button
                      onClick={() => handleStatusChange(booking, 'cancelled')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-red-600 hover:bg-red-700 text-white text-sm font-medium rounded-lg transition-colors"
                      title="Weigeren"
                    >
                      <XCircle size={14} />
                      Weigeren
                    </button>
                  </div>
                </div>
                <div className="flex items-center gap-5 mt-3 text-sm text-gray-400">
                  <div className="flex items-center gap-1.5">
                    <Calendar size={14} className="text-gold-500" />
                    {new Date(booking.booking_date).toLocaleDateString('nl-NL', {
                      weekday: 'short',
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric'
                    })}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Clock size={14} className="text-gold-500" />
                    {`${booking.start_time.substring(0, 5)} - ${booking.end_time?.substring(0, 5)}`}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-gray-300 font-medium">{booking.space.space_number}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>
      </div>
      ) : (
        <div className="bg-dark-900 rounded-lg shadow-sm border border-dark-700 px-4 py-3 flex items-center gap-3">
          <CheckCircle size={18} className="text-green-500 shrink-0" />
          <p className="text-sm text-gray-200">Geen boekingen in afwachting</p>
          <p className="text-sm text-gray-500 hidden sm:block">Een boeking komt op de maandfactuur nadat je hem accepteert.</p>
        </div>
      )}

      <div className="bg-dark-900 rounded-lg shadow-sm border border-dark-700 p-4 sm:p-6">
        <div className="flex items-center gap-3 mb-6">
          <div className="p-2 bg-dark-700 rounded-lg">
            <DollarSign className="text-green-400" size={20} />
          </div>
          <h3 className="text-lg font-semibold text-gray-100">Financiële Meldingen</h3>
        </div>

        {(overdueInvoices.length > 0 || outstandingInvoices.length > 0 || draftInvoices.length > 0 || expiredLeases.length > 0 || expiringLeases.length > 0 || unbilledCount > 0) ? (
          <div className="space-y-2">
            {overdueInvoices.length > 0 && (
              <div className="bg-red-900/20 border border-red-800/60 rounded-lg overflow-hidden">
                <button
                  onClick={() => setOverdueExpanded(!overdueExpanded)}
                  className="w-full flex items-center justify-between px-3 py-2.5 hover:bg-red-900/30 transition-colors"
                >
                  <div className="flex items-center gap-2.5">
                    <AlertCircle className="text-red-400" size={16} />
                    <span className="text-sm font-medium text-red-300">Achterstallig</span>
                    <span className="text-xs font-medium text-red-400 bg-red-900/60 px-1.5 py-0.5 rounded">{overdueInvoices.length}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-red-400">
                      {'\u20AC'}{overdueAmount.toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                    {overdueExpanded
                      ? <ChevronUp size={14} className="text-gray-500" />
                      : <ChevronDown size={14} className="text-gray-500" />
                    }
                  </div>
                </button>
                {overdueExpanded && (
                  <div className="border-t border-red-800/30">
                    {groupInvoicesByKind(overdueInvoices).map((group) => (
                      <div key={group.kind}>
                        <div className="px-4 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-gray-400 bg-dark-800/50">
                          {dashboardInvoiceKindLabel(group.kind)} · {euro(group.items.reduce((sum, inv) => sum + Number(inv.amount), 0))}
                        </div>
                        <div className="divide-y divide-dark-700/20">
                          {group.items.map((inv) => {
                            const customerName = inv.tenant_id
                              ? (inv.tenants?.company_name || 'Onbekende huurder')
                              : (inv.external_customers?.company_name || 'Externe klant');
                            const daysOverdue = Math.floor((new Date().getTime() - new Date(inv.due_date).getTime()) / (1000 * 60 * 60 * 24));
                            return (
                              <div
                                key={inv.invoice_number}
                                onClick={() => onNavigateToDebtors?.('outstanding')}
                                className="px-4 py-2 flex items-center justify-between cursor-pointer hover:bg-red-900/20 transition-colors"
                              >
                                <div className="flex items-center gap-2.5">
                                  <FileText size={12} className="text-red-400" />
                                  <span className="text-xs text-gray-300">{inv.invoice_number}</span>
                                  <span className="text-xs text-gray-400">{customerName}</span>
                                  <span className="text-[10px] px-1.5 py-0.5 rounded font-medium bg-red-900/40 text-red-400">
                                    {daysOverdue} dag{daysOverdue !== 1 ? 'en' : ''} over
                                  </span>
                                </div>
                                <span className="text-xs font-medium text-red-400">
                                  {'\u20AC'}{Number(inv.amount).toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {outstandingInvoices.length > 0 && (
              <div className="bg-blue-900/15 border border-blue-800/40 rounded-lg overflow-hidden">
                <button
                  onClick={() => setOutstandingExpanded(!outstandingExpanded)}
                  className="w-full flex items-center justify-between px-3 py-2.5 hover:bg-blue-900/25 transition-colors"
                >
                  <div className="flex items-center gap-2.5">
                    <FileText className="text-blue-400" size={16} />
                    <span className="text-sm font-medium text-blue-300">Openstaand</span>
                    <span className="text-xs font-medium text-blue-400 bg-blue-900/60 px-1.5 py-0.5 rounded">{outstandingInvoices.length}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-blue-400">
                      {'\u20AC'}{outstandingAmount.toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                    {outstandingExpanded
                      ? <ChevronUp size={14} className="text-gray-500" />
                      : <ChevronDown size={14} className="text-gray-500" />
                    }
                  </div>
                </button>
                {outstandingExpanded && (
                  <div className="border-t border-blue-800/30">
                    {groupInvoicesByKind(outstandingInvoices).map((group) => (
                      <div key={group.kind}>
                        <div className="px-4 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-gray-400 bg-dark-800/50">
                          {dashboardInvoiceKindLabel(group.kind)} · {euro(group.items.reduce((sum, inv) => sum + Number(inv.amount), 0))}
                        </div>
                        <div className="divide-y divide-dark-700/20">
                          {group.items.map((inv) => {
                            const customerName = inv.tenant_id
                              ? (inv.tenants?.company_name || 'Onbekende huurder')
                              : (inv.external_customers?.company_name || 'Externe klant');
                            const daysUntilDue = Math.floor((new Date(inv.due_date).getTime() - new Date().getTime()) / (1000 * 60 * 60 * 24));
                            return (
                              <div
                                key={inv.invoice_number}
                                onClick={() => onNavigateToDebtors?.('outstanding')}
                                className="px-4 py-2 flex items-center justify-between cursor-pointer hover:bg-blue-900/20 transition-colors"
                              >
                                <div className="flex items-center gap-2.5">
                                  <FileText size={12} className="text-blue-400" />
                                  <span className="text-xs text-gray-300">{inv.invoice_number}</span>
                                  <span className="text-xs text-gray-400">{customerName}</span>
                                  <span className="text-[10px] px-1.5 py-0.5 rounded font-medium bg-blue-900/40 text-blue-400">
                                    {daysUntilDue <= 0 ? 'Vandaag' : `${daysUntilDue} dag${daysUntilDue !== 1 ? 'en' : ''}`}
                                  </span>
                                </div>
                                <span className="text-xs font-medium text-blue-400">
                                  {'\u20AC'}{Number(inv.amount).toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {draftInvoices.length > 0 && (
              <div className="bg-amber-900/15 border border-amber-800/40 rounded-lg overflow-hidden">
                <button
                  onClick={() => setDraftExpanded(!draftExpanded)}
                  className="w-full flex items-center justify-between px-3 py-2.5 hover:bg-amber-900/25 transition-colors"
                >
                  <div className="flex items-center gap-2.5">
                    <FileText className="text-amber-400" size={16} />
                    <span className="text-sm font-medium text-amber-300">Concept</span>
                    <span className="text-xs font-medium text-amber-400 bg-amber-900/60 px-1.5 py-0.5 rounded">{draftInvoices.length}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-amber-400">
                      {'\u20AC'}{draftAmount.toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                    {draftExpanded
                      ? <ChevronUp size={14} className="text-gray-500" />
                      : <ChevronDown size={14} className="text-gray-500" />
                    }
                  </div>
                </button>
                {draftExpanded && (
                  <div className="border-t border-amber-800/30">
                    {groupInvoicesByKind(draftInvoices).map((group) => (
                      <div key={group.kind}>
                        <div className="px-4 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-gray-400 bg-dark-800/50">
                          {dashboardInvoiceKindLabel(group.kind)} · {euro(group.items.reduce((sum, inv) => sum + Number(inv.amount), 0))}
                        </div>
                        <div className="divide-y divide-dark-700/20">
                          {group.items.map((inv) => {
                            const customerName = inv.tenant_id
                              ? (inv.tenants?.company_name || 'Onbekende huurder')
                              : (inv.external_customers?.company_name || 'Externe klant');
                            return (
                              <div
                                key={inv.invoice_number}
                                onClick={() => onNavigateToDebtors?.('outstanding')}
                                className="px-4 py-2 flex items-center justify-between cursor-pointer hover:bg-amber-900/20 transition-colors"
                              >
                                <div className="flex items-center gap-2.5">
                                  <FileText size={12} className="text-amber-400" />
                                  <span className="text-xs text-gray-300">{inv.invoice_number}</span>
                                  <span className="text-xs text-gray-400">{customerName}</span>
                                  <InvoiceKindBadge invoice={inv} />
                                </div>
                                <span className="text-xs font-medium text-amber-400">
                                  {'\u20AC'}{Number(inv.amount).toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {unbilledCount > 0 && (
              <div className="bg-amber-900/15 border border-amber-800/40 rounded-lg overflow-hidden">
                <button
                  onClick={() => setUnbilledExpanded(!unbilledExpanded)}
                  className="w-full flex items-center justify-between px-3 py-2.5 hover:bg-amber-900/25 transition-colors"
                >
                  <div className="flex items-center gap-2.5">
                    <AlertTriangle className="text-amber-400" size={16} />
                    <span className="text-sm font-medium text-amber-300">Ongefactureerd</span>
                    <span className="text-xs font-medium text-amber-400 bg-amber-900/60 px-1.5 py-0.5 rounded">{unbilledCount}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-amber-400">
                      {'\u20AC'}{unbilledAmount.toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                    {unbilledExpanded
                      ? <ChevronUp size={14} className="text-gray-500" />
                      : <ChevronDown size={14} className="text-gray-500" />
                    }
                  </div>
                </button>
                {unbilledExpanded && (
                  <div className="border-t border-amber-800/30">
                    {unbilledGroups.map(group => (
                      <div key={group.month} className="border-b border-dark-700/30 last:border-b-0">
                        <div className="px-3 py-2 flex items-center justify-between bg-dark-800/30">
                          <span className="text-xs font-semibold text-gray-300 uppercase tracking-wide capitalize">{group.monthLabel}</span>
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-medium text-amber-400">
                              {'\u20AC'}{group.totalAmount.toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </span>
                            {onNavigateToInvoicing && (
                              <button
                                onClick={(e) => { e.stopPropagation(); onNavigateToInvoicing(group.month); }}
                                className="text-xs text-gold-500 hover:text-gold-400 flex items-center gap-0.5 transition-colors"
                              >
                                Factureren <ArrowRight size={11} />
                              </button>
                            )}
                          </div>
                        </div>
                        <div className="divide-y divide-dark-700/20">
                          {group.items.map((item, idx) => (
                            <div key={idx} className="px-4 py-1.5 flex items-center justify-between">
                              <div className="flex items-center gap-2.5">
                                {item.type === 'huur' && <Home size={12} className="text-emerald-400" />}
                                {item.type === 'vergaderruimte' && <Calendar size={12} className="text-blue-400" />}
                                <span className="text-xs text-gray-300">{item.customerName}</span>
                                <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${
                                  item.type === 'huur' ? 'bg-emerald-900/40 text-emerald-400' :
                                  'bg-blue-900/40 text-blue-400'
                                }`}>
                                  {item.type === 'huur' ? 'Huur' : 'Vergader'}
                                </span>
                              </div>
                              <span className="text-xs text-gray-400">
                                {'\u20AC'}{item.amount.toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {expiredLeases.length > 0 && (
              <div className="flex items-center justify-between px-3 py-2.5 bg-red-900/15 border border-red-800/40 rounded-lg">
                <div className="flex items-center gap-2.5">
                  <Calendar className="text-red-400" size={16} />
                  <span className="text-sm font-medium text-red-300">Verlopen contracten</span>
                  <span className="text-xs font-medium text-red-400 bg-red-900/60 px-1.5 py-0.5 rounded">{expiredLeases.length}</span>
                </div>
              </div>
            )}

            {expiringLeases.length > 0 && (
              <div className="flex items-center justify-between px-3 py-2.5 bg-amber-900/15 border border-amber-800/40 rounded-lg">
                <div className="flex items-center gap-2.5">
                  <Clock className="text-amber-400" size={16} />
                  <span className="text-sm font-medium text-amber-300">Verloopt binnenkort</span>
                  <span className="text-xs font-medium text-amber-400 bg-amber-900/60 px-1.5 py-0.5 rounded">{expiringLeases.length}</span>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="bg-dark-800 rounded-lg p-6 text-center">
            <CheckCircle size={36} className="text-green-500 mx-auto mb-2" />
            <p className="text-gray-400 font-medium text-sm">Geen meldingen</p>
          </div>
        )}
      </div>
      </div>

    </div>
  );
}
