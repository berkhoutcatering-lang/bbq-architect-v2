'use client';

import Button from '@/components/Button';
import type { Keuring } from '@/lib/mail/controle';

/** Boven Versturen: klopt een bedrag niet, dan zegt dit het. Houdt nooit iets tegen. */
export default function ControleRegel({ keuring, kloptWel, zegKlopt }: { keuring: Keuring; kloptWel: boolean; zegKlopt: () => void }) {
    const waarschuw = keuring.letOp.length > 0 && !kloptWel;
    if (!keuring.letOp.length && !keuring.gesprek) return null;
    return (
        <div role="status">
            {waarschuw && (
                <div className="m-let m-regel" style={{ justifyContent: 'space-between' }}>
                    <span style={{ flex: '1 1 220px' }}><strong>Let op:</strong> {keuring.letOp.join(' Ook: ')}</span>
                    <Button variant="ghost" size="sm" onClick={zegKlopt}>Klopt wel</Button>
                </div>
            )}
            {keuring.letOp.length > 0 && kloptWel && <p className="m-zacht" style={{ fontSize: 13 }}>Je gaf aan dat dit klopt.</p>}
            {keuring.gesprek && !waarschuw && <p className="m-zacht" style={{ fontSize: 13 }}>{keuring.gesprek}</p>}
        </div>
    );
}
