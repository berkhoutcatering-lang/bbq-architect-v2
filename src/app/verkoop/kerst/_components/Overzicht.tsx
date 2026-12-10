'use client';

import { useMemo, useState } from 'react';
import { Printer } from 'lucide-react';
import { afhaaldagVoluit, euroKerst, hoeveelheidTekst, kerstFlessen, kerstProductie, type DagTotaal, type KerstOnderdeel } from '@/lib/winkel/kerstTellen';
import Button from '@/components/Button';
import { Blok, StatBlok } from '@/components/dashboard/today/Blokken';
import { extraRegel, volgendeAfhaaldag } from '@/lib/winkel/kerstBlokken';
import { negeerKerstLead, zetLeadOmOpnieuw } from '../actions';
import type { KerstLead, Melding, MomentRij } from './types';

interface Props {
    totalen: { dagen: DagTotaal[]; totaal: DagTotaal };
    onderdelen: KerstOnderdeel[];
    momenten: MomentRij[];
    leads: KerstLead[];
    vegaApart: boolean;
    herlaad: () => Promise<void>;
    melding: Melding;
    naarInhoud: () => void;
}

function dagKort(iso: string): string {
    const v = afhaaldagVoluit(iso);
    return v.charAt(0).toUpperCase() + v.slice(1);
}

