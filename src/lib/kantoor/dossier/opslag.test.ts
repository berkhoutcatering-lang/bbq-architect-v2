import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { bundel, dagstart, stelLijstSamen } from './besluit';
import { allesZoalsGetoond, bewaarPost, herstelBesluit, keurGoed, kiesBesluit, leesBesluiten, leesUitvoerbaar, maakTaken, plaatsPost, vraagBesluit, voerBesluit, wijzigBesluit, zetTaak } from './opslag';
import { RECEPT_INKOOPFACTUUR, type Bericht } from './post';
import { OVERGANGEN, Register, verouder } from './register';

const sql = readFileSync(join(process.cwd(), 'supabase/migrations/20261231090000_kantoor_opslag.sql'), 'utf8');

/** De functies zoals de migratie ze maakt: naam → parameters, met of ze verplicht zijn. */
const later = readFileSync(join(process.cwd(), 'supabase/migrations/20270103100000_kantoor_terugdraaien.sql'), 'utf8');
const functies = new Map([...`${sql}\n${later}`.matchAll(/CREATE OR REPLACE FUNCTION public\.(\w+)\(([\s\S]*?)\)\s*RETURNS/g)]
    .map((m) => [m[1], m[2].split(',').map((p) => p.trim()).filter(Boolean).map((p) => ({ naam: p.split(/\s+/)[0], verplicht: !/DEFAULT/i.test(p) }))]));

type Antwoord = { data?: unknown; error?: { code?: string; message: string } | null };
/** Namaak-database: weigert elke aanroep die de echte functie niet zou herkennen. */
function namaak(antwoord: (f: string, a: Record<string, unknown>) => Antwoord | void, tabellen: Record<string, unknown[]> = {}) {
    const aanroepen: { f: string; a: Record<string, unknown> }[] = [];
    const sb = {
        rpc: async (f: string, a: Record<string, unknown>) => {
            const p = functies.get(f);
            if (!p) throw new Error(`functie ${f} bestaat niet`);
            for (const k of Object.keys(a)) if (!p.some((x) => x.naam === k)) throw new Error(`${f} kent ${k} niet`);
            for (const x of p) if (x.verplicht && !(x.naam in a)) throw new Error(`${f} mist ${x.naam}`);
            aanroepen.push({ f, a });
            return { data: null, error: null, ...antwoord(f, a) };
        },
        from: (t: string) => {
            const q: Record<string, unknown> = {};
            for (const m of ['select', 'eq', 'in', 'not', 'order', 'limit']) q[m] = (...a: unknown[]) => { aanroepen.push({ f: `${t}.${m}`, a: { a } }); return q; };
            q.then = (ok: (r: unknown) => unknown) => ok(tabellen[t] ? { data: tabellen[t], error: null } : { data: null, error: { message: 'weg' } });
            return q;
        },
    };
    return { sb: sb as unknown as SupabaseClient, aanroepen };
}

const mail: Bericht = {
    berichtId: 'm1', kanaal: 'mail', afzender: 'factuur@brouwerij.test', onderwerp: 'Factuur', aankomst: '2026-12-22T08:00:00Z',
    bijlagen: [
        { naam: 'f.pdf', mime: 'application/pdf', grootte: 90000, hash: 'h1' },
        { naam: 'logo.png', mime: 'image/png', grootte: 900, hash: 'h2' },
        { naam: 'f.xml', mime: 'text/xml', grootte: 4000, hash: 'h3', leesbaar: false },
    ],
};

it('de overgangen in de database zijn precies die van het register', () => {
    const lijst = /kantoor_overgang_mag[\s\S]*?\(VALUES([\s\S]*?)\) AS o/.exec(sql)![1];
    const db = [...lijst.matchAll(/\('(\w+)', '(\w+)', '(\w+)'\)/g)].map((m) => m.slice(1, 4).join('>')).sort();
    expect(db).toEqual(OVERGANGEN.flatMap((o) => o.wie.map((w) => `${o.van}>${o.naar}>${w}`)).sort());
});

