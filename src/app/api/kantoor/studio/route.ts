/**
 * GET /api/kantoor/studio?naam=Hero&brouwerij=Basqueland&cl=33&verpakking=blik
 *
 * De Studio-ketting voor één bier (testversie, niets gaat live):
 *  Bronvastlegger (al een bron? dan die) → anders Fotozoeker (maker → EU-winkel → Elings)
 *  → Opzetter → Belichter (Gemini, hooguit 2 pogingen) → Rechtzetter → Keurmeester.
 * Bewaart de foto als concept in brand-assets/studio/bier/ en een regel in studio_fotos.
 *
 * &droog=1: geen Gemini en geen Claude-oordeel (gratis; de Fotozoeker draait wel als er nog geen bron is).
 * &model=gemini-3-pro-image: ander fotomodel voor deze ene foto (anders BELICHTER_MODEL, anders Nano Banana 3).
 * &pogingen=1: hooguit één Gemini-aanroep.
 * &ruw=studio/ruw/<bestand>.jpg: gebruik een bewaard Gemini-beeld in plaats van een nieuwe aanroep (alleen Claude keurt, ~€0,01).
 * &opnieuw=1: zoek opnieuw een bron (de vastgelegde telt niet), bv. om een render te vervangen.
 * &zoek=0: geen Fotozoeker (geen Claude-zoektocht); meteen de Elings-foto, alleen met de code-keuring.
 * Koppen: X-Keuring, X-Fouten, X-Metingen, X-Oordeel, X-Kosten-Eur, X-Bron, X-Pad.
 * Alleen voor een lid.
 */
import { NextRequest } from 'next/server';
import sharp from 'sharp';
import { createServerSupabase, createServiceSupabase } from '@/lib/supabase-server';
import { isKantoorLid } from '@/lib/kantoorLid';
import { elingsFetch, zoekBijElings, ELINGS_WINKEL } from '@/lib/kantoor/elings';
import { droogBelichter, kiesBelichterModel } from '@/lib/kantoor/studio/keten/belichter';
import { bronSleutel, haalBron, legVast, tabelOntbreekt } from '@/lib/kantoor/studio/keten/bronvastlegger';
import { beeldKosten, zoekKosten } from '@/lib/kantoor/studio/keten/kosten';
import { naamUitHandle, zoekViaBeelden } from '@/lib/kantoor/studio/keten/beeldzoeker';
import { fotoBruikbaar, zoekBronfoto, type Gezocht } from '@/lib/kantoor/studio/keten/fotozoeker';
import { maakStudiofoto } from '@/lib/kantoor/studio/keten/studio';
import { dbBoek } from '@/lib/kantoor/hotel/opdrachten';
import { kantoorOrg } from '@/lib/onderhoud/server';
import type { BierSet } from '@/lib/kantoor/studio/fotograaf';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 300;

