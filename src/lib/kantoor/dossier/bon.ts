/**
 * Het Bonnenkistje vanuit het kantoor: BON-01 t/m 06, in schaduw.
 *
 * Dit is het model van wat het kantoor met een bon doet. In schaduwmodus
 * schrijft het niets in de echte tabel bonnen: het legt vast wat het zou doen.
 * Archiveren raakt nooit voorraad of geld (besluit B8).
 */
import type { Lezing, Natelling } from './lees';

export interface Bon {
    id: string;
    dossierId: string;
    bronId: string;
    hash: string;
    leverancierId: string | null;
    datum: string | null;
    plek: 'inbox' | 'archief';
    gelezen: boolean;
    index: string[];
}

export type Categorie = { regel: number; categorie: string; herkomst: 'bevestigd' | 'ai_voorstel'; telt: boolean; reden?: string };

export class Bonnenkistje {
    bonnen: Bon[] = [];
    meldingen: string[] = [];

    /** BON-01: één onveranderde bron in de inbox; dezelfde bron opnieuw geeft geen tweede bon. */
    leg(b: { dossierId: string; bronId: string; hash: string; leverancierId: string | null; datum: string | null }): Bon {
        const er = this.bonnen.find((x) => x.bronId === b.bronId || x.hash === b.hash);
        if (er) return er;
        const bon: Bon = { id: `BON-${String(this.bonnen.length + 1).padStart(4, '0')}`, ...b, plek: 'inbox', gelezen: false, index: [] };
        bon.index = indexVan(bon, null);
        this.bonnen.push(bon);
        return bon;
    }

    /** BON-02: vindbaar op leverancier, maand en productnamen uit de gelezen regels. */
    lees(bonId: string, l: Lezing): Bon {
        const b = this.bonnen.find((x) => x.id === bonId)!;
        b.gelezen = true;
        b.index = indexVan(b, l);
        return b;
    }

    zoek(woord: string): Bon[] {
        const w = woord.toLowerCase();
        return this.bonnen.filter((b) => b.index.some((i) => i.includes(w)));
    }

    /** BON-05: gelezen en de som sluit → vanzelf naar het archief. Verandert de voorraad nooit. */
    archiveer(bonId: string, natelling: Natelling): Bon {
        const b = this.bonnen.find((x) => x.id === bonId)!;
        if (b.gelezen && natelling.sluit) b.plek = 'archief';
        return b;
    }

    /** BON-06: het opgehaalde bestand moet hetzelfde kenmerk hebben als het origineel. */
    controleer(bonId: string, opgehaald: { hash: string } | null): { ok: boolean; herstel: string | null } {
        const b = this.bonnen.find((x) => x.id === bonId)!;
        if (!opgehaald) { const m = `bon ${b.id} is niet te openen: herstel nodig, dossier ${b.dossierId} blijft open`; this.meldingen.push(m); return { ok: false, herstel: m }; }
        if (opgehaald.hash !== b.hash) { const m = `bon ${b.id} wijkt af van het origineel`; this.meldingen.push(m); return { ok: false, herstel: m }; }
        return { ok: true, herstel: null };
    }
}

function indexVan(b: Pick<Bon, 'leverancierId' | 'datum'>, l: Lezing | null): string[] {
    const uit = [b.leverancierId ?? '', (b.datum ?? '').slice(0, 7)].filter(Boolean).map((s) => s.toLowerCase());
    for (const r of l?.regels ?? []) if (r.omschrijving) uit.push(r.omschrijving.toLowerCase());
    return uit;
}

/**
 * BON-03: eerst de eerder bevestigde categorie voor dit leveranciersartikel.
 * Anders een AI-voorstel dat pas meetelt na bevestiging.
 */
export function rubriceer(
    regels: { nr: number; leverancierscode: string | null; omschrijving: string }[],
    bevestigd: Map<string, string>,
    ai: ((omschrijving: string) => { categorie: string; reden: string }) | null,
): Categorie[] {
    return regels.map((r) => {
        const k = r.leverancierscode ? bevestigd.get(r.leverancierscode) : undefined;
        if (k) return { regel: r.nr, categorie: k, herkomst: 'bevestigd', telt: true };
        if (!ai) return { regel: r.nr, categorie: '', herkomst: 'ai_voorstel', telt: false, reden: 'geen eerdere categorie en geen AI: wacht' };
        const v = ai(r.omschrijving);
        return { regel: r.nr, categorie: v.categorie, herkomst: 'ai_voorstel', telt: false, reden: v.reden };
    });
}
