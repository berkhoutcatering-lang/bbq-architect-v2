/* eslint-disable @typescript-eslint/no-explicit-any */
'use client';
import { useState, useMemo, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useSupabase } from '@/lib/useSupabase';
import { useToast } from '@/components/Toast';
import { useConfirm } from '@/components/ConfirmDialog';
import { fmt } from '@/lib/utils';
import BarcodeScanner from '@/components/BarcodeScanner';
import Button from '@/components/Button';
import Link from 'next/link';
import { Werkblad, WerkbladKop, Cijfers, Cijfer, Werkbalk, FilterChips, Lijst, Rij, Label, Leeg } from '@/components/werkblad/Werkblad';
import {
    Barcode, Plus, Package, Sparkles,
    X, Search, ArrowUpRight, Save, Trash2,
    Printer, PieChart, CheckCircle, HelpCircle,
    ChevronRight, Link as LinkIcon, History, Info,
    ClipboardCheck, Leaf, Fish, Beef, Milk, Flame, CupSoda,
    ChefHat, Activity, Store, LineChart,
    Edit3, ScanLine, Carrot, Croissant, ListChecks,
} from 'lucide-react';
import type { InventoryItem, Recept, StockMovement } from '@/types';
import { RequireTier } from '@/components/PaywallPrompt';
import { upsertInventory, deleteInventory, adjustStock } from '../actions';
import { useIsPhone } from '@/hooks/useIsMobile';
import { formatPercent } from '@/lib/format';

const GOLD = '#eab750';

const CATEGORIEEN = ['Vlees', 'Vis', 'Groenten', 'Zuivel', 'Kruiden', 'Sauzen', 'Dranken', 'Brood', 'Hout', 'Overig'] as const;
const EENHEDEN = ['kg', 'g', 'L', 'ml', 'stuks', 'bos', 'pot', 'fles', 'zak', 'doos', 'krat', 'bakje'] as const;

const CAT_META: Record<string, { color: string; icon: any }> = {
    Vlees: { color: 'var(--red)', icon: Beef },
    Vis: { color: '#4ECDC4', icon: Fish },
    Groenten: { color: '#22c55e', icon: Carrot },
    Zuivel: { color: '#eab750', icon: Milk },
    Kruiden: { color: '#a78bfa', icon: Leaf },
    Sauzen: { color: '#f97316', icon: Flame },
    Dranken: { color: '#3b82f6', icon: CupSoda },
    Brood: { color: '#eab750', icon: Croissant },
    Hout: { color: '#9e781c', icon: Flame },
    Overig: { color: '#949494', icon: Package },
};

/* ═══════════════════════════════════════════════════════════════════
   HELPERS
   ═══════════════════════════════════════════════════════════════════ */
function stockStatus(item: InventoryItem) {
    const cur = Number(item.current_stock || 0);
    const reorder = Number(item.min_stock || 0);
    const par = Number(item.par_level || 0);
    if (cur === 0) return { key: 'out', label: 'Op', color: 'var(--red)', bg: 'rgba(239,68,68,.12)', br: 'rgba(239,68,68,.35)', pct: 0 };
    if (cur <= reorder) return { key: 'low', label: 'Laag', color: 'var(--amber)', bg: 'rgba(245,158,11,.12)', br: 'rgba(245,158,11,.3)', pct: par > 0 ? (cur / par) * 100 : 50 };
    if (par > 0 && cur >= par * 0.85) return { key: 'ok', label: 'Voldoende', color: 'var(--green)', bg: 'rgba(34,197,94,.1)', br: 'rgba(34,197,94,.25)', pct: Math.min(100, (cur / par) * 100) };
    return { key: 'mid', label: 'Op peil', color: 'var(--muted)', bg: 'transparent', br: 'var(--border)', pct: par > 0 ? Math.min(100, (cur / par) * 100) : 100 };
}

function stockValue(item: InventoryItem) {
    return Number(item.current_stock || 0) * Number(item.purchase_price || 0);
}

function daysUntilTHT(thtStr?: string | null): number | null {
    if (!thtStr) return null;
    const tht = new Date(thtStr);
    if (isNaN(tht.getTime())) return null;
    const now = new Date();
    return Math.round((tht.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
}

function coverageDays(item: InventoryItem): number {
    const avg = Number(item.avg_daily || 0);
    if (avg <= 0) return Infinity;
    return Number(item.current_stock || 0) / avg;
}

/* Stable kleur-hash voor leverancier-strings (geen hardcoded SUPPLIER lijst) */
function supplierColor(name: string): string {
    if (!name) return '#949494';
    const palette = ['#eab750', '#eab750', '#4ECDC4', '#22c55e', '#a78bfa', 'var(--red)', '#f97316', '#3b82f6'];
    let h = 0;
    for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
    return palette[Math.abs(h) % palette.length];
}

/* ═══════════════════════════════════════════════════════════════════
   ATOMS
   ═══════════════════════════════════════════════════════════════════ */
function Hint({ tip, children }: { tip: string; children: React.ReactNode }) {
    const [open, setOpen] = useState(false);
    return (
        <span
            style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 3, borderBottom: '1px dotted var(--muted-light)', cursor: 'help' }}
            onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}
        >
            {children}
            <HelpCircle size={10} style={{ color: 'var(--muted-light)' }} />
            {open && (
                <div style={{
                    position: 'absolute', bottom: 'calc(100% + 6px)', left: '50%', transform: 'translateX(-50%)',
                    background: 'var(--card-solid)', border: '1px solid var(--border)', borderRadius: 8,
                    padding: '8px 12px', fontSize: 11, color: 'var(--text)', width: 260, zIndex: 50,
                    lineHeight: 1.5, boxShadow: '0 8px 24px rgba(0,0,0,.5)', textAlign: 'left',
                    whiteSpace: 'normal', fontWeight: 400, letterSpacing: 'normal', textTransform: 'none',
                }}>
                    <div style={{ fontSize: 9, letterSpacing: '.18em', color: GOLD, fontWeight: 700, textTransform: 'uppercase', marginBottom: 4 }}>Uitleg</div>
                    {tip}
                </div>
            )}
        </span>
    );
}

