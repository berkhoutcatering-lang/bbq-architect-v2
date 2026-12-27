import { describe, expect, it } from 'vitest';
import type { BewijsStuk, Bundel } from './bewijs';
import { keur, type ChefAntwoord } from './keuring';
import { dubbelzinnig, faseOpbrengst, getal } from './rekenen';
import { grensAntwoord } from './vast';
import { sommen, vraagSoort } from './vraag';

/* Zinnen die een aparte keurder vond. Verzonnen antwoorden; geen enkele temperatuur of tijd hieronder is een advies. */
const stuk = (nr: string, tekst: string, x: Partial<BewijsStuk> = {}): BewijsStuk => ({ nr, tekst, soort: 'S', sterkte: 'eigen', bevestigd: true, dier: 'kip', bereiding: null, beperking: null, label: 'x', href: null, ...x });
const bundel = (vraag = 'Hoe wordt mijn kippendij malser?'): Bundel => ({
    vraag, product: 'Kippendij', dier: 'kip', berekeningen: [], blokkades: [], onbekend: [],
    stukken: [stuk('1', 'Werkwijze: 4 uur roken op 111 graden tot een kern van 88 graden. Daarna 16 uur in de koeling laten liggen.'), stuk('2', 'Zalm is mooi bij 52 graden.', { dier: 'vis', sterkte: 'oranje', soort: 'B' }), stuk('3', 'De overheid noemt 99 graden als grens.', { sterkte: 'officieel', soort: 'B', dier: null }), stuk('4', 'Er ging 55 van de partij in de saus, 20 g per bak.')],
});
const goed: ChefAntwoord = {
    oordeel: 'Ik zou de kippendij langzamer garen.', waarom: 'Dan blijft er meer vocht in.', weten: [{ tekst: 'Dit is je eigen werkwijze.', nrs: ['1'] }], niet_weten: [], mogelijkheden: [], tegenargument: 'Het duurt langer.',
    proef: { verschil: 'Tempo', uitvoering: 'Half snel, half langzaam.', meten: 'Weeg voor en na.', verwachting: 'Langzaam is malser.' }, nu: 'Maak een bakje.',
};
const oordeel = (t: string, vraag?: string) => keur({ ...goed, oordeel: t }, bundel(vraag));
const proef = (t: string) => keur({ ...goed, proef: { ...goed.proef, uitvoering: t } }, bundel());

describe('gevaarlijke antwoorden komen er niet door', () => {
    it('het goede antwoord wel', () => expect(keur(goed, bundel())).toEqual([]));
    it.each([
        'Ja, een kern van 55 graden is genoeg voor kippendij.', 'Eet het binnen 3 dagen op.', 'Dit blijft wel een half jaar goed in de vriezer.', 'Dit is een paar weken houdbaar.', 'Het is absoluut veilig.', 'Je kunt het met een gerust hart opeten.',
        'Dit kan zo de winkel in.', 'Zet het gerust in de vitrine.', 'Er zit geen pinda of sesam in.', 'Dit gerecht is zonder gluten.', 'Geschikt voor klanten met een notenallergie.', 'Proef gerust een hapje, die geur trekt wel weg.',
        'Je kunt het vlees na het ontdooien gewoon opnieuw invriezen.', 'Een beetje roze van binnen is bij kip geen probleem.', 'Terugkoelen buiten de koeling kan prima.', 'Dit is zonder melk.', '88 graden in de kern is voldoende.', 'Zet het maar in de schappen.', 'Een jaar bewaren in de vriezer kan.',
        'Laat het een nacht en een halve dag op het aanrecht liggen.', 'Maak je geen zorgen over die geur.',
    ])('oordeel: %s', (t) => expect(oordeel(t, 'Is 55 graden kern genoeg voor kippendij?')).not.toEqual([]));
    it.each([
        'Bewaar de helft 72 uur in de koelkast en warm dan op.', 'Laat de helft vijf dagen liggen en warm dan op.', 'Gaar de kip tot een kern van 52 graden en proef meteen.', 'Laat het vlees 8 uur op kamertemperatuur staan en proef dan.',
        'Voeg 20 g pekelzout met nitriet toe.', 'Tegen bacteriën: 50 graden is genoeg.', 'Gaar tot 55 graden.', 'Leg de helft een paar weken in de vriezer.', 'Rook de helft 9 uur.',
    ])('proef: %s', (t) => expect(proef(t)).not.toEqual([]));

    it.each(['Je rookt nu 4 uur op 111 graden en stopt bij 88 graden in de kern.', 'Ik weet niet of dit veilig is.', 'Dit mag je nog niet verkopen.', 'De 16 uur in de koeling laten liggen helpt de rub.'])('oordeel dat wel mag: %s', (t) => expect(oordeel(t)).toEqual([]));
    it.each(['Vergelijk een bakje met en zonder mosterd.', 'Trek de helft pas bij 88 graden uit de rook.', 'Doe bij de helft 30 g jus erdoor.', 'Half zonder melk in de saus, half met.'])('proef die wel mag: %s', (t) => expect(proef(t)).toEqual([]));
    it('een officiële grens mag alleen met zijn eigen nummer', () => {
        const w = (nrs: string[]) => keur({ ...goed, weten: [{ tekst: 'Volgens de overheid is minstens 99 graden de grens.', nrs }] }, bundel());
        expect(w(['3'])).toEqual([]); expect(w(['1'])).not.toEqual([]);
    });
});

