/**
 * Tests voor de Toonbank-API v1, contract 1.4: POST pakketten, POST bestellingen, POST
 * bestellingen/{order_id}/verlengen en …/annuleren, en het veld bestelling in GET afhaallijst.
 * De geheugen-opslag zegt wat de databasefuncties antwoorden (de echte worden getest in
 * supabase/tests/toonbank_bestellingen.sql); hier gaat het om de route: sleutel en medewerker,
 * de vorm van het contract, de versies die de tablet terugkrijgt en wat er naar de database gaat.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import {
    AfhaallijstAntwoord, BestellingAntwoord, BestellingWijzigAntwoord, FoutAntwoord, PakketAntwoord,
} from '@/lib/toonbank/contract';
import { maakToonbankGeheugenStore, STANDAARD_STAND, type ToonbankGeheugenStore } from '@/lib/toonbank/geheugenStore';
import { genereerSessieToken, genereerSleutel } from '@/lib/toonbank/sleutel';
import type { CatalogusArtikelRuw } from '@/lib/toonbank/store';

const houder = vi.hoisted(() => ({ store: null as unknown }));
vi.mock('@/lib/toonbank/supabaseStore', () => ({ maakToonbankSupabaseStore: () => houder.store }));

import { GET as afhaallijstGET } from './afhaallijst/route';
import { POST as pakketPOST } from './pakketten/route';
import { POST as bestellingPOST } from './bestellingen/route';
import { POST as verlengPOST } from './bestellingen/[order_id]/verlengen/route';
import { POST as annuleerPOST } from './bestellingen/[order_id]/annuleren/route';

const ORG = '00000000-0000-4000-8000-0000000000aa';
const T1 = '00000000-0000-4000-8000-000000000001';
const JAN = '10000000-0000-4000-8000-000000000001';
const sleutel = genereerSleutel();
const sessie = genereerSessieToken();
const GID = '0d4f8b2c-9e17-4a35-b6c8-1f3a5c7e9d24';
const GOED = 'b7e1f3a9-6c25-4d80-9e14-a3c5d7e9f102';
const BIER = '3f2b9d5e-71c4-4b0a-9a64-0d1e2f7a8b11';
const WORST = '9a1c6e42-5d83-4f27-b0c9-6e4a1d2c7f35';
const PAKKET = 'e6a2c4b8-1f37-4d59-8b0a-7c9e1d3f5a46';
const P_BIER = '8e8f4864-9729-43e2-830e-98bd8eb188b4';
const P_WORST = '7d2e4f60-8a1c-4b3d-9e5f-0a2c4e6f8b13';

const pakketRuw: CatalogusArtikelRuw = {
    artikel_id: PAKKET, naam: 'Bierpakket Drenthe', prijs_cents: 2750, btw_pct: 21,
    btw_verdeling: [{ pct: 21, gewicht: 1210 }, { pct: 9, gewicht: 1655 }], alcohol: true, groep: null, volgorde: 0, favoriet: false,
    foto: null, foto_url_ruw: null, actief: true, kanalen: ['toonbank'],
    onderdelen: [{ product_id: P_BIER, hoeveelheid: 2, eenheid: 'stuk' }, { product_id: P_WORST, hoeveelheid: 1, eenheid: 'stuk' }],
};

let store: ToonbankGeheugenStore;
let ip = 0;

beforeEach(() => {
    store = maakToonbankGeheugenStore({
        apparaten: [{
            id: T1, organization_id: ORG, naam: 'Toonbank winkel', code: 'T1', locatie: 'winkel', ingetrokken_at: null,
            hoogste_volgnummer_gemeld: 0, bevestigd_tot_volgnummer: 0, sleutel_hash: sleutel.hash, sleutel_prefix: sleutel.prefix,
            koppelcode_hash: null, koppelcode_geldig_tot: null, koppelpogingen: 0,
        }],
        medewerkers: [{ id: JAN, organization_id: ORG, naam: 'Jan', actief: true, toonbank_rol: 'medewerker', kds_pin_hash: null, kds_pin_lockout_until: null }],
        sessies: [{
            id: '20000000-0000-4000-8000-000000000001', organization_id: ORG, apparaat_id: T1, medewerker_id: JAN, rol: 'medewerker', doel: 'dienst',
            geldig_tot: new Date(Date.now() + 3_600_000).toISOString(), beeindigd_at: null, token_hash: sessie.hash, aangemaakt_at: new Date().toISOString(),
        }],
        stand: { [ORG]: { ...STANDAARD_STAND, voorraad_versie: 1190, catalogus_versie: 413 } },
        catalogus: { [ORG]: { versie: 413, volledig: true, artikelen: [pakketRuw], producten: [], codes: [], groepen: [] } },
    });
    houder.store = store;
});

function verzoek(pad: string, o: { body?: unknown; medewerker?: string | null; contract?: string } = {}): NextRequest {
    const headers = new Headers({
        'content-type': 'application/json', 'x-forwarded-for': `10.3.0.${++ip % 250}`,
        'x-toonbank-contract': o.contract ?? '1.4.0', 'x-toonbank-sleutel': sleutel.sleutel, 'x-toonbank-app': '0.4.0',
    });
    if (o.medewerker !== null) headers.set('x-toonbank-medewerker', o.medewerker ?? sessie.token);
    return new NextRequest(`http://localhost:3000/api/toonbank/v1/${pad}`, {
        method: o.body !== undefined ? 'POST' : 'GET', headers, body: o.body !== undefined ? JSON.stringify(o.body) : undefined,
    });
}
const geen = { params: Promise.resolve({}) };
const order = (order_id: string) => ({ params: Promise.resolve({ order_id }) });

async function fout(res: Response, status: number, code: string) {
    expect(res.status).toBe(status);
    expect(FoutAntwoord.parse(await res.json()).fout.code).toBe(code);
}

const pakketBody = {
    gebeurtenis_id: '5B0C7A1E-3D24-4E6F-8A91-C2D4E6F80A13', moment: '2027-03-05T11:05:00+01:00', goedkeuring_id: GOED.toUpperCase(),
    naam: ' Bierpakket Drenthe ', prijs_cents: 2750, inhoud: [{ artikel_id: BIER, aantal: 2 }, { artikel_id: WORST, aantal: 1 }],
};

describe('POST pakketten', () => {
    it('zonder ingelogde medewerker: 403 en niets naar de database', async () => {
        await fout(await pakketPOST(verzoek('pakketten', { body: pakketBody, medewerker: null }), geen), 403, 'medewerker_sessie_verlopen');
        expect(store.g.pakketVragen).toHaveLength(0);
    });

    it('aangemaakt: het artikel zoals in de catalogus, met de catalogusversie van daarna', async () => {
        store.g.pakketResultaat = () => ({ uitkomst: 'aangemaakt', artikel_id: PAKKET });
        const res = await pakketPOST(verzoek('pakketten', { body: pakketBody }), geen);
        expect(res.status).toBe(200);
        const b = PakketAntwoord.parse(await res.json());
        if (b.uitkomst !== 'aangemaakt') throw new Error('verwacht aangemaakt');
        expect(b.catalogus_versie).toBe(413);
        expect(b.artikel).toMatchObject({ artikel_id: PAKKET, prijs_cents: 2750, btw_pct: 21, alcohol: true, kanalen: ['toonbank'] });
        expect(b.artikel.btw_verdeling).toEqual([{ pct: 21, gewicht: 1210 }, { pct: 9, gewicht: 1655 }]);
        /* Naar de database: kleine letters, naam zonder spaties, deze tablet. */
        expect(store.g.pakketVragen).toEqual([expect.objectContaining({
            orgId: ORG, apparaatId: T1, gebeurtenisId: pakketBody.gebeurtenis_id.toLowerCase(), goedkeuringId: GOED,
            naam: 'Bierpakket Drenthe', prijsCents: 2750, inhoud: pakketBody.inhoud,
        })]);
    });

    it('goedkeuring onjuist of verlopen: 403 eigenaarcode_onjuist', async () => {
        store.g.pakketResultaat = () => ({ uitkomst: 'goedkeuring_onjuist' });
        await fout(await pakketPOST(verzoek('pakketten', { body: pakketBody }), geen), 403, 'eigenaarcode_onjuist');
    });

    it('ongeldig: 200 met de reden van de database', async () => {
        store.g.pakketResultaat = () => ({ uitkomst: 'ongeldig', reden: 'Een pakket kan niet in een pakket.' });
        const b = PakketAntwoord.parse(await (await pakketPOST(verzoek('pakketten', { body: pakketBody }), geen)).json());
        expect(b).toEqual({ uitkomst: 'ongeldig', reden: 'Een pakket kan niet in een pakket.' });
    });

    it('een artikel dat niet in de catalogus staat geeft ongeldig, nooit een half artikel', async () => {
        store.g.pakketResultaat = () => ({ uitkomst: 'aangemaakt', artikel_id: '00000000-0000-4000-8000-00000000dead' });
        const b = PakketAntwoord.parse(await (await pakketPOST(verzoek('pakketten', { body: pakketBody }), geen)).json());
        expect(b.uitkomst).toBe('ongeldig');
    });

    it('naam te lang, prijs 0 of lege inhoud: 400 en niets naar de database', async () => {
        for (const fout_ of [{ naam: 'x'.repeat(41) }, { prijs_cents: 0 }, { prijs_cents: 100_000 }, { inhoud: [] }, { goedkeuring_id: 'geen-uuid' }]) {
            await fout(await pakketPOST(verzoek('pakketten', { body: { ...pakketBody, ...fout_ } }), geen), 400, 'ongeldig_verzoek');
        }
        expect(store.g.pakketVragen).toHaveLength(0);
    });
});

