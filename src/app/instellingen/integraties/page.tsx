'use client';

import { Fragment, useState, useEffect } from 'react';
import {
  Calendar, Receipt, CreditCard, Webhook, ExternalLink,
  RefreshCw, Settings, Shield, Printer, Tablet,
} from 'lucide-react';
import Button from '@/components/Button';
import { Werkblad, WerkbladKop, Lijst, Rij, Label } from '@/components/werkblad/Werkblad';
import './koppelingen.css';

// ── Integratie definitie ──
interface Integration {
  id: string;
  naam: string;
  beschrijving: string;
  categorie: 'agenda' | 'boekhouding' | 'betalingen' | 'webhooks';
  icon: React.ReactNode;
  envVars: string[];
  docsUrl: string;
  apiEndpoint: string;
  configuratie: string[];
}

const INTEGRATIES: Integration[] = [
  {
    id: 'google-calendar',
    naam: 'Google Calendar',
    beschrijving: 'Synchroniseer je BBQ events automatisch met Google Calendar. Tweerichtingsverkeer: push en pull.',
    categorie: 'agenda',
    icon: <Calendar size={20} />,
    envVars: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REFRESH_TOKEN'],
    docsUrl: 'https://console.cloud.google.com/apis/library/calendar-json.googleapis.com',
    apiEndpoint: '/api/calendar/google',
    configuratie: [
      'Maak een Google Cloud project aan',
      'Activeer de Google Calendar API',
      'Maak OAuth 2.0 credentials aan (Web application)',
      'Doorloop de OAuth flow en sla de refresh token op',
      'Voeg GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET en GOOGLE_REFRESH_TOKEN toe aan .env.local',
    ],
  },
  {
    id: 'ical-export',
    naam: 'iCal Export',
    beschrijving: 'Exporteer bevestigde events als .ics bestand. Abonneer vanuit Apple Calendar, Outlook, etc.',
    categorie: 'agenda',
    icon: <Calendar size={20} />,
    envVars: [], // Geen configuratie nodig, altijd beschikbaar
    docsUrl: '',
    apiEndpoint: '/api/calendar/ical',
    configuratie: [
      'Geen configuratie nodig \u2014 deze integratie werkt direct',
      'Abonneer op de iCal feed URL vanuit je agenda-app',
    ],
  },
  {
    id: 'exact-online',
    naam: 'Exact Online',
    beschrijving: 'Push facturen automatisch naar Exact Online als verkoopboekingen. Inclusief relatiebeheer.',
    categorie: 'boekhouding',
    icon: <Receipt size={20} />,
    envVars: ['EXACT_CLIENT_ID', 'EXACT_CLIENT_SECRET', 'EXACT_REFRESH_TOKEN', 'EXACT_DIVISION'],
    docsUrl: 'https://apps.exactonline.com',
    apiEndpoint: '/api/accounting/exact',
    configuratie: [
      'Registreer een app op apps.exactonline.com',
      'Doorloop de OAuth 2.0 autorisatie flow',
      'Noteer je administratie-code (division)',
      'Voeg EXACT_CLIENT_ID, EXACT_CLIENT_SECRET, EXACT_REFRESH_TOKEN en EXACT_DIVISION toe aan .env.local',
      'Configureer grootboekrekeningen in de route code',
    ],
  },
  {
    id: 'moneybird',
    naam: 'Moneybird',
    beschrijving: 'Verstuur facturen naar Moneybird. Automatisch contacten aanmaken en verkoopfacturen synchroniseren.',
    categorie: 'boekhouding',
    icon: <Receipt size={20} />,
    envVars: ['MONEYBIRD_TOKEN', 'MONEYBIRD_ADMINISTRATION_ID'],
    docsUrl: 'https://moneybird.com/user/applications/new',
    apiEndpoint: '/api/accounting/moneybird',
    configuratie: [
      'Maak een persoonlijke API token aan in Moneybird',
      'Zoek je administratie-ID op (staat in de Moneybird URL)',
      'Voeg MONEYBIRD_TOKEN en MONEYBIRD_ADMINISTRATION_ID toe aan .env.local',
    ],
  },
  {
    id: 'mollie',
    naam: 'Mollie Betalingen',
    beschrijving: 'Genereer betaallinks voor facturen via iDEAL, creditcard, Bancontact en meer.',
    categorie: 'betalingen',
    icon: <CreditCard size={20} />,
    envVars: ['MOLLIE_API_KEY'],
    docsUrl: 'https://mollie.com/dashboard/developers/api-keys',
    apiEndpoint: '/api/payments/mollie',
    configuratie: [
      'Maak een Mollie account aan op mollie.com',
      'Ga naar Ontwikkelaars > API-sleutels',
      'Voeg MOLLIE_API_KEY toe aan .env.local (test_ voor test, live_ voor productie)',
      'Configureer de webhook URL in je Mollie dashboard',
    ],
  },
  {
    id: 'webhooks',
    naam: 'Webhooks',
    beschrijving: 'Stuur automatische notificaties naar externe systemen bij events zoals nieuwe offertes, facturen of HACCP registraties.',
    categorie: 'webhooks',
    icon: <Webhook size={20} />,
    envVars: [], // Webhooks gebruiken de database, geen env vars
    docsUrl: '',
    apiEndpoint: '/api/webhooks',
    configuratie: [
      'Maak de webhooks en webhook_logs tabellen aan in Supabase',
      'Registreer webhook endpoints via de API of deze pagina',
      'Webhooks worden automatisch getriggerd bij app-events',
    ],
  },
];

