import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createServerSupabase, createServiceSupabase } from '@/lib/supabase-server';
import { laadBron } from './laden';
import { bereken, nieuw, MAX_LEEFTIJD } from './pakket';
import { verwerkWeekaanbod } from './website';

vi.mock('@/lib/supabase-server',()=>({createServerSupabase:vi.fn(),createServiceSupabase:vi.fn()}));
vi.mock('./laden',()=>({laadBron:vi.fn()}));
const org='4eee7660-0962-4c77-ba39-70ac46251580';
const gebruiker='cb89aeb2-b0f1-4fdb-bcf7-7d6a5a58fc0b';
const nu=new Date('2027-01-11T09:00Z');
const pakket={...nieuw('2027-01-11'),titel:'Vrijdagpakket',prijs:'24,95',keuken:'10',
    regels:[{id:'p',eenheid:'gram' as const,per:'300',apart:'10',klantnaam:'Vlees'}],
    afhalen:[{dag:'2027-01-22',van:'15:00',tot:'19:00',aantal:'10'}]};
const bron={gelezen:+nu,producten:[{id:'p',naam:'Interne naam',eenheid:'gram' as const,vrij:3010}]};
const {titel,tekst,van,tot}=bereken(pakket,bron,nu).concept!.web!;
const plaatsen={org,gebruiker,actie:'plaatsen',gelezen:+nu,opzet:JSON.stringify(pakket),akkoord:true,versie:'oud',titel,tekst,van,tot};
const wis={org,gebruiker,actie:'intrekken',akkoord:true,versie:'oud'};
const lopend={weekaanbod_van:van,weekaanbod_tot:tot,weekaanbod_titel:titel,weekaanbod_tekst:tekst,weekaanbod_producten:['weekpakket']};

function oefen(aanvulling:Record<string,unknown>={},role='Admin'){
    const oud={organization_id:org,updated_at:'oud',weekaanbod_van:null,weekaanbod_tot:null,weekaanbod_producten:[],
        weekaanbod_titel:null,weekaanbod_tekst:null,uitverkocht:[],sluiting_actief:false,sluiting_tot:null,...aanvulling};
    const lid={organization_id:org,user_id:gebruiker,status:'active',role};
    const eq=vi.fn().mockReturnThis();
    const update=vi.fn().mockReturnThis();
    const db={
        auth:{getUser:async()=>({data:{user:{id:gebruiker}}})},
        from:(tabel:string)=>({
            select:vi.fn().mockReturnThis(),eq,update,
            maybeSingle:async()=>({data:tabel==='organization_members'?lid:oud}),
            single:async()=>({data:tabel==='organizations'?{id:org,slug:'proef'}:{...oud,...update.mock.calls[0]?.[0]}}),
        }),
    };
    vi.mocked(createServerSupabase).mockResolvedValue(db as unknown as Awaited<ReturnType<typeof createServerSupabase>>);
    return {eq,update};
}

