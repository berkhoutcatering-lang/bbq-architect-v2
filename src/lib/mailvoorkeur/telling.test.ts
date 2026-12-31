import { afterEach, expect, it, vi } from 'vitest'
import { telOudeDossiers } from '@/app/kantoor/week/mail/actions'
import { createServerSupabase } from '@/lib/supabase-server'

vi.mock('@/lib/supabase-server', () => ({ createServerSupabase: vi.fn() }))

const org = '0f76e309-8a87-4672-87f1-561752c7636c'
const lid = { organization_id: org, user_id: 'maker', status: 'active', role: 'Admin' }
const rij = {
  id: '1', organization_id: org, source: 'public_form', event_type: 'Afmelding — aanbiedingen',
  email: 'fictief@example.test', bericht: 'Onleesbaar dossier met gevoelige tekst',
}
const vol = Array.from({ length: 500 }, (_, i) => ({ ...rij, id: String(i + 1) }))
const pagina = { data: [rij], count: 1, error: null }

function bron(lidmaatschap: typeof lid | null = lid, ingelogd = true) {
  function query() {
    return { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), abortSignal: vi.fn().mockReturnThis() }
  }
  const leden = { ...query(), maybeSingle: vi.fn().mockResolvedValue({ data: lidmaatschap, error: null }) }
  const leads = {
    ...query(), order: vi.fn().mockReturnThis(), range: vi.fn().mockReturnThis(), or: vi.fn().mockReturnThis(),
    abortSignal: vi.fn().mockResolvedValue(pagina),
  }
  const db = {
    auth: { getUser: vi.fn().mockResolvedValue({ data: { user: ingelogd ? { id: 'maker' } : null }, error: null }) },
    from: vi.fn((naam: string) => naam === 'organization_members' ? leden : leads),
  }
  vi.mocked(createServerSupabase).mockResolvedValue(db as never)
  return { db, leden, leads }
}

afterEach(() => {
  vi.clearAllMocks()
  vi.useRealTimers()
})

it('controleert de winkel en sessie voordat het lidmaatschap wordt opgehaald', async () => {
  for (const waarde of [null, {}, 'winkel', org + ',andere']) expect(await telOudeDossiers(waarde)).toHaveProperty('error')
  expect(createServerSupabase).not.toHaveBeenCalled()
  const { db } = bron(lid, false)
  expect(await telOudeDossiers(org)).toHaveProperty('error')
  expect(db.from).not.toHaveBeenCalled()
})

it('leest geen dossiers zonder actief beheerderslidmaatschap in precies deze winkel', async () => {
  for (const lidmaatschap of [null, { ...lid, role: 'Kok' }, { ...lid, status: 'inactive' },
    { ...lid, organization_id: 'ander' }, { ...lid, user_id: 'ander' }]) {
    const { db } = bron(lidmaatschap)
    expect(await telOudeDossiers(org)).toHaveProperty('error')
    expect(db.from.mock.calls).toEqual([['organization_members']])
  }
})

it('vraagt alleen de benodigde velden van websiteaanmeldingen en afmeldingen in deze winkel op', async () => {
  const { db, leden, leads } = bron()
  const uit = await telOudeDossiers(org)
  expect(db.from.mock.calls).toEqual([['organization_members'], ['leads']])
  expect(leden.eq.mock.calls).toEqual([['organization_id', org], ['user_id', 'maker'], ['status', 'active'], ['role', 'Admin']])
  expect(leads.select).toHaveBeenCalledWith('id::text,organization_id,source,event_type,email,bericht', { count: 'exact' })
  expect(leads.eq.mock.calls).toEqual([['organization_id', org], ['source', 'public_form']])
  expect(leads.or).toHaveBeenCalledWith('event_type.ilike.Aanmelding%,event_type.ilike.Afmelding%')
  expect(leads.order).toHaveBeenCalledWith('id', { ascending: true })
  expect(uit).toMatchObject({ gebruiker: 'maker', organisatie: org, telling: { afmeldopdrachten: { onduidelijk: 1 }, vrijgegeven: 0 } })
  expect(Object.keys(uit).sort()).toEqual(['gebruiker', 'organisatie', 'telling'])
  for (const tekst of [rij.email, rij.bericht, rij.event_type]) expect(JSON.stringify(uit)).not.toContain(tekst)
})

it('onderscheidt een volledige lege selectie van een ontbrekende telling', async () => {
  const { leads } = bron()
  leads.abortSignal.mockResolvedValueOnce({ data: [], count: 0, error: null })
  expect(await telOudeDossiers(org)).toMatchObject({ telling: { aanmeldingen: { afhaalmoment: 0 }, vrijgegeven: 0 } })
})

it('leest alle pagina’s met één tijdslimiet en zonder afronding van bigint-id’s', async () => {
  const { leads } = bron()
  leads.abortSignal.mockResolvedValueOnce({ ...pagina, data: vol, count: 502 })
    .mockResolvedValueOnce({ ...pagina, data: [{ ...rij, id: '9007199254740992' }, { ...rij, id: '9007199254740993' }], count: 502 })
  expect(await telOudeDossiers(org)).toMatchObject({ telling: { afmeldopdrachten: { onduidelijk: 502 } } })
  expect(leads.range.mock.calls).toEqual([[0, 499], [500, 999]])
  expect(leads.abortSignal.mock.calls[0][0]).toBe(leads.abortSignal.mock.calls[1][0])
})

it('geeft geen deeltelling bij een dubbel id, een gewijzigd totaal of een fout op de laatste pagina', async () => {
  for (const laatste of [{ data: [vol[499]], count: 501 }, { data: [], count: 500 },
    { data: [], count: 501 }, { data: null, count: null, error: rij.email }]) {
    const { leads } = bron()
    leads.abortSignal.mockResolvedValueOnce({ ...pagina, data: vol, count: 501 }).mockResolvedValueOnce(laatste)
    const uit = await telOudeDossiers(org)
    expect(Object.keys(uit)).toEqual(['error'])
    expect(JSON.stringify(uit)).not.toContain(rij.email)
  }
})

it('verwerpt onvolledige, ongeldige en verkeerd gefilterde brongegevens zonder de inhoud terug te geven', async () => {
  for (const afwijking of [{ count: null }, { count: 2 }, { count: 0 }, { error: rij.bericht }, { data: null },
    ...[{ id: null }, { organization_id: 'ander' }, { source: 'ander' }, { event_type: 'Contact' },
      { bericht: undefined }].map(veld => ({ data: [{ ...rij, ...veld }] }))]) {
    const { leads } = bron()
    leads.abortSignal.mockResolvedValueOnce({ ...pagina, ...afwijking })
    const uit = await telOudeDossiers(org)
    expect(Object.keys(uit)).toEqual(['error'])
    expect(JSON.stringify(uit)).not.toContain(rij.bericht)
  }
})

it('breekt na zes seconden af, ook als de bron zelf niet meer reageert', async () => {
  vi.useFakeTimers()
  const { leads } = bron()
  leads.abortSignal.mockReturnValue(new Promise(() => {}))
  const antwoord = telOudeDossiers(org)
  await vi.advanceTimersByTimeAsync(6000)
  expect(await antwoord).toHaveProperty('error')
  expect(leads.abortSignal.mock.calls[0][0].aborted).toBe(true)
})
