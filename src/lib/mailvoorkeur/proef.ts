/** Lokale campagneproef. Geen opslag, tijdtaak, adressenbestand of verzendfunctie. */
export type Brief = { onderwerp:string; tekst:string };
export const voorbeeld: Brief = {
    onderwerp:'Smokerbox voor twee bij Hop & Bites',
    tekst:[
        'Hoi,',
        'Ik beleg mijn broodje eerst met pulled pork en schep de coleslaw er als laatste op.',
        'In de Smokerbox voor twee zitten 300 g pulled pork, twee broodjes, 150 g coleslaw, saus en zoetzure komkommer.',
        'Een pakket kost € 24,95. Je kunt het vrijdag of zaterdag ophalen in Schoonoord. Reserveer uiterlijk woensdag om 13.00 uur in de winkel.',
        'Groet,\nMathijs · Hop & Bites',
    ].join('\n\n'),
};

/** Neem uitsluitend het afgebakende maildeel uit een export van de pakketbouwer over. */
export function leesNieuwsbrief(bron: string): Brief | null {
    if (bron.length > 50000 || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(bron)) return null;
    const delen = bron.replace(/\r\n/g,'\n').trim().split('\n\n──────────\n\n');
    const [controle, keuken, web, kaart, deel, social] = delen;
    if (delen.length !== 6 || !controle.startsWith('Intern concept.') ||
        !keuken.startsWith('Keukenraming · geen bestellingen\n') || !web.startsWith('Website · ') ||
        !kaart.startsWith('Winkelkaart\n') || !deel.startsWith('Nieuwsbrief · specials\n') ||
        !social.startsWith('Sociale media\n')) return null;
    const mail = deel.slice('Nieuwsbrief · specials\n'.length);
    if (!mail || !mail.startsWith('Onderwerp · ') || (bron.match(/Nieuwsbrief · specials/g) ?? []).length !== 1) return null;
    const knip = mail.indexOf('\n\n');
    if (knip < 0) return null;
    const onderwerp = mail.slice('Onderwerp · '.length,knip).trim(), tekst = mail.slice(knip+2).trim();
    if (!geldig({onderwerp,tekst}) || !tekst.startsWith('Hoi,\n') || !tekst.endsWith('Mathijs · Hop & Bites')) return null;
    return {onderwerp,tekst};
}

export function geldig(b: Brief) {
    return !!b.onderwerp.trim() && !/[\r\n]/.test(b.onderwerp) && b.onderwerp.length <= 135 &&
        !!b.tekst.trim() && b.tekst.length <= 4000;
}

const kop = 'Hop & Bites · Weekendmail · Concept 1\nDoel · aanbiedingen\nOnderwerp · ';

/** Alleen de brief gaat mee. Heropenen vereist altijd een nieuwe proef. */
export function bewaarBrief(b: Brief) {
    if (!geldig(b)) return null;
    return kop + b.onderwerp + '\n\n' + b.tekst;
}

export function openBrief(bron: string): Brief | null {
    if (bron.length > 50000 || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(bron)) return null;
    const tekst = bron.replace(/\r\n/g,'\n');
    if (!tekst.startsWith(kop) || tekst.indexOf(kop,kop.length) !== -1) return null;
    const knip = tekst.indexOf('\n\n',kop.length);
    if (knip < 0) return null;
    const b = {onderwerp:tekst.slice(kop.length,knip), tekst:tekst.slice(knip+2)};
    return geldig(b) ? b : null;
}

type Status = 'ja'|'wacht'|'afgemeld'|'geen';
export type Proefpersoon = {
    id:string; naam:string; specials:Status; afhaalmoment:Status;
    stop?:'Klacht'|'Onbestelbaar'; herkomst?:'Kerst'|'Oud dossier';
};
export function oefenlijst(): Proefpersoon[] {
    return [
        {id:'p1',naam:'Sam',specials:'ja',afhaalmoment:'ja'},
        {id:'p2',naam:'Noor',specials:'ja',afhaalmoment:'ja'},
        {id:'p3',naam:'Tim',specials:'ja',afhaalmoment:'afgemeld'},
        {id:'p4',naam:'Bo',specials:'geen',afhaalmoment:'ja'},
        {id:'p5',naam:'Anne',specials:'wacht',afhaalmoment:'ja'},
        {id:'p6',naam:'Jo',specials:'afgemeld',afhaalmoment:'ja'},
        {id:'p7',naam:'Pim',specials:'geen',afhaalmoment:'geen',herkomst:'Kerst'},
        {id:'p8',naam:'Liv',specials:'geen',afhaalmoment:'geen',herkomst:'Oud dossier'},
        {id:'p9',naam:'Mo',specials:'ja',afhaalmoment:'ja',stop:'Onbestelbaar'},
        {id:'p10',naam:'Alex',specials:'ja',afhaalmoment:'ja',stop:'Klacht'},
    ];
}
export function uitsluiting(p:Proefpersoon) {
    if (p.stop) return p.stop;
    if (p.herkomst === 'Kerst') return 'Alleen de Kerst-Box';
    if (p.herkomst === 'Oud dossier') return 'Oud dossier, bewijs ontbreekt';
    if (p.specials === 'afgemeld') return 'Afgemeld voor aanbiedingen';
    if (p.specials === 'wacht') return 'Nog geen bevestiging';
    if (p.specials !== 'ja') return p.afhaalmoment === 'ja' ? 'Alleen nieuw aanbod' : 'Geen toestemming';
    return null;
}

export type Ronde = {brief:Brief; ids:string[]};
export function planProef(brief:Brief, lijst:Proefpersoon[]): Ronde | null {
    if (!geldig(brief) || new Set(lijst.map(p=>p.id)).size !== lijst.length) return null;
    const ids = lijst.filter(p=>!uitsluiting(p)).map(p=>p.id);
    return ids.length ? {brief:{...brief},ids} : null;
}

export function toetsProef(ronde:Ronde, brief:Brief, lijst:Proefpersoon[], bereikbaar:boolean): {fout:string|null;ids:string[]} {
    if (!bereikbaar) return {fout:'De laatste controle is mislukt. De hele proef blijft tegengehouden.',ids:[]};
    if (brief.onderwerp !== ronde.brief.onderwerp || brief.tekst !== ronde.brief.tekst)
        return {fout:'De inhoud is gewijzigd. Zet de proef opnieuw klaar.',ids:[]};
    const nu = new Map(lijst.map(p=>[p.id,p]));
    if (nu.size !== lijst.length || new Set(ronde.ids).size !== ronde.ids.length || ronde.ids.some(id=>!nu.has(id)))
        return {fout:'De lijst is onvolledig of dubbel. De hele proef blijft tegengehouden.',ids:[]};
    // Later toegevoegde personen krijgen geen reeds geplande actie.
    return {fout:null,ids:ronde.ids.filter(id=>!uitsluiting(nu.get(id)!))};
}
