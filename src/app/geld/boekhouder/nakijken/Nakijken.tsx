'use client';

/** Bonnen nakijken: één bon tegelijk, met de foto of pdf ernaast. Alles tegelijk bevestigen kan hier met opzet niet. */
import { useEffect, useMemo, useState, useTransition } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { getSignedUrlAction } from '@/app/archief/actions';
import BonPapier, { type Papier } from '@/components/BonPapier';
import Button from '@/components/Button';
import { Leeg, Lijst, Werkblad, WerkbladKop } from '@/components/werkblad/Werkblad';
import { keurInvoer, perKwartaal, watMist, type NakijkBon, type NakijkInvoer } from '@/lib/bonnenNakijken';
import { formatEur } from '@/lib/format';
import { leesBedrag } from '@/lib/kantoor/dossier/navraag';
import { PURCHASE_CODES, RGS_BY_CODE } from '@/lib/rgsCategories';
import { bevestigBon, trekIn } from './actions';
import s from './nakijken.module.css';

type Uitslag = { ok: true } | { ok: false; fout: string };
export interface NakijkDaden {
    papier: (bonId: number) => Promise<Papier | null>;
    bevestig: (i: NakijkInvoer & { bonId: number; versie: string | null }) => Promise<Uitslag>;
    trekIn: (bonId: number) => Promise<Uitslag>;
}
const ECHT: NakijkDaden = {
    papier: async (bonId) => { const r = await getSignedUrlAction({ bonId }); return r.ok ? { url: r.url, mime: r.mime } : null; },
    bevestig: bevestigBon, trekIn,
};

const tekst = (n: number | null) => n === null ? '' : n.toFixed(2).replace('.', ',');
/** Leeg is niet nul. Alleen als één van de twee btw-vakken gevuld is, telt het andere als nul. */
const euro = (t: string) => { const c = leesBedrag(t); return c === null ? null : c / 100; };

