'use client';

// Het mailscherm: mapjes, lijst en de geopende mail. Versturen gebeurt alleen na een klik op Versturen.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Banknote, Check, FileText, Inbox, Loader2, MessageCircleQuestion, Paperclip, PenLine, Receipt, RefreshCw, Search, Send, Sparkles, Star, Tags, UserPlus, Archive } from 'lucide-react';
import { useToast } from '@/components/Toast';
import { formatEur } from '@/lib/format';
import { begroeting, lijstVoor, voortgang, wanneerKort, wanneerLang, type Weergave } from '@/lib/mail/scherm';
import type { Map } from '@/lib/mail/sorteer';
import { afhandelen, andersSchrijven, eenMail, laadLijst, leesMail, naarKistje, ongedaan, vanAdressen, verplaatsMail, verstuur, zoekMail, type MailRij, type OpenMail } from '../acties';
import KoppelKaart, { type KoppelWaarom } from './KoppelKaart';
import NieuweMailLade from './NieuweMailLade';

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

const wanneer = (iso: string) => wanneerKort(iso, new Date());
const dagLang = (iso: string) => new Intl.DateTimeFormat('nl-NL', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(iso + 'T12:00:00Z'));

interface Props { begin: MailRij[]; afgehandeldVandaag: number; naam: string | null; koppelen: KoppelWaarom | null; vragenNaam: string; openMail?: string | null }

