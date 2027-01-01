import { controleerEtiket, markeer, streepjes, type EtiketInvoer, type Formaat } from './etiket';

type Afdruk={
    invoer:EtiketInvoer;aanvulling:string;formaat:Formaat;nummers:number[];soort:'proef'|'origineel'|'herdruk';
};

function barcode(doc:Document,ean:string){
    const {klein,patroon,code}=streepjes(ean)!;
    const ns='http://www.w3.org/2000/svg';
    const svg=doc.createElementNS(ns,'svg');
    // 0,375 mm per module, ongeveer 3 punten bij een 203 dpi printer.
    // Ruime witte zones en ook bij een kleinere rol steeds hetzelfde formaat.
    const breed=patroon.length+26;
    const hoog=klein?59:69;
    svg.setAttribute('viewBox','0 0 '+breed+' '+(hoog+5));
    svg.setAttribute('width',(breed*.375)+'mm');
    svg.setAttribute('height',((hoog+5)*.375)+'mm');
    svg.setAttribute('aria-label',code);
    const midden=klein?33:47;
    for(let i=0;i<patroon.length;i++){
        if(patroon[i]==='0')continue;
        const rand=i<3||i>=patroon.length-3||Math.abs(i-midden)<=2;
        const lijn=doc.createElementNS(ns,'rect');
        lijn.setAttribute('x',String(13+i));
        lijn.setAttribute('y','0');
        lijn.setAttribute('width','1');
        lijn.setAttribute('height',String(hoog+(rand?5:0)));
        lijn.setAttribute('fill','#000');
        svg.append(lijn);
    }
    return svg;
}

function vul(doc:Document,x:Afdruk){
    const {invoer:q,formaat:f,soort}=x;
    const a=q.artikel;
    const vel=f.kolommen>1;
    const stijl=doc.createElement('style');
    stijl.textContent=`
        @page{size:${vel?'210mm 297mm':f.breed+'mm '+f.hoog+'mm'};margin:0}
        *{box-sizing:border-box}html,body{margin:0;padding:0;background:#fff;color:#000}
        main{display:grid;grid-template-columns:repeat(${f.kolommen},${f.breed}mm);gap:${vel?'4mm':'0'};
            padding:${vel?'8mm 8mm':'0'};align-content:start;break-after:page}
        main:last-child{break-after:auto}
        article{width:${f.breed}mm;height:${f.hoog}mm;break-inside:avoid;padding:3mm;
            border:${vel?'0.2mm dashed #888':'none'};overflow-wrap:anywhere;font:9pt/1.16 Arial,sans-serif}
        section{margin-bottom:1mm;white-space:pre-line}
        .titel{font-weight:bold;font-size:12pt}.proef{font-weight:bold;text-transform:uppercase}
        footer{text-align:center;font-size:10pt;letter-spacing:1pt;white-space:nowrap;margin-top:1.4mm}
        svg{margin:0 auto 0.6mm;display:block}
    `;
    doc.head.append(stijl);
    const vet=markeer(a.ingredienten!,a.allergenen!).teksten;
    const groep=f.kolommen*f.rijen;
    let blad=doc.createElement('main');
    const voorbeeld=barcode(doc,a.ean);
    for(const [j,nr] of x.nummers.entries()){
        if(j%groep===0){blad=doc.createElement('main');doc.body.append(blad);}
        const etiket=doc.createElement('article');
        blad.append(etiket);
        const regel=(tekst:string,klasse='')=>{
            const vak=doc.createElement('section');
            vak.className=klasse;
            vak.textContent=tekst;
            etiket.append(vak);
            return vak;
        };
        if(soort==='proef')regel('Proefdruk · niet verkopen','proef');
        regel(a.naam+' · 450 g','titel');
        regel(q.soort+' '+q.datum.split('-').reverse().join('-')+' · '+a.bewaren);
        const lijst=regel('Ingrediënten: ');
        for(const deel of vet){
            const tekst=doc.createTextNode(deel.tekst);
            if(deel.vet){const sterk=doc.createElement('strong');sterk.append(tekst);lijst.append(sterk);}
            else lijst.append(tekst);
        }
        if(x.aanvulling.trim())regel(x.aanvulling.trim());
        regel(q.bedrijf.trim());
        regel('Partij '+q.partij.trim()+' · '+nr+' / '+q.aantal+(soort==='herdruk'?' · HERDRUK':''));
        const voet=doc.createElement('footer');
        voet.append(voorbeeld.cloneNode(true),doc.createTextNode(a.ean));
        etiket.append(voet);
    }
    // Elke sticker moet ook aan de onderzijde de witruimte overhouden.
    for(const vak of doc.querySelectorAll('article')){
        if(vak.querySelector('footer')!.getBoundingClientRect().bottom>vak.getBoundingClientRect().bottom-9||
            vak.scrollWidth>vak.clientWidth)throw Error('De tekst past niet op deze maat. Kies een groter etiket.');
    }
}

/** Alleen de browserdialoog. Het openen bewijst geen geslaagde afdruk. */
export function drukEtiketten(x:Afdruk){
    const fout=controleerEtiket(x.invoer);
    if(fout)throw Error(fout);
    if(!x.nummers.length||x.nummers.length>250||x.nummers.some((n,i)=>!Number.isInteger(n)||n<1||n>x.invoer.aantal||
        (i>0&&n!==x.nummers[i-1]+1))||(x.soort==='proef'&&x.nummers.length!==1))throw Error('Controleer de reeks.');
    const frame=document.createElement('iframe');
    frame.title='Etiketten afdrukken';
    frame.setAttribute('aria-hidden','true');
    frame.tabIndex=-1;
    frame.style.cssText='position:fixed;left:-1200px;top:0;width:900px;height:1100px;border:none;pointer-events:none';
    document.body.append(frame);
    try{
        if(!frame.contentWindow||!frame.contentDocument)throw Error('De browser kan het afdrukvoorbeeld niet openen.');
        vul(frame.contentDocument,x);
        const klaar=()=>frame.remove();
        frame.contentWindow.addEventListener('afterprint',klaar,{once:true});
        window.setTimeout(klaar,120000);
        frame.contentWindow.print();
    }catch(e){frame.remove();throw e;}
}
