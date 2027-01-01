'use client';

/**
 * De week klaarzetten: links de week in kolommen, rechts de vijf stappen.
 * Alleen beeld. Het kantoor stelt voor; er gebeurt niets zonder een klik.
 */
import { useState } from 'react';
import Link from 'next/link';
import { Check } from 'lucide-react';
import Button from '@/components/Button';
import { Lijst, Melding, Rij, Werkblad, WerkbladKop } from '@/components/werkblad/Werkblad';
import { formatEur } from '@/lib/format';
import { verschilZin } from '@/lib/kantoor/cijfers/rapport';
import { sluitingZin } from '@/lib/kantoor/bestellen/besteltijd';
import { soortDag } from '@/lib/kantoor/dagsoort';
import { duur, gekozenDag, weekbord, type BordRegel } from '@/lib/kantoor/week/bord';
import type { WeekStand } from '@/lib/kantoor/week/laden';
import { STAPPEN_MIST, langeDag, nogVoorbereiden, stapSleutel, uiterlijkBeginnen, type AllergieVraag, type BijnaOp, type Keukenklus, type KlusVoorstel, type WeekOpdracht } from '@/lib/kantoor/week/week';
import { opdrachtTakenHref, type PlanningDag, type PlanningRegel } from '@/lib/planning/planning';
import { hoeveelheidKort } from '@/lib/winkel/voorraad';
import type { VoorbereidTaak } from '../week/actions';
import { telWerk } from '@/lib/kantoor/week/ruimte';
import WeekRuimte from './WeekRuimte';
import s from './werk.module.css';

/** Elke knop geeft null als het gelukt is, anders wat er misging. */
export interface WeekActies {
    /** `stappen`: de dag per kleine taak, als de klus uit stappen bestaat. */
    verdeel: (klussen: { sleutel: string; dag: string | null; stappen?: { nr: number; dag: string }[] }[]) => Promise<string | null>;
    /** Welke taken er bij een opdracht zouden komen; er wordt niets bewaard. */
    bekijk: (eventId: number) => Promise<{ data: VoorbereidTaak[] } | { error: string }>;
    /** `gezien`: de taken die hij net bekeek; is er iets veranderd, dan gebeurt er niets. */
    bereidVoor: (eventId: number, gezien: VoorbereidTaak[]) => Promise<string | null>;
    /** Wat eerder niet nodig was weer voorstellen. */
    opnieuw: () => Promise<string | null>;
    klusKlaar: (id: number, klaar: boolean) => Promise<string | null>;
    opLijst: (productId: string, aantal: number) => Promise<string | null>;
    gevraagd: (orderId: number) => Promise<string | null>;
}

const zacht = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
const DAG = new Intl.DateTimeFormat('nl-NL', { timeZone: 'UTC', weekday: 'long' });
const DATUM = new Intl.DateTimeFormat('nl-NL', { timeZone: 'UTC', day: 'numeric', month: 'long' });
const om12 = (dag: string) => new Date(`${dag}T12:00:00Z`);
const producten = (n: number) => `${n} ${n === 1 ? 'product' : 'producten'}`;
const hoofdletter = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** Eén knop tegelijk: `doe` houdt bij welke loopt en wat er misging. */
function useKnop() {
    const [bezig, setBezig] = useState<string | null>(null);
    const [fout, setFout] = useState<{ waar: string; tekst: string } | null>(null);
    const doe = async (waar: string, werk: () => Promise<string | null>) => {
        setBezig(waar); setFout(null);
        const mis = await werk().catch(() => 'Dat lukte niet. Kijk of je internet hebt.');
        if (mis) setFout({ waar, tekst: mis });
        setBezig(null);
        return !mis;
    };
    return { bezig, fout, doe };
}
const Fout = ({ f, waar }: { f: { waar: string; tekst: string } | null; waar: string }) => (f?.waar === waar ? <p className={s.fout} role="alert">{f.tekst}</p> : null);
const Gedaan = ({ children }: { children: React.ReactNode }) => <p className={s.gedaan}><Check aria-hidden /><span>{children}</span></p>;
/** In plaats van een vinkje: we weten het niet. */
const NietGelezen = ({ wat }: { wat: string }) => <p className={s.klein} role="status">{wat} niet gelezen worden. Ververs de pagina om het nog eens te proberen.</p>;

