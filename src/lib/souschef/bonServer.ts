// Eén weg naar het bonnenkistje, voor de knop Bonnetje én voor een factuur uit de mail.
// Geen eigen bonnenlezer: dezelfde uitlezing (/api/bonnen/extract) en hetzelfde bewaren
// (/api/bonnen/commit) als op /bonnen. Die lezen de ingelogde gebruiker uit de cookies.
import 'server-only';
import { NextRequest } from 'next/server';
import { POST as leesBon } from '@/app/api/bonnen/extract/route';
import { POST as bewaarBon } from '@/app/api/bonnen/commit/route';
import { leesBon as leesMetContext, type BonContext } from '@/lib/server/bonExtract';
import { bewaarBon as bewaarMetContext } from '@/lib/server/bonCommit';
import { commitBody, naCommit, naExtract, type BonKaart, type Stap, type Uitlezing } from './bon';

export type BonUitkomst = { soort: 'klaar'; kaart: BonKaart } | { soort: 'fout'; fout: string };

const intern = (pad: string, body: unknown) => new NextRequest(new URL(pad, 'http://intern'), {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

/** Alleen uitlezen, nog niets bewaren. bestand = data-URL (jpeg/png/webp/pdf). */
export async function leesBonUit(bestand: string, naam?: string): Promise<Stap> {
    const pdf = bestand.startsWith('data:application/pdf');
    const r1 = await leesBon(intern('/api/bonnen/extract', { source_type: pdf ? 'pdf' : 'camera', file_data_url: bestand, filename: naam }));
    return naExtract(r1.status, await r1.json().catch(() => null));
}

/** Een al uitgelezen bon in het kistje zetten (zelfde bewaren als /bonnen). */
export async function bewaarGelezenBon(extract: Uitlezing, bestand: string, naam?: string): Promise<BonUitkomst> {
    const r2 = await bewaarBon(intern('/api/bonnen/commit', commitBody(extract, { dataUrl: bestand, naam })));
    return naCommit(extract, r2.status, await r2.json().catch(() => null));
}

/** Uitlezen en bewaren in één keer. */
export async function zetBonInKistje(bestand: string, naam?: string): Promise<BonUitkomst> {
    const stap = await leesBonUit(bestand, naam);
    if (stap.soort !== 'lees') return stap;
    return bewaarGelezenBon(stap.extract, bestand, naam);
}

/** Dezelfde bonnenlezer zonder ingelogde gebruiker, voor de ochtendronde: wie het is komt van de aanroeper. */
export function bonnenlezerVoor(ctx: BonContext) {
    return {
        async lees(bestand: string, naam?: string): Promise<Stap> {
            const r = await leesMetContext({ source_type: bestand.startsWith('data:application/pdf') ? 'pdf' : 'camera', file_data_url: bestand, filename: naam }, ctx);
            return naExtract(r.status, await r.json().catch(() => null));
        },
        async bewaar(extract: Uitlezing, bestand: string, naam?: string): Promise<BonUitkomst> {
            const r = await bewaarMetContext(commitBody(extract, { dataUrl: bestand, naam }), ctx);
            return naCommit(extract, r.status, await r.json().catch(() => null));
        },
    };
}
