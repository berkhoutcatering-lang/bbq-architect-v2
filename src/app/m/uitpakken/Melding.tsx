import Link from 'next/link';
import '@/styles/menu-hub.css';

/** Eén zin in plaats van het telscherm, met de weg terug. */
export default function Melding({ tekst, terug }: { tekst: string; terug?: boolean }) {
    return (
        <div className="mobile-safe-bottom" style={{ padding: '24px var(--space-mobile-edge, 16px)', maxWidth: 560, margin: '0 auto' }}>
            <div className="kf-empty">
                <p style={{ fontSize: 15 }}>{tekst}</p>
                {terug && <Link href="/m/uitpakken" className="btn btn-ghost" style={{ marginTop: 12, display: 'inline-flex', minHeight: 44, alignItems: 'center', textDecoration: 'none' }}>Terug naar de lijst</Link>}
            </div>
        </div>
    );
}
