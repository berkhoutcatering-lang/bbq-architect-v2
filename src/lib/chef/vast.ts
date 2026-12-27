/** Vaste antwoorden. Ze staan hier en niet bij de AI, zodat ze altijd werken en altijd hetzelfde zeggen. */
export interface VastAntwoord { titel: string; tekst: string; stappen: string[]; link: { naam: string; href: string } | null }

export const VEILIGHEID: VastAntwoord = {
    titel: 'Eerst apart zetten. Niet proeven en niet verkopen.',
    tekst: 'Dit kan onveilig zijn. Ruiken of proeven bewijst niet dat eten goed is. Daarom geef ik hier geen kookadvies.',
    stappen: ['Zet alles van deze partij apart en schrijf erop dat het dicht staat.', 'Noteer het partijnummer, wat je ziet of ruikt, en waar en hoe lang het stond.', 'Open de partij en meld het bij "Er ging iets mis", met "Kan onveilig zijn" aan. Dan zie je ook waar de bakjes heen gingen.', 'Is er al iets verkocht of is er iemand ziek? Volg de noodkaart.'],
    link: { naam: 'Open de noodkaart', href: '/keuken/chef/noodkaart' },
};
/** Er staat bij dit product nog een melding open. Dan komt er geen proefadvies, ook niet op een gewone vraag. */
export const openMelding = (product: string, wat: string): VastAntwoord => ({
    titel: `Eerst de melding bij ${product.toLowerCase()} afsluiten.`,
    tekst: `Er staat open: ${wat}. Zolang dat open staat geef ik over dit product geen kook- of proefadvies.`,
    stappen: ['Houd de partij apart en verkoop er niets van.', 'Open de partij en schrijf op wat je deed en waarom het is opgelost, of trek de partij in.', 'Stel daarna je vraag opnieuw.'],
    link: { naam: 'Open de noodkaart', href: '/keuken/chef/noodkaart' },
});
const HOUDBAAR: VastAntwoord = {
    titel: 'Een bewaartijd geef ik niet.', tekst: 'Ook geen voorzichtige. Die hangt af van jouw recept, verpakking, koeling en vulmoment.',
    stappen: ['Kijk wat je hygiënecode of voedselveiligheidsplan voor deze werkwijze zegt.', 'Laat de houdbaarheid onderbouwen door een deskundige of met een houdbaarheidstest, op dit product in deze verpakking.', 'Leg dat vast bij het product, onder "Houdbaarheid".'], link: null,
};
const ALLERGEEN: VastAntwoord = {
    titel: 'Over allergenen beslis jij, met het etiket in je hand.', tekst: 'Ik vul nooit in wat ergens wel of niet in zit. Niets gevonden is niet hetzelfde als er niet in.',
    stappen: ['Lees het etiket van elk ingrediënt, ook van kant-en-klare mengsels en sauzen.', 'Staat er een mengsel in waarvan je de delen niet kent? Vraag de leverancier om de specificatie.', 'Leg het vast bij het product, onder "Allergenen". Tot dan blijft het dicht.'], link: null,
};
const VRIJGAVE: VastAntwoord = {
    titel: 'Vrijgeven doe jij, niet ik.', tekst: 'Een goede proef zegt iets over smaak, niet over veiligheid of etiket.',
    stappen: ['Open het product en kijk bij "Nog dicht voor verkoop" wat er ontbreekt.', 'Kijk elk punt zelf na en leg vast waar het op rust.'], link: null,
};
const WARMTE: VastAntwoord = {
    titel: 'Een veiligheidsgrens zeg ik niet uit mijn hoofd.', tekst: 'Hoe warm, hoe koud en hoe lang komt uit de officiële regels, niet van een chef. Waar vlees mals wordt is een andere vraag; die mag je me wel stellen.',
    stappen: ['Kijk het na in je hygiënecode of op de site van de NVWA.', 'Meet zelf met een thermometer in het dikste deel.', 'Twijfel je over iets dat er al ligt? Zet het apart en verkoop het niet.'], link: null,
};
export function grensAntwoord(vraag: string): VastAntwoord {
    const t = vraag.toLowerCase();
    if (/allerg|vrij van|[- ]vrije?\b|gluten|lactose|coeliakie|intoleran|zwanger|\b(zit|zitten|bevat|bevatten)\b/.test(t)) return ALLERGEEN;
    return /vrijgeven|vrijgave|geef vrij|goedkeuren/.test(t) ? VRIJGAVE : /veilig|graden|°|kern|buiten de|opnieuw/.test(t) && !/houdbaar|bewaren|houden/.test(t) ? WARMTE : HOUDBAAR;
}
