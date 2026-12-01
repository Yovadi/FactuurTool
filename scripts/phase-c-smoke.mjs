/**
 * Phase C UI smoke: Day default + focused Accept/Reject + Openstaand statusboard.
 * Usage (vite already on :5173): node scripts/phase-c-smoke.mjs
 */
import { chromium } from 'playwright';
import { mkdir, copyFile } from 'node:fs/promises';
import path from 'node:path';

const BASE = process.env.SMOKE_BASE || 'http://127.0.0.1:5173';
const OUT = process.env.SMOKE_OUT || '/opt/cursor/artifacts';
const MEDIA = '/cursor/stores/bc-d9480a1c-25fe-411b-8c90-8abbccb8e09e/media/staff-ui-phase-c';

const today = new Date();
const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

const mockBookings = [
  {
    id: 'b-pending',
    space_id: 's1',
    tenant_id: null,
    external_customer_id: 'e1',
    booking_date: todayIso,
    start_time: '10:00:00',
    end_time: '12:00:00',
    hourly_rate: 25,
    total_hours: 2,
    total_amount: 50,
    status: 'pending',
    notes: '',
    invoice_id: null,
    booking_type: 'external',
    tenants: null,
    external_customers: {
      id: 'e1', company_name: 'Acme BV', contact_name: 'Ada', email: 'a@x.nl',
      phone: null, street: 'x', postal_code: '1', city: 'y', country: 'NL',
    },
    office_spaces: { space_number: 'Zaal A' },
  },
  {
    id: 'b-overlap-room',
    space_id: 's2',
    tenant_id: 't1',
    external_customer_id: null,
    booking_date: todayIso,
    start_time: '10:30:00',
    end_time: '11:30:00',
    hourly_rate: 25,
    total_hours: 1,
    total_amount: 25,
    status: 'confirmed',
    notes: '',
    invoice_id: null,
    booking_type: 'tenant',
    tenants: { name: 'Overlap', company_name: 'Overlap Co' },
    external_customers: null,
    office_spaces: { space_number: 'Zaal B' },
  },
  {
    // Back-to-back after b-pending so focused actions must not cover this tile.
    id: 'b-confirmed-internal',
    space_id: 's1',
    tenant_id: 't1',
    external_customer_id: null,
    booking_date: todayIso,
    start_time: '12:00:00',
    end_time: '13:30:00',
    hourly_rate: 25,
    total_hours: 1.5,
    total_amount: 37.5,
    status: 'confirmed',
    notes: 'team sync',
    invoice_id: null,
    booking_type: 'tenant',
    tenants: { name: 'Intern', company_name: 'Intern — team sync' },
    external_customers: null,
    office_spaces: { space_number: 'Zaal A' },
  },
  {
    id: 'b-confirmed-external',
    space_id: 's1',
    tenant_id: null,
    external_customer_id: 'e2',
    booking_date: todayIso,
    start_time: '15:00:00',
    end_time: '17:00:00',
    hourly_rate: 25,
    total_hours: 2,
    total_amount: 50,
    status: 'confirmed',
    notes: '',
    invoice_id: null,
    booking_type: 'external',
    tenants: null,
    external_customers: {
      id: 'e2', company_name: 'Noord Agency', contact_name: 'N', email: 'n@x.nl',
      phone: null, street: 'x', postal_code: '1', city: 'y', country: 'NL',
    },
    office_spaces: { space_number: 'Zaal A' },
  },
];

const mockInvoices = [
  {
    id: 'inv-overdue-1',
    invoice_number: 'INV-2025-0142',
    invoice_date: '2025-12-01',
    due_date: '2026-02-21',
    invoice_month: '2025-12',
    amount: 2450,
    status: 'overdue',
    tenant_id: 't1',
    external_customer_id: null,
    lease_id: 'lease-1',
    notes: null,
    applied_credit: 0,
    paid_amount: 0,
    subtotal: 2450,
    vat_amount: 0,
    vat_rate: 0,
    invoice_type: 'lease',
    tenant: { id: 't1', company_name: 'Tracklab BV', name: 'Tracklab', email: 't@x.nl' },
    external_customer: null,
    lease: null,
    line_items: [],
  },
  {
    id: 'inv-overdue-2',
    invoice_number: 'INV-2025-0110',
    invoice_date: '2025-11-01',
    due_date: '2026-01-15',
    invoice_month: '2025-11',
    amount: 1890,
    status: 'overdue',
    tenant_id: 't2',
    external_customer_id: null,
    lease_id: null,
    notes: null,
    applied_credit: 0,
    paid_amount: 0,
    subtotal: 1890,
    vat_amount: 0,
    vat_rate: 0,
    tenant: { id: 't2', company_name: 'Studio Noord', name: 'Studio', email: 's@x.nl' },
    external_customer: null,
    lease: null,
    line_items: [],
  },
  {
    id: 'inv-sent-1',
    invoice_number: 'INV-2026-0040',
    invoice_date: '2026-03-25',
    due_date: '2026-04-20',
    invoice_month: '2026-03',
    amount: 1200,
    status: 'sent',
    tenant_id: 't3',
    external_customer_id: null,
    lease_id: null,
    notes: null,
    applied_credit: 0,
    paid_amount: 0,
    subtotal: 1200,
    vat_amount: 0,
    vat_rate: 0,
    tenant: { id: 't3', company_name: 'Hal 4 Media', name: 'Hal4', email: 'h@x.nl' },
    external_customer: null,
    lease: null,
    line_items: [],
  },
  {
    id: 'inv-draft-1',
    invoice_number: 'INV-2026-0055',
    invoice_date: todayIso,
    due_date: '2026-04-20',
    invoice_month: '2026-03',
    amount: 2000,
    status: 'draft',
    tenant_id: 't1',
    external_customer_id: null,
    lease_id: null,
    notes: 'Borgfactuur',
    applied_credit: 0,
    paid_amount: 0,
    subtotal: 2000,
    vat_amount: 0,
    vat_rate: 0,
    tenant: { id: 't1', company_name: 'Tracklab BV', name: 'Tracklab', email: 't@x.nl' },
    external_customer: null,
    lease: null,
    line_items: [],
  },
];

