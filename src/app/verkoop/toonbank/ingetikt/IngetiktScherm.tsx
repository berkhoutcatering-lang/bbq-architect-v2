'use client';

/**
 * Toonbank → Ingetikt: welke bedragen aan de kassa met de hand zijn ingetikt,
 * zonder artikel. Alleen lezen; rekenen doet src/lib/toonbank/ingetikt.ts.
 */
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { AlertTriangle, Gift, Keyboard, PackagePlus, ScanLine } from 'lucide-react';
import { Blok, Cijfer, Cijfers, FilterChips, Label, Leeg, Lijst, Melding, Rij, Werkbalk, Werkblad, WerkbladKop } from '@/components/werkblad/Werkblad';
import { euro } from '@/lib/toonbank/overzicht';
import { PERIODES, aandeelTekst, type Ingetikt, type IngetiktBedrag, type IngetiktWeek, type PeriodeId } from '@/lib/toonbank/ingetikt';
import { GROEP_TEKST, type ErvoorCijfers, type Teller } from '@/lib/toonbank/ingetiktErvoor';
import type { TeScannen } from '@/lib/toonbank/ingetiktLaden';
import ToonbankTabs from '../_components/ToonbankTabs';

/** Vanaf zo vaak staat een bedrag in de lijst; de rest staat er als één regel onder. */
const VANAF_KEER = 3;

const UITLEG = {
    intro: 'Bedragen die aan de kassa zijn ingetikt, zonder artikel.',
    punten: [
        { lead: 'Waarom dit telt:', text: 'van een ingetikt bedrag weet niemand wat er verkocht is. Dus ook geen marge en geen voorraad.' },
        { lead: 'Mogelijk', text: 'is een artikel dat nu dezelfde prijs heeft. Dat bewijst niet dat het dat artikel was.' },
        { lead: 'Niet meegeteld:', text: 'statiegeld, restbedragen van webshoporders en cadeaubonnen. Dat is geen omzet.' },
        { lead: 'Let op:', text: 'een cadeaubon herkennen we alleen aan de naam. Is hij als kaal bedrag ingetikt, dan telt hij hier wel mee.' },
        { lead: 'Dit scherm leest alleen.', text: 'Er verandert niets aan de kassa.' },
    ],
};

type Filter = 'alle' | 'zonder' | 'met';

const keerTekst = (n: number, een: string, meer: string) => `${n.toLocaleString('nl-NL')} ${n === 1 ? een : meer}`;

function dag(d: string, opties: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }): string {
    return new Date(`${d}T12:00:00Z`).toLocaleDateString('nl-NL', { ...opties, timeZone: 'Europe/Amsterdam' });
}

function moment(iso: string): string {
    return new Date(iso).toLocaleString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Amsterdam' });
}

function WeekRij({ week }: { week: IngetiktWeek }) {
    return (
        <div className="py-2.5 border-t border-[var(--border)] first:border-t-0">
            <div className="flex items-baseline justify-between gap-3 text-[14px]">
                <span className="text-[var(--text)]">Week van {dag(week.maandag, { day: 'numeric', month: 'short' })}{week.loopt && <span className="text-[var(--muted)]"> · loopt nog</span>}</span>
                <span className="font-semibold tabular-nums text-[var(--text)]">{aandeelTekst(week.aandeel)}</span>
            </div>
            <div className="mt-1.5 h-1.5 rounded-full overflow-hidden bg-[var(--border)]" aria-hidden="true">
                <div className="h-full rounded-full bg-[var(--brand)]" style={{ width: `${Math.min(100, week.aandeel ?? 0)}%` }} />
            </div>
            <div className="mt-1 text-[12.5px] tabular-nums text-[var(--muted)]">
                {!week.verkocht ? 'Geen winkelomzet binnengekomen' : `${euro(week.ingetikt_cents)} van ${euro(week.omzet_cents)}`}
            </div>
        </div>
    );
}

function BedragRij({ b }: { b: IngetiktBedrag }) {
    return (
        <Rij
            href={`/verkoop/toonbank?datum=${b.laatst}`}
            titel={<span className="tabular-nums">{euro(b.stuk_cents)}</span>}
            sub={
                <span className="block whitespace-normal">
                    {b.artikelen === null ? 'Artikelen niet geladen'
                        : b.artikelen.length === 0 ? <Label toon="let">Geen artikel met deze prijs</Label>
                        : `Mogelijk: ${b.artikelen.slice(0, 3).join(', ')}${b.artikelen.length > 3 ? ` en nog ${b.artikelen.length - 3}` : ''}`}
                    <span className="block mt-1">Op {keerTekst(b.dagen, 'dag', 'dagen')}, laatst {dag(b.laatst)}</span>
                </span>
            }
            rechts={
                <span className="text-right">
                    <span className="wb-bedrag block">{b.keer} keer</span>
                    <span className="block text-[12.5px] tabular-nums text-[var(--muted)]">{euro(b.cents)}</span>
                </span>
            }
        />
    );
}

