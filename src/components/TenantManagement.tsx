import { useState, useEffect, useMemo } from 'react';
import { supabase, type Tenant, type CompanySettings } from '../lib/supabase';
import { Plus, CreditCard as Edit2, Trash2, Mail, Phone, MapPin, Key, Users, Building2, AlertCircle, CheckCircle, Calendar } from 'lucide-react';
import { BookingOverview } from './BookingOverview';
import { getLocalRootFolderPath } from '../utils/localSettings';
import { SkeletonTable } from './SkeletonLoader';
import { Pagination } from './Pagination';
import {
  TENANTS_CHANGED_EVENT,
  emitTenantsChanged,
  subscribeDataRefresh,
  subscribeTenantsLeasesRealtime,
} from '../utils/dataRefresh';
import { pinIsSet, resolvePinWrite } from '../utils/pinCrypto';

function BookingPinBadge({ value }: { value?: string | null }) {
  if (!pinIsSet(value)) return <span className="text-gray-500">-</span>;
  return (
    <div className="inline-flex items-center gap-1 text-xs text-green-400 bg-green-900 bg-opacity-20 px-2 py-1 rounded border border-green-700">
      <Key size={12} />
      <span>Ingesteld</span>
    </div>
  );
}

type TenantWithLeases = Tenant & {
  leases?: Array<{
    id: string;
    status: string;
  }>;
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
  booking_pin_code?: string;
  lease_discount_percentage?: number;
  meeting_discount_percentage?: number;
  vat_rate?: number;
  created_at?: string;
  updated_at?: string;
};

function VatRateCell({ vatRate }: { vatRate?: number | null }) {
  const rate = vatRate ?? 21;
  const zero = Number(rate) === 0;
  return (
    <td className="px-4 py-3 text-center">
      <span
        className={`font-bold text-sm ${zero ? 'text-amber-300' : 'text-gray-200'}`}
        title={zero ? 'Facturen zonder btw. De btw zit in de uur- en huurprijs.' : undefined}
      >
        {rate}%
      </span>
    </td>
  );
}

type TenantManagementProps = {
  isActive?: boolean;
};

