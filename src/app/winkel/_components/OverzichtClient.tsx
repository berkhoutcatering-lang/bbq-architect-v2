'use client';

/**
 * Het overzicht van de winkel in blokken, zoals Vandaag en de mail: eerst wat
 * er op je tafel ligt, dan de omzet, daaronder de afdelingen. De afdelingen als rustige lijst met de omzet van de
 * laatste 7 dagen en een pijl tegen de week ervoor. Geen verzonnen getallen:
 * zonder verkoop staat er een streepje, niet € 0 met een pijl.
 */
import Link from 'next/link';
import { ArrowDownRight, ArrowUpRight, Beef, Beer, Cookie, Minus, Nut, Package, Salad, Sandwich, Snowflake, Sparkles, Wine } from 'lucide-react';
import '@/styles/menu-hub.css';
import '@/styles/winkel.css';
import { Werkblad, WerkbladKop, Tafel, Cijfers, Cijfer, Blok } from '@/components/werkblad/Werkblad';
import type { Omzet } from '@/lib/today/vandaagCijfers';
import VoorraadBel from '@/components/voorraad/VoorraadBel';
import { formatEur } from '@/lib/format';
import type { AfdelingTegel, Trend } from '@/lib/winkel/afdelingen';

/** Een icoon per afdeling, op naam (de afdelingen heten zoals Mathijs ze noemde). */
function icoonVan(naam: string): typeof Beer {
    const n = naam.toLowerCase();
    if (n.includes('bier')) return Beer;
    if (n.includes('wijn')) return Wine;
    if (n.includes('noot')) return Nut;
    if (n.includes('kaas') || n.includes('kazen')) return Salad;
    if (n.includes('vlees') || n.includes('slager')) return Beef;
    if (n.includes('beleg') || n.includes('brood')) return Sandwich;
    if (n.includes('koek') || n.includes('cracker') || n.includes('zoet')) return Cookie;
    if (n.includes('vriez') || n.includes('diepvries')) return Snowflake;
    if (n.includes('rub') || n.includes('zout') || n.includes('kruid')) return Sparkles;
    return Package;
}

const euro = (cents: number) => formatEur(cents / 100);

function TrendPijl({ trend }: { trend: Trend }) {
    if (trend === 'op') return <ArrowUpRight size={14} aria-label="meer dan de week ervoor" style={{ color: 'var(--green, #2E9E6B)', verticalAlign: -2, marginLeft: 4 }} />;
    if (trend === 'neer') return <ArrowDownRight size={14} aria-label="minder dan de week ervoor" style={{ color: 'var(--red, #dc2626)', verticalAlign: -2, marginLeft: 4 }} />;
    if (trend === 'gelijk') return <Minus size={14} aria-label="gelijk aan de week ervoor" style={{ color: 'var(--muted)', verticalAlign: -2, marginLeft: 4 }} />;
    return null;
}

