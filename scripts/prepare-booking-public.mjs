#!/usr/bin/env node
/**
 * Netlify booking-only publish step.
 * Copies public/ → publish dir and injects VITE_SUPABASE_* into booking.html.
 * Fails closed when env vars are missing so secrets are never hardcoded in git.
 */
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sourceDir = join(root, 'public');
const publishDir = join(root, 'booking-site');
const bookingFile = join(publishDir, 'booking.html');

const url = process.env.VITE_SUPABASE_URL?.trim();
const anonKey = process.env.VITE_SUPABASE_ANON_KEY?.trim();

if (!url || !anonKey) {
  console.error(
    'Missing VITE_SUPABASE_URL and/or VITE_SUPABASE_ANON_KEY. Set them in Netlify site env vars before deploy.'
  );
  process.exit(1);
}

if (url.includes('__VITE_SUPABASE_') || anonKey.includes('__VITE_SUPABASE_')) {
  console.error('Refusing to publish unresolved Supabase placeholders.');
  process.exit(1);
}

rmSync(publishDir, { recursive: true, force: true });
mkdirSync(publishDir, { recursive: true });
cpSync(sourceDir, publishDir, { recursive: true });

let html = readFileSync(bookingFile, 'utf8');
if (!html.includes('__VITE_SUPABASE_URL__') || !html.includes('__VITE_SUPABASE_ANON_KEY__')) {
  console.error('booking.html is missing expected __VITE_SUPABASE_*__ placeholders.');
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
