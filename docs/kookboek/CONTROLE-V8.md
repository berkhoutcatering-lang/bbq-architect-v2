# Kookboek, Inpaktafel en weekplanning

Controleversie op basis van 848b7e6. De wijzigingen van #389 tot en met #395 zijn samengebracht in één werkkopie, met aanvullingen voor de keuken en de route van een pakket naar de weekendmail. De losse voorstellen zijn geen vervolgstappen boven op deze versie. Beoordeel veranderingen in andere projecten apart, waaronder de website en de offline kassa.

## Beoordeling in een lokale testomgeving

1. Gebruik een tijdelijke checkout zonder productiegegevens, productiesleutels of echte e-mailadressen. Bekijk het verschil met de basis en vergelijk de eerdere bevindingen. Voer de bestaande projectcontroles uit. Test ook het weekbord met onvolledige gegevens en met aanbiedingen zonder voorraad.
2. Open Gerechten, Meer, Kookboek en rekenkamer. Vul een lokaal recept in of open een eigen boek vanuit een bestand. Een werkdag bevat het boek en één open telling per actief recept. Na import zonder bevestiging of artikelkoppeling hervatten. De oorspronkelijke staptekst van een geïmporteerd boek blijft zichtbaar als basis. De berekende weeglijst is leidend. Privéboeken, werkdagbestanden, foto's en partijrapporten horen buiten Git.
3. Controleer bij hele porties het verschil tussen het startgewicht en de som van het gebruikte gewicht en de rest. Vergelijk de losse delen met de portie na mengen. Herhaal met een ontbrekend gewicht, een tekort van één gram en een wisseling van partij, gebruiker of winkel.
4. De scan leest via de gebruikerssessie een actief stukartikel met één exacte EAN. Controleer de winkel en bevestig het artikel eerst zelf. Winkelreserveringen en de opgegeven reserveringen van één partij blijven gescheiden. Het scherm kan een voorraadkaart openen en schrijft geen mutaties. In de keuken zijn de afdrukken van een reeks volgnummers uitsluitend voor intern gebruik. Test fysieke scanner, afdrukformaat, ontvangst en herdruk afzonderlijk in de proefwinkel.
5. Beoordeel bij Kantoor de weekcapaciteit, pakketvoorraad, tekstoverdracht en de toestemmings- en goedkeuringsstappen samen. SQL uit docs/mailproef en docs/voorraadproef is alleen voor de geïsoleerde proeven. Deze wijziging activeert geen planning en voert geen migraties uit. Zie docs/mailproef/TAAK.md en voer naast de bestaande proeven ook de capaciteitstest uit.

~~~sh
npx --no-install vitest run src/lib/kookboek src/lib/speedy src/lib/kantoor/week src/lib/kantoor/pakketten src/lib/mailvoorkeur src/lib/winkel
npx --no-install tsc --noEmit
node docs/mailproef/groot.mjs
~~~

De proefdatabase heeft de in docs/mailproef beschreven lokale afhankelijkheden nodig. Test na technische beoordeling in een afzonderlijke omgeving met de werkelijke rollen, kassa, voorraadregistratie, labelprinter en een afgeschermde maildienst voordat je een livegang overweegt.