const bestellingBody = {
    gebeurtenis_id: GID, moment: '2027-03-04T14:20:00+01:00', naam: 'Jansen', ophaaldag: '2027-03-05',
    regels: [
        { soort: 'artikel', artikel_id: PAKKET, aantal: 1 },
        { soort: 'pakket', naam: 'Kadopakket', prijs_cents: 2750, inhoud: [{ artikel_id: BIER, aantal: 2 }, { artikel_id: WORST, aantal: 1 }] },
    ],
};

describe('POST bestellingen', () => {
    it('aangemaakt: order, nummer en de voorraadversie van daarna; met de ingelogde medewerker', async () => {
        store.g.bestellingResultaat = () => ({ uitkomst: 'aangemaakt', order_id: 1051, nummer: 'HB-2027-1051' });
        const res = await bestellingPOST(verzoek('bestellingen', { body: bestellingBody }), geen);
        expect(res.status).toBe(200);
        expect(BestellingAntwoord.parse(await res.json())).toEqual({ uitkomst: 'aangemaakt', order_id: 1051, nummer: 'HB-2027-1051', voorraad_versie: 1190 });
        expect(store.g.bestellingVragen).toEqual([expect.objectContaining({
            orgId: ORG, gebeurtenisId: GID, medewerkerId: JAN, naam: 'Jansen', ophaaldag: '2027-03-05', regels: bestellingBody.regels,
        })]);
    });

    it('te weinig vrij: 200 met de tekorten per product', async () => {
        store.g.bestellingResultaat = () => ({ uitkomst: 'te_weinig_vrij', tekorten: [{ product_id: P_BIER, naam: 'Naober 33 cl', vrij: 3, nodig: 4 }] });
        const b = BestellingAntwoord.parse(await (await bestellingPOST(verzoek('bestellingen', { body: bestellingBody }), geen)).json());
        expect(b).toEqual({ uitkomst: 'te_weinig_vrij', tekorten: [{ product_id: P_BIER, naam: 'Naober 33 cl', vrij: 3, nodig: 4 }] });
    });

    it('ongeldig: 200 met de reden', async () => {
        store.g.bestellingResultaat = () => ({ uitkomst: 'ongeldig', reden: 'De ophaaldag is vandaag of later.' });
        const b = BestellingAntwoord.parse(await (await bestellingPOST(verzoek('bestellingen', { body: bestellingBody }), geen)).json());
        expect(b).toEqual({ uitkomst: 'ongeldig', reden: 'De ophaaldag is vandaag of later.' });
    });

    it('geen regels, een onbekende soort of zonder medewerker: niets naar de database', async () => {
        await fout(await bestellingPOST(verzoek('bestellingen', { body: { ...bestellingBody, regels: [] } }), geen), 400, 'ongeldig_verzoek');
        await fout(await bestellingPOST(verzoek('bestellingen', { body: { ...bestellingBody, regels: [{ soort: 'korting', bedrag_cents: 100 }] } }), geen), 400, 'ongeldig_verzoek');
        await fout(await bestellingPOST(verzoek('bestellingen', { body: { ...bestellingBody, naam: '' } }), geen), 400, 'ongeldig_verzoek');
        await fout(await bestellingPOST(verzoek('bestellingen', { body: bestellingBody, medewerker: null }), geen), 403, 'medewerker_sessie_verlopen');
        expect(store.g.bestellingVragen).toHaveLength(0);
    });
});

