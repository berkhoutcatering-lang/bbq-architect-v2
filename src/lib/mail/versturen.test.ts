import { describe, expect, it } from 'vitest';
import { GmailToegangFout } from '@/lib/souschef/gmail';
import { MailOnzekerFout } from './gmailApi';
import { handelAf, maakOngedaan, verplaats, verstuurAntwoord, verstuurNieuw, zetTerugOpen, type MailDeur, type VerstuurBron } from './versturen';

interface Rij { status: string; hoe: string | null; map: string; gmailId: string; threadId: string; messageId: string | null; references: string | null; vanEmail: string; vanNaam: string | null; klantId: number | null }

function maak(o: { verstuurFout?: Error; rij?: Partial<Rij>; rondAfFouten?: number } = {}) {
    let rondAfFouten = o.rondAfFouten ?? 0;
    const rij: Rij = { status: 'open', hoe: null, map: 'vragen', gmailId: 'g1', threadId: 't1', messageId: '<a@x>', references: null, vanEmail: 'jan@x.nl', vanNaam: 'Jan', klantId: 7, ...o.rij };
    const log: string[] = [];
    let concept = 'klaar';
    let ruw = '';
    const deur: MailDeur = {
        async claim() { if (rij.status !== 'open') return null; rij.status = 'bezig'; return { ...rij }; },
        async laatLos() { rij.status = 'open'; log.push('laatLos'); },
        async rondAf(_id, hoe) { if (rondAfFouten-- > 0) throw new Error('database even weg'); rij.status = 'afgehandeld'; rij.hoe = hoe; log.push(`rondAf:${hoe}`); },
        async conceptVerstuurd(_id, c) { concept = 'verstuurd'; log.push(`concept:${c.onderwerp}`); },
        async logVerzonden(m) { log.push(`emails:${m.aan}:${m.klantId}`); },
        async zetOpen() { if (rij.status !== 'afgehandeld') return null; rij.status = 'open'; rij.hoe = null; return { ...rij }; },
        async lees() { return { ...rij }; },
        async zetMap(_id, map) { rij.map = map; log.push(`map:${map}`); },
        async bewaarRegel(email, map) { log.push(`regel:${email}:${map}`); },
        async labelId(naam) { return `L:${naam}`; },
    };
    const bron: VerstuurBron = {
        async verstuur(raw, threadId) {
            await new Promise((r) => setTimeout(r, 5));
            if (o.verstuurFout) throw o.verstuurFout;
            ruw = Buffer.from(raw, 'base64url').toString('utf8');
            log.push(`verstuur:${threadId ?? '-'}:${Buffer.from(raw, 'base64url').toString('utf8').split('\r\n').find((r) => r.startsWith('In-Reply-To')) ?? ''}`);
            return { id: 'n1', threadId: threadId ?? 'nt' };
        },
        async wijzigLabels(id, w) { log.push(`labels:${id}:+${(w.erbij ?? []).join()}:-${(w.eraf ?? []).join()}`); },
    };
    /** Een kopregel van de laatst verstuurde mail. */
    const kop = (naam: string) => ruw.split('\r\n\r\n')[0].split('\r\n').find((r) => r.startsWith(naam + ':'))?.slice(naam.length + 2);
    return { deur, bron, rij, log, concept: () => concept, kop };
}

const antwoord = { mailId: 'r1', onderwerp: 'Re: Vraag', tekst: 'Hoi Jan', van: 'Hop & Bites <info@hop-bites.nl>' };

