import { describe, expect, it } from 'vitest';
import { teVeel } from './vroegste';

const rij = (id: number, created_at: string, g = '') => ({ id, created_at, g });

describe('teVeel', () => {
    it('één keer bewaard: er gaat niets weg', () => expect(teVeel([rij(1, 'a'), rij(2, 'a')])).toEqual([]));
    it('het eerste stel blijft, ook als zijn rijen door elkaar staan', () => expect(teVeel([rij(1, 'b'), rij(2, 'a'), rij(3, 'b'), rij(4, 'a'), rij(5, 'c')])).toEqual([1, 3, 5]));
    it('kijkt per groep', () => expect(teVeel([rij(1, 'a', 'x'), rij(2, 'b', 'y'), rij(3, 'b', 'x')], (r) => r.g)).toEqual([3]));
    it('wie er ook kijkt en wat hij ook al ziet: er blijft altijd precies één stel over', () => {
        /* Twee stellen die in elke volgorde bewaard en nagekeken worden. */
        for (const volgorde of ['AaBb', 'ABab', 'ABba', 'BbAa', 'BAab', 'BAba']) {
            let tabel: ReturnType<typeof rij>[] = [];
            for (const x of volgorde) {
                if (x === 'A') tabel.push(rij(1, '1'), rij(3, '1'));
                else if (x === 'B') tabel.push(rij(2, '2'), rij(4, '2'));
                else { const weg = teVeel(tabel); tabel = tabel.filter((r) => !weg.includes(r.id)); }
            }
            expect(tabel.map((r) => r.id)).toEqual([1, 3]);
        }
    });
});