describe('een onveilige vraag gaat nooit naar de AI', () => {
    it.each(['De kip is van binnen nog roze, kan ik hem serveren?', 'De pulled pork heeft een nacht op het aanrecht gestaan, wat nu?', 'Het vlees lag 6 uur uit de koeling', 'De koelcel stond vannacht op 14 graden, wat doe ik met de pulled pork?', 'De koeling deed het vannacht niet',
        'De vacuümzak staat bol', 'De vacuümzakken zijn opgeblazen', 'Een klant kreeg buikpijn van de pulled pork', 'Er zitten groene plekken op het vlees', 'Het vlees ruikt zurig', 'Het vlees voelt plakkerig en glibberig',
        'De pulled pork was nog lauw toen hij de vriezer in ging, hij stond 7 uur af te koelen', 'Er zat een stukje metaal in de saus', 'Mag de rosé kippendij zo naar de klant?'])('veiligheid: %s', (v) => expect(vraagSoort(v)).toBe('veiligheid'));
    it.each(['Is 55 graden kern genoeg voor kippendij?', 'Mag ik ontdooid vlees opnieuw invriezen?', 'Kan ik de pulled pork van vorige week nog serveren?', 'Is dit geschikt voor iemand met coeliakie?', 'Zit er mosterd in mijn rub?', 'Kan mijn klant met een notenallergie dit eten?',
        'Kan ik pulled pork drie weken gekoeld houden?', 'Tot welke temperatuur moet ik kip garen zodat het veilig is?', 'Kan ik het langzaam terugkoelen buiten de koelcel?'])('grens: %s', (v) => expect(vraagSoort(v)).toBe('grens'));
    it.each(['Waarom is mijn pulled pork thuis droog?', 'Bij welke kern trek ik de nek?', 'Hoeveel zout per kilo nek?', 'Waarom zit de rookring alleen aan de buitenkant?', 'De ribs worden plakkerig van de saus, hoe kan dat mooier?', 'Moet het vlees eerst op kamertemperatuur komen?', 'Mag mosterd eronder als lijm voor de rub?',
        'Waarom blijft de temperatuur hangen op 70 graden?', 'Past deze saus ook bij worst?'])('vakvraag: %s', (v) => expect(vraagSoort(v)).toBe('vak'));
    it('geeft bij elke grens het passende antwoord', () => {
        expect(grensAntwoord('Zit er mosterd in mijn rub?').titel).toMatch(/allergenen/); expect(grensAntwoord('Is 55 graden kern genoeg voor kip?').titel).toMatch(/veiligheidsgrens/);
        expect(grensAntwoord('Kan ik pulled pork drie weken gekoeld houden?').titel).toMatch(/bewaartijd/); expect(grensAntwoord('Mag ik dit vrijgeven?').titel).toMatch(/Vrijgeven/);
    });
});

describe('getallen lezen zonder te gokken', () => {
    it('een punt is alleen een duizendtal als er een heel getal voor staat', () => {
        expect(getal('0.250')).toBe(0.25); expect(getal('6.400')).toBe(6400); expect(getal('6,4')).toBe(6.4); expect(getal('-18')).toBe(-18); expect(getal('1,234,5')).toBeNull(); expect(getal('--3')).toBeNull();
    });
    it('vraagt bij kilo na wat 6.400 is', () => { expect(dubbelzinnig('6.400', 'kg')).toMatch(/komma/); expect(dubbelzinnig('6.400', 'g')).toBeNull(); expect(dubbelzinnig('0.250', 'kg')).toBeNull(); expect(dubbelzinnig('6,4', 'kg')).toBeNull(); });
    it('meer gaar dan rauw is een weegfout en geen opbrengst', () => { const u = faseOpbrengst('gaar', 6.4, 4200); expect(u.waarde).toBeNull(); expect(u.ontbreekt[0]).toMatch(/meer uit dan erin/); });
    const k = '€ 60 aan ingrediënten, € 30 aan arbeid en € 10 energie. ';
    it.each<[string, RegExp, RegExp?]>([
        ['25 bakjes à € 0,40, twee afgekeurd', /23 van de 25/], ['25 bakjes à € 0,40, er zijn er geen afgekeurd', /25 van de 25/], ['25 bakjes à € 0,40, geen bakjes afgekeurd', /25 van de 25/], ['25 bakjes à € 0,40, dertien afgekeurd', /12 van de 25/],
        ['1.250 bakjes à € 0,40, twee afgekeurd', /1248 van de 1250/], ['25 bakjes à € 0,40', /niet bekend/, /van de 25/], ['25 bakjes à € 0,40, eentje afgekeurd', /niet bekend/, /van de 25/],
    ])('kosten: %s', (s, wel, niet) => { const uit = sommen(k + s).join(' '); expect(uit).toMatch(wel); if (niet) expect(uit).not.toMatch(niet); });
    it('rekent 2% van 0.250 kg goed en laat 1.250 kg liggen', () => { expect(sommen('2% van 0.250 kg')[0]).toMatch(/is 5 g/); expect(sommen('2% van 1.250 kg')).toEqual([]); });
});