const dagKort = (d: string) => `${DAG.format(om12(d))} ${om12(d).getUTCDate()}`;
const taken = (n: number) => `${n} ${n === 1 ? 'taak' : 'taken'}`;
/** Een onbekende tijd is nooit nul: dan staat er dat hij nog ingevuld moet worden. */
const Duur = ({ d }: { d: string | null }) => (d ? <span>{d}</span> : <span className={s.nog}>tijd nog invullen</span>);

/** De kleine taken van een klus, elk met een eigen dag. */
function KleineTaken({ v, kies, zetKies }: { v: KlusVoorstel; kies: ReadonlyMap<string, string>; zetKies: (sleutel: string, dag: string) => void }) {
    return (
        <><ol className={s.taken}>
            {v.stappen!.map((x) => {
                const dag = gekozenDag(v, kies, x.nr), uiterlijk = uiterlijkBeginnen(x, gekozenDag(v, kies));
                return (
                    <li key={x.nr}>
                        <p>{x.tekst}</p>
                        <div><Duur d={duur(x.minuten)} /><select aria-label={`Dag voor: ${x.tekst}`} value={dag} onChange={(e) => zetKies(stapSleutel(v.sleutel, x.nr), e.target.value)}>{v.dagen.map((d) => <option key={d} value={d}>{dagKort(d)}</option>)}</select></div>
                        {uiterlijk && dag > uiterlijk && <small>{uiterlijk < v.dagen[0] ? 'Volgens de tijden in het recept lukt dit niet meer op tijd.' : `Volgens het recept uiterlijk ${zacht(langeDag(uiterlijk))} beginnen${x.onzeker ? ', of nog eerder' : ''}.`}</small>}
                    </li>
                );
            })}
        </ol>
        {v.stappen!.some((x) => x.minuten === null) && <div className={s.tekst}><p>Waar geen tijd staat, moet je misschien eerder beginnen dan hier staat.</p></div>}</>
    );
}

