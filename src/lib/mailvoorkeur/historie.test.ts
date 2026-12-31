import { describe, expect, it } from 'vitest'
import { inventariseerHistorie, type HistorischeLead } from './historie'

const token = 'A'.repeat(32)
const ander = 'a'.repeat(32)
const basis = { organization_id: 'winkel', source: 'public_form' }

function aan(extra = false, code = token, email = 'proef@example.test') {
  return {
    ...basis, email, event_type: extra ? 'Aanmelding + specials' : 'Aanmelding afhaalmoment',
    bericht: `AANMELDING — GEEN AANVRAAG

Deze persoon heeft alleen een e-mailadres achtergelaten. Er is geen naam,
geen telefoonnummer en geen bestelling gevraagd.

TOESTEMMING
e-mail.................... ${email}
afhaalmoment.............. JA
specials/aanbiedingen..... ${extra ? 'JA' : 'nee'}
gegeven op................ 2026-11-09T12:00:00.000Z
herkomst.................. /bites
afmeldtoken............... ${code}
tekstversie............... 3

DE TEKST DIE ERBIJ STOND
[1] Laat je e-mailadres achter. We mailen als er iets nieuws te bestellen is.
[2] ${extra ? 'AANGEVINKT' : 'NIET aangevinkt'} — Stuur me ook af en toe een aanbieding.
[3] We gebruiken je adres alleen hiervoor. Afmelden kan altijd.

${extra ? 'Deze persoon mag aanbiedingen ontvangen.' : 'Deze persoon mag GEEN aanbiedingen ontvangen. Alleen bericht als er iets nieuws te bestellen is.'}

Aangemeld via hopbites.nl.`,
  }
}

function af(doel = 'bericht over iets nieuws', code = token) {
  return {
    ...basis, email: 'afmelding@hopbites.nl', event_type: 'Afmelding — ' + doel,
    bericht: `AFMELDING — MOET VERWERKT WORDEN

Iemand meldt zich af voor: ${doel}.

Afmeldtoken: ${code}

Zoek dit token op bij de aanmeldingen en zet dat ene doel uit.
Het andere doel blijft staan — afmelden voor specials zet het bericht
bij een afhaalmoment niet uit, en andersom.

Verstuur geen bericht meer voor dit doel voordat dit verwerkt is.`,
  }
}

const tel = (leads: readonly HistorischeLead[]) => inventariseerHistorie(leads, 'winkel')

describe('historische websiteleads', () => {
  it('telt alleen het aangevinkte deel als specials en geeft ook schone dossiers nooit vrij', () => {
    const eerste = aan()
    const tweede = aan(true, ander, 'ander@example.test')
    const uitkomst = tel([eerste, { ...tweede, bericht: tweede.bericht.replace(/\n/g, '\r\n') }])
    expect(uitkomst.aanmeldingen).toEqual({ afhaalmoment: 2, ookSpecials: 1 })
    expect(uitkomst.vrijgegeven).toBe(0)
    expect(Object.values(uitkomst.waarschuwingen).every(n => n === 0)).toBe(true)
  })

  it('telt afmeldopdrachten apart per doel en vertrouwt de volgorde niet', () => {
    const data = Object.freeze([af('aanbiedingen'), aan(true), af()])
    const uitkomst = tel(data)
    expect(uitkomst.afmeldopdrachten).toEqual({ afhaalmoment: 1, specials: 1, onduidelijk: 0 })
    expect(uitkomst.waarschuwingen.onbekendToken).toBe(0)
    expect(tel([...data].reverse())).toEqual(uitkomst)
    expect(uitkomst.vrijgegeven).toBe(0)
  })

  it('verplicht de organisatie en koppelt nooit over organisaties of bronnen heen', () => {
    for (const org of ['', ' ', ' winkel ']) expect(() => inventariseerHistorie([aan()], org)).toThrow('Organisatie vereist')
    const uitkomst = tel([{ ...aan(), organization_id: 'andere' }, { ...aan(), source: 'import' },
      { ...af(), organization_id: 'andere' }, af()])
    expect(uitkomst.aanmeldingen.afhaalmoment).toBe(0)
    expect(uitkomst.waarschuwingen.onbekendToken).toBe(1)
    expect(uitkomst.vrijgegeven).toBe(0)
  })

  it('negeert contact, kerst en wachtlijst, zelfs met het dossier in de vrije tekst', () => {
    expect(tel(['Contact', 'Aanmelding Kerst-Box', 'Wachtlijst'].map(event_type => ({ ...aan(true), event_type })))).toEqual(tel([]))
  })

  it('houdt afwijkende tekst, metadata, ongeldige datum en oude versies apart', () => {
    const a = aan()
    const wijzig = (van: string, naar: string) => ({ ...a, bericht: a.bericht.replace(van, naar) })
    const uitslag = tel([wijzig('... 3\n', '... 1\n'), wijzig('... 3\n', '... 2\n'), wijzig('... 3\n', '... 4\n'),
      wijzig('NIET aangevinkt', 'AANGEVINKT'), wijzig('2026-11-09', '2026-02-31'), wijzig('/bites', '/bites\nextra'),
      wijzig(token, 'kort'), wijzig('Afmelden kan altijd.', ''), { ...a, bericht: null },
      { ...a, email: 'onjuist@example.test' }, { ...a, event_type: 'Aanmelding + specials' }, af()])
    expect(uitslag.aanmeldingen.afhaalmoment).toBe(0)
    expect(uitslag.waarschuwingen).toMatchObject({ oudeTekstversie: 2, ongeldigDossier: 9, onbekendToken: 1 })
    expect(uitslag.vrijgegeven).toBe(0)
  })

  it('signaleert onbekende tokens hoofdlettergevoelig en laat onduidelijke afmeldingen zichtbaar', () => {
    const uitslag = tel([aan(), af('aanbiedingen', ander), af('aanbiedingen', 'kort'), af('anders'),
      { ...af(), event_type: 'Afmelding — aanbiedingen' }, { ...af(), bericht: null }])
    expect(uitslag.afmeldopdrachten).toEqual({ afhaalmoment: 0, specials: 1, onduidelijk: 4 })
    expect(uitslag.waarschuwingen.onbekendToken).toBe(1)
    expect(uitslag.vrijgegeven).toBe(0)
  })

  it('signaleert aanvullingen en dubbele tokens zonder persoonsgegevens of vrije tekst terug te geven', () => {
    const uitslag = tel([aan(), { ...aan(true, ander), email: ' Proef@EXAMPLE.test ' }, aan(true, token, 'twee@example.test'), af()])
    expect(uitslag.waarschuwingen).toMatchObject({ meerdereDossiers: 1, dubbelToken: 1 })
    expect(uitslag.vrijgegeven).toBe(0)
    for (const waarde of [token, ander, 'example.test', 'hopbites.nl', '/bites', 'winkel']) {
      expect(JSON.stringify(uitslag)).not.toContain(waarde)
    }
  })
})
