/**
 * Reken met de decimale schrijfwijze van de ontvangen hoeveelheden. Gebruik
 * BigInt alleen tijdens het rekenen. Opslag en berichten houden hun number.
 * Dezelfde regels gelden in Architect en Toonbank, ook voor kleine porties.
 */
function decimaal(n: number) {
  const [basis = '', exponent = '0'] = String(n).split('e');
  const punt = basis.indexOf('.');
  const schaal = (punt < 0 ? 0 : basis.length - punt - 1) - Number(exponent);
  return { waarde: BigInt(basis.replace('.', '')), schaal };
}

function gelijkSchalen(a: number, b: number) {
  const x = decimaal(a);
  const y = decimaal(b);
  const schaal = Math.max(x.schaal, y.schaal);
  return {
    links: x.waarde * BigInt('1' + '0'.repeat(schaal - x.schaal)),
    rechts: y.waarde * BigInt('1' + '0'.repeat(schaal - y.schaal)),
    schaal,
  };
}

export function som(a: number, b: number): number {
  if (Number.isSafeInteger(a) && Number.isSafeInteger(b)) return a + b;
  const { links, rechts, schaal } = gelijkSchalen(a, b);
  return Number(`${links + rechts}e${-schaal}`);
}

export function maal(a: number, b: number): number {
  if (Number.isSafeInteger(a) && Number.isSafeInteger(b)) return a * b;
  const x = decimaal(a);
  const y = decimaal(b);
  return Number(`${x.waarde * y.waarde}e${-x.schaal - y.schaal}`);
}

export function helePakketten(vrij: number, perStuk: number): number {
  if (!(perStuk > 0) || !Number.isFinite(vrij) || !Number.isFinite(perStuk)) return 0;
  if (Number.isSafeInteger(vrij) && Number.isSafeInteger(perStuk)) return Math.floor(vrij / perStuk);
  const { links, rechts } = gelijkSchalen(vrij, perStuk);
  // BigInt kapt af richting nul. Bij een tekort is ook een deel van een pakket negatief.
  return Number(links / rechts) - (links % rechts < BigInt(0) ? 1 : 0);
}
