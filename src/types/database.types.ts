// =============================================
// BBQ Architect — Database Types
// Gegenereerd uit supabase-schema.sql + schema-migration.sql
// =============================================

// ── Multi-Tenant Types ──
export interface Organization {
  id: string;
  name: string;
  slug: string;
  logo_url: string | null;
  feature_flags: Record<string, boolean> | null;
  website_url: string | null;
  plan: 'starter' | 'professional' | 'enterprise';
  plan_valid_until: string | null;
  created_at: string;
  updated_at: string;
}

export interface OrganizationMember {
  id: string;
  organization_id: string;
  user_id: string;
  role: 'Admin' | 'Pitmaster' | 'Medewerker';
  status: 'invited' | 'active' | 'inactive';
  invited_by: string | null;
  joined_at: string;
  created_at: string;
  // joined from profiles
  naam?: string;
  email?: string;
  avatar_url?: string;
}

export interface Invitation {
  id: string;
  organization_id: string;
  email: string;
  role: string;
  invited_by: string;
  token: string;
  expires_at: string;
  accepted_at: string | null;
  created_at: string;
}

export interface Profile {
  id: number;
  user_id: string | null;
  naam: string;
  email: string;
  rol: string;
  status: string;
  avatar_url: string | null;
  organization_id: string | null;
}

export interface Settings {
  id: number;
  bedrijfsnaam: string;
  ondertitel: string;
  email: string;
  telefoon: string;
  adres: string;
  kvk: string;
  btw: string;
  iban: string;
  factuur_prefix: string;
  offerte_prefix: string;
  default_btw: number;
  betaaltermijn: number;
  offerte_geldig: number;
  logo_url: string | null;
  logo_dark_url: string | null;
  brand_primary: string | null;
  brand_accent: string | null;
  /* Menukaart tenant-brand-cascade (migration 20260521150000) — propageert
     als default naar elke nieuwe offerte; per-offerte overrides in
     offertes.menukaart_overrides overschrijven deze. */
  menukaart_template_id: string | null;
  menukaart_overrides: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
  /** Onderdelen die dit bedrijf uitzette (werkruimte-slug of tab-href). Migratie 20261020120000. */
  verborgen_onderdelen?: string[];
}

export interface Recept {
  id: number;
  naam: string;
  categorie: string;
  porties: number;
  preptime: number;
  ingredienten: IngredientItem[] | string;
  instructies: string;
  notitie: string;
  created_at: string;
}

export interface IngredientItem {
  naam: string;
  hoeveelheid?: number | string;
  eenheid?: string;
}

export interface FactuurItem {
  omschrijving?: string;
  qty?: number;
  prijs?: number;
  btw?: number;
}

export interface Factuur {
  id: number;
  nummer: string;
  status: 'concept' | 'verzonden' | 'betaald' | 'verlopen' | 'vervallen' | 'geannuleerd';
  client_naam: string;
  client_adres: string;
  datum: string;
  vervaldatum: string;
  items: FactuurItem[];
  /* FK naar bron-offerte; gevuld door auto-create bij acceptatie. UNIQUE per
     offerte — voorkomt dubbele facturen. Vereist migratie 007. */
  offerte_id?: number | null;
  /* FK naar gekoppeld event — handig voor "openstaande facturen per event". */
  event_id?: number | null;
  created_at: string;
}

export interface OfferteItem {
  omschrijving?: string;
  qty?: number;
  prijs?: number;
  btw?: number;
}

export interface Offerte {
  id: number;
  nummer: string;
  status: 'concept' | 'verzonden' | 'geaccepteerd' | 'afgewezen' | 'akkoord' | 'betaald' | 'verlopen' | 'geannuleerd' | 'definitief' | 'goedgekeurd';
  client_naam: string;
  client_adres: string;
  datum: string;
  geldig_tot: string;
  notitie: string;
  items: OfferteItem[];
  aantal_gasten?: number;
  basis_prijs_pp?: number;
  menu_selectie?: Record<string, MenuSelectieItem[]> | MenuSelectieItem[] | string;
  vaste_kosten?: VasteKost[];
  korting?: number;
  event_id?: number;
  public_token?: string;
  organization_id?: string;
  /** S4-fase-1: gekozen menukaart-template. NULL = nog geen menukaart opgesteld. */
  menukaart_template_id?: string | null;
  /** S4-fase-1: per-offerte override-laag bovenop tenant brand-cascade. */
  menukaart_overrides?: Record<string, unknown> | null;
  created_at: string;
}

