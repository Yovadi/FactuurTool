import { chromium } from 'playwright';
import { mkdir, copyFile } from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

const BASE = 'http://127.0.0.1:5173';
const OUT = '/opt/cursor/artifacts';
const MEDIA = '/cursor/stores/bc-d9480a1c-25fe-411b-8c90-8abbccb8e09e/media/staff-ui-phase-c';
await mkdir(path.join(OUT, 'pw-video'), { recursive: true });

const today = new Date();
const todayIso = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;
const mockBookings = [
  { id:'b-pending', space_id:'s1', tenant_id:null, external_customer_id:'e1', booking_date:todayIso, start_time:'10:00:00', end_time:'12:00:00', hourly_rate:25, total_hours:2, total_amount:50, status:'pending', notes:'', invoice_id:null, booking_type:'external', tenants:null, external_customers:{ id:'e1', company_name:'Acme BV', contact_name:'Ada', email:'a@x.nl', phone:null, street:'x', postal_code:'1', city:'y', country:'NL' }, office_spaces:{ space_number:'Zaal A' } },
  { id:'b-confirmed-internal', space_id:'s2', tenant_id:'t1', external_customer_id:null, booking_date:todayIso, start_time:'13:00:00', end_time:'14:30:00', hourly_rate:25, total_hours:1.5, total_amount:37.5, status:'confirmed', notes:'team sync', invoice_id:null, booking_type:'tenant', tenants:{ name:'Intern', company_name:'Intern — team sync' }, external_customers:null, office_spaces:{ space_number:'Zaal B' } },
  { id:'b-confirmed-external', space_id:'s1', tenant_id:null, external_customer_id:'e2', booking_date:todayIso, start_time:'15:00:00', end_time:'17:00:00', hourly_rate:25, total_hours:2, total_amount:50, status:'confirmed', notes:'', invoice_id:null, booking_type:'external', tenants:null, external_customers:{ id:'e2', company_name:'Noord Agency', contact_name:'N', email:'n@x.nl', phone:null, street:'x', postal_code:'1', city:'y', country:'NL' }, office_spaces:{ space_number:'Zaal A' } },
];
const mockInvoices = [
  { id:'inv-overdue-1', invoice_number:'INV-2025-0142', invoice_date:'2025-12-01', due_date:'2026-02-21', invoice_month:'2025-12', amount:2450, status:'overdue', tenant_id:'t1', external_customer_id:null, lease_id:'lease-1', notes:null, applied_credit:0, paid_amount:0, subtotal:2450, vat_amount:0, vat_rate:0, tenant:{ id:'t1', company_name:'Tracklab BV', name:'Tracklab', email:'t@x.nl' }, external_customer:null, lease:null, line_items:[] },
  { id:'inv-overdue-2', invoice_number:'INV-2025-0110', invoice_date:'2025-11-01', due_date:'2026-01-15', invoice_month:'2025-11', amount:1890, status:'overdue', tenant_id:'t2', external_customer_id:null, lease_id:null, notes:null, applied_credit:0, paid_amount:0, subtotal:1890, vat_amount:0, vat_rate:0, tenant:{ id:'t2', company_name:'Studio Noord', name:'Studio', email:'s@x.nl' }, external_customer:null, lease:null, line_items:[] },
  { id:'inv-sent-1', invoice_number:'INV-2026-0040', invoice_date:'2026-03-25', due_date:'2026-04-20', invoice_month:'2026-03', amount:1200, status:'sent', tenant_id:'t3', external_customer_id:null, lease_id:null, notes:null, applied_credit:0, paid_amount:0, subtotal:1200, vat_amount:0, vat_rate:0, tenant:{ id:'t3', company_name:'Hal 4 Media', name:'Hal4', email:'h@x.nl' }, external_customer:null, lease:null, line_items:[] },
  { id:'inv-draft-1', invoice_number:'INV-2026-0055', invoice_date:todayIso, due_date:'2026-04-20', invoice_month:'2026-03', amount:2000, status:'draft', tenant_id:'t1', external_customer_id:null, lease_id:null, notes:'Borgfactuur', applied_credit:0, paid_amount:0, subtotal:2000, vat_amount:0, vat_rate:0, tenant:{ id:'t1', company_name:'Tracklab BV', name:'Tracklab', email:'t@x.nl' }, external_customer:null, lease:null, line_items:[] },
];

function fulfillJson(route, data, extraHeaders = {}) {
  return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'content-range, prefer-count', ...extraHeaders }, body: JSON.stringify(data) });
}

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  recordVideo: { dir: path.join(OUT, 'pw-video'), size: { width: 1440, height: 900 } },
});
const page = await context.newPage();
page.on('dialog', async (d) => d.accept());

await page.route('**/rest/v1/meeting_room_bookings**', async (route) => {
  const req = route.request(); const url = req.url();
  if (req.method() === 'HEAD') return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range', 'content-range': `0-2/3` }, body: '' });
  if (req.method() !== 'GET') return fulfillJson(route, {});
  if (url.includes('select=*') && url.includes('office_spaces')) return fulfillJson(route, mockBookings, { 'content-range': '0-2/3' });
  return route.continue();
});
await page.route('**/rest/v1/invoices**', async (route) => {
  const req = route.request(); const url = req.url();
  if (req.method() === 'HEAD') return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range', 'content-range': `0-3/4` }, body: '' });
  if (req.method() !== 'GET') return fulfillJson(route, {});
  if (url.includes('select=*') && url.includes('tenants')) return fulfillJson(route, mockInvoices, { 'content-range': '0-3/4' });
  return route.continue();
});

await page.goto(BASE, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(800);
await page.getByRole('button', { name: 'Vergaderruimte' }).click();
await page.getByRole('button', { name: 'Dag', exact: true }).waitFor();
await page.waitForTimeout(1000);
await page.locator('text=Acme BV').first().click();
await page.waitForTimeout(900);
await page.getByRole('button', { name: 'Intern', exact: true }).click();
await page.waitForTimeout(900);
await page.getByRole('button', { name: 'Aankomend', exact: true }).click();
await page.waitForTimeout(700);
await page.getByRole('button', { name: 'Lijst' }).click();
await page.waitForTimeout(900);
await page.getByRole('button', { name: 'Facturatie' }).click();
await page.getByRole('button', { name: 'Debiteuren' }).click();
await page.getByRole('button', { name: 'Openstaand' }).click();
await page.locator('h3', { hasText: 'Te laat' }).waitFor();
await page.waitForTimeout(900);
const overdueColumn = page.locator('h3', { hasText: 'Te laat' }).locator('xpath=ancestor::div[contains(@class,"flex-col")][1]');
await overdueColumn.getByText('Tracklab BV', { exact: true }).click();
await page.waitForTimeout(900);
await overdueColumn.locator('button[aria-label="Selecteer factuur"]').first().click();
await page.waitForTimeout(1200);

const videoPath = await page.video().path();
await context.close();
await browser.close();
const destArtifact = path.join(OUT, 'phase-c-walkthrough.webm');
const destMedia = path.join(MEDIA, 'phase-c-walkthrough.webm');
await copyFile(videoPath, destArtifact);
await copyFile(videoPath, destMedia);
console.log(JSON.stringify({ videoArtifact: destArtifact, videoMedia: destMedia }, null, 2));