export default function MailScherm({ begin, afgehandeldVandaag: beginAf, naam, koppelen: beginKoppelen, vragenNaam, openMail }: Props) {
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
    const [bezig, setBezig] = useState<string | null>(null);
    const [koppelen, setKoppelen] = useState<KoppelWaarom | null>(beginKoppelen);
    const [ophalen, setOphalen] = useState(false);
    const [adressen, setAdressen] = useState<{ adres: string; naam: string | null }[]>([]);
    const [vanAdres, setVanAdres] = useState<string | null>(null);
    const [zoek, setZoek] = useState('');
    const [gevonden, setGevonden] = useState<MailRij[] | null>(null);
    const [nieuw, setNieuw] = useState(false);
    const [los, setLos] = useState<MailRij | null>(null);
    const gestart = useRef(false);

    const herlaad = useCallback(async () => {
        const r = await laadLijst();
        if (r.ok === false) return;
        setMails(r.mails);
        setAfVandaag(r.afgehandeldVandaag);
    }, []);

    const haalOp = useCallback(async (metMelding: boolean) => {
        setOphalen(true);
        try {
            const res = await fetch('/api/mail/vernieuw', { method: 'POST' });
            const j = await res.json().catch(() => null) as { koppelen?: KoppelWaarom; error?: string; nieuw?: number; ok?: boolean } | null;
            if (j?.koppelen) { setKoppelen(j.koppelen); return; }
            if (!res.ok || !j?.ok) { if (metMelding) toast(j?.error ?? 'Mail ophalen is niet gelukt.', 'error'); return; }
            setKoppelen(null);
            await herlaad();
            if (metMelding) toast(j.nieuw ? `${j.nieuw} nieuwe ${j.nieuw === 1 ? 'mail' : 'mails'}` : 'Geen nieuwe mail', 'success');
            /* Facturen uitlezen op de achtergrond; pas daarna staat het bedrag erbij. */
            const f = await fetch('/api/mail/facturen', { method: 'POST' }).then((x) => x.json()).catch(() => null) as { gelezen?: number } | null;
            if (f?.gelezen) await herlaad();
        } finally { setOphalen(false); }
    }, [herlaad, toast]);

    useEffect(() => {
        if (gestart.current || beginKoppelen) return;
        gestart.current = true;
        void haalOp(false);
        void vanAdressen().then((r) => { if (r.ok) { setAdressen(r.adressen); setVanAdres(r.gekozen); } });
    }, [haalOp, beginKoppelen]);

    const telling = useMemo(() => {
        const t: Record<Map, number> = { aanvragen: 0, offertes: 0, facturen: 0, vragen: 0, overig: 0, verstuurd: 0 };
        for (const m of mails) if (m.status !== 'afgehandeld' && m.map !== 'verstuurd') t[m.map]++;
        return t;
    }, [mails]);
    const openBelangrijk = telling.aanvragen + telling.offertes + telling.facturen + telling.vragen;
    const balk = voortgang(afVandaag, openBelangrijk);
    const groet = begroeting(new Date(), naam, telling);
    const lijst = gevonden ?? lijstVoor(mails, weergave);
    const gekozen = (gevonden ?? mails).find((m) => m.id === gekozenId) ?? (los?.id === gekozenId ? los : null);

    const kies = useCallback(async (m: MailRij) => {
        setGekozenId(m.id); setOpen(null); setOpenFout(null); setLaden(true); setSchrijven(false); setWens('');
        const r = await leesMail(m.id);
        setLaden(false);
        if (r.ok === false) { setOpenFout(r.fout); if ('koppelen' in r && r.koppelen) setKoppelen('verlopen'); return; }
        setOpen(r);
        setOnderwerp(r.concept?.onderwerp ?? (/^re:/i.test(m.onderwerp) ? m.onderwerp : `Re: ${m.onderwerp}`));
        setTekst(r.concept?.tekst ?? '');
        setSchrijven(!!r.concept);
    }, []);

    /* Link vanaf een klantpagina (/mailbox?mail=…): die mail direct open, ook als hij al afgehandeld is. */
    const geopendVanLink = useRef(false);
    useEffect(() => {
        if (!openMail || geopendVanLink.current) return;
        geopendVanLink.current = true;
        const inLijst = begin.find((m) => m.id === openMail);
        if (inLijst) { void kies(inLijst); return; }
        void eenMail(openMail).then((m) => { if (m) { setLos(m); void kies(m); } });
    }, [openMail, begin, kies]);

    /** Na afhandelen: uit de lijst, de volgende mail open, en een melding met Ongedaan maken. */
    const weg = useCallback((m: MailRij, melding: string, kanTerug: boolean) => {
        const volgende = lijst[lijst.findIndex((x) => x.id === m.id) + 1] ?? null;
        setMails((alle) => alle.map((x) => (x.id === m.id ? { ...x, status: 'afgehandeld' as const } : x)));
        if (m.map !== 'overig') setAfVandaag((n) => n + 1);
        setGekozenId(null); setOpen(null);
        if (volgende && !gevonden) void kies(volgende);
        if (!kanTerug) { toast(melding, 'success'); return; }
        toast({ message: melding, type: 'success', duration: 6000, undo: { label: 'Ongedaan maken', onUndo: () => { void ongedaan(m.id).then((r) => { if (r.ok === false) toast(r.fout, 'error'); void herlaad(); }); } } });
    }, [lijst, gevonden, kies, toast, herlaad]);

    const doe = async (wat: string, f: () => Promise<{ ok: boolean; fout?: string; koppelen?: boolean }>, klaar: () => void) => {
        if (bezig) return;
        setBezig(wat);
        try {
            const r = await f();
            if (!r.ok) { toast(r.fout ?? 'Dat is niet gelukt.', 'error'); if (r.koppelen) setKoppelen('verlopen'); return; }
            klaar();
        } finally { setBezig(null); }
    };

    const stuur = () => {
        if (!gekozen || !vanAdres) return;
        const m = gekozen;
        void doe('verstuur', () => verstuur({ mailId: m.id, onderwerp, tekst, vanAdres }), () => weg(m, `Verstuurd aan ${m.van_naam ?? m.van_email}`, false));
    };
    const handel = (hoe: 'klaar' | 'gelezen' | 'betaald', melding: string) => {
        if (!gekozen) return;
        const m = gekozen;
        void doe(hoe, () => afhandelen(m.id, hoe), () => weg(m, melding, true));
    };
    const kistje = () => {
        if (!gekozen) return;
        const m = gekozen;
        void doe('kistje', () => naarKistje(m.id), () => weg(m, 'Staat in het bonnenkistje', true));
    };
    const herschrijf = () => {
        if (!gekozen) return;
        const m = gekozen;
        setBezig('schrijf');
        void andersSchrijven(m.id, wens).then((r) => {
            setBezig(null);
            if (r.ok === false) { toast(r.fout, 'error'); if (r.koppelen) setKoppelen('verlopen'); return; }
            if (r.concept) { setOpen((o) => (o ? { ...o, concept: r.concept } : o)); setOnderwerp(r.concept.onderwerp); setTekst(r.concept.tekst); }
            setSchrijven(true); setWens('');
        });
    };
    const verplaatsNaar = (map: string) => {
        if (!gekozen || map === gekozen.map) return;
        const m = gekozen;
        void doe('map', () => verplaatsMail(m.id, map), () => {
            setMails((alle) => alle.map((x) => (x.id === m.id ? { ...x, map: map as Map, map_reden: 'Door jou hier gezet' } : x)));
            toast(`Naar ${MAPNAAM[map as Map]}. Mail van ${m.van_email} komt daar voortaan.`, 'success');
        });
    };
    const zoekNu = async () => {
        if (zoek.trim().length < 2) { setGevonden(null); return; }
        setBezig('zoek');
        const r = await zoekMail(zoek);
        setBezig(null);
        if (r.ok === false) { toast(r.fout, 'error'); if (r.koppelen) setKoppelen('verlopen'); return; }
        setGevonden(r.mails); setGekozenId(null); setOpen(null);
    };

    const pdf = open?.bijlagen.find((b) => b.teOpenen && b.soort === 'application/pdf');
    const plaatjes = open?.bijlagen.filter((b) => b.teOpenen && b.soort.startsWith('image/')) ?? [];
    const isOpen = gekozen?.status !== 'afgehandeld';
    const naamVan = (id: Weergave) => (id === 'vragen' ? vragenNaam : MAPPEN.find((x) => x.id === id)!.naam);

    return (
        <div className="mailscherm">
            <header className="m-top">
                <div className="m-groet">
                    <h1>{groet.kop}</h1>
                    <p className="m-zacht">{koppelen ? 'Koppel je Gmail om je mail hier te lezen en te versturen.' : groet.zin}</p>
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
                <button type="button" className="m-knop" onClick={() => void haalOp(true)} disabled={ophalen || !!koppelen}>
                    {ophalen ? <Loader2 size={16} className="m-draai" /> : <RefreshCw size={16} />} {ophalen ? 'Mail ophalen' : 'Vernieuwen'}
                </button>
                <button type="button" className="m-knop" onClick={() => setNieuw(true)} disabled={!!koppelen || !vanAdres}><PenLine size={16} /> Nieuwe mail</button>
                <Link className="m-knop" href="/mailbox?tab=schrijfstijl"><Tags size={16} /> Schrijfstijl en templates</Link>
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
                                    onClick={() => { setWeergave(m.id); setGevonden(null); setZoek(''); setGekozenId(null); setOpen(null); }}>
                                    <span className="m-ic"><m.icoon size={15} /></span>{naamVan(m.id)}
                                    {aantal > 0 && <span className="m-tel">{aantal}</span>}
                                </button>
                            </span>
                        );
                    })}
                </nav>

                <section className="m-kaart m-lijst" aria-label="Mails">
                    <div className="m-lijst-kop">
                        <h2>{gevonden ? `Gevonden voor "${zoek}"` : naamVan(weergave)}</h2>
                        <span className="m-zacht">{lijst.length}</span>
                    </div>
                    <div className="m-rijen">
                        {lijst.length === 0 && (
                            <div className="m-leeg">
                                <Check size={22} />
                                <strong style={{ color: 'var(--m-tekst)' }}>{gevonden ? 'Niets gevonden' : weergave === 'belangrijk' ? 'Inbox leeg. Tijd voor de smoker.' : 'Niets hier'}</strong>
                                {ophalen && <span>Mail wordt opgehaald…</span>}
                            </div>
                        )}
                        {lijst.map((m) => (
                            <button type="button" key={m.id} className={'m-rij' + (m.id === gekozenId ? ' aan' : '')} onClick={() => void kies(m)}>
                                <span className="m-rij-boven">
                                    <span className="m-rij-van">{m.map === 'verstuurd' ? `Aan ${m.aan.replace(/<[^>]+>/g, '').trim() || m.aan}` : (m.van_naam ?? m.van_email)}</span>
                                    {m.heeft_bijlage && <Paperclip size={13} aria-label="Met bijlage" />}
                                    <span className="m-rij-tijd">{wanneer(m.ontvangen_at)}</span>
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
                                <button type="button" className="m-knop klein m-terug" style={{ alignSelf: 'flex-start' }} onClick={() => { setGekozenId(null); setOpen(null); }}><ArrowLeft size={15} /> Terug</button>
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
                                                    <p className="m-kop">Uit de pdf gelezen</p>
                                                    {gekozen.factuur_bedrag_cents != null
                                                        ? <p className="m-getal">{formatEur(gekozen.factuur_bedrag_cents / 100)}</p>
                                                        : <p style={{ fontWeight: 600 }}>{gekozen.factuur_gelezen_at ? 'Bedrag niet gevonden in de pdf' : 'Bedrag nog niet gelezen'}</p>}
                                                    {gekozen.factuur_datum && <p className="m-zacht">Factuurdatum {dagLang(gekozen.factuur_datum)}</p>}
                                                </div>
                                                {isOpen && (
                                                    <div className="m-regel" style={{ marginLeft: 'auto' }}>
                                                        <button type="button" className="m-knop hoofd" onClick={kistje} disabled={!!bezig}>{bezig === 'kistje' ? <Loader2 size={16} className="m-draai" /> : <Receipt size={16} />} Naar bonnenkistje</button>
                                                        <button type="button" className="m-knop" onClick={() => handel('betaald', 'Afgevinkt als betaald')} disabled={!!bezig}><Banknote size={16} /> Is al betaald</button>
                                                    </div>
                                                )}
                                            </div>
                                        )}

                                        <div className="m-tekst">{open.tekst || gekozen.stukje}</div>

                                        {open.bijlagen.length > 0 && (
                                            <div className="m-regel">
                                                {open.bijlagen.map((b) => b.teOpenen
                                                    ? <a key={b.deel} className="m-pil" href={`/api/mail/bijlage/${gekozen.id}/${b.deel}`} target="_blank" rel="noreferrer"><Paperclip size={12} /> {b.naam}</a>
                                                    : <span key={b.deel} className="m-pil" title="Dit soort bestand kan hier niet geopend worden"><Paperclip size={12} /> {b.naam}</span>)}
                                            </div>
                                        )}
                                        {pdf && <iframe className="m-pdf" title={pdf.naam} src={`/api/mail/bijlage/${gekozen.id}/${pdf.deel}`} />}
                                        {plaatjes.map((p) => (
                                            /* eslint-disable-next-line @next/next/no-img-element */
                                            <img key={p.deel} className="m-plaatje" alt={p.naam} src={`/api/mail/bijlage/${gekozen.id}/${p.deel}`} />
                                        ))}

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

                                        {isOpen && gekozen.map !== 'verstuurd' && !schrijven && (
                                            <div className="m-regel">
                                                <button type="button" className="m-knop" onClick={() => setSchrijven(true)}><PenLine size={16} /> Antwoorden</button>
                                                <button type="button" className="m-knop" onClick={herschrijf} disabled={!!bezig}>{bezig === 'schrijf' ? <Loader2 size={16} className="m-draai" /> : <Sparkles size={16} />} Laat een antwoord schrijven</button>
                                                {gekozen.map !== 'facturen' && (
                                                    <button type="button" className="m-knop" onClick={() => handel(gekozen.map === 'overig' ? 'gelezen' : 'klaar', 'Afgehandeld')} disabled={!!bezig}>
                                                        <Check size={16} /> {gekozen.map === 'overig' ? 'Gelezen' : 'Klaar zonder antwoord'}
                                                    </button>
                                                )}
                                            </div>
                                        )}

                                        {isOpen && schrijven && (
                                            <div className="m-concept">
                                                <p className="m-kop">{open.concept ? 'Antwoord staat klaar' : 'Jouw antwoord'}</p>
                                                {open.concept?.vragen && <div className="m-let"><strong>Nog nakijken:</strong> {open.concept.vragen}</div>}
                                                <input className="m-veld" value={onderwerp} onChange={(e) => setOnderwerp(e.target.value)} aria-label="Onderwerp" />
                                                <textarea className="m-veld" value={tekst} onChange={(e) => setTekst(e.target.value)} aria-label="Antwoord" placeholder="Typ je antwoord, of laat er een schrijven." />
                                                {open.concept?.steunt_op && <p className="m-zacht" style={{ fontSize: 13 }}><Sparkles size={12} style={{ verticalAlign: -1 }} /> {open.concept.steunt_op}</p>}
                                                {tekst.includes('[in te vullen') && <div className="m-let">Er staat nog iets tussen [haken] dat je moet invullen.</div>}
                                                <div className="m-regel">
                                                    <input className="m-veld" style={{ flex: '1 1 200px', width: 'auto' }} value={wens} onChange={(e) => setWens(e.target.value)} placeholder="Anders schrijven: korter, vraag naar allergieën…" aria-label="Aanwijzing voor een nieuw concept"
                                                        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); herschrijf(); } }} />
                                                    <button type="button" className="m-knop" onClick={herschrijf} disabled={!!bezig}>{bezig === 'schrijf' ? <Loader2 size={16} className="m-draai" /> : <Sparkles size={16} />} Anders schrijven</button>
                                                </div>
                                                <div className="m-regel">
                                                    <label className="m-zacht" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>Van
                                                        <select className="m-veld" style={{ width: 'auto', padding: '6px 8px' }} value={vanAdres ?? ''} onChange={(e) => setVanAdres(e.target.value)} aria-label="Versturen vanaf">
                                                            {adressen.map((a) => <option key={a.adres} value={a.adres}>{a.adres}</option>)}
                                                        </select>
                                                    </label>
                                                    <span style={{ marginLeft: 'auto' }} />
                                                    {gekozen.map !== 'facturen' && <button type="button" className="m-knop" onClick={() => handel(gekozen.map === 'overig' ? 'gelezen' : 'klaar', 'Afgehandeld')} disabled={!!bezig}><Check size={16} /> {gekozen.map === 'overig' ? 'Gelezen' : 'Klaar zonder antwoord'}</button>}
                                                    <button type="button" className="m-knop hoofd" onClick={stuur} disabled={!!bezig || !tekst.trim() || !onderwerp.trim() || !vanAdres}>
                                                        {bezig === 'verstuur' ? <Loader2 size={16} className="m-draai" /> : <Send size={16} />} Versturen
                                                    </button>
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

            {nieuw && vanAdres && <NieuweMailLade adressen={adressen} vanAdres={vanAdres} sluit={(verstuurd) => { setNieuw(false); if (verstuurd) void haalOp(false); }} />}
        </div>
    );
}
