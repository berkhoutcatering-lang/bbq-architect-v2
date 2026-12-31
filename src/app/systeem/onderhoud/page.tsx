/**
 * /systeem/onderhoud — of alles draait en klopt.
 *
 * Bovenaan de meldingen (wat er van jou nodig is), dan per geplande taak een
 * bolletje, de koppelingen en de AI-kosten per ketting per dag. Alleen voor de
 * Admin van het kantoor. Software leest; alleen de foutuitleg is AI.
 */
import { notFound } from 'next/navigation';
import { createServiceSupabase } from '@/lib/supabase-server';
import { Werkblad, WerkbladKop, Cijfers, Cijfer } from '@/components/werkblad/Werkblad';
import { onderhoudGebruiker } from '@/lib/onderhoud/toegang';
import { leesKosten, leesKoppelingen, leesLogboek, leesMeldingen, maakBolletjes, herstelUit } from '@/lib/onderhoud/server';
import { telling } from '@/lib/onderhoud/bolletjes';
import { NOODREM_EUR, amsterdamDag } from '@/lib/onderhoud/kosten';
import { issueLink } from '@/lib/onderhoud/reparatie';
import OnderhoudScherm from './OnderhoudScherm';

export const dynamic = 'force-dynamic';
const NIET_GELEZEN = 'nu niet te lezen';

export default async function OnderhoudPagina() {
    if (!(await onderhoudGebruiker())) notFound();
    const svc = createServiceSupabase();
    const nu = new Date();
    /* Lukt een bron niet, dan staat dat er; de rest blijft gewoon te zien. */
    const [logboek, koppel, kosten] = await Promise.all([
        leesLogboek(svc, nu).catch((e: unknown) => { console.error('[onderhoud] logboek:', e instanceof Error ? e.message : e); return null; }),
        leesKoppelingen(svc), leesKosten(svc, nu),
    ]);
    const meldingen = await leesMeldingen(svc, logboek ? herstelUit(logboek, koppel) : { gelukt: new Map(), koppelingen: koppel.koppelingen, koppelingenOp: koppel.op });
    const bolletjes = logboek && maakBolletjes(logboek, nu);
    const t = bolletjes && telling(bolletjes);

    /* Laatste 7 dagen, nieuwste eerst. */
    const dagen = Array.from({ length: 7 }, (_, i) => amsterdamDag(new Date(nu.getTime() - i * 86_400_000)));
    const kettingen = [...new Set(kosten.dagen.filter((d) => dagen.includes(d.dag)).map((d) => d.ketting))];

    const meldingenMetLink = meldingen && meldingen.map((m) => {
        const b = bolletjes?.find((x) => x.taak === m.taak);
        return {
            ...m,
            reparatieLink: m.soort === 'fout' && b ? issueLink({ taak: b.taak, wat: b.wat, reden: b.reden, fout: b.fout, laatsteGelukt: b.laatsteGelukt, uitleg: m.uitleg }) : null,
        };
    });

    return (
        <Werkblad>
            <WerkbladKop
                titel="Onderhoud"
                zin="Draait alles, en wat kost het?"
                uitleg={{
                    intro: 'Elke ochtend kijkt het onderhoud of alle geplande taken liepen en of de koppelingen werken.',
                    punten: [
                        { lead: 'Groen', text: 'de laatste run lukte en hij liep op tijd.' },
                        { lead: 'Oranje', text: 'één run gemist, of nog geen logregel.' },
                        { lead: 'Rood', text: 'mislukt of vaker gemist. Je krijgt een uitleg in gewone taal en kunt een reparatie laten klaarzetten. Loopt hij daarna weer goed, dan gaat de melding vanzelf weg.' },
                        { lead: 'Grijs', text: 'nog niet gelopen, omdat hij nog niet aan de beurt was.' },
                        { lead: 'Kosten', text: `per ketting per dag. Kost alles samen op één dag € ${NOODREM_EUR}, dan stopt het kantoor en vraagt het of het door mag.` },
                    ],
                }}
            />
            <OnderhoudScherm
                cijfers={<Cijfers>
                        {t ? <Cijfer kop="Taken" waarde={`${t.groen} groen`} sub={`${t.oranje} oranje · ${t.rood} rood${t.grijs ? ` · ${t.grijs} nog niet gelopen` : ''}`} let={t.rood > 0} />
                            : <Cijfer kop="Taken" waarde="Onbekend" sub={NIET_GELEZEN} let />}
                        {koppel.gelezen ? <Cijfer kop="Koppelingen" waarde={koppel.op ? `${koppel.koppelingen.filter((k) => k.kleur === 'groen').length} van ${koppel.koppelingen.length}` : 'Onbekend'} sub={koppel.op ? 'werken' : 'nog niet gecontroleerd'} let={koppel.koppelingen.some((k) => k.kleur === 'rood')} />
                            : <Cijfer kop="Koppelingen" waarde="Onbekend" sub={NIET_GELEZEN} let />}
                        {kosten.gelezen ? <Cijfer kop="AI vandaag" waarde={`€ ${kosten.vandaagEur.toFixed(2).replace('.', ',')}`} sub={`noodrem bij € ${NOODREM_EUR}`} let={kosten.vandaagEur >= NOODREM_EUR} />
                            : <Cijfer kop="AI vandaag" waarde="Onbekend" sub={NIET_GELEZEN} let />}
                    </Cijfers>}
                meldingen={meldingenMetLink}
                bolletjes={bolletjes}
                koppelingen={koppel.gelezen ? koppel.koppelingen : null}
                koppelingenOp={koppel.op}
                kosten={kosten.gelezen ? { dagen, kettingen, rijen: kosten.dagen.filter((d) => dagen.includes(d.dag)) } : null}
            />
        </Werkblad>
    );
}
