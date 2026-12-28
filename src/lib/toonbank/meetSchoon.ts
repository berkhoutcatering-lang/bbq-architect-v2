/**
 * Het tweede slot op de meetregels (stap K1): de tablet laat codes, adressen en telefoonnummers al weg,
 * maar een kassa met een fout mag ze hier ook niet binnenkrijgen. Leegmaken en nooit weigeren: bij een
 * 400 gooit de tablet het hele pakket weg.
 */
import { meetCode, meetWoord, type Meetregel } from './contractMeten';

export function schoneMeetregel(r: Meetregel): Meetregel {
    switch (r.soort) {
        case 'scan': return { ...r, gegevens: { ...r.gegevens, code: r.gegevens.code && meetCode(r.gegevens.code) } };
        case 'zoek': return { ...r, gegevens: { ...r.gegevens, woord: r.gegevens.woord && meetWoord(r.gegevens.woord) } };
        case 'open_ingave': return {
            ...r,
            gegevens: { ...r.gegevens, ervoor: r.gegevens.ervoor.map((e) => ({ ...e, wat: e.wat && (e.soort === 'scan' ? meetCode(e.wat) : meetWoord(e.wat)) })) },
        };
        default: return r;
    }
}
