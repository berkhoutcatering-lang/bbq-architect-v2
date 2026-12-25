'use client';

import { useRef, useState } from 'react';
import { Lock } from 'lucide-react';
import { Werkblad, WerkbladKop, Melding } from '@/components/werkblad/Werkblad';
import { useToast } from '@/components/Toast';
import { useOrg } from '@/lib/OrgContext';
import { refreshSettings } from '@/lib/useSupabase';
import { useOnderdelen } from '@/lib/useOnderdelen';
import { MAIL, SOUSCHEF, TOONBANK, VASTE_TABS, VOORDEUR, navSections, toonbankTegel } from '@/lib/navigation';
import { zetVerborgenOnderdelen } from './actions';
import './onderdelen.css';

/**
 * /instellingen/onderdelen — zet onderdelen die je bedrijf niet gebruikt uit.
 *
 * Zoals apps in Odoo: een foodtruck heeft geen Webshop of Boekhouder nodig.
 * Uitzetten verbergt het onderdeel uit het tegelscherm, de werkruimtebalk, de
 * onderbalk en het zoekvenster. Er wordt niets verwijderd: gegevens blijven
 * staan, een directe link blijft werken, en weer aanzetten zet alles terug.
 *
 * Elke schakelaar slaat meteen op. Alleen de rol Admin kan schakelen.
 */
