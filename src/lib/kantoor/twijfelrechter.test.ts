import { describe, expect, it } from 'vitest';
import { bouwVraag, leesAntwoord, MAX_MAILS } from './twijfelrechter';

describe('Twijfelrechter (zonder AI)', () => {
    it('leest een antwoord en houdt zich aan de vaste lijst', () => {
        const tekst = 'Hier: [{"mail_id":"a","ketting":"inkoopbon","zekerheid":"hoog","reden":"Factuur van de groothandel."},'
            + '{"mail_id":"b","ketting":"bestel_iets_live","reden":"x"},{"mail_id":"zzz","ketting":"drank"},{"mail_id":"a","ketting":"drank"}]';
        expect(leesAntwoord(tekst, ['a', 'b'])).toEqual([
            { mail_id: 'a', ketting: 'inkoopbon', zekerheid: 'hoog', reden: 'Factuur van de groothandel.' },
            { mail_id: 'b', ketting: 'geen', zekerheid: 'laag', reden: 'x' },
        ]);
    });
    it('onleesbaar antwoord = niets', () => {
        expect(leesAntwoord('sorry', ['a'])).toEqual([]);
        expect(leesAntwoord('{"mail_id":"a"}', ['a'])).toEqual([]);
    });
    it('stuurt hooguit tien mails en kapt lange tekst af', () => {
        const mails = Array.from({ length: 14 }, (_, i) => ({ id: `m${i}`, van_naam: 'X', van_email: null, onderwerp: 'o'.repeat(500), stukje: 's'.repeat(900), map: 'facturen', heeft_bijlage: true }));
        const invoer = JSON.parse(bouwVraag(mails).split('\n\n')[1]);
        expect(invoer.MAILS).toHaveLength(MAX_MAILS);
        expect(invoer.MAILS[0].onderwerp).toHaveLength(200);
        expect(invoer.MAILS[0].begin).toHaveLength(300);
    });
});
