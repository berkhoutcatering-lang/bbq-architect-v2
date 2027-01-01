// Uitsluitend een lokale in-memory PostgreSQL. Geen URL, opslagmap of sleutels.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const lokaal = (naam) => readFileSync(new URL(naam, import.meta.url), 'utf8');
const [keuzebron, productbron] = process.argv.slice(2);
function definitie(pad, naam) {
    const tekst = readFileSync(pad, 'utf8');
    const begin = 'CREATE OR REPLACE FUNCTION public.' + naam + '(p_org uuid)';
    const tag = 'END $function$';
    const start = tekst.indexOf(begin);
    const einde = tekst.indexOf(tag, start);
    assert.ok(start >= 0 && einde > start && tekst.lastIndexOf(begin) === start, 'Controleer de bron voor ' + naam);
    return tekst.slice(start, einde + tag.length) + ';';
}
const voor = definitie(keuzebron, 'winkel_vrij_artikelen');
const producten = definitie(productbron, 'winkel_vrij_producten');
const migratie = lokaal('../../supabase/migrations/20270101121500_voorraad_grenzen.sql');
const voorstel = 'BEGIN;'+migratie+'ROLLBACK;';
const terug = voorstel.lastIndexOf('ROLLBACK;');
assert.ok(terug > 0 && voorstel.slice(terug).trim() === 'ROLLBACK;');
const id = (n) => '00000000-0000-0000-0000-' + String(n).padStart(12, '0');
const org = id(1);
let teller = 100;
const nieuw = () => id(teller++);
const artikelen = [],
    grondstoffen = [],
    vakken = [],
    opties = [],
    orders = [],
    regels = [],
    inhoud = [];
const verwacht = new Map();

function maak(slug, voorraad, vrij, quotum = null) {
    const aid = nieuw();
    artikelen.push({ id: aid, organization_id: org, slug, voorraad: quotum });
    const pids = voorraad.map((n) => {
        const pid = nieuw();
        grondstoffen.push({ id: pid, organization_id: org, naam: pid, eenheid: 'gram', voorraad: n });
        return pid;
    });
    let volgorde = 0;
    const verwachting = { vrij, pid: null };
    verwacht.set(slug, verwachting);
    return {
        vast(i, hoeveelheid = 1) {
            vakken.push({
                id: nieuw(),
                artikel_id: aid,
                volgorde: volgorde++,
                keuze: 'vast',
                standaard_product_id: pids[i] ?? null,
                hoeveelheid,
                keuzes: 1,
                verschillend: false,
            });
            return this;
        },
        kies(hoeveelheid, keuzes, verschillend, ids = pids.map((_, i) => i)) {
            const sid = nieuw();
            vakken.push({
                id: sid,
                artikel_id: aid,
                volgorde: volgorde++,
                keuze: 'kies',
                hoeveelheid,
                keuzes,
                verschillend,
            });
            for (const i of ids) opties.push({ slot_id: sid, product_id: pids[i], organization_id: org });
            return this;
        },
        beperkt(i) {
            verwachting.pid = pids[i];
            return this;
        },
        reserveer(i, hoeveelheid, status = 'betaald', minuten = 5, klaar = false, opgehaald = false, eenheden = 1) {
            const nr = orders.length + 1;
            orders.push({ id: nr, status, reservering_tot: minuten > 0 ? 'infinity' : '-infinity' });
            regels.push({
                id: nr,
                order_id: nr,
                artikel_id: aid,
                voorraad_eenheden: eenheden,
                klaargezet_at: klaar ? '2000-01-01' : null,
                opgehaald_at: opgehaald ? '2000-01-01' : null,
            });
            inhoud.push({ order_regel_id: nr, product_id: pids[i], hoeveelheid });
            return this;
        },
    };
}

