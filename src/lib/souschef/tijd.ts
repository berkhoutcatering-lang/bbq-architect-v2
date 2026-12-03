// Tijd voor de souschef: altijd de Amsterdamse klok, ook op een server in Washington.
// Overgenomen uit de oude souschef (rekenen.js), met dezelfde tests.

const TZ = 'Europe/Amsterdam';
const DATUM = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIJD = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isDatum(s: unknown): s is string {
    const m = typeof s === 'string' ? s.match(DATUM) : null;
    if (!m) return false;
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

export function isTijd(s: unknown): s is string {
    return typeof s === 'string' && TIJD.test(s);
}

/** De Amsterdamse datum (YYYY-MM-DD) van een moment. */
export function amsterdamDatum(d: Date): string {
    return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/** De Amsterdamse kloktijd (uu:mm) van een moment. */
export function amsterdamTijd(d: Date): string {
    return new Intl.DateTimeFormat('nl-NL', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
}

function offsetMinuten(ms: number): number {
    const naam = new Intl.DateTimeFormat('en-US', { timeZone: TZ, timeZoneName: 'longOffset' })
        .formatToParts(new Date(ms)).find((p) => p.type === 'timeZoneName')?.value ?? '';
    const m = naam.match(/([+-])(\d{2}):(\d{2})/);
    return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 0;
}

export function plusDag(datum: string, n: number): string {
    const t = new Date(datum + 'T12:00:00Z');
    t.setUTCDate(t.getUTCDate() + n);
    return t.toISOString().slice(0, 10);
}

/** Aantal dagen van a naar b (b − a). */
export function dagenTussen(a: string, b: string): number {
    return Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86_400_000);
}

/** Weekdag van een datum: 0 = zondag. */
export function weekdag(datum: string): number {
    return new Date(datum + 'T12:00:00Z').getUTCDay();
}

/** Amsterdamse datum + kloktijd → ISO met de offset van dat moment. */
export function amsterdamIso(datum: string, tijd: string): string {
    const [j, mnd, d] = datum.split('-').map(Number);
    const [u, mi] = tijd.split(':').map(Number);
    const wand = Date.UTC(j, mnd - 1, d, u, mi);
    let off = offsetMinuten(wand - 60 * 60_000);
    const tweede = offsetMinuten(wand - off * 60_000);
    if (tweede !== off) off = tweede;
    const teken = off < 0 ? '-' : '+';
    const a = Math.abs(off);
    return `${datum}T${tijd}:00${teken}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`;
}

const MAANDEN = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];
const DAGEN = ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'];

/** "zaterdag 6 december"; met jaartal als het jaar anders is dan vandaag (of geen vandaag gegeven en het is niet dit jaar). */
export function dagNaam(datum: string, vandaag?: string): string {
    const [j, m, d] = datum.split('-').map(Number);
    const basis = `${DAGEN[weekdag(datum)]} ${d} ${MAANDEN[m - 1]}`;
    const ref = vandaag ?? datum;
    return ref.slice(0, 4) === datum.slice(0, 4) ? basis : `${basis} ${j}`;
}

export type Moment = 'vanavond' | 'morgenochtend' | 'geen' | { datum: string; tijd: string };

/** Het herinnermoment: 'vanavond' (19:45), 'morgenochtend' (08:00), 'geen', of {datum, tijd}. */
export function herinnerMoment(keuze: Moment, nu: Date): string | null {
    if (keuze === 'geen') return null;
    const vandaag = amsterdamDatum(nu);
    if (keuze === 'vanavond') return amsterdamIso(vandaag, '19:45');
    if (keuze === 'morgenochtend') return amsterdamIso(plusDag(vandaag, 1), '08:00');
    if (!isDatum(keuze.datum)) throw new Error('Die datum bestaat niet.');
    if (!isTijd(keuze.tijd)) throw new Error('Die tijd klopt niet (uu:mm).');
    return amsterdamIso(keuze.datum, keuze.tijd);
}

/** "19:45" vandaag, "morgen 08:00", anders "do 4 dec 19:45"; een ander jaar met jaartal. */
export function wanneerTekst(iso: string | null, nu: Date): string {
    if (!iso) return '—';
    const m = new Date(iso);
    const klok = amsterdamTijd(m);
    const d = amsterdamDatum(m);
    const vandaag = amsterdamDatum(nu);
    if (d === vandaag) return klok;
    if (d === plusDag(vandaag, 1)) return 'morgen ' + klok;
    const opties: Intl.DateTimeFormatOptions = { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' };
    if (d.slice(0, 4) !== vandaag.slice(0, 4)) opties.year = 'numeric';
    return new Intl.DateTimeFormat('nl-NL', opties).format(m).replace(/\./g, '') + ' ' + klok;
}

/** Wat vandaag nog moet: open, met een moment vandaag of eerder (Amsterdam), of zonder moment (achteraan). */
export function vandaagNog<T extends { status: string; herinner_at: string | null }>(notities: T[], vandaag: string): T[] {
    const ms = (n: T) => (n.herinner_at ? new Date(n.herinner_at).getTime() : Infinity);
    return (notities ?? [])
        .filter((n) => n.status === 'open' && (!n.herinner_at || amsterdamDatum(new Date(n.herinner_at)) <= vandaag))
        .sort((a, b) => ms(a) - ms(b));
}
