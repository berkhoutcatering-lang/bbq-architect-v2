/**
 * VoorraadHeader + global ScanFab
 * ───────────────────────────────
 * Gedeeld voor de drie voorraad-pages (/voorraad, /inkoop, /leveranciers).
 * De tabbladen staan sinds 2026-10-20 in de werkruimtebalk.
 * Combineert:
 *  - EventSpine — pillar #1 (event-aware voorraad). Toont alleen iets als er
 *    een tekort is: één regel met de weg naar de bestellijst. Anders niets,
 *    dus ook geen lege strook of marge boven de pagina.
 *  - ScanFab — pillar #3 (10-sec foto-bon), altijd rechtsonder aanwezig
 *
 * Eén plek om aan te passen i.p.v. drie identieke layout.tsx-files.
 * Onder /voorraad/winkel niet: dat is de winkel, niet de cateringvoorraad.
 */
import EventSpine from '@/components/voorraad/EventSpine';
import NietInDeWinkel from '@/components/voorraad/NietInDeWinkel';
import ScanFab from '@/components/voorraad/ScanFab';

export default function VoorraadHeader() {
  return (
    <NietInDeWinkel>
      <EventSpine />
      <ScanFab />
    </NietInDeWinkel>
  );
}
