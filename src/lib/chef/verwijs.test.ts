import { describe, expect, it } from 'vitest';
import { chefLink } from './verwijs';

describe('de Souschef verwijst door', () => {
    it.each(['Waarom wordt mijn pulled pork droog?', 'hoe krijg ik een betere korst', 'Welke rub past bij kip?', 'Kan ik blind proeven met twee bakjes?', 'Helpt meer zout tegen droog vlees?'])('wel: %s', (v) => expect(chefLink(v)).toBe(`/keuken/chef/vraag?v=${encodeURIComponent(v)}`));
    it.each(['Wat is de omzet van vandaag?', 'Zet een bestelling saus klaar voor morgen', 'Welke klant wil geen zout?', 'Wat kost de saus, wat is de prijs?', 'Recept pulled pork', 'Bel 0612345678 over de rub?', 'proef', 'Wat moet ik vandaag doen?', 'Gourmet voor 8 pers, weinig zout?'])('niet: %s', (v) => expect(chefLink(v)).toBeNull());
});
