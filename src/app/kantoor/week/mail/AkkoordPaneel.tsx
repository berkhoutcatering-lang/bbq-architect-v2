'use client';

import { useState } from 'react';
import Button from '@/components/Button';
import type { Brief } from '@/lib/mailvoorkeur/proef';
import { briefRuimte, tijdstip, tijdTekst } from '@/lib/mailvoorkeur/planning';
import { bekijkPlanning, bekijkSelectie, keurCampagneGoed, trekPlanningIn } from './akkoord';
import s from './mail.module.css';

type Props = { orgId:string; gebruiker:string; brief:Brief; pakketSluit?:string; geldigTot?:number };
type Lijst = Awaited<ReturnType<typeof bekijkPlanning>>;

export default function AkkoordPaneel({orgId,gebruiker,brief,pakketSluit,geldigTot}:Props) {
    const [lijst,zetLijst] = useState<Lijst>(null);
    const [moment,kies] = useState('');
    const [sluit,beperk] = useState(pakketSluit ?? '');
    const [controle,toon] = useState<Awaited<ReturnType<typeof bekijkSelectie>>>(null);
    const [akkoord,vink] = useState(false);
    const [bezig,wacht] = useState(false);
    const [melding,meld] = useState('');
    const winkel = {org:orgId,gebruiker};
    const keuze = {...winkel,brief,moment,sluit};
    const op = tijdstip(moment), einde = tijdstip(sluit);
    const tempo = controle?.tempo ?? 1;
    const ruimte = op && einde ? briefRuimte(op,einde,tempo) : 0;
    const teGroot = controle && controle.aantal>ruimte;

    function reset() { toon(null); vink(false); meld(''); }

    async function doe(actie:'open'|'controle'|'goedkeuren'|'intrekken', id?:string) {
        if (bezig) return;
        if (actie==='controle' || actie==='goedkeuren') {
            if (geldigTot!==undefined && Date.now()>=geldigTot) {
                reset();
                meld('De voorraad is verlopen. Ververs het pakket en controleer de selectie opnieuw.');
                return;
            }
            if (actie==='goedkeuren' && teGroot) return;
        }
        wacht(true);
        reset();
        try {
            if (actie==='controle') {
                const r = await bekijkSelectie(keuze);
                if (r) toon(r);
                else meld('Geen geldige selectie. Controleer het tijdstip, je toegang en de bevestigde aanmeldingen.');
                return;
            }
            if (actie==='goedkeuren' && controle && akkoord) {
                const r = await keurCampagneGoed(keuze,controle.bewijs,true);
                meld(r ? 'Opgeslagen in de wachtrij. Bekijk de planning hieronder.' :
                    'Geen nieuw akkoord bevestigd. Controleer de selectie en kies een vrij verzendvenster van maximaal vijftien minuten.');
            }
            if (actie==='intrekken' && id) {
                const ok=await trekPlanningIn(winkel,id);
                meld(ok ? 'Ingetrokken voor de nog uit te voeren taken.' : 'Intrekken is niet bevestigd. Controleer opnieuw.');
            }
            const actueel=await bekijkPlanning(winkel);
            zetLijst(actueel);
            if (!actueel) meld('Geen toegang tot de winkelplanning. Controleer je account en de instellingen.');
        } catch {
            zetLijst(null);
            meld('De uitkomst is onbekend. Open de winkelplanning opnieuw voordat je verdergaat.');
        } finally { wacht(false); }
    }

    return <details className={s.kaart}>
        <summary>Winkelplanning · alleen voor de aangewezen eigenaar</summary>
        <p>Deze planning staat los van de oefenlijst. Na inschakeling gaat een goedgekeurd bericht naar de verzendwachtrij. Bekijk eerst de al geplande campagnes.</p>
        <Button type="button" variant="ghost" disabled={bezig} onClick={()=>doe('open')}>
            {lijst ? 'Planning vernieuwen' : 'Winkelplanning openen'}
        </Button>
        <p role="status">{bezig ? 'Bezig…' : melding}</p>
        {lijst && <>
            <h3>Openstaande opdrachten</h3>
            {!lijst.length && <p>Er staan geen opdrachten open.</p>}
            {lijst.map(p=><div key={p.id} className={s.order}>
                <strong>{p.onderwerp}</strong>
                <p>{tijdTekst(p.op)} · {p.aantal} open</p>
                {p.onzeker>0 && <p role="alert">Overdracht onzeker. De campagne is gepauzeerd. Controleer de uitkomst bij de maildienst voordat je opnieuw plant.</p>}
                {p.bezig>0 && <p>Een overdracht staat open. Bij een onderbreking eerst de uitkomst controleren.</p>}
                <Button type="button" variant="ghost" disabled={bezig} onClick={()=>{
                    if (window.confirm('De resterende opdrachten voor deze campagne intrekken?')) void doe('intrekken',p.id);
                }}>Resterende opdrachten intrekken</Button>
            </div>)}
            <h3>Bericht uit stap 1 gebruiken</h3>
            <p>Kies tijden voor Schoonoord en controleer ook de prijs en afhaaldagen in het bericht. De oefenlijst hierboven geeft geen akkoord voor deze planning.</p>
            <div className={s.wanneer}>
                <label className={s.veld}>Verzendmoment
                    <input type="datetime-local" value={moment} disabled={bezig} onChange={e=>{reset(); kies(e.target.value);}} />
                </label>
                <label className={s.veld}>Bestellen sluit
                    <input type="datetime-local" value={sluit} readOnly={!!pakketSluit} disabled={bezig} onChange={e=>{reset(); beperk(e.target.value);}} />
                </label>
            </div>
            {moment && sluit && (!op || !einde || einde<=op) && <p>Kies geldige tijden en plan de mail vóór de sluiting. Vermijd het uur waarin de klok wordt verzet.</p>}
            <Button type="button" variant="ghost" disabled={bezig || !op || !einde || einde<=op} onClick={()=>doe('controle')}>
                Controleer de winkelselectie
            </Button>
            {controle && op && einde && <div className={s.planning}>
                <article className={s.voorbeeld}>
                    <span>Aanbiedingen</span>
                    <h3>{brief.onderwerp}</h3>
                    <div>{brief.tekst}</div>
                    <p className={s.voet}>Je ontvangt deze mail omdat je koos voor aanbiedingen van Hop &amp; Bites.<br />
                        Afmelden voor aanbiedingen · persoonlijke link op {controle.website}</p>
                </article>
                <div>
                    <p>Afzender · Hop &amp; Bites</p>
                    <strong>{controle.aantal} bevestigde aanmeldingen voor aanbiedingen</strong>
                    <p>Gepland op {tijdTekst(op)}. Bestellen sluit op {tijdTekst(einde)}.</p>
                    <p>De selectie wordt opnieuw gecontroleerd. Dit voorbeeld vervalt na tien minuten of bij een wijziging.</p>
                    <p>Bij één taakstart per minuut passen hier maximaal {ruimte} brieven. Het ingestelde tempo is {tempo} per minuut. Een late start of storing kan dit aantal verlagen.</p>
                    {teGroot ? <p role="alert">Deze selectie past niet. Bij één start per minuut is er tot de sluiting ruimte voor maximaal {ruimte} van de {controle.aantal} brieven. Het verzendvenster duurt hooguit een kwartier. Er wordt geen deel van de lijst ingepland.</p> : <>
                    <label className={s.vink}>
                        <input type="checkbox" checked={akkoord} disabled={bezig} onChange={e=>vink(e.target.checked)} />
                        Ik geef toestemming voor deze campagne aan de geselecteerde winkelklanten.
                    </label>
                    <Button type="button" disabled={bezig || !akkoord} onClick={()=>doe('goedkeuren')}>Winkelcampagne goedkeuren</Button>
                    </>}
                </div>
            </div>}
        </>}
    </details>;
}
