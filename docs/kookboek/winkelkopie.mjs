// Alleen een tijdelijke, lokale PostgreSQL-database.
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {strict as assert} from 'node:assert';
const db=new PGlite();
const sql=readFileSync(new URL('../../supabase/migrations/20270101130000_keukenboek.sql',import.meta.url),'utf8');
const org='11111111-1234-4321-8543-000000000001',uid='11111111-1234-4321-8543-000000000002',ander='11111111-1234-4321-8543-000000000003';
const actie=(invoer={})=>db.query('select public.keukenboek_kopie($1,$2,$3,$4,$5,$6,$7,$8) as antwoord',
    Object.assign([org,uid,'boek',0,0,null,null,null],invoer)).then(r=>r.rows[0].antwoord);
const verbied=(code,invoer)=>assert.rejects(actie(invoer),e=>e.code===code);
try{
  await db.exec(`
create role authenticated;
create role anon;
create schema auth;
create function auth.uid() returns uuid language sql as $$ select current_setting('proef.kok')::uuid $$;
set proef.kok='${uid}';
create table organization_members(organization_id uuid,user_id uuid,status text,role text);
insert into organization_members values('${org}','${uid}','active','Admin'),('${org}','${ander}','active','Admin');
`);
  await db.exec(sql);await db.exec(sql);
  await db.exec('set role anon');
  await verbied('42501',{});
  await db.exec('reset role;set role authenticated');
  await assert.rejects(db.exec('select * from private.keukenboek_stukken'),e=>e.code==='42501');
  await verbied('42501',{0:ander});
  await verbied('42501',{1:ander});
  await verbied('KB001',{2:'pad/naar/ander/boek'});
  assert.equal((await actie()).versie,0);
  assert.equal((await actie({5:uid,6:1,7:'basis'})).versie,1);
  assert.equal((await actie({3:1,5:org,6:2,7:'deel een'})).versie,1);
  assert.equal((await actie()).stuk,'basis');
  await verbied('KB002',{3:1,4:1,5:ander,6:2,7:'verkeerd deel'});
  assert.equal((await actie({3:1,4:1,5:org,6:2,7:'deel twee'})).versie,2);
  assert.equal((await actie()).stuk,'deel een');
  assert.equal((await actie({3:2,4:1})).stuk,'deel twee');
  await verbied('KB002',{3:1,4:1});
  await verbied('KB002',{3:1,5:ander,6:1,7:'verouderd boek'});
  assert.equal((await actie({2:'etiket/W05',5:ander,6:1,7:'etiket'})).versie,1);
  assert.equal((await actie({2:'etiket/W05'})).stuk,'etiket');
  assert.equal((await actie({2:'etiket/W06'})).versie,0);
  await db.exec("set proef.kok='"+ander+"'");
  assert.equal((await actie({1:ander})).versie,0);
  await verbied('42501',{});
  await db.exec("reset role;update organization_members set role='Medewerker';set role authenticated");
  await verbied('42501',{1:ander});
  console.log('Winkelkopie geslaagd. Twee accounts, andere winkel, rol, onderbroken boek, gelijktijdige wijzigingen, etiket, herinstallatie.');
} finally {await db.close();}
