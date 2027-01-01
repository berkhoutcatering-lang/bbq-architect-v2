import { geldig, toetsProef, type Brief, type Proefpersoon, type Ronde } from './proef';

const zone = 'Europe/Amsterdam';
const formaat = new Intl.DateTimeFormat('sv-SE', {
    timeZone:zone, year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hourCycle:'h23',
});
const volledig = new Intl.DateTimeFormat('nl-NL', {timeZone:zone, dateStyle:'full', timeStyle:'short'});
const uur = 3600000;
export const venster = 15 * 60000;

/** Bovengrens voor de huidige taak bij één start per minuut. Een storing of late start kan
 * het werkelijke aantal verlagen. We plannen nooit bewust een gedeeltelijke selectie. */
export function briefRuimte(op:number, einde:number, tempo=1) {
    if (!Number.isInteger(tempo) || tempo<1 || tempo>8) return 0;
    if (!Number.isSafeInteger(op) || !Number.isSafeInteger(einde) || einde<=op) return 0;
    return tempo*Math.floor(Math.min(venster,einde-op)/60000);
}

function lokaleMinuut(ms:number) {
    const delen = formaat.formatToParts(ms);
    function deel(naam:string) { return delen.find(d=>d.type===naam)?.value ?? ''; }
    return deel('year')+'-'+deel('month')+'-'+deel('day')+'T'+deel('hour')+':'+deel('minute');
}

export function voorstelTijd(nu:number) {
    const vandaag = lokaleMinuut(nu).slice(0,10);
    return new Date(Date.parse(vandaag+'T00:00Z')+24*uur).toISOString().slice(0,10)+'T09:00';
}

/** Uitsluitend toekomstige Nederlandse winkelmomenten. De browserzone mag overal ter wereld staan. */
export function tijdstip(lokaal:string) {
    if (!/^20\d\d-\d\d-\d\dT\d\d:\d\d$/.test(lokaal)) return null;
    const basis = Date.parse(lokaal+'Z');
    if (!Number.isFinite(basis)) return null;
    // Controleer beide mogelijke Nederlandse offsets terug tegen de tijdzone.
    // Ongeldige dagen, klok vooruit (geen match) en klok terug (twee matches) vallen af.
    const treffers = [basis-uur,basis-2*uur].filter(t=>lokaleMinuut(t)===lokaal);
    return treffers.length === 1 ? treffers[0] : null;
}

export function tijdTekst(op:number) { return volledig.format(op); }

export function doorschuiven(lokaal:string, afstand:'week'|'maand') {
    if (tijdstip(lokaal) === null) return null;
    const datum = new Date(lokaal+'Z');
    if (afstand === 'week') datum.setUTCDate(datum.getUTCDate()+7);
    else {
        const dag = datum.getUTCDate();
        datum.setUTCMonth(datum.getUTCMonth()+1);
        if (datum.getUTCDate() !== dag) return null;
    }
    const nieuw = datum.toISOString().slice(0,16);
    return tijdstip(nieuw) === null ? null : nieuw;
}

export type Planning = {
    op:number; akkoordOp:number; ronde:Ronde; gecontroleerd:string[];
};

export type Uitkomst = {staat:'gereed'|'wacht'|'stop'; ids:string[]; uitleg:string};

export function keurProefGoed(ronde:Ronde, brief:Brief, lijst:Proefpersoon[], lokaal:string, nu:number,
                              controle:string[] | null, bereikbaar:boolean, akkoord:boolean): Planning | null {
    const op = tijdstip(lokaal);
    if (!akkoord || !geldig(brief) || !controle?.length || op === null || !Number.isSafeInteger(nu) || op<=nu) return null;
    const vers = toetsProef(ronde,brief,lijst,bereikbaar);
    if (vers.fout || controle.length !== vers.ids.length || vers.ids.some((id,i)=>id!==controle[i])) return null;
    return {op, akkoordOp:nu, ronde:{brief:{...brief},ids:[...ronde.ids]}, gecontroleerd:[...vers.ids]};
}

/** Herlees de oefenlijst op het moment van afspelen. Een vervallen toestemming kan de groep alleen kleiner maken. */
export function speelProef(plan:Planning, ronde:Ronde, brief:Brief, lijst:Proefpersoon[], lokaal:string,
                           nu:number, bereikbaar:boolean): Uitkomst {
    function stop(uitleg:string):Uitkomst { return {staat:'stop',ids:[],uitleg}; }
    if (!Number.isSafeInteger(nu) || plan.op !== tijdstip(lokaal) || plan.akkoordOp >= plan.op ||
        plan.ronde.ids.length !== ronde.ids.length || ronde.ids.some((id,i)=>id!==plan.ronde.ids[i]) ||
        plan.ronde.brief.tekst !== ronde.brief.tekst || plan.ronde.brief.onderwerp !== ronde.brief.onderwerp ||
        !plan.gecontroleerd.length || plan.gecontroleerd.some(id=>!ronde.ids.includes(id)))
        return stop('De planning of de selectie is gewijzigd. Begin een nieuwe proef.');
    if (nu < plan.op) return {staat:'wacht',ids:[],uitleg:'De proef staat klaar voor het gekozen tijdstip.'};
    if (nu >= plan.op + venster) return stop('Het gekozen moment is voorbij. Plan de proef opnieuw.');
    const controle = toetsProef(plan.ronde,brief,lijst,bereikbaar);
    if (controle.fout) return stop(controle.fout);
    const ids = controle.ids.filter(id=>plan.gecontroleerd.includes(id));
    return {staat:'gereed',ids,uitleg:ids.length ? 'Proef afgerond' : 'Niemand komt nog in aanmerking.'};
}
