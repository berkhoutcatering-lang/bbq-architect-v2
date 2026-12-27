/** Alle getallen in een tekst, als genormaliseerde strings ("2.140" → "2140", "3,10" → "3.1"). */
export function getallenIn(tekst: string): string[] {
    return (tekst.match(/\d[\d.,]*/g) ?? []).map(normaalGetal).filter((g) => g !== '');
}

export function normaalGetal(s: string): string {
    let t = s.replace(/[.,]$/, '');
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) t = t.replace(/\./g, '').replace(',', '.');
    else t = t.replace(',', '.');
    const n = Number(t);
    return Number.isFinite(n) ? String(n) : '';
}