function Klussen({ voorstellen, klussen, overgeslagen, kies, zetKies, splitsen, acties }: { voorstellen: KlusVoorstel[]; klussen: Keukenklus[]; overgeslagen: number; kies: ReadonlyMap<string, string>; zetKies: (sleutel: string, dag: string) => void; /** false = de stappen waren niet te lezen. */ splitsen: boolean; acties: WeekActies }) {
    const { bezig, fout, doe } = useKnop();
    const zet = (v: KlusVoorstel) => ({ sleutel: v.sleutel, dag: gekozenDag(v, kies), ...(v.stappen ? { stappen: v.stappen.map((x) => ({ nr: x.nr, dag: gekozenDag(v, kies, x.nr) })) } : {}) });
    const n = voorstellen.reduce((som, v) => som + (v.stappen?.length ?? 1), 0), kleine = voorstellen.some((v) => v.stappen);
    return (
        <>
            {voorstellen.map((v) => (
                <div key={v.sleutel} className={`${s.rij} ${v.stappen ? '' : s.naast}`}>
                    <div className={s.tekst}><strong>{v.titel}</strong><p>{v.wat}<br />Wordt {zacht(langeDag(v.ophaaldag))} opgehaald</p><Fout f={fout} waar={v.sleutel} /></div>
                    <div className={s.knoppen}>
                        <label className={s.veld}>{v.stappen ? 'Klaar op' : 'Maken op'} <select value={gekozenDag(v, kies)} onChange={(e) => zetKies(v.sleutel, e.target.value)}>{v.dagen.map((d) => <option key={d} value={d}>{dagKort(d)}</option>)}</select></label>
                        <Button variant="ghost" className={`${s.knop} ${s.stil}`} disabled={!!bezig} loading={bezig === v.sleutel} onClick={() => void doe(v.sleutel, () => acties.verdeel([{ sleutel: v.sleutel, dag: null }]))}>Niet nodig</Button>
                    </div>
                    {v.stappen && <KleineTaken v={v} kies={kies} zetKies={zetKies} />}
                </div>
            ))}
            {voorstellen.length > 0 && (
                <div className={s.voet}>
                    <Fout f={fout} waar="alles" />
                    {splitsen ? <div className={s.knoppen}><Button className={`${s.knop} ${s.breed}`} disabled={!!bezig} loading={bezig === 'alles'} onClick={() => void doe('alles', () => acties.verdeel(voorstellen.map(zet)))}>{kleine ? `Ja, zet deze ${taken(n)} erop` : n === 1 ? 'Ja, zet deze klus erop' : `Ja, zet deze ${n} klussen erop`}</Button></div>
                        : <div className={s.tekst}><p>De stappen bij de gerechten konden niet gelezen worden. Verdelen kan weer als dat lukt.</p></div>}
                </div>
            )}
            {klussen.map((k) => (
                <div key={k.id} className={`${s.rij} ${s.naast}`}>
                    <div className={s.tekst}><strong>{k.tekst}</strong><p>{k.klaar ? 'Klaar' : <>Maken op {zacht(langeDag(k.dag))}{k.nr && <>, <Duur d={duur(k.minuten ?? null)} /></>}</>}</p><Fout f={fout} waar={`k${k.id}`} /></div>
                    <div className={s.knoppen}><Button variant="ghost" className={s.knop} aria-pressed={k.klaar} disabled={!!bezig} loading={bezig === `k${k.id}`} onClick={() => void doe(`k${k.id}`, () => acties.klusKlaar(k.id, !k.klaar))}>{k.klaar ? 'Toch niet klaar' : 'Klaar'}</Button></div>
                </div>
            ))}
            {voorstellen.length + klussen.length === 0 && <Gedaan>Niets te maken deze week.</Gedaan>}
            {overgeslagen > 0 && <div className={s.voet}><Fout f={fout} waar="opnieuw" /><div className={s.knoppen}><div className={s.tekst}><p>{overgeslagen === 1 ? '1 bestelling was niet nodig.' : `${overgeslagen} bestellingen waren niet nodig.`}</p></div><Button variant="ghost" className={`${s.knop} ${s.stil}`} disabled={!!bezig} loading={bezig === 'opnieuw'} onClick={() => void doe('opnieuw', acties.opnieuw)}>Toch voorstellen</Button></div></div>}
            <p className={s.klein}>Staan er stappen bij een gerecht, dan verdeelt het kantoor de klus in kleine taken. <Link href="/gerechten/stappen">Stappen nakijken</Link></p>
        </>
    );
}