function MetalCard({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
    return (
        <div className="blok" style={style}>{children}</div>
    );
}

function Eyebrow({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
    return (
        <div style={{ fontSize: 9, letterSpacing: '.2em', color: 'var(--muted-light)', fontWeight: 700, textTransform: 'uppercase', ...style }}>{children}</div>
    );
}

function Pill({ variant = 'draft', children, onClick, style }: { variant?: 'brand' | 'draft' | 'danger' | 'warn' | 'ok'; children: React.ReactNode; onClick?: () => void; style?: React.CSSProperties }) {
    const variants: Record<string, React.CSSProperties> = {
        brand: { background: `${GOLD}26`, color: GOLD, border: `1px solid ${GOLD}66` },
        draft: { background: 'transparent', color: 'var(--muted)', border: '1px solid var(--border)' },
        danger: { background: 'rgba(239,68,68,.12)', color: 'var(--red)', border: '1px solid rgba(239,68,68,.35)' },
        warn: { background: 'rgba(245,158,11,.12)', color: 'var(--amber)', border: '1px solid rgba(245,158,11,.35)' },
        ok: { background: 'rgba(34,197,94,.1)', color: 'var(--green)', border: '1px solid rgba(34,197,94,.3)' },
    };
    return (
        <span onClick={onClick} style={{
            display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 10px', borderRadius: 100,
            fontSize: 11, fontWeight: 600, cursor: onClick ? 'pointer' : 'default', transition: '.15s',
            ...variants[variant], ...style,
        }}>{children}</span>
    );
}

function BtnPrimary({ children, icon: I, right: R, onClick, style, disabled }: { children: React.ReactNode; icon?: any; right?: any; onClick?: () => void; style?: React.CSSProperties; disabled?: boolean }) {
    return (
        <button onClick={onClick} disabled={disabled} style={{
            display: 'inline-flex', alignItems: 'center', gap: 8, padding: '8px 14px', borderRadius: 8,
            background: disabled ? 'var(--muted-light)' : `linear-gradient(180deg, ${GOLD}, #9e781c)`,
            color: '#0c0b09', fontWeight: 600, fontSize: 12, border: 'none',
            cursor: disabled ? 'not-allowed' : 'pointer', transition: '.15s', opacity: disabled ? 0.5 : 1, ...style,
        }}>
            {I && <I size={14} />}
            {children}
            {R && <R size={14} />}
        </button>
    );
}

function BtnGhost({ children, icon: I, right: R, onClick, style }: { children: React.ReactNode; icon?: any; right?: any; onClick?: () => void; style?: React.CSSProperties }) {
    return (
        <button onClick={onClick} style={{
            display: 'inline-flex', alignItems: 'center', gap: 8, padding: '8px 14px', borderRadius: 8,
            background: 'transparent', color: 'var(--text)', fontWeight: 500, fontSize: 12,
            border: '1px solid var(--border)', cursor: 'pointer', transition: '.15s', ...style,
        }}>
            {I && <I size={14} />}
            {children}
            {R && <R size={14} />}
        </button>
    );
}

function StockBar({ item }: { item: InventoryItem }) {
    const s = stockStatus(item);
    const par = Number(item.par_level || 0);
    const reorder = Number(item.min_stock || 0);
    const reorderPos = par > 0 ? Math.min(100, (reorder / par) * 100) : 0;
    return (
        <div style={{ position: 'relative', height: 6, background: 'rgba(130,130,130,.12)', borderRadius: 3, overflow: 'visible', width: '100%', minWidth: 80 }}>
            <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${Math.min(100, s.pct)}%`, background: s.color, borderRadius: 3, transition: 'width .3s' }} />
            {par > 0 && reorder > 0 && (
                <div style={{ position: 'absolute', left: `${reorderPos}%`, top: -2, bottom: -2, width: 1, background: 'rgba(245,158,11,.55)' }} title="Bestelpunt" />
            )}
        </div>
    );
}

/* ═══════════════════════════════════════════════════════════════════
   MAIN PAGE COMPONENT
   ═══════════════════════════════════════════════════════════════════ */
/* P0.24 — VoorraadClient is de Client-body; `<page.tsx>` Server Component
   prefetcht initial-data zodat first paint geen waterfall toont. */
export interface VoorraadInitial {
    inventory?: InventoryItem[];
    recepten?: Recept[];
    supplierPrices?: any[];
    movements?: StockMovement[];
    priceHistory?: Array<{ id: number; inventory_id: number; datum: string; unit_price: number; unit?: string; source: string }>;
}

export default function VoorraadClient({ initial }: { initial?: VoorraadInitial } = {}) {
    /* `insert` / `update` / `remove` worden niet meer direct vanuit Client-side
       aangeroepen — mutaties lopen via Server Actions (`../actions.ts`) zodat
       Zod-validatie + re-auth + dedup-check + negative-stock-prevention server-
       side gegarandeerd zijn. `refetch` halen we wel uit useSupabase voor live
       refresh na een action. */
    /* Server Component leverde al data → eerste fetch op de Client overslaan
       voorkomt de "refetch-flash" (loading-flicker bij elke mount). Realtime
       subscription blijft actief, dus updates van andere tabs komen alsnog door. */
    const skipFetch = { skipInitialFetch: !!initial };
    const { data: inventory, refetch: refetchInventory } = useSupabase<InventoryItem>('inventory', initial?.inventory ?? [], skipFetch);
    const { data: recepten } = useSupabase<Recept>('recepten', initial?.recepten ?? [], skipFetch);
    const { data: supplierPrices } = useSupabase<any>('supplier_prices', initial?.supplierPrices ?? [], skipFetch);
    // Altijd client-side ophalen (niet skippen), want leveranciers zit niet in de server-prefetch.
    const { data: leveranciers } = useSupabase<{ id: number; naam: string }>('leveranciers', [], { skipInitialFetch: false });
    const { data: movements } = useSupabase<StockMovement>('stock_movements', initial?.movements ?? [], skipFetch);
    /* price_history wordt door /api/bon-process gevuld bij elke verwerkte bon —
       voedt de prijs-trend grafiek per item zonder dat user iets handmatig hoeft te doen. */
    const { data: priceHistoryRows } = useSupabase<{ id: number; inventory_id: number; datum: string; unit_price: number; unit?: string; source: string }>('price_history', initial?.priceHistory ?? [], skipFetch);
    const showToast = useToast();
    const showConfirm = useConfirm();
    const router = useRouter();

    const [filter, setFilter] = useState<string>('Alles');
    const [search, setSearch] = useState('');
    const [scannerOpen, setScannerOpen] = useState(false);
    const [selectedId, setSelectedId] = useState<number | null>(null);
    const [editing, setEditing] = useState<number | 'new' | null>(null);
    const [editForm, setEditForm] = useState<any>(null);
    const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
    const [addOpen, setAddOpen] = useState(false);

    /* ───── derived ───── */
    const totalItems = inventory.length;
    const lowStock = useMemo(
        () => inventory.filter(i => ['out', 'low'].includes(stockStatus(i).key)),
        [inventory]
    );
    const outOfStock = useMemo(() => inventory.filter(i => (i.current_stock || 0) === 0), [inventory]);
    const totalValue = useMemo(() => inventory.reduce((s, i) => s + stockValue(i), 0), [inventory]);

    const expiringSoon = useMemo(() => inventory.filter(i => {
        const d = daysUntilTHT(i.tht);
        return d !== null && d >= 0 && d <= 3;
    }), [inventory]);

    const avgCoverage = useMemo(() => {
        const withUse = inventory.filter(i => Number(i.avg_daily || 0) > 0);
        if (withUse.length === 0) return null;
        const total = withUse.reduce((s, i) => s + coverageDays(i), 0);
        return total / withUse.length;
    }, [inventory]);

    const tekortCost = useMemo(
        () => lowStock.reduce((s, i) => {
            const need = Math.max(0, Number(i.par_level || i.min_stock || 0) - Number(i.current_stock || 0));
            return s + need * Number(i.purchase_price || 0);
        }, 0),
        [lowStock]
    );

    const byCategory = useMemo(() => {
        return CATEGORIEEN.map(c => {
            const items = inventory.filter(i => i.categorie === c);
            const value = items.reduce((s, i) => s + stockValue(i), 0);
            return { name: c, count: items.length, value, color: CAT_META[c]?.color || '#949494' };
        }).filter(c => c.count > 0);
    }, [inventory]);

    const filtered = useMemo(() => inventory.filter(i => {
        if (search && !(i.naam || '').toLowerCase().includes(search.toLowerCase())) return false;
        if (filter === 'Alles') return true;
        if (filter === 'Kritiek') return ['out', 'low'].includes(stockStatus(i).key);
        if (filter === 'THT') { const d = daysUntilTHT(i.tht); return d !== null && d >= 0 && d <= 3; }
        if (filter === 'Op peil') return !['out', 'low'].includes(stockStatus(i).key);
        return i.categorie === filter;
    }), [inventory, filter, search]);

    /* ───── stock actions ───── */
    /* Movement-log + stock-update verlopen nu samen via Server Action
       `adjustStock` zodat negative-stock-prevention server-side gebeurt
       en de movement-log niet uit sync kan lopen met de stock-mutatie. */

    async function quickAdjust(item: InventoryItem, amount: number) {
        const result = await adjustStock({
            inventory_id: item.id,
            delta: amount,
            type: amount > 0 ? 'receive' : 'usage',
        });
        if (result.error) {
            showToast('Bijwerken mislukt: ' + result.error, 'error');
            return;
        }
        await refetchInventory();
        showToast(`${item.naam}: ${result.data?.resulting_stock ?? '—'} ${item.unit}`, 'success');
    }

    function openNewItem() { setAddOpen(true); }

    function openEditItem(item: InventoryItem) {
        setEditForm(JSON.parse(JSON.stringify(item)));
        setEditing(item.id);
    }

    async function saveItem() {
        if (!editForm.naam?.trim()) { showToast('Vul een naam in', 'error'); return; }
        const isNew = editing === 'new';
        const payload = isNew
            ? editForm
            : (() => {
                /* eslint-disable-next-line @typescript-eslint/no-unused-vars */
                const { id: _id, created_at: _ca, ...rest } = editForm;
                return { id: editing as number, ...rest };
            })();
        const result = await upsertInventory(payload);
        if (result.error) {
            const fieldMsg = result.fields
                ? ' (' + Object.entries(result.fields).map(([k, v]) => `${k}: ${(v as string[]).join(', ')}`).join('; ') + ')'
                : '';
            showToast((isNew ? 'Toevoegen' : 'Opslaan') + ' mislukt: ' + result.error + fieldMsg, 'error');
            return;
        }
        await refetchInventory();
        showToast(isNew ? 'Item toegevoegd aan voorraad' : 'Voorraad bijgewerkt', 'success');
        setEditing(null); setEditForm(null);
    }

    function deleteItem() {
        showConfirm('Dit item verwijderen uit de voorraad?', async () => {
            const result = await deleteInventory(editing as number);
            if (result.error) {
                showToast('Verwijderen mislukt: ' + result.error, 'error');
                return;
            }
            await refetchInventory();
            showToast('Item verwijderd', 'success');
            setEditing(null); setEditForm(null);
            setSelectedId(null);
        });
    }

    function handleBarcodeScan(barcode: string) {
        setScannerOpen(false);
        /* Een QR van een partij-label (…/scan/<token>) opent de eenheid zelf. */
        const scan = /\/scan\/([0-9a-f-]{36})/i.exec(barcode) ?? (/^[0-9a-f-]{36}$/i.test(barcode.trim()) ? [barcode, barcode.trim()] : null);
        if (scan) { window.location.href = `/scan/${scan[1]}`; return; }
        const match = inventory.find(i => (i.naam || '').toLowerCase().includes(barcode.toLowerCase()));
        if (match) {
            setSelectedId(match.id);
            showToast('Gevonden: ' + match.naam, 'success');
        } else {
            showToast('Product niet gevonden — voeg handmatig toe', 'error');
        }
    }

    /* ───── PDF export ───── */
    async function exportPDF() {
        const { default: jsPDF } = await import('jspdf');
        const autoTable = (await import('jspdf-autotable')).default;
        const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
        doc.setFillColor(18, 18, 20); doc.rect(0, 0, 210, 30, 'F');
        doc.setTextColor(196, 163, 90);
        doc.setFontSize(20); doc.text('Voorraadlijst', 14, 14);
        doc.setTextColor(148, 148, 148);
        doc.setFontSize(9); doc.text('Hop & Bites · Smart Inventory', 14, 20);
        const today = new Date().toLocaleDateString('nl-NL', { day: '2-digit', month: 'long', year: 'numeric' });
        doc.text(today, 196, 20, { align: 'right' });

        doc.setTextColor(60, 60, 60);
        doc.setFontSize(10);
        let y = 40;
        doc.text(`Totaal producten: ${totalItems}`, 14, y);
        doc.text(`Onder par-level: ${lowStock.length}`, 75, y);
        doc.text(`Waarde: ${fmt(totalValue)}`, 140, y);
        y += 10;

        byCategory.forEach(cat => {
            const items = inventory.filter(i => i.categorie === cat.name);
            if (items.length === 0) return;
            autoTable(doc, {
                startY: y,
                head: [[cat.name.toUpperCase(), 'VOORRAAD', 'PAR', 'PRIJS', 'WAARDE', 'LEVERANCIER', 'STATUS']],
                body: items.map(i => {
                    const s = stockStatus(i);
                    return [
                        i.naam,
                        `${i.current_stock} ${i.unit}`,
                        `${i.par_level || i.min_stock} ${i.unit}`,
                        fmt(i.purchase_price || 0),
                        fmt(stockValue(i)),
                        i.supplier || '—',
                        s.label,
                    ];
                }),
                theme: 'striped',
                headStyles: { fillColor: [196, 163, 90], textColor: [255, 255, 255], fontSize: 9, fontStyle: 'bold' },
                bodyStyles: { fontSize: 9 },
                margin: { left: 14, right: 14 },
            });
            y = (doc as any).lastAutoTable.finalY + 8;
        });

        doc.setFontSize(8); doc.setTextColor(148, 148, 148);
        doc.text(`Gegenereerd door BBQ Architect · ${new Date().toLocaleString('nl-NL')}`, 14, 287);
        doc.save(`voorraadlijst-${new Date().toISOString().split('T')[0]}.pdf`);
        showToast('PDF gedownload', 'success');
    }

    /* ───── AI advies-rapport (uitgebreid, voor drawer) ───── */
    const [aiReport, setAiReport] = useState<string | null>(null);
    const [aiLoading, setAiLoading] = useState(false);

    async function generateAIReport() {
        setAiDrawerOpen(true);
        setAiLoading(true);
        setAiReport(null);
        await new Promise(r => setTimeout(r, 600));
        const lines: string[] = [];
        lines.push(`**Voorraad-analyse · ${new Date().toLocaleDateString('nl-NL')}**\n`);
        lines.push(`Je hebt **${totalItems} producten** met een totale waarde van **${fmt(totalValue)}**.`);
        if (lowStock.length > 0) {
            lines.push(`\n## Onder je bestelpunt`);
            lines.push(`**${lowStock.length} items** staan onder par — die staan op de bestellijst in **/inkoop**, ook zonder event.\n`);
            lowStock.slice(0, 8).forEach(i => {
                const par = i.par_level || i.min_stock || 0;
                lines.push(`- **${i.naam}** — ${i.current_stock}/${par} ${i.unit} · ${i.supplier || 'geen lev.'}`);
            });
        } else {
            lines.push(`\nAlle voorraden zijn op peil.`);
        }
        if (expiringSoon.length > 0) {
            lines.push(`\n## THT-alert (≤3 dagen)`);
            expiringSoon.forEach(i => {
                const d = daysUntilTHT(i.tht);
                lines.push(`- **${i.naam}** — nog ${d} dag(en) · ${i.current_stock} ${i.unit} verwerken`);
            });
        }
        /* GÉÉN par-gedreven 'bestel-voorstel' meer hier — bestellen is event-
           gedreven en leeft uitsluitend op /inkoop (fix #2). Deze drawer is puur
           inzicht (par-signaal + THT + waarde). */
        const topValue = [...inventory].sort((a, b) => stockValue(b) - stockValue(a)).slice(0, 3);
        if (topValue.length > 0) {
            lines.push(`\n## Grootste voorraadwaarde`);
            topValue.forEach(i => lines.push(`- **${i.naam}** — ${fmt(stockValue(i))} (${i.current_stock} ${i.unit})`));
        }
        lines.push(`\n## Aanbevelingen`);
        if (lowStock.length > 3) lines.push(`- Plan een wekelijks telling-moment.`);
        lines.push(`- Koppel recepten aan ingrediënten zodat verbruik automatisch update.`);
        if (supplierPrices && supplierPrices.length > 0) lines.push(`- Open Price Intelligence om de goedkoopste leverancier per product te zien.`);
        setAiReport(lines.join('\n'));
        setAiLoading(false);
    }

    /* ═══════════════════════════════════════════════════════════════════
       RENDER — sub-views first
       ═══════════════════════════════════════════════════════════════════ */
    if (editing !== null && editForm) {
        return <EditItemView
            editForm={editForm} setEditForm={setEditForm}
            editing={editing} recepten={recepten}
            leveranciers={leveranciers}
            onSave={saveItem} onDelete={deleteItem}
            onClose={() => { setEditing(null); setEditForm(null); }}
        />;
    }

    /* Bestellen: wat het kost om alles wat onder par staat weer aan te vullen.
       Een product zonder inkoopprijs telt als nul mee; dat zeggen we erbij in
       plaats van het bedrag als compleet te tonen. */
    const zonderPrijs = lowStock.filter(i => !Number(i.purchase_price)).length;
    const bestelWaarde = lowStock.length === 0 || zonderPrijs === lowStock.length ? null : fmt(tekortCost);
    const bestelSub = lowStock.length === 0
        ? 'Open de bestellijst'
        : zonderPrijs === lowStock.length
            ? 'Onder par, maar zonder inkoopprijs'
            : zonderPrijs > 0
                ? `Om weer op par te komen, ${zonderPrijs} zonder prijs`
                : 'Om weer op par te komen';

    return (
        <RequireTier feature="voorraad">
            <Werkblad>
                <WerkbladKop
                    titel="Voorraad"
                    aantal={totalItems === 0 ? null : filtered.length !== totalItems ? `${filtered.length} van ${totalItems}` : totalItems}
                    actie={<Button icon={<Plus size={14} />} onClick={openNewItem}>Item toevoegen</Button>}
                    acties={<Button variant="ghost" icon={<ScanLine size={14} />} onClick={() => router.push('/voorraad/nulmeting')}>Tellen</Button>}
                    meer={[
                        { label: 'Scannen', icon: <Barcode size={15} />, onClick: () => setScannerOpen(true) },
                        { label: 'Voorraadlijst als pdf', icon: <Printer size={15} />, onClick: exportPDF },
                        { label: 'AI-advies', icon: <Sparkles size={15} />, onClick: generateAIReport },
                    ]}
                    uitleg={{
                        intro: 'Wat je hebt liggen, wat onder je bestelpunt staat en wat binnen 3 dagen op moet.',
                        punten: [
                            { lead: 'Tellen of scannen', text: 'werkt de stand snel bij, met de hand of met je telefooncamera.' },
                            { lead: 'Par-level', text: 'is wat je altijd in huis wilt hebben. Het bestelpunt (het streepje in de balk) is de grens: daaronder komt een product vanzelf op de bestellijst in Inkoop.' },
                            { lead: 'Klik op een product', text: 'voor details, andere leveranciers en de prijshistorie. Onder de drie puntjes vind je AI-advies: een overzicht, en je kunt er een vraag stellen.' },
                        ],
                    }}
                />

                {totalItems === 0 ? (
                    <Lijst>
                        <Leeg
                            icoon={<Package size={20} />}
                            titel="Voorraad is leeg"
                            tekst={<>Voeg je eerste product toe. Daarna zie je hier wat je hebt liggen en wat op raakt. <Link href="/hulp#voorraad" style={{ color: 'var(--brand)' }}>Hoe werkt voorraad</Link></>}
                            actie={<Button icon={<Plus size={14} />} onClick={openNewItem}>Item toevoegen</Button>}
                        />
                    </Lijst>
                ) : (
                    <>
                        <Cijfers>
                            <Cijfer kop="Voorraadwaarde" waarde={fmt(totalValue)} sub={`${totalItems} ${totalItems === 1 ? 'product' : 'producten'}`} />
                            <Cijfer
                                kop="Onder par-level"
                                waarde={lowStock.length}
                                let={lowStock.length > 0}
                                sub={lowStock.length > 0 ? 'Op of onder het bestelpunt' : 'Alles op peil'}
                                onClick={lowStock.length > 0 || filter === 'Kritiek' ? () => setFilter(filter === 'Kritiek' ? 'Alles' : 'Kritiek') : undefined}
                                aan={filter === 'Kritiek'}
                            />
                            <Cijfer
                                kop="THT binnen 3 dagen"
                                waarde={expiringSoon.length}
                                let={expiringSoon.length > 0}
                                sub={expiringSoon.length > 0 ? 'Eerst gebruiken' : 'Niets bederft'}
                                onClick={expiringSoon.length > 0 || filter === 'THT' ? () => setFilter(filter === 'THT' ? 'Alles' : 'THT') : undefined}
                                aan={filter === 'THT'}
                            />
                            <Cijfer kop="Bestellen" waarde={bestelWaarde} sub={bestelSub} href="/inkoop" />
                        </Cijfers>

                        <ActionPanel
                            lowStock={lowStock}
                            expiring={expiringSoon}
                            onOpenItem={setSelectedId}
                            onAdjust={quickAdjust}
                        />

                        <Werkbalk zoek={search} onZoek={setSearch} zoekTekst="Zoek product">
                            <FilterChips
                                label="Filter voorraad"
                                actief={filter}
                                onKies={setFilter}
                                opties={[
                                    { id: 'Alles', label: 'Alles', aantal: totalItems },
                                    { id: 'Kritiek', label: 'Onder par', aantal: lowStock.length },
                                    { id: 'THT', label: 'THT binnen 3 dagen', aantal: expiringSoon.length },
                                    { id: 'Op peil', label: 'Op peil', aantal: totalItems - lowStock.length },
                                    ...byCategory.map(c => ({ id: c.name as string, label: c.name as string, aantal: c.count, stip: c.color })),
                                ]}
                            />
                        </Werkbalk>

                        <ProductTable
                            items={filtered}
                            onOpenItem={setSelectedId}
                            onAdjust={quickAdjust}
                        />

                        {/* Inzicht, geen werk: daarom onder de lijst. */}
                        {byCategory.length > 1 && (
                            <div style={{ marginTop: 16 }}>
                                <CategoryChart categories={byCategory} />
                            </div>
                        )}
                    </>
                )}

                {selectedId !== null && (
                    <ItemDetailDrawer
                        item={inventory.find(i => i.id === selectedId)!}
                        supplierPrices={supplierPrices || []}
                        recepten={recepten || []}
                        movements={(movements || []).filter((m: any) => m.inventory_id === selectedId)}
                        bonPriceHistory={(priceHistoryRows || []).filter(p => p.inventory_id === selectedId)}
                        onClose={() => setSelectedId(null)}
                        onAdjust={quickAdjust}
                        onEdit={() => {
                            const it = inventory.find(i => i.id === selectedId);
                            if (it) { setSelectedId(null); openEditItem(it); }
                        }}
                    />
                )}

                {addOpen && (
                    <AddItemModal
                        leveranciers={leveranciers}
                        onClose={() => setAddOpen(false)}
                        onSave={async (data: any) => {
                            const result = await upsertInventory(data);
                            if (result.error) {
                                showToast('Toevoegen mislukt: ' + result.error, 'error');
                                return;
                            }
                            await refetchInventory();
                            showToast('Item toegevoegd', 'success');
                            setAddOpen(false);
                        }}
                    />
                )}

                {aiDrawerOpen && (
                    <AIReportDrawer
                        loading={aiLoading}
                        report={aiReport}
                        inventory={inventory}
                        onClose={() => setAiDrawerOpen(false)}
                        onRegenerate={generateAIReport}
                    />
                )}

                <BarcodeScanner isOpen={scannerOpen} onScan={handleBarcodeScan} onClose={() => setScannerOpen(false)} />
            </Werkblad>
        </RequireTier>
    );
}

/* ═══════════════════════════════════════════════════════════════════
   AI-VRAAG — één rustige regel, onder "AI-advies" in het menu
   ═══════════════════════════════════════════════════════════════════ */
function AIAssistantBar({ inventory }: { inventory: InventoryItem[] }) {
    const [q, setQ] = useState('');
    const [answering, setAnswering] = useState(false);
    const [response, setResponse] = useState<string | null>(null);

    const quickActions = [
        { label: 'Wat is bijna op?', q: 'Welke producten zijn deze week bijna op?' },
        { label: 'Wat bederft eerst?', q: 'Welke producten moet ik als eerste gebruiken op basis van THT?' },
        { label: 'Dure langzaamlopers?', q: 'Welke dure items hebben lage omloopsnelheid?' },
    ];

    async function ask(question: string) {
        if (!question.trim()) return;
        setQ(question);
        setAnswering(true);
        setResponse(null);
        try {
            const ctx = inventory.slice(0, 80).map(i => {
                const s = stockStatus(i);
                const tht = daysUntilTHT(i.tht);
                return `- ${i.naam} (${i.categorie}): ${i.current_stock}/${i.par_level || i.min_stock} ${i.unit}, status=${s.label}, lev=${i.supplier || '—'}${tht !== null ? `, THT=${tht}d` : ''}`;
            }).join('\n');
            const res = await fetch('/api/voorraad-ai', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ question, snapshot: ctx }),
            });
            const body = await res.json();
            if (body.success && body.text) setResponse(body.text);
            else setResponse(body.error || 'Geen antwoord ontvangen.');
        } catch (e: any) {
            setResponse('Kon AI niet bereiken: ' + (e?.message || 'fout'));
        }
        setAnswering(false);
    }

    return (
        <div>
            <Eyebrow style={{ marginBottom: 6 }}>Stel een vraag over je voorraad</Eyebrow>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input
                    value={q}
                    onChange={e => setQ(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') ask(q); }}
                    placeholder="Bijvoorbeeld: wat is bijna op"
                    aria-label="Vraag over je voorraad"
                    style={{ ...inputStyle, flex: 1, minWidth: 0, height: 44 }}
                />
                <Button onClick={() => ask(q)} disabled={!q.trim()} loading={answering}>Vraag</Button>
            </div>

            {!response && !answering && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                    {quickActions.map(a => (
                        <Pill key={a.label} variant="draft" onClick={() => ask(a.q)} style={{ cursor: 'pointer' }}>{a.label}</Pill>
                    ))}
                </div>
            )}

            {(answering || response) && (
                <div style={{ marginTop: 10, padding: 14, borderRadius: 10, background: 'color-mix(in srgb, var(--brand) 8%, transparent)', border: '1px solid var(--border)', fontSize: 13, lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>
                    {answering ? (
                        <div style={{ color: 'var(--muted)' }}>Even kijken in je voorraad…</div>
                    ) : response}
                    {response && (
                        <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                            <span style={{ fontSize: 11, color: 'var(--muted)' }}>Antwoord op basis van je voorraad van nu</span>
                            <Button variant="ghost" size="sm" onClick={() => { setResponse(null); setQ(''); }}>Wissen</Button>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}

/* ═══════════════════════════════════════════════════════════════════
   AANDACHT — wat onder par staat en wat bijna over de datum is.
   Alleen zichtbaar als er iets is; de tellers staan al bij de cijfers.
   ═══════════════════════════════════════════════════════════════════ */
function ActionPanel({ lowStock, expiring, onOpenItem, onAdjust }: { lowStock: InventoryItem[]; expiring: InventoryItem[]; onOpenItem: (id: number) => void; onAdjust: (item: InventoryItem, amount: number) => void }) {
    if (lowStock.length === 0 && expiring.length === 0) return null;
    const breedte = lowStock.length > 0 && expiring.length > 0 ? 'vd-6' : 'vd-12';

    return (
        <div className="vd-raster" style={{ marginBottom: 16 }}>
            {lowStock.length > 0 && (
                <div className={breedte}>
                    <Lijst
                        kop="Onder par-level"
                        rechts={<Label toon="fout">{lowStock.length}</Label>}
                        voet={lowStock.length > 5 ? <span>En nog {lowStock.length - 5} in de lijst hieronder</span> : undefined}
                    >
                        {lowStock.slice(0, 5).map(p => {
                            const s = stockStatus(p);
                            const par = p.par_level || p.min_stock || 0;
                            return (
                                <Rij
                                    key={p.id}
                                    onClick={() => onOpenItem(p.id)}
                                    pijl={false}
                                    titel={p.naam}
                                    sub={`${p.current_stock} van ${par} ${p.unit}`}
                                    rechts={<>
                                        <Label toon={s.key === 'out' ? 'fout' : 'let'}>{s.label}</Label>
                                        {/* Snel bijwerken zonder het product te openen. */}
                                        <span onClick={e => e.stopPropagation()} style={{ display: 'inline-flex', gap: 4 }}>
                                            <Button variant="ghost" size="icon" onClick={() => onAdjust(p, -1)} title={'-1 ' + p.unit + ' (verbruik)'} aria-label={p.naam + ' min 1'}>−</Button>
                                            <Button variant="ghost" size="icon" onClick={() => onAdjust(p, 1)} title={'+1 ' + p.unit + ' (ontvangst)'} aria-label={p.naam + ' plus 1'}>+</Button>
                                        </span>
                                    </>}
                                />
                            );
                        })}
                    </Lijst>
                </div>
            )}

            {expiring.length > 0 && (
                <div className={breedte}>
                    <Lijst
                        kop="THT binnen 3 dagen"
                        rechts={<Label toon="let">{expiring.length}</Label>}
                        voet={expiring.length > 5 ? <span>En nog {expiring.length - 5} in de lijst hieronder</span> : undefined}
                    >
                        {expiring.slice(0, 5).map(p => {
                            const d = daysUntilTHT(p.tht);
                            return (
                                <Rij
                                    key={p.id}
                                    onClick={() => onOpenItem(p.id)}
                                    titel={p.naam}
                                    sub={`Voorraad ${p.current_stock} ${p.unit}`}
                                    rechts={<Label toon={d !== null && d <= 1 ? 'fout' : 'let'}>{d === 0 ? 'Vandaag' : d === 1 ? 'Morgen' : `${d} dagen`}</Label>}
                                />
                            );
                        })}
                    </Lijst>
                </div>
            )}
        </div>
    );
}

/* ═══════════════════════════════════════════════════════════════════
   CATEGORY CHART — donut + horizontal bar legend
   ═══════════════════════════════════════════════════════════════════ */
function CategoryChart({ categories }: { categories: { name: string; count: number; value: number; color: string }[] }) {
    const [hovered, setHovered] = useState<string | null>(null);
    const total = categories.reduce((s, c) => s + c.value, 0);
    const R = 78, IR = 54, CX = 100, CY = 100;
    const C = 2 * Math.PI * R;
    let offset = 0;
    const segs = categories.map(c => {
        const pct = total > 0 ? c.value / total : 0;
        const len = pct * C;
        const seg = { ...c, pct, len, offset, dash: len, gap: C - len };
        offset += len;
        return seg;
    });
    const hov = hovered ? segs.find(s => s.name === hovered) : null;

    return (
        <MetalCard>
            <div style={{ padding: '16px 18px', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <PieChart size={14} style={{ color: GOLD }} />
                    <span style={{ fontSize: 13, fontWeight: 600 }}>Voorraad per categorie</span>
                </div>
                <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                    Totaal: <span style={{ color: 'var(--text)', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{fmt(total)}</span>
                </div>
            </div>
            <div className="responsive-grid" style={{ display: 'grid', gridTemplateColumns: '260px 1fr', gap: 28, padding: 22 }}>
                <div style={{ position: 'relative', width: 220, height: 220, justifySelf: 'center' }}>
                    <svg width="220" height="220" viewBox="0 0 200 200" style={{ transform: 'rotate(-90deg)' }}>
                        <circle cx={CX} cy={CY} r={R} fill="none" stroke="rgba(130,130,130,.08)" strokeWidth={R - IR} />
                        {segs.map(s => (
                            <circle key={s.name} cx={CX} cy={CY} r={R} fill="none" stroke={s.color}
                                strokeWidth={R - IR}
                                strokeDasharray={`${s.dash} ${s.gap}`}
                                strokeDashoffset={-s.offset}
                                style={{
                                    transition: 'opacity .18s, stroke-width .18s',
                                    opacity: hovered && hovered !== s.name ? 0.3 : 1,
                                    strokeWidth: hovered === s.name ? (R - IR) + 6 : (R - IR),
                                    cursor: 'pointer',
                                }}
                                onMouseEnter={() => setHovered(s.name)}
                                onMouseLeave={() => setHovered(null)}
                            />
                        ))}
                    </svg>
                    <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', pointerEvents: 'none' }}>
                        {hov ? <>
                            <div style={{ fontSize: 10, letterSpacing: '.18em', color: 'var(--muted)', fontWeight: 700, textTransform: 'uppercase' }}>{hov.name}</div>
                            <div style={{ fontFamily: 'Outfit, sans-serif', fontSize: 26, fontWeight: 300, color: hov.color, marginTop: 2, fontVariantNumeric: 'tabular-nums' }}>{fmt(hov.value)}</div>
                            <div style={{ fontSize: 10, color: 'var(--muted)', marginTop: 2 }}>{formatPercent((hov.pct * 100))} · {hov.count} items</div>
                        </> : <>
                            <div style={{ fontSize: 10, letterSpacing: '.18em', color: 'var(--muted)', fontWeight: 700, textTransform: 'uppercase' }}>Totaal</div>
                            <div style={{ fontFamily: 'Outfit, sans-serif', fontSize: 22, fontWeight: 300, marginTop: 2, fontVariantNumeric: 'tabular-nums' }}>{fmt(total)}</div>
                        </>}
                    </div>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
                    {segs.slice().sort((a, b) => b.value - a.value).map(s => (
                        <div key={s.name}
                            onMouseEnter={() => setHovered(s.name)}
                            onMouseLeave={() => setHovered(null)}
                            style={{
                                display: 'grid', gridTemplateColumns: '10px 1fr auto auto', gap: 10, alignItems: 'center',
                                padding: '6px 8px', borderRadius: 6, cursor: 'pointer',
                                background: hovered === s.name ? 'rgba(255,255,255,.03)' : 'transparent',
                                opacity: hovered && hovered !== s.name ? 0.45 : 1, transition: 'all .15s',
                            }}>
                            <div style={{ width: 10, height: 10, borderRadius: 2, background: s.color }} />
                            <div style={{ minWidth: 0 }}>
                                <div style={{ fontSize: 12, fontWeight: 500, display: 'flex', alignItems: 'center', gap: 6 }}>
                                    {s.name} <span style={{ fontSize: 10, color: 'var(--muted-light)' }}>· {s.count} items</span>
                                </div>
                                <div style={{ position: 'relative', height: 4, background: 'rgba(130,130,130,.1)', borderRadius: 2, marginTop: 4, overflow: 'hidden' }}>
                                    <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${s.pct * 100}%`, background: s.color, borderRadius: 2 }} />
                                </div>
                            </div>
                            <div style={{ fontSize: 12, fontWeight: 600, minWidth: 60, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{fmt(s.value)}</div>
                            <div style={{ fontSize: 10, color: 'var(--muted)', minWidth: 42, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{formatPercent((s.pct * 100))}</div>
                        </div>
                    ))}
                </div>
            </div>
        </MetalCard>
    );
}

/* ═══════════════════════════════════════════════════════════════════
   PRODUCT CARD LIST (mobile) — compacte card-stack zodat voorraad-checks
   in de keuken/op de telefoon werken zonder 10-kolommen horizontal-scroll.
   Toont de essentials voor field-use: status-badge, stockbar, ±-buttons (44px).
   ═══════════════════════════════════════════════════════════════════ */
function ProductCardList({ items, onOpenItem, onAdjust }: { items: InventoryItem[]; onOpenItem: (id: number) => void; onAdjust: (item: InventoryItem, amount: number) => void }) {
    return (
        <div style={{ display: 'flex', flexDirection: 'column' }}>
            {items.map(i => {
                const s = stockStatus(i);
                const meta = CAT_META[i.categorie] || CAT_META.Overig;
                const cov = coverageDays(i);
                const thtDays = daysUntilTHT(i.tht);
                return (
                    <div
                        key={i.id}
                        onClick={() => onOpenItem(i.id)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpenItem(i.id); } }}
                        style={{
                            /* Rijen in de lijstkaart: een lijn ertussen, de categoriekleur links. */
                            borderBottom: '1px solid var(--border)',
                            borderLeft: `3px solid ${meta.color}`,
                            padding: 14,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 10,
                            cursor: 'pointer',
                            touchAction: 'manipulation',
                        }}
                    >
                        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
                            <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{i.naam}</div>
                                <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>{i.categorie}</div>
                            </div>
                            <span style={{ padding: '4px 10px', borderRadius: 6, fontSize: 10, fontWeight: 700, letterSpacing: '.06em', textTransform: 'uppercase', background: s.bg, color: s.color, border: `1px solid ${s.br}`, flexShrink: 0, whiteSpace: 'nowrap' }}>
                                {s.label}
                            </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                            <div style={{ flex: 1, minWidth: 0 }}><StockBar item={i} /></div>
                            <div style={{ fontSize: 15, fontWeight: 700, color: s.color, fontVariantNumeric: 'tabular-nums', textAlign: 'right', whiteSpace: 'nowrap' }}>
                                {i.current_stock} <span style={{ fontSize: 11, fontWeight: 500, color: 'var(--muted)' }}>{i.unit}</span>
                            </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, fontSize: 11, color: 'var(--muted)', flexWrap: 'wrap' }}>
                            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
                                {cov !== Infinity && (
                                    <span style={{ color: cov < 3 ? 'var(--red)' : cov < 7 ? 'var(--amber)' : 'var(--muted)', fontVariantNumeric: 'tabular-nums' }}>
                                        ~{cov.toFixed(1)}d dekking
                                    </span>
                                )}
                                {i.supplier && (
                                    <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                                        <div style={{ width: 6, height: 6, borderRadius: 1, background: supplierColor(i.supplier) }} />
                                        {i.supplier}
                                    </span>
                                )}
                                {thtDays !== null && thtDays <= 7 && (
                                    <span style={{ color: thtDays <= 1 ? 'var(--red)' : 'var(--amber)', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                                        THT {thtDays}d
                                    </span>
                                )}
                            </div>
                            <div style={{ display: 'flex', gap: 6 }} onClick={e => e.stopPropagation()}>
                                <Button variant="ghost" size="icon" onClick={() => onAdjust(i, -1)} aria-label={`Eén ${i.unit} eraf`} style={{ fontSize: 18, touchAction: 'manipulation' }}>−</Button>
                                <Button variant="ghost" size="icon" onClick={() => onAdjust(i, +1)} aria-label={`Eén ${i.unit} erbij`} style={{ fontSize: 18, touchAction: 'manipulation' }}>+</Button>
                            </div>
                        </div>
                    </div>
                );
            })}
        </div>
    );
}

/* ═══════════════════════════════════════════════════════════════════
   PRODUCT TABLE — stockbar, dekking, par, prijs, waarde, leverancier, THT, status
   Desktop: 10-koloms tabel. Phone: switcht naar ProductCardList (44px ±-buttons,
   essential info: naam/status/stockbar/voorraad/dekking/leverancier/THT).
   ═══════════════════════════════════════════════════════════════════ */
function ProductTable({ items, onOpenItem, onAdjust }: { items: InventoryItem[]; onOpenItem: (id: number) => void; onAdjust: (item: InventoryItem, amount: number) => void }) {
    const isPhone = useIsPhone();
    return (
        <Lijst kop={`${items.length} ${items.length === 1 ? 'product' : 'producten'}`}>
            {items.length === 0 ? (
                <Leeg icoon={<Search size={20} />} titel="Geen producten gevonden" tekst="Pas je zoekwoord of het filter aan." />
            ) : isPhone ? (
                <ProductCardList items={items} onOpenItem={onOpenItem} onAdjust={onAdjust} />
            ) : (
            <div className="tbl-wrap">
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                    <thead>
                        <tr style={{ background: 'rgba(130,130,130,.04)', borderBottom: '1px solid var(--border)' }}>
                            {['Item', 'Voorraad', 'Dekking', 'Par', 'Prijs', 'Waarde', 'Leverancier', 'THT', 'Status', ''].map(h => (
                                <th key={h} style={{ padding: '10px 12px', textAlign: h === 'Waarde' || h === 'Prijs' ? 'right' : 'left', fontSize: 10, letterSpacing: '.15em', textTransform: 'uppercase', color: 'var(--muted)', fontWeight: 700 }}>{h}</th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {items.map(i => {
                            const s = stockStatus(i);
                            const meta = CAT_META[i.categorie] || CAT_META.Overig;
                            const cov = coverageDays(i);
                            const thtDays = daysUntilTHT(i.tht);
                            const par = i.par_level || i.min_stock || 0;
                            return (
                                <tr key={i.id}
                                    onClick={() => onOpenItem(i.id)}
                                    style={{ borderBottom: '1px solid var(--border)', cursor: 'pointer', transition: 'background .12s' }}
                                    onMouseEnter={e => e.currentTarget.style.background = 'rgba(255,255,255,.02)'}
                                    onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                                    <td style={{ padding: '10px 12px' }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                                            <div style={{ width: 3, height: 28, background: meta.color, borderRadius: 2, flexShrink: 0 }} />
                                            <div>
                                                <div style={{ fontWeight: 500, fontSize: 12.5 }}>{i.naam}</div>
                                                <div style={{ fontSize: 10, color: 'var(--muted)' }}>{i.categorie}</div>
                                            </div>
                                        </div>
                                    </td>
                                    <td style={{ padding: '10px 12px', minWidth: 140 }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                                            <div style={{ flex: 1, minWidth: 70 }}><StockBar item={i} /></div>
                                            <div style={{ fontSize: 12, fontWeight: 600, color: s.color, minWidth: 50, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                                                {i.current_stock} {i.unit}
                                            </div>
                                        </div>
                                    </td>
                                    <td style={{ padding: '10px 12px' }}>
                                        <span style={{ fontSize: 11, fontVariantNumeric: 'tabular-nums', color: cov === Infinity ? 'var(--muted-light)' : cov < 3 ? 'var(--red)' : cov < 7 ? 'var(--amber)' : 'var(--muted)' }}>
                                            {cov === Infinity ? '—' : `~${cov.toFixed(1)}d`}
                                        </span>
                                    </td>
                                    <td style={{ padding: '10px 12px', fontSize: 11, color: 'var(--muted)', fontVariantNumeric: 'tabular-nums' }}>{par} {i.unit}</td>
                                    <td style={{ padding: '10px 12px', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{fmt(i.purchase_price || 0)}</td>
                                    <td style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 600, color: GOLD, fontVariantNumeric: 'tabular-nums' }}>{fmt(stockValue(i))}</td>
                                    <td style={{ padding: '10px 12px', fontSize: 11, color: 'var(--muted)' }}>
                                        {i.supplier ? (
                                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                                <div style={{ width: 6, height: 6, borderRadius: 1, background: supplierColor(i.supplier) }} />
                                                <span>{i.supplier}</span>
                                            </div>
                                        ) : '—'}
                                    </td>
                                    <td style={{ padding: '10px 12px' }}>
                                        {thtDays === null ? (
                                            <span style={{ fontSize: 11, color: 'var(--muted-light)' }}>n.v.t.</span>
                                        ) : thtDays <= 3 ? (
                                            <span style={{ fontSize: 11, fontWeight: 600, fontVariantNumeric: 'tabular-nums', color: thtDays <= 1 ? 'var(--red)' : 'var(--amber)' }}>{thtDays}d</span>
                                        ) : (
                                            <span style={{ fontSize: 11, color: 'var(--muted)', fontVariantNumeric: 'tabular-nums' }}>{thtDays}d</span>
                                        )}
                                    </td>
                                    <td style={{ padding: '10px 12px' }}>
                                        <span style={{ padding: '2px 7px', borderRadius: 4, fontSize: 9, fontWeight: 700, letterSpacing: '.08em', background: s.bg, color: s.color, border: `1px solid ${s.br}` }}>{s.label}</span>
                                    </td>
                                    <td style={{ padding: '10px 12px', textAlign: 'right' }} onClick={e => e.stopPropagation()}>
                                        <div style={{ display: 'flex', gap: 2, justifyContent: 'flex-end' }}>
                                            <button onClick={() => onAdjust(i, -1)} title="Eén eraf" style={{ width: 26, height: 26, borderRadius: 6, background: 'transparent', border: '1px solid var(--border)', color: 'var(--text)', cursor: 'pointer' }}>−</button>
                                            <button onClick={() => onAdjust(i, +1)} title="Eén erbij" style={{ width: 26, height: 26, borderRadius: 6, background: 'transparent', border: '1px solid var(--border)', color: 'var(--text)', cursor: 'pointer' }}>+</button>
                                        </div>
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
            )}
        </Lijst>
    );
}

/* ═══════════════════════════════════════════════════════════════════
   ITEM DETAIL DRAWER — tabs (Prijs, Leveranciers, Verbruik, Audit log)
   ═══════════════════════════════════════════════════════════════════ */
function ItemDetailDrawer({ item, supplierPrices, recepten, movements, bonPriceHistory, onClose, onAdjust, onEdit }: {
    item: InventoryItem;
    supplierPrices: any[];
    recepten: Recept[];
    movements: StockMovement[];
    /* Rijen uit price_history-tabel gefilterd op deze inventory_id; gevuld door /api/bon-process. */
    bonPriceHistory?: { id: number; inventory_id: number; datum: string; unit_price: number; unit?: string; source: string }[];
    onClose: () => void;
    onAdjust: (i: InventoryItem, a: number) => void;
    onEdit: () => void;
}) {
    const [tab, setTab] = useState<'prijs' | 'leveranciers' | 'verbruik' | 'log'>('prijs');
    const s = stockStatus(item);
    const meta = CAT_META[item.categorie] || CAT_META.Overig;
    const cov = coverageDays(item);
    const thtDays = daysUntilTHT(item.tht);
    const par = item.par_level || item.min_stock || 0;

    const priceHistory = useMemo(() => {
        return (supplierPrices || [])
            .filter((p: any) => p.product_naam && p.product_naam.toLowerCase().includes(item.naam.toLowerCase()))
            .sort((a: any, b: any) => new Date(a.created_at || a.datum).getTime() - new Date(b.created_at || b.datum).getTime());
    }, [supplierPrices, item.naam]);

    const recipesUsing = useMemo(() => {
        return (recepten || []).filter((r: any) =>
            (r.ingredienten || []).some((ing: any) => ing.naam && ing.naam.toLowerCase().includes(item.naam.toLowerCase()))
        );
    }, [recepten, item.naam]);

    /* Sparkline-points uit prijshistorie (max 12 punten) */
    const sparkPoints = useMemo(() => {
        if (priceHistory.length < 2) return null;
        const slice = priceHistory.slice(-12).map((p: any) => Number(p.prijs) || 0);
        const min = Math.min(...slice), max = Math.max(...slice);
        const range = max - min || 1;
        return slice.map((v: number, i: number) => `${(i / (slice.length - 1)) * 100},${40 - ((v - min) / range) * 36}`).join(' ');
    }, [priceHistory]);

    /* Alternatieve leveranciers met deze (of vergelijkbare) productnaam */
    const altSuppliers = useMemo(() => {
        const groups: Record<string, { name: string; prijs: number; eenheid: string; datum: string }> = {};
        (supplierPrices || [])
            .filter((p: any) => p.product_naam && p.product_naam.toLowerCase().includes(item.naam.toLowerCase()))
            .forEach((p: any) => {
                if (!groups[p.leverancier] || new Date(p.datum) > new Date(groups[p.leverancier].datum)) {
                    groups[p.leverancier] = { name: p.leverancier, prijs: Number(p.prijs), eenheid: p.eenheid, datum: p.datum };
                }
            });
        return Object.values(groups).sort((a, b) => a.prijs - b.prijs);
    }, [supplierPrices, item.naam]);
    const cheapest = altSuppliers[0]?.prijs;

    return (
        <>
            <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.55)', backdropFilter: 'blur(4px)', zIndex: 9998 }} />
            <aside style={{ position: 'fixed', right: 0, top: 0, height: '100vh', width: 640, maxWidth: '100vw', background: 'var(--color-bg-elevated)', borderLeft: '1px solid var(--border)', zIndex: 9999, boxShadow: '-20px 0 40px rgba(0,0,0,.4)', display: 'flex', flexDirection: 'column' }}>

                {/* Header */}
                <div style={{ padding: '20px 24px', borderBottom: '1px solid var(--border)', background: `linear-gradient(180deg, ${meta.color}15, transparent)`, position: 'relative' }}>
                    <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 2, background: `linear-gradient(90deg, transparent, ${meta.color}, transparent)` }} />
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                        <div style={{ minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6, flexWrap: 'wrap' }}>
                                <span style={{ padding: '2px 7px', borderRadius: 4, fontSize: 9, fontWeight: 700, letterSpacing: '.1em', background: `${meta.color}22`, color: meta.color, border: `1px solid ${meta.color}40` }}>{item.categorie.toUpperCase()}</span>
                                <span style={{ padding: '2px 7px', borderRadius: 4, fontSize: 9, fontWeight: 700, letterSpacing: '.08em', background: s.bg, color: s.color, border: `1px solid ${s.br}` }}>{s.label}</span>
                                {thtDays !== null && thtDays <= 3 && (
                                    <span style={{ padding: '2px 7px', borderRadius: 4, fontSize: 9, fontWeight: 700, letterSpacing: '.08em', background: 'rgba(245,158,11,.15)', color: 'var(--amber)', border: '1px solid rgba(245,158,11,.3)' }}>THT {thtDays}D</span>
                                )}
                            </div>
                            <div style={{ fontFamily: 'Outfit, sans-serif', fontSize: 26, fontWeight: 300, letterSpacing: '-.01em' }}>{item.naam}</div>
                            <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>per {item.unit} · leverancier: {item.supplier || '—'}</div>
                        </div>
                        <div style={{ display: 'flex', gap: 6 }}>
                            <a
                                href={`/voorraad/historie/${item.id}`}
                                title="Volledige audit-trail: mutaties + prijshistorie + marge-alerts"
                                style={{ width: 34, height: 34, borderRadius: 8, background: 'transparent', border: '1px solid var(--border)', color: 'var(--muted)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none' }}
                            >
                                <History size={15} />
                            </a>
                            <button onClick={onClose} style={{ width: 34, height: 34, borderRadius: 8, background: 'transparent', border: '1px solid var(--border)', color: 'var(--muted)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                <X size={16} />
                            </button>
                        </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 14, marginTop: 20 }}>
                        <div>
                            <Eyebrow>Huidige voorraad</Eyebrow>
                            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginTop: 4 }}>
                                <div style={{ fontFamily: 'Outfit, sans-serif', fontSize: 32, fontWeight: 300, color: s.color, fontVariantNumeric: 'tabular-nums', lineHeight: 1 }}>{item.current_stock}</div>
                                <div style={{ fontSize: 12, color: 'var(--muted)' }}>/ {par} {item.unit}</div>
                            </div>
                            <div style={{ marginTop: 8, display: 'flex', gap: 4 }}>
                                <button onClick={() => onAdjust(item, -1)} style={{ padding: '4px 10px', minWidth: 32, borderRadius: 6, background: 'transparent', border: '1px solid var(--border)', color: 'var(--text)', cursor: 'pointer' }}>−1</button>
                                <button onClick={() => onAdjust(item, +1)} style={{ padding: '4px 10px', minWidth: 32, borderRadius: 6, background: 'transparent', border: '1px solid var(--border)', color: 'var(--text)', cursor: 'pointer' }}>+1</button>
                            </div>
                        </div>
                        <div>
                            <Eyebrow><Hint tip="Hoeveel dagen je nog vooruit komt bij huidig dagelijks verbruik. Vereist `avg_daily` op het item.">Dekking</Hint></Eyebrow>
                            <div style={{ fontFamily: 'Outfit, sans-serif', fontSize: 32, fontWeight: 300, marginTop: 4, color: cov === Infinity ? 'var(--muted-light)' : cov < 3 ? 'var(--red)' : cov < 7 ? 'var(--amber)' : 'var(--text)', fontVariantNumeric: 'tabular-nums', lineHeight: 1 }}>
                                {cov === Infinity ? '∞' : `${cov.toFixed(1)}d`}
                            </div>
                            <div style={{ fontSize: 10, color: 'var(--muted)', marginTop: 8 }}>~{Number(item.avg_daily || 0)}/dag verbruik</div>
                        </div>
                        <div>
                            <Eyebrow>Voorraadwaarde</Eyebrow>
                            <div style={{ fontFamily: 'Outfit, sans-serif', fontSize: 32, fontWeight: 300, color: GOLD, marginTop: 4, fontVariantNumeric: 'tabular-nums', lineHeight: 1 }}>{fmt(stockValue(item))}</div>
                            <div style={{ fontSize: 10, color: 'var(--muted)', marginTop: 8 }}>à {fmt(item.purchase_price || 0)} / {item.unit}</div>
                        </div>
                    </div>

                    {item.used_in && item.used_in.length > 0 && (
                        <div style={{ marginTop: 16, padding: '8px 12px', borderRadius: 8, background: 'rgba(234,183,80,.05)', border: '1px solid rgba(234,183,80,.18)', fontSize: 11, color: GOLD, display: 'flex', alignItems: 'center', gap: 8 }}>
                            <LinkIcon size={11} />
                            <span>Gebruikt in: <strong style={{ color: 'var(--text)' }}>{item.used_in.join(' · ')}</strong></span>
                        </div>
                    )}
                </div>

                {/* Tabs */}
                <div style={{ display: 'flex', gap: 4, padding: '10px 18px 0', borderBottom: '1px solid var(--border)' }}>
                    {([
                        { id: 'prijs' as const, label: 'Prijshistorie', Icon: LineChart },
                        { id: 'leveranciers' as const, label: `Leveranciers (${altSuppliers.length})`, Icon: Store },
                        { id: 'verbruik' as const, label: `Verbruik (${recipesUsing.length})`, Icon: Activity },
                        { id: 'log' as const, label: `Audit log (${movements.length})`, Icon: History },
                    ]).map(t => (
                        <button key={t.id} onClick={() => setTab(t.id)}
                            style={{
                                padding: '8px 14px', background: 'transparent', border: 'none',
                                borderBottom: `2px solid ${tab === t.id ? GOLD : 'transparent'}`,
                                color: tab === t.id ? 'var(--text)' : 'var(--muted)',
                                cursor: 'pointer', fontSize: 12, fontWeight: 600,
                                display: 'flex', alignItems: 'center', gap: 6, transition: '.15s',
                            }}>
                            <t.Icon size={12} />
                            {t.label}
                        </button>
                    ))}
                </div>

                {/* Tab content */}
                <div style={{ flex: 1, overflow: 'auto', padding: 22 }}>
                    {tab === 'prijs' && (
                        <div>
                            {/* Bon-prijshistorie — gevuld door /api/bon-process bij elke verwerkte bon */}
                            {bonPriceHistory && bonPriceHistory.length > 0 && (
                                <div style={{ marginBottom: 24 }}>
                                    <Eyebrow style={{ color: 'var(--green)' }}>Inkoopprijs uit verwerkte bonnen ({bonPriceHistory.length})</Eyebrow>
                                    {(() => {
                                        const sorted = bonPriceHistory.slice().sort((a, b) => a.datum.localeCompare(b.datum));
                                        const last = sorted[sorted.length - 1];
                                        const first = sorted[0];
                                        const trendPct = first.unit_price > 0 ? ((last.unit_price - first.unit_price) / first.unit_price) * 100 : 0;
                                        return (
                                            <>
                                                <div style={{ marginTop: 8, padding: 12, border: '1px solid rgba(34,197,94,.25)', borderRadius: 10, background: 'rgba(34,197,94,.05)' }}>
                                                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--muted)', marginBottom: 4 }}>
                                                        <span>Laatste inkoop {last.datum}</span>
                                                        <span style={{ color: trendPct > 5 ? 'var(--red)' : trendPct < -5 ? 'var(--green)' : 'var(--muted)' }}>
                                                            {trendPct === 0 ? '—' : (trendPct > 0 ? '+' : '') + trendPct.toFixed(1) + '% vs eerste'}
                                                        </span>
                                                    </div>
                                                    <div style={{ fontSize: 18, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                                                        {fmt(Number(last.unit_price))} <span style={{ fontSize: 11, color: 'var(--muted)' }}>/ {last.unit || item.unit}</span>
                                                    </div>
                                                </div>
                                                <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                                                    {sorted.slice().reverse().slice(0, 8).map(p => (
                                                        <div key={p.id} style={{ display: 'grid', gridTemplateColumns: '90px 1fr auto', gap: 12, padding: '6px 10px', border: '1px solid var(--border)', borderRadius: 6, fontSize: 11 }}>
                                                            <span style={{ color: 'var(--muted)' }}>{p.datum}</span>
                                                            <span style={{ color: 'var(--muted-light)', fontSize: 10, alignSelf: 'center' }}>{p.source}</span>
                                                            <span style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{fmt(Number(p.unit_price))}</span>
                                                        </div>
                                                    ))}
                                                </div>
                                            </>
                                        );
                                    })()}
                                </div>
                            )}

                            <Eyebrow>Prijshistorie uit Price Intelligence</Eyebrow>
                            {priceHistory.length === 0 ? (
                                <div style={{ marginTop: 16, padding: 20, textAlign: 'center', color: 'var(--muted)', fontSize: 12, border: '1px dashed var(--border)', borderRadius: 10 }}>
                                    <Info size={20} style={{ color: 'var(--muted-light)', marginBottom: 6 }} />
                                    <div>{bonPriceHistory && bonPriceHistory.length > 0 ? 'Geen extra Price Intelligence-data — bovenstaande inkoopprijs uit bonnen is leidend.' : 'Nog geen prijsdata voor dit product.'}</div>
                                    <div style={{ fontSize: 11, marginTop: 6 }}>{bonPriceHistory && bonPriceHistory.length > 0 ? '' : <>Verwerk bonnen via <a href="/inkoop" style={{ color: GOLD, textDecoration: 'underline' }}>Inkoop</a> of importeer prijslijsten in <a href="/price-intelligence" style={{ color: GOLD, textDecoration: 'underline' }}>Price Intelligence</a> om trends te zien.</>}</div>
                                </div>
                            ) : (
                                <>
                                    {sparkPoints && (
                                        <div style={{ marginTop: 12, padding: 12, border: '1px solid var(--border)', borderRadius: 10, background: 'var(--color-bg-deep)' }}>
                                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, fontSize: 11, color: 'var(--muted)' }}>
                                                <span>Trend laatste {Math.min(12, priceHistory.length)} prijs-noteringen</span>
                                                <span style={{ fontVariantNumeric: 'tabular-nums', color: 'var(--text)' }}>{fmt(Number(priceHistory[priceHistory.length - 1].prijs))}</span>
                                            </div>
                                            <svg width="100%" height="40" viewBox="0 0 100 40" preserveAspectRatio="none">
                                                <polyline points={sparkPoints} fill="none" stroke={GOLD} strokeWidth="1.5" />
                                            </svg>
                                        </div>
                                    )}
                                    <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                                        {priceHistory.slice().reverse().map((p: any, i: number) => (
                                            <div key={i} style={{ display: 'grid', gridTemplateColumns: 'auto 1fr auto', gap: 12, alignItems: 'center', padding: '8px 12px', border: '1px solid var(--border)', borderRadius: 8 }}>
                                                <div style={{ width: 6, height: 6, borderRadius: 1, background: supplierColor(p.leverancier) }} />
                                                <div>
                                                    <div style={{ fontSize: 12, fontWeight: 500 }}>{p.leverancier}</div>
                                                    <div style={{ fontSize: 10, color: 'var(--muted)' }}>{p.datum}</div>
                                                </div>
                                                <div style={{ fontSize: 13, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{fmt(Number(p.prijs))} <span style={{ fontSize: 10, color: 'var(--muted)' }}>/ {p.eenheid}</span></div>
                                            </div>
                                        ))}
                                    </div>
                                </>
                            )}
                        </div>
                    )}

                    {tab === 'leveranciers' && (
                        <div>
                            <Eyebrow>Leverancier-vergelijking</Eyebrow>
                            {altSuppliers.length === 0 ? (
                                <div style={{ marginTop: 16, padding: 20, textAlign: 'center', color: 'var(--muted)', fontSize: 12, border: '1px dashed var(--border)', borderRadius: 10 }}>
                                    Nog geen vergelijkingsdata. Upload prijslijsten van meerdere leveranciers in Price Intelligence.
                                </div>
                            ) : (
                                <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                                    {altSuppliers.map((a, i) => {
                                        const diffPct = cheapest ? ((a.prijs - cheapest) / cheapest) * 100 : 0;
                                        return (
                                            <div key={a.name} style={{
                                                display: 'grid', gridTemplateColumns: 'auto 1fr auto auto', gap: 12, alignItems: 'center',
                                                padding: '10px 12px', border: `1px solid ${i === 0 ? `${GOLD}66` : 'var(--border)'}`, borderRadius: 8,
                                                background: i === 0 ? `${GOLD}10` : 'transparent',
                                            }}>
                                                <div style={{ width: 8, height: 8, borderRadius: 2, background: supplierColor(a.name) }} />
                                                <div>
                                                    <div style={{ fontSize: 12, fontWeight: 600 }}>{a.name} {i === 0 && <span style={{ marginLeft: 6, fontSize: 9, color: GOLD, letterSpacing: '.1em' }}>GOEDKOOPST</span>}</div>
                                                    <div style={{ fontSize: 10, color: 'var(--muted)' }}>{a.datum}</div>
                                                </div>
                                                <div style={{ fontSize: 13, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{fmt(a.prijs)} <span style={{ fontSize: 10, color: 'var(--muted)' }}>/ {a.eenheid}</span></div>
                                                <div style={{ fontSize: 11, color: diffPct === 0 ? 'var(--green)' : 'var(--red)', fontVariantNumeric: 'tabular-nums', minWidth: 50, textAlign: 'right' }}>
                                                    {diffPct === 0 ? '—' : `+${formatPercent(diffPct)}`}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    )}

                    {tab === 'verbruik' && (
                        <div>
                            <Eyebrow>Gebruikt in recepten</Eyebrow>
                            {recipesUsing.length === 0 ? (
                                <div style={{ marginTop: 16, padding: 20, textAlign: 'center', color: 'var(--muted)', fontSize: 12, border: '1px dashed var(--border)', borderRadius: 10 }}>
                                    Dit product wordt nog niet gebruikt in een recept.
                                </div>
                            ) : (
                                <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                                    {recipesUsing.map((r: any) => (
                                        <a key={r.id} href={`/recepten?id=${r.id}`} style={{
                                            display: 'grid', gridTemplateColumns: 'auto 1fr auto', gap: 12, alignItems: 'center',
                                            padding: '10px 12px', border: '1px solid var(--border)', borderRadius: 8, textDecoration: 'none', color: 'var(--text)',
                                        }}>
                                            <ChefHat size={14} style={{ color: 'var(--purple)' }} />
                                            <div>
                                                <div style={{ fontSize: 12, fontWeight: 500 }}>{r.naam}</div>
                                                <div style={{ fontSize: 10, color: 'var(--muted)' }}>{r.porties} porties</div>
                                            </div>
                                            <ChevronRight size={14} style={{ color: 'var(--muted)' }} />
                                        </a>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}

                    {tab === 'log' && (
                        <div>
                            <Eyebrow>Audit log — alle voorraad-mutaties</Eyebrow>
                            {movements.length === 0 ? (
                                <div style={{ marginTop: 16, padding: 20, textAlign: 'center', color: 'var(--muted)', fontSize: 12, border: '1px dashed var(--border)', borderRadius: 10 }}>
                                    Nog geen mutaties geregistreerd. Tellingen, verbruik en ontvangsten verschijnen hier automatisch.
                                </div>
                            ) : (
                                <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
                                    {movements.slice().sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()).slice(0, 50).map(m => {
                                        const tone = m.type === 'usage' ? 'var(--red)' : (m.type === 'receive' || m.type === 'productie') ? 'var(--green)' : m.type === 'count' ? GOLD : 'var(--muted)';
                                        return (
                                            <div key={m.id} style={{ display: 'grid', gridTemplateColumns: 'auto 1fr auto', gap: 10, alignItems: 'center', padding: '8px 12px', border: '1px solid var(--border)', borderRadius: 8 }}>
                                                <div style={{ width: 6, height: 6, borderRadius: 1, background: tone }} />
                                                <div>
                                                    <div style={{ fontSize: 12, fontWeight: 500, textTransform: 'capitalize' }}>{m.type}{m.note ? ` · ${m.note}` : ''}</div>
                                                    <div style={{ fontSize: 10, color: 'var(--muted)' }}>{new Date(m.created_at).toLocaleString('nl-NL')}{m.by_user ? ` · ${m.by_user}` : ''}</div>
                                                </div>
                                                <div style={{ fontSize: 13, fontWeight: 600, color: tone, fontVariantNumeric: 'tabular-nums' }}>
                                                    {m.qty > 0 ? '+' : ''}{m.qty} {item.unit}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    )}
                </div>

                {/* Footer */}
                <div style={{ padding: 16, borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', background: 'var(--color-bg-deep)' }}>
                    <BtnGhost icon={Edit3} onClick={onEdit}>Bewerken</BtnGhost>
                    <div style={{ display: 'flex', gap: 8 }}>
                        {s.key === 'low' || s.key === 'out' ? <Pill variant="danger">Onder par · bestel bij</Pill> : null}
                    </div>
                </div>
            </aside>
        </>
    );
}

/* ═══════════════════════════════════════════════════════════════════
   ADD ITEM MODAL — met AI-assistent tab
   ═══════════════════════════════════════════════════════════════════ */
function AddItemModal({ onClose, onSave, leveranciers }: { onClose: () => void; onSave: (data: any) => void; leveranciers: any[] }) {
    const [tab, setTab] = useState<'ai' | 'manual'>('ai');
    const [aiInput, setAiInput] = useState('');
    const [aiBusy, setAiBusy] = useState(false);
    const [aiResult, setAiResult] = useState<any>(null);
    const [form, setForm] = useState<any>({
        naam: '', categorie: 'Vlees', current_stock: 0, min_stock: 0, par_level: 0,
        unit: 'kg', purchase_price: 0, supplier: '', leverancier_id: null, order_pack_qty: null, derving_pct: null, tht: '', avg_daily: 0,
    });

    async function aiAssist() {
        if (!aiInput.trim()) return;
        setAiBusy(true);
        try {
            const prompt = `Een gebruiker tikt: "${aiInput}". Stel voor (alleen JSON, geen uitleg):
{
  "naam": "korte productnaam (2-5 woorden)",
  "categorie": "een van: Vlees, Vis, Groenten, Zuivel, Kruiden, Sauzen, Dranken, Brood, Hout, Overig",
  "unit": "logische eenheid (kg, stuks, fles, doos, krat, etc.)",
  "par_level": 10,
  "min_stock": 5,
  "supplier": "veldwaarde of leeg",
  "purchase_price": 0
}`;
            const res = await fetch('/api/voorraad-ai', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ question: prompt, snapshot: '' }),
            });
            const body = await res.json();
            const text = body.text || '';
            const cleaned = text.replace(/```json|```/g, '').trim();
            const parsed = JSON.parse(cleaned);
            setAiResult(parsed);
            setForm((f: any) => ({ ...f, ...parsed }));
        } catch {
            setAiResult({ error: 'Kon AI-suggestie niet verwerken' });
        }
        setAiBusy(false);
    }

    function submit() {
        if (!form.naam?.trim()) return;
        onSave(form);
    }

    return (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.6)', backdropFilter: 'blur(4px)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }} onClick={onClose}>
            <div onClick={e => e.stopPropagation()} style={{
                width: 600, maxHeight: '90vh', overflow: 'auto', background: 'var(--color-bg-elevated)',
                border: '1px solid var(--border)', borderRadius: 16, position: 'relative',
            }}>
                <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 2, background: `linear-gradient(90deg, transparent, ${GOLD}, transparent)` }} />

                <div style={{ padding: '20px 24px', borderBottom: '1px solid var(--border)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div>
                            <Eyebrow>Nieuw product toevoegen</Eyebrow>
                            <div style={{ fontFamily: 'Outfit, sans-serif', fontSize: 22, fontWeight: 300, marginTop: 4 }}>Voeg item aan voorraad toe</div>
                        </div>
                        <button onClick={onClose} aria-label="Sluiten" style={{ width: 34, height: 34, borderRadius: 8, background: 'transparent', border: '1px solid var(--border)', color: 'var(--muted)', cursor: 'pointer' }}><X size={16} /></button>
                    </div>
                    <div style={{ display: 'flex', gap: 4, marginTop: 16 }}>
                        {[{ id: 'ai' as const, label: 'AI-assistent', Icon: Sparkles }, { id: 'manual' as const, label: 'Handmatig', Icon: Edit3 }].map(t => (
                            <button key={t.id} onClick={() => setTab(t.id)}
                                style={{
                                    padding: '6px 12px', borderRadius: 6, border: 'none',
                                    background: tab === t.id ? `linear-gradient(180deg, ${GOLD}, #9e781c)` : 'transparent',
                                    color: tab === t.id ? '#0c0b09' : 'var(--muted)',
                                    fontWeight: 600, fontSize: 11, cursor: 'pointer',
                                    display: 'inline-flex', alignItems: 'center', gap: 6,
                                }}>
                                <t.Icon size={12} /> {t.label}
                            </button>
                        ))}
                    </div>
                </div>

                <div style={{ padding: 24 }}>
                    {tab === 'ai' && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                            <div style={{ padding: 12, borderRadius: 10, background: `${GOLD}10`, border: `1px solid ${GOLD}33`, fontSize: 12, lineHeight: 1.5, color: 'var(--muted)' }}>
                                <Sparkles size={12} style={{ color: GOLD, marginRight: 4 }} />
                                Beschrijf het product kort. AI vult <strong style={{ color: 'var(--text)' }}>categorie, eenheid, par-level en leverancier</strong> automatisch in.
                            </div>
                            <div>
                                <Eyebrow style={{ marginBottom: 6 }}>Wat wil je toevoegen?</Eyebrow>
                                <textarea value={aiInput} onChange={e => setAiInput(e.target.value)} rows={3}
                                    placeholder='Bv. "5kg gerookte zalmfilet voor sushi-bar"'
                                    style={{ width: '100%', padding: 12, borderRadius: 8, background: 'var(--color-bg-deep)', border: '1px solid var(--border)', color: 'var(--text)', fontSize: 13, resize: 'none', lineHeight: 1.5, outline: 'none', fontFamily: 'inherit' }} />
                            </div>
                            <BtnPrimary icon={Sparkles} right={ArrowUpRight} onClick={aiAssist} disabled={aiBusy} style={{ width: '100%', justifyContent: 'center' }}>
                                {aiBusy ? 'AI denkt…' : 'AI vult voor mij in'}
                            </BtnPrimary>
                            {aiResult && !aiResult.error && (
                                <div style={{ padding: 14, borderRadius: 10, background: 'rgba(34,197,94,.06)', border: '1px solid rgba(34,197,94,.25)' }}>
                                    <Eyebrow style={{ color: 'var(--green)', marginBottom: 8 }}>AI-suggestie · gevuld in formulier</Eyebrow>
                                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
                                        <div><span style={{ color: 'var(--muted)' }}>Naam:</span> <strong>{aiResult.naam}</strong></div>
                                        <div><span style={{ color: 'var(--muted)' }}>Categorie:</span> {aiResult.categorie}</div>
                                        <div><span style={{ color: 'var(--muted)' }}>Eenheid:</span> {aiResult.unit}</div>
                                        <div><span style={{ color: 'var(--muted)' }}>Par-level:</span> {aiResult.par_level} {aiResult.unit}</div>
                                        <div><span style={{ color: 'var(--muted)' }}>Leverancier:</span> {aiResult.supplier || '—'}</div>
                                    </div>
                                    <div style={{ marginTop: 10 }}>
                                        <BtnGhost icon={Edit3} onClick={() => setTab('manual')}>Bekijk & pas aan</BtnGhost>
                                    </div>
                                </div>
                            )}
                            {aiResult?.error && (
                                <div style={{ padding: 12, borderRadius: 8, background: 'rgba(239,68,68,.1)', border: '1px solid rgba(239,68,68,.3)', color: 'var(--red)', fontSize: 12 }}>{aiResult.error}</div>
                            )}
                        </div>
                    )}

                    {tab === 'manual' && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                            <Field label="Productnaam">
                                <input value={form.naam} onChange={e => setForm({ ...form, naam: e.target.value })} placeholder="Bv. Brisket Angus" style={inputStyle} />
                            </Field>
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                                <Field label="Categorie">
                                    <select value={form.categorie} onChange={e => setForm({ ...form, categorie: e.target.value })} style={inputStyle}>
                                        {CATEGORIEEN.map(c => <option key={c} value={c}>{c}</option>)}
                                    </select>
                                </Field>
                                <Field label="Eenheid">
                                    <select value={form.unit} onChange={e => setForm({ ...form, unit: e.target.value })} style={inputStyle}>
                                        {EENHEDEN.map(u => <option key={u} value={u}>{u}</option>)}
                                    </select>
                                </Field>
                            </div>
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
                                <Field label="Huidig">
                                    <input type="number" step="0.1" value={form.current_stock} onChange={e => setForm({ ...form, current_stock: parseFloat(e.target.value) || 0 })} style={inputStyle} />
                                </Field>
                                <Field label="Bestelpunt">
                                    <input type="number" step="0.1" value={form.min_stock} onChange={e => setForm({ ...form, min_stock: parseFloat(e.target.value) || 0 })} style={inputStyle} />
                                </Field>
                                <Field label="Par-level">
                                    <input type="number" step="0.1" value={form.par_level} onChange={e => setForm({ ...form, par_level: parseFloat(e.target.value) || 0 })} style={inputStyle} />
                                </Field>
                            </div>
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                                <Field label="Inkoopprijs (€)">
                                    <input type="number" step="0.01" value={form.purchase_price} onChange={e => setForm({ ...form, purchase_price: parseFloat(e.target.value) || 0 })} style={inputStyle} />
                                </Field>
                                <Field label="Leverancier">
                                    <select value={form.leverancier_id ?? ''} onChange={e => {
                                        const id = e.target.value ? Number(e.target.value) : null;
                                        const lev = (leveranciers || []).find((l: any) => l.id === id);
                                        setForm({ ...form, leverancier_id: id, supplier: lev ? lev.naam : '' });
                                    }} style={inputStyle}>
                                        <option value="">Kies leverancier…</option>
                                        {(leveranciers || []).map((l: any) => <option key={l.id} value={l.id}>{l.naam}</option>)}
                                    </select>
                                </Field>
                            </div>
                            <Field label="Bestel per (altijd afronden op)">
                                <input type="number" step="1" min="0" value={form.order_pack_qty ?? ''}
                                    onChange={e => setForm({ ...form, order_pack_qty: e.target.value ? parseFloat(e.target.value) : null })}
                                    placeholder={`bv. 100 — leeg = geen afronding`} style={inputStyle} />
                            </Field>
                            <Field label="Extra marge / derving (%)">
                                <input type="number" step="1" min="0" max="100" value={form.derving_pct ?? ''}
                                    onChange={e => setForm({ ...form, derving_pct: e.target.value ? parseFloat(e.target.value) : null })}
                                    placeholder={`leeg = standaard 10%`} style={inputStyle} />
                            </Field>
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                                <Field label="THT (optioneel)">
                                    <input type="date" value={form.tht || ''} onChange={e => setForm({ ...form, tht: e.target.value })} style={inputStyle} />
                                </Field>
                                <Field label="Gem. dagverbruik">
                                    <input type="number" step="0.1" value={form.avg_daily} onChange={e => setForm({ ...form, avg_daily: parseFloat(e.target.value) || 0 })} style={inputStyle} />
                                </Field>
                            </div>
                        </div>
                    )}
                </div>

                <div style={{ padding: 16, borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                    <BtnGhost onClick={onClose}>Annuleren</BtnGhost>
                    <BtnPrimary icon={Save} onClick={submit}>Toevoegen</BtnPrimary>
                </div>
            </div>
        </div>
    );
}

const inputStyle: React.CSSProperties = {
    width: '100%', padding: '8px 12px', height: 36, borderRadius: 8,
    background: 'var(--color-bg-deep)', border: '1px solid var(--border)',
    color: 'var(--text)', fontSize: 13, outline: 'none', fontFamily: 'inherit',
};

function Field({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <div>
            <Eyebrow style={{ marginBottom: 6 }}>{label}</Eyebrow>
            {children}
        </div>
    );
}

/* ═══════════════════════════════════════════════════════════════════
   EDIT ITEM VIEW — full-page form (uitgebreid met nieuwe velden)
   ═══════════════════════════════════════════════════════════════════ */
function EditItemView({ editForm, setEditForm, editing, recepten, leveranciers, onSave, onDelete, onClose }: any) {
    function setField(k: string, v: any) { setEditForm({ ...editForm, [k]: v }); }
    const stockVal = (editForm.current_stock || 0) * (editForm.purchase_price || 0);
    const isLow = (editForm.current_stock || 0) <= (editForm.min_stock || 0);
    const usedIn = editing !== 'new' ? (recepten || []).filter((r: any) =>
        (r.ingredienten || []).some((ing: any) => ing.naam && ing.naam.toLowerCase().includes((editForm.naam || '').toLowerCase()))
    ) : [];

    return (
        <Werkblad maat="smal">
            <WerkbladKop
                terug={{ label: 'Voorraad', onClick: onClose }}
                titel={editing === 'new' ? 'Nieuw item' : editForm.naam || 'Item bewerken'}
                actie={<Button icon={<Save size={14} />} onClick={onSave}>Opslaan</Button>}
                meer={editing !== 'new' ? [{ label: 'Verwijderen', icon: <Trash2 size={15} />, onClick: onDelete, gevaarlijk: true }] : undefined}
                uitleg={{
                    intro: 'Geef het product een naam en categorie en vul par-level en bestelpunt in.',
                    punten: [
                        { lead: 'Par-level', text: 'is wat je altijd op voorraad wilt hebben.' },
                        { lead: 'Bestelpunt', text: 'is de grens waaronder je een waarschuwing krijgt.' },
                    ],
                }}
            />

            <MetalCard style={{ padding: 20 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                    <Field label="Productnaam">
                        <input value={editForm.naam || ''} onChange={e => setField('naam', e.target.value)} style={inputStyle} />
                    </Field>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                        <Field label="Categorie">
                            <select value={editForm.categorie || 'Overig'} onChange={e => setField('categorie', e.target.value)} style={inputStyle}>
                                {CATEGORIEEN.map(c => <option key={c} value={c}>{c}</option>)}
                            </select>
                        </Field>
                        <Field label="Eenheid">
                            <select value={editForm.unit || 'kg'} onChange={e => setField('unit', e.target.value)} style={inputStyle}>
                                {EENHEDEN.map(u => <option key={u} value={u}>{u}</option>)}
                            </select>
                        </Field>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
                        <Field label="Huidige voorraad">
                            <input type="number" step="0.1" value={editForm.current_stock || 0} onChange={e => setField('current_stock', parseFloat(e.target.value) || 0)} style={inputStyle} />
                        </Field>
                        <Field label="Bestelpunt">
                            <input type="number" step="0.1" value={editForm.min_stock || 0} onChange={e => setField('min_stock', parseFloat(e.target.value) || 0)} style={inputStyle} />
                        </Field>
                        <Field label="Par-level">
                            <input type="number" step="0.1" value={editForm.par_level || 0} onChange={e => setField('par_level', parseFloat(e.target.value) || 0)} style={inputStyle} />
                        </Field>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                        <Field label="Inkoopprijs (€)">
                            <input type="number" step="0.01" value={editForm.purchase_price || 0} onChange={e => setField('purchase_price', parseFloat(e.target.value) || 0)} style={inputStyle} />
                        </Field>
                        <Field label="Leverancier">
                            <select value={editForm.leverancier_id ?? ''} onChange={e => {
                                const id = e.target.value ? Number(e.target.value) : null;
                                const lev = (leveranciers || []).find((l: any) => l.id === id);
                                setEditForm({ ...editForm, leverancier_id: id, supplier: lev ? lev.naam : (editForm.supplier || '') });
                            }} style={inputStyle}>
                                <option value="">Kies leverancier…</option>
                                {(leveranciers || []).map((l: any) => <option key={l.id} value={l.id}>{l.naam}</option>)}
                            </select>
                        </Field>
                    </div>
                    <Field label="Bestel per (altijd afronden op)">
                        <input type="number" step="1" min="0" value={editForm.order_pack_qty ?? ''}
                            onChange={e => setField('order_pack_qty', e.target.value ? parseFloat(e.target.value) : null)}
                            placeholder="bv. 100 — leeg = geen afronding" style={inputStyle} />
                    </Field>
                    <Field label="Extra marge / derving (%)">
                        <input type="number" step="1" min="0" max="100" value={editForm.derving_pct ?? ''}
                            onChange={e => setField('derving_pct', e.target.value ? parseFloat(e.target.value) : null)}
                            placeholder="leeg = standaard 10%" style={inputStyle} />
                    </Field>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                        <Field label="THT (optioneel)">
                            <input type="date" value={editForm.tht || ''} onChange={e => setField('tht', e.target.value || null)} style={inputStyle} />
                        </Field>
                        <Field label="Gem. dagverbruik">
                            <input type="number" step="0.1" value={editForm.avg_daily || 0} onChange={e => setField('avg_daily', parseFloat(e.target.value) || 0)} style={inputStyle} />
                        </Field>
                    </div>
                </div>

                {usedIn.length > 0 && (
                    <div style={{ marginTop: 18, padding: 12, borderRadius: 10, background: `${GOLD}10`, border: `1px solid ${GOLD}33` }}>
                        <Eyebrow>Gebruikt in {usedIn.length} recept(en)</Eyebrow>
                        <div style={{ marginTop: 6, fontSize: 12, color: 'var(--text)' }}>
                            {usedIn.map((r: any) => r.naam).join(' · ')}
                        </div>
                    </div>
                )}

                <div style={{ marginTop: 18, padding: 12, borderRadius: 10, background: isLow ? 'rgba(239,68,68,.1)' : 'var(--color-bg-deep)', border: `1px solid ${isLow ? 'rgba(239,68,68,.3)' : 'var(--border)'}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                        <div style={{ fontSize: 11, color: 'var(--muted)' }}>Voorraadwaarde nu</div>
                        <div style={{ fontFamily: 'Outfit, sans-serif', fontSize: 22, color: GOLD, fontVariantNumeric: 'tabular-nums' }}>{fmt(stockVal)}</div>
                    </div>
                    {isLow && <Pill variant="danger">Onder bestelpunt</Pill>}
                </div>
            </MetalCard>

            <div style={{ marginTop: 24, display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <Button variant="ghost" onClick={onClose}>Annuleren</Button>
                <Button icon={<Save size={14} />} onClick={onSave}>Opslaan</Button>
            </div>
        </Werkblad>
    );
}

/* ═══════════════════════════════════════════════════════════════════
   AI REPORT DRAWER
   ═══════════════════════════════════════════════════════════════════ */
function AIReportDrawer({ loading, report, inventory, onClose, onRegenerate }: { loading: boolean; report: string | null; inventory: InventoryItem[]; onClose: () => void; onRegenerate: () => void }) {
    return (
        <>
            <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.55)', backdropFilter: 'blur(4px)', zIndex: 9998 }} />
            <aside style={{ position: 'fixed', right: 0, top: 0, height: '100vh', width: 580, maxWidth: '100vw', background: 'var(--color-bg-elevated)', borderLeft: '1px solid var(--border)', zIndex: 9999, boxShadow: '-20px 0 40px rgba(0,0,0,.4)', display: 'flex', flexDirection: 'column' }}>
                <div style={{ padding: '20px 24px', borderBottom: '1px solid var(--border)', background: `linear-gradient(180deg, ${GOLD}15, transparent)`, position: 'relative' }}>
                    <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 2, background: `linear-gradient(90deg, transparent, ${GOLD}, transparent)` }} />
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div>
                            <Eyebrow style={{ color: GOLD }}>AI Voorraad-advies</Eyebrow>
                            <div style={{ fontFamily: 'Outfit, sans-serif', fontSize: 22, fontWeight: 300, marginTop: 4 }}>Gegenereerd advies-rapport</div>
                        </div>
                        <button onClick={onClose} aria-label="Sluiten" style={{ width: 34, height: 34, borderRadius: 8, background: 'transparent', border: '1px solid var(--border)', color: 'var(--muted)', cursor: 'pointer' }}><X size={16} /></button>
                    </div>
                </div>
                <div style={{ flex: 1, overflow: 'auto', padding: 24 }}>
                    {loading ? (
                        <div style={{ padding: 40, textAlign: 'center', color: 'var(--muted)' }}>
                            <Sparkles size={24} style={{ color: GOLD, marginBottom: 10 }} />
                            <div>De AI analyseert je voorraad…</div>
                        </div>
                    ) : (
                        <div style={{ fontSize: 13, lineHeight: 1.7, whiteSpace: 'pre-wrap' }}>
                            {report?.split('\n').map((line, i) => {
                                if (line.startsWith('## ')) return <h3 key={i} style={{ fontFamily: 'Outfit, sans-serif', fontWeight: 400, fontSize: 16, color: GOLD, marginTop: 18, marginBottom: 6 }}>{line.replace('## ', '')}</h3>;
                                if (line.startsWith('**') && line.endsWith('**')) return <strong key={i}>{line.replace(/\*\*/g, '')}</strong>;
                                if (line.startsWith('- ')) return <div key={i} style={{ marginLeft: 16 }}>• {line.replace(/\*\*/g, '').substring(2)}</div>;
                                return <div key={i}>{line.replace(/\*\*(.+?)\*\*/g, '$1')}</div>;
                            })}
                        </div>
                    )}
                    {/* De vraagbalk stond eerst schermbreed boven de lijst; hier is hij er als je hem zoekt. */}
                    {!loading && (
                        <div style={{ marginTop: 24, paddingTop: 18, borderTop: '1px solid var(--border)' }}>
                            <AIAssistantBar inventory={inventory} />
                        </div>
                    )}
                </div>
                <div style={{ padding: 16, borderTop: '1px solid var(--border)', display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                    <BtnGhost icon={Sparkles} onClick={onRegenerate}>Opnieuw genereren</BtnGhost>
                    <BtnPrimary icon={CheckCircle} onClick={onClose}>Sluiten</BtnPrimary>
                </div>
            </aside>
        </>
    );
}
