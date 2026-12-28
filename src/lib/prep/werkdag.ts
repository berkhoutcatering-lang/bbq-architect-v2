/**
 * Op welke dag een taak bij een opdracht valt: zoveel dagen vóór de datum die er nu bij de opdracht staat. Zo schuift de voorbereiding mee als
 * de opdracht een andere datum krijgt, en noemen de week, de planning, de agenda en de opdracht zelf dezelfde dag.
 *
 * Oude taken hebben het aantal met een min ervoor bewaard; voorbereiden doe je nooit na het feest. null = het aantal dagen is niet bekend.
 */
import { plusDagen } from '@/lib/today/vandaagBlokken';

export function werkdag(opdrachtDatum: string, dagen: number | null | undefined): string | null {
    return typeof dagen === 'number' ? plusDagen(opdrachtDatum.slice(0, 10), -Math.abs(dagen)) : null;
}
