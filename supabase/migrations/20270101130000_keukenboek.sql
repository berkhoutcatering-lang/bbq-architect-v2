-- Persoonlijke winkelkopie. Alleen de schrijver kan met een actief Admin-lidmaatschap
-- lezen en vervangen. Er wordt nooit een kassa-, voorraad- of akkoordregel gewijzigd.
create schema if not exists private;
create table if not exists private.keukenboek_stukken (
    winkel uuid not null,
    kok uuid not null,
    vak text not null,
    reeks uuid not null,
    positie integer not null check (positie between 0 and 79),
    totaal integer not null check (totaal between 1 and 80 and positie<totaal),
    stuk text not null check (octet_length(stuk) between 1 and 3000000),
    versie integer not null default 0,
    tijd timestamptz not null default now(),
    primary key(winkel,kok,vak,reeks,positie)
);
alter table private.keukenboek_stukken enable row level security;
revoke all on private.keukenboek_stukken from public,anon,authenticated;

create or replace function public.keukenboek_kopie(
 p_org uuid, p_kok uuid, p_vak text, p_versie integer, p_nr integer,
 p_reeks uuid, p_aantal integer, p_stuk text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
    uid uuid := auth.uid();
    huidig integer;
    regel private.keukenboek_stukken%rowtype;
    lengte bigint;
    aantal bigint;
begin
    if uid is null or uid is distinct from p_kok or not exists (
        select 1 from public.organization_members m where m.user_id=uid and m.organization_id=p_org
          and m.status='active' and m.role='Admin'
    ) then raise exception 'Geen toegang' using errcode='42501'; end if;
    if p_vak is null or p_vak !~ '^(boek|etiket/(W(0[1-9]|1[0-9]|20)|eigen-[a-zA-Z0-9-]{1,60}))$'
       or p_nr is null or p_nr not between 0 and 79
    then raise exception 'Controleer het vak' using errcode='KB001'; end if;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_org::text||uid::text||p_vak,0));
    select coalesce(max(versie),0) into huidig from private.keukenboek_stukken
      where winkel=p_org and kok=uid and vak=p_vak;
    if p_reeks is null then
        if p_stuk is not null or p_aantal is not null then
            raise exception 'Ongeldige leesactie' using errcode='KB001'; end if;
        if p_nr>0 and p_versie is distinct from huidig then
            raise exception 'Ververs de versie' using errcode='KB002'; end if;
        if huidig=0 and p_nr=0 then return jsonb_build_object('versie',0,'totaal',0); end if;
        select * into regel from private.keukenboek_stukken
          where winkel=p_org and kok=uid and vak=p_vak and versie=huidig and versie>0 and positie=p_nr;
        if not found then raise exception 'Onvolledig' using errcode='KB002'; end if;
        return jsonb_build_object('versie',huidig,'totaal',regel.totaal,'stuk',regel.stuk);
    end if;
    if p_versie is distinct from huidig then
        raise exception 'Een nieuwere kopie is beschikbaar' using errcode='KB002'; end if;
    if p_aantal is null or p_aantal not between 1 and 80 or p_nr>=p_aantal or
       p_stuk is null or octet_length(p_stuk) not between 1 and 3000000 or
       (p_vak<>'boek' and (p_aantal<>1 or octet_length(p_stuk)>96000))
    then raise exception 'Ongeldige inhoud' using errcode='KB001'; end if;
    -- Versie nul blijft onzichtbaar. Een afgebroken overdracht raakt de vorige kopie niet.
    if p_nr=0 then
        if not exists(select from private.keukenboek_stukken where winkel=p_org and kok=uid and vak=p_vak)
          and (select count(distinct vak) from private.keukenboek_stukken where winkel=p_org and kok=uid)>=501
        then raise exception 'Geen ruimte' using errcode='KB001'; end if;
        delete from private.keukenboek_stukken where winkel=p_org and kok=uid and vak=p_vak and versie=0;
    end if;
    select count(*), coalesce(sum(octet_length(stuk)),0) into aantal,lengte
      from private.keukenboek_stukken where winkel=p_org and kok=uid and vak=p_vak
      and versie=0 and reeks=p_reeks and totaal=p_aantal;
    if aantal<>p_nr or lengte+octet_length(p_stuk)>50000000 then
        raise exception 'Controleer de overdracht' using errcode='KB002'; end if;
    insert into private.keukenboek_stukken(winkel,kok,vak,reeks,positie,totaal,stuk)
      values(p_org,uid,p_vak,p_reeks,p_nr,p_aantal,p_stuk);
    if p_nr+1=p_aantal then
        delete from private.keukenboek_stukken where winkel=p_org and kok=uid and vak=p_vak and versie>0;
        huidig:=huidig+1;
        update private.keukenboek_stukken set versie=huidig
          where winkel=p_org and kok=uid and vak=p_vak and reeks=p_reeks and versie=0;
    end if;
    return jsonb_build_object('versie',huidig,'totaal',p_aantal);
end $$;
revoke all on function public.keukenboek_kopie(uuid,uuid,text,integer,integer,uuid,integer,text) from public,anon,authenticated;
grant execute on function public.keukenboek_kopie(uuid,uuid,text,integer,integer,uuid,integer,text) to authenticated;