function Kaart({ bon, vandaag, eigenNaam, andere, daden, klaar, later }: {
    bon: NakijkBon; vandaag: string; eigenNaam: string | null; andere: readonly NakijkBon[]; daden: NakijkDaden; klaar: () => void; later: (() => void) | null;
}) {
    const [papier, setPapier] = useState<Papier | null | 'laden'>(bon.heeftBestand ? 'laden' : null);
    const [v, setV] = useState({ datum: bon.datum ?? '', totaal: tekst(bon.totaal), netto: tekst(bon.netto), btw9: tekst(bon.btw9), btw21: tekst(bon.btw21), verlegd: bon.verlegd ?? '', rgs: bon.rgs ?? '', pct: String(bon.zakelijkPct) });
    const [papierVink, setPapierVink] = useState(false);
    const [fout, setFout] = useState<string | null>(null);
    const [bezig, start] = useTransition();
    const zet = (veld: keyof typeof v) => (e: { target: { value: string } }) => { setFout(null); setV((o) => ({ ...o, [veld]: e.target.value })); };

    useEffect(() => {
        if (!bon.heeftBestand) return;
        let weg = false;
        daden.papier(bon.id).then((p) => { if (!weg) setPapier(p); }, () => { if (!weg) setPapier(null); });
        return () => { weg = true; };
    }, [bon.id, bon.heeftBestand, daden]);

    /* Wat er mist volgt wat hij invult: verbeterd is meteen weg uit de lijst. */
    const nu: NakijkBon = {
        ...bon, datum: v.datum || null, totaal: euro(v.totaal), netto: euro(v.netto), btw9: euro(v.btw9), btw21: euro(v.btw21),
        verlegd: v.verlegd === 'buiten_eu' || v.verlegd === 'binnen_eu' ? v.verlegd : null, rgs: v.rgs || null, rgsVoorstel: bon.rgsVoorstel && v.rgs === bon.rgs,
    };
    const mist = watMist(nu, vandaag, { eigenNaam, andere });
    const aftrek = ((nu.btw9 ?? 0) + (nu.btw21 ?? 0)) * Number(v.pct || 0) / 100;
    const naam = bon.naam ?? `Bon ${bon.id}`;

    function bevestig() {
        if (!v.btw9.trim() && !v.btw21.trim() && !nu.verlegd) { setFout('Vul de btw in. Staat er geen btw op de bon? Vul dan 0 in.'); return; }
        const btw9 = v.btw9.trim() ? euro(v.btw9) : 0, btw21 = v.btw21.trim() ? euro(v.btw21) : 0;
        if (nu.totaal === null || nu.netto === null || btw9 === null || btw21 === null) { setFout('Vul de bedragen in zoals ze op de bon staan, bijvoorbeeld 12,50.'); return; }
        const i: NakijkInvoer = { datum: v.datum, totaal: nu.totaal, netto: nu.netto, btw9, btw21, verlegd: nu.verlegd, rgs: v.rgs, zakelijkPct: v.pct.trim() ? Number(v.pct) : NaN };
        const nee = keurInvoer(i, vandaag) ?? (!papier && !papierVink ? 'Zet eerst het vinkje dat je de bon zelf hebt.' : null);
        if (nee) { setFout(nee); return; }
        start(async () => {
            const r = await daden.bevestig({ ...i, bonId: bon.id, versie: bon.versie }).catch((): Uitslag => ({ ok: false, fout: 'Geen verbinding. Er is niets bewaard; probeer het zo nog eens.' }));
            if (r.ok === false) setFout(r.fout); else klaar();
        });
    }

    return (
        <article className={s.bon} aria-label={naam}>
            {papier === 'laden' ? <p className={s.geen} role="status">De bon wordt opgehaald…</p>
                : papier ? <BonPapier papier={papier} naam={naam} />
                : <p className={s.geen}>{bon.heeftBestand ? 'De foto of pdf kon niet opgehaald worden. Vernieuw de pagina of pak de bon er zelf bij.' : 'Er zit geen foto of pdf bij deze bon.'}</p>}
            <div className={s.kaart}>
                <h2>{naam}</h2>
                {mist.length > 0 && <ul className={s.mist} aria-label="Wat er ontbreekt">{mist.map((m) => <li key={m.id} data-nodig={m.nodig || undefined}>{m.tekst}</li>)}</ul>}
                <div className={s.velden}>
                    <label className={s.breed}>Datum op de bon<input type="date" value={v.datum} max={vandaag} onChange={zet('datum')} /></label>
                    <label>Zonder btw<input inputMode="decimal" value={v.netto} onChange={zet('netto')} /></label>
                    <label>Totaal met btw<input inputMode="decimal" value={v.totaal} onChange={zet('totaal')} /></label>
                    <label>Btw 9%<input inputMode="decimal" value={v.btw9} placeholder="0,00" onChange={zet('btw9')} /></label>
                    <label>Btw 21%<input inputMode="decimal" value={v.btw21} placeholder="0,00" onChange={zet('btw21')} /></label>
                    <label className={s.breed}>Kostensoort<select value={v.rgs} onChange={zet('rgs')}>
                        <option value="">Kies een kostensoort</option>
                        {bon.rgs && !PURCHASE_CODES.includes(bon.rgs) && <option value={bon.rgs}>{RGS_BY_CODE[bon.rgs]?.label ?? bon.rgs}</option>}
                        {PURCHASE_CODES.map((c) => <option key={c} value={c}>{RGS_BY_CODE[c].label}</option>)}
                    </select></label>
                    <label className={s.breed}>Soort factuur<select value={v.verlegd} onChange={zet('verlegd')}>
                        <option value="">Gewone bon</option>
                        <option value="buiten_eu">Btw verlegd, van buiten de EU</option>
                        <option value="binnen_eu">Btw verlegd, uit een ander EU-land</option>
                    </select></label>
                    <label className={s.breed}>Zakelijk deel in procenten<input inputMode="numeric" value={v.pct} onChange={zet('pct')} /></label>
                </div>
                {(papier === null) && <label className={s.vink}><input type="checkbox" checked={papierVink} onChange={(e) => { setFout(null); setPapierVink(e.target.checked); }} />Ik heb deze bon zelf, op papier of in de mail.</label>}
                {fout && <p className={s.fout} role="alert">{fout}</p>}
                <div className={s.knoppen}>
                    <Button onClick={bevestig} loading={bezig} disabled={papier === 'laden'}>Klopt, telt mee</Button>
                    <Button variant="ghost" onClick={() => later?.()} disabled={bezig || !later}>Later</Button>
                </div>
                <p className={s.klein}>{aftrek ? `Je krijgt hier ${formatEur(aftrek)} btw van terug.` : nu.verlegd ? 'Verlegde btw geef je aan en trek je weer af.' : nu.btw9 === null && nu.btw21 === null ? 'De btw is nog niet ingevuld.' : 'Er staat geen btw op, dus je krijgt niets terug.'} Klopt betekent: het is zakelijk en de bon is echt.</p>
            </div>
        </article>
    );
}

