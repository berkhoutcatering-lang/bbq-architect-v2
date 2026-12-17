'use client';

import { useMemo, useState } from 'react';
import { Plus, Search, Users } from 'lucide-react';
import Button from '@/components/Button';
import { Werkblad, WerkbladKop, Werkbalk, FilterChips, Lijst, Rij, Label, Leeg } from '@/components/werkblad/Werkblad';
import UrenTabs from '@/components/UrenTabs';
import { useToast } from '@/components/Toast';
import { useConfirm } from '@/components/ConfirmDialog';
import { RequireTier } from '@/components/PaywallPrompt';
import { usePersoneel } from '@/lib/usePersoneel';
import { personeelWijzigingen } from '@/lib/personeelKolommen';
import PersoneelDrawer from '@/components/uren/PersoneelDrawer';
import type { Personeel } from '@/types';

import { formatEur } from '@/lib/format';

type Mode = 'closed' | 'new' | 'edit';
type Filter = 'alle' | 'actief' | 'inactief';

export default function PersoneelPage() {
  const { data: personeel, loading, insert, update, remove } = usePersoneel();
  const showToast = useToast();
  const showConfirm = useConfirm();

  const [mode, setMode] = useState<Mode>('closed');
  const [editing, setEditing] = useState<Personeel | null>(null);
  const [filter, setFilter] = useState<Filter>('alle');
  const [search, setSearch] = useState('');

  const filtered = useMemo(function () {
    return personeel.filter(function (p) {
      if (filter === 'actief' && !p.actief) return false;
      if (filter === 'inactief' && p.actief) return false;
      if (search) {
        const q = search.toLowerCase();
        return (
          p.naam.toLowerCase().includes(q) ||
          (p.functie || '').toLowerCase().includes(q) ||
          (p.email || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [personeel, filter, search]);

  const counts = useMemo(function () {
    return {
      alle: personeel.length,
      actief: personeel.filter(function (p) { return p.actief; }).length,
      inactief: personeel.filter(function (p) { return !p.actief; }).length,
    };
  }, [personeel]);

  function openNew() {
    setEditing(null);
    setMode('new');
  }

  function openEdit(p: Personeel) {
    setEditing(p);
    setMode('edit');
  }

  function close() {
    setMode('closed');
    setEditing(null);
  }

  function handleSave(data: Partial<Personeel>) {
    if (mode === 'new') {
      return insert(data).then(function () {
        showToast('Crew-lid toegevoegd', 'success');
        close();
      }).catch(function (e: unknown) {
        showToast('Toevoegen mislukt: ' + ((e as Error)?.message || 'onbekende fout'), 'error');
      });
    }
    if (!editing) return Promise.resolve();
    /* Alleen wat in het scherm veranderde; nooit de rest van de rij van toen het
       scherm openging (blokkade, user_id …). Hercontrole M2, N4a. */
    const wijzigingen = personeelWijzigingen(editing, data);
    if (Object.keys(wijzigingen).length === 0) {
      showToast('Niets gewijzigd', 'info');
      close();
      return Promise.resolve();
    }
    return update(editing.id, wijzigingen).then(function () {
      showToast('Wijzigingen opgeslagen', 'success');
      close();
    }).catch(function (e: unknown) {
      showToast('Opslaan mislukt: ' + ((e as Error)?.message || 'onbekende fout'), 'error');
    });
  }

  function handleDelete(): Promise<void> {
    if (!editing) return Promise.resolve();
    return new Promise<void>(function (resolve) {
      showConfirm(
        'Crew-lid verwijderen? Bestaande klok-registraties blijven bewaard maar zijn losgekoppeld.',
        function () {
          remove(editing.id).then(function () {
            showToast('Crew-lid verwijderd', 'success');
            close();
            resolve();
          }).catch(function (e: unknown) {
            showToast('Verwijderen mislukt: ' + ((e as Error)?.message || 'onbekende fout'), 'error');
            resolve();
          });
        },
      );
    });
  }

  return (
    <RequireTier feature="crew_uren">
      <Werkblad>
        <WerkbladKop
          titel="Personeel"
          aantal={filtered.length !== personeel.length ? `${filtered.length} van ${personeel.length}` : personeel.length}
          actie={<Button icon={<Plus size={14} />} onClick={openNew}>Nieuw crew-lid</Button>}
          uitleg={{
            intro: 'Iedereen die voor je werkt. Wie hier staat, kun je inklokken op het tabblad Klok.',
            punten: [
              { lead: 'Gastkoks en freelancers', text: 'kun je ook toevoegen. Ze hebben geen login nodig.' },
              { lead: 'Het uurtarief', text: 'wordt vastgelegd bij het inklokken. Een latere wijziging verandert oude uren niet.' },
              { lead: 'Inactief', text: 'zet je iemand die tijdelijk niet werkt. Een lopende klok wordt dan gesloten.' },
            ],
          }}
        />
        <UrenTabs />

        <Werkbalk zoek={search} onZoek={setSearch} zoekTekst="Zoek op naam, functie of e-mail">
          <FilterChips
            label="Actief of inactief"
            actief={filter}
            onKies={(id) => setFilter(id)}
            opties={[
              { id: 'alle', label: 'Alle', aantal: counts.alle },
              { id: 'actief', label: 'Actief', aantal: counts.actief },
              { id: 'inactief', label: 'Inactief', aantal: counts.inactief },
            ]}
          />
        </Werkbalk>

        <Lijst>
          {loading ? (
            <Leeg titel="Personeel laden…" />
          ) : filtered.length === 0 ? (
            personeel.length === 0 ? (
              <Leeg
                icoon={<Users size={20} />}
                titel="Nog geen crew"
                tekst="Voeg je eerste crew-lid toe. Daarna kun je ze inklokken op het tabblad Klok."
                actie={<Button icon={<Plus size={14} />} onClick={openNew}>Nieuw crew-lid</Button>}
              />
            ) : (
              <Leeg icoon={<Search size={20} />} titel="Niemand gevonden" tekst="Pas je zoekwoord of het filter aan." />
            )
          ) : (
            filtered.map(function (p) {
              return (
                <Rij
                  key={p.id}
                  onClick={function () { openEdit(p); }}
                  voor={initialen(p.naam)}
                  titel={p.naam}
                  sub={[p.functie, p.contract_type, p.telefoon].filter(Boolean).join(' · ')}
                  midden={p.email || undefined}
                  rechts={
                    <>
                      <span className="wb-bedrag">{formatEur(p.uurtarief)} per uur</span>
                      <Label toon={p.actief ? 'goed' : 'stil'}>{p.actief ? 'Actief' : 'Inactief'}</Label>
                    </>
                  }
                />
              );
            })
          )}
        </Lijst>

        <PersoneelDrawer
          mode={mode}
          initial={editing}
          onClose={close}
          onSave={handleSave}
          onDelete={mode === 'edit' ? handleDelete : undefined}
        />
      </Werkblad>
    </RequireTier>
  );
}

function initialen(naam: string): string {
  const letters = naam
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map(function (w) { return w[0]; })
    .join('')
    .toUpperCase();
  return letters || '?';
}
