export type Antwoord<T> = PromiseLike<{ data: T[] | null; error: { message: string; code?: string } | null }>;

const PAGINA = 1000;

/**
 * Haalt alle pagina's op. PostgREST geeft er hooguit 1000 per keer, ook als je `.limit(10_000)` vraagt;
 * zonder dit wordt een optelling boven de 1000 rijen stil te laag. Zet er altijd `.order('id')` bij.
 */
export async function alles<T>(bouw: (van: number, tot: number) => Antwoord<T>): Promise<{ data: T[]; error: { message: string; code?: string } | null }> {
    const uit: T[] = [];
    for (let van = 0; ; van += PAGINA) {
        const { data, error } = await bouw(van, van + PAGINA - 1);
        if (error) return { data: uit, error };
        uit.push(...(data ?? []));
        if (!data || data.length < PAGINA) return { data: uit, error: null };
    }
}
