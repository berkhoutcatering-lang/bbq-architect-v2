'use client';

/** Zolang er een bewaarde stand op het scherm staat, zegt dit van wanneer die is (lib/toestel.ts). */
import { useSyncExternalStore } from 'react';
import { oudsteStand, volgOud, type Oud } from '@/lib/toestel';

const DAG = new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', weekday: 'long', day: 'numeric', month: 'long' });
const KLOK = new Intl.DateTimeFormat('nl-NL', { timeZone: 'Europe/Amsterdam', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export function standZin(o: Oud, nu = new Date()): string {
    const toen = new Date(o.at);
    const wanneer = DAG.format(toen) === DAG.format(nu) ? KLOK.format(toen) : `${DAG.format(toen)}, ${KLOK.format(toen)}`;
    return o.mislukt ? `Bijwerken lukt niet. Je ziet de stand van ${wanneer}.` : `Stand van ${wanneer}, wordt bijgewerkt`;
}

const niets = () => null;

export default function StandVan() {
    const oud = useSyncExternalStore(volgOud, oudsteStand, niets);
    if (!oud) return null;
    return <p className="stand-van" role="status" data-mislukt={oud.mislukt || undefined}>{standZin(oud)}</p>;
}
