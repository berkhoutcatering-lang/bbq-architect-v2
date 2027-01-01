'use server';

import { annuleer, bereidVoor, overzicht } from '@/lib/mailvoorkeur/inhoud';

export async function bekijkSelectie(keuze:unknown) {
    const r = await bereidVoor(keuze);
    return r?.staat==='voorbeeld' ? r : null;
}

export async function keurCampagneGoed(keuze:unknown,bewijs:unknown,expliciet:unknown) {
    if (expliciet!==true || !bewijs) return null;
    const r = await bereidVoor(keuze,bewijs);
    return r?.staat==='ingepland' ? r : null;
}

export async function bekijkPlanning(keuze:unknown) {
    return overzicht(keuze);
}

export async function trekPlanningIn(keuze:unknown,id:unknown) {
    return annuleer(keuze,id);
}