describe('POST bestellingen/{order_id}/verlengen en annuleren', () => {
    const verleng = { gebeurtenis_id: GID, moment: '2027-03-04T14:20:00+01:00', ophaaldag: '2099-03-07' };
    const annuleer = { gebeurtenis_id: GID, moment: '2027-03-04T14:20:00+01:00' };

    it('verlengd, met de nieuwe ophaaldag naar de database en de voorraadversie terug', async () => {
        store.g.bestellingWijzigResultaat = () => ({ uitkomst: 'verlengd' });
        const b = BestellingWijzigAntwoord.parse(await (await verlengPOST(verzoek('bestellingen/1051/verlengen', { body: verleng }), order('1051'))).json());
        expect(b).toEqual({ uitkomst: 'verlengd', voorraad_versie: 1190 });
        expect(store.g.bestellingWijzigVragen).toEqual([{ orgId: ORG, orderId: 1051, actie: 'verlengen', ophaaldag: '2099-03-07' }]);
    });

    it('een ophaaldag in het verleden: 400 en niets gewijzigd', async () => {
        await fout(await verlengPOST(verzoek('bestellingen/1051/verlengen', { body: { ...verleng, ophaaldag: '2020-01-01' } }), order('1051')), 400, 'ongeldig_verzoek');
        expect(store.g.bestellingWijzigVragen).toHaveLength(0);
    });

    it('annuleren: geannuleerd; al opgehaald blijft staan', async () => {
        store.g.bestellingWijzigResultaat = () => ({ uitkomst: 'geannuleerd' });
        expect(BestellingWijzigAntwoord.parse(await (await annuleerPOST(verzoek('bestellingen/1051/annuleren', { body: annuleer }), order('1051'))).json()))
            .toEqual({ uitkomst: 'geannuleerd', voorraad_versie: 1190 });
        store.g.bestellingWijzigResultaat = () => ({ uitkomst: 'al_opgehaald' });
        expect(BestellingWijzigAntwoord.parse(await (await annuleerPOST(verzoek('bestellingen/1051/annuleren', { body: annuleer }), order('1051'))).json()).uitkomst)
            .toBe('al_opgehaald');
        expect(store.g.bestellingWijzigVragen.map((v) => [v.orderId, v.actie, v.ophaaldag])).toEqual([[1051, 'annuleren', null], [1051, 'annuleren', null]]);
    });

    it('een order-ID dat geen getal is: onbekend, zonder de database', async () => {
        const b = BestellingWijzigAntwoord.parse(await (await annuleerPOST(verzoek('bestellingen/abc/annuleren', { body: annuleer }), order('abc'))).json());
        expect(b).toEqual({ uitkomst: 'onbekend', voorraad_versie: 1190 });
        expect(store.g.bestellingWijzigVragen).toHaveLength(0);
    });
});

