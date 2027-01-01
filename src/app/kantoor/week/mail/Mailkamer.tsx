'use client';

import { useRef, useState } from 'react';
import { Mail, FileUp, ListChecks } from 'lucide-react';
import Button from '@/components/Button';
import { Werkblad, WerkbladKop } from '@/components/werkblad/Werkblad';
import { useOrg } from '@/lib/OrgContext';
import { useAuth } from '@/lib/AuthContext';
import { bewaarBrief, openBrief, geldig, leesNieuwsbrief, oefenlijst, planProef, toetsProef, uitsluiting, voorbeeld, type Brief, type Ronde } from '@/lib/mailvoorkeur/proef';
import AkkoordPaneel from './AkkoordPaneel';
import Dossiers from './Dossiers';
import Tijdplan from './Planning';
import s from './mail.module.css';

export default function Mailkamer() {
    const { user, loading } = useAuth();
    const { orgId, loading: wacht } = useOrg();
    return <Werkblad>
        <WerkbladKop titel="Weekendmail" terug={{ href: '/kantoor/week', label: 'De week' }}
            zin="Maak je aanbieding en kijk wie die na een afmelding nog zou ontvangen." />
        <a href="/kantoor/week/mail/historie">Bestaande contacten en afmeldingen controleren</a>
        {loading || wacht ? <p>Winkel ophalen…</p> : user && orgId
            ? <Proef key={user.id + orgId} orgId={orgId} gebruiker={user.id} />
            : <p>Log in en kies je winkel om te beginnen.</p>}
    </Werkblad>;
}

