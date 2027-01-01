-- Na 20270101121000_weekendmail.sql. Historische contacten geven geen verzendrecht.
create table if not exists mail_intern.archiefcontact (
    org uuid not null, adres uuid not null, doel text not null check (doel in ('specials','afhaalmoment')),
    ingevoerd_door uuid not null, ingevoerd_op timestamptz not null default now(),
    primary key(org,adres,doel),
    foreign key(org,adres) references mail_intern.adres(org,id)
);
alter table mail_intern.archiefcontact enable row level security;
revoke all on mail_intern.archiefcontact from public,anon,authenticated,service_role;

create or replace function mail_intern.historie(p_org uuid,p_door uuid,p_regels jsonb,p_akkoord jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
    rij record;
    a mail_intern.adres%rowtype;
    bestaand integer:=0;
    geblokkeerd integer:=0;
    som jsonb;
begin
    if not exists(select from public.organization_members m where m.user_id=p_door and m.organization_id=p_org
        and m.role='Admin' and m.status='active')
      or exists(select from mail_intern.vrijgever v where v.org=p_org and v.eigenaar<>p_door)
    then raise exception 'Geen toegang' using errcode='42501';end if;
    if jsonb_typeof(p_regels) is distinct from 'array' or jsonb_array_length(p_regels) not between 1 and 100 then
        raise exception 'Controleer bestand';end if;
    perform pg_advisory_xact_lock(hashtextextended('mailhistorie/'||p_org::text,0));
    for rij in select * from jsonb_to_recordset(p_regels)
        as q(email text,status text,doel text,datum timestamptz,hash text)
    loop
        if not mail_intern.geldig(rij.email) or rij.email<>lower(btrim(rij.email))
          or rij.status is null or rij.status not in ('contact','afgemeld','klacht','harde_bounce')
          or rij.doel is null or (case when rij.status in ('contact','afgemeld') then rij.doel not in ('specials','afhaalmoment')
                     else rij.doel<>'alle' end)
          or (rij.status='afgemeld' and (rij.datum is null or not isfinite(rij.datum) or rij.datum>clock_timestamp()
                  or rij.hash is null or rij.hash !~ '^[0-9a-f]{64}$'))
        then raise exception 'Controleer een regel';end if;
        select * into a from mail_intern.adres where org=p_org and email=rij.email;
        if found then
            bestaand:=bestaand+1;
            if a.klacht_op is not null or a.harde_bounce_op is not null or
                 mail_intern.eerste_afmelding(p_org,a.id,rij.doel) is not null
            then geblokkeerd:=geblokkeerd+1;end if;
        end if;
        if rij.status='afgemeld' and exists(
            select from mail_intern.token t where t.hash=rij.hash and t.adres is not null
            and (t.org<>p_org or t.adres is distinct from a.id))
        then raise exception 'Controleer het oude dossier';end if;
    end loop;
    som:=jsonb_build_object('bestaand',bestaand,'geblokkeerd',geblokkeerd,'aantal',jsonb_array_length(p_regels));
    if p_akkoord is null then return som;end if;
    if p_akkoord<>som then raise exception 'Nieuwe controle nodig';end if;
    for rij in select * from jsonb_to_recordset(p_regels)
        as q(email text,status text,doel text,datum timestamptz,hash text)
        order by case when status='afgemeld' then 1 when status='contact' then 3 else 2 end,hash,email
    loop
        if rij.status='afgemeld' then
            if mail_intern.historische_afmelding(p_org,rij.email,rij.doel,rij.hash,rij.datum) is not true then
                raise exception 'Controleer het oude dossier';end if;
        elsif rij.status='contact' then
            insert into mail_intern.adres(org,email) values(p_org,rij.email) on conflict do nothing;
            select * into strict a from mail_intern.adres where org=p_org and email=rij.email for update;
            if a.klacht_op is null and a.harde_bounce_op is null and mail_intern.eerste_afmelding(p_org,a.id,rij.doel) is null then
                insert into mail_intern.archiefcontact(org,adres,doel,ingevoerd_door)
                  values(p_org,a.id,rij.doel,p_door) on conflict do nothing;
            end if;
        else
            if mail_intern.blokkeren(p_org,rij.email,rij.status) is not true then raise exception 'Blokkering mislukt';end if;
        end if;
    end loop;
    return som;
end $$;
create or replace function public.mail_historie(p_org uuid,p_door uuid,p_regels jsonb,p_akkoord jsonb)
returns jsonb language sql security invoker set search_path='' as $$
    select mail_intern.historie($1,$2,$3,$4)
$$;
revoke all on function public.mail_historie(uuid,uuid,jsonb,jsonb),mail_intern.historie(uuid,uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.mail_historie(uuid,uuid,jsonb,jsonb),mail_intern.historie(uuid,uuid,jsonb,jsonb) to service_role;
