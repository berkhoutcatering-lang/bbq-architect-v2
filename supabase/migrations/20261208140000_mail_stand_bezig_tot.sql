-- Mail: één ophaalronde per gebruiker tegelijk.
--
-- Google staat per gebruiker een vast aantal eenheden per minuut toe. De app bewaakt dat tempo per ophaalronde.
-- Twee rondes tegelijk (twee tabbladen, weggaan en terugkomen, zoeken tijdens het ophalen, de ochtendronde)
-- vragen samen te veel, en dan weigert Google alles (8 december 2026: de eerste ronde liep hierop stuk).
--
-- bezig_tot is het slot: een ronde zet hier een eindtijd en haalt hem weg als hij klaar is. Staat er een
-- eindtijd in de toekomst, dan begint een andere ronde niet. Een ronde die is afgebroken houdt het slot niet
-- vast: na de eindtijd is het weer vrij.
--
-- Alleen de server schrijft (zie 20261208130000). Veilig om vaker te draaien.
-- Terugdraaien: ALTER TABLE public.mail_stand DROP COLUMN IF EXISTS bezig_tot;

ALTER TABLE public.mail_stand ADD COLUMN IF NOT EXISTS bezig_tot TIMESTAMPTZ;

COMMENT ON COLUMN public.mail_stand.bezig_tot IS 'Slot voor het ophalen van mail: tot dit tijdstip loopt er een ophaalronde voor deze gebruiker. Leeg of verstreken = vrij.';
