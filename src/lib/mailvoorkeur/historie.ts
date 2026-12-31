/** Minimale projectie van leads. De website stuurde leesbare tekst via public-lead-form. */
export type HistorischeLead = {
  organization_id: string
  source: string | null
  event_type: string | null
  email: string | null
  bericht: string | null
}

const afhaal = 'bericht over iets nieuws'
const specials = 'aanbiedingen'

// Volg uitsluitend dossierAlsTekst uit de website (tekstversie 3). V1 beloofde
// één bericht, V2 gebruikte andere tekst voor specials. Geen herinterpretatie.
function leesAanmelding(regels: string[], email: string, ookSpecials: boolean) {
  function veld(index: number, naam: string) {
    const prefix = naam.padEnd(26, '.') + ' '
    return regels[index]?.startsWith(prefix) ? regels[index].slice(prefix.length) : ''
  }

  const adres = veld(6, 'e-mail')
  const datum = veld(9, 'gegeven op')
  const herkomst = veld(10, 'herkomst')
  const token = veld(11, 'afmeldtoken')
  if (
    regels.length !== 22 || regels[0] !== 'AANMELDING — GEEN AANVRAAG' ||
    regels[1] || regels[2] !== 'Deze persoon heeft alleen een e-mailadres achtergelaten. Er is geen naam,' ||
    regels[3] !== 'geen telefoonnummer en geen bestelling gevraagd.' || regels[4] || regels[5] !== 'TOESTEMMING' ||
    adres !== email || adres.length > 200 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(adres) ||
    veld(7, 'afhaalmoment') !== 'JA' || veld(8, 'specials/aanbiedingen') !== (ookSpecials ? 'JA' : 'nee') ||
    !Number.isFinite(Date.parse(datum)) || new Date(datum).toISOString() !== datum ||
    !herkomst.startsWith('/') || herkomst.length > 120 || !/^[A-Za-z0-9_-]{32}$/.test(token) ||
    veld(12, 'tekstversie') !== '3' || regels[13] || regels[14] !== 'DE TEKST DIE ERBIJ STOND' ||
    regels[15] !== '[1] Laat je e-mailadres achter. We mailen als er iets nieuws te bestellen is.' ||
    regels[16] !== `[2] ${ookSpecials ? 'AANGEVINKT' : 'NIET aangevinkt'} — Stuur me ook af en toe een aanbieding.` ||
    regels[17] !== '[3] We gebruiken je adres alleen hiervoor. Afmelden kan altijd.' || regels[18] ||
    regels[19] !== (ookSpecials ? 'Deze persoon mag aanbiedingen ontvangen.' :
      'Deze persoon mag GEEN aanbiedingen ontvangen. Alleen bericht als er iets nieuws te bestellen is.') ||
    regels[20] || regels[21] !== 'Aangemeld via hopbites.nl.'
  ) return null
  return token
}

function leesAfmelding(regels: string[], soort: string, email: string) {
  const doel = soort === 'Afmelding — ' + afhaal ? 'afhaalmoment'
    : soort === 'Afmelding — ' + specials ? 'specials' : null
  const token = /^Afmeldtoken: ([A-Za-z0-9_-]{32,64})$/.exec(regels[4])?.[1]
  if (!doel || !token || email !== 'afmelding@hopbites.nl' ||
      regels.length !== 11 || regels[0] !== 'AFMELDING — MOET VERWERKT WORDEN' || regels[1] ||
      regels[2] !== `Iemand meldt zich af voor: ${doel === 'specials' ? specials : afhaal}.` || regels[3] ||
      regels[5] || regels[6] !== 'Zoek dit token op bij de aanmeldingen en zet dat ene doel uit.' ||
      regels[7] !== 'Het andere doel blijft staan — afmelden voor specials zet het bericht' ||
      regels[8] !== 'bij een afhaalmoment niet uit, en andersom.' || regels[9] ||
      regels[10] !== 'Verstuur geen bericht meer voor dit doel voordat dit verwerkt is.') return null
  return { doel, token } as const
}

/**
 * Telt aangeleverde dossiers, geen ontvangers. OokSpecials is een deel van
 * afhaalmoment. Afmeldingen zijn opdrachten, ook een match bewijst geen
 * verwerking. De openbare bron bewijst geen identiteit of volledigheid.
 * Geen enkele historische rij geeft hier verzendrecht, ook zonder waarschuwingen.
 */
export function inventariseerHistorie(leads: readonly HistorischeLead[], orgId: string) {
  if (typeof orgId !== 'string' || !orgId.trim() || orgId.trim() !== orgId) throw new Error('Organisatie vereist')
  const aanmeldingen = { afhaalmoment: 0, ookSpecials: 0 }
  const afmeldopdrachten = { afhaalmoment: 0, specials: 0, onduidelijk: 0 }
  const waarschuwingen = { oudeTekstversie: 0, ongeldigDossier: 0, onbekendToken: 0, dubbelToken: 0, meerdereDossiers: 0 }
  const adressen = new Set<string>()
  const tokens = new Set<string>()
  const opdrachten: string[] = []

  for (const lead of leads) {
    if (lead.organization_id !== orgId || lead.source !== 'public_form') continue
    const soort = lead.event_type ?? ''
    const regels = (lead.bericht ?? '').split(/\r?\n/)
    const email = (lead.email ?? '').trim().toLowerCase()
    if (/^afmelding\b/i.test(soort) || /^AFMELDING\b/i.test(regels[0])) {
      const opdracht = leesAfmelding(regels, soort, email)
      if (!opdracht) {
        afmeldopdrachten.onduidelijk++
        continue
      }
      afmeldopdrachten[opdracht.doel]++
      opdrachten.push(opdracht.token)
      continue
    }

    // Kerst, contact en wachtlijst vallen buiten deze twee doelen.
    if (/kerst|contact|wachtlijst/i.test(soort)) continue
    if (!/^aanmelding\b/i.test(soort) && !/^AANMELDING\b/i.test(regels[0])) continue
    if (/^tekstversie\.+ [12]$/.test(regels[12])) {
      waarschuwingen.oudeTekstversie++
      continue
    }
    const ookSpecials = soort === 'Aanmelding + specials'
    const token = ookSpecials || soort === 'Aanmelding afhaalmoment' ? leesAanmelding(regels, email, ookSpecials) : null
    if (!token) {
      waarschuwingen.ongeldigDossier++
      continue
    }
    aanmeldingen.afhaalmoment++
    if (ookSpecials) aanmeldingen.ookSpecials++
    // Een aanvulling kan een nieuw token hebben. Nooit automatisch samenvoegen.
    if (adressen.has(email)) waarschuwingen.meerdereDossiers++
    if (tokens.has(token)) waarschuwingen.dubbelToken++
    adressen.add(email)
    tokens.add(token)
  }

  for (const token of opdrachten) if (!tokens.has(token)) waarschuwingen.onbekendToken++
  return { aanmeldingen, afmeldopdrachten, waarschuwingen, vrijgegeven: 0 as const }
}
