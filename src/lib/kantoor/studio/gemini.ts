/**
 * Gemini (Nano Banana) via de API: beeld + vaste prompt erin, beeld eruit.
 * Model instelbaar met GEMINI_BEELD_MODEL; standaard gemini-3.1-flash-image
 * (Nano Banana 2). Sleutel: GEMINI_API_KEY (Vercel, Mathijs zette hem 20 dec).
 */
export async function harmoniseer(png: Buffer | null, prompt: string, opties: { model?: string; sleutel?: string } = {}): Promise<Buffer> {
    const sleutel = opties.sleutel ?? process.env.GEMINI_API_KEY;
    if (!sleutel) throw new Error('GEMINI_API_KEY ontbreekt');
    const model = opties.model ?? process.env.GEMINI_BEELD_MODEL ?? 'gemini-3.1-flash-image';
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': sleutel },
        body: JSON.stringify({
            contents: [{ parts: png ? [{ text: prompt }, { inline_data: { mime_type: 'image/png', data: png.toString('base64') } }] : [{ text: prompt }] }],
            generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: '2:3' } },
        }),
    });
    if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const json = (await res.json()) as { candidates?: { content?: { parts?: { inlineData?: { data: string }; inline_data?: { data: string } }[] } }[] };
    const deel = json.candidates?.[0]?.content?.parts?.find((p) => p.inlineData || p.inline_data);
    const data = deel?.inlineData?.data ?? deel?.inline_data?.data;
    if (!data) throw new Error('Gemini gaf geen beeld terug');
    return Buffer.from(data, 'base64');
}

/** Gemini met meerdere beelden (product + vaste set) en een beeldgrootte. */
export async function maakMetBeelden(beelden: { data: Buffer; mime: string }[], prompt: string, opties: { model?: string; grootte?: '1K' | '2K' | '4K'; verhouding?: string; temperatuur?: number } = {}): Promise<Buffer> {
    const sleutel = process.env.GEMINI_API_KEY;
    if (!sleutel) throw new Error('GEMINI_API_KEY ontbreekt');
    const model = opties.model ?? process.env.GEMINI_STUDIO_MODEL ?? 'gemini-3-pro-image';
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': sleutel },
        body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }, ...beelden.map((b) => ({ inline_data: { mime_type: b.mime, data: b.data.toString('base64') } }))] }],
            generationConfig: { responseModalities: ['IMAGE'], ...(opties.temperatuur !== undefined ? { temperature: opties.temperatuur } : {}), imageConfig: { aspectRatio: opties.verhouding ?? '2:3', imageSize: opties.grootte ?? '2K' } },
        }),
    });
    if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const json = (await res.json()) as { candidates?: { content?: { parts?: { inlineData?: { data: string }; inline_data?: { data: string } }[] } }[] };
    const deel = json.candidates?.[0]?.content?.parts?.find((p) => p.inlineData || p.inline_data);
    const data = deel?.inlineData?.data ?? deel?.inline_data?.data;
    if (!data) throw new Error('Gemini gaf geen beeld terug');
    return Buffer.from(data, 'base64');
}