export async function GET(req: NextRequest) {
    const sb = await createServerSupabase();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return Response.json({ error: 'unauthorized' }, { status: 401 });
    if (!(await isKantoorLid(sb, user))) return Response.json({ error: 'forbidden' }, { status: 403 });

    const q = req.nextUrl.searchParams;
    const naam = q.get('naam')?.trim();
    const cl = Number(q.get('cl') ?? '');
    if (!naam || !(cl > 0)) return Response.json({ error: 'naam en cl zijn nodig' }, { status: 400 });
    const droog = q.get('droog') === '1';
    const pogingen = q.get('pogingen') === '1' ? 1 : 2;
    let model: string;
    try { model = kiesBelichterModel(q.get('model')); } catch (e) { return Response.json({ error: (e as Error).message }, { status: 400 }); }
    const set = (q.get('set') ?? 'olijf-staal') as BierSet;

    // Elings vult aan wat ontbreekt (brouwerij, verpakking) en is de laatste fotobron.
    const elings = await zoekBijElings(naam, elingsFetch(), { inhoudCl: cl }).catch(() => null);
    const brouwerij = q.get('brouwerij')?.trim() || elings?.brouwerij;
    const verpakking = (q.get('verpakking') ?? elings?.verpakking) as 'blik' | 'fles' | null;
    if (!brouwerij || (verpakking !== 'blik' && verpakking !== 'fles')) return Response.json({ error: 'brouwerij of verpakking onbekend' }, { status: 422 });
    const g: Gezocht = { brouwerij, naam, inhoudCl: cl, verpakking };
    const sleutel = bronSleutel(g);
    const svc = createServiceSupabase();
    let kostenEur = 0;

    try {
        // 1. Bron: vast of zoeken.
        let bron = q.get('opnieuw') === '1' ? null : await haalBron(svc, sleutel);
        let zoekverslag: unknown = null;
        const elingsBron = async () => {
            if (!elings?.fotoUrl) return null;
            const url = `${elings.fotoUrl}${elings.fotoUrl.includes('?') ? '&' : '?'}width=1600`;
            const foto = Buffer.from(await (await fetch(url)).arrayBuffer());
            const ok = await fotoBruikbaar(foto, g);
            if (!ok.ok) return null;
            return { soort: 'elings' as const, pagina: `${ELINGS_WINKEL}/products/${elings.handle}`, fotoUrl: url, foto };
        };
        const opLijst = async (reden: string, geprobeerd: unknown) => {
            await svc.from('studio_fotos').insert({ sleutel, goed: false, pogingen: 0, status: 'op_lijst', kosten_eur: +kostenEur.toFixed(3), keuring: { fouten: [reden], geprobeerd } });
            return Response.json({ op_lijst: true, reden, geprobeerd, kosten_eur: kostenEur }, { status: 404 });
        };
        if (!bron && q.get('zoek') === '0') {
            const e = await elingsBron();
            if (!e) return opLijst('Elings-foto niet bruikbaar of niet gevonden', null);
            bron = { bron: await legVast(svc, { gezocht: g, soort: e.soort, foto: e.foto, pagina: e.pagina, fotoUrl: e.fotoUrl }), foto: e.foto };
        }
        if (!bron && process.env.SERPER_API_KEY) {
            // Zoals Mathijs het doet: Google Afbeeldingen, Claude kiest op het overzichtsblad.
            const voorbeeld = await elingsBron().catch(() => null);
            const z = await zoekViaBeelden({ ...g, stijl: elings?.stijl ?? null, volledigeNaam: elings ? naamUitHandle(elings.handle, g.brouwerij) : null, voorbeeld: voorbeeld?.foto ?? null });
            kostenEur += beeldKosten(z.tokens, z.zoekopdrachten);
            zoekverslag = { gekozen: z.keuze ? { url: z.keuze.fotoUrl, echte_foto: z.keuze.echteFoto, reden: z.keuze.reden } : null, geprobeerd: z.geprobeerd };
            if (z.blad) await svc.storage.from('brand-assets').upload(`studio/blad/${sleutel}-${Date.now()}.jpg`, z.blad, { contentType: 'image/jpeg' });
            const k = z.keuze ?? voorbeeld;
            if (!k) return opLijst('Geen bruikbare bronfoto gevonden', z.geprobeerd);
            bron = { bron: await legVast(svc, { gezocht: g, soort: k.soort, foto: k.foto, pagina: k.pagina, fotoUrl: k.fotoUrl, verslag: [zoekverslag] }), foto: k.foto };
        }
        if (!bron) {
            const z = await zoekBronfoto(g, {
                elings: async () => (elings?.fotoUrl ? { pagina: `${ELINGS_WINKEL}/products/${elings.handle}`, fotoUrl: `${elings.fotoUrl}${elings.fotoUrl.includes('?') ? '&' : '?'}width=1600` } : null),
            });
            kostenEur += zoekKosten(z.tokens, z.zoekopdrachten);
            zoekverslag = z.geprobeerd;
            if (!z.keuze) return opLijst('Geen bruikbare bronfoto gevonden', z.geprobeerd);
            const vast = await legVast(svc, { gezocht: g, soort: z.keuze.soort, foto: z.keuze.foto, pagina: z.keuze.pagina, fotoUrl: z.keuze.fotoUrl, clZichtbaar: z.keuze.clZichtbaar, verslag: z.geprobeerd });
            bron = { bron: vast, foto: z.keuze.foto };
        }

        // 2. De studio.
        const ruwPad = q.get('ruw');
        let bewaard: Buffer | null = null;
        if (ruwPad) {
            if (!/^studio\/ruw\/[a-z0-9_-]+\.jpg$/.test(ruwPad)) return Response.json({ error: 'ruw: alleen studio/ruw/<bestand>.jpg' }, { status: 400 });
            const { data: blob } = await svc.storage.from('brand-assets').download(ruwPad);
            if (!blob) return Response.json({ error: 'ruw beeld niet gevonden' }, { status: 404 });
            bewaard = Buffer.from(await blob.arrayBuffer());
        }
        const r = await maakStudiofoto(bron.foto, { verpakking, inhoudCl: cl }, {
            set, model, pogingen: bewaard ? 1 : pogingen,
            ...(droog ? { belichter: droogBelichter, oordeel: false } : bewaard ? { belichter: async () => bewaard! } : {}),
        });
        kostenEur += r.kosten.eur;
        const pad = `studio/bier/${sleutel}-${Date.now()}.jpg`;
        const { error: e } = await svc.storage.from('brand-assets').upload(pad, r.beste.jpg, { contentType: 'image/jpeg' });
        if (e) throw new Error(`opslaan mislukt: ${e.message}`);
        // Het ruwe beeld van Gemini bewaren: zo is de Rechtzetter later gratis bij te stellen.
        await Promise.all(r.pogingen.map((p, i) => (p.ruw && !droog && !bewaard
            ? svc.storage.from('brand-assets').upload(pad.replace('studio/bier/', 'studio/ruw/').replace('.jpg', `-${i + 1}.jpg`), p.ruw, { contentType: 'image/jpeg' })
            : Promise.resolve(null))));
        const { error: regelFout } = await svc.from('studio_fotos').insert({
            bron_id: bron.bron.id, sleutel, pad, goed: r.goed, pogingen: r.pogingen.length,
            keuring: { ...r.beste.keuring, droog, model: r.model, alle: r.pogingen.map((p) => p.keuring) }, kosten_eur: +kostenEur.toFixed(3),
            status: r.goed ? 'concept' : 'op_lijst',
        });
        /* Op het opdrachtenbord van de Studio: wie wat deed, en wat de Keurmeester vond. */
        const org = await kantoorOrg(svc).catch(() => null);
        if (org && !droog) {
            const boek = dbBoek(svc);
            const basis = { orgId: org, kamer: 'studio', onderwerp: `${brouwerij} · ${naam}` };
            const stap = async (wie: string, kostenCents = 0) => { const o = await boek.open({ ...basis, wie }); await o.klaar({ kostenCents }); };
            if (zoekverslag) await stap('fotozoeker');
            await stap('bronvastlegger');
            await stap('opzetter');
            await stap('belichter', Math.round(r.kosten.eur * 100));
            await stap('rechtzetter');
            const keur = await boek.open({ ...basis, wie: 'keurmeester' });
            if (r.goed) await keur.klaar({ uitkomst: { pogingen: r.pogingen.length } });
            else await keur.vast(r.beste.keuring.fouten.join(' · ') || 'afgekeurd', { uitkomst: { pogingen: r.pogingen.length } });
        }
        // Zonder tabel (migratie wacht op akkoord) staat de foto wel in de opslag.
        const opslag = regelFout ? (tabelOntbreekt(regelFout) ? 'alleen opslag (tabel ontbreekt)' : `regel niet opgeslagen: ${regelFout.message}`) : 'opgeslagen';
        const enc = (s: string) => encodeURIComponent(s);
        return new Response(new Uint8Array(r.beste.jpg), {
            headers: {
                'content-type': 'image/jpeg', 'cache-control': 'no-store',
                'x-keuring': r.goed ? 'goed' : 'afgekeurd',
                'x-fouten': enc(r.beste.keuring.fouten.join(' · ')),
                'x-metingen': enc(JSON.stringify(r.beste.keuring.metingen)),
                'x-oordeel': enc(JSON.stringify(r.beste.keuring.oordeel ?? null)),
                'x-pogingen': String(r.pogingen.length),
                'x-kosten-eur': kostenEur.toFixed(3),
                'x-bron': enc(`${bron.bron.bron_soort} · ${bron.bron.foto_url ?? bron.bron.foto_pad}${zoekverslag ? ' (nieuw)' : ''}`),
                'x-pad': pad,
                'x-model': r.model ?? 'geen',
                'x-zoekverslag': enc(JSON.stringify(zoekverslag ?? null).slice(0, 3000)),
                'x-opslag': enc(opslag),
            },
        });
    } catch (err) {
        return Response.json({ error: err instanceof Error ? err.message : String(err), kosten_eur: kostenEur }, { status: 422 });
    }
}