maak('gram tekort', [2499], 0).vast(0, 2500).beperkt(0);
maak('fijn', [0.9996], 0).vast(0).beperkt(0);
maak('dubbel vast', [300], 0).vast(0, 200).vast(0, 200).beperkt(0);
maak('twee producten', [3, 1], 1).vast(0).vast(1).beperkt(1);
maak('gelijke grens', [1, 1], 1).vast(1).vast(0).beperkt(1);
maak('tekortvolgorde', [0, 0], 0).vast(0, 100).vast(1, 100).reserveer(0, 1).reserveer(1, 100.001).beperkt(1);
maak('zonder voorraad', [null], null).vast(0);
maak('zonder vak', [], null);
maak('leeg vak', [], 0).vast(null);
maak('leeg keuzevak', [], 0).kies(1, 1, false);
maak('twee soorten vereist', [200, 0], 0).kies(100, 2, true);
maak('zelfde soort mag', [200, 0], 1).kies(100, 2, false);
maak('ongelijke restjes', [199, 199, 2], 1).kies(100, 2, true);
maak('restjes', [60, 40], 0).kies(100, 1, false);
maak('onbekende optie', [null, 50], null).kies(100, 1, false);
maak('optie tekort', [1250, 1249], 0).kies(1250, 2, false);
maak('negatieve optie', [0, 100], 1).kies(100, 1, false).reserveer(0, 25);
maak('drie smaken', [200, 200, 200], 3).kies(100, 2, true);
maak('hoge precisie', [0.6, 0], 3).kies(0.2, 1, false);
maak('precies', [1250, 1250], 1).kies(1250, 2, true);
maak('tweede ontbreekt', [400], 0).kies(100, 2, true);
maak('te weinig variatie', [300, 100], 1).kies(100, 2, true);
maak('keuze en vast gelijk', [4, 4], 4).vast(0).kies(1, 1, false, [1]).beperkt(0);
maak('gedeeld vast', [1], 0).vast(0).kies(1, 1, false);
maak('gedeeld alternatief', [1, 1], 1).vast(0).kies(1, 1, false).beperkt(0);
maak('twee keer zelfde optie', [3], 1).kies(1, 1, false).kies(1, 1, false);
maak('twee vakken met alternatief', [0, 1, 1], 1).kies(1, 1, false, [0, 1]).kies(1, 1, false, [0, 2]);
maak('gedeelde portie ongelijk', [9], 1).vast(0, 2).kies(3, 2, false);
maak('vaste quotumgrens', [9], 1, 3)
    .vast(0)
    .reserveer(0, 1, 'betaald', 5, true)
    .reserveer(0, 1, 'wacht')
    .reserveer(0, 1, 'wacht', -1)
    .reserveer(0, 1, 'geannuleerd');
maak('reserveringen', [10], 6)
    .vast(0)
    .reserveer(0, 1, 'betaald')
    .reserveer(0, 1, 'wacht')
    .reserveer(0, 1, 'wacht', -1)
    .reserveer(0, 1, 'geannuleerd')
    .reserveer(0, 2, 'bestelling')
    .reserveer(0, 1, 'bestelling', 5, false, true)
    .reserveer(0, 1, 'betaald', 5, true)
    .beperkt(0);
maak('alleen quotum', [null], 5, 5).vast(0);
maak('keuze plus quotum', [1, 1], 0, 1).kies(1, 1, false).reserveer(0, 1, 'betaald');
maak('identieke vakken', [1, 1], 1).kies(1, 1, false, [1, 0]).kies(1, 1, false, [0, 1]);
maak('identieke vakken met variatie', [4, 2, 2], 2).kies(1, 2, true).kies(1, 2, true);
maak('verschillende porties zelfde product', [7], 1).kies(2, 1, false).kies(3, 1, false);
maak('24 keuzes met herhaling', [48], 2).kies(1, 24, false);
maak('24 verschillende opties', Array(24).fill(1), 1).kies(1, 24, true);
maak('precisie keuze', [0.9996], 0).kies(1, 1, false);
maak('verschillende smaken met vaste afname', [3, 1, 1], 1).vast(0).kies(1, 2, true).kies(1, 1, false, [0, 2]);
maak('stapelbaar drie maten', [4, 2, 1], 1).kies(1, 1, false).kies(2, 1, false).kies(4, 1, false);
for (const n of [6, 7]) {
    const a = maak('grens groepen ' + n, [n, ...Array(n).fill(0)], 1);
    for (let i = 1; i <= n; i++) a.kies(1, 1, false, [0, i]);
}
maak('grens kleine driehoek', [48, 0, 72], 20)
    .kies(2, 1, false, [0, 1])
    .kies(3, 1, false, [1, 2])
    .kies(1, 1, false, [0, 2]);
