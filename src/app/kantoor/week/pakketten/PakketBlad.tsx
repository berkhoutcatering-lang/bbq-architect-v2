'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Button from '@/components/Button';
import { Werkblad, WerkbladKop } from '@/components/werkblad/Werkblad';
import { useOrg } from '@/lib/OrgContext';
import { useAuth } from '@/lib/AuthContext';
import { formatEur } from '@/lib/format';
import { vandaagISO } from '@/lib/websiteBijsturing';
import { Proef } from '../mail/Mailkamer';
import { leesNieuwsbrief, type Brief } from '@/lib/mailvoorkeur/proef';
import { bereken, MAX_LEEFTIJD, datum, herhaal, leesOpzet, maandafstand, maat, nieuw, plus, type Bron, type Pakket } from '@/lib/kantoor/pakketten/pakket';
import { leesActieBron, leesPakketVoorraad } from './actions';
import { leegPlan, type ActieBron } from '@/lib/kantoor/pakketten/advies';
import { SocialeKaart, Weekaanbod } from './Kanalen';
import Herhalen from './Herhalen';
import ActieKiezer from './ActieKiezer';
import a from './actie.module.css';
import s from './pakket.module.css';

function bewaar(naam: string, tekst: string) {
    const url = URL.createObjectURL(new Blob([tekst], { type: naam.endsWith('.json') ? 'application/json' : 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = naam;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function Aantal({ naam, waarde, zet }: { naam: string; waarde: string; zet: (v: string) => void }) {
    return <label>{naam}<input inputMode="numeric" maxLength={7} placeholder="…" value={waarde} onChange={e => zet(e.target.value)} /></label>;
}

function Kopieer({ tekst }: { tekst: string }) {
    const [melding, toon] = useState('');
    const veld = useRef<HTMLTextAreaElement>(null);
    async function kopieer() {
        try {
            await navigator.clipboard.writeText(tekst);
            toon('Gekopieerd');
        } catch {
            toon('Selecteer de tekst en kies kopiëren.');
        }
    }
    return <div className={s.knoppen}>
        <Button type="button" variant="ghost" onClick={kopieer}>Tekst kopiëren</Button>
        <span role="status">{melding}</span>
        {melding.startsWith('Selecteer') && <textarea ref={veld} onFocus={() => veld.current?.select()}
            aria-label="Tekst om te kopiëren" readOnly value={tekst} rows={5} />}
    </div>;
}

export default function PakketBlad() {
    const { user, loading } = useAuth();
    const { orgId, loading: wacht } = useOrg();
    return <Werkblad>
        <WerkbladKop titel="Pakket samenstellen" terug={{ href: '/kantoor/week', label: 'De week' }}
            zin="Eén afhaalactie voor keuken, winkel, website, nieuwsbrief en sociale media." />
        {loading || wacht ? <p>Winkel ophalen…</p> : user && orgId
            ? <Editor key={user.id + orgId} orgId={orgId} gebruiker={user.id} />
            : <p>Log in en kies je organisatie om te beginnen.</p>}
    </Werkblad>;
}

function Editor({ orgId, gebruiker }: { orgId: string; gebruiker: string }) {
    const [p, wijzig] = useState(() => nieuw(vandaagISO()));
    const [geplaatst,publicatie]=useState<{pakket:Pakket;link:string}|null>(null);
    const link=geplaatst?.pakket===p?geplaatst.link:'';
    const [bron, zetBron] = useState<Bron | ActieBron | null>(null);
    const [overdracht, naarMail] = useState<{versie:number; brief:Brief; pakket:Pakket; dossier:string; sluit:string} | null>(null);
    const [advies, kiesAdvies] = useState(false);
    const [plan, zetPlan] = useState(leegPlan);
    const [overgenomen, markeer] = useState<{ pakket:Pakket; bron:Bron } | null>(null);
    const bestandNr = useRef(0);
    const dag = useRef('');
    const [nu, klok] = useState(() => new Date());
    const [bezig, laden] = useState(true);
    const [fout, meld] = useState('');
    const [toon, aantalTonen] = useState(6);
    const [zoek, zoekOp] = useState('');
    const verzoek = useRef(0);
    const bestand = useRef<HTMLInputElement>(null);
    const haal = useCallback(async (metAdvies: boolean) => {
        const nr = ++verzoek.current;
        bestandNr.current++;
        laden(true);
        zetBron(null);
        meld('');
        try {
            const r = metAdvies ? await leesActieBron(orgId) : await leesPakketVoorraad(orgId);
            if (nr !== verzoek.current) return;
            if ('error' in r) meld(r.error);
            else if (orgId !== r.organisatie || gebruiker !== r.gebruiker) meld('De actieve winkel is gewijzigd. Log opnieuw in.');
            else {
                if ('vandaag' in r.data && typeof r.data.vandaag === 'string') {
                    if (dag.current && dag.current !== r.data.vandaag) zetPlan(leegPlan());
                    dag.current = r.data.vandaag;
                }
                klok(new Date());
                zetBron(r.data);
            }
        } catch { if (nr === verzoek.current) meld('Geen verbinding met de winkel. Ververs de voorraad.'); }
        finally { if (nr === verzoek.current) laden(false); }
    }, [orgId, gebruiker]);
    const ververs = () => haal(false);
    useEffect(() => {
        void haal(false);
        const tik = () => klok(new Date());
        const id = window.setInterval(tik, 10000);
        document.addEventListener('visibilitychange', tik);
        return () => { verzoek.current++; bestandNr.current++; clearInterval(id); document.removeEventListener('visibilitychange', tik); };
    }, [haal]);

    const zet = (deel: Partial<Pakket>) => {
        bestandNr.current++;
        wijzig(v => ({ ...v, ...deel }));
    };
    const vak = (i: number, deel: Partial<Pakket['afhalen'][number]>) =>
        zet({ afhalen: p.afhalen.map((a, j) => i === j ? { ...a, ...deel } : a) });
    const rij = (i: number, deel: Partial<Pakket['regels'][number]>) =>
        zet({ regels: p.regels.map((r,j) => i === j ? { ...r, ...deel } : r) });
    // Een gewone voorraadverversing leest geen planning en verkoopgeschiedenis.
    const vervallen = overgenomen && bron && bron !== overgenomen.bron;
    const uit = bron && !vervallen ? bereken(p, bron, nu, link) : null;
    const concept = uit?.concept;
    function openMail() {
        const tijd = new Date();
        klok(tijd);
        if (!bron || vervallen) return;
        const actueel = bereken(p,bron,tijd,link).concept;
        if (!actueel) return;
        const brief = leesNieuwsbrief(actueel.dossier);
        if (!brief) { meld('Controleer de lengte en opmaak van de nieuwsbrief.'); return; }
        if (overdracht && !window.confirm('Huidige mailtekst en proef vervangen door de nieuwsbrief uit dit pakket?')) return;
        naarMail({versie:(overdracht?.versie ?? 0)+1,brief,pakket:p,dossier:actueel.dossier,sluit:p.sluit+'T'+p.tijd});
        requestAnimationFrame(()=>document.getElementById('pakket-mail')?.scrollIntoView({block:'start'}));
    }
    const maand = maandafstand(p.afhalen[0].dag);
    const opties = bron?.producten.filter(x => !p.regels.some(r => r.id === x.id)
        && x.naam.toLowerCase().includes(zoek.trim().toLowerCase())) ?? [];

    async function openen(file: File) {
        const nr = ++bestandNr.current;
        try {
            const opzet = file.size <= 60000 && leesOpzet(await file.text());
            if (nr !== bestandNr.current) return;
            if (!opzet) { meld('Kies een opgeslagen pakketopzet van Hop & Bites.'); return; }
            if ((p.titel || p.regels.length || p.prijs || p.zin || p.keuken || p.afhalen.some(a => a.aantal)) && !window.confirm('Huidige invoer vervangen door deze opzet?')) return;
            markeer(null);
            wijzig(opzet);
            zoekOp('');
            void ververs();
        } catch { if (nr === bestandNr.current) meld('Het bestand kon niet worden geopend.'); }
    }

    const tabs = <div className={a.tabs} aria-label="Manier van samenstellen">
        <Button type="button" aria-pressed={advies} variant={advies ? 'brand' : 'ghost'} onClick={()=>{
            if (!advies) {
                if (overdracht && !window.confirm('De open mailtekst en proef verdwijnen als je naar de voorstellen gaat. Doorgaan?')) return;
                naarMail(null);
                kiesAdvies(true);
                void haal(true);
            }
        }}>Stel een actie voor</Button>
        <Button type="button" aria-pressed={!advies} variant={!advies ? 'brand' : 'ghost'} onClick={()=>{
            if (advies) { kiesAdvies(false); void ververs(); }
        }}>Zelf samenstellen</Button>
    </div>;
    if (advies) return <>{tabs}
        {bron && 'vandaag' in bron ? <ActieKiezer bron={bron} nu={nu} eigen={p} plan={plan} wijzig={zetPlan}
            vernieuw={()=>void haal(true)} opslaan={bewaar} gebruik={pakket=>{
                if ((p.titel || p.regels.length || p.prijs || p.zin || p.keuken || p.afhalen.some(v=>v.aantal))
                    && !window.confirm('Huidige invoer vervangen door deze actie, met de getoonde afhaaldagen en winkelbuffers?')) return;
                wijzig(pakket);
                markeer({ pakket,bron });
                klok(new Date());
                kiesAdvies(false);
                zoekOp('');
                requestAnimationFrame(()=>document.getElementById('pakket-resultaat')?.scrollIntoView({block:'start'}));
            }}/> : <div className={a.leeg} role="status">{bezig ? 'Voorraad, verkopen en keukentaken ophalen…' : fout}
            {!bezig && <Button type="button" variant="ghost" onClick={()=>void haal(true)}>Opnieuw proberen</Button>}</div>}
    </>;
    return <>{tabs}
    <p><a href="/kantoor/week/afhalen">Afhaallijst en reserveringen →</a></p>
    <Herhalen pakket={p} laad={opzet=>{
        if ((overdracht || p.titel || p.regels.length || p.prijs || p.zin || p.keuken || p.afhalen.some(v=>v.aantal))
            && !window.confirm('Huidige invoer en eventuele open mailproef vervangen? Bewaar eerst je opzet als je die wilt houden.')) return;
        markeer(null); naarMail(null); wijzig(opzet); zoekOp(''); void ververs();
    }}/>
    {vervallen && <div className={a.melding} role="alert">
        Alleen de voorraad is vernieuwd. Vergelijk opnieuw of vul de capaciteit en winkelbuffers zelf opnieuw in.
        <Button type="button" onClick={()=>{ kiesAdvies(true); void haal(true); }}>Opnieuw vergelijken</Button>
        <Button type="button" variant="ghost" onClick={()=>{
            markeer(null);
            zet({ keuken:'', regels:p.regels.map(r=>({...r,apart:''})) });
        }}>Zelf opnieuw invullen</Button>
    </div>}
    {overgenomen && !vervallen && <div className={a.melding} role="status">{overgenomen.pakket === p
        ? 'Voorstel overgenomen. Controleer de winkeluren, prijs en voorraad vóór gebruik.'
        : 'Je hebt het pakket aangepast. Kijk opnieuw naar de werktijd, afzet en bijdrage.'}</div>}
    <div className={s.blad}>
        <div className={s.balk}>
            <strong>Intern concept</strong><a className={s.spring} href="#pakket-resultaat">Naar jouw actie ↓</a>
            <span>Samenstellen reserveert geen voorraad. Website, social media en mail vragen elk een aparte keuze.</span>
            <div className={s.knoppen}>
                <input ref={bestand} type="file" accept=".json" hidden onChange={e => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) void openen(f);
                }} />
                <Button type="button" variant="ghost" onClick={() => bestand.current?.click()}>Opzet openen</Button>
                <Button type="button" variant="ghost" onClick={() => bewaar('Pakket-opzet.json', JSON.stringify(p, null, 2))}>Opzet bewaren</Button>
            </div>
        </div>
        <div className={s.links} id="pakket-invoer">
            <section>
                <h2>1. Wat zit erin?</h2>
                <div className={s.naam}>
                    <label>Naam van het pakket<input maxLength={80} placeholder="Bijv. Broodjes van de smoker voor twee" value={p.titel} onChange={e => zet({ titel: e.target.value })} /></label>
                    <label>Prijs incl. btw (€)<input inputMode="decimal" maxLength={7} placeholder="24,95" value={p.prijs} onChange={e => zet({ prijs: e.target.value })} /></label>
                </div>
                <label>Jouw zin voor de klant
                    <textarea rows={2} placeholder="Wat maakt deze combinatie lekker?" maxLength={160} value={p.zin} onChange={e => zet({ zin: e.target.value })} />
                </label>
                <p>Kies uit de actieve, alcoholvrije winkelproducten. Reserveringen zijn al afgetrokken. Houd per product apart wat in de winkel moet blijven.</p>
                {p.regels.map((r, i) => {
                    const product = bron?.producten.find(o => o.id === r.id);
                    const stand = uit?.onderdelen.find(o => o.id === r.id);
                    const eenheid = r.eenheid === 'gram' ? 'g' : 'st.';
                    return <div className={s.product} key={r.id + i}>
                        <div className={s.kop}><strong>{product?.naam ?? (bezig ? 'Ophalen…' : 'Product niet gevonden')}</strong>
                            <Button type="button" variant="ghost" aria-label={'Verwijder ' + (product?.naam ?? 'regel ' + (i + 1))}
                                onClick={() => zet({ regels: p.regels.filter((_, j) => j !== i) })}>Verwijder</Button>
                        </div>
                        <div className={s.twee}>
                            <Aantal naam={'Per pakket (' + eenheid + ')'} waarde={r.per} zet={per => rij(i, { per })} />
                            <Aantal naam={'Apart houden (' + eenheid + ')'} waarde={r.apart} zet={apart => rij(i, { apart })} />
                        </div>
                        <details><summary>Naam voor de klant{r.klantnaam && ' · ' + r.klantnaam}</summary>
                            <label>Klantnaam<input maxLength={80} placeholder={product?.naam} value={r.klantnaam ?? ''} onChange={e => rij(i, { klantnaam:e.target.value })} /></label>
                        </details>
                        {product && uit && !uit.verlopen && <small>{product.vrij == null ? 'Telling ontbreekt' : maat(product.vrij, product.eenheid) + ' vrij'}
                            {stand && ' · ruimte voor ' + stand.sets + ' pakketten'}</small>}
                    </div>;
                })}
                {uit?.verlopen && <Button variant="ghost" type="button" onClick={ververs}>Voorraad verlopen · ververs</Button>}
                {bron && !uit?.verlopen && p.regels.length < 20 && <>
                    <label>Product zoeken<input type="search" value={zoek} placeholder="Zoek op naam" onChange={e => { zoekOp(e.target.value); aantalTonen(6); }} /></label>
                    <div className={s.keuzes}>
                        {opties.slice(0, toon).map(o => <Button variant="ghost" key={o.id} type="button" disabled={o.vrij == null} onClick={() => {
                            zet({ regels: [...p.regels, { id: o.id, eenheid: o.eenheid, per: o.eenheid === 'stuk' ? '1' : '', apart: '0' }] });
                            zoekOp(''); aantalTonen(6);
                        }}><span>+ {o.naam}</span><small>{o.vrij == null ? 'Geen telling' : maat(o.vrij, o.eenheid) + ' vrij'}</small></Button>)}
                    </div>
                    {opties.length > toon && <Button variant="ghost" type="button" onClick={() => aantalTonen(n => n + 12)}>Meer producten tonen</Button>}
                    <small>{!opties.length ? 'Geen andere producten gevonden.' : opties.length > toon ? 'Typ verder om te zoeken in ' + opties.length + ' producten.' : 'Gebruik hele grammen en stuks.'}</small>
                </>}
            </section>
            <section>
                <h2>2. Hoeveel kun je maken?</h2>
                <Aantal naam="Maximaal inpakken met de beschikbare tijd en dozen" waarde={p.keuken} zet={keuken => zet({ keuken })} />
                <div className={s.twee}>
                    <label>Reserveren tot<input type="date" min={plus(vandaagISO(nu), 1)} value={p.sluit} onChange={e => zet({ sluit: e.target.value })} /></label>
                    <label>Uiterlijk om<input type="time" value={p.tijd} onChange={e => zet({ tijd: e.target.value })} /></label>
                </div>
                <p>Controleer de voorgestelde tijden en zorg dat de winkel vóór de sluiting open is. Vul het aantal beschikbare afhaalplekken in pakketten in.</p>
                {p.afhalen.map((a,i) => <div key={i} className={s.product}>
                    <div className={s.kop}><strong>{datum(a.dag)}</strong>
                        {p.afhalen.length > 1 && <Button type="button" variant="ghost" aria-label={'Verwijder afhaalmoment ' + (i+1)} onClick={() => zet({ afhalen: p.afhalen.filter((_,j) => j !== i) })}>Verwijder</Button>}
                    </div>
                    <div className={s.twee}>
                        <label>Afhaaldag<input type="date" value={a.dag} onChange={e => vak(i, { dag: e.target.value })} /></label>
                        <Aantal naam="Pakketten" waarde={a.aantal} zet={aantal => vak(i, { aantal })} />
                        <label>Vanaf<input type="time" value={a.van} onChange={e => vak(i, { van: e.target.value })} /></label>
                        <label>Tot<input type="time" value={a.tot} onChange={e => vak(i, { tot: e.target.value })} /></label>
                    </div>
                </div>)}
                {p.afhalen.length < 2 && <Button type="button" variant="ghost" onClick={() => zet({ afhalen: [...p.afhalen, { dag: plus(p.afhalen[0].dag, 1), van: '10:00', tot: '14:00', aantal: '' }] })}>Tweede afhaaldag toevoegen</Button>}
            </section>
        </div>
        <div className={s.rechts} id="pakket-resultaat">
            <section aria-label="Pakketcontrole">
                <div className={s.kop}><h2>3. Jouw actie</h2><a className={s.spring} href="#pakket-invoer">Terug naar invoer ↑</a>
                    <Button variant="ghost" type="button" disabled={bezig} onClick={ververs}>{bezig ? 'Ophalen…' : 'Voorraad verversen'}</Button>
                </div>
                {fout && <p role="alert">{fout}</p>}
                {bron && uit && <>
                    <small>Stand van {new Date(bron.gelezen).toLocaleTimeString('nl-NL', { timeZone: 'Europe/Amsterdam' })} · vijf minuten geldig</small>
                    {!uit.verlopen && <div className={s.cijfers}>
                        <div><small>Voorraad</small><b>{uit.voorraad ?? '—'}</b></div>
                        <div><small>Haalbaar</small><b>{uit.grens ?? '—'}</b></div>
                        <div><small>Gepland</small><b>{Number.isFinite(uit.totaal) ? uit.totaal : '—'}</b></div>
                    </div>}
                    <div role="status">
                        {!uit.verlopen && uit.beperkt.length > 0 && <p>Beperkt door {uit.beperkt.join(' en ')}.</p>}
                        {uit.fouten.length > 0 && <p className={s.melding}>{uit.fouten[0]}</p>}
                        {concept && <strong>Bij uitverkoop {formatEur(uit.totaal * uit.prijs / 100)} omzet incl. btw</strong>}
                    </div>
                </>}
            </section>
            {concept && <section>
                <h2>Concepten</h2>
                <p>{concept.controle}</p>
                {link&&<p>De reserveringslink is opgenomen in de nieuwe concepten. Controleer het <a href={link} target="_blank" rel="noopener noreferrer">aanbod op de website</a> vóór je iets deelt.</p>}
                <details open><summary>Keuken per afhaalmoment</summary><div>Raming · geen bestellingen</div><p>{concept.keukenplan}</p></details>
                <details><summary>Website · weekaanbod</summary>
                    {concept.web ? <small>Voorstel van {datum(concept.web.van)} t/m {datum(concept.web.tot)} · beheer de homepage hieronder</small>
                        : <div role="alert">Kort de tekst in met {concept.tekst.length - 400} tekens voor de website.</div>}
                    <p><strong>{p.titel}</strong></p><p>{concept.tekst}</p>{concept.web && <Kopieer key={concept.tekst} tekst={concept.tekst} />}
                </details>
                <details><summary>Winkelkaart</summary><p>{concept.kaart}</p><Kopieer key={concept.kaart} tekst={concept.kaart} /></details>
                <details><summary>Nieuwsbrief · specials</summary><p>{concept.mail}</p><Kopieer key={concept.mail} tekst={concept.mail} /><small>Planning en definitief akkoord staan in de mailkamer. De verzenddienst voegt de persoonlijke afmeldlink toe.</small></details>
                <details><summary>Instagram en Facebook</summary><p>{concept.post}</p><Kopieer key={concept.post} tekst={concept.post} /><small>Fototip · Zet één portie vooraan en laat de hele doos erachter zien.</small>
                    <SocialeKaart key={JSON.stringify([p,bron?.gelezen])} p={p} post={concept.post} gelezen={bron?.gelezen??0}/></details>
                <Button type="button" onClick={openMail}>Open als weekendmail</Button>
                <Button type="button" variant="ghost" onClick={() => {
                    const tijd = new Date();
                    klok(tijd);
                    const actueel = bron && bereken(p, bron, tijd, link).concept;
                    if (actueel) bewaar('Pakket-' + p.sluit + '-intern.txt', actueel.dossier);
                }}>Concepten downloaden</Button>
            </section>}
            <Weekaanbod key={JSON.stringify([p,bron?.gelezen,!!concept])} org={orgId} gebruiker={gebruiker} p={p} gelezen={bron?.gelezen??0} web={concept?.web} intro={concept?.intro} geplaatst={url=>publicatie(url?{pakket:p,link:url}:null)}/>
            <section>
                <h2>Volgende ronde</h2>
                <p>Bewaar je opzet als bestand om later verder te werken. Bij doorschuiven blijven de inhoud en prijs staan. Controleer de winkelbuffer en vul de aantallen opnieuw in.</p>
                {maand != null && <small>Bij een maand blijft de afhaalweekdag gelijk. De volgende afhaaldag is {datum(plus(p.afhalen[0].dag, maand))}.</small>}
                <div className={s.knoppen}>{([7,14,28,'maand'] as const).map(d =>
                    <Button type="button" variant="ghost" key={d} disabled={d === 'maand' && maand == null} onClick={() => {
                        if ((p.keuken || p.afhalen.some(a => a.aantal)) && !window.confirm('Datums doorschuiven en geplande aantallen wissen?')) return;
                        markeer(null);
                        const volgende = herhaal(p, d);
                        wijzig(overgenomen ? {...volgende, regels:volgende.regels.map(r=>({...r,apart:''}))} : volgende);
                        void ververs();
                    }}>+ {d === 'maand' ? '1 maand' : d === 7 ? '1 week' : (d/7) + ' weken'}</Button>)}</div>
            </section>
        </div>
    </div>
    {overdracht && <section id="pakket-mail">
        <h2>Weekendmail van dit pakket</h2>
        <Proef key={overdracht.versie} orgId={orgId} gebruiker={gebruiker}
            pakket={{brief:overdracht.brief,sluit:overdracht.sluit,
                geldigTot:bron && overdracht.pakket===p && overdracht.dossier===concept?.dossier ? bron.gelezen+MAX_LEEFTIJD : null}} />
    </section>}</>;
}
