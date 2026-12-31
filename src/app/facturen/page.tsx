/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';
import { useState, useEffect, useRef } from 'react';
import { useSupabase } from '@/lib/useSupabase';
import { useSettings } from '@/lib/useSupabase';
import { useToast } from '@/components/Toast';
import { useConfirm } from '@/components/ConfirmDialog';
import { fmt, fmtNl, calcLineTotals, today, addDays, genNummer, nextNummer } from '@/lib/utils';
import { supabase } from '@/lib/supabase';
import { generatePDF } from '@/lib/pdfGenerator';
import { buildBrandingConfig } from '@/lib/branding';
import { useOrg } from '@/lib/OrgContext';
import { downloadUBL, generateAndValidateUBL } from '@/lib/ublExport';
import { resolveBtwPct } from '@/lib/btw-rules';
import { facturenToCsv, downloadCsv } from '@/lib/csvExport';
import { mailFactuur, mailBetaalherinnering } from '@/lib/emailHelper';
import { useFormValidation } from '@/hooks/useFormValidation';
import { useFormAutosave } from '@/hooks/useFormAutosave';
import FieldError from '@/components/FieldError';
import Button from '@/components/Button';
import { LoadingState } from '@/components/LoadingState';
import { Werkblad, WerkbladKop, Tafel, Cijfers, Cijfer, Werkbalk, FilterChips, Lijst, Rij, Label, Leeg, type LabelToon, type MeerItem } from '@/components/werkblad/Werkblad';
import FollowUpPrompt, { type FollowUpAction } from '@/components/FollowUpPrompt';
import StickyActionBar from '@/components/StickyActionBar';
import RelatedEntityPills from '@/components/RelatedEntityPills';
import type { Factuur } from '@/types';
import { FACTUUR_KEUZES } from '@/lib/factuurStatus';
import { useBasis } from '@/hooks/useBasis';
import { upsertFactuur, deleteFactuur as deleteFactuurAction, markFactuurStatus } from './actions';
import { Bell, Code, CreditCard, FileSpreadsheet, FileText, Link2, Mail, Plus, Receipt, Save, Search, Trash2 } from 'lucide-react';

const STATUS_TOON: Record<string, LabelToon> = { concept: 'info', verzonden: 'let', betaald: 'goed', vervallen: 'fout' };

const kopie = (f: Factuur): Record<string, any> => JSON.parse(JSON.stringify(f));

function hoofdletter(s: string) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }

/* Het bedrag zoals de lijst het altijd al toonde: aantal × prijs, zonder btw. */
function regelTotaal(f: Factuur) {
    let total = 0;
    (f.items || []).forEach(function (item: any) { total += (item.qty || 0) * (item.prijs || 0); });
    return total;
}

