/**
 * Tests voor POST meetregels (stap K1): de schakelaar, de sleutel, idempotent, en geen code of naam
 * die er niet in hoort.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { FoutAntwoord, MeetregelsAntwoord, StatusAntwoord, type MeetregelsVerzoek } from '@/lib/toonbank/contract';
import { maakToonbankGeheugenStore, STANDAARD_STAND, type ToonbankGeheugenStore } from '@/lib/toonbank/geheugenStore';
import { genereerSleutel } from '@/lib/toonbank/sleutel';

const houder = vi.hoisted(() => ({ store: null as unknown }));
vi.mock('@/lib/toonbank/supabaseStore', () => ({ maakToonbankSupabaseStore: () => houder.store }));

import { POST } from './meetregels/route';
import { GET as statusGET } from './status/route';

const ORG = '00000000-0000-4000-8000-0000000000aa';
const T1 = '00000000-0000-4000-8000-000000000001';
const sleutel = genereerSleutel();
const VOORBEELD = JSON.parse(readFileSync(path.join(process.cwd(), 'src/lib/toonbank/contract/voorbeelden/meetregels.json'), 'utf8')) as MeetregelsVerzoek;

let store: ToonbankGeheugenStore;
let ip = 0;
beforeEach(() => {
    store = maakToonbankGeheugenStore({
        apparaten: [{
            id: T1, organization_id: ORG, naam: 'Toonbank winkel', code: 'T1', locatie: 'winkel', ingetrokken_at: null,
            hoogste_volgnummer_gemeld: 0, bevestigd_tot_volgnummer: 0, sleutel_hash: sleutel.hash, sleutel_prefix: sleutel.prefix,
            koppelcode_hash: null, koppelcode_geldig_tot: null, koppelpogingen: 0,
        }],
        stand: { [ORG]: STANDAARD_STAND },
        metenAan: { [ORG]: true },
    });
    houder.store = store;
});

const geen = { params: Promise.resolve({}) };
function verzoek(pad: string, body?: unknown, metSleutel = true): NextRequest {
    const headers = new Headers({ 'content-type': 'application/json', 'x-forwarded-for': `10.7.0.${++ip % 250}`, 'x-toonbank-contract': '1.4.0', 'x-toonbank-app': '0.1.0+test' });
    if (metSleutel) headers.set('x-toonbank-sleutel', sleutel.sleutel);
    return new NextRequest(`http://localhost:3000/api/toonbank/v1/${pad}`, { method: body === undefined ? 'GET' : 'POST', headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}
const stuur = async (body: unknown) => MeetregelsAntwoord.parse(await (await POST(verzoek('meetregels', body), geen)).json());

describe('POST meetregels', () => {
    it('bewaart de regels bij het apparaat van de sleutel; nog eens sturen telt niet dubbel', async () => {
        const n = VOORBEELD.regels.length;
        expect(await stuur(VOORBEELD)).toEqual({ aan: true, bewaard: n });
        expect(await stuur(VOORBEELD)).toEqual({ aan: true, bewaard: 0 });
        expect(store.g.meetregels).toHaveLength(n);
        expect(store.g.meetregels.every((r) => r.organization_id === ORG && r.apparaat_id === T1)).toBe(true);
    });

    it('meten uit: niets bewaard en aan is onwaar, dan wist de tablet de rest', async () => {
        store.g.metenAan = {};
        expect(await stuur(VOORBEELD)).toEqual({ aan: false, bewaard: 0 });
        expect(store.g.meetregels).toHaveLength(0);
    });

    it('GET status zegt meten_aan alleen als het aan staat', async () => {
        const inst = async () => StatusAntwoord.parse(await (await statusGET(verzoek('status'), geen)).json()).instellingen;
        expect((await inst()).meten_aan).toBe(true);
        store.g.metenAan = {};
        expect((await inst()).meten_aan).toBeUndefined();
    });

    it('zonder sleutel, te veel regels, of een code die geen streepjescode is: geweigerd', async () => {
        expect((await POST(verzoek('meetregels', VOORBEELD, false), geen)).status).toBe(401);
        const scan = VOORBEELD.regels[0]!;
        const fout = async (regels: unknown[]) => {
            const res = await POST(verzoek('meetregels', { regels }), geen);
            expect(res.status).toBe(400);
            expect(FoutAntwoord.parse(await res.json()).fout.code).toBe('ongeldig_verzoek');
        };
        await fout([]);
        await fout(Array.from({ length: 101 }, () => scan));
        await fout([{ ...scan, gegevens: { ...scan.gegevens, code: 'https://voorbeeld.test/g/8103' } }]);
        expect(store.g.meetregels).toHaveLength(0);
    });

    it('een cadeauboncode, dooscode, adres of telefoonnummer wordt leeggemaakt; de regels komen wel binnen', async () => {
        const [scan, zoek, open] = ['scan', 'zoek', 'open_ingave'].map((s) => VOORBEELD.regels.find((r) => r.soort === s)!);
        const fout = ['HB-7K3M-Q9XP', 'HB-CB-1001', '7K3M-Q9XP', 'D-1038-1', '1234', '0612345678', '0031612345678', 'iemand@voorbeeld.test'];
        const id = (n: number) => `5c0000${10 + n}-1a2b-4c3d-8e4f-5a6b7c8d9e0f`;
        const regels = [
            ...fout.map((woord, n) => ({ ...zoek, meet_id: id(n), gegevens: { ...zoek!.gegevens, woord } })),
            { ...scan, meet_id: id(20), gegevens: { ...scan!.gegevens, code: '0031612345678' } },
            { ...open, meet_id: id(21), gegevens: { ...open!.gegevens, ervoor: fout.map((wat) => ({ soort: 'zoek', seconden_ervoor: 5, uitslag: 'geen_treffer', wat })) } },
            { ...zoek, meet_id: id(22) },
        ];
        expect(await stuur({ regels })).toEqual({ aan: true, bewaard: regels.length });
        const opslag = JSON.stringify(store.g.meetregels).toLowerCase();
        for (const w of fout) expect(opslag).not.toContain(`"${w.toLowerCase()}"`);
        expect(opslag).toContain('"jonker"');
    });

    it('een onbekend veld (een naam) komt nooit in de opslag', async () => {
        const scan = VOORBEELD.regels[0]!;
        await stuur({ regels: [{ ...scan, medewerker: 'Iemand', gegevens: { ...scan.gegevens, klant: 'Iemand' } }] });
        expect(JSON.stringify(store.g.meetregels)).not.toContain('Iemand');
    });
});