it('wat misschien al uitgevoerd is, veroudert niet maar krijgt een correctie', () => {
    const reg = new Register();
    const { taak } = reg.bied({ orgId: 'o', dossierId: 'd', object: 'x', taakId: 'ONTV-07', versie: 1, team: 'T04', voorgangers: [] });
    taak.status = 'uitvoering_onzeker';
    expect(verouder(reg, 'd', () => true)).toEqual({ verouderd: [], correctie: [taak.sleutel] });
    expect(taak.status).toBe('uitvoering_onzeker');
});

describe('post', () => {
    it('bewaart elke bijlage, slaat een logo over en meldt wat niet opent', async () => {
        const { sb, aanroepen } = namaak((_f, a) => ({ data: { id: `p-${a.p_hash}`, nieuw: a.p_hash === 'h1', leesbaar: a.p_hash === 'h1' } }));
        const uit = await bewaarPost(sb, 'org', mail, (b) => `opslag/${b.hash}`);
        expect(uit).toEqual([
            { id: 'p-h1', nieuw: true, naam: 'f.pdf', leesbaar: true },
            { id: 'p-h3', nieuw: false, naam: 'f.xml', leesbaar: false },
        ]);
        expect(aanroepen.map((x) => [x.a.p_soort, x.a.p_leesbaar, x.a.p_vindplaats])).toEqual([['pdf', true, 'opslag/h1'], ['ubl', false, 'opslag/h3']]);
    });
    it('stuurt nooit het onderwerp of de inhoud mee', async () => {
        const { sb, aanroepen } = namaak(() => ({ data: { id: 'x', nieuw: true } }));
        await bewaarPost(sb, 'org', { ...mail, onderwerp: 'geheim onderwerp' }, () => null);
        expect(JSON.stringify(aanroepen)).not.toContain('geheim onderwerp');
    });
    it('plaatst met het recept van de leveringsketen', async () => {
        const { sb, aanroepen } = namaak(() => ({ data: { dossier_id: 'd1', nieuw: true, status: 'open', taken: 16, vraag: null } }));
        expect(await plaatsPost(sb, 'org', 'p1', { leverancierId: 7, factuurnummer: 'F 1' })).toEqual({ dossierId: 'd1', nieuw: true, status: 'open', taken: 16, vraag: null });
        const taken = aanroepen[0].a.p_taken as { taak_id: string; team: string; voorgangers: string[] }[];
        expect(taken.map((t) => [t.taak_id, t.team, t.voorgangers])).toEqual(RECEPT_INKOOPFACTUUR.map((r) => [r.taakId, r.team, r.voorgangers]));
    });
    it('geeft een pakbon niet de taken van een factuur', async () => {
        const { sb, aanroepen } = namaak(() => ({ data: { dossier_id: 'd', nieuw: true, status: 'voorlopig', taken: 0 } }));
        await plaatsPost(sb, 'org', 'p1', { leverancierId: 7, factuurnummer: null }, 'pakbon');
        expect(aanroepen[0].a).toMatchObject({ p_dossiersoort: 'pakbon', p_taken: [] });
    });
    it('een bekend stuk houdt de status die bewaard is', async () => {
        const { sb } = namaak(() => ({ data: { id: 'p', nieuw: false, leesbaar: false } }));
        expect((await bewaarPost(sb, 'org', mail, () => null))[0]).toMatchObject({ naam: 'f.pdf', leesbaar: false });
    });
    it('plaatst een ander hetzelfde stuk net tegelijk, dan nog precies één poging', async () => {
        let n = 0;
        const { sb } = namaak(() => (++n === 1 ? { error: { code: '23505', message: 'dubbel' } } : { data: { dossier_id: 'd1', nieuw: false, status: 'open', taken: 0 } }));
        expect(await plaatsPost(sb, 'org', 'p1', { leverancierId: 7, factuurnummer: 'F1' })).toMatchObject({ dossierId: 'd1', nieuw: false });
        let m = 0;
        const { sb: vast } = namaak(() => { m++; return { error: { code: '23505', message: 'dubbel' } }; });
        await expect(plaatsPost(vast, 'org', 'p1', { leverancierId: 7, factuurnummer: 'F1' })).rejects.toMatchObject({ code: '23505' });
        expect(m).toBe(2);
    });
    it('een databasefout is nooit stil', async () => {
        const { sb } = namaak(() => ({ error: { code: 'WV040', message: 'niet te openen' } }));
        await expect(plaatsPost(sb, 'org', 'p1', { leverancierId: 7, factuurnummer: 'F1' })).rejects.toMatchObject({ code: 'WV040' });
        await expect(maakTaken(sb, 'org', 'd1')).rejects.toMatchObject({ code: 'WV040' });
        await expect(leesBesluiten(sb, 'org')).rejects.toThrow('weg');
    });
});

