/** Oud adres; de Bibliotheek is nu een kamer als alle andere. */
import { redirect } from 'next/navigation';
import { ruimteHref } from '@/lib/kantoor/ruimtes';

export default function OudeBibliotheek() {
    redirect(ruimteHref('bibliotheek'));
}