/** Wat het intikken echt minder maakt: een product dat je kunt scannen hoef je niet in te tikken. */
function Doen({ zonderCode, metCode, nietOpKassa, zonder }: TeScannen & { zonder: number | null }) {
    if (!zonderCode && !nietOpKassa && !zonder) return null;
    return (
        <div style={{ margin: '16px 0' }}>
            <Lijst kop="Zo hoef je minder in te tikken">
                {zonderCode > 0 && (
                    <Rij href="/voorraad/winkel/codes" voor={<ScanLine size={17} />} titel="Streepjescodes koppelen"
                        sub={<span className="block whitespace-normal">{keerTekst(zonderCode, 'product', 'producten')} op de kassa kun je nog niet scannen, {metCode} al wel.</span>} rechts={<Label toon="let">{zonderCode} te doen</Label>} />
                )}
                {nietOpKassa > 0 && (
                    <Rij href="/voorraad/winkel" voor={<PackagePlus size={17} />} titel="Producten op de kassa zetten"
                        sub={<span className="block whitespace-normal">{keerTekst(nietOpKassa, 'los product heeft', 'losse producten hebben')} geen knop met prijs op de kassa.</span>} rechts={<Label toon="stil">{nietOpKassa}</Label>} />
                )}
                {zonder !== null && zonder > 0 && (
                    <Rij voor={<Keyboard size={17} />} titel="Vaste bedragen zonder artikel"
                        sub={<span className="block whitespace-normal">{keerTekst(zonder, 'bedrag komt', 'bedragen komen')} vaak terug, maar geen artikel heeft die prijs. Kijk hieronder bij Geen artikel.</span>} />
                )}
            </Lijst>
        </div>
    );
}

function TellerRijen({ rijen }: { rijen: Teller[] }) {
    return rijen.slice(0, 10).map((t) => (
        <Rij key={t.wat} titel={<span className="tabular-nums">{t.wat}</span>} sub={`Laatst ${moment(t.laatst)}`} rechts={<span className="wb-bedrag">{t.keer} keer</span>} />
    ));
}

/** Stap K1: wat de kassa zelf meeschreef, vlak voor een ingetikt bedrag. */
function Ervoor({ aan, cijfers: c }: { aan: boolean; cijfers: ErvoorCijfers | null }) {
    if (!c) return <Melding icoon={<AlertTriangle size={15} />}>Wat de kassa meeschreef kon nu niet geladen worden.</Melding>;
    if (c.scans === 0 && c.open_ingaves === 0 && c.woorden.length === 0) {
        return (
            <Melding icoon={<Keyboard size={15} />} actie={aan ? undefined : <Link href="/instellingen/toonbank" className="btn btn-ghost btn-sm">Instellingen</Link>}>
                {aan ? 'De kassa schrijft mee. Er is in deze periode nog niets binnen.' : 'De kassa schrijft nog niet mee wat er vlak voor een ingetikt bedrag gebeurt.'}
            </Melding>
        );
    }
    return (
        <>
            {!aan && <Melding icoon={<AlertTriangle size={15} />}>Het meeschrijven staat uit. Dit zijn de cijfers van toen het aan stond.</Melding>}
            <div className="vd-raster">
                <Blok kop="Wat er vlak voor gebeurde" breed={4}>
                    {c.open_ingaves === 0 ? <p className="text-[13px] text-[var(--muted)]">Nog geen ingetikt bedrag gemeten.</p> : c.groepen.filter((g) => g.keer > 0).map((g) => (
                        <div key={g.groep} className="flex items-baseline justify-between gap-3 py-2 border-t border-[var(--border)] first:border-t-0 text-[14px] text-[var(--text)]">
                            <span>{GROEP_TEKST[g.groep]}</span>
                            <span className="font-semibold tabular-nums">{g.keer}</span>
                        </div>
                    ))}
                    <p className="mt-3 pt-3 border-t border-[var(--border)] text-[12.5px] leading-relaxed text-[var(--muted)]">
                        In de minuut ervoor, van {keerTekst(c.open_ingaves, 'gemeten bedrag', 'gemeten bedragen')}. Dat bewijst niet dat het daardoor kwam.
                        {c.stille_scans > 0 && ` ${keerTekst(c.stille_scans, 'scan', 'scans')} van de ${c.scans} ${c.stille_scans === 1 ? 'gaf' : 'gaven'} geen reactie.`}
                    </p>
                </Blok>
                <div className="vd-8 grid gap-4 sm:grid-cols-2 items-start" style={{ minWidth: 0 }}>
                    <Lijst kop="Codes die de kassa niet kent">
                        {c.codes.length === 0 ? <Leeg titel="Geen onbekende codes" /> : <TellerRijen rijen={c.codes} />}
                    </Lijst>
                    <Lijst kop="Gezocht en niet gevonden">
                        {c.woorden.length === 0 ? <Leeg titel="Geen zoekwoorden" /> : <TellerRijen rijen={c.woorden} />}
                    </Lijst>
                </div>
            </div>
        </>
    );
}