export default function Overzicht({ totalen, onderdelen, momenten, leads, vegaApart, herlaad, melding, naarInhoud }: Props) {
    const [bezig, setBezig] = useState<string | null>(null);
    const t = totalen.totaal;
    const productie = useMemo(() => kerstProductie(onderdelen, totalen.dagen), [onderdelen, totalen.dagen]);
    const flessen = useMemo(() => kerstFlessen(totalen.dagen), [totalen.dagen]);
    const capaciteit = (dag: string) => momenten.find((m) => m.datum === dag)?.capaciteit ?? null;

    async function doe(sleutel: string, fn: () => Promise<{ error: string } | { data: unknown }>, gelukt: string) {
        setBezig(sleutel);
        try {
            const r = await fn();
            if ('error' in r) { melding(r.error, 'error'); return; }
            melding(gelukt, 'success');
            await herlaad();
        } finally {
            setBezig(null);
        }
    }

    const vandaagIso = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Amsterdam' });
    const volgende = volgendeAfhaaldag(totalen.dagen, vandaagIso);
    const dagenTot = (n: number) => (n === 0 ? 'vandaag' : n === 1 ? 'morgen' : `${n} dagen`);
    const dagKop = (d: string) => afhaaldagVoluit(d).split(' ').slice(1).join(' ');

    return (
        <div className="vd-raster">
            {leads.length > 0 && (
                <Blok kop="Nog niet in de productie" breed={12} className="kr-let-blok">
                    <div className="vd-sub vd-groot">{leads.length === 1 ? 'Eén bestelling staat' : `${leads.length} bestellingen staan`} nog niet in de productie. De klant heeft zijn bevestiging gekregen. Los de reden op en klik op <em>Zet om</em>; er gaat geen tweede mail.</div>
                    <div className="vd-tabel">
                        {leads.map((l) => (
                            <div key={l.id} className="ws-order" style={{ padding: '12px 20px' }}>
                                <div className="ws-order-kop">
                                    <div className="ws-order-naam">{l.naam}<span className="ws-order-nummer">aanvraag {l.id}</span></div>
                                    <div className="kr-acties kr-niet-printen">
                                        <Button disabled={bezig !== null} onClick={() => doe(`om:${l.id}`, () => zetLeadOmOpnieuw({ leadId: l.id }), 'In de productie gezet')}>{bezig === `om:${l.id}` ? 'Bezig…' : 'Zet om'}</Button>
                                        <Button variant="ghost" disabled={bezig !== null} onClick={() => doe(`neg:${l.id}`, () => negeerKerstLead({ leadId: l.id }), 'Uit de lijst gehaald')}>Geen bestelling</Button>
                                    </div>
                                </div>
                                <div className="ws-order-wat">
                                    {l.gasten ?? '?'} personen · {l.event_datum ? afhaaldagVoluit(l.event_datum) : 'geen dag'} · {l.email ?? ''}{l.telefoon ? ` · ${l.telefoon}` : ''}
                                </div>
                                <div className="ws-merk ws-merk-vuur" style={{ alignSelf: 'flex-start', whiteSpace: 'normal', height: 'auto', padding: '4px 10px' }}>{l.omzet_fout}</div>
                            </div>
                        ))}
                    </div>
                </Blok>
            )}

            <StatBlok kop="Personen" waarde={String(t.personen)} sub={`waarvan ${t.vega} vegetarisch`} />
            <StatBlok kop="Omzet" waarde={euroKerst(t.totaalCenten)} sub={t.openCenten > 0 ? `nog ${euroKerst(t.openCenten)} aan de balie` : 'alles betaald'} />
            <StatBlok kop="Eerste afhaalmoment" waarde={volgende ? dagenTot(volgende.over) : null} sub={volgende ? (volgende.over > 1 ? `tot ${afhaaldagVoluit(volgende.dag)}` : afhaaldagVoluit(volgende.dag)) : 'niets meer af te halen'} />
            <StatBlok kop="Aantal nog niet zeker" waarde={String(t.onzeker)} sub={t.onzeker > 0 ? (t.onzeker === 1 ? 'persoon, nog navragen' : 'personen, nog navragen') : 'alle aantallen zeker'} let={t.onzeker > 0} />

            <Blok kop="Afhalen per dag" breed={12} rechts={<span className="kr-kop-rechts">{t.orders} {t.orders === 1 ? 'bestelling' : 'bestellingen'} · {t.dozen} {t.dozen === 1 ? 'doos' : 'dozen'}{extraRegel(t) ? ` · ${extraRegel(t)}` : ''}</span>}>
                <div className="kr-dagen">
                    {totalen.dagen.map((d) => {
                        const cap = capaciteit(d.dag);
                        const vol = cap != null && d.dozen >= cap;
                        const datum = new Date(`${d.dag.slice(0, 10)}T12:00:00Z`);
                        const extra = extraRegel(d);
                        return (
                            <div key={d.dag} className={`kr-dag${d.orders ? '' : ' kr-dag-leeg'}`}>
                                <span className="vd-datumtegel" aria-hidden="true">
                                    <small>{datum.toLocaleDateString('nl-NL', { weekday: 'short', timeZone: 'UTC' }).replace('.', '')}</small>
                                    <b>{datum.getUTCDate()}</b>
                                    <small>dec</small>
                                </span>
                                <div className="kr-dag-tekst">
                                    <b>{d.personen} {d.personen === 1 ? 'persoon' : 'personen'}</b>
                                    {d.orders > 0 ? (
                                        <>
                                            <span className="vd-sub">{d.gewoon} gewoon · {d.vega} vega</span>
                                            <span className="vd-sub" style={vol ? { color: 'var(--ws-warn)' } : undefined}>{d.dozen}{cap != null ? ` van ${cap}` : ''} {d.dozen === 1 && cap == null ? 'doos' : 'dozen'}</span>
                                            {extra && <span className="vd-sub">{extra}</span>}
                                            {d.openCenten > 0 && <span className="vd-sub">nog {euroKerst(d.openCenten)} aan de balie</span>}
                                            <span className="vd-sub">{d.opgehaald > 0 ? `${d.opgehaald} van ${d.orders} opgehaald` : `${d.orders} ${d.orders === 1 ? 'bestelling' : 'bestellingen'}, nog niets opgehaald`}</span>
                                            {d.onzeker > 0 && <span className="vd-sub" style={{ color: 'var(--ws-warn)' }}>{d.onzeker} nog niet zeker</span>}
                                        </>
                                    ) : (
                                        <span className="vd-sub" title={dagKort(d.dag)}>geen bestellingen</span>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
                <div className="vd-sub" style={{ marginTop: 12 }}>Alleen geldige bestellingen; geannuleerde tellen niet mee.{!vegaApart && ' Vegetarisch komt uit de regel "Waarvan vegetarisch" in de opmerking.'}</div>
            </Blok>

            <Blok kop="Wat er gemaakt moet worden" breed={12} rechts={<Button variant="ghost" size="sm" className="kr-niet-printen" icon={<Printer size={14} />} onClick={() => window.print()}>Printen</Button>}>
                <div className="vd-sub">Per persoon × gewoon, plus per persoon vega × vegetarisch.</div>
                {productie.length === 0 ? (
                    <div className="vd-sub vd-groot">
                        Nog niet ingevuld wat er per persoon in de doos zit. <Button variant="ghost" className="kr-niet-printen" style={{ marginLeft: 8 }} onClick={naarInhoud}>Vul de inhoud in</Button>
                    </div>
                ) : (
                    <div className="vd-tabel">
                        <div className="ws-tabel-kop kr-prod-grid" style={{ ['--kr-dagen' as string]: totalen.dagen.length }}>
                            <span>Onderdeel</span>
                            {totalen.dagen.map((d) => <span key={d.dag} className="kr-getal">{dagKop(d.dag)}</span>)}
                            <span className="kr-getal">Totaal</span>
                        </div>
                        {productie.map((p) => (
                            <div key={p.onderdeel.id} className="ws-tabel-rij kr-prod-grid" style={{ cursor: 'default', ['--kr-dagen' as string]: totalen.dagen.length }}>
                                <div>
                                    <div style={{ fontWeight: 500 }}>{p.onderdeel.naam}</div>
                                    <div className="kr-zacht" style={{ fontSize: 12 }}>{p.onderdeel.soort}</div>
                                </div>
                                {totalen.dagen.map((d) => <span key={d.dag} className="kr-getal">{hoeveelheidTekst(p.perDag[d.dag] ?? 0, p.onderdeel.eenheid)}</span>)}
                                <span className="kr-getal"><b>{hoeveelheidTekst(p.totaal, p.onderdeel.eenheid)}</b></span>
                            </div>
                        ))}
                    </div>
                )}
            </Blok>

            {flessen.length > 0 && (
                <Blok kop="Flessen inpakken" breed={12}>
                    <div className="vd-sub">Een bierproeverij is één van elk bier, een wijnproeverij één fles van elke wijn (voor vier personen).</div>
                    <div className="vd-tabel">
                        <div className="ws-tabel-kop kr-prod-grid" style={{ ['--kr-dagen' as string]: totalen.dagen.length }}>
                            <span>Fles</span>
                            {totalen.dagen.map((d) => <span key={d.dag} className="kr-getal">{dagKop(d.dag)}</span>)}
                            <span className="kr-getal">Totaal</span>
                        </div>
                        {flessen.map((f) => (
                            <div key={f.naam} className="ws-tabel-rij kr-prod-grid" style={{ cursor: 'default', ['--kr-dagen' as string]: totalen.dagen.length }}>
                                <div style={{ fontWeight: 500 }}>{f.naam}</div>
                                {totalen.dagen.map((d) => <span key={d.dag} className="kr-getal">{f.perDag[d.dag] || '—'}</span>)}
                                <span className="kr-getal"><b>{f.totaal}</b></span>
                            </div>
                        ))}
                    </div>
                </Blok>
            )}
        </div>
    );
}
