// De souschef moet als eigen app op het beginscherm van een iPhone kunnen. Een iPhone kan geen
// svg-icoon gebruiken (dan toont hij een schermafdruk) en leest de eerste statusbalk-instelling.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { metadata } from './layout';

const PUBLIC = join(process.cwd(), 'public');

describe('souschef op het beginscherm', () => {
    it('heeft een png-icoon voor de iPhone van 180 bij 180', async () => {
        const icons = metadata.icons as { apple?: string } | undefined;
        expect(icons?.apple).toMatch(/\.png$/);
        const info = await sharp(join(PUBLIC, icons!.apple!)).metadata();
        expect([info.width, info.height]).toEqual([180, 180]);
    });

    it('het manifest noemt png-iconen', () => {
        const manifest = JSON.parse(readFileSync(join(PUBLIC, 'souschef.webmanifest'), 'utf8'));
        const typen = manifest.icons.map((i: { type: string }) => i.type);
        expect(typen.every((t: string) => t === 'image/png')).toBe(true);
    });

    it('het hoofdscherm zet geen vaste statusbalk of svg-icoon die de souschef overschrijven', () => {
        const root = readFileSync(join(process.cwd(), 'src/app/layout.tsx'), 'utf8');
        expect(root).not.toMatch(/<meta name="apple-mobile-web-app-status-bar-style"/);
        expect(root).not.toMatch(/<link rel="apple-touch-icon"/);
    });
});
