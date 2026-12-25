/**
 * VoorraadHeader
 * ──────────────
 * Gedeeld voor de drie voorraad-pages (/voorraad, /inkoop, /leveranciers).
 * De tabbladen staan sinds 2026-10-20 in de werkruimtebalk.
 * EventSpine toont alleen iets als er een tekort is: één regel met de weg naar
 * de bestellijst. Anders niets, dus ook geen lege strook boven de pagina.
 * Bon scannen zit onder de drie puntjes van de schermen zelf (useBonScan).
 *
 * Eén plek om aan te passen i.p.v. drie identieke layout.tsx-files.
 * Onder /voorraad/winkel niet: dat is de winkel, niet de cateringvoorraad.
 */
import EventSpine from '@/components/voorraad/EventSpine';
import NietInDeWinkel from '@/components/voorraad/NietInDeWinkel';

export default function VoorraadHeader() {
  return (
    <NietInDeWinkel>
      <EventSpine />
    </NietInDeWinkel>
  );
}