describe('taken', () => {
    it('zet een stap met wat hij zag', async () => {
        const { sb, aanroepen } = namaak(() => ({ data: 'controle_nodig' }));
        expect(await zetTaak(sb, 'org', 't1', 'bezig', 'controle_nodig', 'rol', { uitkomst: { regels: 3 } })).toBe('controle_nodig');
        expect(aanroepen[0].a).toMatchObject({ p_opdracht: 't1', p_van: 'bezig', p_naar: 'controle_nodig', p_wie: 'rol', p_uitkomst: { regels: 3 } });
    });
    it('de database kiest wat kan starten', async () => {
        const { sb, aanroepen } = namaak(() => ({ data: [{ id: '1' }] }));
        expect(await leesUitvoerbaar(sb, 'org', ['LEES-02'])).toEqual([{ id: '1' }]);
        expect(aanroepen).toEqual([{ f: 'kantoor_taken_startbaar', a: { p_org: 'org', p_taken: ['LEES-02'] } }]);
    });
});

const besluitRij = (id: string, over: Record<string, unknown> = {}, taak: Record<string, unknown> = {}) => ({
    id, versie: 1, actie: 'boek', bestemming: 'voorraad', vraag: 'Boek 24?', waarschuwing: null, urgentie: 'vandaag', uiterlijk: null, reden: null, gekozen: null,
    taak: { id: `t-${id}`, dossier_id: 'd1', kamer: 'T04', taak_id: 'ONTV-07', taakstatus: 'akkoord_nodig', bewijs: null, ...taak }, ...over,
});

