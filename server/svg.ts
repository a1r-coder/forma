// Keeps only plain vector drawing from model-written SVG. The app shows artwork
// through <img>, which never runs scripts, but the print shop receives the file
// too, so strip anything active or external.
const ALLOWED = new Set([
  "svg", "g", "path", "circle", "ellipse", "rect", "line", "polyline", "polygon",
  "text", "tspan", "defs", "lineargradient", "radialgradient", "stop", "clippath", "pattern", "use", "title",
]);
const ATTR_DENY = /^(on|xlink:href$|href$|style$)/i;

export function sanitizeSvg(raw: string): string | null {
  const start = raw.indexOf("<svg");
  const end = raw.lastIndexOf("</svg>");
  if (start < 0 || end < 0) return null;
  let s = raw.slice(start, end + 6);
  s = s.replace(/<!--[\s\S]*?-->/g, "").replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, "");
  // drop every disallowed element (with its content), wherever it is nested
  const names = new Set([...s.matchAll(/<\/?([a-zA-Z][\w:-]*)/g)].map((m) => m[1]));
  for (const name of names) {
    if (ALLOWED.has(name.toLowerCase())) continue;
    const n = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    s = s.replace(new RegExp(`<${n}\\b[^>]*>[\\s\\S]*?<\\/${n}\\s*>`, "gi"), "");
    s = s.replace(new RegExp(`<\\/?${n}\\b[^>]*>`, "gi"), "");
  }
  // drop risky attributes, keep internal #id references for <use>
  s = s.replace(/\s([a-zA-Z:-]+)\s*=\s*("[^"]*"|'[^']*')/g, (m, name: string, val: string) => {
    if (/^(xlink:)?href$/i.test(name)) return /^["']#[\w-]+["']$/.test(val) ? m : "";
    if (ATTR_DENY.test(name)) return "";
    if (/url\(\s*["']?(?!#)/i.test(val) || /javascript:/i.test(val)) return "";
    return m;
  });
  if (!/viewBox=/.test(s)) s = s.replace("<svg", '<svg viewBox="0 0 600 600"');
  if (!/xmlns=/.test(s)) s = s.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');
  return s.length > 60000 ? null : s;
}