function Opdrachten({ opdrachten, vandaag, acties }: { opdrachten: WeekOpdracht[]; vandaag: string; acties: WeekActies }) {
    const { bezig, fout, doe } = useKnop();
    const [kijk, setKijk] = useState<{ id: number; taken: VoorbereidTaak[] } | null>(null);
    if (!opdrachten.length) return <Gedaan>Geen opdrachten de komende twee weken.</Gedaan>;
    const bekijk = (id: number) => doe(String(id), async () => {
        const uit = await acties.bekijk(id);
        if ('error' in uit) return uit.error;
        setKijk({ id, taken: uit.data });
        return null;
    });
    return opdrachten.map((o) => {
        const voorstel = kijk?.id === o.id && !o.taken ? kijk.taken : null, waar = String(o.id);
        const stand = o.taken || o.eigen ? [o.taken ? `${taken(o.taken)} uit de gerechten` : '', o.eigen ? `${taken(o.eigen)} van jezelf` : ''].filter(Boolean).join(' en ') : 'Nog geen voorbereiding';
        return (
            <div key={o.id} className={`${s.rij} ${voorstel ? '' : s.naast}`}>
                <div className={s.tekst}><strong>{o.naam}</strong><p>{langeDag(o.dag)}, {o.gasten ? `${o.gasten} personen` : 'aantal personen niet ingevuld'}<br />{stand}</p><Fout f={fout} waar={waar} /></div>
                {!voorstel && <div className={s.knoppen}>
                    {o.taken === 0 && <Button variant={nogVoorbereiden(o) ? 'brand' : 'ghost'} className={s.knop} disabled={!!bezig} loading={bezig === waar} onClick={() => void bekijk(o.id)}>Voorstel bekijken</Button>}
                    {!nogVoorbereiden(o) && <Link href={opdrachtTakenHref(o.id)} className={`btn btn-ghost ${s.knop}`}>Open de taken</Link>}
                    {fout?.waar === waar && <Link href={`/events/${o.id}`} className={`btn btn-ghost ${s.knop}`}>Open de opdracht</Link>}
                </div>}
                {voorstel && <>
                    <ol className={s.taken}>
                        {voorstel.map((t, i) => <li key={i}><p>{t.tekst}</p><div><Duur d={duur(t.minuten)} /><span>{t.dag < vandaag ? <span className={s.nog}>had {zacht(dagKort(t.dag))} al gemoeten</span> : dagKort(t.dag)}</span></div></li>)}
                    </ol>
                    {voorstel.some((t) => t.minuten === null) && <div className={s.tekst}><p>Waar geen tijd staat, kan de dag te laat zijn. Kijk dat zelf na.</p></div>}
                    <div className={s.knoppen}>
                        <Button className={`${s.knop} ${s.breed}`} disabled={!!bezig} loading={bezig === waar} onClick={() => void doe(waar, async () => { const mis = await acties.bereidVoor(o.id, voorstel).catch(() => 'Dat lukte niet. Kijk of je internet hebt.'); setKijk(null); return mis; })}>Ja, zet {voorstel.length === 1 ? 'deze taak' : `deze ${taken(voorstel.length)}`} bij de opdracht</Button>
                        <Button variant="ghost" className={`${s.knop} ${s.stil}`} disabled={!!bezig} onClick={() => setKijk(null)}>Nu niet</Button>
                    </div>
                </>}
            </div>
        );
    });
}

function Aanvullen({ op, acties }: { op: BijnaOp[]; acties: WeekActies }) {
    const { bezig, fout, doe } = useKnop();
    /* In kilo's als het gewogen wordt: niemand bestelt in grammen. */
    const deler = (p: BijnaOp) => (p.eenheid === 'gram' ? 1000 : 1);
    const [aantal, setAantal] = useState<Record<string, string>>({});
    const waarde = (p: BijnaOp) => aantal[p.productId] ?? String(Math.ceil((p.voorstel / deler(p)) * 10) / 10).replace('.', ',');
    if (!op.length) return <Gedaan>Er raakt deze week niets op van wat je telt.</Gedaan>;
    return op.map((p) => {
        const n = Number(waarde(p).replace(',', '.'));
        return (
            <div key={p.productId} className={`${s.rij} ${s.naast}`}>
                <div className={s.tekst}><strong>{p.naam}</strong><p>Nog {hoeveelheidKort(p.voorraad, p.eenheid)}; er gaat {hoeveelheidKort(p.perWeek, p.eenheid)} per week weg</p><Fout f={fout} waar={p.productId} /></div>
                <div className={s.knoppen}>
                    <label className={s.veld}><input inputMode="decimal" aria-label={`Hoeveel ${p.naam}`} value={waarde(p)} onChange={(e) => setAantal({ ...aantal, [p.productId]: e.target.value })} /> {p.eenheid === 'gram' ? 'kg' : 'stuks'}</label>
                    <Button variant="ghost" className={s.knop} disabled={!!bezig || !(n > 0)} loading={bezig === p.productId} onClick={() => void doe(p.productId, () => acties.opLijst(p.productId, n * deler(p)))}>Op de bestellijst</Button>
                </div>
            </div>
        );
    });
}

