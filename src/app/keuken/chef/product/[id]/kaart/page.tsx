import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { Leeg, Lijst, Rij, Werkblad, WerkbladKop } from '@/components/werkblad/Werkblad';
import { blokkadesVan, eigenOpbrengst, runCijfers, versieZout } from '@/lib/chef/dossier';
import { laadChef, mijnOrg } from '@/lib/chef/laden';
import { dagKort, gram, toon } from '@/lib/chef/tonen';
import { kiloNaarGram, leesReden } from '@/lib/chef/recepten';
import { createServerSupabase } from '@/lib/supabase-server';
import { NogNiet } from '../../../_components/deel';
import { kilo, ReceptTabel, Toelichting, Werkwijze } from '../../../_components/Recept';
import PrintKnop from '../../../_components/PrintKnop';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Keuken · Chef · kaart' };
const SOORTEN = { keuken: 'Keukenkaart', porties: 'Codes voor de bakjes', klant: 'Klantkaart', cijfers: 'Cijfers' } as const;
type Soort = keyof typeof SOORTEN;

export default async function KaartPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ soort?: string; partij?: string; voor?: string }> }) {
    const [{ id }, { soort: ruw, partij, voor }] = await Promise.all([params, searchParams]);
    const soort: Soort = ruw && Object.hasOwn(SOORTEN, ruw) ? (ruw as Soort) : 'keuken';
    const sb = await createServerSupabase();
    const wie = await mijnOrg(sb);
    const d = wie ? await laadChef(sb, wie.orgId) : null;
    if (!d || d.ontbreekt) return <NogNiet />;
    const product = d.producten.find((p) => p.id === id);
    if (!product) notFound();
    const versies = d.versies.filter((v) => v.product_id === id).sort((a, b) => b.nummer - a.nummer);
    /* De keukenkaart mag ook van een concept, met de status er groot op. De andere kaarten niet. */
    const v = versies.find((x) => x.status === 'vastgelegd') ?? (soort === 'keuken' ? versies[0] : null) ?? null;
    const run = d.runs.find((r) => r.id === partij && versies.some((x) => x.id === r.versie_id)) ?? null;
    const terug = run ? { label: run.nummer, href: `/keuken/chef/partij/${run.id}` } : { label: product.naam, href: `/keuken/chef/product/${id}` };
    const blad = (inhoud: ReactNode, print = true) => <Werkblad maat="smal">
        <div className="ch-nietprinten"><WerkbladKop titel={SOORTEN[soort]} terug={terug} acties={print ? <PrintKnop /> : undefined} /></div>{inhoud}
    </Werkblad>;
    const papier = (inhoud: ReactNode) => blad(<article className="ch-papier wb-lijst"><div className="ch-stuk ch-kaart">{inhoud}</div></article>);

    if (soort === 'porties') {
        const porties = run ? d.porties.filter((p) => p.run_id === run.id).sort((a, b) => a.volgnummer - b.volgnummer) : [];
        if (!run || porties.length === 0) return blad(<div className="wb-lijst"><Leeg titel={run && d.verborgen[run.id] ? 'Er wordt nu geproefd' : 'Nog geen bakjes'} tekst={run && d.verborgen[run.id] ? 'Welke code uit welke partij komt blijft dicht tot de proef klaar is.' : 'Verdeel eerst een partij over bakjes. Dan maakt de app de codes.'} /></div>, false);
        // Partij en product staan er niet op zolang er blind geproefd wordt.
        const blind = new Set(d.proeven.filter((p) => p.status === 'concept' || p.status === 'bezig').map((p) => p.id));
        return papier(<div className="ch-etiketten">{porties.map((p) => <div key={p.id} className="ch-etiket"><b>{p.code}</b><span>PROEF, NIET VERKOPEN</span>{!(p.proef_id && blind.has(p.proef_id)) && <span>{run.nummer}</span>}</div>)}</div>);
    }
    if (!v) return blad(<div className="wb-lijst"><Leeg titel="Nog geen vast recept" tekst="Leg eerst een versie vast. Een kaart hoort altijd bij een vaste versie." /></div>, false);
    const regels = d.regels.filter((r) => r.versie_id === v.id).sort((a, b) => a.volgorde - b.volgorde);

    if (soort === 'klant') {
        const open = blokkadesVan(v, d);
        if (open.length) return blad(<Lijst kop="De klantkaart is nog dicht" voet="Dit gaat over het chefdossier. De kassa en de webshop houden dit niet tegen.">{open.map((b, i) => <Rij key={`${b.soort}${i}`} titel={b.naam} sub={`${b.waarom} Nodig: ${b.nodig}`} />)}</Lijst>, false);
        if (!v.thuis?.trim()) return blad(<div className="wb-lijst"><Leeg titel="De uitleg voor thuis ontbreekt" tekst="Vul bij het recept in hoe de klant het klaarmaakt. Dan pas is er een klantkaart." /></div>, false);
        return papier(<>
            <h1>{product.naam}</h1>{product.belofte && <p>{product.belofte}</p>}
            <h2>Thuis klaarmaken</h2><p style={{ whiteSpace: 'pre-line' }}>{v.thuis}</p>
            <p className="ch-stil">Ingrediënten, allergenen en houdbaarheid staan op het etiket.</p>
        </>);
    }
    if (soort === 'cijfers') {
        const zout = versieZout(regels, v.basis_gram), runs = d.runs.filter((r) => r.versie_id === v.id && !r.is_fictief && r.status !== 'ingetrokken'), op = eigenOpbrengst(runs, d.metingen);
        return papier(<>
            <h1>{product.naam}</h1><p>Versie {v.nummer}, voor intern gebruik.</p>
            <p>Zout uit de bekende regels: {gram(zout.bekendGram)}. {zout.waarde !== null ? 'Alle regels tellen mee.' : `Niet compleet. Nog nodig: ${zout.ontbreekt.join(', ')}.`}</p>
            <h2>Partijen</h2><p>{op.dagen === 0 ? 'Nog geen eigen weging.' : `Gemeten op ${op.dagen} ${op.dagen === 1 ? 'productiedag' : 'productiedagen'}.`}</p>
            <table><thead><tr><th>Partij</th><th>Gaar</th><th>Kostprijs per goed bakje</th></tr></thead><tbody>{runs.map((r) => { const c = runCijfers(d.metingen.filter((m) => m.run_id === r.id), d.porties.filter((p) => p.run_id === r.id).length + (d.verborgen[r.id] ?? 0)); return <tr key={r.id}><td>{r.nummer}</td><td>{toon(c.gaar)}</td><td>{toon(c.kosten.perVerkoopbaarCenten)}</td></tr>; })}</tbody></table>
            <p className="ch-stil">Een streepje is onbekend, geen nul. Bedragen zijn zonder btw.</p>
        </>);
    }
    const naar = kiloNaarGram(voor);
    return papier(<>
        <h1>{product.naam}</h1>
        {v.status === 'concept' && <p className="ch-voorstel">{leesReden(v.reden).titel ?? 'Concept, nog niet vastgelegd'}</p>}
        {product.belofte && <p>{product.belofte}</p>}
        <p>Versie {v.nummer}{v.status === 'concept' ? ', concept' : `, vast sinds ${dagKort(v.vastgelegd_at ?? v.created_at)}`}{v.basis_gram ? `, voor ${kilo(naar ?? v.basis_gram)}` : ''}</p>
        <ReceptTabel regels={regels} basis={v.basis_gram} naar={naar} />
        {v.stappen.length > 0 && <><h2>Zo maak je het</h2><Werkwijze stappen={v.stappen} /></>}
        {v.verpakking && <p>Verpakking: {v.verpakking}</p>}
        {v.thuis && <><h2>Thuis{v.status === 'concept' ? ', nog niet getest' : ''}</h2><p>{v.thuis}</p></>}
        <Toelichting reden={v.reden} />
        <div className="ch-invul"><div>Partij<span className="ch-schrijf" /></div><div>Rauw gewicht<span className="ch-schrijf" /></div><div>Gaar gewicht<span className="ch-schrijf" /></div><div>Jus apart<span className="ch-schrijf" /></div></div>
    </>);
}
