import {describe,it,expect} from 'vitest';
import {streepjes,scanKlopt,controleerEtiket,markeer,reeks,vandaagNL,sjabloon,leesSjabloon,type EtiketInvoer} from './etiket';

const basis:EtiketInvoer={
    artikel:{id:'proef',naam:'Proefartikel',ean:'4006381333931',ingredienten:['Water','Room (melk)','Tarwe'],allergenen:['melk','tarwe'],bewaren:'Bewaaradvies uit proef'},
    partij:'P-001',aantal:6,datum:'2028-02-29',soort:'Te gebruiken tot',bedrijf:'Testwinkel, Teststraat 1',
};
const vandaag='2028-02-28';

describe('Stukartikel en scanproef',()=>{
    it('geeft de 95 modules voor de EAN-13 in de juiste volgorde',()=>{
        expect(streepjes('4006381333931')?.patroon).toBe('10100011010100111010111101111010001001011001101010100001010000101000010111010010000101100110101');
    });
    it('geeft de 67 modules voor de EAN-8 in de juiste volgorde',()=>{
        expect(streepjes('96385074')?.patroon).toBe('1010001011010111101111010110111010101001110111001010001001011100101');
    });
    it('herkent UPC-A met en zonder voorloopnul zonder een andere code goed te keuren',()=>{
        expect(streepjes('036000291452')).toEqual(streepjes('0036000291452'));
        expect(scanKlopt('0036000291452','036000291452')).toBe(true);
        expect(scanKlopt('036000291452','0036000291452')).toBe(true);
        expect(scanKlopt('036000291452','4006381333931')).toBe(false);
    });
    it('weigert een onjuiste controle, nulreeks en incomplete scan',()=>{
        for(const code of ['4006381333932','0000000000000','','xx','9638507']){
            expect(streepjes(code)).toBeNull();
            expect(scanKlopt(code,code)).toBe(false);
        }
    });
});
describe('Gegevens en nummering',()=>{
    it('blokkeert elk ontbrekend gegeven afzonderlijk',()=>{
        expect(controleerEtiket(basis,vandaag)).toBeNull();
        for(const delta of [{aantal:0},{partij:''},{datum:''},{soort:''},{bedrijf:' '},{datum:'2028-02-30'},{datum:'2028-02-27'}])
            expect(controleerEtiket({...basis,...delta},vandaag)).toBeTruthy();
        for(const delta of [{ean:''},{naam:''},{ingredienten:[]},{allergenen:null},{allergenen:['ei']},{bewaren:''}])
            expect(controleerEtiket({...basis,artikel:{...basis.artikel,...delta}},vandaag)).toBeTruthy();
    });
    it('gebruikt de winkelkalender voor het verstrijken van de datum',()=>{
        expect(vandaagNL(new Date('2027-01-31T23:00:00Z'))).toBe('2027-02-01');
        expect(vandaagNL(new Date('2027-07-31T22:00:00Z'))).toBe('2027-08-01');
    });
    it('markeert uitsluitend hele woorden en houdt de spelling van de kok',()=>{
        const x=markeer(['Prei, kaas (MELK), tarwe en soja.'],['ei','melk','Tarwe','soja']);
        expect(x.ontbreken).toEqual(['ei']);
        expect(x.teksten.filter(t=>t.vet).map(t=>t.tekst)).toEqual(['MELK','tarwe','soja']);
        expect(x.teksten.map(t=>t.tekst).join('')).toEqual('Prei, kaas (MELK), tarwe en soja.');
    });
    it('weigert nul, onvolledige, te grote en niet passende reeksen',()=>{
        expect(reeks('2','4',4)).toEqual([2,3,4]);
        expect(reeks('2','251',300)?.length).toBe(250);
        for(const [a,b] of [['1','252'],['0','1'],['1','301'],['','2'],['1','1,0'],['3','2']])
            expect(reeks(a,b,300)).toBeNull();
    });
    it('bewaart alleen handmatige teksten voor hetzelfde artikel, geen akkoord',()=>{
        const t={ingredienten:'Room (melk)',allergenen:'melk',bewaren:'Bewaaradvies',bedrijf:'Testadres',aanvulling:''};
        const raw=sjabloon(basis.artikel,t);
        expect(leesSjabloon(basis.artikel,raw)).toEqual(t);
        expect(leesSjabloon({...basis.artikel,id:'ander'},raw)).toBeNull();
        expect(leesSjabloon({...basis.artikel,ean:'96385074'},raw)).toBeNull();
        expect(leesSjabloon(basis.artikel,JSON.stringify({...JSON.parse(raw),akkoord:true}))).toBeNull();
        expect(leesSjabloon(basis.artikel,'geen JSON')).toBeNull();
        expect(raw).not.toContain('2028-02-29');
    });
});