function Allergie({ vragen, acties }: { vragen: AllergieVraag[]; acties: WeekActies }) {
    const { bezig, fout, doe } = useKnop();
    if (!vragen.length) return <Gedaan>Bij elke bestelling is dit bekend.</Gedaan>;
    return vragen.map((v) => (
        <div key={v.orderId} className={`${s.rij} ${s.naast}`}>
            <div className={s.tekst}>
                <strong>{v.naam}</strong><p>{v.wat}, {zacht(langeDag(v.dag))}{v.gevraagd && <><br />Gevraagd op {zacht(langeDag(v.gevraagd))}</>}{v.hoe === 'niets' && !v.gevraagd && <><br />Geen e-mailadres en geen telefoonnummer bekend</>}</p>
                <Fout f={fout} waar={String(v.orderId)} />
            </div>
            <div className={s.knoppen}>
                {!v.gevraagd && v.hoe === 'mail' && <Link href={`/mailbox?allergie=${v.orderId}`} className={`btn btn-ghost ${s.knop}`}>Mail bekijken</Link>}
                {!v.gevraagd && v.hoe === 'bel' && <a href={`tel:${v.telefoon!.replace(/[^\d+]/g, '')}`} className={`btn btn-ghost ${s.knop}`}>Bel {v.telefoon}</a>}
                {v.gevraagd ? <Link href={`/verkoop/webshop#order=${v.nummer}`} className={`btn btn-ghost ${s.knop}`}>Antwoord invullen</Link>
                    : <Button variant="ghost" className={`${s.knop} ${s.stil}`} disabled={!!bezig} loading={bezig === String(v.orderId)} onClick={() => void doe(String(v.orderId), () => acties.gevraagd(v.orderId))}>Al gevraagd</Button>}
            </div>
        </div>
    ));
}

function Bord({ dagen, voorstellen, kies, vandaag }: { dagen: PlanningDag[] | null; voorstellen: KlusVoorstel[]; kies: ReadonlyMap<string, string>; vandaag: string }) {
    if (!dagen) return <p className={s.klein} role="status">Laden…</p>;
    const vak = (naam: string, regels: BordRegel[]) => regels.length > 0 && <>
        <h4>{naam}</h4>
        <ul>{regels.map((r) => <li key={r.id} data-klaar={r.klaar || undefined}>{r.tijd && <time>{r.tijd} </time>}{r.href ? <Link href={r.href}><strong>{r.titel}</strong></Link> : <strong>{r.titel}</strong>}{r.detail && <small>{r.detail}</small>}{r.taken && r.taken.length > 0 && (
            <details><summary>{r.taken.length === 1 ? 'Bekijk de taak' : `Bekijk ${taken(r.taken.length)}`}</summary><ul>{r.taken.map((t) => <li key={t.id} data-klaar={t.klaar || undefined}>{t.tekst}<small>{t.klaar ? 'klaar' : <Duur d={t.duur} />}</small></li>)}</ul></details>
        )}{r.voorstel && <em className={s.voorstel}>Voorstel</em>}</li>)}</ul>
    </>;
    return (
        <ol className={s.bord} aria-label="De week">
            {weekbord(dagen, voorstellen, kies, vandaag).map((d) => (
                <li key={d.dag}>
                    <h3>{hoofdletter(DAG.format(om12(d.dag)))}<small>{DATUM.format(om12(d.dag))}</small></h3>
                    {vak('Gaat eruit', d.eruit)}{vak('Maken', d.maken)}{vak('Komt binnen', d.binnen)}{vak('Verder', d.verder)}
                    {d.eruit.length + d.maken.length + d.binnen.length + d.verder.length === 0 && <p className={s.niets}>Nog leeg.</p>}
                </li>
            ))}
        </ol>
    );
}