describe('besluiten', () => {
    it('leest de ene lijst; de status komt van de taak', async () => {
        const { sb, aanroepen } = namaak(() => {}, { kantoor_keuzes: [
            besluitRij('1'), besluitRij('2', { gekozen: 'A' }, { taakstatus: 'goedgekeurd' }), besluitRij('3', { gekozen: 'A' }, { taakstatus: 'uitvoering_onzeker' }),
            besluitRij('4', { waarschuwing: 'let op' }, { dossier_id: 'd2' }), besluitRij('5', {}, { taakstatus: 'bevestigd' }), besluitRij('6', {}, { taakstatus: 'verouderd' }),
        ] });
        const b = await leesBesluiten(sb, 'org');
        expect(b.map((x) => x.status)).toEqual(['open', 'akkoord', 'onzeker', 'open', 'dicht', 'verouderd']);
        expect([b[0].akkoordVersie, b[1].akkoordVersie]).toEqual([null, 1]);
        expect(b[0]).toMatchObject({ dossierId: 'd1', voorstel: 'Boek 24?', gemaaktDoor: { team: 'T04', taakId: 'ONTV-07' } });
        expect(dagstart(bundel(b), []).tekst).toBe('2 dossiers wachten op jou.');
        expect(stelLijstSamen(bundel(b)[1])).toEqual([]);
        expect(aanroepen).toContainEqual({ f: 'kantoor_keuzes.eq', a: { a: ['organization_id', 'org'] } });
    });
    it('van een taak telt alleen het nieuwste voorstel; het oude is verouderd', async () => {
        const { sb } = namaak(() => {}, { kantoor_keuzes: [besluitRij('oud', { gekozen: 'B', reden: 'x' }, { id: 't' }), besluitRij('nieuw', { versie: 2 }, { id: 't' })] });
        expect((await leesBesluiten(sb, 'org')).map((b) => [b.id, b.status])).toEqual([['oud', 'verouderd'], ['nieuw', 'open']]);
    });
    it('vraagt en wijzigt met het precieze voorstel', async () => {
        const { sb, aanroepen } = namaak((f) => ({ data: f === 'kantoor_besluit_vraag' ? 'b1' : { opdracht_id: 't2', besluit_id: 'b2' } }));
        expect(await vraagBesluit(sb, 'org', 't1', { actie: 'boek', bestemming: 'voorraad', vraag: 'Boek?', voorstel: { aantal: 24 }, waarschuwing: null, urgentie: 'vandaag' })).toBe('b1');
        expect(await wijzigBesluit(sb, 'org', 't1', { vraag: 'Boek 20?', voorstel: { aantal: 20 }, waarschuwing: 'te weinig' })).toEqual({ opdrachtId: 't2', besluitId: 'b2' });
        expect(aanroepen.map((x) => x.a.p_voorstel)).toEqual([{ aantal: 24 }, { aantal: 20 }]);
    });
    it('een tik die niet telt zegt waarom', async () => {
        const { sb } = namaak(() => ({ data: { ok: false, reden: 'veranderd' } }));
        expect(await kiesBesluit(sb, 'org', 'b1', 1, 'goedkeuren')).toEqual({ ok: false, reden: 'veranderd' });
    });
    it('alles zoals getoond: elk besluit een eigen akkoord, dubbel maar één keer, de rest gaat door', async () => {
        const { sb, aanroepen } = namaak((_f, a) => ({ data: a.p_besluit === 'b2' ? { ok: false, reden: 'veranderd' } : { ok: true, uitgevoerd: a.p_besluit === 'b3', invoer_id: 'i3' } }));
        const uit = await allesZoalsGetoond(sb, 'org', [{ besluitId: 'b1', versie: 1 }, { besluitId: 'b2', versie: 1 }, { besluitId: 'b1', versie: 1 }, { besluitId: 'b3', versie: 4 }]);
        expect(uit).toEqual({ akkoord: ['b1', 'b3'], leveringen: ['i3'], tegengehouden: [{ besluitId: 'b2', reden: 'veranderd' }] });
        expect(aanroepen).toHaveLength(3);
        expect(aanroepen[2]).toEqual({ f: 'kantoor_besluit_tik', a: { p_org: 'org', p_besluit: 'b3', p_versie: 4 } });
    });
    it('kan één besluit niet doorgaan, dan staat de reden erbij en gaat de rest door; zonder recht stopt alles', async () => {
        const { sb } = namaak((_f, a) => (a.p_besluit === 'b1' ? { error: { code: 'WV022', message: 'boven plafond' } } : { data: { ok: true, uitgevoerd: true, invoer_id: 'i1' } }));
        expect(await allesZoalsGetoond(sb, 'org', [{ besluitId: 'b1', versie: 1 }, { besluitId: 'b2', versie: 1 }]))
            .toEqual({ akkoord: ['b2'], leveringen: ['i1'], tegengehouden: [{ besluitId: 'b1', reden: 'fout', code: 'WV022' }] });
        const { sb: dicht } = namaak(() => ({ error: { code: '42501', message: 'alleen de eigenaar' } }));
        await expect(allesZoalsGetoond(dicht, 'org', [{ besluitId: 'b1', versie: 1 }])).rejects.toMatchObject({ code: '42501' });
    });
    it('goedkeuren zegt welke levering eraan hangt, en alleen als er iets is uitgevoerd', async () => {
        const { sb } = namaak((_f, a) => ({ data: { ok: true, uitgevoerd: a.p_besluit === 'b1', invoer_id: a.p_besluit === 'b1' ? 'i1' : undefined } }));
        expect([await keurGoed(sb, 'org', 'b1', 1), await keurGoed(sb, 'org', 'b2', 1)]).toEqual([{ ok: true, invoerId: 'i1' }, { ok: true }]);
    });
});