export default function Facturen() {
    /* Mutaties lopen via Server Actions (`./actions.ts`) zodat Zod-validatie,
       re-auth en de inventory-cascade (bij status verzonden/betaald) server-
       side gegarandeerd zijn. `refetch` halen we uit useSupabase voor live
       refresh na een action. */
    const { data: facturen, loading, refetch } = useSupabase<Factuur>('facturen', []);
    const { settings } = useSettings();
    const { orgId } = useOrg();
    const showToast = useToast();
    const showConfirm = useConfirm();
    const [editing, setEditing] = useState<string | number | null>(null);
    const [form, setForm] = useState<Record<string, any> | null>(null);
    /* Server Action validation-errors per veld — vervangt concat-in-toast. */
    const [serverFieldErrors, setServerFieldErrors] = useState<Record<string, string[]>>({});
    const [filterStatus, setFilterStatus] = useState<string>('alle');
    const [searchQuery, setSearchQuery] = useState('');
    const [followUpActions, setFollowUpActions] = useState<FollowUpAction[] | null>(null);
    const [followUpTitle, setFollowUpTitle] = useState('');
    const { errors, validateAll, clearError, fieldProps } = useFormValidation({
        client_naam: [{ required: 'Vul een klantnaam in' }],
    });

    /* Form-autosave alleen bij "nieuwe factuur". Existing facturen
       komen al uit de DB. Voorkomt dat een halve-getikte regel in
       localStorage blijft hangen wanneer Sam per ongeluk wegnavigeert. */
    const { loadDraft, clearDraft } = useFormAutosave(
        'bbq_facturen_new_draft',
        form,
        {
            enabled: editing === 'new',
            onRestore: (saved) => {
                if (saved && typeof saved === 'object') {
                    setForm(saved as Record<string, any>);
                }
            },
        },
    );

    const basis = useBasis(editing, facturen, form, kopie, setForm);

    /* ?focus=<id> deep-link — opent de factuur-edit zodra de data geladen is.
       Voedt de ecosysteem-pills vanuit offerte/event/klant ("→ Factuur F2026-X").
       window.location.search i.p.v. useSearchParams om geen Suspense-boundary
       te vereisen op deze client-pagina. Eénmalig via hasFocused-ref. */
    const hasFocused = useRef(false);
    useEffect(() => {
        if (hasFocused.current || loading || facturen.length === 0) return;
        const focus = new URLSearchParams(window.location.search).get('focus');
        if (!focus) return;
        const match = facturen.find((f) => String(f.id) === focus);
        if (match) {
            hasFocused.current = true;
            setEditing(match.id);
            setForm(JSON.parse(JSON.stringify(match)));
        }
    }, [loading, facturen]);

    function newFactuur() {
        const nummer = nextNummer((settings && settings.factuur_prefix) || 'F2026-', facturen.map((f: any) => f.nummer));
        const betaaltermijn = (settings && settings.betaaltermijn) || 14;
        setEditing('new');
        setForm({ nummer: nummer, status: 'concept', client_naam: '', client_adres: '', datum: today(), vervaldatum: addDays(today(), betaaltermijn), items: [{ desc: '', qty: 1, prijs: 0, btw: settings?.default_btw ?? 21 }] });
        /* Herstel concept als die binnen TTL terug te halen is — overschrijft
           de zojuist gezette defaults binnen 1 render. */
        loadDraft();
    }

    function editFactuur(f: Factuur) { setEditing(f.id); setForm(JSON.parse(JSON.stringify(f))); }

    function setField(key: string, val: any) {
        setForm(Object.assign({}, form, { [key]: val }));
        if (serverFieldErrors[key]) {
            setServerFieldErrors(function (prev) {
                const next = { ...prev };
                delete next[key];
                return next;
            });
        }
    }

    async function saveFactuur() {
        if (!validateAll({ client_naam: form!.client_naam })) return;
        setServerFieldErrors({});
        const isNew = editing === 'new';
        const payload = isNew
            ? form!
            : (() => {
                /* eslint-disable-next-line @typescript-eslint/no-unused-vars */
                const { id: _id, created_at: _ca, ...rest } = form!;
                return { id: editing as number, ...rest };
            })();
        const result = await upsertFactuur(payload, isNew ? null : basis.current as unknown as Record<string, unknown> | null);
        if (result.error) {
            if (result.fields && Object.keys(result.fields).length > 0) {
                setServerFieldErrors(result.fields);
                showToast('Controleer de gemarkeerde velden', 'error');
            } else {
                showToast((isNew ? 'Aanmaken' : 'Opslaan') + ' mislukt: ' + result.error, 'error');
            }
            return;
        }

        /* Bij status-overgang naar verzonden/betaald: zet de status server-side via
           markFactuurStatus (Zod + re-auth). Verbruik wordt NIET meer hier geboekt —
           dat hoort bij het event (service-mise + afronden), niet bij factureren. */
        if (result.data?.statusChanged && result.data.id && (form!.status === 'verzonden' || form!.status === 'betaald')) {
            await markFactuurStatus({ id: result.data.id, new_status: form!.status });
        }

        await refetch();
        const anderNummer = isNew && result.data?.nummer && result.data.nummer !== form!.nummer ? result.data.nummer : null;
        showToast(anderNummer ? `Nummer ${form!.nummer} bestond al. De factuur heet nu ${anderNummer}.` : isNew ? 'Factuur aangemaakt' : 'Factuur bijgewerkt', 'success');
        if (isNew) {
            setFollowUpTitle('Factuur aangemaakt!');
            setFollowUpActions([
                { icon: '📧', label: 'Factuur versturen per email', onClick: function () { /* trigger email */ } },
                { icon: '📄', label: 'PDF downloaden', onClick: function () { /* trigger PDF */ } },
                { icon: '📊', label: 'Analytics bekijken', href: '/financien' },
            ]);
            /* Concept verbruikt — wis localStorage. */
            clearDraft();
        }
        setEditing(null);
        setForm(null);
    }

    function deleteFactuur() {
        showConfirm('Weet je zeker dat je deze factuur wilt verwijderen?', async function () {
            const result = await deleteFactuurAction(editing as number);
            if (result.error) {
                showToast('Verwijderen mislukt: ' + result.error, 'error');
                return;
            }
            await refetch();
            showToast('Factuur verwijderd', 'success');
            setEditing(null);
            setForm(null);
        });
    }

    function addItem() { setField('items', (form!.items || []).concat([{ desc: '', qty: 1, prijs: 0, btw: settings?.default_btw ?? 21 }])); }
    function updateItem(idx: number, key: string, val: any) {
        const items = form!.items.map(function (item: any, i: number) { return i === idx ? Object.assign({}, item, { [key]: val }) : item; });
        setField('items', items);
    }
    function removeItem(idx: number) { setField('items', form!.items.filter(function (_: any, i: number) { return i !== idx; })); }

    function downloadFactuur() {
        const totals = calcLineTotals(form!.items);
        const branding = buildBrandingConfig(settings);
        generatePDF({ type: 'factuur', form: form, settings: settings, totals: totals, branding: branding, orgId: orgId || undefined });
    }

    async function maakIdealLink() {
        if (!form!.id) return;
        try {
            const res = await fetch('/api/payments/mollie', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ factuurId: form!.id, method: 'ideal' }),
            });
            const data = await res.json();
            if (!res.ok) {
                if (res.status === 501) {
                    showToast('Mollie niet geconfigureerd — voeg MOLLIE_API_KEY toe in .env', 'error');
                } else {
                    showToast(data.error || 'Mollie-fout', 'error');
                }
                return;
            }
            if (data.checkoutUrl) {
                try { await navigator.clipboard.writeText(data.checkoutUrl); } catch { /* ignore */ }
                showToast(`iDEAL-link gekopieerd: ${data.bedrag}`, 'success');
                window.open(data.checkoutUrl, '_blank');
            }
        } catch (e: any) {
            showToast('Mollie-fout: ' + e.message, 'error');
        }
    }

    async function syncMoneybird() {
        if (!form!.id) return;
        try {
            const res = await fetch('/api/accounting/moneybird', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ factuurId: form!.id, action: 'created' }),
            });
            const data = await res.json();
            if (!res.ok) {
                if (res.status === 501) {
                    showToast('Moneybird niet geconfigureerd — voeg MONEYBIRD_TOKEN toe in .env', 'error');
                } else {
                    showToast(data.error || 'Moneybird-fout', 'error');
                }
                return;
            }
            showToast(data.message || 'Gesynct naar Moneybird', 'success');
        } catch (e: any) {
            showToast('Moneybird-fout: ' + e.message, 'error');
        }
    }

    function downloadUblFactuur() {
        const options = { leverancier: { naam: settings?.bedrijfsnaam || 'Hop & Bites', kvk: settings?.kvk || '', btw_nummer: settings?.btw || '', adres: settings?.adres || '', iban: settings?.iban || '' } };
        // Pre-launch P1: Peppol BIS 3.0 compliance-check vóór download.
        // Hard errors blokkeren download; warnings worden gelogd maar download gaat door.
        const { validation } = generateAndValidateUBL(form as unknown as Factuur, options);
        if (!validation.valid) {
            console.error('[UBL] validatie faalt:', validation.errors);
            showToast(`UBL niet Peppol-conform: ${validation.errors[0]}${validation.errors.length > 1 ? ` (+${validation.errors.length - 1} meer)` : ''}`, 'error');
            return;
        }
        if (validation.warnings.length > 0) {
            console.warn('[UBL] BIS 3.0 warnings:', validation.warnings);
        }
        downloadUBL(form as unknown as Factuur, options);
        showToast(`UBL 2.0 XML gedownload${validation.warnings.length > 0 ? ` (${validation.warnings.length} warning${validation.warnings.length === 1 ? '' : 's'} in console)` : ''}`);
    }

    function sluitFactuur() { setEditing(null); setForm(null); }

    if (loading) return <LoadingState label="Facturen laden" />;

    if (editing !== null && form) {
        const totals = calcLineTotals(form.items);
        const bestaand = editing !== 'new';
        const teLaat = form.status === 'verzonden' && form.vervaldatum && form.vervaldatum < today();
        /* Alles wat je niet bij elke factuur doet, onder de drie puntjes. */
        const meer: MeerItem[] = [
            { label: 'Mailen naar de klant', icon: <Mail size={15} />, onClick: function () { mailFactuur(form, settings?.bedrijfsnaam || 'Hop & Bites'); } },
        ];
        if (teLaat) meer.push({ label: 'Betaalherinnering sturen', icon: <Bell size={15} />, onClick: function () { mailBetaalherinnering(form, settings?.bedrijfsnaam || 'Hop & Bites'); } });
        if (bestaand && form.status !== 'betaald' && form.status !== 'geannuleerd') meer.push({ label: 'iDEAL-betaallink maken', icon: <CreditCard size={15} />, onClick: maakIdealLink });
        if (bestaand) meer.push({ label: 'Naar Moneybird sturen', icon: <Link2 size={15} />, onClick: syncMoneybird });
        meer.push({ label: 'E-factuur downloaden (UBL)', icon: <Code size={15} />, onClick: downloadUblFactuur });
        if (bestaand) meer.push({ label: 'Factuur verwijderen', icon: <Trash2 size={15} />, onClick: deleteFactuur, gevaarlijk: true });
        return (
            <Werkblad>
            <WerkbladKop
                terug={{ label: 'Facturen', onClick: sluitFactuur }}
                titel={bestaand ? (form.nummer || 'Factuur') : 'Nieuwe factuur'}
                zin={bestaand ? [form.client_naam || 'Geen klant', fmt(totals.totaal) + ' incl. btw', teLaat ? 'te laat sinds ' + fmtNl(form.vervaldatum) : ''].filter(Boolean).join(' · ') : undefined}
                actie={<Button icon={<Save size={14} />} onClick={saveFactuur}>Opslaan</Button>}
                acties={<Button variant="ghost" icon={<FileText size={14} />} onClick={downloadFactuur}>PDF</Button>}
                meer={meer}
            />
            <div className="panel">
                <div className="panel-body">
                    {/* Ecosysteem-verbindingen: klikbaar naar gekoppelde offerte/event/klant */}
                    {editing !== 'new' && form.id && (
                        <div style={{ marginBottom: 16 }}>
                            <RelatedEntityPills kind="factuur" id={form.id} clientNaam={form.client_naam} orgId={orgId} />
                        </div>
                    )}
                    <div className="form-grid">
                        <div className="field" data-required><label>Factuurnummer</label><input value={form.nummer} onChange={function (e: React.ChangeEvent<HTMLInputElement>) { setField('nummer', e.target.value); }} style={serverFieldErrors.nummer ? { borderColor: 'var(--red)' } : undefined} /><FieldError name="nummer" fields={serverFieldErrors} /></div>
                        <div className="field"><label>Status</label>
                            <select value={form.status} onChange={function (e: React.ChangeEvent<HTMLSelectElement>) { setField('status', e.target.value); }}>
                                {FACTUUR_KEUZES.map(function (s) { return <option key={s} value={s}>{hoofdletter(s)}</option>; })}
                            </select>
                        </div>
                        <div className="field" data-required><label>Klantnaam</label><input name="client_naam" value={form.client_naam} onChange={function (e: React.ChangeEvent<HTMLInputElement>) { clearError('client_naam'); setField('client_naam', e.target.value); }} {...fieldProps('client_naam', form.client_naam)} style={(errors.client_naam || serverFieldErrors.client_naam) ? { borderColor: 'var(--red)' } : undefined} /><FieldError message={errors.client_naam} name="client_naam" fields={serverFieldErrors} fieldName="client_naam" /></div>
                        <div className="field"><label>Klantadres</label><input value={form.client_adres} onChange={function (e: React.ChangeEvent<HTMLInputElement>) { setField('client_adres', e.target.value); }} /><FieldError name="client_adres" fields={serverFieldErrors} /></div>
                        <div className="field"><label>Datum</label><input type="date" value={form.datum} onChange={function (e: React.ChangeEvent<HTMLInputElement>) { setField('datum', e.target.value); }} /><FieldError name="datum" fields={serverFieldErrors} /></div>
                        <div className="field"><label>Vervaldatum</label><input type="date" value={form.vervaldatum} onChange={function (e: React.ChangeEvent<HTMLInputElement>) { setField('vervaldatum', e.target.value); }} /><FieldError name="vervaldatum" fields={serverFieldErrors} /></div>
                    </div>
                    <div style={{ marginTop: 24 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                            <h4 style={{ fontSize: 14, fontWeight: 600 }}>Regels</h4>
                            <Button variant="ghost" size="sm" icon={<Plus size={14} />} onClick={addItem}>Regel</Button>
                        </div>
                        <div className="tbl-wrap">
                        <table className="tbl">
                            <thead><tr><th>Omschrijving</th><th style={{ width: 80 }}>Aantal</th><th style={{ width: 100 }}>Prijs</th><th style={{ width: 70 }}>BTW%</th><th style={{ width: 110 }}>Prijs incl. BTW</th><th style={{ width: 90 }}>Totaal</th><th style={{ width: 30 }}></th></tr></thead>
                            <tbody>
                                {(form.items || []).map(function (item: any, idx: number) {
                                    return (
                                        <tr key={idx}>
                                            <td><input value={item.desc} onChange={function (e: React.ChangeEvent<HTMLInputElement>) { updateItem(idx, 'desc', e.target.value); }} /></td>
                                            <td><input type="number" value={item.qty} onChange={function (e: React.ChangeEvent<HTMLInputElement>) { updateItem(idx, 'qty', parseFloat(e.target.value) || 0); }} /></td>
                                            <td><input type="number" step="0.01" value={item.prijs} onChange={function (e: React.ChangeEvent<HTMLInputElement>) { updateItem(idx, 'prijs', parseFloat(e.target.value) || 0); }} /></td>
                                            <td><input type="number" value={item.btw} onChange={function (e: React.ChangeEvent<HTMLInputElement>) { updateItem(idx, 'btw', parseFloat(e.target.value) || 0); }} /></td>
                                            <td style={{ color: 'var(--muted)' }}>{fmt((item.prijs || 0) * (1 + resolveBtwPct(item.btw) / 100))}</td>
                                            <td style={{ fontWeight: 600 }}>{fmt((item.qty || 0) * (item.prijs || 0))}</td>
                                            <td><button className="del-btn" onClick={function () { removeItem(idx); }} aria-label="Regel verwijderen"><Trash2 size={14} /></button></td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                        </div>
                        <div style={{ textAlign: 'right', marginTop: 12, fontSize: 14 }}>
                            <div style={{ color: 'var(--muted)' }}>Subtotaal: {fmt(totals.subtotaal)}</div>
                            <div style={{ color: 'var(--muted)' }}>BTW: {fmt(totals.btw)}</div>
                            <div style={{ fontWeight: 700, fontSize: 18, color: 'var(--brand)' }}>Totaal: {fmt(totals.totaal)}</div>
                        </div>
                    </div>
                    {/* Aanbetaling tracking */}
                    {editing !== 'new' && (
                        <div style={{ marginTop: 16, padding: 16, background: 'var(--bg)', borderRadius: 12, border: '1px solid var(--border)' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                                <span style={{ fontSize: 12, fontWeight: 700, textTransform: 'uppercase', color: 'var(--muted)', letterSpacing: '0.1em' }}>Betalingen</span>
                                <Button variant="ghost" size="sm" icon={<Plus size={14} />} onClick={function () {
                                    const betalingen = form!.betalingen || [];
                                    setField('betalingen', betalingen.concat([{ bedrag: 0, datum: today(), notitie: 'Aanbetaling' }]));
                                }}>Betaling</Button>
                            </div>
                            {(form!.betalingen || []).map(function (b: any, i: number) {
                                return (
                                    <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 6 }}>
                                        <input type="number" step="0.01" value={b.bedrag} onChange={function (e: React.ChangeEvent<HTMLInputElement>) {
                                            const bets = [...(form!.betalingen || [])]; bets[i] = Object.assign({}, bets[i], { bedrag: parseFloat(e.target.value) || 0 }); setField('betalingen', bets);
                                        }} style={{ width: 100, padding: '4px 8px', fontSize: 12, background: 'var(--card-solid)', border: '1px solid var(--border)', borderRadius: 6, color: 'var(--text)' }} placeholder="Bedrag" />
                                        <input type="date" value={b.datum} onChange={function (e: React.ChangeEvent<HTMLInputElement>) {
                                            const bets = [...(form!.betalingen || [])]; bets[i] = Object.assign({}, bets[i], { datum: e.target.value }); setField('betalingen', bets);
                                        }} style={{ padding: '4px 8px', fontSize: 12, background: 'var(--card-solid)', border: '1px solid var(--border)', borderRadius: 6, color: 'var(--text)' }} />
                                        <input value={b.notitie} onChange={function (e: React.ChangeEvent<HTMLInputElement>) {
                                            const bets = [...(form!.betalingen || [])]; bets[i] = Object.assign({}, bets[i], { notitie: e.target.value }); setField('betalingen', bets);
                                        }} style={{ flex: 1, padding: '4px 8px', fontSize: 12, background: 'var(--card-solid)', border: '1px solid var(--border)', borderRadius: 6, color: 'var(--text)' }} placeholder="Notitie" />
                                        <button onClick={function () { const bets = [...(form!.betalingen || [])]; bets.splice(i, 1); setField('betalingen', bets); }}
                                            style={{ background: 'none', border: 'none', color: 'var(--muted)', cursor: 'pointer', fontSize: 12 }}>✕</button>
                                    </div>
                                );
                            })}
                            {(function () {
                                const betaald = (form!.betalingen || []).reduce(function (s: number, b: any) { return s + (b.bedrag || 0); }, 0);
                                const openstaand = totals.totaal - betaald;
                                return (form!.betalingen || []).length > 0 ? (
                                    <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8, fontSize: 12, fontWeight: 600 }}>
                                        <span style={{ color: 'var(--green)' }}>Betaald: {fmt(betaald)}</span>
                                        <span style={{ color: openstaand > 0 ? 'var(--red)' : 'var(--green)' }}>Openstaand: {fmt(openstaand)}</span>
                                    </div>
                                ) : <div style={{ fontSize: 12, color: 'var(--muted-light)' }}>Geen betalingen geregistreerd</div>;
                            })()}
                        </div>
                    )}

                </div>

                <StickyActionBar
                    hint={form?.nummer ? `${form.nummer} · ${form?.client_naam || 'Geen klant'}` : 'Nieuwe factuur'}
                    secondary={<Button variant="ghost" onClick={sluitFactuur}>Annuleren</Button>}
                    primary={<Button icon={<Save size={14} />} onClick={saveFactuur}>Opslaan</Button>}
                />
            </div>
            </Werkblad>
        );
    }

    const vandaag = today();
    const isTeLaat = function (f: Factuur) {
        return f.status === 'vervallen' || (f.status === 'verzonden' && !!f.vervaldatum && f.vervaldatum < vandaag);
    };
    const telling = function (s: string) { return facturen.filter(function (f) { return f.status === s; }).length; };
    const verzonden = facturen.filter(function (f) { return f.status === 'verzonden'; });
    const teLaat = facturen.filter(isTeLaat);
    const som = function (lijst: Factuur[]) { return lijst.reduce(function (t, f) { return t + regelTotaal(f); }, 0); };
    /* Klik op een cijfer filtert de lijst; nog een klik zet het filter weer uit. */
    const wissel = function (s: string) { setFilterStatus(filterStatus === s ? 'alle' : s); };

    const filteredFacturen = facturen.filter(function (f) {
        if (filterStatus === 'telaat') { if (!isTeLaat(f)) return false; }
        else if (filterStatus !== 'alle' && f.status !== filterStatus) return false;
        if (searchQuery) {
            const q = searchQuery.toLowerCase();
            return (f.client_naam || '').toLowerCase().includes(q) || (f.nummer || '').toLowerCase().includes(q);
        }
        return true;
    }).sort(function (a, b) { return (b.datum || '').localeCompare(a.datum || ''); });

    return (
        <Werkblad>
            <WerkbladKop
                titel="Facturen"
                aantal={filteredFacturen.length !== facturen.length ? `${filteredFacturen.length} van ${facturen.length}` : facturen.length}
                actie={<Button icon={<Plus size={14} />} onClick={newFactuur}>Nieuwe factuur</Button>}
                meer={[{ label: 'Exporteren als CSV', icon: <FileSpreadsheet size={15} />, onClick: function () { downloadCsv(facturenToCsv(facturen), 'facturen-export.csv'); showToast('CSV gedownload'); } }]}
            />
            {facturen.length > 0 && (
                <Tafel taken={[
                    teLaat.length > 0 && {
                        titel: `${teLaat.length} ${teLaat.length === 1 ? 'factuur is' : 'facturen zijn'} te laat betaald`,
                        sub: `${fmt(som(teLaat))} over de vervaldatum, excl. btw`,
                        onClick: function () { wissel('telaat'); }, aan: filterStatus === 'telaat',
                    },
                    telling('concept') > 0 && {
                        titel: `${telling('concept')} ${telling('concept') === 1 ? 'factuur' : 'facturen'} nog te versturen`,
                        sub: `${fmt(som(facturen.filter(function (f) { return f.status === 'concept'; })))} excl. btw`,
                        onClick: function () { wissel('concept'); }, aan: filterStatus === 'concept',
                    },
                ]} />
            )}
            {facturen.length > 0 && (
                <Cijfers>
                    <Cijfer breed={4} kop="Openstaand" waarde={fmt(som(verzonden))} sub={`${verzonden.length} verzonden, nog niet betaald · excl. btw`}
                        onClick={function () { wissel('verzonden'); }} aan={filterStatus === 'verzonden'} />
                    <Cijfer breed={4} kop="Betaald" waarde={fmt(som(facturen.filter(function (f) { return f.status === 'betaald'; })))} sub={`${telling('betaald')} van ${facturen.length} facturen · excl. btw`}
                        onClick={function () { wissel('betaald'); }} aan={filterStatus === 'betaald'} />
                </Cijfers>
            )}
            <Werkbalk zoek={searchQuery} onZoek={setSearchQuery} zoekTekst="Zoek op klant of nummer">
                <FilterChips
                    label="Status"
                    actief={filterStatus}
                    onKies={setFilterStatus}
                    opties={[
                        { id: 'alle', label: 'Alle', aantal: facturen.length },
                        ...FACTUUR_KEUZES.map(function (s) { return { id: s, label: hoofdletter(s), aantal: telling(s) }; }),
                    ]}
                />
            </Werkbalk>
            <Lijst>
                {facturen.length === 0 && (
                    <Leeg icoon={<Receipt size={20} />} titel="Nog geen facturen" tekst="Maak een factuur vanuit een offerte of event, of begin hier met een lege."
                        actie={<Button icon={<Plus size={14} />} onClick={newFactuur}>Nieuwe factuur</Button>} />
                )}
                {facturen.length > 0 && filteredFacturen.length === 0 && (
                    <Leeg icoon={<Search size={20} />} titel="Geen facturen gevonden" tekst="Pas je zoekwoord of het filter aan." />
                )}
                {filteredFacturen.map(function (f) {
                    const overTijd = f.status === 'verzonden' && isTeLaat(f);
                    return (
                        <Rij
                            key={f.id}
                            onClick={function () { editFactuur(f); }}
                            titel={f.nummer}
                            sub={<>
                                {f.client_naam ? (
                                    <a
                                        href={`/klanten?focus=${encodeURIComponent(f.client_naam)}`}
                                        onClick={(e) => e.stopPropagation()}
                                        style={{ color: 'inherit', fontWeight: 600 }}
                                        title="Open klant-detail"
                                    >
                                        {f.client_naam}
                                    </a>
                                ) : 'Geen klant'} · {fmtNl(f.datum)}
                            </>}
                            rechts={<>
                                <span className="wb-bedrag">{fmt(regelTotaal(f))}</span>
                                {overTijd
                                    ? <Label toon="fout">Te laat</Label>
                                    : <Label toon={STATUS_TOON[f.status] || 'stil'}>{hoofdletter(f.status)}</Label>}
                            </>}
                        />
                    );
                })}
            </Lijst>

            {/* Follow-Up Prompt */}
            {followUpActions && (
                <FollowUpPrompt
                    title={followUpTitle}
                    actions={followUpActions}
                    onDismiss={function () { setFollowUpActions(null); }}
                    autoHideMs={15000}
                />
            )}
        </Werkblad>
    );
}
