import { expect, it } from 'vitest';
import { vanChef, vanGerecht } from './bron';
import { bereken, begin, andereMaat } from './rekenkamer';
import { grondslag } from './boek';
const org='11111111-1234-4321-8543-000000000001';
const id='11111111-1234-4321-8543-000000000003';
const v='11111111-1234-4321-8543-000000000004';
const ander='11111111-1234-4321-8543-000000000005';
const component='9007199254740993';
const winkel={organization_id:org};
const gerecht={...winkel,id,naam:'Broodje',status:'actief',gang_slug:'lunch',foto_url:null,beschrijving:null,
    ingredienten:['Brood','Saus'],bereidingswijze:'Beleg het brood.',porties:10};
const gebruik={...winkel,gerecht_id:id,component_id:component,quantity_used:'150',unit:'gram'};
const saus={...winkel,id:component,name:'Saus',type:'prepared',base_unit:'kg',yield_factor:'0.750',uit_gerecht_id:id};
const product={...winkel,id,naam:'Kaart',belofte:'Voor twee',status:'actief'};
const vast={...winkel,id:v,product_id:id,status:'vastgelegd',nummer:3,vastgelegd_at:'2027-01-01T10:00:00Z',
    basis_gram:'20000',stappen:['Weeg af.',{tekst:'Meng.',duur_passief_min:10,kern_temp_c:2}]};
const regel={...winkel,versie_id:v,id:ander,naam:'Saus',gram:'350.000',schaalregel:'lineair',basis:'rauw_vlees',ontbreekt:null};
it('Een recepttekst voor tien gasten wijzigt geen 150 g per portie en geen rendement',()=>{
 const g=grondslag(vanGerecht(org,gerecht,[gebruik],[saus],[]));
 expect(bereken(g,{...begin(g),gepland:'10',werkelijk:'11'})).toMatchObject({aantal:11,delen:[{nu:1650,plan:1500}]});
 const i=andereMaat(begin(g,'r:'+component));expect(i.maat).toEqual('kg');
 expect(bereken(g,{...i,gepland:'20',werkelijk:'21,3'})).toMatchObject({aantal:142,delen:[{nu:21300,plan:20000}]});
});
it('Afgewogen Chef met een eigen basis past alleen lineair toe',()=>{
 const g=grondslag(vanChef(org,product,vast,[regel,{...regel,id:v,naam:'Afwerking',schaalregel:'per_bak'}]));
 expect(bereken(g,{...begin(g),werkelijk:'21,3'})).toMatchObject({controle:true,delen:[{nu:372.75,plan:350},{nu:null,plan:null}]});
});
it('Chef zonder ingevulde basis gebruikt het gekozen ingrediënt',()=>{
 const g=grondslag(vanChef(org,product,{...vast,basis_gram:null},[regel,{...regel,id:v,naam:'Vlees',gram:'20000'}]));
 expect(bereken(g,begin(g))).toHaveProperty('fout','Kies eerst de juiste gewichtsbasis.');
 expect(bereken(g,{...begin(g,'r:'+v),werkelijk:'21,3'})).toMatchObject({controle:false,delen:[{nu:372.75,plan:350},{nu:21300,plan:20000}]});
});
