import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { schrijfMailConcept } from './concepten';
import type { Gmail } from './gmailApi';

/** Een kleine nep-database: onthoudt per vraag de tabel en de eq-filters, en geeft de rijen terug die daaraan voldoen. */
function nepSvc(tabellen: Record<string, Record<string, unknown>[]>) {
    const log: { tabel: string; filters: [string, unknown][] }[] = [];
    const svc = {
        from(tabel: string) {
            const filters: [string, unknown][] = [];
            log.push({ tabel, filters });
            const rijen = () => (tabellen[tabel] ?? []).filter((r) => filters.every(([k, v]) => r[k] === v));
            const keten: Record<string, unknown> = new Proxy({}, {
                get(_doel, naam: string) {
                    if (naam === 'eq') return (k: string, v: unknown) => { filters.push([k, v]); return keten; };
                    if (naam === 'maybeSingle') return async () => ({ data: rijen()[0] ?? null, error: null });
                    if (naam === 'then') return (klaar: (x: unknown) => unknown) => klaar({ data: rijen(), error: null });
                    return () => keten;
                },
            });
            return keten;
        },
    };
    return { svc: svc as unknown as SupabaseClient, log };
}

const mail = { id: 'm1', user_id: 'u1', gmail_id: 'g1', thread_id: 't1', van_naam: null, van_email: 'jan@x.nl', onderwerp: 'Hoi', map: 'vragen' };

function nepGmail() {
    let gevraagd = 0;
    const gmail = { haalGesprek: async () => { gevraagd++; return []; }, haalVol: async () => null } as unknown as Gmail;
    return { gmail, gevraagd: () => gevraagd };
}

describe('schrijfMailConcept: van welke organisatie', () => {
    it('een mailrij die naar een andere organisatie wijst wordt niet gebruikt', async () => {
        const { svc, log } = nepSvc({ mail_berichten: [{ ...mail, organization_id: 'org-van-een-ander' }] });
        const g = nepGmail();
        const r = await schrijfMailConcept(svc, g.gmail, { userId: 'u1', orgId: 'mijn-org', mailId: 'm1' });
        expect(r).toEqual({ ok: false, fout: 'Deze mail is niet gevonden.' });
        expect(g.gevraagd()).toBe(0);
        expect(log.flatMap((q) => q.filters).some(([k, v]) => k === 'organization_id' && v === 'org-van-een-ander')).toBe(false);
    });
    it('klantgegevens en instellingen komen uit de organisatie van wie ingelogd is', async () => {
        const { svc, log } = nepSvc({ mail_berichten: [{ ...mail, organization_id: 'mijn-org' }] });
        const g = nepGmail();
        const r = await schrijfMailConcept(svc, g.gmail, { userId: 'u1', orgId: 'mijn-org', mailId: 'm1' });
        expect(r).toEqual({ ok: false, fout: 'Deze mail staat niet meer in Gmail.' }); // de nep-Gmail kent het gesprek niet: verder hoeft deze test niet
        const orgs = log.flatMap((q) => q.filters).filter(([k]) => k === 'organization_id').map(([, v]) => v);
        expect(orgs.length).toBeGreaterThan(1);
        expect(new Set(orgs)).toEqual(new Set(['mijn-org']));
    });
});

describe('schrijfMailConcept: van wie hij de schrijfstijl leert', () => {
    it('van wat hij zelf schreef, niet van wat zijn site of BBQ Architect verstuurde', async () => {
        const uit = (gmail_id: string, van_mij: boolean) => ({ id: gmail_id, user_id: 'u1', gmail_id, thread_id: `t-${gmail_id}`, onderwerp: 'Re: Hoi', map: 'verstuurd', van_mij });
        const { svc } = nepSvc({ mail_berichten: [{ ...mail, organization_id: 'mijn-org' }, uit('van-hem', true), uit('van-de-site', false)] });
        const gevraagd: string[] = [];
        const gmail = {
            haalGesprek: async () => [{ id: 'g1', threadId: 't1', internalDate: '1', payload: { mimeType: 'text/plain', headers: [], body: { data: '' } } }],
            haalVol: async (id: string) => { gevraagd.push(id); throw new Error('tot hier'); },
        } as unknown as Gmail;
        await schrijfMailConcept(svc, gmail, { userId: 'u1', orgId: 'mijn-org', mailId: 'm1' }).catch(() => undefined);
        expect(gevraagd).toEqual(['van-hem']);
    });
});
