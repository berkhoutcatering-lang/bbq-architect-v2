/** Zo leest de tekst op de sticker: allergenen in hoofdletters. */
const metSterren = (tekst: string) => tekst.split(/(\*[^*]+\*)/).map((d, i) => (d.startsWith('*') ? <strong key={i}>{d.slice(1, -1)}</strong> : d));

export default function StickerTekst({ ingredienten, allergenen }: { ingredienten: string[]; allergenen: string[] }) {
    return (
        <div className="et-sticker">
            {ingredienten.length > 0 ? <p>{metSterren(ingredienten.join(', '))}</p>
                : allergenen.length > 0 ? <p>{allergenen[0] === 'geen' ? 'Geen allergenen' : <>Bevat: <strong>{allergenen.join(', ')}</strong></>}</p>
                : <p className="et-stil">Er staat nog niets op.</p>}
        </div>
    );
}
