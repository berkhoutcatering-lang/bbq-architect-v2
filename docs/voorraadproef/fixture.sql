-- Alleen in de lege, tijdelijke PGlite-instantie van proef.mjs.
SET hopbites.lokale_proef = 'alleen-testdata';
CREATE SCHEMA private;
CREATE FUNCTION private.vereis_org(p_org uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    IF p_org IS DISTINCT FROM '00000000-0000-0000-0000-000000000001'::uuid THEN
        RAISE EXCEPTION 'Andere testorganisatie' USING ERRCODE = '42501';
    END IF;
END $$;
CREATE TABLE winkel_artikelen (id uuid PRIMARY KEY, organization_id uuid, slug text, voorraad integer);
CREATE TABLE winkel_producten (
    id uuid PRIMARY KEY, organization_id uuid, naam text, eenheid text,
    voorraad numeric CHECK (voorraad >= 0)
);
CREATE TABLE winkel_artikel_slots (
    id uuid PRIMARY KEY, artikel_id uuid, volgorde integer, keuze text,
    standaard_product_id uuid, hoeveelheid numeric CHECK (hoeveelheid > 0),
    keuzes integer CHECK (keuzes BETWEEN 1 AND 24), verschillend boolean
);
CREATE TABLE winkel_slot_opties (slot_id uuid, product_id uuid, organization_id uuid, UNIQUE(slot_id, product_id));
CREATE TABLE winkel_orders (id bigint PRIMARY KEY, status text, reservering_tot timestamptz);
CREATE TABLE winkel_order_regels (
    id bigint PRIMARY KEY, order_id bigint, artikel_id uuid, voorraad_eenheden integer,
    klaargezet_at timestamptz, opgehaald_at timestamptz
);
CREATE TABLE winkel_order_regel_componenten (order_regel_id bigint, product_id uuid, hoeveelheid numeric);
CREATE ROLE proef_lezer;
