import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { ONBOARDING_COOKIE, onboardingAlKlaar, TELLER_COOKIE } from './lib/opstartCache';

const PUBLIC_ROUTES = ['/login', '/signup', '/auth/callback', '/q/', '/aanvraag/', '/arrangement/', '/bestellen/', '/invite', '/contact', '/api/contact', '/api/invite/lookup', '/api/accept-offerte', '/api/public-offerte', '/api/public-lead-form', '/api/public-arrangement', '/api/public-bestelling', '/api/public-winkel', '/api/kassa/', '/api/public-bijsturing', '/api/public-wachtlijst', '/api/public-mailvoorkeur', '/api/email/klant-inbound', '/api/billing/webhook', '/api/email/inbound', '/api/extension/', '/api/toonbank/', '/api/cron/', '/api/telegram/', '/api/scherm/', '/scherm', '/toonbank', '/welkom', '/pricing', '/legal'];

/* Iemand die alleen telt (kantoor) is geen lid. Hij heeft één plek, en aan de API heeft hij alleen
   het aannemen van een uitnodiging nodig. Dit is de wegwijzer, niet het slot: dat zit in de
   database en in de routes zelf. */
const TELPLEK = '/m/uitpakken';
const TELLER_API = ['/api/org/accept-invite'];

const vinkje = { path: '/', maxAge: 60 * 60 * 24 * 30, sameSite: 'lax' as const, httpOnly: true, secure: process.env.NODE_ENV === 'production' };

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // /offerte-editor is uitgefaseerd — redirect oude bookmarks naar /offertes
  // (route-directory zelf is verwijderd; deze redirect blijft tot we zeker weten
  //  dat geen externe links er meer naar wijzen).
  if (pathname.startsWith('/offerte-editor')) {
    return NextResponse.redirect(new URL('/offertes', request.url), 308);
  }

  // /gerechten/ingredienten was een gateway-pagina met 3 KPI-tiles die feitelijk
  // naar /voorraad linkte. Edit-flow zit in /voorraad. Bucket C (2026-05-25):
  // sidebar-link wijst nu direct naar /voorraad?context=menu (zie navigation.tsx).
  if (pathname.startsWith('/gerechten/ingredienten')) {
    return NextResponse.redirect(new URL('/voorraad?context=menu', request.url), 308);
  }

  // Bucket C (2026-05-25) — Menu & Recepten IA opschonen: 5 tabs → 3 (Gerechten /
  // Componenten / Analyse). De oude losse hubs zijn samengevoegd onder /analyse
  // met een view-toggle (?view=performance toont BCG-matrix, ?view=health toont
  // de insights-grid). Allergen-queue gaat via modal-flow op saveGerecht;
  // banner blijft als fallback. AI Bedenker + Pitmaster zijn modals.
  if (pathname === '/gerechten/menu-analyse' || pathname.startsWith('/gerechten/menu-analyse/')) {
    return NextResponse.redirect(new URL('/gerechten/analyse?view=performance', request.url), 308);
  }
  if (pathname === '/gerechten/insights' || pathname.startsWith('/gerechten/insights/')) {
    return NextResponse.redirect(new URL('/gerechten/analyse?view=health', request.url), 308);
  }
  if (pathname === '/gerechten/allergen-queue' || pathname.startsWith('/gerechten/allergen-queue/')) {
    return NextResponse.redirect(new URL('/gerechten?queue=allergens', request.url), 308);
  }
  if (pathname === '/gerechten/ai-pitmaster' || pathname.startsWith('/gerechten/ai-pitmaster/')) {
    return NextResponse.redirect(new URL('/gerechten?modal=pitmaster', request.url), 308);
  }
  if (pathname === '/bedenker' || pathname.startsWith('/bedenker/')) {
    return NextResponse.redirect(new URL('/gerechten?modal=bedenker', request.url), 308);
  }

  // /foto-archief was de oude "alle fotos" hub (gerecht-fotos + bonnen door
  // elkaar). In S3-deel-2 vervangen door /archief: dedicated boekhoud-
  // bonnenkistje met full-text search + filters + preview-modal.
  if (pathname.startsWith('/foto-archief')) {
    return NextResponse.redirect(new URL('/archief', request.url), 308);
  }

  /* Publieke routes matchten op kale prefix. Daardoor zou een nieuwe route die
     toevallig met dezelfde letters begint stilletjes meeliften: naast /contact
     ook /contactpersonen, naast /pricing ook /pricingtest. Ingangen die met een
     slash eindigen (/q/, /api/cron/) zijn bewust een map en houden hun
     prefix-gedrag; de rest moet precies matchen of gevolgd worden door een
     slash. */
  const isPubliek = PUBLIC_ROUTES.some(function (route) {
    if (route.endsWith('/')) return pathname.startsWith(route);
    return pathname === route || pathname.startsWith(route + '/');
  });
  if (isPubliek) {
    return NextResponse.next();
  }

  // Skip /e2e-test/* paths wanneer NEXT_PUBLIC_E2E=1 — gebruikt door Playwright
  // visual-regression tests om templates renderen zonder auth/DB. De page-
  // handler zelf doet een tweede NEXT_PUBLIC_E2E-check + notFound() voor de
  // zekerheid; deze allow-list voorkomt alleen de redirect-naar-login.
  // (Folder heet `e2e-test` ipv `_test` want App Router negeert `_`-prefix
  // folders bij routing — private folder convention.)
  if (pathname.startsWith('/e2e-test/') && process.env.NEXT_PUBLIC_E2E === '1') {
    return NextResponse.next();
  }

  // Skip static assets
  if (pathname.startsWith('/_next') || pathname.startsWith('/icons') || pathname === '/manifest.json' || pathname === '/souschef.webmanifest' || pathname === '/favicon.ico') {
    return NextResponse.next();
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(function ({ name, value }) {
            request.cookies.set(name, value);
          });
          response = NextResponse.next({ request });
          cookiesToSet.forEach(function ({ name, value, options }) {
            response.cookies.set(name, value, options);
          });
        },
      },
    }
  );

  // getUser() valideert tegen de Auth-server (netwerkcall). Bij wifi-loss willen
  // we niet uitloggen — val terug op getSession() zodat een geldige cookie-sessie
  // (en dus een actief offline-event) blijft werken tot de cookie echt verloopt.
  let user = null;
  try {
    const { data, error } = await supabase.auth.getUser();
    if (error) {
      const { data: sessionData } = await supabase.auth.getSession();
      user = sessionData.session?.user ?? null;
    } else {
      user = data.user;
    }
  } catch {
    const { data: sessionData } = await supabase.auth.getSession();
    user = sessionData.session?.user ?? null;
  }

  if (!user) {
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('redirect', pathname);
    return NextResponse.redirect(loginUrl);
  }

  const alKlaar = onboardingAlKlaar(request.cookies.get(ONBOARDING_COOKIE)?.value, user.id);
  const wasTeller = !alKlaar && onboardingAlKlaar(request.cookies.get(TELLER_COOKIE)?.value, user.id);
  /* Een ververste inlog zit in de cookies van `response`; zonder die mee te geven ben je daarna uitgelogd. */
  const metCookies = (r: NextResponse) => { response.cookies.getAll().forEach(function (c) { r.cookies.set(c); }); return r; };
  const naarTelplek = () => metCookies(NextResponse.redirect(new URL(TELPLEK, request.url)));
  if (wasTeller && pathname.startsWith('/api/') && !TELLER_API.includes(pathname)) {
    return metCookies(NextResponse.json({ error: 'Je kunt hier alleen tellen.' }, { status: 403 }));
  }
  if (wasTeller && pathname.startsWith('/onboarding')) return naarTelplek();

  /* Hub 1 — onboarding-redirect. Een net-bevestigde user via magic-link landt
     op /auth/callback?next=/onboarding, maar als iemand later via een diep-
     gelinkte url binnenkomt (bv. /agenda) voordat onboarding klaar is, willen
     we 'm alsnog naar de wizard sturen. Geen redirect voor:
     - /onboarding zelf (anders infinite loop)
     - /api/* (server-to-server)
     - /auth/* (callback-flow)
     Uitvoeren als best-effort: bij DB-fout gewoon doorlaten. */
  /* Eenmaal af blijft af: het vinkje staat dan in een cookie en deze vraag aan
     de database hoeft niet bij elke pagina opnieuw. */
  if (!pathname.startsWith('/onboarding')
      && !pathname.startsWith('/api/')
      && !pathname.startsWith('/auth/')
      && !alKlaar) {
    try {
      const { data: member, error } = await supabase
        .from('organization_members')
        .select('organizations(onboarding_completed)')
        .eq('user_id', user.id)
        .eq('status', 'active')
        .limit(1)
        .maybeSingle();
      const completed = (member?.organizations as { onboarding_completed?: boolean } | null)
        ?.onboarding_completed;
      if (member && completed === false) {
        const r = NextResponse.redirect(new URL('/onboarding', request.url));
        if (wasTeller) r.cookies.delete(TELLER_COOKIE);
        return r;
      }
      if (member && completed === true) {
        response.cookies.set(ONBOARDING_COOKIE, user.id, vinkje);
      }
      /* Geen lid: is het iemand die alleen telt? Alleen dan nog één vraag. Zonder de migratie
         van de teller bestaat de functie niet; dan gaat alles zoals altijd. */
      if (!member && !error) {
        const { data: telOrg, error: telFout } = await supabase.rpc('kantoor_tel_org');
        if (telOrg) {
          response.cookies.set(TELLER_COOKIE, user.id, vinkje);
          if (pathname !== TELPLEK && !pathname.startsWith(TELPLEK + '/')) return naarTelplek();
        } else if (wasTeller && !telFout) response.cookies.delete(TELLER_COOKIE);
      } else if (member && wasTeller) response.cookies.delete(TELLER_COOKIE);
    } catch {
      /* DB-fout mag de pagina niet blokkeren */
    }
  }

  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|icons|beeld|manifest.json|sw.js).*)',
  ],
};
