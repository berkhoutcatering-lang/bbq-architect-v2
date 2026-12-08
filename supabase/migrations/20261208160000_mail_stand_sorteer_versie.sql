-- Mail: met welke versie van de vaste sorteerregels is de wachtende mail gesorteerd?
-- De code kent een getal (SORTEER_VERSIE in src/lib/mail/sorteer.ts). Is dat hoger dan wat hier staat, dan gaat
-- de wachtende mail bij de eerstvolgende ronde één keer opnieuw langs de regels en schrijft de ronde het getal bij.
-- Alleen een kolom erbij: bestaande rijen krijgen 0, dus de mail die er al staat wordt één keer opnieuw gesorteerd.
ALTER TABLE public.mail_stand
    ADD COLUMN IF NOT EXISTS sorteer_versie INTEGER NOT NULL DEFAULT 0;

COMMENT ON COLUMN public.mail_stand.sorteer_versie IS
    'Versie van de vaste sorteerregels (SORTEER_VERSIE) waarmee de wachtende mail voor het laatst is gesorteerd.';
