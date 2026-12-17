'use client';

import { useState, useEffect, useCallback } from 'react';
import { useOrg } from '@/lib/OrgContext';
import {
  ArrowLeft, BookOpen, Send, MessageCircle,
  CheckCircle, Clock, AlertCircle,
  Rocket, FileText, Receipt, Users, ShieldCheck, Settings, Keyboard, Plug
} from 'lucide-react';
import Button from '@/components/Button';
import {
  Werkblad, WerkbladKop, Tabs, Werkbalk, FilterChips, Lijst, Rij, Label, Leeg, Blok,
  type LabelToon,
} from '@/components/werkblad/Werkblad';

interface Article {
  id: number;
  slug: string;
  title: string;
  content: string;
  category: string;
  search_tags: string[];
}

interface Ticket {
  id: number;
  subject: string;
  message: string;
  category: string;
  status: string;
  admin_reply: string | null;
  created_at: string;
}

const CATEGORY_ICONS: Record<string, typeof BookOpen> = {
  'aan-de-slag': Rocket,
  'offertes': FileText,
  'facturen': Receipt,
  'team': Users,
  'voedselveiligheid': ShieldCheck,
  'integraties': Plug,
  'beheer': Settings,
  'tips': Keyboard,
};

const CATEGORY_LABELS: Record<string, string> = {
  'aan-de-slag': 'Aan de slag',
  'offertes': 'Offertes',
  'facturen': 'Facturen',
  'team': 'Team & rollen',
  'voedselveiligheid': 'HACCP',
  'integraties': 'Integraties',
  'beheer': 'Beheer',
  'tips': 'Tips & trucs',
};

const STATUS_CONFIG: Record<string, { label: string; toon: LabelToon; icon: typeof Clock }> = {
  open: { label: 'Open', toon: 'info', icon: Clock },
  in_behandeling: { label: 'In behandeling', toon: 'let', icon: AlertCircle },
  opgelost: { label: 'Opgelost', toon: 'goed', icon: CheckCircle },
  gesloten: { label: 'Gesloten', toon: 'stil', icon: CheckCircle },
};

