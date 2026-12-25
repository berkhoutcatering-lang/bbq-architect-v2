'use client';

/** De vraagbalk onderaan elke pagina. De vraag gaat mee naar het gesprek; daar komt het antwoord. */
import { useRouter } from 'next/navigation';
import { geefVraag } from '@/lib/kantoor/vraagdoos';
import Vraagbalk from './Vraagbalk';

export default function Vraagdok() {
    const router = useRouter();
    return <div className="vb-dok"><Vraagbalk onStuur={(tekst, bijlagen) => { geefVraag({ tekst, bijlagen }); router.push('/kantoor/gesprek'); }} /></div>;
}
