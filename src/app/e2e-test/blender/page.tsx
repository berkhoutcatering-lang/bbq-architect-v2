/**
 * Testpagina voor het hotel in Blender: kamers, poppetjes, buizenpost en een nep-levering.
 * Alleen voorbeelddata, geen database, niet in het menu.
 * Open op een Vercel Preview (na inloggen) of lokaal met NEXT_PUBLIC_E2E=1. In productie: 404.
 */
import { notFound } from 'next/navigation';
import BlenderProef from './BlenderProef';

export const dynamic = 'force-dynamic';

export default function BlenderPagina() {
    const proef = process.env.NEXT_PUBLIC_E2E === '1' || process.env.VERCEL_ENV === 'preview';
    if (!proef) notFound();
    return <BlenderProef />;
}
