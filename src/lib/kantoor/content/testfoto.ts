/**
 * Testfoto voor de proef: de lege studioplaat met een getekend blik of flesje
 * en het woord TESTFOTO erop. Zo kun je de opmaak van post en kassa nakijken
 * zonder een echte studiofoto. Komt nooit in een echt concept: de echte foto
 * komt uit de Studio (chat 5).
 */
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { laadLettertypes } from './kaartje';

export async function testfoto(naam: string, verpakking: 'blik' | 'fles', root = process.cwd()): Promise<Buffer> {
    laadLettertypes(root);
    const plaat = await loadImage(await readFile(join(root, 'public', 'studio', 'bier-plaat.png')));
    const cv = createCanvas(plaat.width, plaat.height), ctx = cv.getContext('2d');
    ctx.drawImage(plaat, 0, 0);
    const midden = plaat.width / 2, tafel = plaat.height * 0.82;
    ctx.fillStyle = '#C9C4B2'; ctx.strokeStyle = '#8D8774'; ctx.lineWidth = 4;
    if (verpakking === 'blik') {
        const w = 300, h = 560;
        ctx.beginPath(); ctx.roundRect(midden - w / 2, tafel - h, w, h, 26); ctx.fill(); ctx.stroke();
    } else {
        const w = 230, h = 620;
        ctx.beginPath();
        ctx.moveTo(midden - w / 2, tafel); ctx.lineTo(midden - w / 2, tafel - h * 0.55);
        ctx.quadraticCurveTo(midden - w / 2, tafel - h * 0.7, midden - 45, tafel - h * 0.78);
        ctx.lineTo(midden - 45, tafel - h); ctx.lineTo(midden + 45, tafel - h); ctx.lineTo(midden + 45, tafel - h * 0.78);
        ctx.quadraticCurveTo(midden + w / 2, tafel - h * 0.7, midden + w / 2, tafel - h * 0.55);
        ctx.lineTo(midden + w / 2, tafel); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    ctx.fillStyle = '#3A3B33'; ctx.textAlign = 'center';
    ctx.font = '700 46px "Barlow Semi Condensed"'; ctx.fillText('TESTFOTO', midden, tafel - 250);
    ctx.font = '600 30px "Barlow Semi Condensed"'; ctx.fillText(naam, midden, tafel - 200);
    return cv.toBuffer('image/png');
}