export default function IntegratiesPage() {
  const [statuses, setStatuses] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState<string | null>(null);

  // Check welke integraties geconfigureerd zijn via een API call
  useEffect(function () {
    checkStatuses();
  }, []);

  async function checkStatuses() {
    setLoading(true);
    const newStatuses: Record<string, boolean> = {};

    // iCal is altijd beschikbaar
    newStatuses['ical-export'] = true;

    // Check elke integratie met env vars door een lichte API call
    const checks = INTEGRATIES.filter(function (i) { return i.envVars.length > 0; });

    await Promise.allSettled(
      checks.map(async function (integration) {
        try {
          // Doe een simpele GET of POST met een test om te kijken of de env vars er zijn
          const res = await fetch(integration.apiEndpoint, { method: 'GET' });
          const data = await res.json();
          // Als status 501 = niet geconfigureerd, anders = geconfigureerd (zelfs bij fouten)
          newStatuses[integration.id] = res.status !== 501;
        } catch {
          newStatuses[integration.id] = false;
        }
      })
    );

    // Webhooks: check of de API bereikbaar is
    try {
      const res = await fetch('/api/webhooks');
      newStatuses['webhooks'] = res.ok;
    } catch {
      newStatuses['webhooks'] = false;
    }

    setStatuses(newStatuses);
    setLoading(false);
  }

  function toggleExpanded(id: string) {
    setExpanded(expanded === id ? null : id);
  }

  const categorien = [
    { key: 'agenda', label: 'Agenda en planning' },
    { key: 'boekhouding', label: 'Boekhouding' },
    { key: 'betalingen', label: 'Betalingen' },
    { key: 'webhooks', label: 'Webhooks en automatisering' },
  ];

  const connectedCount = Object.values(statuses).filter(Boolean).length;
  const totalCount = INTEGRATIES.length;

  return (
    <Werkblad maat="smal">
      <WerkbladKop
        titel="Koppelingen"
        zin={loading ? 'Status controleren...' : `${connectedCount} van ${totalCount} gekoppeld`}
        acties={
          <Button variant="ghost" icon={<RefreshCw size={14} />} loading={loading} onClick={checkStatuses}>
            Vernieuwen
          </Button>
        }
        meer={[{ label: 'Instellingen', icon: <Settings size={15} />, href: '/instellingen' }]}
        uitleg={{
          intro: 'Koppel BBQ Architect aan de programma\'s die je al gebruikt. Eén keer instellen, daarna loopt het vanzelf.',
          punten: [
            { lead: 'Klik op een koppeling', text: 'om te zien hoe je hem instelt.' },
            { lead: 'Het label', text: 'laat zien of de koppeling werkt.' },
            { lead: 'Webhooks', text: 'zijn voor eigen automatiseringen. Voor dagelijks gebruik heb je ze niet nodig.' },
          ],
        }}
      />

      {/* Apparaten hebben een eigen pagina: koppelen gebeurt op de tablet zelf. */}
      <div className="kp-groep">
        <Lijst kop="Apparaten">
          <Rij
            href="/instellingen/printers"
            voor={<Printer size={18} />}
            titel="Labelprinter (Zebra ZQ630 Plus)"
            sub="Koppel de Bluetooth-labelprinter aan de keukentablet, kies de labelmaat en print een testlabel."
          />
          {/* Toonbank (BA-7a): de winkelkassa, tablets koppelen en inlogcodes */}
          <Rij
            href="/instellingen/toonbank"
            voor={<Tablet size={18} />}
            titel="Toonbank (winkelkassa)"
            sub="Koppel de tablets van de winkel met een code, trek ze in, en kies wie mag inloggen."
          />
        </Lijst>
      </div>

      {/* Koppelingen per soort */}
      {categorien.map(function (cat) {
        const items = INTEGRATIES.filter(function (i) { return i.categorie === cat.key; });
        if (items.length === 0) return null;

        return (
          <div key={cat.key} className="kp-groep">
            <Lijst kop={cat.label}>
              {items.map(function (integration) {
                const bekend = statuses[integration.id] !== undefined;
                const connected = statuses[integration.id] || false;
                const isExpanded = expanded === integration.id;

                return (
                  <Fragment key={integration.id}>
                    <Rij
                      onClick={function () { toggleExpanded(integration.id); }}
                      pijl={false}
                      voor={integration.icon}
                      titel={integration.naam}
                      sub={integration.beschrijving}
                      rechts={<>
                        {!bekend && loading
                          ? <Label>Controleren</Label>
                          : <Label toon={connected ? 'goed' : 'stil'}>{connected ? 'Gekoppeld' : 'Niet gekoppeld'}</Label>}
                        <Button
                          variant="ghost"
                          size="sm"
                          className="wb-alleen-breed"
                          aria-expanded={isExpanded}
                          onClick={function (e) { e.stopPropagation(); toggleExpanded(integration.id); }}
                        >
                          {isExpanded ? 'Sluiten' : connected ? 'Details' : 'Zo koppel je'}
                        </Button>
                      </>}
                    />

                    {isExpanded && (
                      <div className="kp-details">
                        <p>{integration.beschrijving}</p>

                        {integration.envVars.length > 0 && (
                          <div>
                            <div className="kp-kopje">Vereiste omgevingsvariabelen</div>
                            {integration.envVars.map(function (v) {
                              return <code key={v} className="kp-code">{v}</code>;
                            })}
                          </div>
                        )}

                        <div>
                          <div className="kp-kopje">Zo stel je het in</div>
                          <ol className="kp-stappen">
                            {integration.configuratie.map(function (stap, idx) {
                              return <li key={idx}>{stap}</li>;
                            })}
                          </ol>
                        </div>

                        <div>
                          <div className="kp-kopje">API-adres</div>
                          <code className="kp-code">{integration.apiEndpoint}</code>
                        </div>

                        {integration.docsUrl && (
                          <div>
                            <a href={integration.docsUrl} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-sm">
                              <ExternalLink size={12} /> Documentatie
                            </a>
                          </div>
                        )}
                      </div>
                    )}
                  </Fragment>
                );
              })}
            </Lijst>
          </div>
        );
      })}

      <p className="kp-voet">
        <Shield size={15} aria-hidden="true" />
        <span>
          Sleutels en tokens staan als omgevingsvariabelen op de server (<code>.env.local</code>) en gaan nooit naar je browser.
          Na het toevoegen van een sleutel start je de app opnieuw.
        </span>
      </p>
    </Werkblad>
  );
}