export default function HelpCenter() {
  const { orgId } = useOrg();
  const [articles, setArticles] = useState<Article[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');

  /* Empty-state deep-links (S4.5): /hulp#offertes opent direct die categorie.
     EMPTY_STATE_CONFIG.learnHref-anchors landen hier. */
  useEffect(function () {
    if (typeof window === 'undefined') return;
    const hash = window.location.hash.replace(/^#/, '').trim();
    if (!hash) return;
    /* Probeer eerst exact category-slug match (van CATEGORY_LABELS),
       anders gebruiken we het als zoekterm. */
    const categoryMatches = ['aan-de-slag', 'offertes', 'facturen', 'team', 'voedselveiligheid', 'integraties', 'beheer', 'tips'];
    if (categoryMatches.includes(hash)) {
      setSelectedCategory(hash);
    } else {
      // Mapping van empty-state-anchors naar categorieën
      const aliases: Record<string, string> = {
        events: 'aan-de-slag',
        haccp: 'voedselveiligheid',
        voorraad: 'aan-de-slag',
        recepten: 'aan-de-slag',
        gerechten: 'aan-de-slag',
      };
      if (aliases[hash]) setSelectedCategory(aliases[hash]);
      else setSearchQuery(hash);
    }
  }, []);
  const [openArticle, setOpenArticle] = useState<Article | null>(null);
  const [activeView, setActiveView] = useState<'articles' | 'support'>('articles');

  // Support form
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketMessage, setTicketMessage] = useState('');
  const [ticketCategory, setTicketCategory] = useState('vraag');
  const [submitting, setSubmitting] = useState(false);
  const [submitMsg, setSubmitMsg] = useState('');

  const fetchArticles = useCallback(function () {
    const params = new URLSearchParams();
    if (searchQuery) params.set('q', searchQuery);
    if (selectedCategory) params.set('category', selectedCategory);
    fetch('/api/help?' + params.toString())
      .then(function (r) { return r.json(); })
      .then(function (d) {
        setArticles(d.articles || []);
        if (d.categories) setCategories(d.categories);
      });
  }, [searchQuery, selectedCategory]);

  const fetchTickets = useCallback(function () {
    if (!orgId) return;
    fetch('/api/support?orgId=' + orgId)
      .then(function (r) { return r.json(); })
      .then(function (d) { setTickets(d.tickets || []); });
  }, [orgId]);

  useEffect(function () { fetchArticles(); }, [fetchArticles]);
  useEffect(function () { fetchTickets(); }, [fetchTickets]);

  /* Client-side rate-limit: max 5 tickets per 5 minuten, plus 10s
     cooldown tussen submits. Echte enforcement hoort server-side
     (/api/support), dit is alleen defensive-UX. */
  const RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;
  const RATE_LIMIT_MAX = 5;
  const COOLDOWN_MS = 10 * 1000;

  function handleSubmitTicket() {
    if (!ticketSubject.trim() || !ticketMessage.trim() || !orgId) return;

    /* Rate-limit-check: leest recente timestamps uit localStorage. */
    try {
      const raw = localStorage.getItem('bbq_help_ticket_submits');
      const now = Date.now();
      const recent: number[] = raw
        ? (JSON.parse(raw) as number[]).filter(function (t) { return now - t < RATE_LIMIT_WINDOW_MS; })
        : [];
      if (recent.length >= RATE_LIMIT_MAX) {
        setSubmitMsg('Te veel tickets in korte tijd — wacht een paar minuten of mail support@bbqarchitect.nl rechtstreeks.');
        return;
      }
      const last = recent[recent.length - 1];
      if (last && now - last < COOLDOWN_MS) {
        setSubmitMsg('Even geduld — wacht ' + Math.ceil((COOLDOWN_MS - (now - last)) / 1000) + ' sec voordat je opnieuw indient.');
        return;
      }
    } catch { /* localStorage onbereikbaar — laat door, server is laatste vangnet */ }

    setSubmitting(true);
    setSubmitMsg('');
    fetch('/api/support', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subject: ticketSubject, message: ticketMessage, category: ticketCategory, organizationId: orgId }),
    })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (d.error) { setSubmitMsg('Fout: ' + d.error); }
        else {
          setSubmitMsg('Ticket aangemaakt! We nemen zo snel mogelijk contact op.');
          setTicketSubject('');
          setTicketMessage('');
          fetchTickets();
          /* Log submit-tijd voor rate-limit. */
          try {
            const raw = localStorage.getItem('bbq_help_ticket_submits');
            const list: number[] = raw ? JSON.parse(raw) as number[] : [];
            list.push(Date.now());
            localStorage.setItem('bbq_help_ticket_submits', JSON.stringify(list.slice(-RATE_LIMIT_MAX)));
          } catch { /* ignore */ }
        }
        setSubmitting(false);
      })
      .catch(function (err) {
        setSubmitMsg('Verbinding mislukt — probeer opnieuw of mail support@bbqarchitect.nl');
        setSubmitting(false);
        console.error('[hulp] submit ticket failed:', err);
      });
  }

  function formatDate(d: string) {
    return new Date(d).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  }

  // Article detail view
  if (openArticle) {
    return (
      <Werkblad maat="smal">
        <WerkbladKop
          titel={openArticle.title}
          zin={CATEGORY_LABELS[openArticle.category] || openArticle.category}
          acties={
            <Button variant="ghost" icon={<ArrowLeft size={14} />} onClick={function () { setOpenArticle(null); }}>
              Terug naar Hulp
            </Button>
          }
        />
        <div className="vd-raster">
          <Blok breed={12}>
            <div
              style={{ fontSize: 14, lineHeight: 1.8, color: 'var(--text)', overflowWrap: 'anywhere' }}
              dangerouslySetInnerHTML={{ __html: renderMarkdown(openArticle.content) }}
            />
          </Blok>
        </div>
      </Werkblad>
    );
  }

  const openTickets = tickets.filter(function (t) { return t.status === 'open'; }).length;
  const verstuurd = submitMsg.startsWith('Ticket aangemaakt');

  return (
    <Werkblad maat="smal">
      <WerkbladKop titel="Hulp" />

      <Tabs<'articles' | 'support'>
        label="Hulp"
        actief={activeView}
        onKies={setActiveView}
        opties={[
          { id: 'articles', label: 'Artikelen', icon: <BookOpen size={14} /> },
          { id: 'support', label: 'Support', icon: <MessageCircle size={14} />, aantal: openTickets },
        ]}
      />

      {/* Articles view */}
      {activeView === 'articles' && (
        <>
          <Werkbalk zoek={searchQuery} onZoek={setSearchQuery} zoekTekst="Zoek in de artikelen">
            <FilterChips
              label="Onderwerp"
              actief={selectedCategory || 'alle'}
              onKies={function (id) { setSelectedCategory(id === 'alle' || id === selectedCategory ? '' : id); }}
              opties={[
                { id: 'alle', label: 'Alles' },
                ...categories.map(function (cat) { return { id: cat, label: CATEGORY_LABELS[cat] || cat }; }),
              ]}
            />
          </Werkbalk>

          <Lijst>
            {articles.length === 0 && (
              <Leeg
                icoon={<BookOpen size={20} />}
                titel="Geen artikelen gevonden"
                tekst="Probeer een ander zoekwoord, of stel je vraag aan support."
                actie={<Button variant="ghost" icon={<MessageCircle size={14} />} onClick={function () { setActiveView('support'); }}>Vraag stellen</Button>}
              />
            )}
            {articles.map(function (article) {
              const Icon = CATEGORY_ICONS[article.category] || BookOpen;
              return (
                <Rij
                  key={article.id}
                  onClick={function () { setOpenArticle(article); }}
                  voor={<Icon size={18} />}
                  titel={article.title}
                  sub={CATEGORY_LABELS[article.category] || article.category}
                />
              );
            })}
          </Lijst>
        </>
      )}

      {/* Support view */}
      {activeView === 'support' && (
        <div className="vd-raster">
          {/* New ticket form */}
          <Blok breed={12} kop="Nieuw ticket">
            <div className="form-grid" style={{ marginTop: 12 }}>
              <div className="field full">
                <label htmlFor="hulp-categorie">Categorie</label>
                <select id="hulp-categorie" value={ticketCategory} onChange={function (e) { setTicketCategory(e.target.value); }}>
                  <option value="vraag">Vraag</option>
                  <option value="bug">Bug melden</option>
                  <option value="feature">Feature verzoek</option>
                  <option value="urgent">Urgent</option>
                </select>
              </div>
              <div className="field full">
                <label htmlFor="hulp-onderwerp">Onderwerp</label>
                <input id="hulp-onderwerp" value={ticketSubject} onChange={function (e) { setTicketSubject(e.target.value); }} placeholder="Kort onderwerp..." />
              </div>
              <div className="field full">
                <label htmlFor="hulp-bericht">Bericht</label>
                <textarea id="hulp-bericht" value={ticketMessage} onChange={function (e) { setTicketMessage(e.target.value); }} placeholder="Beschrijf je vraag of probleem..." rows={4} />
              </div>
            </div>
            {submitMsg && (
              <div role="status" style={{
                marginTop: 12, padding: '8px 12px', borderRadius: 8, fontSize: 13,
                background: verstuurd ? 'var(--status-success-bg)' : 'var(--status-danger-bg)',
                color: verstuurd ? 'var(--status-success-text)' : 'var(--status-danger-text)',
                border: '1px solid ' + (verstuurd ? 'var(--status-success-border)' : 'var(--status-danger-border)'),
              }}>
                {submitMsg}
              </div>
            )}
            <div style={{ marginTop: 12, display: 'flex', justifyContent: 'flex-end' }}>
              <Button icon={<Send size={14} />} loading={submitting} onClick={handleSubmitTicket} disabled={submitting || !ticketSubject.trim() || !ticketMessage.trim()}>
                {submitting ? 'Versturen...' : 'Verstuur ticket'}
              </Button>
            </div>
          </Blok>

          {/* Existing tickets */}
          {tickets.length > 0 && (
            <div className="vd-12">
              <Lijst kop="Je tickets" rechts={<span>{tickets.length}</span>}>
                {tickets.map(function (ticket) {
                  const cfg = STATUS_CONFIG[ticket.status];
                  const StatusIcon = cfg?.icon || Clock;
                  return (
                    <div key={ticket.id} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, padding: '14px 20px', borderTop: '1px solid var(--border)' }}>
                      <StatusIcon size={16} style={{ color: 'var(--muted)', marginTop: 3, flexShrink: 0 }} aria-hidden="true" />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)', overflowWrap: 'anywhere' }}>{ticket.subject}</span>
                          <Label toon={cfg?.toon || 'stil'}>{cfg?.label || ticket.status.replace('_', ' ')}</Label>
                        </div>
                        <p style={{ fontSize: 13, color: 'var(--muted)', margin: '4px 0 0', lineHeight: 1.5, overflowWrap: 'anywhere' }}>{ticket.message}</p>
                        {ticket.admin_reply && (
                          <div style={{ marginTop: 8, padding: '8px 12px', borderRadius: 8, background: 'var(--status-success-bg)', borderLeft: '3px solid var(--status-success-border)' }}>
                            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--status-success-text)', marginBottom: 2 }}>Antwoord van support</div>
                            <p style={{ fontSize: 13, color: 'var(--text)', margin: 0, overflowWrap: 'anywhere' }}>{ticket.admin_reply}</p>
                          </div>
                        )}
                        <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 6 }}>{formatDate(ticket.created_at)}</div>
                      </div>
                    </div>
                  );
                })}
              </Lijst>
            </div>
          )}
        </div>
      )}
    </Werkblad>
  );
}

