import type { Design, Product, Variant } from "../shared/types.ts";

// Ready-made designs that ship with Forma, so the home feed is never empty.
// Artwork is plain vector SVG on a 600 x 600 chest print area.
const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600">${body}</svg>`;
const BLANK = svg("");

const art = {
  ikat: (c: string) => svg(`<path d="M300 60 L500 300 L300 540 L100 300 Z" fill="none" stroke="${c}" stroke-width="40"/><path d="M300 200 L385 300 L300 400 L215 300 Z" fill="${c}"/>`),
  suzani: (c: string) => svg(`<g fill="none" stroke="${c}" stroke-width="22"><circle cx="300" cy="300" r="150"/><circle cx="300" cy="300" r="80"/></g><g fill="${c}"><circle cx="300" cy="95" r="32"/><circle cx="300" cy="505" r="32"/><circle cx="95" cy="300" r="32"/><circle cx="505" cy="300" r="32"/><circle cx="300" cy="300" r="30"/></g>`),
  arch: (c: string) => svg(`<path d="M150 540V300a150 150 0 0 1 300 0v240" fill="none" stroke="${c}" stroke-width="36"/><path d="M230 540V320a70 70 0 0 1 140 0v220" fill="none" stroke="${c}" stroke-width="22"/>`),
  tiles: (c: string) => svg(`<defs><pattern id="t" width="100" height="100" patternUnits="userSpaceOnUse"><rect x="25" y="25" width="50" height="50" fill="${c}"/><rect x="25" y="25" width="50" height="50" fill="${c}" transform="rotate(45 50 50)"/></pattern></defs><rect x="100" y="100" width="400" height="400" rx="24" fill="url(#t)"/>`),
  orbit: (c: string) => svg(`<circle cx="300" cy="300" r="210" fill="none" stroke="${c}" stroke-width="18" stroke-dasharray="4 42" stroke-linecap="round"/><circle cx="300" cy="300" r="64" fill="${c}"/>`),
  pomegranate: (c: string, d: string) => svg(`<circle cx="300" cy="330" r="170" fill="${c}"/><path d="M250 165 L270 120 L300 150 L330 120 L350 165 Z" fill="${c}"/><g fill="${d}"><circle cx="250" cy="300" r="18"/><circle cx="300" cy="280" r="18"/><circle cx="350" cy="300" r="18"/><circle cx="275" cy="345" r="18"/><circle cx="325" cy="345" r="18"/><circle cx="300" cy="395" r="18"/></g>`),
  nomad: (c: string) => svg(`<text x="300" y="320" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-weight="800" font-size="140" letter-spacing="8" fill="${c}">NOMAD</text><text x="300" y="380" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="34" letter-spacing="12" fill="${c}">TASHKENT</text>`),
  toshkent: (c: string) => svg(`<text x="300" y="315" text-anchor="middle" font-family="Georgia, serif" font-style="italic" font-size="120" fill="${c}">Toshkent</text><rect x="200" y="350" width="200" height="6" rx="3" fill="${c}"/>`),
  waves: (c: string) => svg(`<g fill="none" stroke="${c}" stroke-width="22" stroke-linecap="round"><path d="M100 220 q50 -50 100 0 t100 0 t100 0 t100 0"/><path d="M100 300 q50 -50 100 0 t100 0 t100 0 t100 0"/><path d="M100 380 q50 -50 100 0 t100 0 t100 0 t100 0"/></g>`),
  // single seamless tiles for sleeve and hem patterns
  tile: (c: string) => svg(`<rect x="150" y="150" width="300" height="300" fill="${c}"/><rect x="150" y="150" width="300" height="300" fill="${c}" transform="rotate(45 300 300)"/>`),
  wave: (c: string) => svg(`<path d="M0 300 q150 -150 300 0 t300 0" fill="none" stroke="${c}" stroke-width="70" stroke-linecap="round"/>`),
  chimgan: (c: string) => svg(`<path d="M80 470 L230 220 L300 320 L380 170 L520 470 Z" fill="${c}"/><circle cx="440" cy="150" r="36" fill="none" stroke="${c}" stroke-width="16"/>`),
};

const v = (key: Variant["key"], name: string, description: string, garmentColor: string, body: string, ink: string[] = []): Variant => ({ key, name, description, garmentColor, inkColors: ink, svg: body });

function item(id: string, product: Product, prompt: string, brief: Design["brief"], variants: Variant[]): Design {
  return { id: `cat-${id}`, userId: 0, author: "Forma", prompt, product, brief, variants, createdAt: 0 };
}