export interface MenuSelectieItem {
  naam?: string;
  gerecht_naam?: string;
}

export interface VasteKost {
  naam?: string;
  bedrag: number | string;
}

export interface DbEvent {
  id: number;
  name: string;
  date: string;
  /* Lokale starttijd HH:MM (TIME zonder timezone). NULL = onbekend. */
  start_time?: string | null;
  /* Lokale eindtijd HH:MM. NULL = open einde. */
  end_time?: string | null;
  guests: number;
  /* Diet-counts; NULL = niet ingevuld (Service Mode gebruikt dan 0). */
  veg_guests?: number | null;
  vegan_guests?: number | null;
  gluten_free_guests?: number | null;
  location: string;
  ppp: number;
  status: 'pending' | 'confirmed' | 'completed' | 'cancelled' | 'optie';
  client_naam: string;
  client_adres: string;
  client_tel: string;
  client_email: string;
  type: string;
  notitie: string;
  menu: number[] | string;
  offerte_id?: number;
  created_at: string;
}

export type PrepTaskStatus =
  | 'planned'
  | 'queued'
  | 'in_progress'
  | 'done'
  | 'skipped'
  | 'blocked';

export type PrepTaskPhase =
  | 'inkoop'
  | 'pekel'
  | 'rub'
  | 'marinade'
  | 'smoke'
  | 'grill'
  | 'warm'
  | 'koud'
  | 'plate'
  | 'service'
  | 'other';

export type PrepTaskQtySource =
  | 'server_recipe'
  | 'manual'
  | 'headcount_scaled';

export interface PrepTask {
  id: number;
  event_id: number;
  text: string;
  dagen: number;
  /* Legacy flag — blijft synced met status via DB trigger. */
  done: boolean;
  organization_id?: string | null;
  /* Prep-KDS uitbreiding — migration 20260511140000. */
  status?: PrepTaskStatus;
  assignee_id?: string | null;       /* FK personeel.id */
  station_id?: number | null;        /* FK kitchen_stations.id */
  course_id?: number | null;         /* FK courses.id — optionele link met service-mode */
  gerecht_id?: string | null;        /* FK gerechten.id (UUID) */
  scheduled_at?: string | null;      /* TIMESTAMPTZ — wanneer beginnen */
  started_at?: string | null;
  completed_at?: string | null;
  priority?: number;                 /* 0-100, default 50 */
  notes?: string | null;
  target_qty?: number | null;        /* SERVER-DERIVED, nooit AI */
  target_unit?: string | null;
  actual_qty?: number | null;        /* door chef ingevuld bij done */
  qty_source?: PrepTaskQtySource;
  phase?: PrepTaskPhase;
  /* Waar de taak bij hoort; taken van het kantoor beginnen met bestelling:, allergie: of bestelronde:. */
  batch_key?: string | null;
  updated_at?: string;
  created_at: string;
}

export type KitchenStationType =
  | 'smoker'
  | 'grill'
  | 'koud'
  | 'warm'
  | 'sauzen'
  | 'expeditie'
  | 'dessert'
  | 'bakkerij'
  | 'prep'
  | 'overig';

export interface KitchenStation {
  id: number;
  organization_id: string;
  name: string;
  type: KitchenStationType;
  color: string;                     /* hex */
  capacity_kg: number | null;
  capacity_concurrent: number;
  sort_order: number;
  archived: boolean;
  created_at: string;
}

export interface PrepTaskDependency {
  id: number;
  organization_id: string;
  task_id: number;
  depends_on_id: number;
  created_at: string;
}

export type KdsDeviceScope = 'read_only_display' | 'write' | 'read';

