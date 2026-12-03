import { formatEur } from '@/lib/format';
import s from './souschef.module.css';
import Button from '@/components/Button';

export interface StrookGetallen { ophalen: number; teDoen: number; omzetCents: number | null }

/** Drie vlakken bovenaan. Een tik stelt de vraag erachter. */
export default function Strook({ getallen, onVraag }: { getallen: StrookGetallen; onVraag: (vraag: string) => void }) {
    const vakken = [
        { getal: String(getallen.ophalen), label: 'ophalen', vraag: 'Wie halen er vandaag op?' },
        { getal: String(getallen.teDoen), label: 'te doen', vraag: 'Wat moet er vandaag gebeuren?' },
        { getal: getallen.omzetCents == null ? '—' : formatEur(getallen.omzetCents / 100), label: 'omzet nu', vraag: 'Wat is de omzet vandaag?' },
    ];
    return (
        <div className={s.strook}>
            {vakken.map((v) => (
                <Button variant="ghost" key={v.label} type="button" className={s.vak} onClick={() => onVraag(v.vraag)}>
                    <div className={s.vakGetal}>{v.getal}</div>
                    <div className={s.vakLabel}>{v.label}</div>
                </Button>
            ))}
        </div>
    );
}
