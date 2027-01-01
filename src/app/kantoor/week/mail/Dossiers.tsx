'use client';

import { useState } from 'react';
import Button from '@/components/Button';
import { telOudeDossiers } from './actions';
import s from './mail.module.css';

type Resultaat = Awaited<ReturnType<typeof telOudeDossiers>>;

export default function Dossiers({ orgId, gebruiker }: { orgId: string; gebruiker: string }) {
    const [bezig, bezigMet] = useState(false);
    const [rapport, toon] = useState<Resultaat | null>(null);
    async function tel() {
        toon(null);
        bezigMet(true);
        try {
            const r = await telOudeDossiers(orgId);
            toon('error' in r || (r.organisatie === orgId && r.gebruiker === gebruiker)
                ? r : { error: 'Je winkel of account is veranderd. Open het overzicht opnieuw.' });
        } catch { toon({ error: 'Tellen is mislukt. Probeer het opnieuw.' }); }
        finally { bezigMet(false); }
    }
    const t = rapport && 'telling' in rapport ? rapport.telling : null;
    return <details className={s.kaart}>
        <summary>Oude websiteformulieren · alleen voor beheerders</summary>
        <p>Hier tel je op verzoek echte dossiers uit de gekozen winkel. Je ziet alleen aantallen. De oefenlijst blijft apart.</p>
        <Button type="button" variant="ghost" loading={bezig} onClick={tel}>Oude dossiers tellen</Button>
        <div role="status">
            {bezig && <p>Dossiers ophalen…</p>}
            {rapport && 'error' in rapport && <p>{rapport.error}</p>}
            {t && <>
                <dl className={s.rijen}>
                    <dt>Aanmeldingen nieuw aanbod</dt><dd>{t.aanmeldingen.afhaalmoment}</dd>
                    <dt>Waarvan ook aanbiedingen</dt><dd>{t.aanmeldingen.ookSpecials}</dd>
                    <dt>Afmeldverzoeken nieuw aanbod</dt><dd>{t.afmeldopdrachten.afhaalmoment}</dd>
                    <dt>Afmeldverzoeken aanbiedingen</dt><dd>{t.afmeldopdrachten.specials}</dd>
                    <dt>Onduidelijke afmeldverzoeken</dt><dd>{t.afmeldopdrachten.onduidelijk}</dd>
                    <dt>Oude tekstversie</dt><dd>{t.waarschuwingen.oudeTekstversie}</dd>
                    <dt>Afwijkende dossiers</dt><dd>{t.waarschuwingen.ongeldigDossier}</dd>
                    <dt>Onbekende afmeldlinks</dt><dd>{t.waarschuwingen.onbekendToken}</dd>
                    <dt>Dubbele afmeldlinks</dt><dd>{t.waarschuwingen.dubbelToken}</dd>
                    <dt>Extra dossiers bij hetzelfde adres</dt><dd>{t.waarschuwingen.meerdereDossiers}</dd>
                </dl>
                <p>Vrijgegeven adressen · {t.vrijgegeven}. Een persoon kan meerdere formulieren hebben ingevuld. Controleer alle afmeldingen en het bewijs van aanmelding vóór gebruik.</p>
            </>}
        </div>
    </details>;
}