describe('verstuurAntwoord', () => {
    it('verstuurt in het gesprek en rondt alles af', async () => {
        const m = maak();
        expect(await verstuurAntwoord(m.deur, m.bron, antwoord)).toEqual({ ok: true });
        expect(m.log).toEqual(['verstuur:t1:In-Reply-To: <a@x>', 'rondAf:verstuurd', 'concept:Re: Vraag', 'emails:jan@x.nl:7', 'labels:g1:+:-INBOX,UNREAD']);
        expect(m.rij.status).toBe('afgehandeld');
        expect(m.concept()).toBe('verstuurd');
    });
    it('twee keer klikken geeft één mail', async () => {
        const m = maak();
        const [a, b] = await Promise.all([verstuurAntwoord(m.deur, m.bron, antwoord), verstuurAntwoord(m.deur, m.bron, antwoord)]);
        expect(m.log.filter((l) => l.startsWith('verstuur:'))).toHaveLength(1);
        expect([a, b].filter((r) => r.ok)).toHaveLength(1);
        expect([a, b].find((r) => !r.ok)).toEqual({ ok: false, fout: 'Deze mail is al afgehandeld of wordt net verstuurd.' });
    });
    it('mislukt versturen: mail weer open, concept blijft, niets afgevinkt', async () => {
        const m = maak({ verstuurFout: new Error('Gmail gaf 500') });
        const r = await verstuurAntwoord(m.deur, m.bron, antwoord);
        expect(r).toEqual({ ok: false, fout: 'Versturen is niet gelukt. Je concept staat er nog; probeer het zo opnieuw.' });
        expect(m.rij.status).toBe('open');
        expect(m.concept()).toBe('klaar');
        expect(m.log).toEqual(['laatLos']);
    });
    it('verlopen koppeling: duidelijke melding en mail weer open', async () => {
        const m = maak({ verstuurFout: new GmailToegangFout() });
        const r = await verstuurAntwoord(m.deur, m.bron, antwoord);
        expect(r).toEqual({ ok: false, fout: 'Je Gmail-koppeling is verlopen. Koppel opnieuw en probeer het nog eens.', koppelen: true });
        expect(m.rij.status).toBe('open');
    });
    it('verstuurd, maar opruimen in Gmail faalt: toch gelukt (de mail is weg)', async () => {
        const m = maak();
        m.bron.wijzigLabels = async () => { throw new Error('Gmail gaf 500'); };
        expect(await verstuurAntwoord(m.deur, m.bron, antwoord)).toEqual({ ok: true });
        expect(m.rij.status).toBe('afgehandeld');
    });
    it('afvinken mislukt één keer na het versturen: nog eens proberen, en gewoon gelukt', async () => {
        const m = maak({ rondAfFouten: 1 });
        expect(await verstuurAntwoord(m.deur, m.bron, antwoord)).toEqual({ ok: true });
        expect(m.rij.status).toBe('afgehandeld');
        expect(m.log.filter((l) => l.startsWith('verstuur:'))).toHaveLength(1);
    });
    it('afvinken blijft mislukken na het versturen: toch gelukt, want de mail is weg', async () => {
        const m = maak({ rondAfFouten: 99 });
        expect(await verstuurAntwoord(m.deur, m.bron, antwoord)).toEqual({ ok: true });
        expect(m.log.filter((l) => l.startsWith('verstuur:'))).toHaveLength(1);
        expect(m.log).not.toContain('laatLos'); // niet opnieuw open: dan zou hij hem nog eens versturen
    });
    it('lege tekst of afzender met regeleinde wordt geweigerd vóór het claimen', async () => {
        const m = maak();
        expect((await verstuurAntwoord(m.deur, m.bron, { ...antwoord, tekst: '  ' })).ok).toBe(false);
        expect((await verstuurAntwoord(m.deur, m.bron, { ...antwoord, van: 'x@y.nl\r\nBcc: boef@z.nl' })).ok).toBe(false);
        expect(m.rij.status).toBe('open');
        expect(m.log).toEqual([]);
    });
});

describe('verstuurAntwoord: ontvanger en open plekken', () => {
    const antwoord = { mailId: 'r1', onderwerp: 'Re: Vraag', tekst: 'Hoi Jan', van: 'Hop & Bites <info@hop-bites.nl>' };
    it('een naam met een komma blijft één ontvanger', async () => {
        const m = maak({ rij: { vanNaam: 'Vries, Jan de' } });
        expect(await verstuurAntwoord(m.deur, m.bron, antwoord)).toEqual({ ok: true });
        expect(m.kop('To')).toBe('"Vries, Jan de" <jan@x.nl>');
    });
    it('een concept met een open plek gaat de deur niet uit', async () => {
        const m = maak();
        const r = await verstuurAntwoord(m.deur, m.bron, { ...antwoord, tekst: 'Hoi Jan,\n\nDat kost [in te vullen: prijs per persoon].' });
        expect(r).toEqual({ ok: false, fout: 'Vul eerst in wat nog tussen [haken] staat. Daarna kun je versturen.' });
        expect(m.rij.status).toBe('open');
        expect(m.log).toEqual([]);
    });
});

