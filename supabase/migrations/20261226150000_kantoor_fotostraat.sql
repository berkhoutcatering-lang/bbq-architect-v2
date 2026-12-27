-- ====================================================================
-- Fotostraat — 26 december 2026
--
-- Twee soorten concept erbij (shootplan, foto); de oude zes blijven geldig.
-- De privé-bucket krijgt een grens: 50 MB per bestand, alleen foto's en pdf
-- (Content gebruikt png en pdf). Additief: raakt geen bestaande rijen.
--
-- Terug: dezelfde regel met de oude zes soorten (kan zolang er geen
-- shootplan of foto in staat) en beide bucketvelden op null.
-- ====================================================================

begin;

alter table public.kantoor_concepten drop constraint kantoor_concepten_soort_check;
alter table public.kantoor_concepten add constraint kantoor_concepten_soort_check
  check (soort in ('kaartje','kassa','site','bierkaart','quiz','post','shootplan','foto'));

update storage.buckets
   set file_size_limit = 52428800,
       allowed_mime_types = array['image/jpeg','image/png','image/webp','image/heic','image/heif','application/pdf']
 where id = 'kantoor-concepten';

commit;