// Langere ringen, ook met de vakken in een andere volgorde.
for (const n of [5, 6]) {
    const a = maak('ring-' + n, Array(n).fill(3), 1);
    for (const i of [1,3,0,4,2,5].filter(x => x < n)) a.kies(i === 0 ? 3 : 2, 1, false, [i,(i+1)%n]);
}
// Bij twee losse ringen bepaalt de tweede de grens.
const dubbel = maak('twee ringen', [4,4,4,0,0,0], 0);
for (const i of [0,3]) dubbel.kies(1,1,false,[i,i+1]).kies(2,1,false,[i+1,i+2]).kies(1,1,false,[i,i+2]);
const gericht = verwacht.size;

// Onafhankelijke verwachting in hele duizendsten, met en zonder gesplitste regels.
let vast = 0;
for (const x of [
    1, 2, 3, 7, 10, 99, 100, 200, 300, 333, 500, 1000, 1234, 10000, 30000, 100000, 150000, 250000, 300000, 500000,
    1000000, 2000000, 2500000, 5000000, 10000000,
])
    for (const n of [1, 2, 3, 4, 5, 10, 16, 20, 32, 50, 100])
        for (const delta of [-1000, -2, -1, 0, 1, 2, 1000])
            for (const splits of [false, true]) {
                if (splits && x < 2) continue;
                const aan = Math.max(0, x * n + delta);
                const a = maak('vast-' + ++vast, [aan / 1000], Math.floor(aan / x)).beperkt(0);
                if (splits) a.vast(0, Math.floor(x / 2) / 1000).vast(0, Math.ceil(x / 2) / 1000);
                else a.vast(0, x / 1000);
            }

// Vul de dozen uitputtend met echte keuzes, zonder de SQL-formule te gebruiken.
function vul(rest, k, uniek, plekken = k, start = 0) {
    if (!plekken) return 1 + vul(rest, k, uniek);
    let beste = 0;
    for (let i = start; i < rest.length; i++)
        if (rest[i] > 0) {
            rest[i]--;
            beste = Math.max(beste, vul(rest, k, uniek, plekken - 1, uniek ? i + 1 : i));
            rest[i]++;
        }
    return beste;
}
let keuzes = 0;
for (let a = 0; a <= 3; a++)
    for (let b = 0; b <= 3; b++)
        for (let c = 0; c <= 3; c++)
            for (let k = 1; k <= 4; k++)
                for (const uniek of [false, true]) {
                    const porties = [a, b, c];
                    maak(
                        'keuze-' + ++keuzes,
                        porties.map((n) => n * 100 + 60),
                        vul(porties, k, uniek),
                    ).kies(100, k, uniek);
                }
// De volgende proef toetst een veiligheidsgrens. Bij verschillende overlappende
// vakken is de gevonden hoeveelheid een ondergrens. Meet ook de gemiste dozen.
function volleDozen(rest, posities, stap = 0) {
    if (stap === posities.length) return 1 + volleDozen(rest, posities);
    let beste = 0;
    for (const [i, n] of posities[stap])
        if (rest[i] >= n) {
            rest[i] -= n;
            beste = Math.max(beste, volleDozen(rest, posities, stap + 1));
            rest[i] += n;
        }
    return beste;
}
const gedeeld = new Map();
for (let a = 0; a <= 3; a++)
    for (let b = 0; b <= 3; b++)
        for (let c = 0; c <= 3; c++)
            for (const patroon of [
                [
                    [1, [0]],
                    [1, [0, 1]],
                ],
                [
                    [1, [0, 1]],
                    [1, [1, 2]],
                ],
                [
                    [1, [0, 1]],
                    [2, [0, 1]],
                ],
                [
                    [1, [0, 1]],
                    [1, [0, 1]],
                ],
                [
                    [1, [0, 1]],
                    [1, [1, 2]],
                    [1, [0, 2]],
                ],
                [
                    [2, [0]],
                    [1, [0, 1]],
                    [1, [1, 2]],
                ],
            ]) {
                const slug = 'overlap-' + gedeeld.size;
                const art = maak(slug, [a, b, c], null);
                const posities = patroon.map(([hoeveelheid, ids]) => {
                    if (ids.length === 1) art.vast(ids[0], hoeveelheid);
                    else art.kies(hoeveelheid, 1, false, ids);
                    return ids.map((i) => [i, hoeveelheid]);
                });
                gedeeld.set(slug, volleDozen([a, b, c], posities));
            }