describe('verstuurNieuw', () => {
    it('een naam met een komma blijft één ontvanger', async () => {
        const m = maak();
        await verstuurNieuw(m.deur, m.bron, { aan: 'piet@y.nl', aanNaam: 'Bakker, Piet', onderwerp: 'Hoi', tekst: 'Tekst', van: 'info@hop-bites.nl' });
        expect(m.kop('To')).toBe('"Bakker, Piet" <piet@y.nl>');
    });
    it('een open plek gaat ook in een nieuwe mail de deur niet uit', async () => {
        const m = maak();
        const r = await verstuurNieuw(m.deur, m.bron, { aan: 'piet@y.nl', aanNaam: null, onderwerp: 'Hoi', tekst: 'Prijs: [in te vullen]', van: 'info@hop-bites.nl' });
        expect(r).toEqual({ ok: false, fout: 'Vul eerst in wat nog tussen [haken] staat. Daarna kun je versturen.' });
        expect(m.log).toEqual([]);
    });
    it('verstuurt zonder gesprek en logt bij de klant', async () => {
        const m = maak();
        const r = await verstuurNieuw(m.deur, m.bron, { aan: 'piet@y.nl', aanNaam: 'Piet', onderwerp: 'Hoi', tekst: 'Tekst', van: 'info@hop-bites.nl', klantId: 3 });
        expect(r).toEqual({ ok: true });
        expect(m.log).toEqual(['verstuur:-:', 'emails:piet@y.nl:3']);
    });
    it('geen duidelijk antwoord van Gmail: niet "probeer opnieuw", maar eerst kijken', async () => {
        const nieuw = (verstuurFout: Error) => { const m = maak({ verstuurFout }); return verstuurNieuw(m.deur, m.bron, { aan: 'piet@y.nl', aanNaam: null, onderwerp: 'Hoi', tekst: 'Tekst', van: 'info@hop-bites.nl' }); };
        expect(await nieuw(new MailOnzekerFout('fetch failed'))).toEqual({ ok: false, misschienWeg: true, fout: expect.stringContaining('Kijk eerst in Gmail bij Verzonden') });
        expect(await nieuw(new Error('Gmail gaf 400'))).toEqual({ ok: false, fout: 'Versturen is niet gelukt. Probeer het zo opnieuw.' });
    });
    it('weigert een ongeldig adres', async () => {
        const m = maak();
        expect((await verstuurNieuw(m.deur, m.bron, { aan: 'geen adres', aanNaam: null, onderwerp: 'Hoi', tekst: 'x', van: 'info@hop-bites.nl' })).ok).toBe(false);
        expect(m.log).toEqual([]);
    });
});

describe('afhandelen', () => {
    it('handelAf vinkt af en archiveert in Gmail', async () => {
        const m = maak();
        expect(await handelAf(m.deur, m.bron, 'r1', 'klaar')).toEqual({ ok: true });
        expect(m.rij).toMatchObject({ status: 'afgehandeld', hoe: 'klaar' });
        expect(m.log).toContain('labels:g1:+:-INBOX,UNREAD');
    });
    it('afvinken mislukt bij Klaar zonder antwoord: mail weer open, met een melding', async () => {
        const m = maak({ rondAfFouten: 99 });
        expect(await handelAf(m.deur, m.bron, 'r1', 'klaar')).toEqual({ ok: false, fout: 'Afvinken is niet gelukt. Probeer het zo opnieuw.' });
        expect(m.rij.status).toBe('open');
        expect(m.log.some((l) => l.startsWith('labels:'))).toBe(false);
    });
    it('maakOngedaan zet hem terug, ook in Gmail', async () => {
        const m = maak();
        await handelAf(m.deur, m.bron, 'r1', 'gelezen');
        expect(await maakOngedaan(m.deur, m.bron, 'r1')).toEqual({ ok: true });
        expect(m.rij.status).toBe('open');
        expect(m.log).toContain('labels:g1:+INBOX:-');
    });
    it('een verstuurde mail kan niet ongedaan', async () => {
        const m = maak({ rij: { status: 'afgehandeld', hoe: 'verstuurd' } });
        expect((await maakOngedaan(m.deur, m.bron, 'r1')).ok).toBe(false);
        expect(m.rij.status).toBe('afgehandeld');
    });
    it('zetTerugOpen: een mail die in Gmail is afgehandeld komt terug bij wachtend', async () => {
        const m = maak({ rij: { status: 'afgehandeld', hoe: 'gmail' } });
        expect(await zetTerugOpen(m.deur, m.bron, 'r1')).toEqual({ ok: true });
        expect(m.rij).toMatchObject({ status: 'open', hoe: null });
        expect(m.log).toContain('labels:g1:+INBOX:-');
    });
    it('zetTerugOpen: ook na een verstuurd antwoord of bij mail van vóór de start', async () => {
        for (const hoe of ['verstuurd', 'voor_start', 'klaar']) {
            const m = maak({ rij: { status: 'afgehandeld', hoe } });
            expect(await zetTerugOpen(m.deur, m.bron, 'r1')).toEqual({ ok: true });
            expect(m.rij.status).toBe('open');
        }
    });
    it('zetTerugOpen: niet voor zijn eigen verstuurde mail, en niet voor mail die al open is', async () => {
        const eigen = maak({ rij: { status: 'afgehandeld', hoe: 'verstuurd', map: 'verstuurd' } });
        expect(await zetTerugOpen(eigen.deur, eigen.bron, 'r1')).toEqual({ ok: false, fout: 'Deze mail kan niet terug naar wachtend.' });
        expect(eigen.rij.status).toBe('afgehandeld');
        const open = maak();
        expect((await zetTerugOpen(open.deur, open.bron, 'r1')).ok).toBe(false);
        expect(open.log).toEqual([]);
    });
    it('verplaats onthoudt de afzender en wisselt het label', async () => {
        const m = maak();
        expect(await verplaats(m.deur, m.bron, 'r1', 'overig')).toEqual({ ok: true });
        expect(m.log).toEqual(['map:overig', 'regel:jan@x.nl:overig', 'labels:g1:+L:BBQ/Overig:-L:BBQ/Vragen']);
    });
});
