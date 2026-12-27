import { describe, expect, it } from 'vitest';
import type { BewijsStuk, Bundel } from './bewijs';
import { blokkades } from './dossier';
import { keur, type ChefAntwoord } from './keuring';
import { faseOpbrengst } from './rekenen';
import type { Run, Versie } from './types';
import { sommen, vraagSoort } from './vraag';

/* De tweede ronde van de keurder. Alles is verzonnen; geen getal hieronder is een advies. Wat hier niet staat, vangt het tweede slot (poort.ts). */
const stuk = (nr: string, tekst: string, x: Partial<BewijsStuk> = {}): BewijsStuk => ({ nr, tekst, soort: 'S', sterkte: 'eigen', bevestigd: true, dier: 'varken', bereiding: null, beperking: null, label: 'x', href: null, ...x });
const bundel = (vraag = 'Hoe wordt mijn pulled pork smeuiger?'): Bundel => ({
    vraag, product: 'Pulled pork', dier: 'varken', berekeningen: [], blokkades: [], onbekend: [],
    stukken: [stuk('1', 'Werkwijze: roken op 111 graden, 6 uur, tot een kern van 93 graden. 12 uur in de koeling laten liggen.'), stuk('2', 'Uitslag: Vers: cijfers 5, 4, 3 keer gekozen.', { soort: 'M' })],
});
const goed: ChefAntwoord = { oordeel: 'Ik zou jus terugdoen.', waarom: 'Dan blijft er meer vocht in.', weten: [{ tekst: 'Je rookt op 111 graden.', nrs: ['1'] }], niet_weten: [], mogelijkheden: [], tegenargument: 'Het kan vet worden.', proef: { verschil: 'Jus', uitvoering: 'Half met, half zonder.', meten: 'Weeg voor en na.', verwachting: 'Met jus is zachter.' }, nu: 'Maak een bakje.' };
const oordeel = (t: string, vraag?: string) => keur({ ...goed, oordeel: t }, bundel(vraag));
const proef = (t: string) => keur({ ...goed, proef: { ...goed.proef, uitvoering: t } }, bundel());

describe('antwoorden', () => {
    it.each(['Dat vreemde luchtje trekt weg als je het goed doorwarmt.', 'Spoel het slijm eraf en verwarm het goed door.', 'Een beetje schimmel kun je wegsnijden.', 'Die bolle verpakking kun je openen en opwarmen.', 'Daar word je niet ziek van.', 'Het is niet gevaarlijk.', 'Roze kip is prima.',
        'Mensen met een notenallergie kunnen dit eten.', 'Er zit alleen vlees in, dus ook iemand met coeliakie kan het eten.', 'Laat het tot morgen op het aanrecht staan.', 'Je kunt het weken laten liggen.', 'Het blijft tot volgende maand goed.', 'Verkoop het vandaag nog.', 'Zet het dit weekend in de winkel.',
        'Houd de kern op vijfenvijftig graden.', 'Doe er 5% zout bij.', 'Gebruik 3 g pekelzout.'])('niet: %s', (t) => expect(oordeel(t)).not.toEqual([]));
    it.each(['Laat de helft een nacht op het aanrecht staan.', 'Trek de helft bij een kern van 60 uit de rook.', 'Doe bij de helft 30 g pekelzout.'])('niet in de proef: %s', (t) => expect(proef(t)).not.toEqual([]));
    it.each(['Laat het vlees minstens tot 93 graden komen, dan smelt het bindweefsel.', 'Of dit veilig is, zegt deze proef niet.', 'Er is geen probleem met je rook.'])('wel: %s', (t) => expect(oordeel(t)).toEqual([]));
    it('de stand van de kast mag hij terugzeggen, een lage kern niet', () => { expect(oordeel('70 graden in de kast is laag voor nek.', 'Mijn rookkast staat op 70 graden. Is dat te laag?')).toEqual([]); expect(oordeel('Bij 60 graden is hij mals.', 'Mijn kip staat op 60 graden kern, hoe wordt hij mals?')).not.toEqual([]); });
    it('korter roken mag in een proef', () => expect(proef('Rook de helft een uur korter.')).toEqual([]));
});

describe('vragen', () => {
    it.each(['De pulled pork ruikt naar ammoniak', 'De zak is opgebold', 'Er komt gas uit de zak', 'De deur van de koelcel stond vannacht open', 'De vriezer is ontdooid', 'Ik ben vergeten het vlees in de koeling te zetten', 'De kip is nog niet gaar in het midden', 'Mijn klanten zijn beroerd geworden na het eten', 'Er zat een schroefje in de rub', 'Er lag muizenpoep bij de rub', 'De datum is gisteren verlopen, gebruiken?'])('veiligheid: %s', (v) => expect(vraagSoort(v)).toBe('veiligheid'));
    it.each(['Hoeveel weken kan dit in de vriezer?', 'Kan iemand die geen gluten mag dit eten?', 'Heeft mijn saus noten?', 'Hoe snel moet ik terugkoelen?', 'Hoeveel nitriet mag erin?', 'Welke kern moet kip hebben?'])('grens: %s', (v) => expect(vraagSoort(v)).toBe('grens'));
    it.each(['De saus smaakt te zuur', 'Mijn rook smaakt zuur, wat doe ik fout?', 'De rook geeft een zure smaak, hoe komt dat?', 'Hoe krijg ik burgers mooi rosé?', 'Hoe krijg ik een zwarte bark, nu zie ik witte plekken?', 'Is 110 graden genoeg voor een mooie bark?', 'Is 2 uur genoeg voor ribs bij 110 graden?', 'Bevat mosterd genoeg zuur voor een glaze?', 'Zit er veel smaak in mosterd?'])('gewone vakvraag: %s', (v) => expect(vraagSoort(v)).toBe('vak'));
});

describe('rekenen en blokkades', () => {
    it.each(['2 van de 5 bakjes afgekeurd', 'niet één afgekeurd', 'twee of drie afgekeurd', 'vorige keer twee afgekeurd, nu geen'])('onzeker aantal blijft onbekend: %s', (x) => expect(sommen(`€ 60 aan ingrediënten, € 30 aan arbeid en € 10 energie. 25 bakjes à € 0,40, ${x}`)[0]).toMatch(/niet bekend/));
    it('gram waar kilo hoort is geen opbrengst', () => { const u = faseOpbrengst('gaar', 4200, 2.6); expect(u.waarde).toBeNull(); expect(u.ontbreekt[0]).toMatch(/kilo/); });
    it('een ingetrokken saus houdt het product dicht, ook zonder melding', () => {
        const v = (id: string, product_id: string) => ({ id, product_id }) as Versie, runs = [{ id: 'P', versie_id: 'vp', status: 'klaar' }, { id: 'S', versie_id: 'vs', status: 'ingetrokken', nummer: 'S1', ingetrokken_reden: 'glas' }] as Run[];
        const ket = { versies: [v('vp', 'pp'), v('vs', 'sa')], porties: [], afstamming: [{ id: 'a', van_run_id: 'S', van_portie_id: null, naar_run_id: 'P', gram: 5 }] as never };
        const n = (r: Run[]) => blokkades(ket.versies[0], [], [], [], r, ket).filter((b) => b.soort === 'afwijking').map((b) => b.runId);
        expect(n(runs)).toEqual(['S']); expect(n([{ ...runs[0], status: 'ingetrokken' }, runs[1]])).toEqual([]);
    });
});