type Start = { brief:Brief; sluit:string; geldigTot:number | null };
export function Proef({ orgId, gebruiker, pakket }: { orgId: string; gebruiker: string; pakket?:Start }) {
    const [brief, zetBrief] = useState(pakket?.brief ?? voorbeeld);
    const [lijst, zetLijst] = useState(oefenlijst);
    const [ronde, zetRonde] = useState<Ronde | null>(null);
    const [uitslag, toon] = useState<ReturnType<typeof toetsProef> | null>(null);
    const [storing, zetStoring] = useState(false);
    const [bron, meld] = useState(pakket ? 'Nieuwsbrief en bestelsluiting uit dit pakket overgenomen' : 'Voorbeeld uit de winkel');
    const [inlezen, lees] = useState(false);
    const bestand = useRef<HTMLInputElement>(null);
    const aantal = lijst.filter(p => !uitsluiting(p)).length;
    const afgemeld = lijst[0].specials === 'afgemeld';
    const klacht = !!lijst[1].stop;

    function wijzig(b: Brief) {
        zetBrief(b);
        zetRonde(null);
        toon(null);
    }
    function herstel() {
        zetRonde(null);
        toon(null);
        zetLijst(oefenlijst());
        zetStoring(false);
    }
    function bewaar() {
        const tekst = bewaarBrief(brief);
        if (!tekst) return;
        const url = URL.createObjectURL(new Blob([tekst], { type:'text/plain;charset=utf-8' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = 'Weekendmail-concept.txt';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
    }
    async function open(f: File) {
        lees(true);
        zetRonde(null);
        toon(null);
        try {
            const tekst = f.size <= 100000 && /\.txt$/i.test(f.name) ? await f.text() : '';
            const eigen = openBrief(tekst);
            const b = eigen ?? leesNieuwsbrief(tekst);
            if (!b) return meld('Dit bestand past niet. Kies je opgeslagen mail of het tekstbestand met de vier concepten. Je mail is ongewijzigd.');
            wijzig(b);
            meld(eigen ? 'Je opgeslagen mail is geopend' : 'Nieuwsbrief uit je pakket overgenomen');
        } catch { meld('Lezen is mislukt. Je mail is ongewijzigd.'); }
        finally { lees(false); }
    }

    return <div className={s.blad}>
        <div className={s.strook}>
            <strong>Oefenlijst · 10 fictieve personen</strong>
            <span>Verzending staat uit</span>
        </div>
        <div className={s.kolommen}>
            <section className={s.kaart}>
                <div className={s.kop}><Mail size={20} aria-hidden="true" /><h2>1. Je aanbieding</h2></div>
                {pakket ? <p>Controleer afhaaldagen en prijs. De bestelsluiting komt uit je pakket. Bewaar je tekst vóór je het pakket wijzigt of de pagina verlaat.</p> : <>
                <p>Begin met het voorbeeld of laad de vier concepten van je pakket. Alleen de nieuwsbrief komt mee.</p>
                <div className={s.knoppen}>
                    <Button type="button" variant="ghost" loading={inlezen} icon={<FileUp size={17} />}
                        onClick={() => bestand.current?.click()}>Pakket of mail openen</Button>
                    <input type="file" hidden ref={bestand} accept=".txt" aria-label="Concepten van je pakket of opgeslagen mail"
                        onChange={e => {
                            const f = e.target.files?.[0];
                            e.target.value = '';
                            if (f) void open(f);
                        }} />
                </div>
                </>}
                <p role="status">{bron}</p>
                <label className={s.veld}>Onderwerp
                    <input disabled={inlezen} maxLength={135} value={brief.onderwerp}
                        onChange={e => wijzig({ ...brief, onderwerp:e.target.value })} />
                </label>
                <label className={s.veld}>Bericht
                    <textarea disabled={inlezen} rows={13} maxLength={4000} value={brief.tekst}
                        onChange={e => wijzig({ ...brief, tekst:e.target.value })} />
                </label>
                <p className={s.voet}>Je ontvangt deze mail omdat je koos voor aanbiedingen van Hop &amp; Bites.<br />
                    <strong>Afmelden voor aanbiedingen</strong> · voorbeeld</p>
                <Button type="button" variant="ghost" onClick={bewaar} disabled={!geldig(brief) || inlezen}>Concept bewaren</Button>
                <p>Je bewaart alleen de tekst als bestand. Zet de proef na elke wijziging opnieuw klaar.</p>
            </section>
            <section className={s.kaart}>
                <div className={s.kop}><ListChecks size={21} aria-hidden="true" /><h2>2. Voor het versturen</h2></div>
                <div className={s.cijfers}>
                    <div><b>{ronde?.ids.length ?? '–'}</b>Geselecteerd</div>
                    <div><b>{aantal}</b>Nu geschikt</div>
                    <div><b>{uitslag ? uitslag.ids.length : '–'}</b>Na controle</div>
                </div>
                {!ronde ? <>
                    <p>Deze aanbieding is alleen voor mensen die aanbiedingen hebben bevestigd. Probeer daarna wat een late afmelding doet.</p>
                    <Button type="button" disabled={!geldig(brief) || inlezen}
                        onClick={() => zetRonde(planProef(brief,lijst))}>Zet proef klaar</Button>
                    {!geldig(brief) && <p role="status">Vul een onderwerp en bericht in.</p>}
                </> : <>
                    <p>Verander iets nadat je de proef hebt klaargezet en controleer de lijst opnieuw.</p>
                    <div className={s.knoppen}>
                        <Button type="button" variant="ghost" disabled={afgemeld} onClick={() => {
                            zetLijst(lijst.map(p => p.id === 'p1' ? {...p,specials:'afgemeld'} : p));
                            toon(null);
                        }}>{afgemeld ? 'Sam is afgemeld' : 'Sam meldt zich af'}</Button>
                        <Button type="button" variant="ghost" disabled={klacht} onClick={() => {
                            zetLijst(lijst.map(p => p.id === 'p2' ? {...p,stop:'Klacht'} : p));
                            toon(null);
                        }}>{klacht ? 'Klacht van Noor' : 'Noor meldt een klacht'}</Button>
                    </div>
                    <label className={s.vink}><input type="checkbox" checked={storing}
                        onChange={e => { zetStoring(e.target.checked); toon(null); }} />Simuleer een storing</label>
                    <Button type="button" onClick={() => toon(toetsProef(ronde,brief,lijst,!storing))}>Laatste controle</Button>
                </>}
                <div role="status">
                    {afgemeld && <p>Sam wil nog wel bericht over nieuw aanbod. Deze aanbieding valt af.</p>}
                    {uitslag && <div className={s.resultaat}>
                        {uitslag.fout || <>
                            <strong>{uitslag.ids.length} van de {ronde?.ids.length} door de laatste controle</strong>
                            <div>{lijst.filter(p => uitslag.ids.includes(p.id)).map(p => p.naam).join(' · ') || 'Niemand'}</div>
                        </>}
                        <div>Er is niets verstuurd.</div>
                    </div>}
                </div>
                <details className={s.lijst}>
                    <summary>Wie valt af en waarom? ({lijst.length - aantal})</summary>
                    <dl className={s.rijen}>{lijst.map(p => <div key={p.id}>
                        <dt>{p.naam}</dt><dd>{uitsluiting(p) ?? 'Aanbiedingen bevestigd'}</dd>
                    </div>)}</dl>
                </details>
                {(ronde || afgemeld || klacht || storing) && <Button type="button" variant="ghost" onClick={herstel}>Herstel oefenlijst</Button>}
            </section>
        </div>
        {ronde && <Tijdplan ronde={ronde} brief={brief} lijst={lijst} controle={uitslag && !uitslag.fout ? uitslag.ids : null} bereikbaar={!storing} />}
        {pakket?.geldigTot===null ? <p role="alert">Het pakket of de voorraad is gewijzigd of verlopen. Ververs de voorraad. Neem bij een gewijzigd pakket de nieuwe nieuwsbrief over voordat je deze plant.</p> :
            <AkkoordPaneel key={JSON.stringify([orgId,gebruiker,brief,pakket?.geldigTot])} orgId={orgId} gebruiker={gebruiker}
                brief={brief} pakketSluit={pakket?.sluit} geldigTot={pakket?.geldigTot} />}
        {!pakket && <Dossiers orgId={orgId} gebruiker={gebruiker} />}
    </div>;
}
