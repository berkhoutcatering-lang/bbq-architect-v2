'use client';

// Het mailscherm: mapjes, lijst en de geopende mail. Versturen gebeurt alleen na een klik op Versturen.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Banknote, Check, Download, FileText, Inbox, Loader2, MessageCircleQuestion, Paperclip, PenLine, Receipt, RefreshCw, Search, Send, Sparkles, Star, Tags, Undo2, UserPlus, Archive } from 'lucide-react';
import Button from '@/components/Button';
import { useToast } from '@/components/Toast';
import { formatEur } from '@/lib/format';
import { begroeting, factuurBlok, haalAllesOp, lijstVoor, voortgang, wanneerKort, wanneerLang, type Weergave } from '@/lib/mail/scherm';
import { keurConcept, oordeelVan } from '@/lib/mail/controle';
import type { Map } from '@/lib/mail/sorteer';
import { heeftOpenPlek } from '@/lib/mail/tekst';
import type { MailRij, OpenMail } from '../acties';
import { ECHTE_ACTIES, type MailActies } from './mailActies';
import BijlageKijker from './BijlageKijker';
import ControleRegel from './ControleRegel';
import { naVersturen } from './naVersturen';
import KoppelKaart, { type KoppelWaarom } from './KoppelKaart';
import NieuweMailLade, { type Klaargezet } from './NieuweMailLade';

const MAPPEN: { id: Weergave; naam: string; icoon: typeof Inbox }[] = [
    { id: 'belangrijk', naam: 'Belangrijk vandaag', icoon: Star },
    { id: 'aanvragen', naam: 'Aanvragen', icoon: UserPlus },
    { id: 'offertes', naam: 'Offertes', icoon: FileText },
    { id: 'facturen', naam: 'Facturen betalen', icoon: Receipt },
    { id: 'vragen', naam: 'Vragen', icoon: MessageCircleQuestion },
    { id: 'verstuurd', naam: 'Verstuurd', icoon: Send },
    { id: 'overig', naam: 'Overig', icoon: Archive },
];
const MAPNAAM: Record<Map, string> = { aanvragen: 'Aanvragen', offertes: 'Offertes', facturen: 'Facturen betalen', vragen: 'Vragen', overig: 'Overig', verstuurd: 'Verstuurd' };
const VERPLAATSBAAR: Exclude<Map, 'verstuurd'>[] = ['aanvragen', 'offertes', 'facturen', 'vragen', 'overig'];
/** Waarom een mail niet meer bij wachtend staat. */
const AFGEHANDELD: Record<string, string> = {
    verstuurd: 'Je hebt hierop geantwoord.', gmail: 'In Gmail afgehandeld.', voor_start: 'Van vóór de start, stond niet bij wachtend.',
    kistje: 'Staat in het bonnenkistje.', betaald: 'Afgevinkt als betaald.',
};

const wanneer = (iso: string) => wanneerKort(iso, new Date());
const dagLang = (iso: string) => new Intl.DateTimeFormat('nl-NL', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(iso + 'T12:00:00Z'));

interface Props { begin: MailRij[]; afgehandeldVandaag: number; naam: string | null; koppelen: KoppelWaarom | null; vragenNaam: string; openMail?: string | null; klaargezet?: Klaargezet | null; acties?: MailActies }