describe('Website • weekpakket',()=>{
    beforeEach(()=>{
        vi.useFakeTimers();vi.setSystemTime(nu);
        vi.stubEnv('HB_WEEKPAKKET','aan');vi.stubEnv('HB_WEEKPAKKET_ORGANISATIE_ID',org);
        vi.stubEnv('HB_WEEKPAKKET_BEHEERDER_ID',gebruiker);vi.stubEnv('HB_WEEKPAKKET_SITE','https://voorbeeld.invalid');
        vi.stubGlobal('fetch',vi.fn(async()=>Response.json({gereed:true,winkel:'proef'})));
        vi.mocked(laadBron).mockResolvedValue(bron);
    });
    afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();vi.useRealTimers();vi.clearAllMocks();});
    it('publiceert de compacte klanttekst met het reserveringsvenster en de gecontroleerde prijs',async()=>{
        vi.stubEnv('HB_WEEKPAKKET_ONLINE','aan');
        vi.stubGlobal('fetch',vi.fn(async()=>Response.json({gereed:true,winkel:'proef',online:true})));
        const {update}=oefen();
        const tekst=bereken(pakket,bron,nu).concept!.intro;
        const rij={organization_id:org,updated_at:'nieuw',...lopend,weekaanbod_tekst:tekst,
            weekaanbod_tot:pakket.sluit,uitverkocht:[],sluiting_actief:false,sluiting_tot:null};
        const rpc=vi.fn().mockReturnValue({abortSignal:async()=>({data:rij})});
        vi.mocked(createServiceSupabase).mockReturnValue({rpc} as unknown as ReturnType<typeof createServiceSupabase>);
        expect(await verwerkWeekaanbod({...plaatsen,online:false,tekst})).toHaveProperty('fout');
        expect(rpc).not.toHaveBeenCalled();
        expect(await verwerkWeekaanbod({...plaatsen,online:true,tekst})).toMatchObject({
            stand:{online:true,huidige:{titel,tekst}},reserveren:'https://voorbeeld.invalid/#weekpakket',
        });
        expect(rpc).toHaveBeenCalledWith('weekactie_plaats',expect.objectContaining({p_prijs:2495,p_opzet:pakket,p_tekst:tekst}));
        expect(update).not.toHaveBeenCalled();
    });
    it('plaatst alleen klanttekst met versiecontrole',async()=>{
        const {eq,update}=oefen();
        expect(await verwerkWeekaanbod(plaatsen)).toMatchObject({stand:{huidige:{eigen:true,titel,tekst}}});
        expect(update).toHaveBeenCalledWith({...lopend,updated_at:nu.toISOString()});
        expect(eq).toHaveBeenCalledWith('updated_at','oud');
        expect(tekst).not.toContain('Interne naam');
        expect(tekst).toContain('24,95');
    });
    it.each([{akkoord:false},{versie:'ander'},{gelezen:+nu-MAX_LEEFTIJD},{tekst:'Andere prijs'},
        {opzet:JSON.stringify({...pakket,prijs:'25,95'})},{org:gebruiker}])('blokkeert ongecontroleerde publicatie %o',async(extra)=>{
        const {update}=oefen();
        expect(await verwerkWeekaanbod({...plaatsen,...extra})).toHaveProperty('fout');
        expect(update).not.toHaveBeenCalled();
    });
    it.each([{sluiting_actief:true},{uitverkocht:['weekpakket']},lopend,{...lopend,weekaanbod_producten:['brood']}])('bewaart andere instellingen %o',async(extra)=>{
        const {update}=oefen(extra);
        expect(await verwerkWeekaanbod(plaatsen)).toHaveProperty('fout');
        expect(update).not.toHaveBeenCalled();
    });
    it('weigert een medewerker zonder beheerdersrol',async()=>{
        const {update}=oefen({},'Medewerker');
        expect(await verwerkWeekaanbod(plaatsen)).toHaveProperty('fout');
        expect(update).not.toHaveBeenCalled();
        expect(fetch).not.toHaveBeenCalled();
    });
    it('laat bij ontbrekende koppeling en afwijkende winkel alles staan',async()=>{
        const {update}=oefen();
        vi.stubGlobal('fetch',vi.fn(async()=>Response.json({gereed:true,winkel:'ander'})));
        expect(await verwerkWeekaanbod(plaatsen)).toHaveProperty('fout');
        vi.stubEnv('HB_WEEKPAKKET','uit');
        expect(await verwerkWeekaanbod(plaatsen)).toHaveProperty('fout');
        expect(update).not.toHaveBeenCalled();
        expect(laadBron).not.toHaveBeenCalled();
    });
    it('controleert voorraad nogmaals en stopt bij een gram tekort',async()=>{
        const {update}=oefen();
        vi.mocked(laadBron).mockResolvedValue({...bron,producten:[{...bron.producten[0],vrij:3009}]});
        expect(await verwerkWeekaanbod(plaatsen)).toHaveProperty('fout');
        expect(update).not.toHaveBeenCalled();
    });
    it('laat alleen een eigen weekpakket intrekken, ook als de winkel dicht is',async()=>{
        const ander=oefen({...lopend,weekaanbod_producten:['brood']});
        expect(await verwerkWeekaanbod(wis)).toHaveProperty('fout');
        expect(ander.update).not.toHaveBeenCalled();
        const eigen=oefen({...lopend,sluiting_actief:true});
        expect(await verwerkWeekaanbod(wis)).toMatchObject({stand:{huidige:null}});
        expect(eigen.update).toHaveBeenCalledOnce();
        expect(fetch).not.toHaveBeenCalled();
    });
});
