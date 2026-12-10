// Het opgeslagen gesprek → bubbels op de telefoon. Thinking, tijdregels en
// tool-resultaten zie je niet; recepten en kaartjes worden herbouwd.
import type Anthropic from '@anthropic-ai/sdk';
import { BON_HERKEN, type BonKaart, type GmailKaart, type ReceptBron, type ReceptKaart, type VoorstelKaart } from './kaarten';

export type VoorstelStatus = 'open' | 'bezig' | 'uitgevoerd' | 'mislukt';
export type KaartWeergave = ReceptKaart | BonKaart | GmailKaart | (VoorstelKaart & { status: VoorstelStatus; uitslag?: string });
export interface Weergave { rol: 'jij' | 'souschef'; tekst: string; foto: boolean; kaarten: KaartWeergave[] }

const blokken = (m: Anthropic.MessageParam): Anthropic.ContentBlockParam[] =>
    typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : m.content;

function json(t: unknown): Record<string, unknown> | null {
    const s = typeof t === 'string' ? t : Array.isArray(t) ? t.map((b) => (b as { text?: string }).text ?? '').join('') : '';
    try { const v = JSON.parse(s); return v && typeof v === 'object' ? v : null; } catch { return null; }
}

export function naarWeergave(berichten: Anthropic.MessageParam[], statussen: Record<string, { status: VoorstelStatus; tekst?: string }>): Weergave[] {
    const uit: Weergave[] = [];
    const gebruik = new Map<string, Anthropic.ToolUseBlockParam>();
    const souschef = (): Weergave => {
        const laatste = uit.at(-1);
        if (laatste?.rol === 'souschef') return laatste;
        const nieuw: Weergave = { rol: 'souschef', tekst: '', foto: false, kaarten: [] };
        uit.push(nieuw);
        return nieuw;
    };
    for (const m of berichten) {
        const b = blokken(m);
        if (m.role === 'assistant') {
            for (const x of b) {
                if (x.type === 'text' && x.text.trim()) { const s = souschef(); s.tekst = s.tekst ? `${s.tekst}\n\n${x.text}` : x.text; }
                if (x.type === 'tool_use') gebruik.set(x.id, x);
            }
            continue;
        }
        const resultaten = b.filter((x): x is Anthropic.ToolResultBlockParam => x.type === 'tool_result');
        if (resultaten.length) {
            for (const r of resultaten) {
                const g = gebruik.get(r.tool_use_id);
                if (!g || r.is_error) continue;
                const v = json(r.content);
                if (!v) continue;
                if (g.name === 'recept' && Array.isArray(v.stappen)) {
                    const inp = g.input as { id: string; bron: ReceptBron };
                    souschef().kaarten.push({ soort: 'recept', id: inp.id, bron: inp.bron, naam: String(v.naam ?? ''), ondertitel: (v.ondertitel as string) ?? null, ingredienten: (v.ingredienten as string[]) ?? [], stappen: v.stappen as ReceptKaart['stappen'] });
                } else if (v.gekoppeld === false && (v.reden === 'niet_gekoppeld' || v.reden === 'verlopen')) {
                    souschef().kaarten.push({ soort: 'gmail', reden: v.reden });
                } else if (g.name.startsWith('stel_') && v.kaart && typeof v.kaart === 'object') {
                    const k = v.kaart as VoorstelKaart;
                    const st = statussen[k.voorstelId];
                    souschef().kaarten.push({ ...k, status: st?.status ?? 'open', ...(st?.tekst ? { uitslag: st.tekst } : {}) });
                }
            }
            continue;
        }
        const alle = b.filter((x): x is Anthropic.TextBlockParam => x.type === 'text').map((x) => x.text);
        const bon = alle.find((t) => t.startsWith(BON_HERKEN));
        const teksten = alle.filter((t) => !t.startsWith('Nu: ') && !t.startsWith(BON_HERKEN));
        uit.push({ rol: 'jij', tekst: teksten.join('\n'), foto: !!bon || b.some((x) => x.type === 'image'), kaarten: [] });
        /* Een bonnetje: het kaartje hoort bij het antwoord dat erna komt. */
        if (bon) { const k = json(bon.slice(bon.indexOf('{'))); if (k?.soort === 'bon') souschef().kaarten.push(k as unknown as BonKaart); }
    }
    return uit;
}

/**
 * De bestelkaartjes die "Alles klopt" mag bevestigen: nog open (of eerder
 * mislukt), Ja kan, niet aan het aanpassen en niet al gedaan. In volgorde van
 * het gesprek; ook als een voorstel twee keer in beeld staat maar één keer.
 */
export function openBestelKaartjes(
    berichten: { kaarten: KaartWeergave[] }[],
    staat: Record<string, 'open' | 'bewerken' | 'klaar'>,
): string[] {
    const uit: string[] = [];
    for (const b of berichten) {
        for (const k of b.kaarten) {
            if (k.soort !== 'voorstel' || k.type !== 'bestelling') continue;
            if (k.status !== 'open' && k.status !== 'mislukt') continue;
            if (!k.kanBevestigen || (staat[k.voorstelId] ?? 'open') !== 'open') continue;
            if (!uit.includes(k.voorstelId)) uit.push(k.voorstelId);
        }
    }
    return uit;
}
