#!/usr/bin/env node
/**
 * Netlify booking-only publish step.
 * Copies public/ → booking-site/ and injects VITE_SUPABASE_* into booking.html.
 * Secrets stay out of git. Production builds fail closed if env is missing;
 * deploy previews may publish placeholders (browser then fails closed).
 */
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sourceDir = join(root, 'public');
const publishDir = join(root, 'booking-site');
const bookingFile = join(publishDir, 'booking.html');
const context = process.env.CONTEXT || 'production';

const url = process.env.VITE_SUPABASE_URL?.trim();
const anonKey = process.env.VITE_SUPABASE_ANON_KEY?.trim();
const hasEnv = Boolean(url && anonKey);

rmSync(publishDir, { recursive: true, force: true });
mkdirSync(publishDir, { recursive: true });
cpSync(sourceDir, publishDir, { recursive: true });

let html = readFileSync(bookingFile, 'utf8');
if (!html.includes('__VITE_SUPABASE_URL__') || !html.includes('__VITE_SUPABASE_ANON_KEY__')) {
  console.error('booking.html is missing expected __VITE_SUPABASE_*__ placeholders.');
  process.exit(1);
}

if (!hasEnv) {
  if (context === 'production') {
    console.error(
      'Missing VITE_SUPABASE_URL and/or VITE_SUPABASE_ANON_KEY. Set them in Netlify site env vars before production deploy.'
    );
    process.exit(1);
  }
  console.warn(
    `CONTEXT=${context}: missing VITE_SUPABASE_* — publishing placeholders (runtime fail-closed). Enable those env vars for Deploy Previews to exercise a live preview.`
  );
  console.log('Prepared booking-site/ without Supabase inject (booking-only publish).');
  process.exit(0);
}

if (url.includes('__VITE_SUPABASE_') || anonKey.includes('__VITE_SUPABASE_')) {
  console.error('Refusing to publish unresolved Supabase placeholders.');
  process.exit(1);
}

html = html
  .replaceAll('__VITE_SUPABASE_URL__', url)
  .replaceAll('__VITE_SUPABASE_ANON_KEY__', anonKey);

if (html.includes('__VITE_SUPABASE_URL__') || html.includes('__VITE_SUPABASE_ANON_KEY__')) {
  console.error('Failed to inject all Supabase placeholders into booking.html.');
  process.exit(1);
}

writeFileSync(bookingFile, html);
console.log('Prepared booking-site/ with injected Supabase env (booking-only publish).');