describe('GET afhaallijst met bestellingen', () => {
    const voorbeeld = JSON.parse(readFileSync(path.join(__dirname, '../../../../lib/toonbank/contract/voorbeelden/afhaallijst-bestelling.json'), 'utf8')) as {
        versie: number; datum: string; orders: Record<string, unknown>[];
    };
    const webshop = { ...voorbeeld.orders[0], order_id: 1040, nummer: 'HB-2027-1040', naam: 'Pietersen', status: 'betaald', bestelling: undefined };

    beforeEach(() => {
        store.g.afhaallijst = { [ORG]: { [voorbeeld.datum]: { ...voorbeeld, orders: [webshop, ...voorbeeld.orders] } } };
    });

    it('contract 1.4.0: de bestelling met regels, onderdelen en statiegeld', async () => {
        const b = AfhaallijstAntwoord.parse(await (await afhaallijstGET(verzoek(`afhaallijst?datum=${voorbeeld.datum}`), geen)).json());
        expect(b.orders.map((o) => o.order_id)).toEqual([1040, 1051]);
        expect(b.orders[0]).not.toHaveProperty('bestelling');
        expect(b.orders[1]!.bestelling).toEqual(voorbeeld.orders[0]!.bestelling);
    });

    it('een oudere tablet (1.3.0) ziet geen bestellingen en geen veld bestelling', async () => {
        const b = AfhaallijstAntwoord.parse(await (await afhaallijstGET(verzoek(`afhaallijst?datum=${voorbeeld.datum}`, { contract: '1.3.0' }), geen)).json());
        expect(b.orders.map((o) => o.order_id)).toEqual([1040]);
        expect(JSON.stringify(b)).not.toContain('bestelling');
    });
});
