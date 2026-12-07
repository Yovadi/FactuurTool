import { roundMoney } from './invoiceBalance';
import { monthlyRentFromRate } from './zeroVatPrice';

export type IndexationSpace = {
  id: string;
  /** office_spaces.id — needed so apply can keep the live room rate in sync */
  space_id?: string | null;
  monthly_rent: number;
  price_per_sqm: number;
  space_type?: string | null;
  square_footage?: number | null;
  /**
   * When true, month rent is recomputed from raised €/m² × m² (halls etc.).
   * When false, month rent and "rate" are fixed amounts multiplied by the %.
   */
  recompute_from_rate?: boolean;
  /** When true, office_spaces.rate_per_sqm currently drives invoices and must be raised too */
  sync_office_rate?: boolean;
};

export type IndexationLease = {
  id: string;
  tenant_id?: string | null;
  tenantName: string;
  last_indexation_at?: string | null;
  spaces: IndexationSpace[];
};

export type IndexationPreview = {
  leaseId: string;
  tenantId: string | null;
  tenantName: string;
  totalOld: number;
  totalNew: number;
  lines: {
    id: string;
    spaceId: string | null;
    syncOfficeRate: boolean;
    oldRent: number;
    newRent: number;
    oldRate: number;
    newRate: number;
  }[];
};

export type IndexationOfficeSpace = {
  rate_per_sqm?: number | string | null;
  space_type?: string | null;
  square_footage?: number | string | null;
  diversen_calculation?: string | null;
  is_shared?: boolean | null;
} | null | undefined;

function isFixedAmountDiversen(officeSpace: IndexationOfficeSpace): boolean {
  if (officeSpace?.space_type !== 'diversen') return false;
  const calc = officeSpace.diversen_calculation;
  // fixed (or legacy null) stores the euro fee in square_footage; quantity_price stores qty×price with no m².
  return !calc || calc === 'fixed' || calc === 'quantity_price';
}

/**
 * Amounts indexation must raise: the same exclusive rate/month that invoices use.
 * Invoices prefer office_spaces.rate_per_sqm ("live") over lease_spaces.price_per_sqm.
 */
export function effectiveIndexationSpace(
  leaseSpace: {
    id: string;
    space_id?: string | null;
    monthly_rent?: number | string | null;
    price_per_sqm?: number | string | null;
  },
  officeSpace: IndexationOfficeSpace
): IndexationSpace {
  const storedRate = Number(leaseSpace.price_per_sqm) || 0;
  const storedMonthly = Number(leaseSpace.monthly_rent) || 0;

  if (isFixedAmountDiversen(officeSpace)) {
    const monthly = storedRate || storedMonthly;
    return {
      id: leaseSpace.id,
      space_id: leaseSpace.space_id,
      monthly_rent: monthly,
      price_per_sqm: monthly,
      space_type: officeSpace?.space_type || null,
      // Never pass the euro fee / empty area into rate×m² recompute.
      square_footage: 0,
      recompute_from_rate: false,
      sync_office_rate: false,
    };
  }

  const live = Number(officeSpace?.rate_per_sqm) || 0;
  const rate = live > 0 ? live : storedRate;
  const squareFootage = Number(officeSpace?.square_footage) || 0;
  const hasSqmRate = rate > 0 && squareFootage > 0;
  const monthly = hasSqmRate
    ? monthlyRentFromRate(officeSpace?.space_type || undefined, squareFootage, rate)
    : storedMonthly;

  return {
    id: leaseSpace.id,
    space_id: leaseSpace.space_id,
    monthly_rent: monthly,
    // Keep price_per_sqm as €/m² only. Never copy a flat monthly fee into it —
    // billedCatalogRent would then treat the fee as a square-metre rate.
    price_per_sqm: hasSqmRate ? rate : 0,
    space_type: officeSpace?.space_type || null,
    square_footage: squareFootage,
    recompute_from_rate: hasSqmRate,
    // Live room rate wins in billedCatalogRent — but never bump a shared room:
    // other leases on the same space would inherit the raise without their own Doorvoeren.
    sync_office_rate: live > 0 && !officeSpace?.is_shared,
  };
}

export function pendingIndexation(
  leases: IndexationLease[],
  percentage: number,
  yearStart: string
): IndexationPreview[] {
  if (!(percentage > 0)) return [];
  const multiplier = 1 + percentage / 100;
  return leases
    .filter((lease) => !lease.last_indexation_at || lease.last_indexation_at < yearStart)
    .map((lease) => {
      const lines = lease.spaces.map((space) => {
        const oldRate = roundMoney(space.price_per_sqm);
        const newRate = roundMoney((Number(space.price_per_sqm) || 0) * multiplier);
        const oldRent = roundMoney(space.monthly_rent);
        const recomputed =
          space.recompute_from_rate && newRate > 0 && (Number(space.square_footage) || 0) > 0
            ? monthlyRentFromRate(space.space_type || undefined, Number(space.square_footage) || 0, newRate)
            : roundMoney((Number(space.monthly_rent) || 0) * multiplier);
        return {
          id: space.id,
          spaceId: space.space_id || null,
          syncOfficeRate: !!space.sync_office_rate,
          oldRent,
          newRent: recomputed,
          oldRate,
          newRate,
        };
      });
      return {
        leaseId: lease.id,
        tenantId: lease.tenant_id || null,
        tenantName: lease.tenantName,
        totalOld: roundMoney(lines.reduce((sum, line) => sum + line.oldRent, 0)),
        totalNew: roundMoney(lines.reduce((sum, line) => sum + line.newRent, 0)),
        lines,
      };
    });
}
