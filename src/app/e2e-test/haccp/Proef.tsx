'use client';
import { useEffect, useState } from 'react';
import HACCPClient from '@/app/haccp/_client';
import { beoordeelNorm, trendsUitMetingen, type HaccpMeting, type KlusRij } from '@/lib/haccp/metingen';

/* ?archief=leeg  → nog nooit gemeten
   ?archief=stuk  → archief laden mislukt
   ?herstel=stuk  → herstelacties opslaan mislukt
   Klus 2 heeft geen gerechten, bij klus 3 doet de AI het niet, bij klus 4 lukt opslaan niet. */
const dag = (n: number) => new Date(Date.now() + n * 864e5).toLocaleDateString('sv-SE');
const toen = (n: number) => new Date(Date.now() + n * 864e5).toISOString();
const klus = (id: number, name: string, n: number, meer: object = {}): KlusRij =>
    ({ id, name, date: dag(n), start_time: '18:00:00', guests: 40, location: 'Proefdorp', type: 'Proefbuffet', status: 'confirmed', ...meer });
const KLUSSEN = [
    klus(1, 'Proefklus met gerechten', 0),
    klus(2, 'Proefklus zonder gerechten', 1, { guests: null, start_time: null }),
    klus(3, 'Proefklus waar de AI hapert', 2),
    klus(4, 'Proefklus waar opslaan mislukt', 3, { status: 'optie' }),
    klus(9, 'Proefklus van vorige maand', -30),
];
const GERECHTEN = [{ id: 'g1', naam: 'Proefgerecht een', actief: true }, { id: 'g2', naam: 'Proefgerecht twee', actief: true }];
const CHECKS = [
    { type: 'ontvangst', label: 'Vlees bij levering', target: '≤ 4°C', hour_offset_from_serving: -8, risk: 'middel' },
    { type: 'kern', label: 'Kerntemperatuur gerecht een', target: '≥ 75°C', hour_offset_from_serving: -1, risk: 'hoog' },
    { type: 'uitgifte', label: 'Warmhouden op het buffet', target: '≥ 60°C', hour_offset_from_serving: 0, risk: 'hoog' },
    { type: 'bewaring', label: 'Verpakking heel en schoon', target: 'Visueel in orde', hour_offset_from_serving: -7, risk: 'laag' },
].map((c) => ({ ...c, dish_ids: ['g1'], cite: { sum: 'Proefbron', src: 'Proef', ref: '1' } }));

let nummer = 100;
const meting = (m: Partial<HaccpMeting>): HaccpMeting => ({
    id: nummer++, plan_item_id: null, event_id: null, wat: null, check_type: 'kern', temp: null, status: 'ok', notitie: null,
    chef: 'Proefkok', auto_logged: false, confirmed_by_user_id: 'proef', created_at: toen(0), ...m,
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function nepServer() {
    const echt = window.fetch;
    const zoek = new URLSearchParams(window.location.search);
    const soort = zoek.get('archief');
    const metingen: HaccpMeting[] = soort === 'leeg' ? [] : [
        meting({ event_id: 9, wat: 'Kerntemperatuur gerecht een', temp: 78.4, created_at: toen(-30) }),
        meting({ event_id: 9, wat: 'Koelcel', check_type: 'bewaring', temp: 9.1, status: 'afwijking', created_at: toen(-30) }),
        meting({ wat: 'Vlees bij levering', check_type: 'ontvangst', temp: 3.2, created_at: toen(-3) }),
    ];
    window.fetch = async (vraag, init) => {
        const url = new URL(typeof vraag === 'string' ? vraag : vraag instanceof URL ? vraag.href : vraag.url, window.location.origin);
        if (!url.pathname.startsWith('/api/haccp/')) return echt(vraag, init);
        const body = init?.body ? JSON.parse(String(init.body)) : {};
        const eventId = Number(url.searchParams.get('eventId'));
        await new Promise((r) => setTimeout(r, 250));
        switch (url.pathname.slice('/api/haccp/'.length)) {
            case 'event-plan':
                return json({ plan: null, gerechten: eventId === 2 ? [] : GERECHTEN.map((g) => ({ id: g.id, name: g.naam })), metingen: metingen.filter((m) => m.event_id === eventId) });
            case 'generate': {
                if (body.eventTitle.includes('hapert')) return json({ error: 'geen AI' }, 500);
                const regels = [...CHECKS.map((check) => ({ type: 'check', check })), { type: 'done' }];
                return new Response(regels.map((r) => `data: ${JSON.stringify(r)}\n\n`).join(''));
            }
            case 'log-check': {
                if (body.eventId === 4) return json({ error: 'insert failed' }, 500);
                const nieuw = meting({
                    plan_item_id: body.planItemId, event_id: body.eventId, wat: body.dishLabel, check_type: body.checkType, temp: body.temp,
                    notitie: body.notitie, status: body.temp === null ? 'ok' : beoordeelNorm(body.norm, body.temp),
                });
                metingen.unshift(nieuw);
                return json({ meting: nieuw, recordId: nieuw.id, anomaly: null });
            }
            case 'corrective': {
                if (zoek.get('herstel') === 'stuk') return json({}, 500);
                const stap = { steps: ['Proefstap een', 'Proefstap twee'], outcomes: ['opgelost', 'product_weggegooid'] };
                return json({ action: { id: 1 }, templates: Object.fromEntries(['opnieuw_verwarmen', 'extra_koelen', 'weggooien', 'sensor_check', 'escalatie'].map((k) => [k, stap])) });
            }
            case 'archief':
                return soort === 'stuk' ? json({}, 500) : json({ metingen, klussen: KLUSSEN });
            case 'trends':
                return json({ trends: trendsUitMetingen(metingen) });
            default:
                return json({ error: 'niet nagebootst' }, 500);
        }
    };
    return () => { window.fetch = echt; };
}

export default function Proef() {
    const [klaar, setKlaar] = useState(false);
    useEffect(() => {
        const herstel = nepServer();
        setKlaar(true);
        return herstel;
    }, []);
    const bron = { loading: false, error: null, refetch: () => {} };
    return klaar ? <HACCPClient instapGegevens={{ klussen: { ...bron, data: KLUSSEN }, gerechten: { ...bron, data: GERECHTEN } }} /> : null;
}
