/**
 * Opstartmeter: hoe vaak verspringt het scherm bij openen, en wanneer staat het stil?
 *
 * Aan met `?meet=1` (blijft aan in dit tabblad), uit met `?meet=0`. Zonder die
 * vlag doet het script niets behalve één regel lezen.
 *
 * Het script staat inline in <head>, zodat het meet vanaf de allereerste
 * milliseconde — vóór React, vóór de data. Elk beeldje (requestAnimationFrame)
 * (en elke 50 ms, ook als het tabblad geen beeldjes tekent) maakt het een vingerafdruk van wat je ziet: welke fase (leeg, laadscherm,
 * app), hoeveel "Laden…" er nog staat en waar de blokken in beeld staan. Elke
 * nieuwe vingerafdruk is één beeld. Na 15 s toont het een kaartje linksonder en
 * bewaart het de meting in localStorage (`ba_metingen`, laatste 20).
 *
 * Zelfde meter voor vóór en na, op desktop en telefoon.
 */

export interface Meting {
    pad: string;
    op: string;
    /** Aantal verschillende beelden na het eerste lege beeld. 1 = in één keer. */
    beelden: number;
    /** Eerste beeld met inhoud (ms sinds start navigatie). */
    eersteInhoud: number | null;
    /** Laatste verandering in beeld: daarna staat het stil (ms). */
    rust: number;
    /** Opgetelde layout shift (CLS). */
    cls: number;
    /** Tijdlijn: [ms, fase]. */
    tijdlijn: [number, string][];
}

/** Zuiver: mediaan van een rij getallen (null bij leeg). */
export function mediaan(rij: number[]): number | null {
    if (rij.length === 0) return null;
    const s = [...rij].sort((a, b) => a - b);
    const m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

/** Zuiver: samenvatting van een reeks metingen. */
export function vatSamen(metingen: Pick<Meting, 'beelden' | 'eersteInhoud' | 'rust' | 'cls'>[]) {
    return {
        aantal: metingen.length,
        beelden: mediaan(metingen.map((m) => m.beelden)),
        eersteInhoud: mediaan(metingen.map((m) => m.eersteInhoud).filter((x): x is number => x !== null)),
        rust: mediaan(metingen.map((m) => m.rust)),
        cls: metingen.length ? Math.round((metingen.reduce((s, m) => s + m.cls, 0) / metingen.length) * 1000) / 1000 : null,
    };
}

/** Het inline script. Bewust oud JavaScript zonder afhankelijkheden: het draait vóór alles. */
export const OPSTART_METER_SCRIPT = `(function(){try{
var q=location.search,ss=window.sessionStorage;
if(/[?&]meet=0/.test(q)){ss.removeItem('ba_meet');return}
if(!(/[?&]meet=1/.test(q)||ss.getItem('ba_meet')==='1'))return;
ss.setItem('ba_meet','1');
var P=performance,log=[],last='',cls=0,klaar=false,eerste=null;
try{new PerformanceObserver(function(l){l.getEntries().forEach(function(e){if(!e.hadRecentInput)cls+=e.value})}).observe({type:'layout-shift',buffered:true})}catch(e){}
function fase(){var b=document.body;if(!b)return 'leeg';
if(getComputedStyle(b).visibility==='hidden')return 'leeg';
var app=document.querySelector('.wr-app');var t=(b.innerText||'').trim();
if(!app)return t?(/^Laden/.test(t)||/\\nLaden/.test(t)?'laadscherm':'pagina'):'leeg';
var m=document.querySelector('main#main-content')||app;var mt=m.innerText||'';
var nl=mt.split('Laden').length-1;
var sk=m.querySelectorAll('.animate-pulse,[data-skelet]').length;
var h=window.innerHeight,pos=[];
var els=m.querySelectorAll('h1,h2,h3,nav,section,[class*="blok"],[class*="vd-"]');
for(var i=0;i<els.length&&pos.length<14;i++){var r=els[i].getBoundingClientRect();if(r.height>0&&r.top<h&&r.bottom>0)pos.push(Math.round(r.top/4)*4+':'+Math.round(r.height/8)*8)}
return 'app|laden:'+nl+'|skelet:'+sk+'|'+pos.join(',')+'|w:'+(document.querySelector('[data-start-wacht]')?1:0)+'|rs:'+document.readyState}
function kijk(){if(klaar)return;var f;try{f=fase()}catch(e){f='fout'}var t=Math.round(P.now());
if(f!==last){log.push([t,f]);last=f;if(eerste===null&&f!=='leeg')eerste=t}}
function stap(){kijk();if(!klaar)requestAnimationFrame(stap)}
window.__baMeetLog=log;
function rond(){klaar=true;
var beelden=log.filter(function(x){return x[1]!=='leeg'}).length;
var rust=log.length?log[log.length-1][0]:0;
var m={pad:location.pathname,op:new Date().toISOString(),beelden:beelden,eersteInhoud:eerste,rust:rust,cls:Math.round(cls*1000)/1000,
tijdlijn:log.map(function(x){return [x[0],x[1].split('|').slice(0,3).join(' ')]})};
try{var oud=JSON.parse(localStorage.getItem('ba_metingen')||'[]');oud.push(m);localStorage.setItem('ba_metingen',JSON.stringify(oud.slice(-20)))}catch(e){}
window.__baMeting=m;try{console.table(m.tijdlijn)}catch(e){}
var d=document.createElement('div');d.setAttribute('data-ba-meter','');
d.style.cssText='position:fixed;left:8px;bottom:8px;z-index:2147483647;background:#111;color:#fff;font:12px/1.4 monospace;padding:8px 10px;border-radius:8px;opacity:.92;pointer-events:none';
d.textContent='Meting '+m.pad+' · beelden '+m.beelden+' · eerste '+(m.eersteInhoud/1000).toFixed(2)+' s · rust '+(m.rust/1000).toFixed(2)+' s · CLS '+m.cls;
document.body.appendChild(d)}
requestAnimationFrame(stap);
/* Ook zonder beeldjes (tabblad op de achtergrond) blijven kijken, en altijd afronden. */
var iv=setInterval(kijk,50);
setTimeout(function(){clearInterval(iv);kijk();rond()},Math.max(0,15000-P.now()));
}catch(e){}})();`;
