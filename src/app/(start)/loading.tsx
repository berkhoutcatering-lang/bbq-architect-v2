/**
 * Vandaag laadt in één keer: de server stuurt de cijfers mee met de pagina.
 *
 * Zolang de pagina nog onderweg is, staat dit merkteken in de HTML. De CSS in
 * globals.css houdt het scherm dan nog even leeg (body:has([data-start-wacht])),
 * zodat je niet eerst alleen de balk en daarna de pagina ziet, maar alles
 * tegelijk. Komt de pagina binnen, dan vervangt React dit merkteken en is het
 * scherm direct zichtbaar. De server wacht hooguit 2,5 s op de cijfers
 * (page.tsx), dus langer blijft het nooit leeg. Alleen bij een verse pagina;
 * binnen de app klikken blijft zoals het was (StartWacht.tsx).
 */
import StartWacht from './StartWacht';

export default function Laden() {
    return <StartWacht />;
}