/**
 * XSS-veilige markdown-renderer.
 *
 * Strategie: eerst ALLE HTML escapen, dan markdown-tokens vervangen door
 * eigen veilige tags. Een payload als `<img src=x onerror="alert(1)">`
 * wordt na escapen `&lt;img src=x onerror=&quot;alert(1)&quot;&gt;` —
 * renders als zichtbare tekst, voert geen script uit. Voorheen liet de
 * regex-only-aanpak HTML-tags door, wat een XSS-vector was via CMS.
 */
function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderMarkdown(md: string): string {
  /* Step 1 — escape alle HTML in de bron. Niets kan onbedoeld als tag
     rendered worden vanaf hier. */
  const safe = escapeHtml(md);

  /* Step 2 — markdown-tokens vervangen door whitelisted tags. Alleen
     deze 5 patterns produceren HTML, en alleen met statische attribuut-
     waarden (geen user-input in attributen). */
  return safe
    .replace(/^### (.+)$/gm, '<h3 style="font-size:16px;font-weight:700;color:var(--text);margin:20px 0 8px">$1</h3>')
    .replace(/^## (.+)$/gm, '<h2 style="font-size:18px;font-weight:700;color:var(--text);margin:24px 0 10px">$1</h2>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/^- (.+)$/gm, '<li style="margin:4px 0;margin-left:20px">$1</li>')
    .replace(/^(\d+)\. (.+)$/gm, '<li style="margin:4px 0;margin-left:20px;list-style-type:decimal">$2</li>')
    .replace(/\n\n/g, '<br/><br/>')
    .replace(/\n/g, '<br/>');
}
