import { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';
import { amountWithEmbeddedVat } from '../utils/zeroVatPrice';
import { Calendar, Clock, Plus, X, Check, AlertCircle, Trash2, CalendarDays, CheckCircle, XCircle, Info, RotateCcw, Filter, RefreshCw, Link2, Download, Pencil, Search, Sun } from 'lucide-react';
import { BookingCalendar } from './BookingCalendar';
import { BookingDayView } from './BookingDayView';
import { InlineDatePicker } from './InlineDatePicker';
import { SkeletonTable } from './SkeletonLoader';
import { Pagination } from './Pagination';
import { createAdminNotification } from '../utils/notificationHelper';
import { suggestAlternativeSlots, type TimeSlot } from '../utils/bookingSlots';
import { downloadIcs, bookingDateTime } from '../utils/icsExport';
import { syncBookingToOutlook } from '../utils/calendarSync';
import { downloadCsv } from '../utils/csvExport';
import { logAudit } from '../utils/auditLog';
import { getCurrentDateString } from '../utils/dateHelpers';
import type { CompanySettings } from '../lib/supabase';
import type { DayViewFilter } from '../utils/bookingDayView';

type NotificationType = 'success' | 'error' | 'info';

type Notification = {
  id: number;
  message: string;
  type: NotificationType;
};

type Tenant = {
  id: string;
  name: string;
  company_name: string;
};

type Space = {
  id: string;
  space_number: string;
};

type MeetingRoomRates = {
  hourly_rate: number;
  half_day_rate: number | null;
  full_day_rate: number | null;
  vat_inclusive: boolean;
};

type ExternalCustomer = {
  id: string;
  company_name: string;
  contact_name: string;
  email?: string;
  phone?: string;
  street: string;
  postal_code: string;
  city: string;
  country: string;
};

type Booking = {
  id: string;
  space_id: string;
  tenant_id: string | null;
  external_customer_id: string | null;
  booking_date: string;
  start_time: string;
  end_time: string;
  hourly_rate: number;
  total_hours: number;
  total_amount: number;
  discount_percentage?: number;
  discount_amount?: number;
  rate_type?: 'hourly' | 'half_day' | 'full_day';
  applied_rate?: number;
  vat_rate?: number;
  status: 'pending' | 'confirmed' | 'cancelled' | 'completed';
  notes: string;
  invoice_id: string | null;
  booking_type: 'tenant' | 'external';
  tenants?: { name: string; company_name: string };
  external_customers?: ExternalCustomer;
  office_spaces?: { space_number: string };
};

type MeetingRoomBookingsProps = {
  loggedInTenantId?: string | null;
};

export function MeetingRoomBookings({ loggedInTenantId = null }: MeetingRoomBookingsProps = {}) {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [allBookings, setAllBookings] = useState<Booking[]>([]);
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [externalCustomers, setExternalCustomers] = useState<ExternalCustomer[]>([]);
  const [meetingRooms, setMeetingRooms] = useState<Space[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [selectedView, setSelectedView] = useState<'day' | 'list' | 'calendar' | 'invoiced'>('day');
  const [selectedFilter, setSelectedFilter] = useState<DayViewFilter>('upcoming');
  const [selectedTenantFilter, setSelectedTenantFilter] = useState<string>('all');
  const [selectedTab, setSelectedTab] = useState<'tenant' | 'external'>('tenant');
  const [bookingType, setBookingType] = useState<'tenant' | 'external'>('tenant');
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [notificationId, setNotificationId] = useState(0);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [editingBooking, setEditingBooking] = useState<Booking | null>(null);
  const [linkDialogBooking, setLinkDialogBooking] = useState<Booking | null>(null);
  const [existingInvoices, setExistingInvoices] = useState<any[]>([]);
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [dateRange, setDateRange] = useState<{ from: string; to: string }>({ from: '', to: '' });
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(25);
  const [meetingRoomRates, setMeetingRoomRates] = useState<MeetingRoomRates>({
    hourly_rate: 0,
    half_day_rate: null,
    full_day_rate: null,
    vat_inclusive: false
  });
  const [slotSuggestions, setSlotSuggestions] = useState<TimeSlot[]>([]);
  const [showWaitlist, setShowWaitlist] = useState(false);
  const [companySettings, setCompanySettings] = useState<CompanySettings | null>(null);

  const getWeekNumber = (date: Date): number => {
    const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    const dayNum = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    return Math.ceil((((d.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  };

  const [formData, setFormData] = useState({
    space_id: '',
    tenant_id: '',
    external_customer_id: '',
    booking_date: '',
    start_time: '09:00',
    end_time: '10:00',
    hourly_rate: 25,
    notes: ''
  });

  useEffect(() => {
    console.log('MeetingRoomBookings component mounted, loading data...');
    loadData();
  }, []);

  useEffect(() => {
    console.log('Meeting room rates state updated:', meetingRoomRates);
  }, [meetingRoomRates]);

  useEffect(() => {
    setCurrentPage(1);
    applyFilter(allBookings, selectedFilter);
  }, [searchQuery, dateRange]);

  const loadData = async () => {
    setLoading(true);

    let bookingsQuery = supabase
      .from('meeting_room_bookings')
      .select(`
        *,
        tenants(name, company_name),
        external_customers(id, company_name, contact_name, email, phone, street, postal_code, city, country),
        office_spaces(space_number)
      `)
      .order('booking_date', { ascending: false })
      .order('start_time', { ascending: false });

    if (loggedInTenantId) {
      bookingsQuery = bookingsQuery.eq('tenant_id', loggedInTenantId);
    }

    const [
      { data: tenantsData },
      { data: externalCustomersData },
      { data: spacesData },
      { data: ratesData },
      { data: bookingsData },
      { data: settingsData },
    ] = await Promise.all([
      supabase.from('tenants').select('id, name, company_name, meeting_discount_percentage').order('name'),
      supabase.from('external_customers').select('id, company_name, contact_name, email, phone, street, postal_code, city, country, meeting_discount_percentage').order('company_name'),
      supabase.from('office_spaces').select('id, space_number').eq('space_type', 'Meeting Room').order('space_number'),
      supabase.from('space_type_rates').select('hourly_rate, half_day_rate, full_day_rate, vat_inclusive').eq('space_type', 'Meeting Room').maybeSingle(),
      bookingsQuery,
      supabase.from('company_settings').select('*').order('updated_at', { ascending: false }).limit(1).maybeSingle(),
    ]);

    if (ratesData) {
      setMeetingRoomRates({
        hourly_rate: Number(ratesData.hourly_rate) || 0,
        half_day_rate: ratesData.half_day_rate ? Number(ratesData.half_day_rate) : null,
        full_day_rate: ratesData.full_day_rate ? Number(ratesData.full_day_rate) : null,
        vat_inclusive: ratesData.vat_inclusive || false
      });
    }
    if (settingsData) setCompanySettings(settingsData as CompanySettings);

    const todayAutoStr = await getCurrentDateString();
    const pastConfirmed = (bookingsData || []).filter(
      (b: any) => b.status === 'confirmed' && b.booking_date < todayAutoStr
    );
    if (pastConfirmed.length > 0) {
      await supabase
        .from('meeting_room_bookings')
        .update({ status: 'completed' })
        .in('id', pastConfirmed.map((b: any) => b.id));
      pastConfirmed.forEach((b: any) => { b.status = 'completed'; });
    }

    const sortedBookings = (bookingsData || []).sort((a, b) => {
      const dateCompare = b.booking_date.localeCompare(a.booking_date);
      if (dateCompare !== 0) return dateCompare;

      return b.start_time.localeCompare(a.start_time);
    });

    setTenants(tenantsData || []);
    setExternalCustomers(externalCustomersData || []);
    setMeetingRooms(spacesData || []);
    setAllBookings(sortedBookings);
    applyFilter(sortedBookings, selectedFilter);
    setLoading(false);
  };

  const applyFilter = (bookingsList: Booking[], filter: 'upcoming' | 'internal' | 'external' | 'all' | 'cancelled', tenantFilter?: string) => {
    const today = new Date();
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

    let filtered = bookingsList.filter(b => !b.invoice_id);

    if (filter === 'cancelled') {
      filtered = filtered.filter(b => b.status === 'cancelled');
    } else {
      filtered = filtered.filter(b => b.status !== 'cancelled');
      if (filter === 'internal') {
        filtered = filtered.filter(b => b.booking_type === 'tenant');
      } else if (filter === 'external') {
        filtered = filtered.filter(b => b.booking_type === 'external');
      } else if (filter === 'upcoming') {
        filtered = filtered.filter(b => b.booking_date >= todayStr);
      }
    }

    const currentTenantFilter = tenantFilter !== undefined ? tenantFilter : selectedTenantFilter;
    if (currentTenantFilter !== 'all') {
      filtered = filtered.filter(b => {
        if (b.booking_type === 'tenant') {
          return b.tenant_id === currentTenantFilter;
        } else {
          return b.external_customer_id === currentTenantFilter;
        }
      });
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      filtered = filtered.filter(b => {
        const tenantName = b.tenants?.name?.toLowerCase() || '';
        const tenantCompany = b.tenants?.company_name?.toLowerCase() || '';
        const externalName = b.external_customers?.contact_name?.toLowerCase() || '';
        const externalCompany = b.external_customers?.company_name?.toLowerCase() || '';
        const spaceNumber = b.office_spaces?.space_number?.toLowerCase() || '';
        return tenantName.includes(q) || tenantCompany.includes(q) || externalName.includes(q) || externalCompany.includes(q) || spaceNumber.includes(q);
      });
    }

    if (dateRange.from) {
      filtered = filtered.filter(b => b.booking_date >= dateRange.from);
    }
    if (dateRange.to) {
      filtered = filtered.filter(b => b.booking_date <= dateRange.to);
    }

    setBookings(filtered);
    setCurrentPage(1);
  };

  const showNotification = (message: string, type: NotificationType = 'info') => {
    const id = notificationId;
    setNotificationId(id + 1);
    setNotifications(prev => [...prev, { id, message, type }]);

    setTimeout(() => {
      setNotifications(prev => prev.filter(n => n.id !== id));
    }, 5000);
  };

  const handleTabChange = (tab: 'tenant' | 'external') => {
    setSelectedTab(tab);
    setBookingType(tab);
    applyFilter(allBookings, selectedFilter);
  };

  const handleTenantFilterChange = (tenantId: string) => {
    setSelectedTenantFilter(tenantId);
    setCurrentPage(1);
    applyFilter(allBookings, selectedFilter, tenantId);
  };

  const calculateTotalHours = (startTime: string, endTime: string) => {
    const start = new Date(`2000-01-01T${startTime}`);
    const end = new Date(`2000-01-01T${endTime}`);
    const diffMs = end.getTime() - start.getTime();
    return diffMs / (1000 * 60 * 60);
  };

  const calculateOptimalRate = (
    totalHours: number,
    hourlyRate: number,
    halfDayRate?: number,
    fullDayRate?: number
  ): { rateType: 'hourly' | 'half_day' | 'full_day'; appliedRate: number; totalAmount: number } => {
    const hourlyTotal = totalHours * hourlyRate;

    console.log('calculateOptimalRate input:', {
      totalHours,
      hourlyRate,
      halfDayRate,
      fullDayRate,
      hourlyTotal,
      types: {
        totalHours: typeof totalHours,
        hourlyRate: typeof hourlyRate,
        halfDayRate: typeof halfDayRate,
        fullDayRate: typeof fullDayRate
      }
    });

    if (totalHours >= 8 && fullDayRate && fullDayRate < hourlyTotal) {
      console.log('Using full day rate:', fullDayRate, '<', hourlyTotal);
      return { rateType: 'full_day', appliedRate: fullDayRate, totalAmount: fullDayRate };
    }

    if (totalHours >= 4 && halfDayRate && halfDayRate < hourlyTotal) {
      if (fullDayRate && totalHours >= 8 && fullDayRate < halfDayRate) {
        console.log('Using full day rate (via half day check):', fullDayRate, '<', halfDayRate);
        return { rateType: 'full_day', appliedRate: fullDayRate, totalAmount: fullDayRate };
      }
      console.log('Using half day rate:', halfDayRate, '<', hourlyTotal);
      return { rateType: 'half_day', appliedRate: halfDayRate, totalAmount: halfDayRate };
    }

    console.log('Using hourly rate');
    return { rateType: 'hourly', appliedRate: hourlyRate, totalAmount: hourlyTotal };
  };

  const getRateLabel = (rateType: 'hourly' | 'half_day' | 'full_day') => {
    switch (rateType) {
      case 'hourly': return 'Uurtarief';
      case 'half_day': return 'Dagdeeltarief';
      case 'full_day': return 'Hele dag tarief';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!formData.booking_date) {
      showNotification('Selecteer een datum voor de boeking.', 'error');
      return;
    }

    if (!formData.space_id) {
      showNotification('Selecteer een vergaderruimte.', 'error');
      return;
    }

    if (bookingType === 'tenant') {
      const tenantId = loggedInTenantId || formData.tenant_id;
      if (!tenantId) {
        showNotification('Selecteer een huurder.', 'error');
        return;
      }
    } else {
      if (!formData.external_company_name) {
        showNotification('Vul een bedrijfsnaam in.', 'error');
        return;
      }
      if (!formData.external_contact_name) {
        showNotification('Vul een contactpersoon in.', 'error');
        return;
      }
      if (!formData.external_street) {
        showNotification('Vul een straat en huisnummer in.', 'error');
        return;
      }
      if (!formData.external_postal_code) {
        showNotification('Vul een postcode in.', 'error');
        return;
      }
      if (!formData.external_city) {
        showNotification('Vul een plaats in.', 'error');
        return;
      }
    }

    let overlapQuery = supabase
      .from('meeting_room_bookings')
      .select('id, start_time, end_time')
      .eq('space_id', formData.space_id)
      .eq('booking_date', formData.booking_date)
      .neq('status', 'cancelled');

    if (editingBooking) {
      overlapQuery = overlapQuery.neq('id', editingBooking.id);
    }

    const { data: existingBookings } = await overlapQuery;

    if (existingBookings && existingBookings.length > 0) {
      const newStart = formData.start_time;
      const newEnd = formData.end_time;

      const hasOverlap = existingBookings.some(booking => {
        const existingStart = booking.start_time;
        const existingEnd = booking.end_time;

        return (
          (newStart >= existingStart && newStart < existingEnd) ||
          (newEnd > existingStart && newEnd <= existingEnd) ||
          (newStart <= existingStart && newEnd >= existingEnd)
        );
      });

      if (hasOverlap) {
        const occupied = existingBookings.map(booking => ({
          start: booking.start_time.slice(0, 5),
          end: booking.end_time.slice(0, 5),
        }));
        setSlotSuggestions(suggestAlternativeSlots(
          { start: newStart.slice(0, 5), end: newEnd.slice(0, 5) },
          occupied
        ));
        setShowWaitlist(true);
        showNotification('Deze ruimte is al geboekt. Kies een vrij slot of zet je op de wachtlijst.', 'error');
        return;
      }
    }
    setSlotSuggestions([]);
    setShowWaitlist(false);

    const totalHours = calculateTotalHours(formData.start_time, formData.end_time);
    console.log('Booking calculation - Hours:', totalHours, 'Rates:', {
      hourly: meetingRoomRates.hourly_rate,
      halfDay: meetingRoomRates.half_day_rate,
      fullDay: meetingRoomRates.full_day_rate
    });
    const { rateType, appliedRate, totalAmount } = calculateOptimalRate(
      totalHours,
      meetingRoomRates.hourly_rate || formData.hourly_rate,
      meetingRoomRates.half_day_rate || undefined,
      meetingRoomRates.full_day_rate || undefined
    );
    console.log('Optimal rate result:', { rateType, appliedRate, totalAmount });

    let discountPercentage = 0;
    let bookingVatRate = 21;
    if (bookingType === 'tenant') {
      const tenantId = loggedInTenantId || formData.tenant_id;
      const { data: tenantData } = await supabase
        .from('tenants')
        .select('meeting_discount_percentage, vat_rate')
        .eq('id', tenantId)
        .single();
      discountPercentage = Number(tenantData?.meeting_discount_percentage) || 0;
      bookingVatRate = tenantData?.vat_rate ?? 21;
      console.log('Tenant discount percentage:', discountPercentage, 'from data:', tenantData);
    } else {
      const { data: customerData } = await supabase
        .from('external_customers')
        .select('meeting_discount_percentage, vat_rate')
        .eq('id', formData.external_customer_id)
        .single();
      discountPercentage = Number(customerData?.meeting_discount_percentage) || 0;
      bookingVatRate = customerData?.vat_rate ?? 21;
      console.log('Customer discount percentage:', discountPercentage, 'from data:', customerData);
    }
    const billedRate = amountWithEmbeddedVat(appliedRate, bookingVatRate);
    const grossAmount = amountWithEmbeddedVat(totalAmount, bookingVatRate);
    const discountAmount = Math.round(grossAmount * (discountPercentage / 100) * 100) / 100;
    const finalAmount = Math.round((grossAmount - discountAmount) * 100) / 100;
    console.log('Booking calculation - Total:', totalAmount, 'Discount%:', discountPercentage, 'Discount amount:', discountAmount, 'Final:', finalAmount);

    const bookingData: any = {
      space_id: formData.space_id,
      booking_date: formData.booking_date,
      start_time: formData.start_time,
      end_time: formData.end_time,
      hourly_rate: billedRate,
      total_hours: totalHours,
      total_amount: finalAmount,
      discount_percentage: discountPercentage,
      discount_amount: discountAmount,
      rate_type: rateType,
      applied_rate: billedRate,
      vat_rate: bookingVatRate,
      notes: formData.notes,
      booking_type: bookingType
    };

    if (bookingType === 'tenant') {
      const tenantId = loggedInTenantId || formData.tenant_id;
      bookingData.tenant_id = tenantId || null;
      bookingData.external_customer_id = null;
    } else {
      bookingData.tenant_id = null;
      bookingData.external_customer_id = formData.external_customer_id || null;
    }

    if (editingBooking) {
      console.log('Update data:', JSON.stringify(bookingData, null, 2));

      const { data, error } = await supabase
        .from('meeting_room_bookings')
        .update(bookingData)
        .eq('id', editingBooking.id)
        .select(`
          *,
          tenants(name, company_name),
          external_customers(id, company_name, contact_name, email, phone, street, postal_code, city, country),
          office_spaces(space_number)
        `)
        .single();

      if (error) {
        console.error('Error updating booking:', error.message);
        showNotification('Er is een fout opgetreden bij het bijwerken van de boeking.', 'error');
        return;
      }

      if (data) {
        const updatedAllBookings = allBookings.map(b => b.id === editingBooking.id ? data : b).sort((a, b) => {
          const dateCompare = b.booking_date.localeCompare(a.booking_date);
          if (dateCompare !== 0) return dateCompare;
          return b.start_time.localeCompare(a.start_time);
        });
        setAllBookings(updatedAllBookings);
        applyFilter(updatedAllBookings, selectedFilter);
      }

      showNotification('Boeking succesvol bijgewerkt!', 'success');
      setEditingBooking(null);
    } else {
      bookingData.status = 'pending';
      console.log('Insert data:', JSON.stringify(bookingData, null, 2));

      const { data, error } = await supabase
        .from('meeting_room_bookings')
        .insert(bookingData)
        .select(`
          *,
          tenants(name, company_name),
          external_customers(id, company_name, contact_name, email, phone, street, postal_code, city, country),
          office_spaces(space_number)
        `)
        .single();

      if (error) {
        console.error('Error creating booking:', error.message);
        showNotification('Er is een fout opgetreden bij het aanmaken van de boeking.', 'error');
        return;
      }

      if (data) {
        const updatedAllBookings = [data, ...allBookings].sort((a, b) => {
          const dateCompare = b.booking_date.localeCompare(a.booking_date);
          if (dateCompare !== 0) return dateCompare;
          return b.start_time.localeCompare(a.start_time);
        });
        setAllBookings(updatedAllBookings);
        applyFilter(updatedAllBookings, selectedFilter);
        await logAudit('booking_created', 'meeting_room', data.id);
        const spaceName = data.office_spaces?.space_number || 'Vergaderruimte';
        const customerName = data.tenants?.company_name || data.external_customers?.company_name || '';
        downloadIcs(`boeking-${data.booking_date}.ics`, {
          title: `${spaceName} — ${customerName}`,
          location: spaceName,
          start: bookingDateTime(data.booking_date, data.start_time),
          end: bookingDateTime(data.booking_date, data.end_time),
        });
        if (companySettings?.calendar_sync_enabled) {
          const sync = await syncBookingToOutlook(companySettings, {
            id: data.id,
            spaceName,
            date: data.booking_date,
            startTime: data.start_time,
            endTime: data.end_time,
            customerName,
          });
          if (sync.success && sync.eventId) {
            await supabase.from('meeting_room_bookings').update({ outlook_event_id: sync.eventId }).eq('id', data.id);
          }
        }
      }

      showNotification('Boeking succesvol aangemaakt!', 'success');
    }

    setShowForm(false);
    setFormData({
      space_id: '',
      tenant_id: '',
      external_customer_id: '',
      booking_date: '',
      start_time: '09:00',
      end_time: '10:00',
      hourly_rate: 25,
      notes: ''
    });
  };

  const addCurrentSlotToWaitlist = async () => {
    const { error } = await supabase.from('booking_waiting_list').insert({
      space_id: formData.space_id,
      tenant_id: bookingType === 'tenant' ? (loggedInTenantId || formData.tenant_id || null) : null,
      external_customer_id: bookingType === 'external' ? formData.external_customer_id || null : null,
      booking_date: formData.booking_date,
      start_time: formData.start_time,
      end_time: formData.end_time,
      notes: formData.notes,
      status: 'waiting',
    });
    if (error) {
      showNotification('Wachtlijst opslaan mislukt. Voer eerst de database-migratie uit.', 'error');
      return;
    }
    setShowWaitlist(false);
    showNotification('Je staat op de wachtlijst. Bij annulering krijg je een melding.', 'success');
  };

  const handleStatusChange = async (bookingId: string, newStatus: 'confirmed' | 'cancelled' | 'completed') => {
    // Prefer the unfiltered set so day/calendar actions still resolve after filters.
    const booking = allBookings.find(b => b.id === bookingId) || bookings.find(b => b.id === bookingId);

    if (!booking) {
      showNotification('Boeking niet gevonden.', 'error');
      return;
    }

    // Als de status verandert naar cancelled, update de factuur
    if (newStatus === 'cancelled' && booking.invoice_id) {
      await removeBookingFromInvoice(booking);
    }

    const { error } = await supabase
      .from('meeting_room_bookings')
      .update({ status: newStatus })
      .eq('id', bookingId);

    if (error) {
      console.error('Error updating status:', error.message);
      showNotification('Fout bij het bijwerken van de status.', 'error');
      return;
    }

    const updatedAllBookings = allBookings.map(b => b.id === bookingId ? { ...b, status: newStatus, invoice_id: newStatus === 'cancelled' ? null : b.invoice_id } : b);
    setAllBookings(updatedAllBookings);
    applyFilter(updatedAllBookings, selectedFilter);

    if (newStatus === 'cancelled') {
      const customerName = booking.tenant_id
        ? (booking.tenants?.company_name || 'Onbekende huurder')
        : (booking.external_customers?.company_name || 'Onbekende klant');

      const bookingDetails = `${booking.office_spaces?.space_number || 'Ruimte'} op ${new Date(booking.booking_date).toLocaleDateString('nl-NL')} ${booking.start_time.substring(0, 5)}-${booking.end_time.substring(0, 5)}`;

      await createAdminNotification(
        'booking_cancelled',
        'meeting_room',
        booking.id,
        customerName,
        bookingDetails,
        booking.tenant_id || undefined,
        booking.external_customer_id || undefined
      );

      const { data: waiting } = await supabase
        .from('booking_waiting_list')
        .select('id, tenant_id, external_customer_id')
        .eq('space_id', booking.space_id)
        .eq('booking_date', booking.booking_date)
        .eq('status', 'waiting')
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle();
      if (waiting) {
        await supabase.from('booking_waiting_list').update({ status: 'notified' }).eq('id', waiting.id);
        await createAdminNotification(
          'booking_pending',
          'meeting_room',
          waiting.id,
          customerName,
          `Wachtlijst: ${booking.office_spaces?.space_number || 'ruimte'} is vrij op ${booking.booking_date}`,
          waiting.tenant_id || undefined,
          waiting.external_customer_id || undefined
        );
      }
    }

    const statusText = newStatus === 'confirmed' ? 'bevestigd' : newStatus === 'cancelled' ? 'geannuleerd' : 'voltooid';
    showNotification(`Boeking is ${statusText}.`, 'success');
  };

  const handleReopen = async (bookingId: string) => {
    const booking = allBookings.find(b => b.id === bookingId);
    if (!booking) {
      showNotification('Boeking niet gevonden.', 'error');
      return;
    }

    const today = new Date();
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
    const newStatus: 'confirmed' | 'completed' = booking.booking_date < todayStr ? 'completed' : 'confirmed';

    const { data: existingBookings } = await supabase
      .from('meeting_room_bookings')
      .select('id, start_time, end_time')
      .eq('space_id', booking.space_id)
      .eq('booking_date', booking.booking_date)
      .neq('status', 'cancelled')
      .neq('id', bookingId);

    if (existingBookings && existingBookings.length > 0) {
      const newStart = booking.start_time;
      const newEnd = booking.end_time;
      const hasOverlap = existingBookings.some((b: any) => (
        (newStart >= b.start_time && newStart < b.end_time) ||
        (newEnd > b.start_time && newEnd <= b.end_time) ||
        (newStart <= b.start_time && newEnd >= b.end_time)
      ));
      if (hasOverlap) {
        showNotification('Kan niet heropenen: de ruimte is al geboekt op deze tijd.', 'error');
        return;
      }
    }

    const { error } = await supabase
      .from('meeting_room_bookings')
      .update({ status: newStatus })
      .eq('id', bookingId);

    if (error) {
      console.error('Error reopening booking:', error.message);
      showNotification('Fout bij het heropenen van de boeking.', 'error');
      return;
    }

    const updatedAllBookings = allBookings.map(b => b.id === bookingId ? { ...b, status: newStatus } : b);
    setAllBookings(updatedAllBookings);
    applyFilter(updatedAllBookings, selectedFilter);

    showNotification(`Boeking is heropend als ${newStatus === 'completed' ? 'voltooid' : 'bevestigd'}.`, 'success');
  };

  const confirmDelete = (bookingId: string) => {
    setDeleteConfirmId(bookingId);
  };

  const handleDelete = async () => {
    if (!deleteConfirmId) return;
    const bookingId = deleteConfirmId;
    setDeleteConfirmId(null);

    // Haal de boeking op voordat we deze verwijderen
    const booking = bookings.find(b => b.id === bookingId);

    if (!booking) {
      showNotification('Boeking niet gevonden.', 'error');
      return;
    }

    // Als de boeking aan een factuur is gekoppeld, update de factuur
    if (booking.invoice_id) {
      await removeBookingFromInvoice(booking);
    }

    const { error } = await supabase
      .from('meeting_room_bookings')
      .delete()
      .eq('id', bookingId);

    if (error) {
      console.error('Error deleting booking:', error.message);
      showNotification('Fout bij het verwijderen van de boeking.', 'error');
      return;
    }

    // Update state to remove the deleted booking
    setBookings(prev => prev.filter(b => b.id !== bookingId));
    setAllBookings(prev => prev.filter(b => b.id !== bookingId));

    showNotification('Boeking succesvol verwijderd.', 'success');
  };

  const removeBookingFromInvoice = async (booking: Booking) => {
    if (!booking.invoice_id) {
      return;
    }

    // Haal de factuur op
    const { data: invoice, error: invoiceError } = await supabase
      .from('invoices')
      .select('*')
      .eq('id', booking.invoice_id)
      .single();

    if (invoiceError || !invoice) {
      console.error('Error fetching invoice:', invoiceError);
      return;
    }

    // Alleen draft facturen kunnen worden aangepast
    if (invoice.status !== 'draft') {
      showNotification('Deze factuur is al verstuurd en kan niet meer worden gewijzigd.', 'error');
      return;
    }

    const vatRate = invoice.vat_rate;

    // Bereken nieuwe bedragen zonder deze boeking
    const newSubtotal = Math.max(0, parseFloat(invoice.subtotal) - booking.total_amount);
    const newVatAmount = newSubtotal * (vatRate / 100);
    const newTotal = newSubtotal + newVatAmount;

    // Verwijder de boeking uit de notes
    let rateDescription = '';
    if (booking.rate_type === 'half_day') {
      rateDescription = `dagdeel tarief €${(booking.applied_rate || 0).toFixed(2)}`;
    } else if (booking.rate_type === 'full_day') {
      rateDescription = `hele dag tarief €${(booking.applied_rate || 0).toFixed(2)}`;
    } else {
      const hourlyRate = booking.applied_rate || (booking.hourly_rate || 0);
      rateDescription = `${booking.total_hours}u × €${hourlyRate.toFixed(2)}`;
    }

    // Calculate original amount (before discount)
    const originalAmount = booking.total_amount + (booking.discount_amount || 0);

    // Create booking line without discount note (show original amount)
    const bookingLine = `- ${new Date(booking.booking_date + 'T00:00:00').toLocaleDateString('nl-NL', { day: '2-digit', month: '2-digit', year: 'numeric' })} ${booking.start_time.substring(0, 5)}-${booking.end_time.substring(0, 5)} (${rateDescription}) = €${originalAmount.toFixed(2)}`;

    // Create discount line if applicable
    const hasDiscount = booking.discount_percentage && booking.discount_percentage > 0 && booking.discount_amount && booking.discount_amount > 0;
    const discountLine = hasDiscount
      ? `- Korting ${booking.discount_percentage}% huurderkorting = €${booking.discount_amount.toFixed(2)}`
      : '';

    let updatedNotes = invoice.notes || '';
    const lines = updatedNotes.split('\n');
    // Filter out both the booking line and the discount line
    const filteredLines = lines.filter(line => {
      const trimmedLine = line.trim();
      return trimmedLine !== bookingLine.trim() && trimmedLine !== discountLine.trim();
    });
    updatedNotes = filteredLines.join('\n').trim();

    // Als er geen boekingen meer zijn, verwijder de factuur
    const remainingBookingLines = filteredLines.filter(line => line.startsWith('-')).length;

    if (remainingBookingLines === 0) {
      const { error: deleteError } = await supabase
        .from('invoices')
        .delete()
        .eq('id', booking.invoice_id);

      if (deleteError) {
        console.error('Error deleting invoice:', deleteError);
        showNotification('Fout bij het verwijderen van de factuur.', 'error');
        return;
      }

      showNotification('Factuur is verwijderd omdat er geen boekingen meer zijn.', 'info');
      return;
    }

    // Update de factuur
    const { error: updateError } = await supabase
      .from('invoices')
      .update({
        subtotal: newSubtotal,
        vat_amount: newVatAmount,
        amount: newTotal,
        notes: updatedNotes || null
      })
      .eq('id', booking.invoice_id);

    if (updateError) {
      console.error('Error updating invoice:', updateError);
      showNotification('Fout bij het bijwerken van de factuur.', 'error');
      return;
    }

    showNotification('Factuur is bijgewerkt.', 'info');
  };

  const handleLinkToInvoice = async (booking: Booking) => {
    const customerId = booking.booking_type === 'tenant' ? booking.tenant_id : booking.external_customer_id;
    if (!customerId) return;

    let query = supabase
      .from('invoices')
      .select('id, invoice_number, invoice_date, amount, status, invoice_month')
      .order('invoice_date', { ascending: false });

    if (booking.booking_type === 'tenant') {
      query = query.eq('tenant_id', customerId);
    } else {
      query = query.eq('external_customer_id', customerId);
    }

    const { data } = await query;
    setExistingInvoices(data || []);
    setSelectedInvoiceId('');
    setLinkDialogBooking(booking);
  };

  const handleConfirmLink = async () => {
    if (!linkDialogBooking || !selectedInvoiceId) return;

    try {
      const { error } = await supabase
        .from('meeting_room_bookings')
        .update({ invoice_id: selectedInvoiceId })
        .eq('id', linkDialogBooking.id);

      if (error) throw error;

      const booking = linkDialogBooking;
      const spaceName = booking.office_spaces?.space_number || 'Vergaderruimte';
      const dateStr = new Date(booking.booking_date + 'T00:00:00').toLocaleDateString('nl-NL', { day: '2-digit', month: '2-digit', year: 'numeric' });
      const timeStr = `${booking.start_time.substring(0, 5)}-${booking.end_time.substring(0, 5)}`;
      const description = `${spaceName} - ${dateStr} ${timeStr}`;

      const { data: existingItems } = await supabase
        .from('invoice_line_items')
        .select('id')
        .eq('invoice_id', selectedInvoiceId)
        .eq('booking_id', booking.id)
        .maybeSingle();

      if (!existingItems) {
        const isFlatRate = booking.rate_type === 'half_day' || booking.rate_type === 'full_day';
        const qty = isFlatRate ? 1 : booking.total_hours;
        const unitPrice = isFlatRate ? booking.total_amount : (booking.applied_rate || booking.hourly_rate);
        await supabase
          .from('invoice_line_items')
          .insert({
            invoice_id: selectedInvoiceId,
            booking_id: booking.id,
            description,
            quantity: qty,
            unit_price: unitPrice,
            amount: booking.total_amount,
            calculation_type: 'quantity_price',
          });
      }

      showNotification('Boeking succesvol gekoppeld aan factuur', 'success');
      setLinkDialogBooking(null);
      await loadData();
    } catch (error) {
      console.error('Error linking booking:', error);
      showNotification('Fout bij het koppelen aan factuur', 'error');
    }
  };

  const handleSpaceChange = (spaceId: string) => {
    setFormData({
      ...formData,
      space_id: spaceId,
      hourly_rate: meetingRoomRates.hourly_rate || 25
    });
  };

  const handleExportCSV = (exportBookings: Booking[]) => {
    const formatDate = (dateStr: string) => {
      const [year, month, day] = dateStr.split('-');
      return `${day}-${month}-${year}`;
    };

    const getCustomerName = (booking: Booking) => {
      if (booking.booking_type === 'external') {
        return booking.external_customers?.company_name || booking.external_customers?.contact_name || '';
      }
      return booking.tenants?.company_name || booking.tenants?.name || '';
    };

    const getBookingType = (booking: Booking) => {
      return booking.booking_type === 'external' ? 'Extern' : 'Intern';
    };

    const getStatusLabel = (status: string) => {
      switch (status) {
        case 'pending': return 'In afwachting';
        case 'confirmed': return 'Bevestigd';
        case 'completed': return 'Voltooid';
        case 'cancelled': return 'Geannuleerd';
        default: return status;
      }
    };

    const getRateDisplay = (booking: Booking) => {
      if (booking.rate_type) {
        return getRateLabel(booking.rate_type);
      }
      return `€${booking.hourly_rate}/uur`;
    };

    const headers = ['Datum', 'Starttijd', 'Eindtijd', 'Ruimte', 'Klant', 'Type', 'Uren', 'Tarief', 'Bedrag', 'Status', 'Gefactureerd'];
    const rows = exportBookings.map(booking => [
      formatDate(booking.booking_date),
      booking.start_time.substring(0, 5),
      booking.end_time.substring(0, 5),
      booking.office_spaces?.space_number || '',
      getCustomerName(booking),
      getBookingType(booking),
      booking.total_hours.toFixed(1),
      getRateDisplay(booking),
      booking.total_amount.toFixed(2).replace('.', ','),
      getStatusLabel(booking.status),
      booking.invoice_id ? 'Ja' : 'Nee'
    ]);

    const csvContent = '\uFEFF' + [headers, ...rows].map(row =>
      row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(';')
    ).join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const today = new Date().toISOString().split('T')[0];
    link.href = url;
    link.download = `vergaderruimte-boekingen-${today}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return <SkeletonTable />;
  }

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <div className="fixed top-4 right-4 z-50 space-y-2 max-w-md">
        {notifications.map((notification) => (
          <div
            key={notification.id}
            className={`flex items-start gap-3 p-4 rounded-lg shadow-lg border backdrop-blur-sm animate-slide-in ${
              notification.type === 'success'
                ? 'bg-green-900/90 border-green-700 text-green-100'
                : notification.type === 'error'
                ? 'bg-red-900/90 border-red-700 text-red-100'
                : 'bg-blue-900/90 border-blue-700 text-blue-100'
            }`}
          >
            {notification.type === 'success' && <CheckCircle size={20} className="flex-shrink-0 mt-0.5" />}
            {notification.type === 'error' && <XCircle size={20} className="flex-shrink-0 mt-0.5" />}
            {notification.type === 'info' && <Info size={20} className="flex-shrink-0 mt-0.5" />}
            <p className="text-sm font-medium flex-1">{notification.message}</p>
            <button
              onClick={() => setNotifications(prev => prev.filter(n => n.id !== notification.id))}
              className="flex-shrink-0 hover:opacity-70 transition-opacity"
            >
              <X size={16} />
            </button>
          </div>
        ))}
      </div>

      <div className="flex-shrink-0 mb-4">
        <div className="flex items-center justify-end mb-4 gap-2">
          <button
            onClick={() => handleExportCSV(bookings)}
            className="flex items-center gap-2 px-4 py-2 bg-dark-700 text-gray-300 rounded-lg hover:bg-dark-600 transition-colors font-medium"
            title="Exporteer als CSV"
          >
            <Download size={20} />
            Exporteer CSV
          </button>
          <button
            onClick={loadData}
            className="flex items-center gap-2 px-4 py-2 bg-dark-700 text-gray-300 rounded-lg hover:bg-dark-600 transition-colors font-medium"
            title="Ververs gegevens"
          >
            <RefreshCw size={20} />
            Ververs
          </button>
        </div>
        <div className="bg-dark-900 rounded-lg shadow-lg border border-dark-700 p-2">
          <div className="flex gap-2 flex-wrap">
            <button
              onClick={() => setSelectedView('calendar')}
              className={`flex items-center gap-2 px-4 py-3 rounded-lg font-medium transition-colors ${
                selectedView === 'calendar'
                  ? 'bg-gold-500 text-white'
                  : 'text-gray-300 hover:bg-dark-800'
              }`}
            >
              <CalendarDays size={18} />
              Kalender
            </button>
            <button
              onClick={() => setSelectedView('day')}
              className={`flex items-center gap-2 px-4 py-3 rounded-lg font-medium transition-colors ${
                selectedView === 'day'
                  ? 'bg-gold-500 text-white'
                  : 'text-gray-300 hover:bg-dark-800'
              }`}
            >
              <Sun size={18} />
              Dag
            </button>
            <button
              onClick={() => setSelectedView('list')}
              className={`flex items-center gap-2 px-4 py-3 rounded-lg font-medium transition-colors ${
                selectedView === 'list'
                  ? 'bg-gold-500 text-white'
                  : 'text-gray-300 hover:bg-dark-800'
              }`}
            >
              <AlertCircle size={18} />
              Lijst
            </button>
            <button
              onClick={() => setSelectedView('invoiced')}
              className={`flex items-center gap-2 px-4 py-3 rounded-lg font-medium transition-colors ${
                selectedView === 'invoiced'
                  ? 'bg-gold-500 text-white'
                  : 'text-gray-300 hover:bg-dark-800'
              }`}
            >
              <CheckCircle size={18} />
              Gefactureerd
            </button>
          </div>
        </div>
      </div>

      {showForm && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 overflow-y-auto">
          <div className="bg-dark-900 rounded-lg p-6 w-full max-w-2xl my-8 mx-4 border border-dark-700">
            <h3 className="text-xl font-bold text-gray-100 mb-4">{editingBooking ? 'Boeking Bewerken' : 'Nieuwe Boeking'}</h3>

            <div className="flex gap-2 mb-4">
              <div className="flex gap-2 w-full">
                <button
                  type="button"
                  onClick={() => setBookingType('tenant')}
                  className={`px-4 py-2 font-medium rounded-lg transition-all ${
                    bookingType === 'tenant'
                      ? 'bg-gold-500 text-white shadow-lg'
                      : 'bg-dark-700 text-gray-400 hover:bg-dark-600 hover:text-gray-300'
                  }`}
                >
                  Huurder
                </button>
                <button
                  type="button"
                  onClick={() => setBookingType('external')}
                  className={`px-4 py-2 font-medium rounded-lg transition-all ${
                    bookingType === 'external'
                      ? 'bg-gold-500 text-white shadow-lg'
                      : 'bg-dark-700 text-gray-400 hover:bg-dark-600 hover:text-gray-300'
                  }`}
                >
                  Externe partij
                </button>
              </div>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-200 mb-1">
                  Vergaderruimte
                </label>
                <select
                  value={formData.space_id}
                  onChange={(e) => handleSpaceChange(e.target.value)}
                  className="w-full px-3 py-2 bg-dark-800 border border-dark-600 text-gray-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-gold-500"
                  required
                >
                  <option value="">Selecteer een ruimte</option>
                  {meetingRooms.map((room) => (
                    <option key={room.id} value={room.id}>
                      {room.space_number} {room.hourly_rate && `- €${room.hourly_rate}/uur`}
                    </option>
                  ))}
                </select>
              </div>

              {!loggedInTenantId && bookingType === 'tenant' && (
                <div>
                  <label className="block text-sm font-medium text-gray-200 mb-1">
                    Huurder
                  </label>
                  <select
                    value={formData.tenant_id}
                    onChange={(e) => setFormData({ ...formData, tenant_id: e.target.value })}
                    className="w-full px-3 py-2 bg-dark-800 border border-dark-600 text-gray-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-gold-500"
                    required
                  >
                    <option value="">Selecteer een huurder</option>
                    {tenants.map((tenant) => (
                      <option key={tenant.id} value={tenant.id}>
                        {tenant.name} {tenant.company_name && `(${tenant.company_name})`}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {bookingType === 'external' && (
                <div>
                  <label className="block text-sm font-medium text-gray-200 mb-1">
                    Externe klant *
                  </label>
                  <select
                    value={formData.external_customer_id}
                    onChange={(e) => setFormData({ ...formData, external_customer_id: e.target.value })}
                    className="w-full px-3 py-2 bg-dark-800 border border-dark-600 text-gray-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-gold-500"
                    required
                  >
                    <option value="">Selecteer een externe klant</option>
                    {externalCustomers.map((customer) => (
                      <option key={customer.id} value={customer.id}>
                        {customer.company_name} ({customer.contact_name})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-200 mb-1">
                    Datum
                  </label>
                  <InlineDatePicker
                    value={formData.booking_date}
                    onChange={(date) => setFormData({ ...formData, booking_date: date })}
                  />
                </div>

                <div className="flex flex-col gap-4 flex-1">
                  <div className="flex gap-4">
                    <div className="flex-1">
                      <label className="block text-sm font-medium text-gray-200 mb-1">
                        Starttijd
                      </label>
                      <select
                        value={formData.start_time}
                        onChange={(e) => setFormData({ ...formData, start_time: e.target.value })}
                        className="w-full px-3 py-2 bg-dark-800 border border-dark-600 text-gray-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-gold-500"
                        size={5}
                        required
                      >
                        {Array.from({ length: 20 }, (_, i) => {
                          const hour = Math.floor(i / 2) + 8;
                          const minutes = i % 2 === 0 ? '00' : '30';
                          const time = `${String(hour).padStart(2, '0')}:${minutes}`;
                          return (
                            <option key={time} value={time}>
                              {time}
                            </option>
                          );
                        })}
                      </select>
                    </div>

                    <div className="flex-1">
                      <label className="block text-sm font-medium text-gray-200 mb-1">
                        Eindtijd
                      </label>
                      <select
                        value={formData.end_time}
                        onChange={(e) => setFormData({ ...formData, end_time: e.target.value })}
                        className="w-full px-3 py-2 bg-dark-800 border border-dark-600 text-gray-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-gold-500"
                        size={5}
                        required
                      >
                        {Array.from({ length: 20 }, (_, i) => {
                          const hour = Math.floor(i / 2) + 8;
                          const minutes = i % 2 === 0 ? '00' : '30';
                          const time = `${String(hour).padStart(2, '0')}:${minutes}`;
                          return (
                            <option key={time} value={time}>
                              {time}
                            </option>
                          );
                        })}
                      </select>
                    </div>
                  </div>

                  {slotSuggestions.length > 0 && (
                    <div className="mt-3 p-3 rounded-lg bg-amber-500/10 border border-amber-500/20 space-y-2">
                      <p className="text-xs text-amber-300">Vrije alternatieven op deze dag:</p>
                      <div className="flex flex-wrap gap-2">
                        {slotSuggestions.map(slot => (
                          <button
                            key={`${slot.start}-${slot.end}`}
                            type="button"
                            onClick={() => {
                              setFormData({ ...formData, start_time: slot.start, end_time: slot.end });
                              setSlotSuggestions([]);
                              setShowWaitlist(false);
                            }}
                            className="px-3 py-1 text-xs rounded-full bg-dark-800 text-gray-100 border border-dark-600 hover:border-gold-500"
                          >
                            {slot.start}–{slot.end}
                          </button>
                        ))}
                      </div>
                      {showWaitlist && (
                        <button
                          type="button"
                          onClick={addCurrentSlotToWaitlist}
                          className="text-xs text-gold-400 hover:text-gold-300"
                        >
                          Zet dit tijdslot op de wachtlijst
                        </button>
                      )}
                    </div>
                  )}

                  {(() => {
                    const totalHours = calculateTotalHours(formData.start_time, formData.end_time);
                    const hasRates = meetingRoomRates.hourly_rate > 0;
                    console.log('Form preview calculation:', {
                      totalHours,
                      hasRates,
                      meetingRoomRates: {
                        hourly: meetingRoomRates.hourly_rate,
                        halfDay: meetingRoomRates.half_day_rate,
                        fullDay: meetingRoomRates.full_day_rate
                      }
                    });
                    const rateInfo = hasRates ? calculateOptimalRate(
                      totalHours,
                      meetingRoomRates.hourly_rate,
                      meetingRoomRates.half_day_rate || undefined,
                      meetingRoomRates.full_day_rate || undefined
                    ) : { rateType: 'hourly' as const, appliedRate: 25, totalAmount: totalHours * 25 };

                    let discountPercentage = 0;
                    if (bookingType === 'tenant') {
                      const tenantId = loggedInTenantId || formData.tenant_id;
                      const selectedTenant = tenants.find(t => t.id === tenantId);
                      discountPercentage = Number(selectedTenant?.meeting_discount_percentage) || 0;
                      console.log('Preview - Tenant:', selectedTenant?.name, 'Discount:', discountPercentage, 'Full tenant data:', selectedTenant);
                    } else {
                      const selectedCustomer = externalCustomers.find(c => c.id === formData.external_customer_id);
                      discountPercentage = Number(selectedCustomer?.meeting_discount_percentage) || 0;
                      console.log('Preview - Customer:', selectedCustomer?.company_name, 'Discount:', discountPercentage, 'Full customer data:', selectedCustomer);
                    }
                    const discountAmount = (rateInfo.totalAmount * discountPercentage) / 100;
                    const finalAmount = rateInfo.totalAmount - discountAmount;

                    return (
                      <div className="space-y-3">
                        <div className="grid grid-cols-3 gap-3">
                          <div className={`p-3 rounded-lg border ${rateInfo.rateType === 'hourly' ? 'border-gold-500 bg-gold-500/10' : 'border-dark-600 bg-dark-800'}`}>
                            <div className="text-xs text-gray-400 mb-1">Uurtarief</div>
                            <div className="text-sm font-medium text-gray-100">
                              {meetingRoomRates.hourly_rate ? `€${meetingRoomRates.hourly_rate}/uur` : '-'}
                            </div>
                          </div>
                          <div className={`p-3 rounded-lg border ${rateInfo.rateType === 'half_day' ? 'border-gold-500 bg-gold-500/10' : 'border-dark-600 bg-dark-800'}`}>
                            <div className="text-xs text-gray-400 mb-1">Dagdeel (4+ uur)</div>
                            <div className="text-sm font-medium text-gray-100">
                              {meetingRoomRates.half_day_rate ? `€${meetingRoomRates.half_day_rate}` : '-'}
                            </div>
                          </div>
                          <div className={`p-3 rounded-lg border ${rateInfo.rateType === 'full_day' ? 'border-gold-500 bg-gold-500/10' : 'border-dark-600 bg-dark-800'}`}>
                            <div className="text-xs text-gray-400 mb-1">Hele dag (8+ uur)</div>
                            <div className="text-sm font-medium text-gray-100">
                              {meetingRoomRates.full_day_rate ? `€${meetingRoomRates.full_day_rate}` : '-'}
                            </div>
                          </div>
                        </div>
                        <div className="space-y-2">
                          <div className="flex items-center justify-between p-3 bg-dark-700 rounded-lg border border-gold-500">
                            <div>
                              <span className="text-sm text-gray-400">Toegepast tarief: </span>
                              <span className="text-sm font-medium text-gold-400">{getRateLabel(rateInfo.rateType)}</span>
                              <span className="text-sm text-gray-400"> ({totalHours} uur)</span>
                              <span className={`ml-2 text-xs px-1.5 py-0.5 rounded ${meetingRoomRates.vat_inclusive ? 'bg-blue-500/20 text-blue-400' : 'bg-amber-500/20 text-amber-400'}`}>
                                {meetingRoomRates.vat_inclusive ? 'incl. BTW' : 'excl. BTW'}
                              </span>
                            </div>
                            <div className="text-lg font-semibold text-gold-400">
                              €{finalAmount.toFixed(2)}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  <div>
                    <label className="block text-sm font-medium text-gray-200 mb-1">
                      Notities
                    </label>
                    <textarea
                      value={formData.notes}
                      onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                      rows={2}
                      className="w-full px-3 py-2 bg-dark-800 border border-dark-600 text-gray-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-gold-500"
                    />
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => { setShowForm(false); setEditingBooking(null); }}
                  className="px-4 py-2 bg-dark-700 text-gray-200 rounded-lg hover:bg-dark-600 transition-colors"
                >
                  Annuleren
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-gold-500 text-white rounded-lg hover:bg-gold-600 transition-colors"
                >
                  {editingBooking ? 'Boeking Bijwerken' : 'Boeking Aanmaken'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {selectedView === 'calendar' && (
        <div className="flex-1 min-h-0 overflow-hidden">
          <BookingCalendar
            loggedInTenantId={loggedInTenantId}
            onBookingChange={async (action, bookingId) => {
          if (action === 'cancelled') {
            // Remove cancelled booking from lists
            setBookings(prev => prev.filter(b => b.id !== bookingId));
            setAllBookings(prev => prev.filter(b => b.id !== bookingId));
          } else if (action === 'created') {
            // Fetch the new booking and add to lists
            const { data: newBooking } = await supabase
              .from('meeting_room_bookings')
              .select(`
                *,
                tenants(name, company_name),
                external_customers(id, company_name, contact_name, email, phone, street, postal_code, city, country),
                office_spaces(space_number)
              `)
              .eq('id', bookingId)
              .single();

            if (newBooking) {
              setAllBookings(prev => {
                const sorted = [newBooking, ...prev].sort((a, b) => {
                  const companyA = a.booking_type === 'external'
                    ? a.external_customers?.company_name || ''
                    : a.tenants?.company_name || a.tenants?.name || '';
                  const companyB = b.booking_type === 'external'
                    ? b.external_customers?.company_name || ''
                    : b.tenants?.company_name || b.tenants?.name || '';
                  const companyCompare = companyA.localeCompare(companyB);
                  if (companyCompare !== 0) return companyCompare;
                  const dateCompare = a.booking_date.localeCompare(b.booking_date);
                  if (dateCompare !== 0) return dateCompare;
                  return a.start_time.localeCompare(b.start_time);
                });
                return sorted;
              });
              applyFilter([newBooking, ...allBookings], selectedFilter);
            }
          } else if (action === 'updated') {
            // Fetch updated booking and update in lists
            const { data: updatedBooking } = await supabase
              .from('meeting_room_bookings')
              .select(`
                *,
                tenants(name, company_name),
                external_customers(id, company_name, contact_name, email, phone, street, postal_code, city, country),
                office_spaces(space_number)
              `)
              .eq('id', bookingId)
              .single();

            if (updatedBooking) {
              setBookings(prev => prev.map(b => b.id === bookingId ? updatedBooking : b));
              setAllBookings(prev => prev.map(b => b.id === bookingId ? updatedBooking : b));
            }
          }
        }} />
        </div>
      )}

      {selectedView === 'day' && (
        <BookingDayView
          bookings={allBookings}
          filter={selectedFilter}
          onFilterChange={(next) => {
            setSelectedFilter(next);
            applyFilter(allBookings, next);
          }}
          onAccept={(bookingId) => handleStatusChange(bookingId, 'confirmed')}
          onReject={(bookingId) => handleStatusChange(bookingId, 'cancelled')}
          onEdit={(dayBooking) => {
            const booking = allBookings.find((b) => b.id === dayBooking.id);
            if (!booking) return;
            setEditingBooking(booking);
            setBookingType(booking.booking_type);
            setFormData({
              space_id: booking.space_id || '',
              tenant_id: booking.tenant_id || '',
              external_customer_id: booking.external_customer_id || '',
              booking_date: booking.booking_date,
              start_time: booking.start_time,
              end_time: booking.end_time,
              hourly_rate: booking.hourly_rate || meetingRoomRates.hourly_rate || 25,
              notes: booking.notes || '',
            });
            setShowForm(true);
          }}
          loggedInTenantId={loggedInTenantId}
        />
      )}

      {selectedView === 'list' && (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        <div className="bg-dark-900 rounded-lg shadow-lg border border-dark-700 overflow-hidden flex-1 min-h-0 flex flex-col">
          <div className="flex-shrink-0 flex justify-between items-center px-4 py-3 bg-dark-800 border-b border-amber-500">
            <h2 className="text-lg font-bold text-gray-100">
              Vergaderruimte Boekingen
            </h2>
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() => downloadCsv(
                  `boekingen-${new Date().toISOString().slice(0, 10)}.csv`,
                  ['Datum', 'Start', 'Eind', 'Ruimte', 'Klant', 'Status', 'Bedrag'],
                  bookings.map(b => [
                    b.booking_date,
                    b.start_time,
                    b.end_time,
                    b.office_spaces?.space_number || '',
                    b.tenants?.company_name || b.external_customers?.company_name || '',
                    b.status,
                    b.total_amount,
                  ])
                )}
                className="flex items-center gap-1.5 px-3 py-1.5 text-sm bg-dark-700 text-gray-200 rounded-lg border border-dark-600 hover:bg-dark-600"
              >
                <Download size={14} />
                CSV
              </button>
              <div className="relative w-56">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Zoek op klant, ruimte..."
                  className="w-full px-3 py-1.5 bg-dark-700 border border-dark-600 text-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-gold-500 pl-9"
                />
              </div>
              <div className="flex items-center gap-2">
                <label className="text-xs text-gray-400">Van</label>
                <input
                  type="date"
                  value={dateRange.from}
                  onChange={(e) => setDateRange(prev => ({ ...prev, from: e.target.value }))}
                  className="px-3 py-1.5 bg-dark-700 border border-dark-600 text-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-gold-500"
                />
                <label className="text-xs text-gray-400">Tot</label>
                <input
                  type="date"
                  value={dateRange.to}
                  onChange={(e) => setDateRange(prev => ({ ...prev, to: e.target.value }))}
                  className="px-3 py-1.5 bg-dark-700 border border-dark-600 text-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-gold-500"
                />
              </div>
              <div className="flex items-center gap-2">
                <Filter size={16} className="text-gray-400" />
                <select
                  value={selectedTenantFilter}
                  onChange={(e) => handleTenantFilterChange(e.target.value)}
                  className="px-3 py-1.5 bg-dark-700 border border-dark-600 text-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-gold-500"
                >
                  <option value="all">Alle klanten</option>
                  <optgroup label="Huurders">
                    {tenants.map((tenant) => (
                      <option key={tenant.id} value={tenant.id}>
                        {tenant.company_name || tenant.name}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Externe klanten">
                    {externalCustomers.map((customer) => (
                      <option key={customer.id} value={customer.id}>
                        {customer.company_name}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => {
                    setSelectedFilter('upcoming');
                    applyFilter(allBookings, 'upcoming');
                  }}
                  className={`px-3 py-1.5 rounded-lg transition-colors text-sm ${
                    selectedFilter === 'upcoming'
                      ? 'bg-gold-600 text-white'
                      : 'bg-dark-700 text-gray-300 hover:bg-dark-600'
                  }`}
                >
                  Aankomend
                </button>
                <button
                  onClick={() => {
                    setSelectedFilter('internal');
                    applyFilter(allBookings, 'internal');
                  }}
                  className={`px-3 py-1.5 rounded-lg transition-colors text-sm ${
                    selectedFilter === 'internal'
                      ? 'bg-gold-600 text-white'
                      : 'bg-dark-700 text-gray-300 hover:bg-dark-600'
                  }`}
                >
                  Intern
                </button>
                <button
                  onClick={() => {
                    setSelectedFilter('external');
                    applyFilter(allBookings, 'external');
                  }}
                  className={`px-3 py-1.5 rounded-lg transition-colors text-sm ${
                    selectedFilter === 'external'
                      ? 'bg-gold-600 text-white'
                      : 'bg-dark-700 text-gray-300 hover:bg-dark-600'
                  }`}
                >
                  Extern
                </button>
                <button
                  onClick={() => {
                    setSelectedFilter('all');
                    applyFilter(allBookings, 'all');
                  }}
                  className={`px-3 py-1.5 rounded-lg transition-colors text-sm ${
                    selectedFilter === 'all'
                      ? 'bg-gold-600 text-white'
                      : 'bg-dark-700 text-gray-300 hover:bg-dark-600'
                  }`}
                >
                  Alle
                </button>
                <button
                  onClick={() => {
                    setSelectedFilter('cancelled');
                    applyFilter(allBookings, 'cancelled');
                  }}
                  className={`px-3 py-1.5 rounded-lg transition-colors text-sm ${
                    selectedFilter === 'cancelled'
                      ? 'bg-red-600 text-white'
                      : 'bg-dark-700 text-gray-300 hover:bg-dark-600'
                  }`}
                >
                  Geannuleerd
                </button>
              </div>
            </div>
          </div>
          <div className="flex-1 min-h-0 overflow-auto">
            <table className="w-full table-fixed min-w-[1000px]">
            <thead className="sticky top-0 z-10">
              <tr className="border-b border-dark-700 text-gray-300 text-xs uppercase bg-dark-800">
                <th className="text-left px-4 py-3 font-semibold w-[14%]">
                  Datum & Tijd
                </th>
                <th className="text-left px-4 py-3 font-semibold w-[9%]">
                  Ruimte
                </th>
                <th className="text-left px-4 py-3 font-semibold w-[15%]">
                  Klant
                </th>
                <th className="text-left px-4 py-3 font-semibold w-[10%]">
                  Duur
                </th>
                <th className="text-left px-4 py-3 font-semibold w-[9%]">
                  Status
                </th>
                <th className="text-center px-4 py-3 font-semibold w-[10%]">
                  Factuur
                </th>
                <th className="text-center px-4 py-3 font-semibold w-[24%]">
                  Acties
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-dark-700">
              {bookings.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12">
                    <div className="flex flex-col items-center">
                      <CheckCircle size={48} className="text-green-500 mb-4" />
                      <p className="text-gray-400">Geen boekingen gevonden</p>
                    </div>
                  </td>
                </tr>
              ) : (
                (() => {
                  const listStartIndex = (currentPage - 1) * pageSize;
                  const paginatedBookings = bookings.slice(listStartIndex, listStartIndex + pageSize);
                  return paginatedBookings.map((booking) => (
                  <tr
                    key={booking.id}
                    className={`hover:bg-dark-800/50 transition-colors ${
                      booking.status === 'cancelled'
                        ? 'opacity-50 bg-red-900/10'
                        : ''
                    }`}
                  >
                    <td className="px-4 py-3 w-[14%]">
                      <div className="text-sm text-gray-200 font-medium">
                        Week {getWeekNumber(new Date(booking.booking_date + 'T00:00:00'))} - {new Date(booking.booking_date + 'T00:00:00').toLocaleDateString('nl-NL', { day: '2-digit', month: 'short', year: 'numeric' })}
                      </div>
                      <div className="text-xs text-gray-400 mt-0.5">
                        {booking.start_time.substring(0, 5)} - {booking.end_time.substring(0, 5)}
                      </div>
                    </td>
                    <td className="px-4 py-3 w-[9%]">
                      <div className="text-sm font-medium text-gray-200">
                        {booking.office_spaces?.space_number}
                      </div>
                    </td>
                    <td className="px-4 py-3 w-[15%]">
                      {booking.booking_type === 'external' ? (
                        <>
                          <div className="text-sm text-gray-200">{booking.external_customers?.contact_name}</div>
                          <div className="text-xs text-gray-400 mt-0.5">{booking.external_customers?.company_name}</div>
                        </>
                      ) : (
                        <>
                          <div className="text-sm text-gray-200">{booking.tenants?.name}</div>
                          {booking.tenants?.company_name && (
                            <div className="text-xs text-gray-400 mt-0.5">{booking.tenants.company_name}</div>
                          )}
                        </>
                      )}
                    </td>
                    <td className="px-4 py-3 w-[10%]">
                      <div className="text-sm text-gray-200">
                        {booking.total_hours.toFixed(1)} uur
                      </div>
                      <div className="text-xs text-gray-400 mt-0.5">
                        {booking.rate_type ? getRateLabel(booking.rate_type) : `€${booking.hourly_rate}/uur`}
                      </div>
                    </td>
                    <td className="px-4 py-3 w-[9%]">
                      <span
                        className={`inline-flex items-center px-2.5 py-1 text-xs font-medium rounded-full ${
                          booking.status === 'pending'
                            ? 'bg-yellow-900/50 text-yellow-300 border border-yellow-700/50'
                            : booking.status === 'confirmed'
                            ? 'bg-blue-900/50 text-blue-300 border border-blue-700/50'
                            : booking.status === 'completed'
                            ? 'bg-green-900/50 text-green-300 border border-green-700/50'
                            : 'bg-red-900/50 text-red-300 border border-red-700/50'
                        }`}
                      >
                        {booking.status === 'pending'
                          ? 'In afwachting'
                          : booking.status === 'confirmed'
                          ? 'Bevestigd'
                          : booking.status === 'completed'
                          ? 'Voltooid'
                          : 'Geannuleerd'}
                      </span>
                    </td>
                    <td className="px-4 py-3 w-[10%]">
                      <div className="flex items-center justify-center">
                        {booking.invoice_id ? (
                          <span className="inline-flex items-center px-2.5 py-1 text-xs font-medium rounded-full bg-green-900/50 text-green-300 border border-green-700/50">
                            <Check size={14} className="mr-1" />
                            Ja
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2.5 py-1 text-xs font-medium rounded-full bg-gray-800/50 text-gray-400 border border-gray-700/50">
                            <X size={14} className="mr-1" />
                            Nee
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 w-[24%]">
                      <div className="flex items-center justify-center gap-3">
                        {!loggedInTenantId && booking.status === 'pending' && (
                          <button
                            onClick={() => handleStatusChange(booking.id, 'confirmed')}
                            className="p-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors"
                            title="Bevestig boeking"
                          >
                            <CheckCircle size={20} />
                          </button>
                        )}
                        {!loggedInTenantId && booking.status === 'confirmed' && (
                          <button
                            onClick={() => handleStatusChange(booking.id, 'completed')}
                            className="p-2 bg-green-600 hover:bg-green-700 text-white rounded-lg transition-colors"
                            title="Markeer als voltooid"
                          >
                            <Check size={20} />
                          </button>
                        )}
                        {!loggedInTenantId && booking.status === 'completed' && !booking.invoice_id && (
                          <>
                            <button
                              onClick={() => handleLinkToInvoice(booking)}
                              className="p-1.5 bg-dark-700 hover:bg-teal-600 text-gray-400 hover:text-white rounded-lg transition-colors"
                              title="Koppel aan bestaande factuur"
                            >
                              <Link2 size={16} />
                            </button>
                            <button
                              onClick={() => handleStatusChange(booking.id, 'confirmed')}
                              className="p-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors"
                              title="Zet terug naar bevestigd"
                            >
                              <RotateCcw size={20} />
                            </button>
                          </>
                        )}
                        {(booking.status === 'pending' || booking.status === 'confirmed') && !booking.invoice_id && (
                          <button
                            onClick={() => {
                              setEditingBooking(booking);
                              setBookingType(booking.booking_type);
                              setFormData({
                                space_id: booking.space_id,
                                tenant_id: booking.tenant_id || '',
                                external_customer_id: booking.external_customer_id || '',
                                booking_date: booking.booking_date,
                                start_time: booking.start_time,
                                end_time: booking.end_time,
                                hourly_rate: booking.hourly_rate,
                                notes: booking.notes || ''
                              });
                              setShowForm(true);
                            }}
                            className="p-2 bg-dark-700 hover:bg-gold-500 text-gray-400 hover:text-white rounded-lg transition-colors"
                            title="Bewerken"
                          >
                            <Pencil size={20} />
                          </button>
                        )}
                        {(booking.status === 'pending' || booking.status === 'confirmed') && (
                          <button
                            onClick={() => handleStatusChange(booking.id, 'cancelled')}
                            className="p-2 bg-red-600 hover:bg-red-700 text-white rounded-lg transition-colors"
                            title="Annuleer boeking"
                          >
                            <AlertCircle size={20} />
                          </button>
                        )}
                        {booking.status === 'cancelled' && (
                          <button
                            onClick={() => handleReopen(booking.id)}
                            className="p-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg transition-colors"
                            title="Heropen boeking"
                          >
                            <RotateCcw size={20} />
                          </button>
                        )}
                        <button
                          onClick={() => confirmDelete(booking.id)}
                          className="p-2 bg-gray-700 hover:bg-red-600 text-gray-300 hover:text-white rounded-lg transition-colors"
                          title="Verwijder boeking"
                        >
                          <Trash2 size={20} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ));
                })()
              )}
            </tbody>
          </table>
        </div>
        <Pagination
          currentPage={currentPage}
          totalItems={bookings.length}
          pageSize={pageSize}
          onPageChange={(page) => { setCurrentPage(page); }}
          onPageSizeChange={(size) => { setPageSize(size); setCurrentPage(1); }}
          label="boekingen"
        />
      </div>
      </div>
      )}

      {selectedView === 'invoiced' && (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        <div className="bg-dark-900 rounded-lg shadow-lg border border-dark-700 overflow-hidden flex-1 min-h-0 flex flex-col">
          <div className="flex-shrink-0 flex justify-between items-center px-4 py-3 bg-dark-800 border-b border-amber-500">
            <h2 className="text-lg font-bold text-gray-100">
              Gefactureerde Boekingen
            </h2>
            <div className="flex items-center gap-4">
              <div className="relative w-56">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Zoek op klant, ruimte..."
                  className="w-full px-3 py-1.5 bg-dark-700 border border-dark-600 text-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-gold-500 pl-9"
                />
              </div>
              <div className="flex items-center gap-2">
                <label className="text-xs text-gray-400">Van</label>
                <input
                  type="date"
                  value={dateRange.from}
                  onChange={(e) => setDateRange(prev => ({ ...prev, from: e.target.value }))}
                  className="px-3 py-1.5 bg-dark-700 border border-dark-600 text-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-gold-500"
                />
                <label className="text-xs text-gray-400">Tot</label>
                <input
                  type="date"
                  value={dateRange.to}
                  onChange={(e) => setDateRange(prev => ({ ...prev, to: e.target.value }))}
                  className="px-3 py-1.5 bg-dark-700 border border-dark-600 text-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-gold-500"
                />
              </div>
              <button
                onClick={() => {
                  const invoicedBookings = allBookings
                    .filter(b => b.invoice_id !== null)
                    .filter(b => {
                      if (selectedTenantFilter === 'all') return true;
                      if (b.booking_type === 'tenant') return b.tenant_id === selectedTenantFilter;
                      return b.external_customer_id === selectedTenantFilter;
                    });
                  handleExportCSV(invoicedBookings);
                }}
                className="flex items-center gap-2 px-4 py-2 bg-dark-700 text-gray-300 rounded-lg hover:bg-dark-600 transition-colors font-medium"
                title="Exporteer als CSV"
              >
                <Download size={20} />
                Exporteer CSV
              </button>
              <div className="flex items-center gap-2">
                <Filter size={16} className="text-gray-400" />
                <select
                  value={selectedTenantFilter}
                  onChange={(e) => {
                    setSelectedTenantFilter(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="px-3 py-1.5 bg-dark-700 border border-dark-600 text-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-gold-500"
                >
                  <option value="all">Alle klanten</option>
                  <optgroup label="Huurders">
                    {tenants.map((tenant) => (
                      <option key={tenant.id} value={tenant.id}>
                        {tenant.company_name || tenant.name}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Externe klanten">
                    {externalCustomers.map((customer) => (
                      <option key={customer.id} value={customer.id}>
                        {customer.company_name}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </div>
            </div>
          </div>
          <div className="flex-1 min-h-0 overflow-auto">
            <table className="w-full table-fixed min-w-[1000px]">
              <thead className="sticky top-0 z-10">
                <tr className="border-b border-dark-700 text-gray-300 text-xs uppercase bg-dark-800">
                  <th className="text-left px-4 py-3 font-semibold w-[14%]">Datum & Tijd</th>
                  <th className="text-left px-4 py-3 font-semibold w-[10%]">Ruimte</th>
                  <th className="text-left px-4 py-3 font-semibold w-[18%]">Klant</th>
                  <th className="text-left px-4 py-3 font-semibold w-[10%]">Duur</th>
                  <th className="text-left px-4 py-3 font-semibold w-[10%]">Status</th>
                  <th className="text-left px-4 py-3 font-semibold w-[14%]">Bedrag</th>
                  <th className="text-center px-4 py-3 font-semibold w-[12%]">Acties</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-dark-700">
                {(() => {
                  let invoicedBookings = allBookings
                    .filter(b => b.invoice_id !== null)
                    .filter(b => {
                      if (selectedTenantFilter === 'all') return true;
                      if (b.booking_type === 'tenant') return b.tenant_id === selectedTenantFilter;
                      return b.external_customer_id === selectedTenantFilter;
                    });

                  if (searchQuery.trim()) {
                    const q = searchQuery.toLowerCase();
                    invoicedBookings = invoicedBookings.filter(b => {
                      const tenantName = b.tenants?.name?.toLowerCase() || '';
                      const tenantCompany = b.tenants?.company_name?.toLowerCase() || '';
                      const externalName = b.external_customers?.contact_name?.toLowerCase() || '';
                      const externalCompany = b.external_customers?.company_name?.toLowerCase() || '';
                      const spaceNumber = b.office_spaces?.space_number?.toLowerCase() || '';
                      return tenantName.includes(q) || tenantCompany.includes(q) || externalName.includes(q) || externalCompany.includes(q) || spaceNumber.includes(q);
                    });
                  }

                  if (dateRange.from) {
                    invoicedBookings = invoicedBookings.filter(b => b.booking_date >= dateRange.from);
                  }
                  if (dateRange.to) {
                    invoicedBookings = invoicedBookings.filter(b => b.booking_date <= dateRange.to);
                  }

                  if (invoicedBookings.length === 0) {
                    return (
                      <tr>
                        <td colSpan={7} className="px-4 py-12">
                          <div className="flex flex-col items-center">
                            <CheckCircle size={48} className="text-green-500 mb-4" />
                            <p className="text-gray-400">Geen gefactureerde boekingen gevonden</p>
                          </div>
                        </td>
                      </tr>
                    );
                  }
                  const invStartIndex = (currentPage - 1) * pageSize;
                  const paginatedInvoicedBookings = invoicedBookings.slice(invStartIndex, invStartIndex + pageSize);
                  return paginatedInvoicedBookings.map((booking) => (
                    <tr key={booking.id} className="hover:bg-dark-800/50 transition-colors">
                      <td className="px-4 py-3">
                        <div className="text-sm text-gray-200 font-medium">
                          Week {getWeekNumber(new Date(booking.booking_date + 'T00:00:00'))} - {new Date(booking.booking_date + 'T00:00:00').toLocaleDateString('nl-NL', { day: '2-digit', month: 'short', year: 'numeric' })}
                        </div>
                        <div className="text-xs text-gray-400 mt-0.5">
                          {booking.start_time.substring(0, 5)} - {booking.end_time.substring(0, 5)}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="text-sm font-medium text-gray-200">
                          {booking.office_spaces?.space_number}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {booking.booking_type === 'external' ? (
                          <>
                            <div className="text-sm text-gray-200">{booking.external_customers?.contact_name}</div>
                            <div className="text-xs text-gray-400 mt-0.5">{booking.external_customers?.company_name}</div>
                          </>
                        ) : (
                          <>
                            <div className="text-sm text-gray-200">{booking.tenants?.name}</div>
                            {booking.tenants?.company_name && (
                              <div className="text-xs text-gray-400 mt-0.5">{booking.tenants.company_name}</div>
                            )}
                          </>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="text-sm text-gray-200">{booking.total_hours.toFixed(1)} uur</div>
                        <div className="text-xs text-gray-400 mt-0.5">
                          {booking.rate_type ? getRateLabel(booking.rate_type) : `€${booking.hourly_rate}/uur`}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex items-center px-2.5 py-1 text-xs font-medium rounded-full ${
                          booking.status === 'completed'
                            ? 'bg-green-900/50 text-green-300 border border-green-700/50'
                            : booking.status === 'confirmed'
                            ? 'bg-blue-900/50 text-blue-300 border border-blue-700/50'
                            : 'bg-gray-800/50 text-gray-400 border border-gray-700/50'
                        }`}>
                          {booking.status === 'completed' ? 'Voltooid' : booking.status === 'confirmed' ? 'Bevestigd' : booking.status}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="text-sm font-medium text-gray-200">
                          {new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR' }).format(booking.total_amount)}
                        </div>
                        {booking.discount_percentage && booking.discount_percentage > 0 && (
                          <div className="text-xs text-gray-400 mt-0.5">
                            {booking.discount_percentage}% korting
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-center gap-3">
                          <button
                            onClick={() => confirmDelete(booking.id)}
                            className="p-2 bg-gray-700 hover:bg-red-600 text-gray-300 hover:text-white rounded-lg transition-colors"
                            title="Verwijder boeking"
                          >
                            <Trash2 size={20} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ));
                })()}
              </tbody>
            </table>
          </div>
          {(() => {
            let invoicedBookingsForCount = allBookings
              .filter(b => b.invoice_id !== null)
              .filter(b => {
                if (selectedTenantFilter === 'all') return true;
                if (b.booking_type === 'tenant') return b.tenant_id === selectedTenantFilter;
                return b.external_customer_id === selectedTenantFilter;
              });
            if (searchQuery.trim()) {
              const q = searchQuery.toLowerCase();
              invoicedBookingsForCount = invoicedBookingsForCount.filter(b => {
                const tenantName = b.tenants?.name?.toLowerCase() || '';
                const tenantCompany = b.tenants?.company_name?.toLowerCase() || '';
                const externalName = b.external_customers?.contact_name?.toLowerCase() || '';
                const externalCompany = b.external_customers?.company_name?.toLowerCase() || '';
                const spaceNumber = b.office_spaces?.space_number?.toLowerCase() || '';
                return tenantName.includes(q) || tenantCompany.includes(q) || externalName.includes(q) || externalCompany.includes(q) || spaceNumber.includes(q);
              });
            }
            if (dateRange.from) {
              invoicedBookingsForCount = invoicedBookingsForCount.filter(b => b.booking_date >= dateRange.from);
            }
            if (dateRange.to) {
              invoicedBookingsForCount = invoicedBookingsForCount.filter(b => b.booking_date <= dateRange.to);
            }
            return (
              <Pagination
                currentPage={currentPage}
                totalItems={invoicedBookingsForCount.length}
                pageSize={pageSize}
                onPageChange={(page) => { setCurrentPage(page); }}
                onPageSizeChange={(size) => { setPageSize(size); setCurrentPage(1); }}
                label="boekingen"
              />
            );
          })()}
        </div>
        </div>
      )}

      {deleteConfirmId && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 overflow-y-auto">
          <div className="bg-dark-900 rounded-lg p-6 w-full max-w-md my-8 mx-4 border border-dark-700">
            <h3 className="text-xl font-bold text-gray-100 mb-4">Boeking verwijderen</h3>
            <p className="text-gray-300 mb-4">
              Weet je zeker dat je deze boeking wilt verwijderen? Deze actie kan niet ongedaan worden gemaakt.
            </p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setDeleteConfirmId(null)}
                className="px-4 py-2 bg-dark-700 text-gray-200 rounded-lg hover:bg-dark-600 transition-colors"
              >
                Annuleren
              </button>
              <button
                onClick={handleDelete}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg transition-colors"
              >
                Verwijderen
              </button>
            </div>
          </div>
        </div>
      )}

      {linkDialogBooking && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 overflow-y-auto">
          <div className="bg-dark-900 rounded-lg p-6 w-full max-w-md my-8 mx-4 border border-dark-700">
            <h3 className="text-xl font-bold text-gray-100 mb-4">Koppel aan bestaande factuur</h3>
            <p className="text-gray-300 mb-4">
              Selecteer de factuur waaraan deze boeking gekoppeld moet worden:
            </p>
            {existingInvoices.length > 0 ? (
              <div className="mb-6">
                <label className="block text-sm font-medium text-gray-200 mb-2">
                  Factuur
                </label>
                <select
                  value={selectedInvoiceId}
                  onChange={(e) => setSelectedInvoiceId(e.target.value)}
                  className="w-full px-3 py-2 bg-dark-800 border border-dark-600 text-gray-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-gold-500"
                >
                  <option value="">Selecteer een factuur...</option>
                  {existingInvoices.map(inv => (
                    <option key={inv.id} value={inv.id}>
                      {inv.invoice_number} - {inv.invoice_month} - {new Intl.NumberFormat('nl-NL', { style: 'currency', currency: 'EUR' }).format(inv.amount)} ({inv.status === 'draft' ? 'Concept' : inv.status === 'sent' ? 'Verzonden' : inv.status === 'paid' ? 'Betaald' : inv.status})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <p className="text-gray-400 mb-6">Geen facturen gevonden voor deze klant.</p>
            )}
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setLinkDialogBooking(null)}
                className="px-4 py-2 bg-dark-700 text-gray-200 rounded-lg hover:bg-dark-600 transition-colors"
              >
                Annuleren
              </button>
              <button
                onClick={handleConfirmLink}
                disabled={!selectedInvoiceId}
                className="px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Koppelen
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
