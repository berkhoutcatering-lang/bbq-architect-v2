'use server'

import { z } from 'zod'
import { createServerSupabase } from '@/lib/supabase-server'
import { inventariseerHistorie, type HistorischeLead } from '@/lib/mailvoorkeur/historie'

type Antwoord = {
  gebruiker: string
  organisatie: string
  telling: ReturnType<typeof inventariseerHistorie>
} | { error: string }

const onvolledig = { error: 'De oude dossiers zijn niet volledig gelezen. Probeer het opnieuw.' }
const rij = z.object({
  id: z.string().regex(/^[1-9]\d*$/),
  organization_id: z.string(),
  source: z.literal('public_form'),
  event_type: z.string().regex(/^(aanmelding|afmelding)/i),
  email: z.string().nullable(),
  bericht: z.string().nullable(),
})

async function lees(organisatie: string, signaal: AbortSignal): Promise<Antwoord> {
  const sb = await createServerSupabase()
  const { data: { user }, error: authFout } = await sb.auth.getUser()
  if (authFout || !user?.id) return { error: 'Log opnieuw in om de oude dossiers te tellen.' }
  if (signaal.aborted) return onvolledig
  const { data: lid, error } = await sb.from('organization_members')
    .select('organization_id,user_id,status,role')
    .eq('organization_id', organisatie).eq('user_id', user.id).eq('status', 'active').eq('role', 'Admin')
    .abortSignal(signaal).maybeSingle()
  if (error || lid?.organization_id !== organisatie || lid.user_id !== user.id ||
      lid.status !== 'active' || lid.role !== 'Admin') {
    return { error: 'Alleen een beheerder van deze winkel kan de oude dossiers tellen.' }
  }

  // Het bereik, de sortering en de exacte telling gelden steeds voor dezelfde selectie.
  // Een veranderend totaal, een gat of een herhaalde rij mag geen deeltelling opleveren.
  const leads: HistorischeLead[] = []
  let totaal: number | undefined
  let vorigeId = BigInt(0)
  do {
    if (signaal.aborted) return onvolledig
    const { data, error, count } = await sb.from('leads')
      .select('id::text,organization_id,source,event_type,email,bericht', { count: 'exact' })
      .eq('organization_id', organisatie).eq('source', 'public_form')
      .or('event_type.ilike.Aanmelding%,event_type.ilike.Afmelding%')
      .order('id', { ascending: true }).range(leads.length, leads.length + 499).abortSignal(signaal)
    if (signaal.aborted || error || !Array.isArray(data) || count == null || !Number.isSafeInteger(count) ||
        (totaal !== undefined && count !== totaal) || data.length !== Math.min(500, count - leads.length)) {
      return onvolledig
    }
    totaal = count
    for (const waarde of data) {
      const lead = rij.parse(waarde)
      const id = BigInt(lead.id)
      if (lead.organization_id !== organisatie || id <= vorigeId) return onvolledig
      vorigeId = id
      leads.push({ ...lead, email:lead.email, bericht:lead.bericht })
    }
  } while (leads.length < totaal)

  return { gebruiker: user.id, organisatie, telling: inventariseerHistorie(leads, organisatie) }
}

/** Alleen op verzoek. Eén tijdslimiet voor de sessie, het lidmaatschap en alle pagina's samen. */
export async function telOudeDossiers(keuze: unknown): Promise<Antwoord> {
  const gekozen = z.uuid().safeParse(keuze)
  if (!gekozen.success) return { error: 'Kies eerst je winkel.' }
  const stop = new AbortController()
  const eind = new Promise<Antwoord>(resolve => stop.signal.addEventListener('abort', () => resolve(onvolledig), { once: true }))
  const klok = setTimeout(() => stop.abort(), 6000)
  try {
    return await Promise.race([lees(gekozen.data, stop.signal), eind])
  } catch {
    // De fout van de bron kan persoonsgegevens bevatten.
    return onvolledig
  } finally {
    clearTimeout(klok)
  }
}
