'use client';

import { useState } from 'react';
import Button from '@/components/Button';
import type { Brief } from '@/lib/mailvoorkeur/proef';
import { tijdstip, tijdTekst } from '@/lib/mailvoorkeur/planning';
import { bekijkPlanning, bekijkSelectie, keurCampagneGoed, trekPlanningIn } from './akkoord';
import s from './mail.module.css';

type Props = { orgId:string; gebruiker:string; brief:Brief };
type Lijst = Awaited<ReturnType<typeof bekijkPlanning>>;

export default function AkkoordPaneel({orgId,gebruiker,brief}:Props) {
    const [lijst,zetLijst] = useState<Lijst>(null);
    const [moment,kies] = useState('');
    const [sluit,beperk] = useState('');
    const [controle,toon] = useState<Awaited<ReturnType<typeof bekijkSelectie>>>(null);
    const [akkoord,vink] = useState(false);
    const [bezig,wacht] = useState(false);
    const [melding,meld] = useState('');
    const winkel = {org:orgId,gebruiker};
    const keuze = {...winkel,brief,moment,sluit};
    const op = tijdstip(moment), einde = tijdstip(sluit);

    function reset() { toon(null); vink(false); meld(''); }

    async function doe(actie:'open'|'controle'|'goedkeuren'|'intrekken', id?:string) {
        if (bezig) return;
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
                    'Geen nieuw akkoord bevestigd. Controleer de planning en de selectie opnieuw.');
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
                    <input type="datetime-local" value={sluit} disabled={bezig} onChange={e=>{reset(); beperk(e.target.value);}} />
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
                    <label className={s.vink}>
                        <input type="checkbox" checked={akkoord} disabled={bezig} onChange={e=>vink(e.target.checked)} />
                        Ik geef toestemming voor deze campagne aan de geselecteerde winkelklanten.
                    </label>
                    <Button type="button" disabled={bezig || !akkoord} onClick={()=>doe('goedkeuren')}>Winkelcampagne goedkeuren</Button>
                </div>
            </div>}
        </>}
    </details>;
}