export interface KdsDeviceSession {
  id: string;
  organization_id: string;
  device_name: string;
  station_id: number | null;
  token_hash: string;                /* bcrypt — plaintext alleen eenmalig bij aanmaken */
  scope: KdsDeviceScope;
  pin_required: boolean;
  last_seen_at: string | null;
  revoked_at: string | null;
  created_by: string | null;
  created_at: string;
}

/* ─── Floor-plan mapping (Service-modus) ─────────────────────────── */

export type AllergenSeverity = 'normal' | 'high' | 'critical';

export interface FloorPlan {
  id: string;
  event_id: number;
  organization_id: string;
  name: string;
  background_image_path: string | null;
  background_width_px: number | null;
  background_height_px: number | null;
  canvas_version: number;
  /* Konva.Stage.toJSON() blob — geen PII */
  canvas_json: Record<string, unknown>;
  is_locked: boolean;
  last_edited_by_user_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface FloorPlanGuest {
  id: string;
  floor_plan_id: string;
  organization_id: string;
  event_id: number;
  x_pct: number;
  y_pct: number;
  /* NOOIT leeg; blijft na PII-anonymize */
  label: string;
  full_name: string | null;
  allergens: string[];
  dietary_restriction: string | null;
  severity: AllergenSeverity;
  color: string | null;
  note: string | null;
  pii_anonymized_at: string | null;
  event_allergy_id: number | null;
  created_at: string;
  updated_at: string;
}

export interface ServiceZone {
  id: string;
  floor_plan_id: string;
  organization_id: string;
  name: string;
  geometry: {
    type: 'polygon';
    points: { x_pct: number; y_pct: number }[];
  };
  assigned_personeel_id: string | null;
  color: string | null;
  created_at: string;
}

export type KdsAuditAction =
  | 'task_started'
  | 'task_completed'
  | 'task_skipped'
  | 'task_reassigned'
  | 'pin_failed'
  | 'pin_locked'
  | 'device_token_created'
  | 'device_token_revoked'
  | 'bulk_scheduled'
  | 'bulk_rescaled'
  /* Productiepartijen en labels (2026-09-16) */
  | 'partij_aangemaakt'
  | 'labels_geprint'
  | 'label_herprint'
  | 'eenheid_verbruikt'
  | 'eenheid_afgeschreven';

export interface KdsAuditLog {
  id: string;
  organization_id: string;
  task_id: number | null;
  device_session_id: string | null;
  personeel_id: string | null;
  action: KdsAuditAction;
  metadata: Record<string, unknown>;
  at_time: string;
}

/** Persoonlijke agenda-items — losse afspraken niet aan een event/klant gekoppeld.
   Privé per gebruiker (user_id RLS); andere team-leden zien ze niet. */
export interface AgendaPersonal {
  id: string;
  organization_id: string;
  user_id: string;
  title: string;
  date: string;          /* YYYY-MM-DD */
  start_time: string;    /* HH:MM:SS */
  end_time: string | null;
  notes: string | null;
  color: string | null;
  /* Optionele koppeling naar agenda_categories — NULL = system "Persoonlijk". */
  category_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface AgendaCategory {
  id: string;
  organization_id: string;
  name: string;
  color: string;
  icon: string;
  default_visible: boolean;
  sort_order: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface RtrItem {
  id: number;
  text: string;
  done: boolean;
}

export interface PackList {
  id: number;
  event_id: number;
  items: PackListItem[];
  created_at: string;
}

export interface PackListItem {
  naam?: string;
  qty?: number;
  checked?: boolean;
}

export interface HaccpRecord {
  id: number;
  event_id?: number;
  datum: string;
  tijd: string;
  wat: string;
  temp: number;
  type: 'kern' | 'opslag' | 'ontvangst' | 'bereiding' | 'uitgifte';
  notitie: string;
  status: 'ok' | 'warn' | 'danger' | 'afwijking';
  created_at: string;
}

export interface Leverancier {
  id: number;
  naam: string;
  type: string;
  contact: string;
  email: string;
  tel: string;
  created_at: string;
}

export interface Inkooplijst {
  id: number;
  event_id: number;
  items: InkoopItem[];
  created_at: string;
}

export interface InkoopItem {
  naam?: string;
  qty?: number;
  unit?: string;
  checked?: boolean;
}

export interface Materieel {
  id: number;
  naam: string;
  type: string;
  status: 'ok' | 'onderhoud' | 'defect';
  aanschaf_datum: string;
  notitie: string;
  locatie?: string | null;
  fotos?: string[] | null;
  logboek: LogboekEntry[];
  created_at: string;
}

export interface LogboekEntry {
  datum?: string;
  notitie?: string;
}

export interface InventoryItem {
  id: number;
  organization_id?: string;
  naam: string;
  categorie: string;
  current_stock: number;
  min_stock: number;
  par_level: number;
  unit: string;
  purchase_price: number;
  /* Legacy text-string supplier blijft tijdens transitie; nieuwe FK heeft voorrang. */
  supplier: string;
  /* FK naar leveranciers — auto-gevuld bij bon-import (migratie 010). */
  leverancier_id?: number | null;
  yield_factor?: number;
  tht?: string | null;            // ISO date — Tenminste Houdbaar Tot
  avg_daily?: number;              // gemiddeld dagelijks verbruik
  allergenen?: string[];
  used_in?: string[];              // recept/event-namen waarin gebruikt
  last_count_at?: string | null;
  created_at: string;
}

export interface StockMovement {
  id: number;
  organization_id: string;
  inventory_id: number;
  type: 'count' | 'usage' | 'receive' | 'adjust' | 'waste' | 'productie';
  qty: number;                    // signed (- voor verbruik, + voor ontvangst)
  resulting_stock?: number | null;
  /* Inkoopprijs-snapshot per unit op moment van movement (migratie 010);
     non-null voor type=receive zodat margecalc reproduceerbaar is. */
  unit_price?: number | null;
  /* FK naar bron-bon (migratie 010). NULL voor service/usage movements. */
  bon_id?: number | null;
  by_user?: string | null;
  by_user_id?: string | null;
  note?: string | null;
  created_at: string;
}

export interface BonItemRow {
  naam: string;
  aantal: number;
  unit?: string;
  prijs: number;          // unit-prijs
  btw_pct?: number;       // 0 / 9 / 21
  totaal?: number;        // qty × prijs (incl btw indien zo opgegeven)
}

export interface PriceHistory {
  id: number;
  inventory_id: number;
  leverancier_id?: number | null;
  bon_id?: number | null;
  datum: string;          // YYYY-MM-DD
  unit_price: number;
  unit?: string | null;
  source: 'bon' | 'manual' | 'sync' | 'estimate';
  organization_id?: string | null;
  created_at: string;
}

export interface PrepSuggestion {
  id: number;
  task_name: string;
  ingredient_naam: string;
  tekort: number;
  unit: string;
  scheduled_at: string;
  status: 'pending' | 'done';
  created_at: string;
}

export interface TimeLog {
  id: number;
  start_time: string;
  end_time: string | null;
  status: 'active' | 'stopped' | 'completed' | 'signed';
  locatie: string;
  notitie: string;
  created_at: string;
  organization_id?: string | null;
  personeel_id: string | null;
  event_id: number | null;
  uurtarief_snapshot: number | null;
  clocked_in_by: string | null;
}

export type PersoneelFunctie = 'Pitmaster' | 'Sous-chef' | 'Grill' | 'Service' | 'Bar' | 'Crew';
export type PersoneelContract = 'vast' | 'oproep' | 'freelance' | 'stagiair';

export interface Personeel {
  id: string;
  organization_id: string;
  user_id: string | null;
  naam: string;
  email: string | null;
  telefoon: string | null;
  functie: PersoneelFunctie;
  uurtarief: number;
  contract_type: PersoneelContract;
  actief: boolean;
  notitie: string | null;
  /* Prep-KDS PIN — bcrypt hash, 4 digits. NULL = nog niet ingesteld. */
  kds_pin_hash?: string | null;
  /* Verloopt na 5 min na 5 mislukte pogingen — gezet door /api/prep/device-verify. */
  kds_pin_lockout_until?: string | null;
  created_at: string;
}

export interface AuditLogEntry {
  id: string;
  organization_id: string | null;
  record_table: 'gerechten' | 'offertes' | 'facturen' | 'menu_templates' | 'time_logs';
  record_id: number;
  action: 'insert' | 'update' | 'delete';
  user_id: string | null;
  changed_at: string;
  changes: Record<string, unknown>;
  metadata: {
    event_kind?: 'punch_in' | 'punch_out' | 'manual_edit' | 'delete';
    personeel_naam?: string | null;
    event_naam?: string | null;
    actor_naam?: string | null;
    duration_ms?: number | null;
  };
}

export interface Bon {
  id: number;
  created_at: string;
  winkel: string;
  datum: string;
  totaal_bedrag: number;
  image_url: string | null;
  raw_analysis: unknown[];
  notities: string | null;
  /* Migratie 010 — automatisch gekoppeld door /api/bon-process. */
  leverancier_id?: number | null;
  bon_items?: BonItemRow[];
  btw_laag_bedrag?: number | null;
  btw_hoog_bedrag?: number | null;
  netto_bedrag?: number | null;
  processed_at?: string | null;
  btw_pct?: number | null;
  categorie?: string | null;
  status?: string | null;
  foto_url?: string | null;
  /* Migratie 20260525131000 — bon-archief velden. */
  organization_id?: string | null;
  file_path?: string | null;
  file_mime?: string | null;
  source?: 'upload' | 'email' | 'scan' | 'api' | null;
  extracted_text?: string | null;
  tags?: string[] | null;
  rgs_code?: string | null;
  rgs_category_label?: string | null;
  locked_at?: string | null;
  locked_by?: string | null;
  updated_at?: string | null;
  /* Migratie 20260526120000 — bucket E hash + source-type + Moneybird-koppeling. */
  image_hash?: string | null;
  content_hash?: string | null;
  source_type?: string | null;
  mime_type?: string | null;
  pages?: number | null;
  ocr_engine?: string | null;
  confidence?: number | null;
  original_storage_path?: string | null;
  processing_status?: string | null;
  moneybird_attachment_ids?: Record<string, string> | null;
}

export interface AiConversationFolder {
  id: number;
  naam: string;
  kleur: string;
  created_at: string;
}

export interface AiConversation {
  id: number;
  folder_id: number | null;
  titel: string;
  modus: 'brainstorm' | 'qa' | 'algemeen';
  messages: ChatMessage[];
  created_at: string;
  updated_at: string;
}

export interface ChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

// ── Gerecht (used in menu-engineering, not in base schema but referenced in code) ──
export interface Gerecht {
  id: number;
  naam: string;
  gang_id?: number;
  gang_slug?: string;
  categorie?: string;
  beschrijving?: string;
  prijs?: number;
  verkoopprijs?: number;
  kostprijs_pp?: number;
  foto_url?: string;
  allergenen?: string[];
  is_in_wizard?: boolean;
  status?: string;
  ingredient_costs?: GerechIngredientCost[];
  created_at?: string;
}

export interface GerechIngredientCost {
  naam: string;
  qty_pp: number;
  unit: string;
  yield?: number;
}

export interface Gang {
  id: number;
  naam: string;
  slug: string;
  volgorde: number;
  created_at?: string;
}

// ── Website CMS Types ──
export interface WebsiteHero {
  id: number;
  src: string;
  alt: string;
  volgorde: number;
  actief: boolean;
}

export interface WebsiteFaq {
  id: number;
  vraag: string;
  antwoord: string;
  volgorde: number;
  actief: boolean;
}

export interface WebsiteGallery {
  id: number;
  src: string;
  label: string;
  categorie: string;
  volgorde: number;
  actief: boolean;
}

export interface WebsiteGerecht {
  id: any;
  naam: string;
  beschrijving: string;
  gang_slug: string;
  volgorde: number;
  actief: boolean;
  foto: string | null;
  extra_info: string | null;
  allergenen: string[];
}

export interface WebsiteGang {
  id: any;
  naam: string;
  slug: string;
  volgorde: number;
  minimum: number;
  extra_prijs_pp: number;
  actief: boolean;
}

export interface WebsiteSettings {
  id: number;
  email: string;
  telefoon: string;
  adres: string;
  kvk: string;
  btw_nummer: string;
}

export interface Klant {
  id: number;
  naam: string;
  bedrijf: string;
  adres: string;
  postcode: string;
  plaats: string;
  telefoon: string;
  email: string;
  type: string;
  notities: string;
  created_at: string;
}

export interface EventReflectie {
  id: number;
  event_id: number;
  overschot: string;
  tekort: string;
  kwaliteit: string;
  verbeterpunten: string;
  score: number;
  notities: string;
  fotos: string[];
  created_at: string;
}

// ── Health, Changelog & Onboarding Types ──

export interface OnboardingEvent {
  id: number;
  organization_id: string;
  user_id: string | null;
  milestone: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface ChangelogEntry {
  id: number;
  version: string;
  title: string;
  description: string;
  category: 'feature' | 'improvement' | 'fix' | 'breaking';
  published_at: string;
  created_at: string;
}

export interface ChangelogRead {
  id: number;
  user_id: string;
  last_read_at: string;
  created_at: string;
}

export interface ActivityLog {
  id: number;
  organization_id: string;
  user_id: string | null;
  action: string;
  page: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface HelpArticle {
  id: number;
  slug: string;
  title: string;
  content: string;
  category: string;
  search_tags: string[];
  sort_order: number;
  published: boolean;
  created_at: string;
  updated_at: string;
}

export interface SupportTicket {
  id: number;
  organization_id: string;
  user_id: string;
  subject: string;
  message: string;
  category: 'vraag' | 'bug' | 'feature' | 'urgent';
  status: 'open' | 'in_behandeling' | 'opgelost' | 'gesloten';
  admin_reply: string | null;
  replied_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CourseStep { n: number; action: string; detail: string }
export interface CourseMise { item: string; qty: string; source?: string; inventory_id?: number | string | null }
export interface CourseItem {
  id?: string;
  table: number;
  count: number;
  served?: boolean;
  ready?: boolean;
  inProgress?: boolean;
  started?: string;
  special?: string;
}

/* DB-side rep van een course-rij. JSONB-velden gerefereerd zoals ze
   gestored zijn (geen runtime parsing nodig — Postgres geeft al objects). */
export interface DbCourse {
  id: number;
  event_id: number;
  num: number;
  title: string;
  description?: string | null;
  status: 'queued' | 'active' | 'ready' | 'served' | 'recalled';
  emoji?: string | null;
  image_gradient?: string | null;
  prep_time_minutes?: number | null;
  serve_offset_minutes?: number | null;
  veg_option?: string | null;
  ai_note?: string | null;
  steps: CourseStep[];
  mise: CourseMise[];
  plating: string[];
  quality_checks: string[];
  items: CourseItem[];
  /* Koppeling naar gerechten: enkelvoud = representatief gerecht (prep-flow),
     meervoud = álle gerechten van de gang in menu-volgorde (KDS foto's/
     recepturen/allergie-flags). Optioneel — kolommen bestaan pas na
     migraties 20260511160000 (gerecht_link) + 20260611100000 (gerecht_ids). */
  gerecht_id?: string | null;
  gerecht_ids?: string[] | null;
  organization_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface DbEventAllergy {
  id: number;
  event_id: number;
  table_num?: number | null;
  seat_num?: number | null;
  name?: string | null;
  allergens: string[];
  note?: string | null;
  severity: 'normal' | 'high' | 'critical';
  organization_id?: string | null;
  created_at: string;
}

export interface HealthScore {
  orgId: string;
  orgName: string;
  overall: number; // 0-100
  activity: number; // 0-100
  dataRichness: number; // 0-100
  adoption: number; // 0-100
  teamSize: number; // 0-100
  lastActivity: string | null;
  daysInactive: number;
  status: 'healthy' | 'at-risk' | 'critical' | 'churned';
}

// ── Rittenregistratie (Pro-tier, Belastingdienst-conform) ──
export interface Voertuig {
  id: number;
  organization_id: string;
  kenteken: string;
  merk?: string | null;
  type?: string | null;
  ingangsdatum: string; // ISO date
  einddatum?: string | null;
  begin_km: number;
  actief: boolean;
  notitie?: string | null;
  created_at: string;
  updated_at: string;
}

export interface Rit {
  id: number;
  organization_id: string;
  voertuig_id: number;
  event_id?: number | null;
  datum: string; // ISO date
  vertrek_tijd?: string | null; // HH:MM:SS (TIME)
  duur_minuten?: number | null;
  vertrek_adres: string;
  aankomst_adres: string;
  route_omleiding?: string | null;
  km_begin: number;
  km_eind: number;
  kilometers: number; // GENERATED column
  zakelijk: boolean;
  prive_omleiding_km: number;
  doel?: string | null;
  status: 'open' | 'goedgekeurd';
  user_id?: string | null;
  created_at: string;
  updated_at: string;
}

export interface RittenMoneybirdPush {
  id: number;
  organization_id: string;
  jaar: number;
  kwartaal: 1 | 2 | 3 | 4;
  moneybird_invoice_id: string;
  totaal_km: number;
  totaal_bedrag: number;
  pushed_by?: string | null;
  pushed_at: string;
}

// ── Keukenplanner — receptstappen ──
// Zie docs/keukenplanner-bouwplan.md. Deze tabel stond al live maar had geen
// type en geen enkele lezer in de code; golf 1 bouwt daar het scherm en de
// ontleder omheen.

/** Waar een stap gedaan wordt. */
export type RecipeStepPlaats = 'thuis' | 'bus' | 'locatie';

/** Waar de stap vandaan komt. `ontleder` = AI-voorstel dat is goedgekeurd. */
export type RecipeStepBron = 'ontwerper' | 'ontleder' | 'handmatig' | null;

export interface RecipeStep {
  id: string;
  organization_id: string;
  /** Een stap hangt aan een gerecht OF aan een component — minstens één. */
  gerecht_id?: string | null;
  component_id?: number | null;
  step_order: number;
  /** Genormaliseerd werkwoord ("snijden", "emulgeren"). Te grof om op te
   *  batchen — dat gebeurt op bewerking + component + apparaat. */
  actie?: string | null;
  tekst: string;
  ingredient_ref?: string | null;
  hoeveelheid?: number | null;
  eenheid?: string | null;
  prep_group?: string | null;
  /** Tijd dat de kok bezet is. */
  duur_actief_min?: number | null;
  /** Tijd dat het ding staat te doen zonder hem — dit is de vulbare ruimte. */
  duur_passief_min?: number | null;
  plaats: RecipeStepPlaats;
  toezicht_nodig: boolean;
  /** Vrije tekst ("snijstation"). Wordt in golf 10 een echte station_id. */
  station?: string | null;
  apparaat?: string | null;
  techniek_slug?: string | null;
  temp_doel_c?: number | null;
  hangt_af_van_stap_id?: string | null;
  bron?: RecipeStepBron;
  created_at: string;
  /** Let op: geen trigger op deze kolom — gelijk aan created_at tenzij een
   *  schrijver hem meestuurt. */
  updated_at: string;
}

/** GN-formaat. Referentiedata; `vulgraad` staat per maat, niet één vaste 0,8. */
export interface GnMaat {
  code: string;
  naam: string;
  lengte_mm: number;
  breedte_mm: number;
  diepte_mm: number;
  inhoud_liter?: number | null;
  vulgraad?: number | null;
  stapelbaar?: boolean | null;
  bron?: string | null;
  created_at: string;
}

export type OpslagLocatieSoort = 'lade' | 'deurvak' | 'plank' | 'zone' | 'rooster' | 'bak';

/** Plek binnen een apparaat of ruimte. Draagt temperatuur en capaciteit. */
export interface OpslagLocatie {
  id: string;
  organization_id: string;
  materieel_id?: number | null;
  code: string;
  naam: string;
  volgorde: number;
  soort: OpslagLocatieSoort;
  temp_min_c?: number | null;
  temp_max_c?: number | null;
  gn_capaciteit?: Record<string, number> | null;
  max_belading_kg?: number | null;
  notitie?: string | null;
  created_at: string;
  updated_at: string;
}
