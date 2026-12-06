// Eén weg naar het bonnenkistje, voor de knop Bonnetje én voor een factuur uit de mail.
// Geen eigen bonnenlezer: dezelfde uitlezing (/api/bonnen/extract) en hetzelfde bewaren
// (/api/bonnen/commit) als op /bonnen. Die lezen de ingelogde gebruiker uit de cookies.
import 'server-only';
import { NextRequest } from 'next/server';
import { POST as leesBon } from '@/app/api/bonnen/extract/route';
import { POST as bewaarBon } from '@/app/api/bonnen/commit/route';
import { commitBody, naCommit, naExtract, type BonKaart } from './bon';

export type BonUitkomst = { soort: 'klaar'; kaart: BonKaart } | { soort: 'fout'; fout: string };

const intern = (pad: string, body: unknown) => new NextRequest(new URL(pad, 'http://intern'), {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

/** bestand = data-URL (jpeg/png/webp/pdf). */
export async function zetBonInKistje(bestand: string, naam?: string): Promise<BonUitkomst> {
    const pdf = bestand.startsWith('data:application/pdf');
    const r1 = await leesBon(intern('/api/bonnen/extract', { source_type: pdf ? 'pdf' : 'camera', file_data_url: bestand, filename: naam }));
    const stap = naExtract(r1.status, await r1.json().catch(() => null));
    if (stap.soort !== 'lees') return stap;
    const r2 = await bewaarBon(intern('/api/bonnen/commit', commitBody(stap.extract, { dataUrl: bestand, naam })));
    return naCommit(stap.extract, r2.status, await r2.json().catch(() => null));
}