export function TenantManagement({ isActive = true }: TenantManagementProps) {
  const [activeTab, setActiveTab] = useState<'fulltime' | 'external' | 'inactive'>('fulltime');
  const [tenants, setTenants] = useState<TenantWithLeases[]>([]);
  const [externalCustomers, setExternalCustomers] = useState<ExternalCustomer[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [editingTenant, setEditingTenant] = useState<Tenant | null>(null);
  const [editingCustomer, setEditingCustomer] = useState<ExternalCustomer | null>(null);
  const [loading, setLoading] = useState(true);
  const [companySettings, setCompanySettings] = useState<CompanySettings | null>(null);
  const [showBookingOverview, setShowBookingOverview] = useState<{
    customerId: string;
    customerType: 'tenant' | 'external';
    customerName: string;
  } | null>(null);

  const [tenantsPage, setTenantsPage] = useState(1);
  const [tenantsPageSize, setTenantsPageSize] = useState(25);
  const [externalPage, setExternalPage] = useState(1);
  const [externalPageSize, setExternalPageSize] = useState(25);
  const [inactivePage, setInactivePage] = useState(1);
  const [inactivePageSize, setInactivePageSize] = useState(25);

  const [formData, setFormData] = useState({
    company_name: '',
    name: '',
    email: '',
    phone: '',
    street: '',
    postal_code: '',
    city: '',
    country: 'Nederland',
    booking_pin_code: '',
    lease_discount_percentage: 0,
    meeting_discount_percentage: 10,
    vat_rate: 21
  });
  const [clearBookingPin, setClearBookingPin] = useState(false);

  useEffect(() => {
    loadAllData();
  }, []);

  useEffect(() => {
    if (isActive) loadAllData();
  }, [isActive]);

  useEffect(() => {
    const refresh = () => {
      if (isActive) loadAllData();
    };
    const unsubEvents = subscribeDataRefresh([TENANTS_CHANGED_EVENT], refresh);
    const unsubRealtime = subscribeTenantsLeasesRealtime(refresh);
    return () => {
      unsubEvents();
      unsubRealtime();
    };
  }, [isActive]);

  const loadAllData = async () => {
    setLoading(true);
    const [
      { data: tenantsData, error: tenantsError },
      { data: externalData, error: externalError },
      { data: settingsData },
      localPath,
    ] = await Promise.all([
      supabase.from('tenants').select(`*, leases(id, status)`).order('company_name', { ascending: true, nullsFirst: false }).order('name'),
      supabase.from('external_customers').select('*').order('company_name'),
      supabase.from('company_settings').select('*').order('updated_at', { ascending: false }).limit(1).maybeSingle(),
      getLocalRootFolderPath(),
    ]);

    if (!tenantsError) setTenants(tenantsData || []);
    if (!externalError) setExternalCustomers(externalData || []);
    if (settingsData) {
      if (localPath) settingsData.root_folder_path = localPath;
      setCompanySettings(settingsData);
    }
    setLoading(false);
  };

  const loadTenants = async () => {
    const { data } = await supabase.from('tenants').select(`*, leases(id, status)`).order('company_name', { ascending: true, nullsFirst: false }).order('name');
    if (data) setTenants(data);
  };

  const loadExternalCustomers = async () => {
    const { data } = await supabase.from('external_customers').select('*').order('company_name');
    if (data) setExternalCustomers(data);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const existingPin = editingTenant?.booking_pin_code || editingCustomer?.booking_pin_code || null;
    const bookingPin = await resolvePinWrite('booker', formData.booking_pin_code, existingPin, clearBookingPin);

    if (activeTab === 'fulltime' || activeTab === 'inactive') {
      const { booking_pin_code: _pinField, ...tenantRest } = formData;
      const tenantPayload = {
        ...tenantRest,
        ...(bookingPin !== undefined ? { booking_pin_code: bookingPin } : {}),
      };

      if (editingTenant) {
        const oldCompanyName = editingTenant.company_name;
        const newCompanyName = formData.company_name;

        const { data, error } = await supabase
          .from('tenants')
          .update(tenantPayload)
          .eq('id', editingTenant.id)
          .select(`
            *,
            leases(
              id,
              status
            )
          `)
          .single();

        if (error) {
          console.error('Error updating tenant:', error);
          return;
        }

        if (data) {
          setTenants(tenants.map(t => t.id === editingTenant.id ? data : t));
        }

        if (oldCompanyName !== newCompanyName && companySettings?.root_folder_path && window.electronAPI?.renameFolder) {
          const sanitize = (n: string) => n.replace(/[<>:"/\\|?*]/g, '_');
          const oldPath = `${companySettings.root_folder_path}/Huurders/${sanitize(oldCompanyName)}`;
          const newPath = `${companySettings.root_folder_path}/Huurders/${sanitize(newCompanyName)}`;
          const result = await window.electronAPI.renameFolder(oldPath, newPath);
          if (!result.success && !result.notFound) {
            console.error('Error renaming tenant folder:', result.error);
          }
        }
      } else {
        const { data, error } = await supabase
          .from('tenants')
          .insert([{ ...tenantPayload, booking_pin_code: bookingPin ?? null }])
          .select(`
            *,
            leases(
              id,
              status
            )
          `)
          .single();

        if (error) {
          console.error('Error creating tenant:', error);
          return;
        }

        if (data) {
          setTenants([...tenants, data].sort((a, b) => a.name.localeCompare(b.name)));
        }

        if (companySettings?.root_folder_path && window.electronAPI?.createTenantFolder) {
          const result = await window.electronAPI.createTenantFolder(
            companySettings.root_folder_path,
            formData.company_name
          );

          if (!result.success) {
            console.error('Error creating tenant folder:', result.error);
          }
        }
      }
    } else {
      const customerData = {
        company_name: formData.company_name,
        contact_name: formData.name,
        email: formData.email,
        phone: formData.phone,
        street: formData.street,
        postal_code: formData.postal_code,
        city: formData.city,
        country: formData.country,
        lease_discount_percentage: formData.lease_discount_percentage,
        meeting_discount_percentage: formData.meeting_discount_percentage,
        vat_rate: formData.vat_rate,
        ...(bookingPin !== undefined ? { booking_pin_code: bookingPin } : {}),
      };

      if (editingCustomer) {
        const oldCompanyName = editingCustomer.company_name;
        const newCompanyName = customerData.company_name;

        const { data, error } = await supabase
          .from('external_customers')
          .update(customerData)
          .eq('id', editingCustomer.id)
          .select()
          .single();

        if (error) {
          console.error('Error updating customer:', error);
          return;
        }

        if (data) {
          setExternalCustomers(externalCustomers.map(c => c.id === editingCustomer.id ? data : c));
        }

        if (oldCompanyName !== newCompanyName && companySettings?.root_folder_path && window.electronAPI?.renameFolder) {
          const sanitize = (n: string) => n.replace(/[<>:"/\\|?*]/g, '_');
          const oldPath = `${companySettings.root_folder_path}/Externe huurders/${sanitize(oldCompanyName)}`;
          const newPath = `${companySettings.root_folder_path}/Externe huurders/${sanitize(newCompanyName)}`;
          const result = await window.electronAPI.renameFolder(oldPath, newPath);
          if (!result.success && !result.notFound) {
            console.error('Error renaming customer folder:', result.error);
          }
        }
      } else {
        const { data, error } = await supabase
          .from('external_customers')
          .insert([{ ...customerData, booking_pin_code: bookingPin ?? null }])
          .select()
          .single();

        if (error) {
          console.error('Error creating customer:', error);
          return;
        }

        if (data) {
          setExternalCustomers([...externalCustomers, data].sort((a, b) => a.company_name.localeCompare(b.company_name)));
        }

        if (companySettings?.root_folder_path && window.electronAPI?.createTenantFolder) {
          const result = await window.electronAPI.createTenantFolder(
            companySettings.root_folder_path,
            customerData.company_name
          );

          if (!result.success) {
            console.error('Error creating external customer folder:', result.error);
          }
        }
      }
    }

    emitTenantsChanged();
    resetForm();
  };

  const handleEdit = (tenant: Tenant) => {
    setEditingTenant(tenant);
    setEditingCustomer(null);
    setClearBookingPin(false);
    setFormData({
      company_name: tenant.company_name,
      name: tenant.name,
      email: tenant.email,
      phone: tenant.phone || '',
      street: tenant.street || '',
      postal_code: tenant.postal_code || '',
      city: tenant.city || '',
      country: tenant.country || 'Nederland',
      booking_pin_code: '',
      lease_discount_percentage: tenant.lease_discount_percentage || 0,
      meeting_discount_percentage: tenant.meeting_discount_percentage || 10,
      vat_rate: tenant.vat_rate ?? 21
    });
    setShowForm(true);
  };

  const handleEditCustomer = (customer: ExternalCustomer) => {
    setEditingCustomer(customer);
    setEditingTenant(null);
    setClearBookingPin(false);
    setFormData({
      company_name: customer.company_name,
      name: customer.contact_name,
      email: customer.email || '',
      phone: customer.phone || '',
      street: customer.street,
      postal_code: customer.postal_code,
      city: customer.city,
      country: customer.country,
      booking_pin_code: '',
      lease_discount_percentage: customer.lease_discount_percentage || 0,
      meeting_discount_percentage: customer.meeting_discount_percentage || 0,
      vat_rate: customer.vat_rate ?? 21
    });
    setShowForm(true);
  };

  const handleDelete = async (id: string) => {
    if (activeTab === 'fulltime' || activeTab === 'inactive') {
      const { error } = await supabase
        .from('tenants')
        .delete()
        .eq('id', id);

      if (error) {
        console.error('Error deleting tenant:', error);
        return;
      }

      setTenants(tenants.filter(t => t.id !== id));
      emitTenantsChanged();
    } else {
      const { error } = await supabase
        .from('external_customers')
        .delete()
        .eq('id', id);

      if (error) {
        console.error('Error deleting customer:', error);
        return;
      }

      setExternalCustomers(externalCustomers.filter(c => c.id !== id));
      emitTenantsChanged();
    }
  };

  const resetForm = () => {
    setClearBookingPin(false);
    setFormData({ company_name: '', name: '', email: '', phone: '', street: '', postal_code: '', city: '', country: 'Nederland', booking_pin_code: '', lease_discount_percentage: 0, meeting_discount_percentage: 10, vat_rate: 21 });
    setEditingTenant(null);
    setEditingCustomer(null);
    setShowForm(false);
  };

  const inactiveTenants = useMemo(() =>
    tenants.filter(t =>
      t.leases && t.leases.length > 0 && t.leases.every((l: any) => l.status !== 'active')
    ), [tenants]);

  if (loading) {
    return <SkeletonTable />;
  }

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <div className="flex-shrink-0 bg-dark-950 pb-4">
      <div className="bg-dark-900 rounded-lg shadow-lg border border-dark-700 p-2">
        <div className="flex gap-2">
          <button
            onClick={() => { setActiveTab('fulltime'); setTenantsPage(1); }}
            className={`flex items-center gap-2 px-4 py-3 rounded-lg font-medium transition-colors ${
              activeTab === 'fulltime'
                ? 'bg-gold-500 text-white'
                : 'text-gray-300 hover:bg-dark-800'
            }`}
          >
            <Building2 size={18} />
            Huurders
          </button>
          <button
            onClick={() => { setActiveTab('external'); setExternalPage(1); }}
            className={`flex items-center gap-2 px-4 py-3 rounded-lg font-medium transition-colors ${
              activeTab === 'external'
                ? 'bg-gold-500 text-white'
                : 'text-gray-300 hover:bg-dark-800'
            }`}
          >
            <Users size={18} />
            Externe Huurders
          </button>
          <button
            onClick={() => { setActiveTab('inactive'); setInactivePage(1); }}
            className={`flex items-center gap-2 px-4 py-3 rounded-lg font-medium transition-colors ${
              activeTab === 'inactive'
                ? 'bg-gold-500 text-white'
                : 'text-gray-300 hover:bg-dark-800'
            }`}
          >
            <Building2 size={18} />
            Afgelopen Huurders
          </button>
        </div>
      </div>
      </div>

      {showForm && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-dark-900 rounded-lg p-6 w-full max-w-2xl max-h-[90vh] overflow-y-auto border border-dark-700">
            <h3 className="text-xl font-bold text-gray-100 mb-4">
              {activeTab === 'external'
                ? (editingCustomer ? 'Externe Huurder Bewerken' : 'Nieuwe Externe Huurder')
                : (editingTenant ? 'Huurder Bewerken' : 'Nieuwe Huurder')
              }
            </h3>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-1">
                    Bedrijfsnaam *
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.company_name}
                    onChange={(e) => setFormData({ ...formData, company_name: e.target.value })}
                    className="w-full px-3 py-2 bg-dark-700 border border-dark-600 rounded-lg text-gray-100"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-1">
                    Contactpersoon
                  </label>
                  <input
                    type="text"
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    className="w-full px-3 py-2 bg-dark-700 border border-dark-600 rounded-lg text-gray-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-1">
                    Email *
                  </label>
                  <input
                    type="email"
                    required
                    value={formData.email}
                    onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                    className="w-full px-3 py-2 bg-dark-700 border border-dark-600 rounded-lg text-gray-100"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-1">
                    Telefoon
                  </label>
                  <input
                    type="tel"
                    value={formData.phone}
                    onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                    className="w-full px-3 py-2 bg-dark-700 border border-dark-600 rounded-lg text-gray-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-300 mb-1">
                  Straat + Huisnummer *
                </label>
                <input
                  type="text"
                  required
                  value={formData.street}
                  onChange={(e) => setFormData({ ...formData, street: e.target.value })}
                  className="w-full px-3 py-2 bg-dark-700 border border-dark-600 rounded-lg text-gray-100"
                />
              </div>

              <div className="grid grid-cols-3 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-1">
                    Postcode *
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.postal_code}
                    onChange={(e) => setFormData({ ...formData, postal_code: e.target.value })}
                    className="w-full px-3 py-2 bg-dark-700 border border-dark-600 rounded-lg text-gray-100"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-1">
                    Plaats *
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.city}
                    onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                    className="w-full px-3 py-2 bg-dark-700 border border-dark-600 rounded-lg text-gray-100"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-1">
                    Land *
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.country}
                    onChange={(e) => setFormData({ ...formData, country: e.target.value })}
                    className="w-full px-3 py-2 bg-dark-700 border border-dark-600 rounded-lg text-gray-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-300 mb-1">
                  Booking Pincode (optioneel)
                </label>
                {pinIsSet(editingTenant?.booking_pin_code || editingCustomer?.booking_pin_code) && (
                  <p className="text-xs text-green-400 mb-2">Er is al een booking-PIN ingesteld (niet zichtbaar). Deel nieuwe cijfers alleen buiten de app.</p>
                )}
                <input
                  type="password"
                  inputMode="numeric"
                  value={formData.booking_pin_code}
                  onChange={(e) => {
                    setClearBookingPin(false);
                    setFormData({ ...formData, booking_pin_code: e.target.value.replace(/\D/g, '').slice(0, 8) });
                  }}
                  className="w-full px-3 py-2 bg-dark-700 border border-dark-600 rounded-lg text-gray-100"
                  placeholder={pinIsSet(editingTenant?.booking_pin_code || editingCustomer?.booking_pin_code) ? 'Nieuwe PIN of leeg laten' : '4 tot 8 cijfers voor zelfstandig boeken'}
                  maxLength={8}
                  disabled={clearBookingPin}
                />
                {pinIsSet(editingTenant?.booking_pin_code || editingCustomer?.booking_pin_code) && (
                  <label className="mt-2 flex items-center gap-2 text-xs text-gray-400">
                    <input
                      type="checkbox"
                      checked={clearBookingPin}
                      onChange={(e) => {
                        setClearBookingPin(e.target.checked);
                        if (e.target.checked) setFormData({ ...formData, booking_pin_code: '' });
                      }}
                      className="w-4 h-4 bg-dark-800 border-dark-700 rounded"
                    />
                    Booking-PIN wissen
                  </label>
                )}
                <p className="text-xs text-gray-400 mt-1">
                  Nieuwe cijfers worden gehasht opgeslagen. Laat leeg om de huidige PIN te behouden.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-1">
                    Korting op verhuur (%)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="1"
                    value={formData.lease_discount_percentage}
                    onChange={(e) => setFormData({ ...formData, lease_discount_percentage: Math.min(100, Math.max(0, Number(e.target.value))) })}
                    className="w-full px-3 py-2 bg-dark-700 border border-dark-600 rounded-lg text-gray-100"
                    placeholder="0"
                  />
                  <p className="text-xs text-gray-400 mt-1">
                    Korting op reguliere ruimteverhuur
                  </p>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-300 mb-1">
                    Korting op vergaderruimtes (%)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="1"
                    value={formData.meeting_discount_percentage}
                    onChange={(e) => setFormData({ ...formData, meeting_discount_percentage: Math.min(100, Math.max(0, Number(e.target.value))) })}
                    className="w-full px-3 py-2 bg-dark-700 border border-dark-600 rounded-lg text-gray-100"
                    placeholder="10"
                  />
                  <p className="text-xs text-gray-400 mt-1">
                    Korting op vergaderruimte boekingen
                  </p>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-300 mb-1">
                  BTW-tarief op facturen (%)
                </label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="1"
                  value={formData.vat_rate}
                  onChange={(e) => setFormData({ ...formData, vat_rate: Math.min(100, Math.max(0, Number(e.target.value))) })}
                  className="w-full px-3 py-2 bg-dark-700 border border-dark-600 rounded-lg text-gray-100"
                />
                <p className="text-xs text-gray-400 mt-1">
                  Normaal blijft het tarief exclusief en komt 21% btw op de factuur. Bij 0% wordt die btw in de prijs verwerkt: €15 per uur wordt €18,15, zonder btw-regel.
                </p>
              </div>
              <div className="flex gap-4 justify-end pt-4">
                <button
                  type="button"
                  onClick={resetForm}
                  className="px-6 py-2 bg-dark-700 text-gray-200 rounded-lg hover:bg-dark-600 transition-colors"
                >
                  Annuleren
                </button>
                <button
                  type="submit"
                  className="px-6 py-2 bg-gold-600 text-white rounded-lg hover:bg-gold-700 transition-colors"
                >
                  {(editingTenant || editingCustomer) ? 'Bijwerken' : 'Toevoegen'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {activeTab === 'fulltime' ? (
        <div className="bg-dark-900 rounded-lg shadow-sm border border-dark-700 overflow-hidden flex flex-col flex-1 min-h-0">
          <div className="flex justify-between items-center px-4 py-3 bg-dark-800 border-b border-amber-500">
            <h2 className="text-lg font-bold text-gray-100">
              Huurders
            </h2>
            <button
              onClick={() => setShowForm(true)}
              className="flex items-center gap-2 bg-gold-500 text-white px-4 py-2 rounded-lg hover:bg-gold-600 transition-colors"
            >
              <Plus size={20} />
              Huurder Toevoegen
            </button>
          </div>
          <div className="flex-1 min-h-0 overflow-auto">
            <table className="w-full table-fixed">
              <thead>
                <tr className="sticky top-0 z-10 border-b border-dark-700 text-gray-300 text-xs uppercase bg-dark-800">
                  <th className="text-left px-4 py-3 font-semibold w-[14%]">Bedrijf</th>
                  <th className="text-left px-4 py-3 font-semibold w-[11%]">Contactpersoon</th>
                  <th className="text-left px-4 py-3 font-semibold w-[12%]">Email</th>
                  <th className="text-left px-4 py-3 font-semibold w-[8%]">Telefoon</th>
                  <th className="text-left px-4 py-3 font-semibold w-[12%]">Adres</th>
                  <th className="text-center px-4 py-3 font-semibold w-[6%]">PIN</th>
                  <th className="text-center px-4 py-3 font-semibold w-[8%]">Verhuur %</th>
                  <th className="text-center px-4 py-3 font-semibold w-[8%]">Vergader %</th>
                  <th className="text-center px-4 py-3 font-semibold w-[7%]">BTW %</th>
                  <th className="text-right px-4 py-3 font-semibold w-[14%]">Acties</th>
                </tr>
              </thead>
              <tbody>
                {tenants.slice((tenantsPage - 1) * tenantsPageSize, tenantsPage * tenantsPageSize).map((tenant) => (
                    <tr
                      key={tenant.id}
                      className="border-b border-dark-800 hover:bg-dark-800 transition-colors"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <div className="w-8 h-8 bg-gold-600 bg-opacity-20 rounded-lg flex items-center justify-center flex-shrink-0">
                            <span className="text-gold-500 font-bold text-sm">
                              {tenant.company_name.charAt(0).toUpperCase()}
                            </span>
                          </div>
                          <span className="text-gray-100 font-medium">{tenant.company_name}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-gray-300 text-sm">{tenant.name || '-'}</td>
                      <td className="px-4 py-3 text-gray-300 text-sm">
                        <div className="flex items-center gap-1">
                          <Mail size={14} className="text-gold-500 flex-shrink-0" />
                          <span className="truncate max-w-[200px]">{tenant.email}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-gray-300 text-sm">
                        {tenant.phone ? (
                          <div className="flex items-center gap-1">
                            <Phone size={14} className="text-gold-500 flex-shrink-0" />
                            <span>{tenant.phone}</span>
                          </div>
                        ) : '-'}
                      </td>
                      <td className="px-4 py-3 text-gray-300 text-sm">
                        {tenant.street && tenant.city ? (
                          <div className="flex items-start gap-1">
                            <MapPin size={14} className="text-gold-500 flex-shrink-0 mt-0.5" />
                            <div className="leading-tight text-xs">
                              <div>{tenant.street}</div>
                              <div className="text-gray-400">{tenant.postal_code} {tenant.city}</div>
                            </div>
                          </div>
                        ) : tenant.billing_address ? (
                          <div className="flex items-center gap-1">
                            <MapPin size={14} className="text-gold-500 flex-shrink-0" />
                            <span className="text-xs">{tenant.billing_address}</span>
                          </div>
                        ) : '-'}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <BookingPinBadge value={tenant.booking_pin_code} />
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span className="text-blue-400 font-bold text-sm">
                          {tenant.lease_discount_percentage || 0}%
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span className="text-green-400 font-bold text-sm">
                          {tenant.meeting_discount_percentage || 0}%
                        </span>
                      </td>
                      <VatRateCell vatRate={tenant.vat_rate} />
                      <td className="px-4 py-3">
                        <div className="flex gap-1 justify-end">
                          <button
                            onClick={() => handleEdit(tenant)}
                            className="text-blue-400 hover:text-blue-300 transition-colors p-1.5 rounded hover:bg-dark-700"
                            title="Bewerken"
                          >
                            <Edit2 size={18} />
                          </button>
                          <button
                            onClick={() => handleDelete(tenant.id)}
                            className="text-red-500 hover:text-red-400 transition-colors p-1.5 rounded hover:bg-dark-700"
                            title="Verwijderen"
                          >
                            <Trash2 size={18} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          <Pagination
            currentPage={tenantsPage}
            totalItems={tenants.length}
            pageSize={tenantsPageSize}
            onPageChange={(page) => { setTenantsPage(page); }}
            onPageSizeChange={(size) => { setTenantsPageSize(size); setTenantsPage(1); }}
            label="huurders"
          />
        </div>
      ) : activeTab === 'external' ? (
        <div className="bg-dark-900 rounded-lg shadow-sm border border-dark-700 overflow-hidden flex flex-col flex-1 min-h-0">
          <div className="flex justify-between items-center px-4 py-3 bg-dark-800 border-b border-amber-500">
            <h2 className="text-lg font-bold text-gray-100">
              Externe Huurders
            </h2>
            <button
              onClick={() => setShowForm(true)}
              className="flex items-center gap-2 bg-gold-500 text-white px-4 py-2 rounded-lg hover:bg-gold-600 transition-colors"
            >
              <Plus size={20} />
              Externe Huurder Toevoegen
            </button>
          </div>
          <div className="flex-1 min-h-0 overflow-auto">
            <table className="w-full table-fixed">
              <thead>
                <tr className="sticky top-0 z-10 border-b border-dark-700 text-gray-300 text-xs uppercase bg-dark-800">
                  <th className="text-left px-4 py-3 font-semibold w-[14%]">Bedrijf</th>
                  <th className="text-left px-4 py-3 font-semibold w-[11%]">Contactpersoon</th>
                  <th className="text-left px-4 py-3 font-semibold w-[12%]">Email</th>
                  <th className="text-left px-4 py-3 font-semibold w-[8%]">Telefoon</th>
                  <th className="text-left px-4 py-3 font-semibold w-[12%]">Adres</th>
                  <th className="text-center px-4 py-3 font-semibold w-[6%]">PIN</th>
                  <th className="text-center px-4 py-3 font-semibold w-[8%]">Verhuur %</th>
                  <th className="text-center px-4 py-3 font-semibold w-[8%]">Vergader %</th>
                  <th className="text-center px-4 py-3 font-semibold w-[7%]">BTW %</th>
                  <th className="text-right px-4 py-3 font-semibold w-[14%]">Acties</th>
                </tr>
              </thead>
              <tbody>
                {externalCustomers.slice((externalPage - 1) * externalPageSize, externalPage * externalPageSize).map((customer) => (
                    <tr
                      key={customer.id}
                      className="border-b border-dark-800 hover:bg-dark-800 transition-colors"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <div className="w-8 h-8 bg-gold-600 bg-opacity-20 rounded-lg flex items-center justify-center flex-shrink-0">
                            <span className="text-gold-500 font-bold text-sm">
                              {customer.company_name.charAt(0)}
                            </span>
                          </div>
                          <span className="text-gray-100 font-medium truncate">
                            {customer.company_name}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span className="text-gray-300 truncate block">{customer.contact_name}</span>
                      </td>
                      <td className="px-4 py-3">
                        {customer.email ? (
                          <a
                            href={`mailto:${customer.email}`}
                            className="text-gold-500 hover:text-gold-400 flex items-center gap-2 truncate"
                          >
                            <Mail size={16} />
                            <span className="truncate">{customer.email}</span>
                          </a>
                        ) : (
                          <span className="text-gray-500">-</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {customer.phone ? (
                          <a
                            href={`tel:${customer.phone}`}
                            className="text-gold-500 hover:text-gold-400 flex items-center gap-2 truncate"
                          >
                            <Phone size={16} />
                            <span className="truncate">{customer.phone}</span>
                          </a>
                        ) : (
                          <span className="text-gray-500">-</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {customer.street ? (
                          <div className="flex items-start gap-2">
                            <MapPin size={16} className="text-gray-400 mt-0.5 flex-shrink-0" />
                            <span className="text-gray-300 text-sm truncate">
                              {customer.street}, {customer.postal_code} {customer.city}
                            </span>
                          </div>
                        ) : (
                          <span className="text-gray-500">-</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <BookingPinBadge value={customer.booking_pin_code} />
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span className="text-blue-400 font-bold text-sm">
                          {customer.lease_discount_percentage || 0}%
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span className="text-green-400 font-bold text-sm">
                          {customer.meeting_discount_percentage || 0}%
                        </span>
                      </td>
                      <VatRateCell vatRate={customer.vat_rate} />
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            onClick={() => setShowBookingOverview({
                              customerId: customer.id,
                              customerType: 'external',
                              customerName: customer.company_name
                            })}
                            className="p-1.5 text-purple-400 hover:text-purple-300 hover:bg-dark-700 rounded transition-colors"
                            title="Bekijk Boekingen"
                          >
                            <Calendar size={18} />
                          </button>
                          <button
                            onClick={() => handleEditCustomer(customer)}
                            className="p-1.5 text-blue-400 hover:text-blue-300 hover:bg-dark-700 rounded transition-colors"
                            title="Bewerken"
                          >
                            <Edit2 size={18} />
                          </button>
                          <button
                            onClick={() => handleDelete(customer.id)}
                            className="p-1.5 text-red-500 hover:text-red-400 hover:bg-dark-700 rounded transition-colors"
                            title="Verwijderen"
                          >
                            <Trash2 size={18} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          <Pagination
            currentPage={externalPage}
            totalItems={externalCustomers.length}
            pageSize={externalPageSize}
            onPageChange={(page) => { setExternalPage(page); }}
            onPageSizeChange={(size) => { setExternalPageSize(size); setExternalPage(1); }}
            label="externe huurders"
          />
        </div>
      ) : activeTab === 'inactive' ? (
        <div className="bg-dark-900 rounded-lg shadow-sm border border-dark-700 overflow-hidden flex flex-col flex-1 min-h-0">
          <div className="flex justify-between items-center px-4 py-3 bg-dark-800 border-b border-amber-500">
            <h2 className="text-lg font-bold text-gray-100">
              Afgelopen Huurders
            </h2>
          </div>
          <div className="flex-1 min-h-0 overflow-auto">
            <table className="w-full table-fixed">
              <thead>
                <tr className="sticky top-0 z-10 border-b border-dark-700 text-gray-300 text-xs uppercase bg-dark-800">
                  <th className="text-left px-4 py-3 font-semibold w-[18%]">Bedrijf</th>
                  <th className="text-left px-4 py-3 font-semibold w-[14%]">Contactpersoon</th>
                  <th className="text-left px-4 py-3 font-semibold w-[16%]">Email</th>
                  <th className="text-left px-4 py-3 font-semibold w-[11%]">Telefoon</th>
                  <th className="text-left px-4 py-3 font-semibold w-[16%]">Adres</th>
                  <th className="text-center px-4 py-3 font-semibold w-[7%]">PIN</th>
                  <th className="text-center px-4 py-3 font-semibold w-[8%]">BTW %</th>
                  <th className="text-right px-4 py-3 font-semibold w-[10%]">Acties</th>
                </tr>
              </thead>
              <tbody>
                {inactiveTenants.slice((inactivePage - 1) * inactivePageSize, inactivePage * inactivePageSize).map((tenant) => (
                    <tr
                      key={tenant.id}
                      className="border-b border-dark-800 hover:bg-dark-800 transition-colors"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <div className="w-8 h-8 bg-gray-600 bg-opacity-20 rounded-lg flex items-center justify-center flex-shrink-0">
                            <span className="text-gray-400 font-bold text-sm">
                              {tenant.company_name.charAt(0).toUpperCase()}
                            </span>
                          </div>
                          <span className="text-gray-300 font-medium">{tenant.company_name}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-gray-400 text-sm">{tenant.name || '-'}</td>
                      <td className="px-4 py-3 text-gray-400 text-sm">
                        <div className="flex items-center gap-1">
                          <Mail size={14} className="text-gray-500 flex-shrink-0" />
                          <span className="truncate max-w-[200px]">{tenant.email}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-gray-400 text-sm">
                        {tenant.phone ? (
                          <div className="flex items-center gap-1">
                            <Phone size={14} className="text-gray-500 flex-shrink-0" />
                            <span>{tenant.phone}</span>
                          </div>
                        ) : '-'}
                      </td>
                      <td className="px-4 py-3 text-gray-400 text-sm">
                        {tenant.street && tenant.city ? (
                          <div className="flex items-start gap-1">
                            <MapPin size={14} className="text-gray-500 flex-shrink-0 mt-0.5" />
                            <div className="leading-tight text-xs">
                              <div>{tenant.street}</div>
                              <div className="text-gray-500">{tenant.postal_code} {tenant.city}</div>
                            </div>
                          </div>
                        ) : tenant.billing_address ? (
                          <div className="flex items-center gap-1">
                            <MapPin size={14} className="text-gray-500 flex-shrink-0" />
                            <span className="text-xs">{tenant.billing_address}</span>
                          </div>
                        ) : '-'}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span className="text-gray-500">-</span>
                      </td>
                      <VatRateCell vatRate={tenant.vat_rate} />
                      <td className="px-4 py-3">
                        <div className="flex gap-1 justify-end">
                          <button
                            onClick={() => handleDelete(tenant.id)}
                            className="text-red-500 hover:text-red-400 transition-colors p-1.5 rounded hover:bg-dark-700"
                            title="Verwijderen"
                          >
                            <Trash2 size={18} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          <Pagination
            currentPage={inactivePage}
            totalItems={inactiveTenants.length}
            pageSize={inactivePageSize}
            onPageChange={(page) => { setInactivePage(page); }}
            onPageSizeChange={(size) => { setInactivePageSize(size); setInactivePage(1); }}
            label="afgelopen huurders"
          />
        </div>
      ) : (
        <div className="bg-dark-900 rounded-lg shadow-sm border border-dark-700 overflow-hidden flex flex-col flex-1 min-h-0">
          <div className="flex justify-between items-center px-4 py-3 bg-dark-800 border-b border-amber-500">
            <h2 className="text-lg font-bold text-gray-100">
              Externe Huurders
            </h2>
            <button
              onClick={() => setShowForm(true)}
              className="flex items-center gap-2 bg-gold-500 text-white px-4 py-2 rounded-lg hover:bg-gold-600 transition-colors"
            >
              <Plus size={20} />
              Externe Huurder Toevoegen
            </button>
          </div>
          <div className="flex-1 min-h-0 overflow-auto">
            <table className="w-full table-fixed">
              <thead>
                <tr className="sticky top-0 z-10 border-b border-dark-700 text-gray-300 text-xs uppercase bg-dark-800">
                  <th className="text-left px-4 py-3 font-semibold w-[20%]">Bedrijf</th>
                  <th className="text-left px-4 py-3 font-semibold w-[15%]">Contactpersoon</th>
                  <th className="text-left px-4 py-3 font-semibold w-[18%]">Email</th>
                  <th className="text-left px-4 py-3 font-semibold w-[12%]">Telefoon</th>
                  <th className="text-left px-4 py-3 font-semibold w-[18%]">Adres</th>
                  <th className="text-center px-4 py-3 font-semibold w-[8%]">PIN</th>
                  <th className="text-right px-4 py-3 font-semibold w-[9%]">Acties</th>
                </tr>
              </thead>
              <tbody>
                {externalCustomers.slice((externalPage - 1) * externalPageSize, externalPage * externalPageSize).map((customer) => (
                  <tr
                    key={customer.id}
                    className="border-b border-dark-800 hover:bg-dark-800 transition-colors"
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 bg-gold-600 bg-opacity-20 rounded-lg flex items-center justify-center flex-shrink-0">
                          <span className="text-gold-500 font-bold text-sm">
                            {customer.company_name.charAt(0).toUpperCase()}
                          </span>
                        </div>
                        <span className="text-gray-100 font-medium">{customer.company_name}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-gray-300 text-sm">{customer.contact_name}</td>
                    <td className="px-4 py-3 text-gray-300 text-sm">
                      {customer.email ? (
                        <div className="flex items-center gap-1">
                          <Mail size={14} className="text-gold-500 flex-shrink-0" />
                          <span className="truncate max-w-[200px]">{customer.email}</span>
                        </div>
                      ) : '-'}
                    </td>
                    <td className="px-4 py-3 text-gray-300 text-sm">
                      {customer.phone ? (
                        <div className="flex items-center gap-1">
                          <Phone size={14} className="text-gold-500 flex-shrink-0" />
                          <span>{customer.phone}</span>
                        </div>
                      ) : '-'}
                    </td>
                    <td className="px-4 py-3 text-gray-300 text-sm">
                      <div className="flex items-start gap-1">
                        <MapPin size={14} className="text-gold-500 flex-shrink-0 mt-0.5" />
                        <div className="leading-tight text-xs">
                          <div>{customer.street}</div>
                          <div className="text-gray-400">{customer.postal_code} {customer.city}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-center">
                      <BookingPinBadge value={customer.booking_pin_code} />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex gap-1 justify-end">
                        <button
                          onClick={() => handleEditCustomer(customer)}
                          className="text-blue-400 hover:text-blue-300 transition-colors p-1.5 rounded hover:bg-dark-700"
                          title="Bewerken"
                        >
                          <Edit2 size={18} />
                        </button>
                        <button
                          onClick={() => handleDelete(customer.id)}
                          className="text-red-500 hover:text-red-400 transition-colors p-1.5 rounded hover:bg-dark-700"
                          title="Verwijderen"
                        >
                          <Trash2 size={18} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            currentPage={externalPage}
            totalItems={externalCustomers.length}
            pageSize={externalPageSize}
            onPageChange={(page) => { setExternalPage(page); }}
            onPageSizeChange={(size) => { setExternalPageSize(size); setExternalPage(1); }}
            label="externe huurders"
          />
        </div>
      )}

      {activeTab === 'fulltime' && tenants.length === 0 && (
        <div className="bg-dark-900 rounded-lg p-8 text-center">
          <AlertCircle size={48} className="text-gray-500 mx-auto mb-4" />
          <p className="text-gray-400">Geen huurders gevonden</p>
        </div>
      )}

      {activeTab === 'inactive' && inactiveTenants.length === 0 && (
        <div className="bg-dark-900 rounded-lg p-8 text-center">
          <CheckCircle size={48} className="text-green-500 mx-auto mb-4" />
          <p className="text-gray-400">Geen afgelopen huurders gevonden</p>
        </div>
      )}

      {activeTab === 'external' && externalCustomers.length === 0 && (
        <div className="bg-dark-900 rounded-lg p-8 text-center">
          <AlertCircle size={48} className="text-gray-500 mx-auto mb-4" />
          <p className="text-gray-400">Nog geen externe huurders. Klik op "Externe Huurder Toevoegen" om je eerste externe huurder aan te maken.</p>
        </div>
      )}

      {showBookingOverview && (
        <BookingOverview
          customerId={showBookingOverview.customerId}
          customerType={showBookingOverview.customerType}
          customerName={showBookingOverview.customerName}
          onClose={() => setShowBookingOverview(null)}
        />
      )}
    </div>
  );
}
