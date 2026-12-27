import { WerkbladKop, Werkblad } from '@/components/werkblad/Werkblad';
import { KLAARLEGBRON, KLAARLEGGEN, LATER, MELDFORMULIER, MELDREGELS, NAGELEZEN_OP } from '@/lib/chef/nood';
import { dagKort } from '@/lib/chef/tonen';
import PrintKnop from '../_components/PrintKnop';

export const metadata = { title: 'Keuken · Chef · noodkaart' };
const TERUG = { label: 'Chef', href: '/keuken/chef' };
const Vak = ({ naam }: { naam: string }) => <div>{naam}<span className="ch-schrijf" /></div>;
const kort = (url: string) => url.replace('https://www.', '').replace('https://', '');

/** Staat vast in de app: geen database, geen AI. Print hem en hang hem op, dan werkt hij ook zonder app. */
export default function Noodkaart() {
    const bronnen = [...new Set(MELDREGELS.map((r) => r.bron)), KLAARLEGBRON];
    return <Werkblad maat="smal">
        <div className="ch-nietprinten"><WerkbladKop titel="Noodkaart" terug={TERUG} zin="Print hem en hang hem in de keuken. Dan werkt hij ook zonder app." acties={<PrintKnop />} /></div>
        <article className="ch-papier wb-lijst"><div className="ch-stuk ch-kaart">
            <h1>Er is iets mis met eten</h1>
            <p><b>Niet proeven. Niet verkopen. Niet weggooien.</b> Ruiken of proeven bewijst niet dat eten goed is.</p>
            <ol>
                <li>Is er iemand ernstig ziek of benauwd? Bel 112.</li>
                <li>Zet alles van deze partij apart en schrijf erop: DICHT, NIET GEBRUIKEN.</li>
                <li>Schrijf hieronder op wat je ziet, waar het stond en hoe lang.</li>
                <li>Zoek uit waar de rest is: koeling, vriezer, winkel, klant.</li>
                <li>Kijk op de meldwijzer of je moet melden. De klok loopt vanaf het moment dat je iets vermoedt.</li>
            </ol>
            <div className="ch-invul"><Vak naam="Product" /><Vak naam="Partijnummer" /><Vak naam="Dag en tijd ontdekt" /><Vak naam="Wie ontdekte het" /><Vak naam="Wat is er mis" /><Vak naam="Temperatuur nu" /><Vak naam="Aantal apart gezet" /><Vak naam="Waar is de rest" /></div>
            <h2>Melden bij de NVWA</h2>
            <ul>{MELDREGELS.map((r) => <li key={r.tekst}>{r.tekst} <sup>{bronnen.indexOf(r.bron) + 1}</sup></li>)}</ul>
            <p>Meldformulier: <a href={MELDFORMULIER} target="_blank" rel="noopener noreferrer">{kort(MELDFORMULIER)}</a></p>
            <h2>Leg dit klaar <sup>{bronnen.length}</sup></h2>
            <ul>{KLAARLEGGEN.map((t) => <li key={t}>{t}</li>)}</ul>
            <p>Mag later: {LATER.join(', ').toLowerCase()}.</p>
            <h2>Waar dit vandaan komt</h2>
            <ol className="ch-bronnen">{bronnen.map((b) => <li key={b}><a href={b} target="_blank" rel="noopener noreferrer">{kort(b)}</a></li>)}</ol>
            <p className="ch-stil">Nagelezen op {dagKort(NAGELEZEN_OP)}. Twijfel je of de regels nog kloppen, dan geldt de site van de NVWA.</p>
        </div></article>
    </Werkblad>;
}