export default function IngetiktScherm({ cijfers, periode, laatsteBon, wachtend, teControleren, scannen = null, ervoor = null }: {
    /** Null als de kassabonnen niet (helemaal) te laden waren. */
    cijfers: Ingetikt | null;
    periode: PeriodeId;
    laatsteBon: string | null;
    /** Bonnen die nog verwerkt moeten worden; null = niet bekend. */
    wachtend: number | null;
    teControleren?: number | null;
    /** Producten die nog niet te scannen zijn; null = niet bekend. */
    scannen?: TeScannen | null;
    /** Stap K1; null als de database het nog niet kent. */
    ervoor?: { aan: boolean; cijfers: ErvoorCijfers | null } | null;
}) {
    const [filter, setFilter] = useState<Filter>('alle');
    const c = cijfers;

    /* Op de telefoon passen vier tabbladen net niet naast elkaar: schuif dit tabblad in beeld. */
    useEffect(() => {
        document.querySelector('.wb-tab[aria-selected="true"]')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    }, []);

    const vaak = c?.bedragen.filter((b) => b.keer >= VANAF_KEER) ?? [];
    const zelden = c?.bedragen.filter((b) => b.keer < VANAF_KEER) ?? [];
    const artikelenBekend = vaak.every((b) => b.artikelen !== null);
    const zonder = vaak.filter((b) => b.artikelen?.length === 0);
    const met = vaak.filter((b) => (b.artikelen?.length ?? 0) > 0);
    /* Zonder geladen artikelen zijn de filterknoppen weg: dan altijd alles tonen. */
    const lijst = !artikelenBekend || filter === 'alle' ? vaak : filter === 'zonder' ? zonder : met;
    const gekozen = PERIODES.find((p) => p.id === periode)!;

    return (
        <Werkblad>
            <WerkbladKop
                titel="Toonbank"
                zin={laatsteBon ? `Laatste kassabon binnen: ${moment(laatsteBon)}` : 'Wanneer de laatste kassabon binnenkwam is niet bekend.'}
                uitleg={UITLEG}
            />
            <ToonbankTabs actief="ingetikt" teControleren={teControleren} />

            <Werkbalk>
                <nav className="wb-chips" aria-label="Periode">
                    {PERIODES.map((p) => (
                        <Link key={p.id} href={`?periode=${p.id}`} className={`btn btn-sm ${p.id === periode ? 'btn-brand' : 'btn-ghost'}`} aria-current={p.id === periode ? 'page' : undefined}>{p.label}</Link>
                    ))}
                </nav>
            </Werkbalk>

            {wachtend !== 0 && (
                <Melding icoon={<AlertTriangle size={15} />} actie={wachtend ? <Link href="/verkoop/toonbank/te-controleren" className="btn btn-ghost btn-sm">Bekijken</Link> : undefined}>
                    {wachtend === null ? 'Of er nog kassabonnen op verwerking wachten, is nu niet bekend.' : `${keerTekst(wachtend, 'kassabon is', 'kassabonnen zijn')} nog niet verwerkt en ${wachtend === 1 ? 'telt' : 'tellen'} hier nog niet mee.`}
                </Melding>
            )}
            {!c ? (
                <Melding icoon={<AlertTriangle size={15} />}>De kassabonnen konden niet helemaal geladen worden. Daarom staan hier geen cijfers. Probeer het zo nog eens.</Melding>
            ) : c.gezien === 0 ? (
                <div className="wb-lijst"><Leeg icoon={<Keyboard size={20} />} titel="Geen verkoop binnengekomen" tekst={gekozen === PERIODES.at(-1) ? undefined : 'Kies een langere periode.'} /></div>
            ) : (
                <>
                    {c.cadeaubonnen.cents > 0 && (
                        <Melding icoon={<Gift size={15} />} actie={<Link href={`/verkoop/toonbank?datum=${c.cadeaubonnen.dagen.at(-1)}`} className="btn btn-ghost btn-sm">Bon bekijken</Link>}>
                            {c.cadeaubonnen.keer} keer een cadeaubon als verkoop aangeslagen, {euro(c.cadeaubonnen.cents)} ({c.cadeaubonnen.dagen.map((d) => dag(d)).join(', ')}). Een cadeaubon is geen omzet en telt hier niet mee. De kassa rekende hem wel als omzet.
                        </Melding>
                    )}
                    {c.herkomst_onbekend.keer > 0 && (
                        <Melding icoon={<AlertTriangle size={15} />}>Van {keerTekst(c.herkomst_onbekend.keer, 'regel', 'regels')} ({euro(c.herkomst_onbekend.cents)}) is niet te zien of het ingetikt is. Het echte aandeel kan dus hoger zijn.</Melding>
                    )}

                    <Cijfers>
                        <Cijfer kop="Ingetikt" waarde={aandeelTekst(c.aandeel)} sub={c.aandeel === null ? 'niet te berekenen' : 'van de winkelomzet'} />
                        <Cijfer kop="Bedrag" waarde={euro(c.ingetikt_cents)} sub={`van ${euro(c.omzet_cents)}, incl. btw`} />
                        <Cijfer kop="Keer ingetikt" waarde={c.regels_ingetikt.toLocaleString('nl-NL')} sub={`van ${keerTekst(c.regels, 'verkoopregel', 'verkoopregels')}`} />
                        <Cijfer kop="Bonnen" waarde={c.bonnen_ingetikt.toLocaleString('nl-NL')} sub={`van ${keerTekst(c.bonnen, 'bon', 'bonnen')} met een ingetikt bedrag`} />
                    </Cijfers>

                    {scannen && <Doen {...scannen} zonder={artikelenBekend ? zonder.length : null} />}

                    <div className="vd-raster">
                        <Blok kop="Per week" breed={4} className="vd-telefoon-2">
                            {c.weken.map((w) => <WeekRij key={w.maandag} week={w} />)}
                            {c.btw.length > 0 && (
                                <p className="mt-3 pt-3 border-t border-[var(--border)] text-[12.5px] leading-relaxed text-[var(--muted)]">
                                    Btw op ingetikte bedragen: {c.btw.map((b) => `${b.pct}% (${b.keer} keer)`).join(', ')}.
                                    {c.btw.length === 1 && c.btw[0].pct === 9 && ' Is er iets ingetikt waar 21% op hoort, zoals bier? Dan klopt de btw van die bon niet.'}
                                </p>
                            )}
                        </Blok>

                        <div className="vd-8 vd-telefoon-1" style={{ minWidth: 0 }}>
                            {artikelenBekend ? (
                                <Werkbalk>
                                    <FilterChips<Filter>
                                        label="Welke bedragen"
                                        actief={filter}
                                        onKies={setFilter}
                                        opties={[
                                            { id: 'alle', label: 'Alle', aantal: vaak.length },
                                            { id: 'zonder', label: 'Geen artikel', aantal: zonder.length },
                                            { id: 'met', label: 'Mogelijk', aantal: met.length },
                                        ]}
                                    />
                                </Werkbalk>
                            ) : (
                                <Melding icoon={<AlertTriangle size={15} />}>De artikelen konden niet geladen worden. Of er een artikel met dezelfde prijs is, weten we nu niet.</Melding>
                            )}
                            <Lijst
                                kop={`${VANAF_KEER} keer of vaker ingetikt`}
                                voet={zelden.length > 0 || c.zonder_stukprijs.keer > 0 ? (
                                    <span>
                                        {zelden.length > 0 && `Nog ${keerTekst(zelden.length, 'ander bedrag', 'andere bedragen')} één of twee keer, samen ${euro(zelden.reduce((s, b) => s + b.cents, 0))}. `}
                                        {c.zonder_stukprijs.keer > 0 && `${keerTekst(c.zonder_stukprijs.keer, 'regel', 'regels')} zonder prijs per stuk, samen ${euro(c.zonder_stukprijs.cents)}.`}
                                    </span>
                                ) : undefined}
                            >
                                {lijst.length === 0
                                    ? <Leeg titel="Geen bedragen in deze lijst" />
                                    : lijst.map((b) => <BedragRij key={b.stuk_cents} b={b} />)}
                            </Lijst>
                            {c.evenement.keer > 0 && <p className="mt-3 text-[12.5px] text-[var(--muted)]">Verkoop op evenementen ({euro(c.evenement.cents)}) telt hier niet mee.</p>}
                        </div>
                    </div>
                </>
            )}
            {ervoor && <div className="mt-6"><Ervoor {...ervoor} /></div>}
        </Werkblad>
    );
}
