'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { Leeg, Lijst, Melding, Werkbalk, Werkblad, WerkbladKop } from '@/components/werkblad/Werkblad';
import type { Kandidaat } from '@/lib/winkel/bonKoppelen';
import { bestellingHref } from '@/lib/winkel/bestellingLink';
import { euro } from '@/lib/winkel/ophalen';
import ToonbankTabs from '../_components/ToonbankTabs';
import KassabonKoppelen from './KassabonKoppelen';
import type { SluitStand } from './laden';
import s from './afsluiten.module.css';

type Uitkomst<T> = { data: T } | { error: string };
export interface SluitActies {
    zoek: (order: number, nummer: string) => Promise<Uitkomst<Kandidaat[]>>;
    koppel: (order: number, bon: string) => Promise<Uitkomst<string>>;
    los: (order: number) => Promise<Uitkomst<string>>;
}
const dagTekst = (dag: string) => new Date(dag + 'T12:00:00Z').toLocaleDateString('nl-NL', { timeZone: 'Europe/Amsterdam', weekday: 'short', day: 'numeric', month: 'short' });

export default function Afsluiten({ open, gekoppeld, isAdmin, begin = '', acties, klaar }: SluitStand & { isAdmin: boolean; begin?: string; acties: SluitActies; klaar: () => void }) {
    const [zoek, setZoek] = useState(begin);
    const [gelukt, meld] = useState('');
    const past = (o: { naam: string; nummer: string }) => `${o.naam} ${o.nummer}`.toLowerCase().includes(zoek.trim().toLowerCase());
    const lijst = open?.filter(past) ?? [], al = gekoppeld?.filter(past) ?? [];
    const af = (tekst: string) => { meld(tekst); klaar(); };
    return (
        <Werkblad>
            <WerkbladKop
                titel="Toonbank"
                zin={[
                    !open ? 'Nu niet te lezen wat er nog openstaat.' : open.length === 0 ? 'Alle oude bestellingen zijn afgesloten.'
                        : open.length === 1 ? '1 oude bestelling staat nog open.' : `${open.length} oude bestellingen staan nog open.`,
                    isAdmin ? '' : 'Alleen een beheerder (Admin) kan een kassabon koppelen.',
                ].filter(Boolean).join(' ')}
                uitleg={{
                    intro: 'Afhaalbestellingen waarvan de dag voorbij is en waar nog geld openstaat. Meestal zijn ze op de kassa los aangeslagen, zonder de bestelling erbij.',
                    punten: [
                        { lead: 'Kassabon koppelen', text: 'sluit de bestelling af met de bon die er al is. De omzet blijft bij die bon en telt niet nog een keer.' },
                        { lead: 'Voorraad', text: 'verandert niet. Je ziet wel wat je nog moet natellen.' },
                        { lead: 'Twijfel je?', text: 'Laat de bestelling dan open.' },
                    ],
                }}
            />
            <ToonbankTabs actief="afsluiten" />
            {gelukt && <Melding icoon={<CheckCircle2 size={15} />}>{gelukt}</Melding>}
            {(!open || !gekoppeld) && <Melding icoon={<AlertTriangle size={15} />}>Niet alles kon geladen worden. Ververs de pagina.</Melding>}
            {((open?.length ?? 0) + (gekoppeld?.length ?? 0) > 5 || zoek) && <Werkbalk zoek={zoek} onZoek={setZoek} zoekTekst="Zoek op naam of nummer" />}
            {open && (
                <Lijst kop="Nog af te sluiten">
                    {lijst.length === 0 && <Leeg icoon={<CheckCircle2 size={20} />} titel={zoek ? 'Niets gevonden' : 'Niets meer open'} />}
                    {lijst.map((o) => (
                        <article key={o.id} className={s.rij} aria-label={`${o.naam}, ${o.nummer}`}>
                            <div className={s.kop}><strong>{o.naam}</strong><strong>{o.openCents > 0 ? euro(o.openCents) : 'prijs volgt'}</strong></div>
                            <p className={s.stil}>{dagTekst(o.dag)} · <Link href={bestellingHref(o.nummer)}>{o.nummer}</Link> · {o.wat}</p>
                            {o.stand === 'prijs' ? <p>Hier ontbreekt nog een prijs. <Link href={bestellingHref(o.nummer)}>Vul die eerst in</Link>.</p>
                                : o.stand === 'deels' ? <p>Hiervan is al een deel vooruit betaald. Dat kan niet met een kassabon worden afgesloten.</p>
                                : isAdmin && <KassabonKoppelen naam={o.naam} nummer={o.nummer} open={o.openCents} kassabon={null} klaar={af}
                                    zoek={(n) => acties.zoek(o.id, n)} koppel={(bon) => acties.koppel(o.id, bon)} los={() => acties.los(o.id)} />}
                        </article>
                    ))}
                </Lijst>
            )}
            {al.length > 0 && (
                <div style={{ marginTop: 16 }}>
                    <Lijst kop="Laatst gekoppeld">
                        {al.map((k) => (
                            <article key={k.id} className={s.rij} aria-label={`${k.naam}, ${k.nummer}`}>
                                <div className={s.kop}><strong>{k.naam}</strong><strong>{euro(k.cents)}</strong></div>
                                <p className={s.stil}><Link href={bestellingHref(k.nummer)}>{k.nummer}</Link> · kassabon {k.bon.nummer} van {dagTekst(k.bon.dag)}</p>
                                {isAdmin && <KassabonKoppelen naam={k.naam} nummer={k.nummer} open={0} kassabon={k.bon} klaar={af}
                                    zoek={(n) => acties.zoek(k.id, n)} koppel={(bon) => acties.koppel(k.id, bon)} los={() => acties.los(k.id)} />}
                            </article>
                        ))}
                    </Lijst>
                </div>
            )}
        </Werkblad>
    );
}
