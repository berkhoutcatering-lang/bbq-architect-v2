'use client';

import { useEffect, useRef, useState } from 'react';
import { Sparkles, Smartphone } from 'lucide-react';
import Link from 'next/link';
import Button from '@/components/Button';
import { Werkblad, WerkbladKop, Melding } from '@/components/werkblad/Werkblad';

import {
    type CitationMode,
    type HaccpCheck,
    type HaccpDish,
    type HaccpEvent,
    type HaccpLogEntry,
} from './_data';
import { HStepBar } from './_components/atoms';
import InstapView, { type InstapGegevens } from './_components/InstapView';
import AiGenerateView from './_components/AiGenerateView';
import CustomizeView from './_components/CustomizeView';
import LogView from './_components/LogView';
import CorrectiveActionView from './_components/CorrectiveActionView';
import DossierView from './_components/DossierView';
import HACCPChat from './_components/HACCPChat';
import { entryVan, leesWaarde, maakDossier, metingenBijPlan, planBruikbaar, vraagtTemperatuur, type HaccpMeting } from '@/lib/haccp/metingen';

/** Reden waarom er geen controlelijst komt, in woorden die op het scherm mogen. */
class GeenLijst extends Error {}

/**
 * /haccp — de vijf stappen: Kies → AI Plan → Aanpassen → Loggen → Dossier.
 *
 * Op dit scherm staat alleen wat echt is: de klus en gerechten uit de database,
 * controles van de AI en metingen die de server heeft bewaard. Lukt iets niet,
 * dan staat dat er; er is geen voorbeeldlijst om op terug te vallen.
 *
 * Metingen gaan naar /api/haccp/log-check met de ingelogde gebruiker erbij.
 */