export default function MailScherm({ begin, afgehandeldVandaag: beginAf, naam, koppelen: beginKoppelen, vragenNaam, openMail, klaargezet, acties: a = ECHTE_ACTIES }: Props) {
    const toast = useToast();
    const [mails, setMails] = useState<MailRij[]>(begin);
    const [afVandaag, setAfVandaag] = useState(beginAf);
    const [weergave, setWeergave] = useState<Weergave>('belangrijk');
    const [gekozenId, setGekozenId] = useState<string | null>(null);
    const [open, setOpen] = useState<OpenMail | null>(null);
    const [openFout, setOpenFout] = useState<string | null>(null);
    const [laden, setLaden] = useState(false);
    const [onderwerp, setOnderwerp] = useState('');
    const [tekst, setTekst] = useState('');
    const [schrijven, setSchrijven] = useState(false);
    const [wens, setWens] = useState('');
    /** Hij drukte op "Klopt wel" bij dit concept. */
    const [kloptWel, setKloptWel] = useState(false);
    const [bezig, setBezig] = useState<string | null>(null);
    const [koppelen, setKoppelen] = useState<KoppelWaarom | null>(beginKoppelen);
    const [ophalen, setOphalen] = useState(false);
    /** Mails die nog niet binnen zijn: de eerste keer en na een lange pauze komt de mail in porties. */
    const [nogTeDoen, setNogTeDoen] = useState(0);
    /** De laatste ophaalronde is mislukt. Dan zeggen we niet dat de inbox leeg is. */
    const [mislukt, setMislukt] = useState(false);
    /** Eén ophaalronde tegelijk: twee tegelijk vragen samen te veel van Gmail. */
    const haaltOp = useRef(false);
    /** Het scherm is weg (hij ging naar een andere pagina): dan vraagt het ophalen niet verder. */
    const schermWeg = useRef(false);
    useEffect(() => { schermWeg.current = false; return () => { schermWeg.current = true; }; }, []);
    const [adressen, setAdressen] = useState<{ adres: string; naam: string | null }[]>([]);
    const [vanAdres, setVanAdres] = useState<string | null>(null);
    const [zoek, setZoek] = useState('');
    const [gevonden, setGevonden] = useState<MailRij[] | null>(null);
    const [nieuw, setNieuw] = useState(!!klaargezet);
    /** Het bericht van het kantoor hoort bij één keer openen; daarna is Nieuwe mail weer leeg. */
    const [concept, setConcept] = useState(klaargezet ?? null);
    const [los, setLos] = useState<MailRij | null>(null);
    const gestart = useRef(false);
    /** De mail waar hij het laatst om vroeg: een antwoord van de server dat later binnenkomt voor een andere mail telt niet meer. */
    const gevraagd = useRef<string | null>(null);
    const sluit = useCallback(() => { gevraagd.current = null; setGekozenId(null); setOpen(null); setLaden(false); }, []);

    const herlaad = useCallback(async () => {
        const r = await a.laadLijst();
        if (r.ok === false) return;
        setMails(r.mails);
        setAfVandaag(r.afgehandeldVandaag);
    }, [a]);

    const haalOp = useCallback(async (metMelding: boolean) => {
        if (haaltOp.current) return;
        haaltOp.current = true;
        setOphalen(true);
        try {
            /* Na elke portie de lijst verversen: wat binnen is, kan hij al openen terwijl de rest nog komt. */
            const j = await haalAllesOp(a.vernieuw, async (tussen) => { setKoppelen(null); setMislukt(false); setNogTeDoen(tussen.nogTeDoen); await herlaad(); }, { gestopt: () => schermWeg.current });
            if (schermWeg.current) return;
            if (j.ok === false) {
                if (j.koppelen) { setKoppelen(j.koppelen); return; }
                setMislukt(true);
                /* Halverwege gestopt melden we altijd: anders denkt hij dat alles binnen is. */
                if (j.nogTeDoen > 0) toast('Nog niet alle mail is binnen. Druk op Vernieuwen om verder te gaan.', 'error');
                else if (metMelding) toast(j.fout ?? 'Mail ophalen is niet gelukt.', 'error');
                return;
            }
            if (j.nogTeDoen > 0) { toast(`Nog ${j.nogTeDoen} ${j.nogTeDoen === 1 ? 'mail' : 'mails'} te gaan. Druk op Vernieuwen om verder te gaan.`, 'info'); return; }
            /* Een andere ronde (ander tabblad, of de ochtendronde) is nog steeds bezig; die maakt het af. */
            if (j.bezig) { if (metMelding) toast('Je mail wordt al opgehaald. Dat gaat op de achtergrond door.', 'info'); return; }
            if (metMelding) toast(j.nieuw ? `${j.nieuw} nieuwe ${j.nieuw === 1 ? 'mail' : 'mails'}` : 'Geen nieuwe mail', 'success');
            /* Facturen uitlezen op de achtergrond; pas daarna staat het bedrag erbij. */
            if (await a.leesFacturen()) await herlaad();
        } finally { haaltOp.current = false; setOphalen(false); }
    }, [a, herlaad, toast]);

    useEffect(() => {
        if (gestart.current || beginKoppelen) return;
        gestart.current = true;
        void haalOp(false);
        void a.vanAdressen().then((r) => { if (r.ok) { setAdressen(r.adressen); setVanAdres(r.gekozen); } });
    }, [a, haalOp, beginKoppelen]);

    const telling = useMemo(() => {
        const t: Record<Map, number> = { aanvragen: 0, offertes: 0, facturen: 0, vragen: 0, overig: 0, verstuurd: 0 };
        for (const m of mails) if (m.status !== 'afgehandeld' && m.map !== 'verstuurd') t[m.map]++;
        return t;
    }, [mails]);
    const openBelangrijk = telling.aanvragen + telling.offertes + telling.facturen + telling.vragen;
    /* Niet gekoppeld en nog nooit iets opgehaald: dan zeggen we niet dat de inbox leeg is. */
    const nogGeenMail = !!koppelen && mails.length === 0;
    /* Nog niets in de lijst en de ophaalronde loopt: dat is de eerste keer, geen lege inbox. */
    const eersteKeer = !koppelen && ophalen && mails.length === 0;
    /* Ophalen mislukt en nog niets in de lijst: ook dan weten we niet of de inbox leeg is. */
    const nietOpgehaald = !koppelen && !ophalen && mislukt && mails.length === 0;
    /* Er komt nog mail bij: het aantal dat nog onderweg is. */
    const onderweg = ophalen && nogTeDoen > 0 ? nogTeDoen : 0;
    const balk = voortgang(afVandaag, openBelangrijk, nogGeenMail || eersteKeer || nietOpgehaald);
    const groet = begroeting(new Date(), naam, telling);
    const lijst = gevonden ?? lijstVoor(mails, weergave);
    const gekozen = (gevonden ?? mails).find((m) => m.id === gekozenId) ?? (los?.id === gekozenId ? los : null);

    const kies = useCallback(async (m: MailRij) => {
        gevraagd.current = m.id;
        setGekozenId(m.id); setOpen(null); setOpenFout(null); setLaden(true); setSchrijven(false); setWens(''); setKloptWel(false);
        const r = await a.leesMail(m.id);
        if (gevraagd.current !== m.id) return; // hij koos intussen een andere mail
        setLaden(false);
        if (r.ok === false) { setOpenFout(r.fout); if ('koppelen' in r && r.koppelen) setKoppelen('verlopen'); return; }
        setOpen(r);
        setOnderwerp(r.concept?.onderwerp ?? (/^re:/i.test(m.onderwerp) ? m.onderwerp : `Re: ${m.onderwerp}`));
        setTekst(r.concept?.tekst ?? '');
        setSchrijven(!!r.concept);
    }, [a]);

    /* Link vanaf een klantpagina (/mailbox?mail=…): die mail direct open, ook als hij al afgehandeld is. */
    const geopendVanLink = useRef(false);
    useEffect(() => {
        if (!openMail || geopendVanLink.current) return;
        geopendVanLink.current = true;
        const inLijst = begin.find((m) => m.id === openMail);
        if (inLijst) { void kies(inLijst); return; }
        void a.eenMail(openMail).then((m) => { if (m) { setLos(m); void kies(m); } });
    }, [a, openMail, begin, kies]);

    /** Na afhandelen: uit de lijst, de volgende mail open, en een melding met Ongedaan maken. */
    const weg = useCallback((m: MailRij, melding: string, kanTerug: boolean) => {
        const volgende = lijst[lijst.findIndex((x) => x.id === m.id) + 1] ?? null;
        setMails((alle) => alle.map((x) => (x.id === m.id ? { ...x, status: 'afgehandeld' as const } : x)));
        if (m.map !== 'overig') setAfVandaag((n) => n + 1);
        sluit();
        if (volgende && !gevonden) void kies(volgende);
        if (!kanTerug) { toast(melding, 'success'); return; }
        toast({ message: melding, type: 'success', duration: 6000, undo: { label: 'Ongedaan maken', onUndo: () => { void a.ongedaan(m.id).then((r) => { if (r.ok === false) toast(r.fout, 'error'); void herlaad(); }); } } });
    }, [a, lijst, gevonden, kies, sluit, toast, herlaad]);

    const doe = async (wat: string, f: () => Promise<{ ok: boolean; fout?: string; koppelen?: boolean }>, klaar: () => void) => {
        if (bezig) return;
        setBezig(wat);
        try {
            const r = await f();
            if (!r.ok) { toast(r.fout ?? 'Dat is niet gelukt.', 'error'); if (r.koppelen) setKoppelen('verlopen'); return; }
            klaar();
        } finally { setBezig(null); }
    };

    /* De bedragen in het concept tegen de bestelling en het gesprek. Meet altijd mee, maar is pas te zien als de schakelaar aanstaat. */
    const controleBron = useMemo(() => (open?.controle ? { bestellingen: open.controle.bestellingen, gesprek: [{ tekst: open.tekst, vanMij: false }, ...open.gesprek] } : null), [open]);
    const keuring = useMemo(() => (open?.concept && controleBron ? keurConcept(tekst, open.concept.tekst, controleBron) : null), [open, controleBron, tekst]);

    const stuur = () => {
        if (!gekozen || !vanAdres) return;
        const m = gekozen;
        const c = open?.concept;
        const concept = c ? {
            id: c.id, controle: controleBron ? keurConcept(c.tekst, c.tekst, controleBron).stand : 'niet_gedraaid' as const,
            oordeel: controleBron ? oordeelVan({ tekst, concept: c.tekst, bron: controleBron, kloptWel }) : null,
        } : null;
        void doe('verstuur', () => a.verstuur({ mailId: m.id, onderwerp, tekst, vanAdres, concept }), () => weg(m, `Verstuurd aan ${m.van_naam ?? m.van_email}`, false));
    };
    const handel = (hoe: 'klaar' | 'gelezen' | 'betaald', melding: string) => {
        if (!gekozen) return;
        const m = gekozen;
        void doe(hoe, () => a.afhandelen(m.id, hoe), () => weg(m, melding, true));
    };
    const kistje = () => {
        if (!gekozen) return;
        const m = gekozen;
        let nakijken: string[] = [];
        void doe('kistje', async () => { const r = await a.naarKistje(m.id); if (r.ok) nakijken = r.nakijken; return r; },
            () => weg(m, nakijken.length ? `Staat in het bonnenkistje. Nog nakijken: ${nakijken.join(' ')}` : 'Staat in het bonnenkistje', true));
    };
    const herschrijf = () => {
        if (!gekozen) return;
        const m = gekozen;
        setBezig('schrijf');
        void a.andersSchrijven(m.id, wens).then((r) => {
            setBezig(null);
            if (r.ok === false) { toast(r.fout, 'error'); if (r.koppelen) setKoppelen('verlopen'); return; }
            if (gevraagd.current !== m.id) return; // het concept is bewaard bij zijn eigen mail; hier staat nu een andere open
            if (r.concept) { setOpen((o) => (o ? { ...o, concept: r.concept } : o)); setOnderwerp(r.concept.onderwerp); setTekst(r.concept.tekst); setKloptWel(false); }
            setSchrijven(true); setWens('');
        });
    };
    const zetTerug = () => {
        if (!gekozen) return;
        const m = gekozen;
        void doe('terug', () => a.terugOpen(m.id), () => {
            const weerOpen = (x: MailRij): MailRij => (x.id === m.id ? { ...x, status: 'open', afgehandeld_hoe: null } : x);
            setMails((alle) => (alle.some((x) => x.id === m.id) ? alle.map(weerOpen) : [weerOpen(m), ...alle]));
            setGevonden((g) => (g ? g.map(weerOpen) : g));
            setLos((l) => (l ? weerOpen(l) : l));
            toast('Staat weer bij wachtend', 'success');
            void herlaad();
        });
    };
    const verplaatsNaar = (map: string) => {
        if (!gekozen || map === gekozen.map) return;
        const m = gekozen;
        void doe('map', () => a.verplaatsMail(m.id, map), () => {
            setMails((alle) => alle.map((x) => (x.id === m.id ? { ...x, map: map as Map, map_reden: 'Door jou hier gezet' } : x)));
            toast(`Naar ${MAPNAAM[map as Map]}. Mail van ${m.van_email} komt daar voortaan.`, 'success');
        });
    };
    const zoekNu = async () => {
        if (zoek.trim().length < 2) { setGevonden(null); return; }
        setBezig('zoek');
        const r = await a.zoekMail(zoek);
        setBezig(null);
        if (r.ok === false) { toast(r.fout, 'error'); if (r.koppelen) setKoppelen('verlopen'); return; }
        setGevonden(r.mails); sluit();
    };

    /* De eerste pdf en de plaatjes staan direct in beeld; de rest opent via de link. */
    const tonen = useMemo(() => {
        if (!open || !gekozenId) return [];
        const pdf = open.bijlagen.find((b) => b.teOpenen && b.soort === 'application/pdf');
        const plaatjes = open.bijlagen.filter((b) => b.teOpenen && b.soort.startsWith('image/')).slice(0, 4);
        return [...(pdf ? [pdf] : []), ...plaatjes].map((b) => ({ ...b, haal: () => a.haalBijlage(gekozenId, b.deel) }));
    }, [a, open, gekozenId]);
    const aantalPdf = open?.bijlagen.filter((b) => b.soort === 'application/pdf').length ?? 0;
    const factuur = factuurBlok(gekozen ?? { factuur_bedrag_cents: null, factuur_gelezen_at: null }, open?.bijlagen.length ?? 0);
    const isOpen = gekozen?.status !== 'afgehandeld';
    /* Een concept met een open plek gaat niet de deur uit: BBQ Architect vult geen prijzen of allergenen zelf in. */
    const nogInvullen = heeftOpenPlek(tekst) || heeftOpenPlek(onderwerp);
    const naamVan = (id: Weergave) => (id === 'vragen' ? vragenNaam : MAPPEN.find((x) => x.id === id)!.naam);

    return (
        <div className={'mailscherm' + (gekozenId ? ' heeft-open' : '')}>
            <header className="m-top">
                <div className="m-groet">
                    <h1 suppressHydrationWarning>{groet.kop}</h1>
                    <p className="m-zacht">{eersteKeer ? 'Je mail wordt opgehaald. De eerste keer duurt dat even.' : onderweg ? `Je mail komt binnen, de nieuwste eerst. Nog ${onderweg} te gaan; wat er al staat kun je gewoon openen.` : nietOpgehaald ? 'Je mail ophalen is niet gelukt. Druk op Vernieuwen om het opnieuw te proberen.' : nogGeenMail ? 'Koppel je Gmail om je mail hier te lezen en te versturen.' : koppelen ? 'Koppel je Gmail opnieuw om nieuwe mail op te halen en te versturen.' : groet.zin}</p>
                </div>
                <div className="m-kaart m-balk" role="status" aria-label="Vandaag afgehandeld">
                    <span className="m-kop">Vandaag afgehandeld</span>
                    <div className="m-balk-spoor"><div className="m-balk-vul" style={{ width: `${balk.procent}%` }} /></div>
                    <span style={{ fontWeight: 600 }}>{balk.tekst}</span>
                </div>
            </header>

            <div className="m-top">
                <form className="m-zoek" onSubmit={(e) => { e.preventDefault(); void zoekNu(); }} role="search">
                    <Search size={16} aria-hidden />
                    <input value={zoek} onChange={(e) => { setZoek(e.target.value); if (!e.target.value) setGevonden(null); }} placeholder="Zoek in al je mail" aria-label="Zoek in al je mail" />
                    {bezig === 'zoek' && <Loader2 size={16} className="m-draai" aria-label="Zoeken" />}
                </form>
                <Button variant="ghost" icon={<RefreshCw size={16} />} loading={ophalen} onClick={() => void haalOp(true)} disabled={!!koppelen}>
                    {ophalen ? 'Mail ophalen' : 'Vernieuwen'}
                </Button>
                <Button variant="ghost" icon={<PenLine size={16} />} onClick={() => setNieuw(true)} disabled={!!koppelen || !vanAdres}>Nieuwe mail</Button>
            </div>

            {koppelen && <KoppelKaart waarom={koppelen} />}

            <div className={'m-vlakken' + (gekozenId ? ' detail' : '')}>
                <nav className="m-kaart m-mappen" aria-label="Mapjes">
                    {MAPPEN.map((m) => {
                        const aantal = m.id === 'belangrijk' ? openBelangrijk : m.id === 'verstuurd' ? 0 : telling[m.id as Map];
                        return (
                            <span key={m.id} style={{ display: 'contents' }}>
                                {(m.id === 'verstuurd') && <span className="m-streep" />}
                                <button type="button" className={'m-map' + (weergave === m.id && !gevonden ? ' aan' : '')} aria-current={weergave === m.id && !gevonden ? 'page' : undefined}
                                    onClick={() => { setWeergave(m.id); setGevonden(null); setZoek(''); sluit(); }}>
                                    <span className="m-ic"><m.icoon size={15} /></span>{naamVan(m.id)}
                                    {aantal > 0 && <span className="m-tel">{aantal}</span>}
                                </button>
                            </span>
                        );
                    })}
                    <span className="m-streep" />
                    <Link className="m-map" href="/mailbox?tab=schrijfstijl"><span className="m-ic"><Tags size={15} /></span>Schrijfstijl en templates</Link>
                </nav>

                <section className="m-kaart m-lijst" aria-label="Mails">
                    <div className="m-lijst-kop">
                        <h2>{gevonden ? `Gevonden voor "${zoek}"` : naamVan(weergave)}</h2>
                        <span className="m-zacht">{lijst.length}</span>
                    </div>
                    <div className="m-rijen">
                        {lijst.length === 0 && (
                            <div className="m-leeg">
                                {(eersteKeer || onderweg > 0) && !gevonden ? <Loader2 size={22} className="m-draai" /> : nogGeenMail || nietOpgehaald ? <Inbox size={22} /> : <Check size={22} />}
                                <strong style={{ color: 'var(--m-tekst)' }}>{gevonden ? 'Niets gevonden' : eersteKeer ? 'Je mail wordt opgehaald…' : onderweg ? 'Hier staat nog niets' : nietOpgehaald ? 'Je mail is nog niet opgehaald' : nogGeenMail ? 'Na het koppelen staat je mail hier.' : weergave === 'belangrijk' ? 'Inbox leeg. Tijd voor de smoker.' : 'Niets hier'}</strong>
                                {gevonden ? null : eersteKeer ? <span>De eerste keer duurt dat even.</span> : onderweg ? <span>Er komt nog mail binnen: nog {onderweg} te gaan.</span> : nietOpgehaald ? <span>Druk op Vernieuwen om het opnieuw te proberen.</span> : ophalen && <span>Mail wordt opgehaald…</span>}
                            </div>
                        )}
                        {lijst.map((m) => (
                            <button type="button" key={m.id} className={'m-rij' + (m.id === gekozenId ? ' aan' : '')} onClick={() => void kies(m)}>
                                <span className="m-rij-boven">
                                    <span className="m-rij-van">{m.map === 'verstuurd' ? `Aan ${m.aan.replace(/<[^>]+>/g, '').trim() || m.aan}` : (m.van_naam ?? m.van_email)}</span>
                                    {m.heeft_bijlage && <Paperclip size={13} aria-label="Met bijlage" />}
                                    <span className="m-rij-tijd" suppressHydrationWarning>{wanneer(m.ontvangen_at)}</span>
                                </span>
                                <span className="m-rij-ond">{m.onderwerp || '(geen onderwerp)'}</span>
                                <span className="m-rij-stuk">{m.stukje}</span>
                                {(weergave === 'belangrijk' || gevonden) && (
                                    <span className="m-regel">
                                        <span className="m-pil">{m.map === 'vragen' ? vragenNaam : MAPNAAM[m.map]}</span>
                                        {m.map === 'facturen' && m.factuur_bedrag_cents != null && <span className="m-pil">{formatEur(m.factuur_bedrag_cents / 100)}</span>}
                                        {gevonden && m.status === 'afgehandeld' && m.map !== 'verstuurd' && <span className="m-pil">Afgehandeld</span>}
                                    </span>
                                )}
                            </button>
                        ))}
                    </div>
                </section>

                <article className="m-kaart m-open" aria-label="Geopende mail">
                    {!gekozen && <div className="m-leeg" style={{ margin: 'auto' }}><Inbox size={22} /><span>Kies een mail om hem te lezen.</span></div>}
                    {gekozen && (
                        <>
                            <div className="m-open-kop">
                                <Button variant="ghost" size="sm" className="m-terug" icon={<ArrowLeft size={15} />} style={{ alignSelf: 'flex-start' }} onClick={sluit}>Terug</Button>
                                <h2>{gekozen.onderwerp || '(geen onderwerp)'}</h2>
                                <div className="m-regel m-zacht">
                                    <strong style={{ color: 'var(--m-tekst)' }}>{gekozen.van_naam ?? gekozen.van_email}</strong>
                                    {gekozen.van_naam && <span>{gekozen.van_email}</span>}
                                    <span>· {wanneerLang(gekozen.ontvangen_at)}</span>
                                </div>
                                <div className="m-regel">
                                    {gekozen.map !== 'verstuurd' && (
                                        <label className="m-pil" title={gekozen.map_reden ?? undefined}>
                                            <span className="m-zacht">Mapje</span>
                                            <select value={gekozen.map} onChange={(e) => verplaatsNaar(e.target.value)} disabled={!!bezig} aria-label="Ander mapje kiezen"
                                                style={{ border: 0, background: 'none', font: 'inherit', color: 'inherit', cursor: 'pointer' }}>
                                                {VERPLAATSBAAR.map((v) => <option key={v} value={v}>{v === 'vragen' ? vragenNaam : MAPNAAM[v]}</option>)}
                                            </select>
                                        </label>
                                    )}
                                    {open?.buren.map((b) => <Link key={b.soort + b.label} className="m-pil" href={b.href}><span className="m-zacht">{b.soort}</span> {b.label}</Link>)}
                                </div>
                                {gekozen.map_reden && gekozen.map !== 'verstuurd' && <p className="m-zacht" style={{ fontSize: 12 }}>{gekozen.map_reden}</p>}
                            </div>

                            <div className="m-lijf">
                                {laden && <div className="m-leeg"><Loader2 size={20} className="m-draai" /><span>Mail wordt geladen…</span></div>}
                                {openFout && <div className="m-fout">{openFout}</div>}
                                {open && (
                                    <>
                                        {gekozen.map === 'facturen' && (
                                            <div className="m-factuur">
                                                <div>
                                                    <p className="m-kop">{factuur.kop}</p>
                                                    {gekozen.factuur_bedrag_cents != null && factuur.melding == null
                                                        ? <p className="m-getal">{formatEur(gekozen.factuur_bedrag_cents / 100)}</p>
                                                        : <p style={{ fontWeight: 600 }}>{factuur.melding}</p>}
                                                    {factuur.uitleg && <p className="m-zacht">{factuur.uitleg}</p>}
                                                    {gekozen.factuur_datum && <p className="m-zacht">Factuurdatum {dagLang(gekozen.factuur_datum)}</p>}
                                                    {aantalPdf > 1 && <p className="m-zacht">Er zitten {aantalPdf} pdf’s bij. Het bedrag komt uit de eerste; ze gaan alle {aantalPdf} naar het bonnenkistje.</p>}
                                                </div>
                                                {isOpen && (
                                                    <div className="m-regel" style={{ marginLeft: 'auto' }}>
                                                        {factuur.naarKistje && <Button icon={<Receipt size={16} />} loading={bezig === 'kistje'} onClick={kistje} disabled={!!bezig}>Naar bonnenkistje</Button>}
                                                        <Button variant="ghost" icon={<Banknote size={16} />} onClick={() => handel('betaald', 'Afgevinkt als betaald')} disabled={!!bezig}>Is al betaald</Button>
                                                    </div>
                                                )}
                                            </div>
                                        )}

                                        <div className="m-tekst">{open.tekst || gekozen.stukje}</div>

                                        {open.bijlagen.length > 0 && (
                                            <div className="m-regel">
                                                {open.bijlagen.map((b) => b.teOpenen
                                                    ? <a key={b.deel} className="m-pil" href={a.bijlageLink(gekozen.id, b.deel)} target="_blank" rel="noreferrer"><Paperclip size={12} /> {b.naam}</a>
                                                    : <a key={b.deel} className="m-pil" href={a.bijlageLink(gekozen.id, b.deel)} download={b.naam} title="Downloaden"><Download size={12} /> {b.naam}</a>)}
                                            </div>
                                        )}
                                        {tonen.map((b) => <BijlageKijker key={gekozen.id + b.deel} naam={b.naam} soort={b.soort} haal={b.haal} />)}

                                        {open.gesprek.length > 0 && (
                                            <details>
                                                <summary className="m-zacht" style={{ cursor: 'pointer' }}>Eerder in dit gesprek ({open.gesprek.length})</summary>
                                                <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 10 }}>
                                                    {open.gesprek.map((g, i) => (
                                                        <div key={i} className={'m-eerder' + (g.vanMij ? ' mij' : '')}><strong>{g.van}</strong> · {wanneer(g.wanneer)}{'\n'}{g.tekst}</div>
                                                    ))}
                                                </div>
                                            </details>
                                        )}

                                        {!isOpen && gekozen.map !== 'verstuurd' && (
                                            <div className="m-regel">
                                                <span className="m-zacht">{AFGEHANDELD[gekozen.afgehandeld_hoe ?? ''] ?? 'Afgehandeld.'}</span>
                                                <Button variant="ghost" icon={<Undo2 size={16} />} loading={bezig === 'terug'} onClick={zetTerug} disabled={!!bezig}>Zet terug bij wachtend</Button>
                                            </div>
                                        )}

                                        {isOpen && gekozen.map !== 'verstuurd' && !schrijven && (
                                            <div className="m-regel">
                                                <Button variant="ghost" icon={<PenLine size={16} />} onClick={() => setSchrijven(true)}>Antwoorden</Button>
                                                <Button variant="ghost" icon={<Sparkles size={16} />} loading={bezig === 'schrijf'} onClick={herschrijf} disabled={!!bezig}>Laat een antwoord schrijven</Button>
                                                {gekozen.map !== 'facturen' && (
                                                    <Button variant="ghost" icon={<Check size={16} />} onClick={() => handel(gekozen.map === 'overig' ? 'gelezen' : 'klaar', 'Afgehandeld')} disabled={!!bezig}>
                                                        {gekozen.map === 'overig' ? 'Gelezen' : 'Klaar zonder antwoord'}
                                                    </Button>
                                                )}
                                            </div>
                                        )}

                                        {isOpen && schrijven && (
                                            <div className="m-concept">
                                                <p className="m-kop">{open.concept ? 'Antwoord staat klaar' : 'Jouw antwoord'}</p>
                                                <p className="m-zacht" style={{ fontSize: 13 }}>Aan <strong style={{ color: 'var(--m-tekst)' }}>{gekozen.van_naam ? `${gekozen.van_naam} · ${gekozen.van_email}` : gekozen.van_email}</strong></p>
                                                {open.concept?.vragen && <div className="m-let"><strong>Nog nakijken:</strong> {open.concept.vragen}</div>}
                                                <input className="m-veld" value={onderwerp} onChange={(e) => setOnderwerp(e.target.value)} aria-label="Onderwerp" />
                                                <textarea className="m-veld" value={tekst} onChange={(e) => setTekst(e.target.value)} aria-label="Antwoord" placeholder="Typ je antwoord, of laat er een schrijven." />
                                                {open.concept?.steunt_op && <p className="m-zacht" style={{ fontSize: 13 }}><Sparkles size={12} style={{ verticalAlign: -1 }} /> {open.concept.steunt_op}</p>}
                                                {nogInvullen && <div className="m-let">Vul eerst in wat nog tussen [haken] staat. Daarna kun je versturen.</div>}
                                                {open.controle?.tonen && keuring && <ControleRegel keuring={keuring} kloptWel={kloptWel} zegKlopt={() => setKloptWel(true)} />}
                                                <div className="m-regel">
                                                    <input className="m-veld" style={{ flex: '1 1 200px', width: 'auto' }} value={wens} onChange={(e) => setWens(e.target.value)} placeholder="Anders schrijven: korter, vraag naar allergieën…" aria-label="Aanwijzing voor een nieuw concept"
                                                        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); herschrijf(); } }} />
                                                    <Button variant="ghost" icon={<Sparkles size={16} />} loading={bezig === 'schrijf'} onClick={herschrijf} disabled={!!bezig}>Anders schrijven</Button>
                                                </div>
                                                <div className="m-regel">
                                                    <label className="m-zacht" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>Van
                                                        <select className="m-veld" style={{ width: 'auto', padding: '6px 8px' }} value={vanAdres ?? ''} onChange={(e) => setVanAdres(e.target.value)} aria-label="Versturen vanaf">
                                                            {adressen.map((a) => <option key={a.adres} value={a.adres}>{a.adres}</option>)}
                                                        </select>
                                                    </label>
                                                    <span style={{ marginLeft: 'auto' }} />
                                                    {gekozen.map !== 'facturen' && <Button variant="ghost" icon={<Check size={16} />} onClick={() => handel(gekozen.map === 'overig' ? 'gelezen' : 'klaar', 'Afgehandeld')} disabled={!!bezig}>{gekozen.map === 'overig' ? 'Gelezen' : 'Klaar zonder antwoord'}</Button>}
                                                    <Button icon={<Send size={16} />} loading={bezig === 'verstuur'} onClick={stuur} disabled={!!bezig || !tekst.trim() || !onderwerp.trim() || !vanAdres || nogInvullen}>Versturen</Button>
                                                </div>
                                            </div>
                                        )}
                                    </>
                                )}
                            </div>
                        </>
                    )}
                </article>
            </div>

            {nieuw && vanAdres && <NieuweMailLade klaargezet={concept} acties={a} adressen={adressen} vanAdres={vanAdres} sluit={(verstuurd) => {
                setNieuw(false); setConcept(null);
                if (!verstuurd) return;
                void haalOp(false);
                /* Onthouden dat er gevraagd of besteld is, dan staat hij niet meer op de lijst. */
                void naVersturen(concept, verstuurd, toast);
            }} />}
        </div>
    );
}
