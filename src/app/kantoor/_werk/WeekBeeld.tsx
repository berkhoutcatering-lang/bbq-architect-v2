'use client';

/**
 * De week klaarzetten: links de week in kolommen, rechts de vier stappen.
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
import { weekbord, type BordRegel } from '@/lib/kantoor/week/bord';
import type { WeekStand } from '@/lib/kantoor/week/laden';
import { langeDag, type AllergieVraag, type BijnaOp, type Keukenklus, type KlusVoorstel } from '@/lib/kantoor/week/week';
import type { PlanningDag } from '@/lib/planning/planning';
import { hoeveelheidKort } from '@/lib/winkel/voorraad';
import s from './werk.module.css';

/** Elke knop geeft null als het gelukt is, anders wat er misging. */
export interface WeekActies {
    verdeel: (klussen: { sleutel: string; dag: string | null }[]) => Promise<string | null>;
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

function Klussen({ voorstellen, klussen, overgeslagen, kies, zetKies, acties }: { voorstellen: KlusVoorstel[]; klussen: Keukenklus[]; overgeslagen: number; kies: ReadonlyMap<string, string>; zetKies: (sleutel: string, dag: string) => void; acties: WeekActies }) {
    const { bezig, fout, doe } = useKnop();
    return (
        <>
            {voorstellen.map((v) => (
                <div key={v.sleutel} className={`${s.rij} ${s.naast}`}>
                    <div className={s.tekst}><strong>{v.titel}</strong><p>{v.wat}<br />Wordt {zacht(langeDag(v.ophaaldag))} opgehaald</p><Fout f={fout} waar={v.sleutel} /></div>
                    <div className={s.knoppen}>
                        <label className={s.veld}>Maken op <select value={kies.get(v.sleutel) ?? v.dag} onChange={(e) => zetKies(v.sleutel, e.target.value)}>{v.dagen.map((d) => <option key={d} value={d}>{DAG.format(om12(d))} {om12(d).getUTCDate()}</option>)}</select></label>
                        <Button variant="ghost" className={`${s.knop} ${s.stil}`} disabled={!!bezig} loading={bezig === v.sleutel} onClick={() => void doe(v.sleutel, () => acties.verdeel([{ sleutel: v.sleutel, dag: null }]))}>Niet nodig</Button>
                    </div>
                </div>
            ))}
            {voorstellen.length > 0 && (
                <div className={s.voet}>
                    <Fout f={fout} waar="alles" />
                    <div className={s.knoppen}><Button className={`${s.knop} ${s.breed}`} disabled={!!bezig} loading={bezig === 'alles'} onClick={() => void doe('alles', () => acties.verdeel(voorstellen.map((v) => ({ sleutel: v.sleutel, dag: kies.get(v.sleutel) ?? v.dag }))))}>{voorstellen.length === 1 ? 'Ja, zet deze klus erop' : `Ja, zet deze ${voorstellen.length} klussen erop`}</Button></div>
                </div>
            )}
            {klussen.map((k) => (
                <div key={k.id} className={`${s.rij} ${s.naast}`}>
                    <div className={s.tekst}><strong>{k.tekst}</strong><p>{k.klaar ? 'Klaar' : `Maken op ${zacht(langeDag(k.dag))}`}</p><Fout f={fout} waar={`k${k.id}`} /></div>
                    <div className={s.knoppen}><Button variant="ghost" className={s.knop} aria-pressed={k.klaar} disabled={!!bezig} loading={bezig === `k${k.id}`} onClick={() => void doe(`k${k.id}`, () => acties.klusKlaar(k.id, !k.klaar))}>{k.klaar ? 'Toch niet klaar' : 'Klaar'}</Button></div>
                </div>
            ))}
            {voorstellen.length + klussen.length === 0 && <Gedaan>Niets te maken deze week.</Gedaan>}
            {overgeslagen > 0 && <div className={s.voet}><Fout f={fout} waar="opnieuw" /><div className={s.knoppen}><div className={s.tekst}><p>{overgeslagen === 1 ? '1 bestelling was niet nodig.' : `${overgeslagen} bestellingen waren niet nodig.`}</p></div><Button variant="ghost" className={`${s.knop} ${s.stil}`} disabled={!!bezig} loading={bezig === 'opnieuw'} onClick={() => void doe('opnieuw', acties.opnieuw)}>Toch voorstellen</Button></div></div>}
        </>
    );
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
        <ul>{regels.map((r) => <li key={r.id} data-klaar={r.klaar || undefined}>{r.tijd && <time>{r.tijd} </time>}<strong>{r.titel}</strong>{r.detail && <small>{r.detail}</small>}{r.voorstel && <em className={s.voorstel}>Voorstel</em>}</li>)}</ul>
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

export default function WeekBeeld({ week, fout, planning, mist, vandaag, acties }: { week: WeekStand | null; fout: boolean; planning: PlanningDag[] | null; mist: string[]; vandaag: string; acties: WeekActies }) {
    const [kies, setKies] = useState<ReadonlyMap<string, string>>(new Map());
    const niet = [...new Set([...(week?.mist ?? []), ...mist])];
    const open = week ? week.stappen.filter((x) => x.open).length : null;
    const stap = (id: string) => week?.stappen.find((x) => x.id === id);
    const bestel = week?.blad?.voorstellen ?? [];
    return (
        <Werkblad>
            <WerkbladKop plek="Kantoor" titel="De week klaarzetten" zin={niet.length && open === 0 ? 'Niet alles kon gelezen worden.' : weekzin(vandaag, open)} />
            {fout && !week && <Melding>De week kon niet gelezen worden. Ververs de pagina om het nog eens te proberen.</Melding>}
            {niet.length > 0 && <Melding>Niet te lezen: {niet.join(', ')}. Er kan dus iets ontbreken.</Melding>}
            <div className={s.week}>
                <section className={s.bordvak} aria-label="De week in dagen"><Bord dagen={planning} voorstellen={week?.voorstellen ?? []} kies={kies} vandaag={vandaag} /></section>
                <div className={s.zijde}>
                    {!week && !fout && <Lijst kop="Stappen"><p className={s.klein} role="status">Laden…</p></Lijst>}
                    {week && <>
                        <section id="klussen" className={s.stap}><Lijst kop="1. Keukenklussen verdelen" rechts={stap('klussen')?.open || undefined}>
                            {stap('klussen')?.onbekend ? <NietGelezen wat="De bestellingen konden" />
                                : <Klussen voorstellen={week.voorstellen} klussen={week.klussen} overgeslagen={week.overgeslagen} kies={kies} zetKies={(k, d) => setKies(new Map(kies).set(k, d))} acties={acties} />}
                        </Lijst></section>
                        <section id="bestellen" className={s.stap}><Lijst kop="2. Bestellen" rechts={bestel.length || undefined}>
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
                        <section id="aanvullen" className={s.stap}><Lijst kop="3. Aanvullen wat bijna op is" rechts={week.op.length || undefined}>{stap('aanvullen')?.onbekend ? <NietGelezen wat="De winkelvoorraad kon" /> : <Aanvullen op={week.op} acties={acties} />}</Lijst></section>
                        <section id="allergie" className={s.stap}><Lijst kop="4. Navragen over allergieën" rechts={stap('allergie')?.open || undefined}>{stap('allergie')?.onbekend ? <NietGelezen wat="De bestellingen konden" /> : <Allergie vragen={week.allergie} acties={acties} />}</Lijst></section>
                        {week.rapport && <Lijst kop={week.rapport.voorlopig ? 'Deze week' : 'Vorige week'}><Rij titel={`${formatEur(week.rapport.cents / 100)} omzet`} sub={verschilZin(week.rapport.cents, week.rapport.vorigeCents)} href="/kantoor/ruimte/cijfers" pijl /></Lijst>}
                    </>}
                </div>
            </div>
        </Werkblad>
    );
}
