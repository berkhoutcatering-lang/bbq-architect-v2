'use client';

// Lade rechts voor een nieuwe mail. Versturen gaat via Gmail, alleen na een klik op Versturen.
import { useEffect, useRef, useState } from 'react';
import { Send, X } from 'lucide-react';
import Button from '@/components/Button';
import type { NaMail } from '@/lib/kantoor/bestellen/klaarzetten';
import { useToast } from '@/components/Toast';
import { WEET_NIET } from '@/lib/mail/tekst';
import type { MailActies } from './mailActies';

/** Een bericht dat het kantoor heeft klaargezet; Mathijs leest het na en verstuurt zelf. */
export interface Klaargezet { aan: string; naam: string | null; onderwerp: string; tekst: string; /** De bestelling waarbij naar allergieën gevraagd wordt. */ allergieOrder?: number; /** De aanvraag die hiermee beantwoord wordt. */ aanvraagLead?: number; /** De klaargezette bestelling bij een leverancier, en welke versie hiervan in de tekst staat. */ inkoopOrder?: { id: string; versie: string } }
/** Wat er echt de deur uit ging: hij mag het adres en de tekst nog veranderen. */
export interface Verstuurd { aan: string; tekst: string; /** Was het een bestelling: wat er daarna mee gebeurde. */ bestelling?: NaMail }

interface Props { klaargezet?: Klaargezet | null; acties: Pick<MailActies, 'nieuweMail' | 'zoekOntvangers'>; adressen: { adres: string; naam: string | null }[]; vanAdres: string; sluit: (verstuurd: Verstuurd | null) => void }

export default function NieuweMailLade({ klaargezet, acties, adressen, vanAdres: beginVan, sluit }: Props) {
    const toast = useToast();
    const [aan, setAan] = useState(klaargezet?.aan ?? '');
    const [klant, setKlant] = useState<{ id: number; naam: string } | null>(null);
    const [tips, setTips] = useState<{ id: number; naam: string; email: string }[]>([]);
    const [onderwerp, setOnderwerp] = useState(klaargezet?.onderwerp ?? '');
    const [tekst, setTekst] = useState(klaargezet?.tekst ?? '');
    const [van, setVan] = useState(beginVan);
    const [bezig, setBezig] = useState(false);
    const [fout, setFout] = useState<string | null>(null);
    /* Misschien is hij al weg: eerst zelf kijken, daarna kan het alsnog. */
    const [toch, setToch] = useState(false);
    const eerste = useRef<HTMLInputElement>(null);
    const laatsteZoek = useRef(0);
    /* Mislukt het versturen, dan geeft de server een nieuwe versie om het nog eens te proberen. */
    const bestelling = useRef(klaargezet?.inkoopOrder ?? null);

    useEffect(() => { eerste.current?.focus(); }, []);
    useEffect(() => {
        const toets = (e: KeyboardEvent) => { if (e.key === 'Escape' && !bezig) sluit(null); };
        window.addEventListener('keydown', toets);
        return () => window.removeEventListener('keydown', toets);
    }, [sluit, bezig]);

    /* Typt hij een naam, dan zoeken we in zijn klanten. Een los e-mailadres mag ook. */
    useEffect(() => {
        const q = aan.trim();
        if (klant || q.length < 2 || q.includes('@')) return;
        const beurt = ++laatsteZoek.current;
        const t = setTimeout(() => { void acties.zoekOntvangers(q).then((r) => { if (beurt === laatsteZoek.current) setTips(r); }); }, 250);
        return () => clearTimeout(t);
    }, [acties, aan, klant]);

    const stuur = async () => {
        if (bezig) return;
        setFout(null); setBezig(true);
        const r = await acties.nieuweMail({ aan: aan.trim(), aanNaam: klant?.naam ?? (klaargezet && aan.trim() === klaargezet.aan ? klaargezet.naam : null), onderwerp, tekst, vanAdres: van, klantId: klant?.id ?? null, bestelling: bestelling.current && { ...bestelling.current, toch } })
            /* De verbinding met de app viel weg terwijl hij bezig was. */
            .catch(() => ({ ok: false as const, fout: WEET_NIET, misschienWeg: true as const }));
        setBezig(false);
        if (r.ok === false) {
            if (bestelling.current && 'versie' in r && r.versie) bestelling.current = { ...bestelling.current, versie: r.versie };
            setToch(!!r.misschienWeg); setFout(r.fout); return;
        }
        toast(`Verstuurd aan ${klant?.naam ?? aan.trim()}`, 'success');
        sluit({ aan: aan.trim(), tekst, bestelling: r.bestelling });
    };

    const zoekt = !klant && aan.trim().length >= 2 && !aan.includes('@');
    const zichtbaar = zoekt ? tips : [];
    const klaar = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(aan.trim()) && !!onderwerp.trim() && !!tekst.trim();

    return (
        <>
            <div className="m-scrim" onClick={() => { if (!bezig) sluit(null); }} aria-hidden />
            <aside className="m-lade" role="dialog" aria-modal="true" aria-label="Nieuwe mail">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <h2 style={{ margin: 0, fontSize: 20, fontWeight: 650, flex: 1 }}>Nieuwe mail</h2>
                    <Button variant="ghost" size="sm" icon={<X size={16} />} onClick={() => sluit(null)} disabled={bezig} aria-label="Sluiten" />
                </div>

                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, position: 'relative' }}>
                    <span className="m-kop">Aan</span>
                    <input ref={eerste} className="m-veld" value={aan} onChange={(e) => { setAan(e.target.value); setKlant(null); }} placeholder="Naam van een klant of een e-mailadres" autoComplete="off" />
                    {klant && <span className="m-zacht" style={{ fontSize: 13 }}>Klant: {klant.naam}</span>}
                    {zichtbaar.length > 0 && (
                        <div className="m-tips" role="listbox" aria-label="Klanten">
                            {zichtbaar.map((k) => (
                                <button type="button" key={k.id} role="option" aria-selected={false} className="m-tip" onClick={() => { setAan(k.email); setKlant({ id: k.id, naam: k.naam }); setTips([]); }}>
                                    <strong>{k.naam}</strong><span className="m-zacht">{k.email}</span>
                                </button>
                            ))}
                        </div>
                    )}
                </label>

                <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <span className="m-kop">Onderwerp</span>
                    <input className="m-veld" value={onderwerp} onChange={(e) => setOnderwerp(e.target.value)} maxLength={300} />
                </label>

                <label style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 1 }}>
                    <span className="m-kop">Bericht</span>
                    <textarea className="m-veld" style={{ flex: 1, minHeight: 260 }} value={tekst} onChange={(e) => setTekst(e.target.value)} />
                </label>

                {fout && <div className="m-fout" role="alert">{fout}</div>}

                <div className="m-regel">
                    <label className="m-zacht" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13 }}>Van
                        <select className="m-veld" style={{ width: 'auto', padding: '6px 8px' }} value={van} onChange={(e) => setVan(e.target.value)} aria-label="Versturen vanaf">
                            {adressen.map((a) => <option key={a.adres} value={a.adres}>{a.adres}</option>)}
                        </select>
                    </label>
                    <span style={{ marginLeft: 'auto' }} />
                    <Button icon={<Send size={16} />} loading={bezig} onClick={() => void stuur()} disabled={!klaar}>{toch ? 'Toch nog eens versturen' : 'Versturen'}</Button>
                </div>
            </aside>
        </>
    );
}