export default function Nakijken({ bonnen, vandaag, eigenNaam, kwartaal, beginBon, daden = ECHT }: {
    bonnen: NakijkBon[] | null; vandaag: string; eigenNaam: string | null; kwartaal: string | null; beginBon: number | null; daden?: NakijkDaden;
}) {
    const [gedaan, setGedaan] = useState<number[]>([]);
    const groepen = useMemo(() => perKwartaal((bonnen ?? []).filter((b) => !gedaan.includes(b.id))), [bonnen, gedaan]);
    const metBon = groepen.find((g) => g.open.some((b) => b.id === beginBon));
    const [gekozen, setGekozen] = useState<string | null>(metBon?.sleutel ?? kwartaal);
    const [bonId, setBonId] = useState<number | null>(beginBon);
    const [laatste, setLaatste] = useState<{ id: number; naam: string } | null>(null);
    const [fout, setFout] = useState<string | null>(null);

    const groep = groepen.find((g) => g.sleutel === gekozen) ?? groepen.find((g) => g.open.length) ?? groepen[0];
    const plek = Math.max(0, groep?.open.findIndex((b) => b.id === bonId) ?? 0);
    const bon = groep?.open[plek];
    const open = groepen.reduce((n, g) => n + g.open.length, 0);
    const naar = (i: number) => { setFout(null); setBonId(groep?.open[i]?.id ?? null); window.scrollTo({ top: 0 }); };

    async function draaiTerug(id: number) {
        const r = await daden.trekIn(id).catch((): Uitslag => ({ ok: false, fout: 'Geen verbinding. Probeer het zo nog eens.' }));
        if (r.ok === false) { setFout(r.fout); return; }
        /* De versie is veranderd, dus de bon moet vers binnenkomen. */
        window.location.assign(`/geld/boekhouder/nakijken?bon=${id}`);
    }

    return (
        <Werkblad>
            <WerkbladKop titel="Bonnen nakijken" aantal={open || null} terug={{ label: 'Btw en afsluiten', href: '/geld/boekhouder?tab=afsluiten' }} zin="Eén bon per keer. Pas als jij zegt dat hij klopt, telt de btw mee." />
            {laatste && <p className={s.gedaan} role="status"><span>{laatste.naam} telt mee.</span><button type="button" onClick={() => draaiTerug(laatste.id)}>Toch niet</button></p>}
            {fout && <p className={s.fout} role="alert">{fout}</p>}
            {!bonnen ? <Lijst><Leeg titel="De bonnen konden niet gelezen worden" tekst="Vernieuw de pagina om het nog eens te proberen." /></Lijst>
                : !groep ? <Lijst><Leeg titel="Alle bonnen zijn nagekeken" tekst="Er wacht niets meer op je." /></Lijst>
                : <>
                    <div className={s.kwartalen} role="group" aria-label="Kwartaal">
                        {groepen.map((g) => <button key={g.sleutel} type="button" aria-pressed={g === groep} onClick={() => { setGekozen(g.sleutel); setBonId(null); setFout(null); }}>{g.naam}<em>{g.open.length}</em></button>)}
                    </div>
                    {bon && <>
                        <div className={s.blad}>
                            <span>Bon {plek + 1} van {groep.open.length}</span>
                            <div>
                                <button type="button" aria-label="Vorige bon" disabled={plek === 0} onClick={() => naar(plek - 1)}><ChevronLeft size={20} aria-hidden /></button>
                                <button type="button" aria-label="Volgende bon" disabled={plek >= groep.open.length - 1} onClick={() => naar(plek + 1)}><ChevronRight size={20} aria-hidden /></button>
                            </div>
                        </div>
                        <Kaart key={bon.id} bon={bon} vandaag={vandaag} eigenNaam={eigenNaam} andere={bonnen} daden={daden}
                            klaar={() => { const volgende = groep.open[plek + 1] ?? groep.open[plek - 1]; setGekozen(groep.sleutel); setLaatste({ id: bon.id, naam: bon.naam ?? `Bon ${bon.id}` }); setGedaan((o) => [...o, bon.id]); setBonId(volgende?.id ?? null); setFout(null); window.scrollTo({ top: 0 }); }}
                            later={groep.open.length > 1 ? () => naar((plek + 1) % groep.open.length) : null} />
                    </>}
                    {!bon && !groep.opSlot && <Lijst><Leeg titel="Dit kwartaal is nagekeken" /></Lijst>}
                    {groep.opSlot > 0 && <p className={s.klein} style={{ marginTop: 14 }}>{groep.opSlot} {groep.opSlot === 1 ? 'bon zit' : 'bonnen zitten'} in een afgesloten maand. Open die maand eerst weer bij Btw en afsluiten om {groep.opSlot === 1 ? 'hem' : 'ze'} te bevestigen.</p>}
                </>}
        </Werkblad>
    );
}
