# Netlify Deployment — boekingspagina alleen

Netlify host **alleen** de publieke vergaderruimte-boekingspagina.
De staff/admin facturatietool draait lokaal als **Electron**-app (`npm run electron:build`), niet op Netlify.

`netlify.toml` publiceert `public/` via `scripts/prepare-booking-public.mjs` naar `booking-site/` en injecteert daar de Supabase anon-config. Er is geen Vite/`dist` staff build op Netlify.

## Overzicht

| Onderdeel | Waar |
|-----------|------|
| Boekingspagina | Netlify (`/booking.html`, `/` redirect ernaartoe) |
| Staff / facturatie | Electron op Windows |
| Database | Gedeelde Supabase |

## Stap 1: Netlify site koppelen

1. Ga naar [netlify.com](https://netlify.com) en verbind de GitHub-repo.
2. Build settings komen uit `netlify.toml`:
   - **Build command:** `node scripts/prepare-booking-public.mjs`
   - **Publish directory:** `booking-site`
3. Zet site environment variables (verplicht voor production):
   - `VITE_SUPABASE_URL` — Supabase project URL
   - `VITE_SUPABASE_ANON_KEY` — Supabase anon (public) key
   - Scope bij voorkeur **Production + Deploy Previews** (anders werkt alleen production inject; previews tonen dan “niet geconfigureerd”)
4. Deploy. Na ~1 minuut is de boekingspagina live.

**Production** faalt expres zonder die env vars. Deploy Previews mogen zonder vars bouwen; de pagina faalt dan gesloten in de browser tot de vars ook voor previews aan staan. Hardcoded keys horen niet in git of in `public/booking.html`.

## Stap 2: URLs

Na deployment:

- **Boekingspagina:** `https://jouw-site-naam.netlify.app/` of `…/booking.html`
- **Geen admin UI** op Netlify — staff gebruikt de Electron-app

### Custom sitenaam

1. **Site settings** → **Site details** → **Change site name**
2. Bijv. `hal5-boeken` → `https://hal5-boeken.netlify.app/`

## Stap 3: Windows facturatie-app

```bash
npm run electron:build
```

Installer landt in `release/`. Gebruik repository secrets / lokale `.env` met `VITE_SUPABASE_URL` en `VITE_SUPABASE_ANON_KEY` voor de Electron build (zie `.github/workflows/publish-windows.yml`).

## Hoe het werkt

1. **Huurders** openen de Netlify-boekingspagina, loggen in met PIN, boeken zalen.
2. **Jij** beheert facturen, huurders en boekingen in de Electron staff-app.
3. Beide praten met dezelfde Supabase-database.

## Updates

### Boekingspagina

Wijzig `public/booking.html` (en eventueel assets in `public/`), commit en push naar `main`. Netlify injecteert opnieuw de env vars en publiceert.

### Staff-app

```bash
npm run electron:build
```

Installeer de nieuwe Windows-build. Netlify wordt hierdoor niet bijgewerkt.

## Belangrijke bestanden

- `public/booking.html` — bron van de boekingspagina (placeholders, geen secrets in git)
- `scripts/prepare-booking-public.mjs` — Netlify build: kopieert `public/` → `booking-site/` + injecteert env
- `netlify.toml` — booking-only publish + redirects
- `electron/` + `vite.config.ts` — staff Electron build (`publicDir: public-clean`, geen booking HTML)

## Troubleshooting

### Deploy faalt op ontbrekende env (production)

Zet `VITE_SUPABASE_URL` en `VITE_SUPABASE_ANON_KEY` onder Netlify **Site settings → Environment variables** (scopes: Production, idealiter ook Deploy Previews), daarna opnieuw deployen.

### Boekingspagina toont “niet geconfigureerd”

De HTML is gepubliceerd zonder geslaagde injectie. Check build logs van `prepare-booking-public.mjs` en de env vars.

### Wijzigingen niet zichtbaar

1. Deploy groen in Netlify **Deploys**
2. Hard refresh (Ctrl+F5)
3. Wacht 1–2 minuten na push

### Custom domain

**Site settings → Domain management → Add custom domain**, daarna DNS bij je provider. SSL via Netlify.

## Handige links

- [Netlify Dashboard](https://app.netlify.com)
- [Netlify Docs](https://docs.netlify.com)