// Eén vak vraagt twee verschillende smaken, het andere één uit de eerste twee.
for (let a = 0; a <= 3; a++)
    for (let b = 0; b <= 3; b++)
        for (let c = 0; c <= 3; c++) {
            const slug = 'overlap-' + gedeeld.size;
            maak(slug, [a, b, c], null).kies(1, 2, true, [0, 1, 2]).kies(1, 1, false, [0, 1]);
            // De zes keuzes geven vijf verschillende afnames.
            function telDozen(x, y, z) {
                if (Math.min(x, y, z) < 0) return -1;
                return Math.max(
                    0,
                    1 +
                        Math.max(
                            telDozen(x - 2, y - 1, z),
                            telDozen(x - 1, y - 2, z),
                            telDozen(x - 2, y, z - 1),
                            telDozen(x - 1, y - 1, z - 1),
                            telDozen(x, y - 2, z - 1),
                        ),
                );
            }
            gedeeld.set(slug, telDozen(a, b, c));
        }
// Twee vakken met verschillende porties en één gezamenlijke optie.

for (let a = 0; a <= 6; a += 2)
    for (let b = 0; b <= 6; b += 2)
        for (let c = 0; c <= 6; c += 2) {
            const slug = 'tweetal-' + gedeeld.size;
            maak(slug, [a, b, c], null).kies(2, 1, false, [0, 1]).kies(3, 1, false, [1, 2]);
            gedeeld.set(
                slug,
                volleDozen(
                    [a, b, c],
                    [
                        [
                            [0, 2],
                            [1, 2],
                        ],
                        [
                            [1, 3],
                            [2, 3],
                        ],
                    ],
                ),
            );
        }
// Drie overlappende vakken met verschillende porties moeten exact kloppen.
for (let a = 0; a <= 6; a += 2)
    for (let b = 0; b <= 6; b += 2)
        for (let c = 0; c <= 6; c += 2) {
            const slug = 'driehoek-' + gedeeld.size;
            maak(slug, [a, b, c], null).kies(2, 1, false, [0, 1]).kies(3, 1, false, [1, 2]).kies(1, 1, false, [0, 2]);
            gedeeld.set(
                slug,
                volleDozen(
                    [a, b, c],
                    [
                        [
                            [0, 2],
                            [1, 2],
                        ],
                        [
                            [1, 3],
                            [2, 3],
                        ],
                        [
                            [0, 1],
                            [2, 1],
                        ],
                    ],
                ),
            );
        }
// Ook vier verschillende porties die in een kring op elkaar aansluiten.
for (let a = 0; a <= 4; a += 2)
    for (let b = 0; b <= 4; b += 2)
        for (let c = 0; c <= 4; c += 2)
            for (let d = 0; d <= 4; d += 2) {
                const slug = 'vierhoek-' + gedeeld.size;
                maak(slug, [a, b, c, d], null)
                    .kies(2, 1, false, [0, 1])
                    .kies(3, 1, false, [1, 2])
                    .kies(1, 1, false, [2, 3])
                    .kies(2, 1, false, [0, 3]);
                gedeeld.set(
                    slug,
                    volleDozen(
                        [a, b, c, d],
                        [
                            [
                                [0, 2],
                                [1, 2],
                            ],
                            [
                                [1, 3],
                                [2, 3],
                            ],
                            [
                                [2, 1],
                                [3, 1],
                            ],
                            [
                                [0, 2],
                                [3, 2],
                            ],
                        ],
                    ),
                );

            }