export const BASICS: Design[] = [
  item("hoodie", "hoodie", "Classic heavyweight hoodie, no print", { palette: "3 colours", motif: "Plain", print: "No print" }, [
    v("A", "Black", "Classic hoodie in black.", "#1C1D1F", BLANK),
    v("B", "Heather", "Classic hoodie in heather grey.", "#9A9C9E", BLANK),
    v("C", "Sage", "Classic hoodie in sage.", "#7E9A84", BLANK),
  ]),
  item("tee", "tee", "Classic cotton T-shirt, no print", { palette: "3 colours", motif: "Plain", print: "No print" }, [
    v("A", "White", "Classic tee in white.", "#F5F5F2", BLANK),
    v("B", "Black", "Classic tee in black.", "#1C1D1F", BLANK),
    v("C", "Navy", "Classic tee in navy.", "#2F4A6B", BLANK),
  ]),
];

const DTF1 = "DTF · 1 colour";
const FULL = "DTF · full colour";

// Painted Uzbek designs, made with Higgsfield. The app shows /catalog/<name>.webp;
// the print shop gets /catalog/<name>-print.webp (3000 px). Each painting's background
// was cut out (transparent), so no square shows on the fabric.
const p = (key: Variant["key"], file: string, name: string, description: string, garmentColor: string): Variant => ({
  ...v(key, name, description, garmentColor, BLANK),
  image: `/catalog/${file}.webp`,
  placement: "chest",
  cutout: true, // backgrounds removed: shown and printed as they are, no square
});
export const PAINTED: Design[] = [
  item("registan-painted", "tee", "Oil painting of the Registan in Samarkand at golden hour", { palette: "Amber · turquoise", motif: "Registan", print: FULL }, [
    p("A", "registan-a", "Registan, golden hour", "The three madrasas in warm evening light, thick oil brushwork.", "#1C1D1F"),
    p("B", "registan-b", "Registan by moonlight", "The same square at night, gold portals under a full moon.", "#2F4A6B"),
    p("C", "registan-c", "Registan sketch", "A light watercolour and ink sketch.", "#F5F5F2"),
  ]),
  item("irbis", "hoodie", "Watercolour snow leopard in the Chimgan mountains", { palette: "Snow · ochre", motif: "Irbis", print: FULL }, [
    p("A", "irbis-a", "Irbis", "A snow leopard resting above the Chimgan peaks, in watercolour.", "#1C1D1F"),
    p("B", "irbis-b", "Irbis portrait", "A charcoal portrait, eyes straight at you.", "#9A9C9E"),
    p("C", "irbis-c", "Irbis ink", "A few strokes of ink and a red sun.", "#EFE8D6"),
  ]),
  item("chorsu", "tee", "Gouache painting of the Chorsu bazaar with pomegranates and melons", { palette: "Turquoise · pomegranate", motif: "Chorsu bazaar", print: FULL }, [
    p("A", "chorsu-a", "Chorsu", "The blue dome over stalls of fruit and spices.", "#F5F5F2"),
    p("B", "chorsu-b", "Dastarkhan", "Pomegranates, melon and non on a Rishtan plate.", "#1C1D1F"),
    p("C", "chorsu-c", "Chorsu poster", "A vintage travel poster of the bazaar.", "#D9C6A5"),
  ]),
  item("humo", "hoodie", "The Humo bird as a Samarkand miniature in gold and lapis", { palette: "Gold · lapis", motif: "Humo bird", print: FULL }, [
    p("A", "humo-a", "Humo", "The bird of happiness, gold and lapis like a miniature.", "#2F4A6B"),
    p("B", "humo-b", "Humo gold", "Gold, like embroidery in metal thread.", "#1C1D1F"),
    p("C", "humo-c", "Humo silver", "Silver and turquoise on plum.", "#5B4466"),
  ]),
  item("suzani-painted", "tee", "Painted suzani embroidery medallion", { palette: "Crimson · rose", motif: "Suzani bloom", print: FULL }, [
    p("A", "suzani-a", "Suzani bloom", "A suzani flower you can almost feel the stitches of.", "#F5F5F2"),
    p("B", "suzani-b", "Suzani night", "Gold, crimson and teal on black.", "#1C1D1F"),
    p("C", "suzani-c", "Suzani lilac", "Lilac and rose gold on plum.", "#5B4466"),
  ]),
];

