import {describe,it,expect} from 'vitest';
import {nieuw} from '@/lib/kantoor/pakketten/pakket';
import {aandacht,afhaal,behoefte,groepeer,invoer,taakvolgorde,uitkomst,volgende,type Plan,type Artikel,type Dag} from './dag';
const dag='2027-01-02';
const id='11111111-1234-4321-8543-000000000001';
const plan:Plan={id,versie:1,pakket:{...nieuw('2026-12-27'),titel:'Thuis',keuken:'12',prijs:'24,95'},ritme:'week'};
const p:Artikel={id,versie:'2027-01-01T10:00:00Z',naam:'Test',eenheid:'stuk',alcohol:false,tekst:true,sticker:false,
    ean:'4006381333931',leverancier:'Winkel',voorraad:5,bezet:3,vrij:2,tht:'2027-01-05',drempel:3,doel:12,pakket:4,
    opLijst:null,verkocht:8,kost:275,per:1,btw:9,prijs:595,foto:false};
const r={titel:'Test',dag,van:'10:00',tot:'14:00',aantal:2,bedrag:4900,status:'Te ontvangen',naam:'Privé',telefoon:'00000000'};
describe('Werkdag',()=>{
    it('bundelt vakken zonder klantgegevens en houdt annuleringen apart',()=>{
        const a=groepeer(afhaal.parse([r,r,{...r,status:'Geannuleerd'}]));
        expect(a).toHaveLength(2);expect(a[0]).toMatchObject({aantal:4,bedrag:9800});
        expect(a[0]).not.toHaveProperty('naam');expect(a[0]).not.toHaveProperty('telefoon');
    });
    it('herhaalt na de datum, zonder overname van capaciteit of toezeggingen',()=>{
        const v=volgende(plan,dag)!;
        expect(v.sluit>dag).toBe(true);expect(v.keuken).toBe('');
        expect(v.afhalen.every(a=>a.aantal==='')).toBe(true);
        expect(v.prijs).toBe(plan.pakket.prijs);expect(volgende({...plan,ritme:'los'},dag)).toBeNull();
    });
    it('schuift vrijdag van de maand naar vrijdag',()=>{
        const a=volgende({...plan,ritme:'maand'},dag)!;
        expect(new Date(a.afhalen[0].dag).getUTCDay()).toBe(5);
    });
    it('rondt het tekort op hele bestelverpakkingen en respecteert de lijst',()=>{
        expect(behoefte(p)).toBe(12);
        for(const wijzig of [{vrij:null},{leverancier:null},{opLijst:4},{vrij:4}])expect(behoefte({...p,...wijzig})).toBe(0);
    });
    it('bundelt uitzonderingen en maakt lege voorraad niet nul',()=>{
        expect(aandacht(p,dag).datum).toBe(true);
        expect(aandacht({...p,voorraad:null,vrij:null},dag)).toMatchObject({datum:false,tekort:false,ongeteld:true});
        expect(aandacht({...p,vrij:-2},dag).tekort).toBe(true);
    });
    it('vereist expliciet akkoord en geldige datum',()=>{
        const q={id,product:id,actie:'eerste',aantal:0,stand:p.versie,datum:null,zonder:false,akkoord:true};
        expect(invoer.safeParse(q).success).toBe(true);
        for(const w of [{aantal:-1},{aantal:0.1},{datum:'2027-02-29'},{akkoord:'true'},{akkoord:false},{product:'x'}])
            expect(invoer.safeParse({...q,...w}).success).toBe(false);
        expect(invoer.safeParse({...plan,actie:'plan'}).success).toBe(true);
    });
    it('verrekent werkelijk gemaakte arbeidskosten per tien stuks',()=>{
        expect(uitkomst({dag,naam:'Test',aantal:24,minuten:45,opbrengst:20000,inkoop:8500,extra:500,uurtarief:2400,afval:1,notitie:''}))
            .toEqual({arbeid:1800,bijdrage:9200,perTien:18.8});
    });
    it('gebruikt enkelvoud bij één actie en meervoud bij twee',()=>{
        const d:Dag={dag,plannen:[],producten:[p],recent:[],rondes:[],website:null,kassa:{bonnen:0,omzet:null},
            orders:[],kanalen:{site:false,online:false,mail:false},mail:{wacht:0,onzeker:0,overgedragen:0}};
        expect(taakvolgorde(d).map(t=>t.titel)).toContain('1 besteladvies bekijken');
        expect(taakvolgorde({...d,producten:[p,p]}).map(t=>t.titel)).toContain('2 besteladviezen bekijken');
    });
    it('verbergt urgente problemen nooit achter de drie gewone keuzes',()=>{
        const d:Dag={dag,plannen:[plan],producten:[{...p,vrij:-1}],recent:[],rondes:[],website:null,kassa:{bonnen:0,omzet:null},
            orders:null,kanalen:{site:false,online:false,mail:false},mail:{wacht:0,onzeker:1,overgedragen:0}};
        const taken=taakvolgorde(d);
        expect(taken.slice(0,4).every(t=>t.spoed)).toBe(true);
        expect(taken.some(t=>t.link==='#tekort')).toBe(true);
    });
});
