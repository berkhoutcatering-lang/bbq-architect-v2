import { describe, expect, it, vi } from 'vitest';
import { bevestig, naarEvent, type Uitvoerders, type VoorstelOpslag } from './uitvoeren';

const orgId = '3f6f7bfd-4f0d-407e-b505-7c6ab0c2c879';
const geldigeNotitie = { tekst: 'Rollade snijden', moment: 'geen' };

function nepOpslag(rij: { id: string; soort: 'bestelling' | 'klus' | 'notitie' | 'scherm' | 'mailbon' | 'productfoto'; velden: unknown; status?: string; org?: string }): VoorstelOpslag & { rij: { status: string; resultaat?: unknown; fout?: string } } {
    const r = { status: rij.status ?? 'open', resultaat: undefined as unknown, fout: undefined as string | undefined, velden: rij.velden };
    return {
        rij: r,
        async claim(id, org) {
            if (id !== rij.id || org !== (rij.org ?? orgId)) return null;
            if (r.status === 'uitgevoerd') return { al: 'uitgevoerd' as const, resultaat: r.resultaat };
            if (r.status === 'bezig') return { al: 'bezig' as const };
            r.status = 'bezig';
            return { soort: rij.soort, velden: r.velden };
        },
        async klaar(_id, resultaat, _velden) { r.status = 'uitgevoerd'; r.resultaat = resultaat; },
        async mislukt(_id, fout) { r.status = 'mislukt'; r.fout = fout; },
    };
}

function nepUitvoerders(): Uitvoerders & { [k in keyof Uitvoerders]: ReturnType<typeof vi.fn> } {
    return {
        bestelling: vi.fn(async () => ({ ok: true as const, tekst: 'Bestelling HB-12 staat erin.' })),
        klus: vi.fn(async () => ({ ok: true as const, tekst: 'Buffet staat in de agenda.' })),
        notitie: vi.fn(async () => { await new Promise((r) => setTimeout(r, 5)); return { ok: true as const, tekst: 'Genoteerd.' }; }),
        scherm: vi.fn(async () => ({ ok: true as const, tekst: 'Keuken links is gekoppeld.' })),
        mailbon: vi.fn(async () => ({ ok: true as const, tekst: 'Bon van Veerbeek staat in het bonnenkistje.' })),
        productfoto: vi.fn(async () => ({ ok: true as const, tekst: 'De foto staat bij Naober Blond.' })),
    } as never;
}

describe('bevestig', () => {
    it('klus met een datum in het verleden gaat niet door, ook niet na Aanpassen', async () => {
        const doe = nepUitvoerders();
        const opslag = nepOpslag({ id: 'v1', soort: 'klus', velden: { naam: 'Buffet', datum: '2026-12-17' } });
        const nu = new Date('2026-12-03T12:00:00Z');
        const uit = await bevestig('v1', { naam: 'Buffet', datum: '2026-12-01' }, { orgId, opslag, doe, nu });
        expect(uit).toEqual({ ok: false, fout: 'Die datum is al geweest. Kies een andere datum.' });
        expect(doe.klus).not.toHaveBeenCalled();
        expect(opslag.rij.status).toBe('mislukt');
    });
    it('herinnering op een moment dat al voorbij is gaat niet door', async () => {
        const doe = nepUitvoerders();
        const opslag = nepOpslag({ id: 'v1', soort: 'notitie', velden: { tekst: 'Veerbeek bellen', moment: 'vanavond' } });
        const uit = await bevestig('v1', undefined, { orgId, opslag, doe, nu: new Date('2026-12-03T20:00:00Z') });
        expect(uit).toEqual({ ok: false, fout: 'Dat moment is al voorbij. Kies een nieuw moment.' });
        expect(doe.notitie).not.toHaveBeenCalled();
    });
    it('klus vandaag en herinnering straks gaan wel door', async () => {
        const doe = nepUitvoerders();
        const nu = new Date('2026-12-03T12:00:00Z');
        expect((await bevestig('v1', undefined, { orgId, opslag: nepOpslag({ id: 'v1', soort: 'klus', velden: { naam: 'Buffet', datum: '2026-12-03' } }), doe, nu })).ok).toBe(true);
        expect((await bevestig('v2', undefined, { orgId, opslag: nepOpslag({ id: 'v2', soort: 'notitie', velden: { tekst: 'Bellen', moment: 'vanavond' } }), doe, nu })).ok).toBe(true);
    });
    it('twee keer Ja voert één keer uit', async () => {
        const doe = nepUitvoerders();
        const opslag = nepOpslag({ id: 'v1', soort: 'notitie', velden: geldigeNotitie });
        const [a, b] = await Promise.all([bevestig('v1', undefined, { orgId, opslag, doe }), bevestig('v1', undefined, { orgId, opslag, doe })]);
        expect(doe.notitie).toHaveBeenCalledTimes(1);
        expect([a.ok, b.ok].sort()).toEqual([false, true]);
    });
    it('al uitgevoerd geeft hetzelfde antwoord terug', async () => {
        const doe = nepUitvoerders();
        const opslag = nepOpslag({ id: 'v1', soort: 'notitie', velden: geldigeNotitie });
        await bevestig('v1', undefined, { orgId, opslag, doe });
        expect(await bevestig('v1', undefined, { orgId, opslag, doe })).toEqual({ ok: true, tekst: 'Genoteerd.' });
        expect(doe.notitie).toHaveBeenCalledTimes(1);
    });
    it('mislukt mag opnieuw', async () => {
        const doe = nepUitvoerders();
        doe.notitie.mockResolvedValueOnce({ ok: false, fout: 'Database weg.' });
        const opslag = nepOpslag({ id: 'v1', soort: 'notitie', velden: geldigeNotitie });
        expect(await bevestig('v1', undefined, { orgId, opslag, doe })).toEqual({ ok: false, fout: 'Database weg.' });
        expect(opslag.rij.status).toBe('mislukt');
        expect(await bevestig('v1', undefined, { orgId, opslag, doe })).toEqual({ ok: true, tekst: 'Genoteerd.' });
    });
    it('aangepaste velden worden opnieuw gecontroleerd', async () => {
        const doe = nepUitvoerders();
        const opslag = nepOpslag({ id: 'v1', soort: 'notitie', velden: geldigeNotitie });
        expect(await bevestig('v1', { tekst: '' }, { orgId, opslag, doe })).toEqual({ ok: false, fout: expect.stringMatching(/tekst/) });
        expect(doe.notitie).not.toHaveBeenCalled();
    });
    it('ander organisatie-id: niets', async () => {
        const doe = nepUitvoerders();
        const opslag = nepOpslag({ id: 'v1', soort: 'klus', velden: {}, org: 'andere-org' });
        expect(await bevestig('v1', undefined, { orgId, opslag, doe })).toEqual({ ok: false, fout: 'Dit voorstel bestaat niet (meer).' });
    });
    it('een uitvoerder die gooit: mislukt, met een nette zin', async () => {
        const doe = nepUitvoerders();
        doe.klus.mockRejectedValueOnce(new Error('boem'));
        const opslag = nepOpslag({ id: 'v1', soort: 'klus', velden: { naam: 'Buffet', datum: '2026-12-17' } });
        expect(await bevestig('v1', undefined, { orgId, opslag, doe, nu: new Date('2026-12-03T10:00:00Z') })).toEqual({ ok: false, fout: 'Er ging iets mis. Probeer het opnieuw.' });
        expect(doe.klus).toHaveBeenCalledTimes(1);
        expect(opslag.rij.status).toBe('mislukt');
    });
});