function fulfillJson(route, data, extraHeaders = {}) {
  return route.fulfill({
    status: 200,
    contentType: 'application/json',
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Expose-Headers': 'content-range, prefer-count',
      ...extraHeaders,
    },
    body: JSON.stringify(data),
  });
}

async function installMocks(page) {
  await page.route('**/rest/v1/meeting_room_bookings**', async (route) => {
    const req = route.request();
    const url = req.url();
    if (req.method() === 'HEAD') {
      return route.fulfill({
        status: 200,
        headers: {
          'access-control-allow-origin': '*',
          'access-control-expose-headers': 'content-range',
          'content-range': `0-${mockBookings.length - 1}/${mockBookings.length}`,
        },
        body: '',
      });
    }
    if (req.method() !== 'GET') {
      return fulfillJson(route, {});
    }
    // MeetingRoomBookings.loadData: select=*, tenants(...), office_spaces(...)
    if (url.includes('select=*') && url.includes('office_spaces')) {
      return fulfillJson(route, mockBookings, {
        'content-range': `0-${mockBookings.length - 1}/${mockBookings.length}`,
      });
    }
    return route.continue();
  });

  await page.route('**/rest/v1/invoices**', async (route) => {
    const req = route.request();
    const url = req.url();
    if (req.method() === 'HEAD') {
      return route.fulfill({
        status: 200,
        headers: {
          'access-control-allow-origin': '*',
          'access-control-expose-headers': 'content-range',
          'content-range': `0-${mockInvoices.length - 1}/${mockInvoices.length}`,
        },
        body: '',
      });
    }
    if (req.method() !== 'GET') {
      return fulfillJson(route, {});
    }
    // InvoiceManagement loadData: select=*, tenant:tenants(*), ...
    if (url.includes('select=*') && url.includes('tenants')) {
      return fulfillJson(route, mockInvoices, {
        'content-range': `0-${mockInvoices.length - 1}/${mockInvoices.length}`,
      });
    }
    return route.continue();
  });
}

async function saveShot(page, name) {
  const artifact = path.join(OUT, name);
  const media = path.join(MEDIA, name);
  await page.screenshot({ path: artifact, fullPage: false });
  await copyFile(artifact, media);
}