export default function OverzichtClient({ webshop, toonbank, tegels, heeftWinkel, plekkenOntbreken, zonderPlek, nietGeteld, zonderCode, nietsGeteld, urgent, thtProducten, pakketOmzet7_cents, heeftVerkoop }: {
    /** Betaalde webshop-bestellingen laatste 30 dagen; null als het laden mislukte. */
    webshop: Omzet | null;
    /** Afgeronde kassabonnen laatste 7 dagen; null als het laden mislukte. */
    toonbank: Omzet | null;
    tegels: AfdelingTegel[];
    heeftWinkel: boolean;
    plekkenOntbreken: boolean;
    zonderPlek: number;
    nietGeteld: number;
    zonderCode: number;
    nietsGeteld: boolean;
    urgent: { over: number; bijna: number };
    thtProducten: { over: number; bijna: number };
    pakketOmzet7_cents: number;
    heeftVerkoop: boolean;
}) {
    const totaal7 = tegels.reduce((s, t) => s + t.omzet7_cents, 0) + pakketOmzet7_cents;
    return (
        <Werkblad>
            <WerkbladKop
                titel="Winkel"
                zin="Hoe de afdelingen lopen en wat er moet gebeuren."
                acties={<VoorraadBel />}
            />

            <Tafel taken={[
                urgent.over > 0 && { titel: `${urgent.over} ${urgent.over === 1 ? 'stuk is' : 'stuks zijn'} over de datum`, sub: 'Eruit halen.', href: '/winkel/leveringen' },
                urgent.bijna > 0 && { titel: `${urgent.bijna} ${urgent.bijna === 1 ? 'stuk gaat' : 'stuks gaan'} binnen twee dagen over de datum`, href: '/winkel/leveringen' },
                thtProducten.over > 0 && { titel: `${thtProducten.over} ${thtProducten.over === 1 ? 'product is' : 'producten zijn'} over de datum`, sub: 'Eruit halen.', href: '/voorraad/winkel?toon=datum' },
                thtProducten.bijna > 0 && { titel: `${thtProducten.bijna} ${thtProducten.bijna === 1 ? 'product gaat' : 'producten gaan'} binnen twee dagen over de datum`, href: '/voorraad/winkel?toon=datum' },
                nietGeteld > 0 && { titel: nietsGeteld ? 'De winkel tellen' : `${nietGeteld} ${nietGeteld === 1 ? 'product' : 'producten'} nog tellen`, href: '/voorraad/winkel/tellen' },
                zonderPlek > 0 && { titel: `${zonderPlek} ${zonderPlek === 1 ? 'product' : 'producten'} een plek geven`, href: '/voorraad/winkel/vloer' },
                zonderCode > 0 && { titel: `${zonderCode} ${zonderCode === 1 ? 'product' : 'producten'} nog een streepjescode geven`, href: '/voorraad/winkel/codes' },
            ]} />
            <Cijfers>
                <Cijfer
                    kop="Toonbank · 7 dagen"
                    waarde={toonbank ? euro(toonbank.cents) : heeftVerkoop ? euro(totaal7) : null}
                    sub={[
                        toonbank ? `${toonbank.aantal} ${toonbank.aantal === 1 ? 'bon' : 'bonnen'}` : heeftVerkoop ? null : 'Nog geen verkoop',
                        pakketOmzet7_cents !== 0 ? `waarvan pakketten ${euro(pakketOmzet7_cents)}` : null,
                    ].filter(Boolean).join(' · ')}
                    href="/verkoop/toonbank"
                />
                <Cijfer
                    kop="Webshop · 30 dagen"
                    waarde={webshop ? euro(webshop.cents) : null}
                    sub={webshop ? `${webshop.aantal} ${webshop.aantal === 1 ? 'bestelling' : 'bestellingen'} betaald` : 'Niet geladen'}
                    href="/verkoop/webshop"
                />
            </Cijfers>

            <div className="vd-raster">
                <Blok kop="Afdelingen · laatste 7 dagen" breed={12}>
                    {plekkenOntbreken ? (
                        <div className="kf-empty"><p>De winkel heeft nog geen afdelingen in de database. Eerst moet de update voor plekken in de winkel draaien (migratie 20261102120000).</p></div>
                    ) : !heeftWinkel || tegels.length === 0 ? (
                        <div className="kf-empty">
                            <p>Nog geen afdelingen. Maak ze aan: Bier, Wijn, Nootjes, Kazen, Vlees en Broodbeleg.</p>
                            <Link href="/voorraad/winkel/vloer" className="btn btn-brand">Afdelingen indelen</Link>
                        </div>
                    ) : (
                        <div className="wk-lijst">
                            <div className="wk-rij wk-rij-kop wk-afdeling">
                                <span>Afdeling</span>
                                <span className="wk-getal wk-alleen-breed" style={{ fontSize: 12 }}>Producten</span>
                                <span className="wk-getal" style={{ fontSize: 12 }}>Laatste 7 dagen</span>
                            </div>
                            {tegels.map((t) => {
                                const Icoon = icoonVan(t.afdeling.naam);
                                const datum = t.over + t.bijna;
                                const verkoop = t.omzet7_cents !== 0 || t.omzetVorige7_cents !== 0;
                                return (
                                    <Link key={t.afdeling.id} href={`/voorraad/winkel?afdeling=${t.afdeling.id}`} className="wk-rij wk-afdeling">
                                        <Icoon size={18} style={{ color: 'var(--muted)' }} />
                                        <span style={{ minWidth: 0 }}>
                                            <span className="wk-naam" style={{ display: 'block' }}>{t.afdeling.naam}</span>
                                            {datum > 0 && <span className="wk-klein" style={{ display: 'block', color: t.over > 0 ? 'var(--red, #dc2626)' : '#D9A520' }}>{t.over > 0 ? `${t.over} over de datum` : `${t.bijna} bijna over de datum`}</span>}
                                        </span>
                                        <span className="wk-getal wk-stil wk-alleen-breed">{t.producten}</span>
                                        <span className={`wk-getal${verkoop ? '' : ' wk-stil'}`} title={verkoop ? `${t.verkocht7} verkocht · week ervoor ${euro(t.omzetVorige7_cents)}` : undefined}>
                                            {verkoop ? <>{euro(t.omzet7_cents)}<TrendPijl trend={t.trend} /></> : '–'}
                                        </span>
                                    </Link>
                                );
                            })}
                        </div>
                    )}
                </Blok>
            </div>
        </Werkblad>
    );
}
