'use client';

/**
 * Het onderhoudsscherm: meldingen met knoppen, bolletjes, koppelingen en kosten.
 * Werkt op de telefoon: alles onder elkaar, de kostentabel schuift opzij.
 */
import { useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { Lijst, Rij, Label, Leeg, Tafel } from '@/components/werkblad/Werkblad';
import Button from '@/components/Button';
import type { Bolletje, Kleur } from '@/lib/onderhoud/bolletjes';
import type { Koppeling } from '@/lib/onderhoud/koppelingen';
import type { KettingDag } from '@/lib/onderhoud/kosten';
import type { Melding } from '@/lib/onderhoud/server';
import '@/styles/onderhoud.css';

const TOON: Record<Kleur, 'goed' | 'let' | 'fout' | 'stil'> = { groen: 'goed', oranje: 'let', rood: 'fout', grijs: 'stil' };
const tijd = new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const dagKort = new Intl.DateTimeFormat('nl-NL', { timeZone: 'UTC', weekday: 'short', day: 'numeric' });
const dagMaand = new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', day: 'numeric', month: 'short' });
const euro = (n: number) => (n === 0 ? '—' : n < 0.01 ? '< € 0,01' : `€ ${n.toFixed(2).replace('.', ',')}`);

function Stip({ kleur }: { kleur: Kleur }) {
    return <span className={`oh-stip oh-${kleur}`} aria-label={kleur} />;
}

type MeldingMetLink = Melding & { reparatieLink: string | null };

export default function OnderhoudScherm({ cijfers, meldingen, bolletjes, koppelingen, koppelingenOp, kosten }: {
    /** De cijfers komen van de server en staan onder de tafel. */
    cijfers: ReactNode;
    /** `null` hier en hieronder: niet te lezen, en dat is iets anders dan niets. */
    meldingen: MeldingMetLink[] | null;
    bolletjes: Bolletje[] | null;
    koppelingen: Koppeling[] | null;
    koppelingenOp: string | null;
    kosten: { dagen: string[]; kettingen: string[]; rijen: KettingDag[] } | null;
}) {
    const router = useRouter();
    const [bezig, setBezig] = useState<string | null>(null);
    const [fout, setFout] = useState<string | null>(null);

    async function stuur(wat: string, adres: string, inhoud: Record<string, unknown>, mislukt: string) {
        setBezig(wat); setFout(null);
        try {
            const r = await fetch(adres, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(inhoud) });
            const uit = (await r.json().catch(() => null)) as { ok?: boolean; fouten?: string[] } | null;
            if (!r.ok || uit?.ok === false) setFout(uit?.fouten?.length ? `Het nakijken is niet helemaal gelukt: ${uit.fouten.join('; ')}.` : mislukt);
            router.refresh();
        } catch {
            setFout(mislukt);
        } finally {
            setBezig(null);
        }
    }
    const kies = (id: string, actie: string, extra: Record<string, unknown> = {}) => stuur(id, '/api/onderhoud/melding', { id, actie, ...extra }, 'Je keuze is niet bewaard. Probeer het nog eens.');
    const draaiNu = (wat: 'koppelingen' | 'onderhoud') => stuur(wat, '/api/onderhoud/nu', { wat }, 'Het nakijken is niet gelukt. Probeer het zo nog eens.');

    const bedrag = (k: string, d: string) => (kosten?.rijen ?? []).find((r) => r.ketting === k && r.dag === d)?.eur ?? 0;

    return (
        <div className="oh">
            {fout && <p role="alert" className="oh-fout">{fout}</p>}
            {meldingen === null ? <Lijst kop="Op jouw tafel"><Leeg titel="De meldingen zijn nu niet te lezen" tekst="Er kan dus iets stuk zijn dat je hier niet ziet. Vernieuw de pagina om het nog eens te proberen." /></Lijst> : meldingen.length === 0 ? <Tafel taken={[]} /> : <Lijst kop="Op jouw tafel">
                {meldingen.map((m) => (
                    <div key={m.id} className="oh-melding">
                        <Rij
                            voor={<Stip kleur={m.kleur} />}
                            titel={<>{m.taak} <Label toon={TOON[m.kleur]}>{m.soort}</Label>{m.status !== 'nieuw' && <Label>{m.status}</Label>}</>}
                            sub={m.uitleg ? <>{m.uitleg.oorzaak} <b>Raakt:</b> {m.uitleg.raakt}{m.uitleg.voorstel !== m.uitleg.oorzaak && <> <b>Stap:</b> {m.uitleg.voorstel}</>}{m.uitleg.zeker === 'laag' && ' (uitleg onzeker)'}</> : m.soort === 'fout' ? 'Uitleg volgt bij de volgende onderhoudsrun.' : null}
                            rechts={<span className="oh-tijd">{m.keer > 1 ? `${m.keer} keer, sinds ${dagMaand.format(new Date(m.sinds))}` : tijd.format(new Date(m.created_at))}</span>}
                        />
                        <div className="oh-knoppen">
                            {m.reparatieLink && (
                                <a className="btn btn-sm" href={m.reparatieLink} target="_blank" rel="noreferrer" onClick={() => { void kies(m.id, 'bouwen'); }}>Reparatie: issue klaarzetten</a>
                            )}
                            {m.soort === 'noodrem' && m.status === 'nieuw' && (
                                <>
                                    <Button size="sm" disabled={bezig === m.id} onClick={() => kies(m.id, 'door', { totEur: 20 })}>Door tot € 20</Button>
                                    <Button size="sm" variant="ghost" disabled={bezig === m.id} onClick={() => kies(m.id, 'bekeken')}>Stil laten staan</Button>
                                </>
                            )}
                            {m.status === 'nieuw' && m.soort !== 'noodrem' && <Button size="sm" variant="ghost" disabled={bezig === m.id} onClick={() => kies(m.id, 'bekeken')}>Gezien</Button>}
                            <Button size="sm" variant="ghost" disabled={bezig === m.id} onClick={() => kies(m.id, 'opgelost')}>Opgelost</Button>
                        </div>
                    </div>
                ))}
            </Lijst>}

            {cijfers}

            <Lijst kop="Geplande taken" rechts={<Button size="sm" variant="ghost" disabled={bezig !== null} onClick={() => draaiNu('onderhoud')}>{bezig === 'onderhoud' ? 'Bezig…' : 'Nu nakijken'}</Button>}>
                {bolletjes === null ? <Leeg titel="Het logboek is nu niet te lezen" tekst="Of alles vannacht liep, is dus niet te zeggen." /> : bolletjes.map((b) => (
                    <Rij
                        key={b.taak}
                        voor={<Stip kleur={b.kleur} />}
                        titel={b.wat}
                        sub={<>{b.reden}{b.fout && <> · <span className="oh-fout">{b.fout.slice(0, 140)}</span></>}</>}
                        rechts={<span className="oh-tijd">{b.laatsteRun ? tijd.format(new Date(b.laatsteRun)) : 'nooit'}</span>}
                    />
                ))}
            </Lijst>

            <Lijst kop="Koppelingen" rechts={<span className="oh-kop-rechts"><span className="oh-tijd">{koppelingenOp ? tijd.format(new Date(koppelingenOp)) : koppelingen ? 'nog niet gecontroleerd' : ''}</span><Button size="sm" variant="ghost" disabled={bezig !== null} onClick={() => draaiNu('koppelingen')}>{bezig === 'koppelingen' ? 'Bezig…' : 'Nu controleren'}</Button></span>}>
                {koppelingen === null ? <Leeg titel="De koppelingen zijn nu niet te lezen" tekst="Of alles werkt, is dus niet te zeggen." /> : koppelingen.length === 0 ? <Leeg titel="Nog geen controle" tekst="De Koppelingwachter draait elke ochtend om 06:20." /> : koppelingen.map((k, i) => (
                    <Rij key={`${k.naam}-${i}`} voor={<Stip kleur={k.kleur} />} titel={<>{k.naam}{k.wie && <span className="oh-tijd"> · {k.wie}</span>}</>} sub={k.zin} />
                ))}
            </Lijst>

            <Lijst kop="AI-kosten per ketting per dag">
                {kosten === null ? <Leeg titel="De kosten zijn nu niet te lezen" tekst="Er kan dus wel iets uitgegeven zijn." /> : kosten.kettingen.length === 0 ? <Leeg titel="Geen AI-kosten" tekst="De afgelopen 7 dagen is er niets geboekt." /> : (
                    <div className="oh-tabel-rol">
                        <table className="oh-tabel">
                            <thead>
                                <tr><th>Ketting</th>{kosten.dagen.map((d) => <th key={d}>{dagKort.format(new Date(`${d}T12:00:00Z`))}</th>)}</tr>
                            </thead>
                            <tbody>
                                {kosten.kettingen.map((k) => (
                                    <tr key={k}><th>{k}</th>{kosten.dagen.map((d) => <td key={d}>{euro(bedrag(k, d))}</td>)}</tr>
                                ))}
                                <tr className="oh-totaal"><th>Samen</th>{kosten.dagen.map((d) => <td key={d}>{euro(kosten.kettingen.reduce((s, k) => s + bedrag(k, d), 0))}</td>)}</tr>
                            </tbody>
                        </table>
                    </div>
                )}
            </Lijst>
        </div>
    );
}