async function main() {
  await mkdir(OUT, { recursive: true });
  await mkdir(MEDIA, { recursive: true });

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('dialog', async (dialog) => dialog.accept());
  await installMocks(page);

  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.getByRole('button', { name: 'Vergaderruimte' }).waitFor({ timeout: 30000 });

  // --- Vergaderruimte Day default ---
  await page.getByRole('button', { name: 'Vergaderruimte' }).click();
  const dayTab = page.getByRole('button', { name: 'Dag', exact: true });
  await dayTab.waitFor({ timeout: 20000 });
  const dayClass = await dayTab.getAttribute('class');
  if (!dayClass?.includes('bg-gold-500')) throw new Error('Dag is not active by default');

  await page.locator('text=Acme BV').first().waitFor({ timeout: 15000 });
  await page.locator('text=Overlap Co').first().waitFor({ timeout: 5000 });
  const acmeLane = await page.locator('[data-booking-tile="b-pending"]').getAttribute('data-lane');
  const overlapLane = await page.locator('[data-booking-tile="b-overlap-room"]').getAttribute('data-lane');
  const acmeLaneCount = await page.locator('[data-booking-tile="b-pending"]').getAttribute('data-lane-count');
  if (acmeLane === overlapLane) throw new Error('Overlapping tiles share the same lane');
  if (acmeLaneCount !== '2') throw new Error(`Expected laneCount 2, got ${acmeLaneCount}`);
  await saveShot(page, '01-vergaderruimte-day-default.png');

  await page.locator('text=Acme BV').first().click();
  await page.getByRole('button', { name: 'Accepteer', exact: true }).waitFor({ timeout: 5000 });
  await page.getByRole('button', { name: 'Weiger', exact: true }).waitFor({ timeout: 5000 });
  const focusedTile = page.locator('[data-booking-tile="b-pending"]');
  const focusedHeight = await focusedTile.evaluate((el) => el.getBoundingClientRect().height);
  const unfocusedSibling = page.locator('[data-booking-tile="b-confirmed-internal"]');
  const siblingClickable = await unfocusedSibling.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    // Probe near the top of the adjacent tile — where an external popover would steal hits.
    const midX = rect.left + rect.width / 2;
    const nearTopY = rect.top + Math.min(12, rect.height / 4);
    const hit = document.elementFromPoint(midX, nearTopY);
    return Boolean(hit && (hit === el || el.contains(hit)));
  });
  if (!siblingClickable) throw new Error('Focused actions still cover a later booking');
  const actionsBounds = await page.locator('[data-booking-actions="b-pending"]').evaluate((el) => {
    const actions = el.getBoundingClientRect();
    const tile = el.closest('[data-booking-tile]')?.getBoundingClientRect();
    const style = getComputedStyle(el);
    const visible = actions.height > 0 && actions.width > 0 && style.visibility !== 'hidden';
    const insideTile = Boolean(
      tile
      && actions.top >= tile.top - 1
      && actions.bottom <= tile.bottom + 1
      && actions.left >= tile.left - 1
      && actions.right <= tile.right + 1,
    );
    return { visible, insideTile };
  });
  if (!actionsBounds.visible) throw new Error('Action bar not visible');
  if (!actionsBounds.insideTile) throw new Error('Action bar extends outside focused tile');
  await saveShot(page, '02-vergaderruimte-day-focused.png');

  await page.getByRole('button', { name: 'Intern', exact: true }).click();
  await page.waitForTimeout(400);
  if ((await page.locator('text=Acme BV').count()) !== 0) {
    throw new Error('Extern booking still visible after Intern filter');
  }
  await page.locator('text=Intern — team sync').first().waitFor({ timeout: 5000 });
  await saveShot(page, '03-vergaderruimte-day-intern-filter.png');

  await page.getByRole('button', { name: 'Lijst' }).click();
  await page.locator('text=Vergaderruimte Boekingen').waitFor({ timeout: 10000 });
  await saveShot(page, '04-vergaderruimte-list.png');

  // --- Openstaand statusboard ---
  await page.getByRole('button', { name: 'Facturatie' }).click();
  await page.getByRole('button', { name: 'Debiteuren' }).click();
  await page.getByRole('button', { name: 'Openstaand' }).click();
  await page.locator('h3', { hasText: 'Te laat' }).waitFor({ timeout: 20000 });
  await page.locator('h3', { hasText: 'Verstuurd' }).waitFor({ timeout: 5000 });
  await page.locator('h3', { hasText: 'Concept' }).waitFor({ timeout: 5000 });
  const overdueColumn = page.locator('h3', { hasText: 'Te laat' }).locator('xpath=ancestor::div[contains(@class,"flex-col")][1]');
  await overdueColumn.getByText('Tracklab BV', { exact: true }).waitFor({ timeout: 10000 });
  await saveShot(page, '05-openstaand-statusboard.png');

  await overdueColumn.getByText('Tracklab BV', { exact: true }).click();
  await page.getByRole('button', { name: 'Markeer betaald' }).first().waitFor({ timeout: 5000 });
  await page.getByRole('button', { name: 'Preview' }).first().waitFor({ timeout: 5000 });
  await page.getByRole('button', { name: 'Verwijder' }).first().waitFor({ timeout: 5000 });
  await saveShot(page, '06-openstaand-card-actions.png');

  await overdueColumn.locator('button[aria-label="Selecteer factuur"]').first().click();
  await page.locator('text=geselecteerd').first().waitFor({ timeout: 5000 });
  await page.getByRole('button', { name: 'Markeer betaald' }).first().waitFor({ timeout: 5000 });
  await saveShot(page, '07-openstaand-bulk-bar.png');

  // Concept bulk: Markeer verstuurd
  const conceptColumn = page.locator('h3', { hasText: 'Concept' }).locator('xpath=ancestor::div[contains(@class,"flex-col")][1]');
  await conceptColumn.locator('button[aria-label="Selecteer factuur"]').first().click();
  await page.getByRole('button', { name: 'Markeer verstuurd' }).first().waitFor({ timeout: 5000 });
  await saveShot(page, '08-openstaand-bulk-draft-send.png');

  console.log(JSON.stringify({
    ok: true,
    dayDefault: true,
    overlapLanes: { acmeLane, overlapLane, acmeLaneCount },
    focusedHeight,
    siblingClickable,
    actionsInsideTile: actionsBounds.insideTile,
    actionsVisible: actionsBounds.visible,
    media: MEDIA,
    out: OUT,
  }, null, 2));
  await browser.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
