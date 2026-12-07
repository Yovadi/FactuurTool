import { supabase } from '../lib/supabase';
import { getCurrentDateString } from './dateHelpers';
import { createLeaseNotification } from './notificationHelper';
import {
  effectiveIndexationSpace,
  pendingIndexation,
  type IndexationLease,
  type IndexationPreview,
} from './rentIndexation';

function tenantName(row: { tenant?: { company_name?: string } | { company_name?: string }[] | null }): string {
  const tenant = Array.isArray(row.tenant) ? row.tenant[0] : row.tenant;
  return tenant?.company_name || 'Onbekende huurder';
}

const LEASE_INDEXATION_SELECT =
  'id, tenant_id, last_indexation_at, tenant:tenants(company_name), lease_spaces(id, space_id, monthly_rent, price_per_sqm, space:office_spaces(rate_per_sqm, space_type, square_footage, diversen_calculation, is_shared))';

async function loadLeases(): Promise<IndexationLease[]> {
  const { data, error } = await supabase
    .from('leases')
    .select(LEASE_INDEXATION_SELECT)
    .eq('status', 'active')
    .eq('lease_type', 'full_time');

  if (error || !data) return [];

  return (data as any[]).map((lease) => ({
    id: lease.id,
    tenant_id: lease.tenant_id,
    tenantName: tenantName(lease),
    last_indexation_at: lease.last_indexation_at,
    spaces: (lease.lease_spaces || []).map((space: any) =>
      effectiveIndexationSpace(
        {
          id: space.id,
          space_id: space.space_id,
          monthly_rent: space.monthly_rent,
          price_per_sqm: space.price_per_sqm,
        },
        Array.isArray(space.space) ? space.space[0] : space.space
      )
    ),
  }));
}

export type IndexationHistoryRow = {
  id: string;
  tenant_name: string;
  percentage: number;
  old_monthly_rent: number;
  new_monthly_rent: number;
  applied_on: string;
};

export type IndexationApplyResult = {
  applied: number;
  historySaved: boolean;
};

export async function loadIndexationPreview(percentage: number): Promise<IndexationPreview[]> {
  const today = await getCurrentDateString();
  const yearStart = `${today.slice(0, 4)}-01-01`;
  return pendingIndexation(await loadLeases(), percentage, yearStart);
}

export async function loadIndexationHistory(): Promise<IndexationHistoryRow[]> {
  const { data, error } = await supabase
    .from('rent_indexation_history')
    .select('id, tenant_name, percentage, old_monthly_rent, new_monthly_rent, applied_on')
    .order('applied_on', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(30);
  if (error || !data) return [];
  return data as IndexationHistoryRow[];
}

export async function applyPendingIndexation(percentage: number): Promise<IndexationApplyResult> {
  const today = await getCurrentDateString();
  const yearStart = `${today.slice(0, 4)}-01-01`;
  const pending = pendingIndexation(await loadLeases(), percentage, yearStart);
  let historySaved = true;

  for (const lease of pending) {
    // Claim the lease before touching rates. If a later write fails, retry must not
    // raise office_spaces.rate_per_sqm again (invoices follow that live rate).
    const { error: leaseError } = await supabase
      .from('leases')
      .update({ last_indexation_at: today })
      .eq('id', lease.leaseId);
    if (leaseError) throw leaseError;

    for (const line of lease.lines) {
      const { error } = await supabase
        .from('lease_spaces')
        .update({ monthly_rent: line.newRent, price_per_sqm: line.newRate })
        .eq('id', line.id);
      if (error) throw error;

      // Invoices read office_spaces.rate_per_sqm first (see billedCatalogRent). Without this,
      // bedrijfsruimte/kantoor raises look applied in Automatiseringen but stay old on facturen.
      // Guard on oldRate so a manual retry cannot compound if last_indexation_at was cleared.
      if (line.syncOfficeRate && line.spaceId) {
        const { error: officeError } = await supabase
          .from('office_spaces')
          .update({ rate_per_sqm: line.newRate })
          .eq('id', line.spaceId)
          .eq('rate_per_sqm', line.oldRate);
        if (officeError) throw officeError;
      }
    }

    const { error: historyError } = await supabase.from('rent_indexation_history').insert({
      lease_id: lease.leaseId,
      tenant_name: lease.tenantName,
      percentage,
      old_monthly_rent: lease.totalOld,
      new_monthly_rent: lease.totalNew,
      applied_on: today,
    });
    if (historyError) historySaved = false;

    await createLeaseNotification(
      'rent_indexation_applied',
      lease.leaseId,
      lease.tenantName,
      `${percentage}% verhoging: €${lease.totalOld.toFixed(2)} → €${lease.totalNew.toFixed(2)}/maand`,
      lease.tenantId || undefined
    );
  }

  return { applied: pending.length, historySaved: pending.length === 0 || historySaved };
}
