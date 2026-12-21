'use client';

/**
 * Alle bieren met de stand van hun paspoort. Bovenaan de bieren zonder
 * alcoholpercentage in de winkel: de Feitenzoeker zoekt ze bij de brouwer op,
 * jij keurt per bier goed, en pas dan gaat het naar de winkel.
 */
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ExternalLink, Sparkles } from 'lucide-react';
import '@/styles/paspoort.css';
import { Werkblad, WerkbladKop, Lijst, Rij, Label, Melding } from '@/components/werkblad/Werkblad';
import Button from '@/components/Button';
import { useToast } from '@/components/Toast';

interface Regel {
    id: string;
    naam: string;
    alcohol_winkel: number | string | null;
    alcohol_paspoort: { status: string; waarde?: number; bron?: { url: string; titel: string } | null; melding?: string | null } | null;
    heeftPaspoort: boolean;
    product: { leeg: number; concept: number; klaar: number } | null;
    volledig: boolean;
}

const pct = (n: unknown) => `${String(n).replace('.', ',')}%`;

export default function LijstClient() {
    const toast = useToast();
    const router = useRouter();
    const [lijst, setLijst] = useState<Regel[] | null>(null);
    const [bezig, setBezig] = useState<string | null>(null);

    const laad = useCallback(async () => {
        const r = await fetch('/api/kantoor/paspoort/lijst', { cache: 'no-store' });
        const j = await r.json();
        if (!r.ok) { toast(j.error ?? 'Laden mislukt', 'error'); return; }
        setLijst(j.lijst);
    }, [toast]);
    useEffect(() => { void laad(); }, [laad]);

    const post = async (url: string, body: unknown) => {
        const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error ?? 'mislukt');
        return j;
    };

    async function zoek(ids: string[]) {
        for (const id of ids) {
            setBezig(id);
            try {
                await post('/api/kantoor/paspoort/agent', { productId: id, agent: 'feitenzoeker' });
            } catch (e) {
                toast(e instanceof Error ? e.message : 'mislukt', 'error');
                break;
            }
            await laad();
        }
        setBezig(null);
    }

    async function keurEnZet(id: string) {
        setBezig(id);
        try {
            await post('/api/kantoor/paspoort', { productId: id, key: 'alcohol', actie: 'goedkeuren' });
            const j = await post('/api/kantoor/paspoort/naar-winkel', { productId: id, schrijf: false });
            const alleenAlcohol = (j.wijzigingen as { veld: string }[]).every((w) => w.veld === 'alcohol_pct');
            if (!alleenAlcohol) toast('Er staat meer klaar dan alleen alcohol: open het paspoort om het te zetten.', 'warning');
            else await post('/api/kantoor/paspoort/naar-winkel', { productId: id, schrijf: true });
            await laad();
        } catch (e) {
            toast(e instanceof Error ? e.message : 'mislukt', 'error');
        } finally {
            setBezig(null);
        }
    }

    const zonder = (lijst ?? []).filter((r) => r.alcohol_winkel === null);
    const nogZoeken = zonder.filter((r) => !r.alcohol_paspoort);

    return (
        <Werkblad>
            <WerkbladKop
                titel="Productpaspoorten"
                aantal={lijst?.length ?? null}
                zin="Per bier: feiten met bron van de brouwer, smaak, combinatie en jouw cijfer. Grijs leeg, oranje concept, groen klaar."
            />
            {zonder.length > 0 && (
                <Lijst
                    kop={`Zonder alcohol in de winkel (${zonder.length})`}
                    rechts={nogZoeken.length > 0 ? (
                        <Button size="sm" variant="ghost" icon={<Sparkles size={14} />} disabled={!!bezig} onClick={() => zoek(nogZoeken.map((r) => r.id))}>
                            Zoek alle {nogZoeken.length} op
                        </Button>
                    ) : undefined}
                >
                    {zonder.map((r) => {
                        const a = r.alcohol_paspoort;
                        return (
                            <Rij
                                key={r.id}
                                onClick={() => router.push(`/winkel/paspoort/${r.id}`)}
                                titel={r.naam}
                                sub={a?.status === 'concept' || a?.status === 'klaar' ? (
                                    <>
                                        {pct(a.waarde)} · {a.bron?.url ? <a href={a.bron.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>{a.bron.titel} <ExternalLink size={11} /></a> : 'geen bron'}
                                    </>
                                ) : a?.melding ?? (a ? 'niet gevonden' : 'nog niet gezocht')}
                                rechts={
                                    bezig === r.id ? <Label toon="info">bezig…</Label>
                                        : a?.status === 'concept' ? <span onClick={(e) => e.stopPropagation()}><Button size="sm" variant="green" disabled={!!bezig} onClick={() => keurEnZet(r.id)}>Klopt, zet in winkel</Button></span>
                                        : a?.status === 'klaar' ? <Label toon="goed">klaar</Label>
                                        : <span onClick={(e) => e.stopPropagation()}><Button size="sm" variant="ghost" disabled={!!bezig} onClick={() => zoek([r.id])}>Zoek op</Button></span>
                                }
                            />
                        );
                    })}
                </Lijst>
            )}
            {zonder.length > 0 && <Melding>Een gevonden percentage is een concept. Pas met “Klopt” gaat het naar kassa en site.</Melding>}

            <Lijst kop="Alle bieren">
                {(lijst ?? []).filter((r) => r.alcohol_winkel !== null).map((r) => (
                    <Rij
                        key={r.id}
                        href={`/winkel/paspoort/${r.id}`}
                        titel={r.naam}
                        sub={r.product ? `${r.product.klaar} klaar · ${r.product.concept} concept · ${r.product.leeg} leeg` : 'nog geen paspoort'}
                        rechts={r.volledig ? <Label toon="goed">volledig</Label> : r.heeftPaspoort ? <Label toon="let">bezig</Label> : undefined}
                    />
                ))}
            </Lijst>
        </Werkblad>
    );
}