export function weekzin(vandaag: string, open: number | null): string {
    if (open === null) return '\u00a0';
    if (soortDag(vandaag) === 'zondag') return open ? 'Dit ligt maandag voor je klaar. Nu mag ook.' : 'De week staat al klaar.';
    if (open) return `Nog ${open} ${open === 1 ? 'stap' : 'stappen'} te doen.`;
    return soortDag(vandaag) === 'maandag' ? 'De week staat klaar. Dinsdag kun je gewoon beginnen.' : 'Alles voor deze week is geregeld.';
}

export default function WeekBeeld({ week, fout, planning, los = [], mist, vandaag, acties }: { week: WeekStand | null; fout: boolean; planning: PlanningDag[] | null; /** Wat eraan komt maar op geen dag van het bord staat. */ los?: PlanningRegel[]; mist: string[]; vandaag: string; acties: WeekActies }) {
    const [kies, setKies] = useState<ReadonlyMap<string, string>>(new Map());
    const niet = [...new Set([...(week?.mist ?? []), ...mist])];
    const open = week ? week.stappen.filter((x) => x.open).length : null;
    const stap = (id: string) => week?.stappen.find((x) => x.id === id);
    const bestel = week?.blad?.voorstellen ?? [];
    const werk = telWerk((planning ?? []).filter(d => d.dag >= vandaag), week?.klussen ?? [],
        (week?.voorstellen ?? []).flatMap(v => v.stappen?.length
            ? v.stappen.map(t => ({ dag: gekozenDag(v, kies, t.nr), minuten: t.minuten }))
            : [{ dag: gekozenDag(v, kies), minuten: null }]));
    const onvolledig = fout || !week || week.vandaag !== vandaag || !planning || niet.length > 0;
    return (
        <Werkblad>
            <WerkbladKop plek="Kantoor" titel="De week klaarzetten"
                actie={<Link className="btn btn-ghost" href="/kantoor/week/pakketten">Pakket samenstellen</Link>}
                zin={niet.length && open === 0 ? 'Niet alles kon gelezen worden.' : weekzin(vandaag, open)} />
            {fout && !week && <Melding>De week kon niet gelezen worden. Ververs de pagina om het nog eens te proberen.</Melding>}
            {niet.length > 0 && <Melding>Niet te lezen: {niet.join(', ')}. Er kan dus iets ontbreken.</Melding>}
            {week && planning && <WeekRuimte key={JSON.stringify([werk, los.length, onvolledig])}
                dagen={werk} onvolledig={onvolledig} los={los.length} />}
            <div className={s.week}>
                <section className={s.bordvak} aria-label="De week in dagen">
                    {los.length > 0 && <div className={s.los}><Lijst kop="Staat op geen enkele dag" rechts={los.length}>{los.map((r) => <Rij key={r.id} titel={r.titel} sub={<span className={s.heel}>{r.detail}</span>} href={r.href ?? undefined} pijl={Boolean(r.href)} />)}</Lijst></div>}
                    <Bord dagen={planning} voorstellen={week?.voorstellen ?? []} kies={kies} vandaag={vandaag} />
                </section>
                <div className={s.zijde}>
                    {!week && !fout && <Lijst kop="Stappen"><p className={s.klein} role="status">Laden…</p></Lijst>}
                    {week && <>
                        <section id="klussen" className={s.stap}><Lijst kop="1. Keukenklussen verdelen" rechts={stap('klussen')?.open || undefined}>
                            {stap('klussen')?.onbekend ? <NietGelezen wat="De bestellingen konden" />
                                : <Klussen voorstellen={week.voorstellen} klussen={week.klussen} overgeslagen={week.overgeslagen} kies={kies} zetKies={(k, d) => setKies(new Map(kies).set(k, d))} splitsen={!week.mist.includes(STAPPEN_MIST)} acties={acties} />}
                        </Lijst></section>
                        <section id="opdrachten" className={s.stap}><Lijst kop="2. Opdrachten voorbereiden" rechts={stap('opdrachten')?.open || undefined}>
                            {stap('opdrachten')?.onbekend ? <NietGelezen wat="De opdrachten konden" /> : <Opdrachten opdrachten={week.opdrachten} vandaag={vandaag} acties={acties} />}
                        </Lijst></section>
                        <section id="bestellen" className={s.stap}><Lijst kop="3. Bestellen" rechts={bestel.length || undefined}>
                            {bestel.map((v) => (
                                <div key={v.id ?? 'geen'} className={s.rij}>
                                    <div className={s.tekst}><strong>{v.naam}</strong><p>{producten(v.lijsten.reduce((n, l) => n + l.regels.length, 0))}. {v.sluiting ? sluitingZin(v.sluiting, vandaag) : v.id === null ? 'Kies eerst waar je dit koopt' : 'Besteldag nog invullen'}</p></div>
                                </div>
                            ))}
                            {!week.blad && <NietGelezen wat="Het bestelvoorstel kon" />}
                            {week.blad && week.blad.ongekoppeld > 0 && <p className={s.klein}>{week.blad.ongekoppeld === 1 ? '1 ingrediënt is' : `${week.blad.ongekoppeld} ingrediënten zijn`} nog aan geen product gekoppeld. Wat je daarvoor nodig hebt, staat niet in het voorstel. <Link href="/inkoop">Bekijk ze bij Inkoop</Link></p>}
                            {week.blad && bestel.length === 0 && week.blad.ongekoppeld === 0 && <Gedaan>Het kantoor heeft niets om voor te stellen.</Gedaan>}
                            <div className={s.voet}><div className={s.knoppen}><Link href="/kantoor/ruimte/bestellen" className={`btn ${bestel.length ? 'btn-brand' : 'btn-ghost'} ${s.knop} ${s.breed}`}>{bestel.length ? 'Nakijken en bestellen' : 'Besteldagen bekijken'}</Link></div></div>
                        </Lijst></section>
                        <section id="aanvullen" className={s.stap}><Lijst kop="4. Aanvullen wat bijna op is" rechts={week.op.length || undefined}>{stap('aanvullen')?.onbekend ? <NietGelezen wat="De winkelvoorraad kon" /> : <Aanvullen op={week.op} acties={acties} />}</Lijst></section>
                        <section id="allergie" className={s.stap}><Lijst kop="5. Navragen over allergieën" rechts={stap('allergie')?.open || undefined}>{stap('allergie')?.onbekend ? <NietGelezen wat="De bestellingen konden" /> : <Allergie vragen={week.allergie} acties={acties} />}</Lijst></section>
                        <Lijst kop="Mijn werkdag"><Rij titel="Keuken, voorraad en afhalen" sub="Begin met de eerstvolgende handeling in de winkel." href="/kantoor/werkdag" pijl /><Rij titel="Afhaallijst weekpakketten" href="/kantoor/week/afhalen" pijl /></Lijst>
                        <Lijst kop="E-mailmarketing"><Rij titel="Weekendmail voorbereiden" sub="Lees het concept en test wat er gebeurt na afmelden." href="/kantoor/week/mail" pijl /></Lijst>
                        {week.rapport && <Lijst kop={week.rapport.voorlopig ? 'Deze week' : 'Vorige week'}><Rij titel={`${formatEur(week.rapport.cents / 100)} omzet`} sub={verschilZin(week.rapport.cents, week.rapport.vorigeCents)} href="/kantoor/ruimte/cijfers" pijl /></Lijst>}
                    </>}
                </div>
            </div>
        </Werkblad>
    );
}
