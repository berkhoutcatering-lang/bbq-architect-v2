'use client';

import Panel from '@/components/chassis/Panel';
import type { Stand } from '@/lib/mail/leerlog';

/** Wat er met de conceptmails gebeurde. Alleen getelde antwoorden; een concept dat blijft liggen telt nergens als goed. */
export default function ConceptStand({ stand }: { stand: Stand }) {
    const regels: [string, number][] = [
        ['Zo verstuurd, of alleen de open plekken ingevuld', stand.zoGebruikt],
        ['Eerst aangepast', stand.aangepast],
        ['Zelf iets anders geschreven in Gmail', stand.nietGebruikt],
        ...(stand.onbekend ? [['Niet meer te lezen', stand.onbekend] as [string, number]] : []),
    ];
    return (
        <Panel title="Wat je met de concepten deed">
            {stand.beantwoord === 0 ? (
                <p style={{ color: 'var(--muted)', fontSize: 14, margin: 0 }}>Nog niets geteld. Zodra je een mail met een concept beantwoordt, hier of in Gmail, staat het hier.</p>
            ) : (
                <div style={{ display: 'grid', gap: 14 }}>
                    <p style={{ fontSize: 14, margin: 0 }}>Je beantwoordde <strong>{stand.beantwoord}</strong> {stand.beantwoord === 1 ? 'mail' : 'mails'} waar een concept bij klaarstond.</p>
                    <dl style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '8px 16px', margin: 0, fontSize: 14 }}>
                        {regels.map(([wat, n]) => [
                            <dt key={wat} style={{ color: 'var(--muted)' }}>{wat}</dt>,
                            <dd key={`${wat}-n`} style={{ margin: 0, fontVariantNumeric: 'tabular-nums', textAlign: 'right' }}>{n}</dd>,
                        ])}
                    </dl>
                    {(stand.letOp > 0 || stand.bedragAnders > 0) && (
                        <p style={{ color: 'var(--muted)', fontSize: 13, margin: 0 }}>
                            {stand.bedragAnders > 0 && `${stand.bedragAnders} keer paste je een bedrag aan. `}
                            {stand.letOp > 0 && `${stand.letOp} keer vond de controle een bedrag of korting die niet klopte${stand.onterecht ? `, ${stand.onterecht} keer onterecht volgens jou` : ''}.`}
                        </p>
                    )}
                </div>
            )}
        </Panel>
    );
}
