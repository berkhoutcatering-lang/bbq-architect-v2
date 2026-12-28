'use client';
/** Bestellingen uit de mail die nog niet bevestigd zijn, bovenaan de planning. Ja zet hem in het systeem; er gaat nooit een mail weg. */
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import Button from '@/components/Button';
import { useToast } from '@/components/Toast';
import VoorstelKaart from '@/app/souschef/_components/VoorstelKaart';
import k from '@/app/souschef/_components/souschef.module.css';
import { geenBestelling, laadMailBestellingen, type MailBestelling } from '@/app/souschef/mailbestelling';
import type { Uitslag } from '@/lib/souschef/uitvoeren';
import s from './uitMail.module.css';

export const UIT_MAIL_ANKER = 'uit-mail';

export function UitMailBeeld({ lijst, fout, bevestig, weg, klaar }: {
    lijst: MailBestelling[]; fout: string | null; bevestig?: (i: { id: string; velden?: unknown }) => Promise<Uitslag>; weg: (id: string) => void; /** Een kaartje is in het systeem gezet. */ klaar: () => void;
}) {
    const staat = useCallback((_id: string, st: string) => { if (st === 'klaar') klaar(); }, [klaar]);
    if (fout) return <p className={s.fout} role="alert">{fout}</p>;
    if (!lijst.length) return null;
    return (
        <section id={UIT_MAIL_ANKER} className={s.blok} aria-label="Bestellingen uit de mail">
            <h2>Uit de mail, nog niet bevestigd</h2>
            <div className={`${k.ingebed} ${s.kaarten}`}>
                {lijst.map((m) => (
                    <VoorstelKaart key={m.kaart.voorstelId} kaart={m.kaart} bevestig={bevestig} onStaat={staat} kop={`Mail: ${m.mail.onderwerp || m.mail.van}`}
                        extra={<>
                            <Link className={k.knop} href={`/mailbox?mail=${m.mail.id}`}>Lees de mail</Link>
                            <Button variant="ghost" type="button" className={k.knop} onClick={() => weg(m.kaart.voorstelId)}>Geen bestelling</Button>
                        </>} />
                ))}
            </div>
        </section>
    );
}

export default function UitMail({ gewijzigd }: { gewijzigd: () => void }) {
    const [lijst, setLijst] = useState<MailBestelling[]>([]);
    const [fout, setFout] = useState<string | null>(null);
    const toast = useToast();
    useEffect(() => {
        let levend = true;
        void laadMailBestellingen().then((u) => {
            if (!levend) return;
            if ('error' in u) setFout(u.error); else setLijst(u.data);
        }).catch(() => { if (levend) setFout('De bestellingen uit de mail konden niet geladen worden.'); });
        return () => { levend = false; };
    }, []);
    const weg = (id: string) => {
        void geenBestelling({ id }).then((u) => {
            if ('error' in u) { toast(u.error, 'error'); return; }
            setLijst((l) => l.filter((m) => m.kaart.voorstelId !== id));
            gewijzigd();
        }).catch(() => toast('Dat lukte niet. Kijk of je internet hebt.', 'error'));
    };
    return <UitMailBeeld lijst={lijst} fout={fout} weg={weg} klaar={gewijzigd} />;
}
