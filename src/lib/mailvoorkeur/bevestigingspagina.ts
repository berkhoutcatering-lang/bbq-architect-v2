import 'server-only';

import { randomBytes } from 'node:crypto';

/** Zelfstandige pagina zonder externe scripts, cookies, statistieken of invoer uit de URL op de server. */
export function bevestigingspagina() {
    const nonce = randomBytes(20).toString('base64');
    const html = `<!doctype html>
<html lang="nl"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Jouw mailkeuze · Hop &amp; Bites</title>
<style nonce="${nonce}">
body { margin:0; color:#223929; background:#f6f3eb; font:17px/1.5 system-ui,sans-serif; }
main { max-width:32rem; margin:clamp(1rem,10vh,6rem) auto; padding:clamp(1.25rem,5vw,3rem); }
small { color:#895035; font-weight:700; letter-spacing:.12em; text-transform:uppercase; }
h1 { margin:.75rem 0 1.5rem; font:600 clamp(2rem,7vw,2.7rem)/1.1 Georgia,serif; }
button { padding:1rem 1.25rem; border:0; border-radius:.6rem; color:white; background:#264936; font:inherit; font-weight:600; cursor:pointer; }
button:focus-visible { outline:3px solid #895035; outline-offset:3px; }
button:disabled { opacity:.65; }
</style></head>
<body><main>
<small>Hop &amp; Bites · Schoonoord</small>
<h1>Jouw mailkeuze</h1>
<p id="keuze"></p>
<p id="uitleg">Je andere keuzes blijven hetzelfde. Als je niets doet, verandert er niets.</p>
<button type="button" id="knop" hidden>Ja, bevestig mijn keuze</button>
<p id="melding" role="status" aria-live="polite"></p>
<noscript>Schakel JavaScript in en open de link opnieuw om je keuze te bevestigen.</noscript>
</main>
<script nonce="${nonce}">
(() => {
    const knop = document.getElementById('knop');
    const melding = document.getElementById('melding');
    const uitleg = document.getElementById('uitleg');
    const keuze = document.getElementById('keuze');
    // Een tweede link in hetzelfde tabblad kan alleen het fragment veranderen.
    // Lees die als een nieuwe pagina, zonder de eerdere keuze te hergebruiken.
    window.addEventListener('hashchange', () => {
        knop.disabled = true;
        location.reload();
    });
    const gegevens = /^#(afhaalmoment|specials)[.]([A-Za-z0-9_-]{43})$/.exec(location.hash);
    history.replaceState(null, '', location.pathname);
    if (!gegevens) {
        uitleg.hidden = true;
        melding.textContent = 'Open de volledige link uit je bevestigingsmail.';
        return;
    }
    const [, doel, code] = gegevens;
    const naam = doel === 'specials' ? 'aanbiedingen' : 'berichten over nieuw aanbod';
    keuze.textContent = 'Wil je ' + naam + ' van Hop & Bites per e-mail ontvangen?';
    knop.hidden = false;
    knop.addEventListener('click', async () => {
        if (knop.disabled) return;
        knop.disabled = true;
        melding.textContent = 'Je keuze wordt verwerkt…';
        try {
            const res = await fetch(location.pathname, {
                method:'POST', headers:{'Content-Type':'application/json'},
                credentials:'omit', cache:'no-store', redirect:'error',
                body:JSON.stringify({doel,code}), signal:AbortSignal.timeout(10000),
            });
            if (res.status === 200 && (await res.json()).ok === true) {
                melding.textContent = 'Bedankt. Je keuze voor ' + naam + ' is bevestigd.';
            } else if (res.status === 410) {
                melding.textContent = 'Deze link is verlopen, al gebruikt of niet meer geldig.';
            } else { throw Error(); }
            knop.hidden = true;
            uitleg.hidden = true;
            keuze.hidden = true;
        } catch {
            melding.textContent = 'We konden het resultaat niet controleren. Probeer het nog eens.';
            knop.disabled = false;
        }
    });
})();
</script></body></html>`;
    return new Response(html, { headers:{
        'Content-Type':'text/html; charset=utf-8',
        'Cache-Control':'private, no-store',
        'Referrer-Policy':'no-referrer',
        'X-Content-Type-Options':'nosniff',
        'X-Robots-Tag':'noindex, nofollow',
        'Content-Security-Policy':"default-src 'none'; script-src 'nonce-" + nonce + "'; style-src 'nonce-" + nonce +
            "'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    } });
}