const db = new PGlite();
const lees = async (q, args = []) => (await db.query(q, args)).rows;
const meta = async () =>
    (
        await lees(`
    SELECT oid,proowner,proacl::text,proconfig::text,prosecdef,provolatile,prorettype,proargtypes::text
      FROM pg_proc WHERE oid='public.winkel_vrij_artikelen(uuid)'::regprocedure`)
    )[0];
const huidige = async () =>
    (await lees("SELECT pg_get_functiondef('public.winkel_vrij_artikelen(uuid)'::regprocedure) AS fn"))[0].fn;
const tel = async (organisatie = org) => lees('SELECT * FROM public.winkel_vrij_artikelen($1)', [organisatie]);
try {
    await db.exec(lokaal('fixture.sql'));
    await db.exec(producten);
    await db.exec(voor);
    await db.exec(`REVOKE ALL ON FUNCTION public.winkel_vrij_artikelen(uuid) FROM PUBLIC;
                   GRANT EXECUTE ON FUNCTION public.winkel_vrij_artikelen(uuid) TO proef_lezer;`);
    artikelen.push({ id: nieuw(), organization_id: id(2), slug: 'andere organisatie', voorraad: 5 });
    for (const [tabel, rijen] of [
        ['winkel_artikelen', artikelen],
        ['winkel_producten', grondstoffen],
        ['winkel_artikel_slots', vakken],
        ['winkel_slot_opties', opties],
        ['winkel_orders', orders],
        ['winkel_order_regels', regels],
        ['winkel_order_regel_componenten', inhoud],
    ])
        await db.query('INSERT INTO ' + tabel + ' SELECT * FROM jsonb_populate_recordset(NULL::' + tabel + ',$1)', [
            JSON.stringify(rijen),
        ]);
    const origineel = await huidige(),
        rechten = await meta();
    const oud = await tel();
    const afwijkingen = oud.filter((r) => r.slug.startsWith('vast-') && r.vrij !== verwacht.get(r.slug).vrij).length;
    assert.equal(afwijkingen, 616);
    assert.equal(oud.find((r) => r.slug === 'twee soorten vereist').vrij, 1);
    assert.equal(oud.find((r) => r.slug === 'restjes').vrij, 1);
    await db.exec("BEGIN; ALTER FUNCTION public.winkel_vrij_artikelen(uuid) VOLATILE;");
    await assert.rejects(db.exec(migratie), { code: 'P0001' });
    await db.exec("ROLLBACK");
    assert.equal(await huidige(), origineel);
    await db.exec(voorstel.slice(0, terug));
    await db.exec(migratie);
    assert.deepEqual(await meta(), rechten);
    const nieuwResultaat = await tel();
    assert.equal(nieuwResultaat.length, verwacht.size);

    for (const rij of nieuwResultaat) {
        if (gedeeld.has(rij.slug)) {
            const haalbaar = gedeeld.get(rij.slug);
            assert.ok(rij.bijgehouden && rij.vrij !== null && rij.vrij >= 0 && rij.vrij <= haalbaar, rij.slug);
            assert.equal(rij.vrij, haalbaar, rij.slug);

            continue;
        }
        const exp = verwacht.get(rij.slug);
        assert.ok(exp, 'Onverwacht artikel ' + rij.slug);
        assert.deepEqual(
            [rij.vrij, rij.beperkend_product_id, rij.bijgehouden],
            [exp.vrij, exp.pid, exp.vrij !== null],
            rij.slug,
        );
    }
    await db.exec('SAVEPOINT organisatie');
    await assert.rejects(tel(id(2)), { code: '42501' });
    await db.exec('ROLLBACK TO SAVEPOINT organisatie');
    await db.exec(voorstel.slice(terug));
    assert.equal(await huidige(), origineel);
    assert.deepEqual(await meta(), rechten);
    assert.deepEqual(await tel(), oud);
    console.log((await lees('SHOW server_version'))[0]);
    console.log({ gericht, vast, keuzes, oudeAfwijkingenVast: afwijkingen, nieuweAfwijkingenVast: 0 });
    console.log({
        overlapExact: gedeeld.size,
    });
    console.log('Organisatiecontrole, functierechten en terugweg geslaagd.');
} finally {
    await db.close();
}