/**
 * POST /api/kantoor/studio?naam=Hero&brouwerij=Basqueland&cl=33&verpakking=blik  (body: Mathijs' eigen foto)
 * Legt zijn foto vast als bron (eigen_foto gaat altijd voor). Geen AI, geen kosten.
 * Eis: product recht van voren op een wit of lichtgrijs vel.
 */
export async function POST(req: NextRequest) {
    const sb = await createServerSupabase();
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return Response.json({ error: 'unauthorized' }, { status: 401 });
    if (!(await isKantoorLid(sb, user))) return Response.json({ error: 'forbidden' }, { status: 403 });
    const q = req.nextUrl.searchParams;
    const naam = q.get('naam')?.trim(), brouwerij = q.get('brouwerij')?.trim(), cl = Number(q.get('cl') ?? '');
    const verpakking = q.get('verpakking') as 'blik' | 'fles' | null;
    if (!naam || !brouwerij || !(cl > 0) || (verpakking !== 'blik' && verpakking !== 'fles')) return Response.json({ error: 'naam, brouwerij, cl en verpakking zijn nodig' }, { status: 400 });
    const g: Gezocht = { brouwerij, naam, inhoudCl: cl, verpakking };
    const foto = await sharp(Buffer.from(await req.arrayBuffer())).rotate().jpeg({ quality: 95 }).toBuffer();
    const ok = await fotoBruikbaar(foto, g);
    if (!ok.ok) return Response.json({ error: `foto niet bruikbaar: ${ok.reden}` }, { status: 422 });
    const bron = await legVast(createServiceSupabase(), { gezocht: g, soort: 'eigen_foto', foto });
    return Response.json({ sleutel: bron.sleutel, pad: bron.foto_pad });
}