describe('mailbon', () => {
    const velden = { mail_id: 'm1', bijlage_id: '1', naam: 'factuur.pdf', van: 'Veerbeek <info@veerbeek.nl>', onderwerp: 'Factuur', datum: '2026-12-01' };
    it('Ja: de bijlage gaat naar het bonnenkistje', async () => {
        const doe = nepUitvoerders();
        const opslag = nepOpslag({ id: 'v1', soort: 'mailbon', velden });
        expect(await bevestig('v1', undefined, { orgId, opslag, doe })).toEqual({ ok: true, tekst: 'Bon van Veerbeek staat in het bonnenkistje.' });
        expect(doe.mailbon).toHaveBeenCalledWith(velden);
        expect(opslag.rij.status).toBe('uitgevoerd');
    });
    it('kapotte velden gaan niet door', async () => {
        const doe = nepUitvoerders();
        const opslag = nepOpslag({ id: 'v1', soort: 'mailbon', velden: { ...velden, mail_id: '' } });
        expect((await bevestig('v1', undefined, { orgId, opslag, doe })).ok).toBe(false);
        expect(doe.mailbon).not.toHaveBeenCalled();
    });
    it('bijlage weg uit de mail: mislukt met die zin', async () => {
        const doe = nepUitvoerders();
        doe.mailbon.mockResolvedValueOnce({ ok: false, fout: 'Die bijlage staat niet meer in de mail.' });
        const opslag = nepOpslag({ id: 'v1', soort: 'mailbon', velden });
        expect(await bevestig('v1', undefined, { orgId, opslag, doe })).toEqual({ ok: false, fout: 'Die bijlage staat niet meer in de mail.' });
        expect(opslag.rij.status).toBe('mislukt');
    });
});

describe('naarEvent', () => {
    it('zet notitie en client_naam, nooit notities', () => {
        expect(naarEvent({ naam: 'Buffet', datum: '2026-12-17', start_tijd: '18:00', eind_tijd: null, adres: 'Brammershoop 42A', klant: '', gasten: 0, notitie: 'warm brengen' }, orgId))
            .toEqual({ name: 'Buffet', date: '2026-12-17', guests: 0, location: 'Brammershoop 42A', client_naam: null, start_time: '18:00', end_time: null, notitie: 'warm brengen', status: 'concept', organization_id: orgId });
    });
});

describe('bevestig: productfoto', () => {
    const velden = { product_id: '11111111-2222-4333-8444-555555555555', naam: 'Naober Blond', gesprek_id: '99999999-2222-4333-8444-555555555555', foto_nr: 1 };
    it('na Ja gaat de foto naar het product', async () => {
        const doe = nepUitvoerders();
        const opslag = nepOpslag({ id: 'v9', soort: 'productfoto', velden });
        expect(await bevestig('v9', undefined, { orgId, opslag, doe })).toEqual({ ok: true, tekst: 'De foto staat bij Naober Blond.' });
        expect(doe.productfoto).toHaveBeenCalledWith(velden);
        expect(opslag.rij.status).toBe('uitgevoerd');
    });
    it('kapotte velden gaan niet door', async () => {
        const doe = nepUitvoerders();
        const opslag = nepOpslag({ id: 'v9', soort: 'productfoto', velden: { ...velden, foto_nr: 0 } });
        expect((await bevestig('v9', undefined, { orgId, opslag, doe })).ok).toBe(false);
        expect(doe.productfoto).not.toHaveBeenCalled();
    });
});