export default function HACCPClient({ instapGegevens }: { instapGegevens?: InstapGegevens }) {
    const [step, setStep] = useState(0);
    const [completed, setCompleted] = useState<number[]>([]);
    const [event, setEvent] = useState<HaccpEvent | null>(null);
    const [dishes, setDishes] = useState<HaccpDish[]>([]);
    const [checks, setChecks] = useState<HaccpCheck[]>([]);
    const [generating, setGenerating] = useState(false);
    const [fout, setFout] = useState<string | null>(null);
    const [logEntries, setLogEntries] = useState<Record<string, HaccpLogEntry>>({});
    const [chatOpen, setChatOpen] = useState(false);
    const [archiveMode, setArchiveMode] = useState(false);
    const [archiveTab, setArchiveTab] = useState<'archive' | 'trends'>('archive');     // v3
    const [correctiveOpen, setCorrectiveOpen] = useState(false);                       // v3: stap 4.5
    const [errorBanner, setErrorBanner] = useState<string | null>(null);
    const abortRef = useRef<AbortController | null>(null);
    const citeMode: CitationMode = 'tooltip';
    const mode = 'live';

    useEffect(() => () => abortRef.current?.abort(), []);

    /** Haalt de gerechten, het plan en de eerdere metingen op. Zonder plan maakt de AI er een. */
    async function laadKlus(klus: HaccpEvent, signal: AbortSignal) {
        let gerechten: HaccpDish[] = [{ id: klus.id, name: klus.title }];
        let metingen: HaccpMeting[] = [];
        if (!klus.isDish) {
            const res = await fetch(`/api/haccp/event-plan?eventId=${klus.id}`, { signal });
            if (!res.ok) throw new GeenLijst('De gegevens van deze klus zijn niet opgehaald.');
            const d = await res.json();
            signal.throwIfAborted();
            gerechten = d.gerechten ?? [];
            metingen = d.metingen ?? [];
            if (planBruikbaar(d.plan?.plan_items)) {
                const bewaard: HaccpCheck[] = d.plan.plan_items.map((p: HaccpCheck, i: number) => ({ ...p, id: p.id || `c${i + 1}`, enabled: true }));
                setDishes(gerechten);
                setChecks(bewaard);
                setLogEntries(metingenBijPlan(bewaard, metingen, klus.date));
                return;
            }
        }
        if (gerechten.length === 0) {
            throw new GeenLijst('Er staan nog geen gerechten op deze klus, dus er valt niets te controleren. Zet ze eerst op de klus.');
        }
        setDishes(gerechten);

        const res = await fetch('/api/haccp/generate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ eventTitle: klus.title, servingTime: klus.servingTime, dishes: gerechten }),
            signal,
        });
        if (res.status === 429) throw new GeenLijst('Er zijn net te veel lijsten achter elkaar gemaakt. Wacht een paar minuten.');
        if (!res.ok || !res.body) throw new Error(`API ${res.status}`);

        const nieuw: HaccpCheck[] = [];
        let compleet = false;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const messages = buffer.split('\n\n');
            buffer = messages.pop() || '';
            for (const m of messages) {
                if (!m.startsWith('data: ')) continue;
                const parsed = JSON.parse(m.slice(6)) as { type: string; check?: Record<string, unknown>; message?: string };
                if (parsed.type === 'error') throw new Error(parsed.message ?? 'AI error');
                if (parsed.type === 'done') compleet = true;
                if (parsed.type === 'check' && parsed.check) {
                    nieuw.push(checkVanAi(parsed.check, nieuw.length, klus.servingHour));
                    signal.throwIfAborted();
                    setChecks([...nieuw]);
                }
            }
        }
        /* Halverwege afgebroken is geen lijst: dan zou een ontbrekende controle
           eruitzien alsof hij niet nodig was. */
        if (!compleet || nieuw.length === 0) throw new Error('onvolledige lijst');
        signal.throwIfAborted();
        setLogEntries(metingenBijPlan(nieuw, metingen, klus.date));

        if (!klus.isDish) {
            fetch('/api/haccp/event-plan', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    eventId: Number(klus.id),
                    planItems: nieuw,
                    servingHour: klus.servingHour === null ? null : Math.floor(klus.servingHour),
                }),
            }).catch(() => {
                /* Niet erg: de volgende keer maakt de AI de lijst opnieuw. */
            });
        }
    }

    const handleEventSelect = (klus: HaccpEvent) => {
        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;

        setEvent(klus);
        setDishes([]);
        setChecks([]);
        setLogEntries({});
        setCorrectiveOpen(false);
        setFout(null);
        setErrorBanner(null);
        setGenerating(true);
        setCompleted([0]);
        setStep(1);

        laadKlus(klus, controller.signal)
            .catch((err: Error) => {
                if (controller.signal.aborted) return;
                console.warn('[haccp] geen controlelijst:', err.message);
                setChecks([]);
                setErrorBanner('Geen controlelijst');
                setFout(err instanceof GeenLijst ? err.message : 'De AI kon geen lijst maken.');
            })
            .finally(() => {
                if (!controller.signal.aborted) setGenerating(false);
            });
    };

    const handleToggle = (id: string) => {
        setChecks((cs) => cs.map((c) => (c.id === id ? { ...c, enabled: !c.enabled } : c)));
    };

    const handleTime = (id: string, time: string) => {
        setChecks((cs) =>
            cs.map((c) =>
                c.id === id
                    ? {
                          ...c,
                          time,
                          hour:
                              parseInt(time.split(':')[0] || '0', 10) +
                              parseInt(time.split(':')[1] || '0', 10) / 60,
                      }
                    : c,
            ),
        );
    };

    /** Pas op het scherm als de server de meting bewaard heeft. Geeft anders een foutmelding terug. */
    const handleLog = async (checkId: string, value: string, photoUrl?: string): Promise<string | null> => {
        const check = checks.find((c) => c.id === checkId);
        if (!check || !event) return 'Deze controle is niet meer gevonden.';
        const { temp: gelezen, tekst } = leesWaarde(value);
        const temp = vraagtTemperatuur(check.target) ? gelezen : null;
        if (temp === null && vraagtTemperatuur(check.target)) return 'Vul een temperatuur in, bijvoorbeeld 4,2.';
        if (temp !== null && (temp < -30 || temp > 200)) return 'Deze temperatuur kan niet kloppen.';

        const klus = abortRef.current;
        try {
            const res = await fetch('/api/haccp/log-check', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    planItemId: check.id,
                    eventId: event.isDish ? null : Number(event.id),
                    gerechtId: event.isDish ? event.id : null,
                    photoUrl: photoUrl ?? null,
                    dishLabel: check.label,
                    checkType: check.type,
                    temp,
                    norm: check.target,
                    notitie: temp === null ? tekst : null,
                    /* Geen `chef` meesturen: de server kent de ingelogde gebruiker.
                       De client hoort geen identiteit te beweren op een NVWA-record. */
                }),
            });
            if (!res.ok) throw new Error(`API ${res.status}`);
            const { meting } = (await res.json()) as { meting: HaccpMeting };
            /* Intussen een andere klus gekozen? Dan hoort deze meting daar niet bij. */
            if (abortRef.current === klus) setLogEntries((prev) => ({ ...prev, [checkId]: entryVan(meting, event.date) }));
            return null;
        } catch (err) {
            console.warn('[haccp] meting niet bewaard:', (err as Error).message);
            return 'Niet opgeslagen. Probeer het opnieuw.';
        }
    };

    const proceedTo = (next: number) => {
        setCompleted((c) => (c.includes(next - 1) ? c : [...c, next - 1]));
        setStep(next);
    };

    const goStep = (s: number) => setStep(s);

    let page: React.ReactNode = null;
    switch (step) {
        case 0:
            page = (
                <InstapView
                    gegevens={instapGegevens}
                    onSelectEvent={handleEventSelect}
                    onOpenDossier={() => {
                        setArchiveMode(true);
                        setStep(4);
                    }}
                />
            );
            break;
        case 1:
            page = event ? (
                <AiGenerateView
                    event={event}
                    dishes={dishes}
                    checks={checks}
                    generating={generating}
                    fout={fout}
                    onRetry={() => handleEventSelect(event)}
                    citeMode={citeMode}
                    onProceed={() => proceedTo(2)}
                />
            ) : null;
            break;
        case 2:
            page = event ? (
                <CustomizeView
                    event={event}
                    dishes={dishes}
                    checks={checks}
                    onToggle={handleToggle}
                    onTime={handleTime}
                    citeMode={citeMode}
                    onProceed={() => proceedTo(3)}
                />
            ) : null;
            break;
        case 3:
            // v3: na log-complete → check deviations. Heeft afwijkingen? → Stap 4.5
            // (CorrectiveActionView). Geen? → direct naar Dossier.
            if (correctiveOpen && event) {
                page = (
                    <CorrectiveActionView
                        event={event}
                        checks={checks}
                        logEntries={logEntries}
                        onProceed={() => {
                            setCorrectiveOpen(false);
                            proceedTo(4);
                            setArchiveMode(false);
                        }}
                    />
                );
            } else {
                page = event ? (
                    <LogView
                        event={event}
                        dishes={dishes}
                        checks={checks}
                        logEntries={logEntries}
                        onLog={handleLog}
                        onComplete={() => {
                            if (maakDossier(checks, logEntries).afwijkingen > 0) {
                                setCorrectiveOpen(true);
                            } else {
                                proceedTo(4);
                                setArchiveMode(false);
                            }
                        }}
                    />
                ) : null;
            }
            break;
        case 4:
            page = (
                <DossierView
                    event={event}
                    checks={checks}
                    logEntries={logEntries}
                    archiveMode={archiveMode}
                    archiveTab={archiveTab}
                    onArchiveTabChange={setArchiveTab}
                    onBack={() => {
                        setArchiveMode(false);
                        setArchiveTab('archive');
                        setStep(0);
                    }}
                />
            );
            break;
        default:
            page = null;
    }

    return (
        <Werkblad>
            <WerkbladKop
                titel="HACCP"
                zin={step > 0 && event ? event.title : 'Temperaturen en controles vastleggen.'}
                actie={<Link href="/haccp/field" className="btn btn-brand"><Smartphone size={14} /> Veldmodus openen</Link>}
                acties={<Button variant="ghost" icon={<Sparkles size={14} />} onClick={() => setChatOpen(true)}>Vraag de Pitmaster</Button>}
            />
            {errorBanner && <Melding>{errorBanner}</Melding>}

            {step > 0 && !archiveMode && (
                <HStepBar current={step} completed={completed} onStep={goStep} />
            )}

            <div>{page}</div>

            <HACCPChat
                open={chatOpen}
                onClose={() => setChatOpen(false)}
                step={step}
                eventTitle={event?.title}
            />
        </Werkblad>
    );
}

/** Een controle zoals de AI hem voorstelt. Zonder begintijd van de klus blijft het tijdstip leeg. */
function checkVanAi(c: Record<string, unknown>, volgnummer: number, servingHour: number | null): HaccpCheck {
    const verschil = typeof c.hour_offset_from_serving === 'number' ? c.hour_offset_from_serving : 0;
    const minuten = servingHour === null ? null : Math.max(0, Math.min(1439, Math.round((servingHour + verschil) * 60)));
    return {
        id: `c${volgnummer + 1}`,
        dishIds: Array.isArray(c.dish_ids) ? c.dish_ids.map(String) : [],
        type: String(c.type ?? ''),
        label: String(c.label ?? ''),
        target: String(c.target ?? ''),
        time: minuten === null ? '' : `${String(Math.floor(minuten / 60)).padStart(2, '0')}:${String(minuten % 60).padStart(2, '0')}`,
        hour: minuten === null ? verschil : minuten / 60,
        risk: c.risk === 'hoog' || c.risk === 'laag' ? c.risk : 'middel',
        enabled: true,
        cite: c.cite as HaccpCheck['cite'],
    };
}