export default function OnderdelenPagina() {
    const { orgId, isAdmin } = useOrg();
    const { verborgen: opgeslagen, opties, loading } = useOnderdelen();
    const showToast = useToast();
    /* Lokale stand, zodat een tik meteen zichtbaar is; null = volg de
       opgeslagen stand. */
    const [lokaal, setLokaal] = useState<string[] | null>(null);
    const [bezig, setBezig] = useState(false);
    const volgnummer = useRef(0);
    const verborgen = lokaal ?? opgeslagen;

    async function bewaar(nieuw: string[]) {
        if (!orgId) return;
        setLokaal(nieuw);
        setBezig(true);
        const mijn = ++volgnummer.current;
        const uitkomst = await zetVerborgenOnderdelen({ orgId, verborgen: nieuw });
        /* Snel achter elkaar schakelen: alleen de laatste telt. */
        if (mijn !== volgnummer.current) return;
        setBezig(false);
        if ('error' in uitkomst) {
            setLokaal(null);
            showToast('Niet opgeslagen: ' + uitkomst.error, 'error');
            return;
        }
        await refreshSettings(orgId);
        setLokaal(null);
    }

    function wissel(sleutel: string) {
        const nu = verborgen.includes(sleutel);
        void bewaar(nu ? verborgen.filter(function (k) { return k !== sleutel; }) : verborgen.concat([sleutel]));
    }

    const werkruimtes = navSections;
    /* Tellen wat de gebruiker merkt: uitgezette onderdelen, en losse
       tabbladen die uit staan binnen een onderdeel dat nog aan is. */
    const onderdelenUit = werkruimtes.filter(function (s) { return !s.vast && verborgen.includes(s.slug); });
    const toonbankAan = !verborgen.includes(TOONBANK.slug);
    const mailAan = !verborgen.includes(MAIL.href);
    const voordeurAan = !verborgen.includes(VOORDEUR.sleutel);
    const souschefAan = !verborgen.includes(SOUSCHEF.href);
    /* Zonder adres verschijnt de tegel nergens, ook als hij aan staat. */
    const toonbankAdres = toonbankTegel({ verborgen: [], isPlatformAdmin: false })?.href ?? null;
    const tabsUit = werkruimtes
        .filter(function (s) { return !onderdelenUit.includes(s); })
        .flatMap(function (s) { return s.children; })
        .filter(function (c) { return verborgen.includes(c.href); }).length;
    const delen: string[] = [];
    const aantalUit = onderdelenUit.length + (toonbankAan ? 0 : 1) + (mailAan ? 0 : 1);
    if (aantalUit > 0) delen.push(aantalUit + (aantalUit === 1 ? ' onderdeel' : ' onderdelen'));
    if (tabsUit > 0) delen.push(tabsUit + (tabsUit === 1 ? ' tabblad' : ' tabbladen'));
    const stand = delen.length > 0 ? delen.join(' en ') + ' uit' : 'Alles staat aan';

    return (
        <Werkblad maat="smal">
            <WerkbladKop
                terug={{ label: 'Instellingen', href: '/instellingen' }}
                titel="Onderdelen"
                zin={<span aria-live="polite">{bezig ? 'Opslaan…' : stand}</span>}
                uitleg={{
                    intro: 'Zet uit wat je bedrijf niet gebruikt.',
                    punten: [
                        { lead: 'Uit', text: 'betekent weg uit het tegelscherm, de balk en het zoekvenster.' },
                        { lead: 'Er gaat niets verloren.', text: 'Aanzetten zet alles terug.' },
                        { lead: 'Elke schakelaar', text: 'slaat meteen op.' },
                    ],
                }}
            />

            {!isAdmin && (
                <Melding icoon={<Lock size={16} />}>
                    Alleen een beheerder (rol Admin) kan onderdelen aan- of uitzetten. Je ziet hier hoe het nu staat.
                </Melding>
            )}

            {loading ? (
                <div className="od-laden">Laden…</div>
            ) : (
                <div className="od-lijst">
                    {!verborgen.includes('/kantoor') && (
                        <section className={'od-kaart' + (voordeurAan ? '' : ' od-kaart--uit')} style={{ ['--wr-kleur' as string]: 'var(--afdeling, ' + VOORDEUR.kleur + ')' }}>
                            <div className="od-kop">
                                <span className="od-icoon" aria-hidden="true">{VOORDEUR.icon}</span>
                                <div className="od-tekst">
                                    <h2 className="od-naam">{VOORDEUR.title}</h2>
                                    <p className="od-uitleg">{VOORDEUR.description}</p>
                                </div>
                                <Schakelaar
                                    aan={voordeurAan}
                                    label={VOORDEUR.title}
                                    uitgeschakeld={!isAdmin}
                                    onWissel={function () { wissel(VOORDEUR.sleutel); }}
                                />
                            </div>
                        </section>
                    )}
                    {werkruimtes.map(function (s) {
                        const hubAan = s.vast || !verborgen.includes(s.slug);
                        const tabs = s.children.filter(function (c) { return !c.adminOnly || opties.isPlatformAdmin; });
                        return (
                            <section key={s.slug} className={'od-kaart' + (hubAan ? '' : ' od-kaart--uit')} style={{ ['--wr-kleur' as string]: 'var(--afdeling, ' + s.kleur + ')' }}>
                                <div className="od-kop">
                                    <span className="od-icoon" aria-hidden="true">{s.icon}</span>
                                    <div className="od-tekst">
                                        <h2 className="od-naam">{s.title}</h2>
                                        <p className="od-uitleg">{s.description}</p>
                                    </div>
                                    {s.vast ? (
                                        <span className="od-vast" title="Moet altijd bereikbaar blijven"><Lock size={14} /> Altijd aan</span>
                                    ) : (
                                        <Schakelaar
                                            aan={hubAan}
                                            label={s.title}
                                            uitgeschakeld={!isAdmin}
                                            onWissel={function () { wissel(s.slug); }}
                                        />
                                    )}
                                </div>
                                <ul className="od-tabs">
                                    {tabs.map(function (c) {
                                        const vast = VASTE_TABS.has(c.href) || !!c.adminOnly;
                                        const aan = vast || !verborgen.includes(c.href);
                                        return (
                                            <li key={c.href} className="od-tab">
                                                <span className="od-tab-icoon" aria-hidden="true">{c.icon}</span>
                                                <span className="od-tab-naam">{c.label}</span>
                                                {vast ? (
                                                    <span className="od-vast"><Lock size={12} /> Vast</span>
                                                ) : (
                                                    <Schakelaar
                                                        klein
                                                        aan={aan && hubAan}
                                                        label={s.title + ' — ' + c.label}
                                                        uitgeschakeld={!isAdmin || !hubAan}
                                                        onWissel={function () { wissel(c.href); }}
                                                    />
                                                )}
                                            </li>
                                        );
                                    })}
                                </ul>
                            </section>
                        );
                    })}
                    <section className={'od-kaart' + (souschefAan ? '' : ' od-kaart--uit')} style={{ ['--wr-kleur' as string]: 'var(--afdeling, ' + SOUSCHEF.kleur + ')' }}>
                        <div className="od-kop">
                            <span className="od-icoon" aria-hidden="true">{SOUSCHEF.icon}</span>
                            <div className="od-tekst">
                                <h2 className="od-naam">{SOUSCHEF.title}</h2>
                                <p className="od-uitleg">{SOUSCHEF.description}</p>
                            </div>
                            <Schakelaar
                                aan={souschefAan}
                                label={SOUSCHEF.title}
                                uitgeschakeld={!isAdmin}
                                onWissel={function () { wissel(SOUSCHEF.href); }}
                            />
                        </div>
                    </section>
                    <section className={'od-kaart' + (mailAan ? '' : ' od-kaart--uit')} style={{ ['--wr-kleur' as string]: 'var(--afdeling, ' + MAIL.kleur + ')' }}>
                        <div className="od-kop">
                            <span className="od-icoon" aria-hidden="true">{MAIL.icon}</span>
                            <div className="od-tekst">
                                <h2 className="od-naam">{MAIL.title}</h2>
                                <p className="od-uitleg">{MAIL.description}</p>
                            </div>
                            <Schakelaar
                                aan={mailAan}
                                label={MAIL.title}
                                uitgeschakeld={!isAdmin}
                                onWissel={function () { wissel(MAIL.href); }}
                            />
                        </div>
                    </section>
                    <section className={'od-kaart' + (toonbankAan ? '' : ' od-kaart--uit')} style={{ ['--wr-kleur' as string]: 'var(--afdeling, ' + TOONBANK.kleur + ')' }}>
                        <div className="od-kop">
                            <span className="od-icoon" aria-hidden="true">{TOONBANK.icon}</span>
                            <div className="od-tekst">
                                <h2 className="od-naam">{TOONBANK.title}</h2>
                                <p className="od-uitleg">
                                    {toonbankAdres
                                        ? TOONBANK.description
                                        : 'De tegel verschijnt zodra het adres van de kassa is ingesteld.'}
                                </p>
                            </div>
                            <Schakelaar
                                aan={toonbankAan}
                                label={TOONBANK.title}
                                uitgeschakeld={!isAdmin}
                                onWissel={function () { wissel(TOONBANK.slug); }}
                            />
                        </div>
                    </section>
                </div>
            )}
        </Werkblad>
    );
}

function Schakelaar({ aan, label, uitgeschakeld, klein, onWissel }: {
    aan: boolean;
    label: string;
    uitgeschakeld?: boolean;
    klein?: boolean;
    onWissel: () => void;
}) {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={aan}
            aria-label={label + (aan ? ' staat aan' : ' staat uit')}
            disabled={uitgeschakeld}
            onClick={onWissel}
            className={'od-schakelaar' + (aan ? ' od-schakelaar--aan' : '') + (klein ? ' od-schakelaar--klein' : '')}
        >
            <span className="od-schakelaar-knop" />
        </button>
    );
}