describe('uitvoeren', () => {
    const start = { besluit_id: 'b1', versie: 1, actie: 'boek', bestemming: 'voorraad', voorstel: { aantal: 24 }, uitvoering: 'u1' };
    const db = () => namaak((f) => ({ data: f === 'kantoor_besluit_start' ? start : 'uitgevoerd' }));
    it('doet precies het goedgekeurde voorstel en meldt klaar met bewijs', async () => {
        const { sb, aanroepen } = db();
        const gezien: unknown[] = [];
        expect(await voerBesluit(sb, 'org', 't1', async (o) => { gezien.push(o); return { na: 24 }; })).toBe('uitgevoerd');
        expect(gezien).toEqual([{ sleutel: 'b1', versie: 1, actie: 'boek', bestemming: 'voorraad', voorstel: { aantal: 24 } }]);
        expect(aanroepen[1]).toEqual({ f: 'kantoor_besluit_klaar', a: { p_org: 'org', p_opdracht: 't1', p_uitvoering: 'u1', p_bewijs: { na: 24 } } });
    });
    it('gaat het mis, dan blijft het onzeker en meldt niemand klaar', async () => {
        const { sb, aanroepen } = db();
        expect(await voerBesluit(sb, 'org', 't1', async () => { throw new Error('geen antwoord'); })).toBe('uitvoering_onzeker');
        expect(aanroepen.map((x) => x.f)).toEqual(['kantoor_besluit_start']);
    });
    it('lukt klaar melden niet, dan blijft het ook onzeker', async () => {
        const { sb } = namaak((f) => (f === 'kantoor_besluit_start' ? { data: start } : { error: { message: 'even weg' } }));
        expect(await voerBesluit(sb, 'org', 't1', async () => ({ na: 24 }))).toBe('uitvoering_onzeker');
    });
    it('zonder geldig akkoord gebeurt er niets', async () => {
        const { sb } = namaak(() => ({ error: { code: 'WV046', message: 'geen geldig akkoord' } }));
        let gedaan = false;
        await expect(voerBesluit(sb, 'org', 't1', async () => { gedaan = true; return {}; })).rejects.toMatchObject({ code: 'WV046' });
        expect(gedaan).toBe(false);
    });
    it('teruglezen voert nooit het voorstel uit', async () => {
        const { sb, aanroepen } = namaak((_f, a) => ({ data: a.p_gebeurd ? 'uitgevoerd' : 'goedgekeurd' }));
        expect(await herstelBesluit(sb, 'org', 't1', async () => ({ gebeurd: false, bewijs: { stand: 0 } }))).toBe('goedgekeurd');
        expect(await herstelBesluit(sb, 'org', 't1', async () => ({ gebeurd: true, bewijs: { stand: 24 } }))).toBe('uitgevoerd');
        expect(aanroepen.map((x) => x.f)).toEqual(['kantoor_besluit_teruggelezen', 'kantoor_besluit_teruggelezen']);
    });
    it('lukt teruglezen niet, dan verandert er niets', async () => {
        const { sb, aanroepen } = db();
        await expect(herstelBesluit(sb, 'org', 't1', async () => { throw new Error('kassa plat'); })).rejects.toThrow('kassa plat');
        expect(aanroepen).toEqual([]);
    });
});

it('een lijst die misschien is afgekapt, is een fout en geen halve lijst', async () => {
    const vol = Array.from({ length: 1000 }, (_, i) => besluitRij(String(i)));
    const { sb } = namaak(() => {}, { kantoor_keuzes: vol });
    await expect(leesBesluiten(sb, 'org')).rejects.toThrow('niet compleet');
});