export const READY: Design[] = [
  ...PAINTED,
  item("ikat", "tee", "White tee with a red ikat diamond on the chest", { palette: "Pomegranate red", motif: "Ikat diamond", print: DTF1 }, [
    v("A", "Ikat", "A bold ikat diamond in pomegranate red.", "#F5F5F2", art.ikat("#C2372B")),
    v("B", "Ikat night", "The same diamond in cream on black.", "#1C1D1F", art.ikat("#EFE8D6")),
    v("C", "Ikat sand", "Rust red on a sand tee.", "#D9C6A5", art.ikat("#8A2E1F")),
  ]),
  item("andalus", "hoodie", "Hoodie with Andalusian star tiles, sage and cream", { palette: "Sage · cream", motif: "Zellige stars", print: DTF1 }, [
    { ...v("A", "Zellige", "Star tiles run down both sleeves. Quiet from the front, striking from the side.", "#7E9A84", art.tile("#EFE8D6")), placement: "sleeves" },
    v("B", "Zellige panel", "One framed tile panel on the chest, like a courtyard window.", "#7E9A84", art.tiles("#EFE8D6")),
    { ...v("C", "Zellige hem", "Colours flipped: a cream hoodie with a band of sage tiles at the hem.", "#EFE8D6", art.tile("#7E9A84")), placement: "hem" },
  ]),
  item("registan", "tee", "Registan arch in gold on a navy tee", { palette: "Navy · gold", motif: "Arches", print: DTF1 }, [
    v("A", "Registan", "A gold double arch, like the madrasa gates.", "#2F4A6B", art.arch("#E9D7A6")),
    v("B", "Registan black", "Cream arch on black.", "#1C1D1F", art.arch("#EFE8D6")),
    v("C", "Registan white", "Navy arch on white.", "#F5F5F2", art.arch("#2F4A6B")),
  ]),
  item("nomad", "hoodie", "Black team hoodie with a bold name", { palette: "Black · white", motif: "Team name", print: DTF1 }, [
    v("A", "Nomad", "Team name in heavy capitals. Change it to yours with Remix.", "#1C1D1F", art.nomad("#F4F4F2")),
    v("B", "Nomad grey", "Black type on heather grey.", "#9A9C9E", art.nomad("#1C1D1F")),
    v("C", "Nomad sage", "Cream type on sage.", "#7E9A84", art.nomad("#EFE8D6")),
  ]),
  item("suzani", "tee", "Suzani medallion on a mustard tee", { palette: "Mustard · brown", motif: "Suzani", print: DTF1 }, [
    v("A", "Suzani", "An embroidered-style medallion.", "#D9C6A5", art.suzani("#5A2E12")),
    v("B", "Suzani plum", "Lilac on plum.", "#5B4466", art.suzani("#F1E6F5")),
    v("C", "Suzani white", "Red on white.", "#F5F5F2", art.suzani("#C2372B")),
  ]),
  item("orbit", "hoodie", "Minimal dotted orbit on a plum hoodie", { palette: "Plum · lilac", motif: "Orbit", print: DTF1 }, [
    v("A", "Orbit", "A dotted orbit, quiet and minimal.", "#5B4466", art.orbit("#F1E6F5")),
    v("B", "Orbit black", "White orbit on black.", "#1C1D1F", art.orbit("#F4F4F2")),
    v("C", "Orbit heather", "Black orbit on heather grey.", "#9A9C9E", art.orbit("#1C1D1F")),
  ]),
  item("anor", "tee", "Pomegranate on a cream tee", { palette: "Red · cream", motif: "Anor", print: "DTF · 2 colours" }, [
    v("A", "Anor", "A pomegranate, the fruit of the Fergana valley.", "#EFE8D6", art.pomegranate("#C2372B", "#EFE8D6")),
    v("B", "Anor black", "Red pomegranate on black.", "#1C1D1F", art.pomegranate("#C2372B", "#1C1D1F")),
    v("C", "Anor sage", "Cream pomegranate on sage.", "#7E9A84", art.pomegranate("#EFE8D6", "#7E9A84")),
  ]),
  item("toshkent", "hoodie", "Toshkent in script on a black hoodie", { palette: "Black · cream", motif: "Wordmark", print: DTF1 }, [
    v("A", "Toshkent", "The city name in a calm italic.", "#1C1D1F", art.toshkent("#EFE8D6")),
    v("B", "Toshkent sand", "Brown on sand.", "#D9C6A5", art.toshkent("#5A2E12")),
    v("C", "Toshkent navy", "Cream on navy.", "#2F4A6B", art.toshkent("#EFE8D6")),
  ]),
  item("chimgan", "tee", "Chimgan mountains on a sage tee", { palette: "Sage · cream", motif: "Mountains", print: DTF1 }, [
    v("A", "Chimgan", "The peaks above Tashkent, with the sun.", "#7E9A84", art.chimgan("#EFE8D6")),
    v("B", "Chimgan navy", "Cream peaks on navy.", "#2F4A6B", art.chimgan("#EFE8D6")),
    v("C", "Chimgan white", "Navy peaks on white.", "#F5F5F2", art.chimgan("#2F4A6B")),
  ]),
  item("waves", "hoodie", "Three calm waves on a sky hoodie", { palette: "Navy · white", motif: "Waves", print: DTF1 }, [
    v("A", "Waves", "Three soft waves across the chest.", "#2F4A6B", art.waves("#F4F4F2")),
    v("B", "Waves white", "Navy waves on white.", "#F5F5F2", art.waves("#2F4A6B")),
    { ...v("C", "Wave hem", "Small waves around the hem.", "#D9C6A5", art.wave("#5A2E12")), placement: "hem" },
  ]),
];

export const CATALOG = [...BASICS, ...READY];
export const catalogDesign = (id: string) => CATALOG.find((d) => d.id === id);
