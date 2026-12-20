import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { sanitizeSvg } from "./svg.ts";
import { paint, paintingOn } from "./paint.ts";
import { makePrintReady, onGarment, type PrintCheck } from "./printready.ts";
import type { Product, Variant } from "../shared/types.ts";

const client = new Anthropic();

// Is Claude usable right now (key set, account has credit)? "Improve my prompt" is
// only offered while it is. Checked at start and every 10 minutes with a one-token
// request, and updated by every real call.
let claudeUp = false;
export const claudeWorks = () => claudeUp;
const accountProblem = (e: unknown) => {
  const status = (e as { status?: number }).status;
  return status === 400 || status === 401 || status === 403; // no credit, bad or revoked key
};
export async function checkClaude() {
  if (!process.env.ANTHROPIC_API_KEY) return void (claudeUp = false);
  try {
    await client.messages.create({ model: "claude-haiku-5-5", max_tokens: 1, messages: [{ role: "user", content: "ok" }] });
    if (!claudeUp) console.log("Claude works: Improve my prompt is on.");
    claudeUp = true;
  } catch (e) {
    if (claudeUp || accountProblem(e)) console.warn("Claude is unavailable, Improve my prompt is hidden:", (e as Error).message.slice(0, 160));
    if (accountProblem(e)) claudeUp = false;
  }
}

export const BLANKS: Record<string, string> = {
  white: "#F5F5F2",
  black: "#1C1D1F",
  navy: "#2F4A6B",
  sage: "#7E9A84",
  cream: "#EFE8D6",
  heather: "#9A9C9E",
  plum: "#5B4466",
  sand: "#D9C6A5",
};

const SYSTEM = `You are Forma's print designer. People in Tashkent describe a T-shirt or hoodie idea and you design artwork that a local print shop prints the next day with DTF transfer on a stock blank.

Design three clearly different takes on the idea: change the composition, scale or mood, not just the colour.

Rules for every artwork:
- One standalone SVG, viewBox="0 0 600 600".
- placement says where it is printed: "chest" (about 25 x 25 cm, the default), "sleeves" (the artwork repeats as a pattern down both sleeves) or "hem" (it repeats as a band around the bottom). For sleeves and hem, draw one seamless tile that looks good repeated. Use at least one chest version unless the idea asks otherwise.
- Transparent background: never fill the whole canvas.
- Plain vector shapes only (path, circle, ellipse, rect, line, polyline, polygon, g, defs, linearGradient, radialGradient, pattern, clipPath, use, text). No images, scripts, filters, masks, CSS or external links.
- At most 3 ink colours, and they must stand out on the chosen blank.
- Text only if the person asked for words; set font-family="Inter, Arial, sans-serif" and keep it short.
- Keep each SVG under 6000 characters. Avoid hairlines thinner than 4 units: they will not print.
- garmentColor must be one of these blank hex codes: ${Object.entries(BLANKS).map(([n, h]) => `${n} ${h}`).join(", ")}.

Painted artwork: set painted to true ONLY when the person explicitly asks for a picture that vectors can't do: a painting, a photo or photorealistic image, watercolour, oil, anime or detailed illustration, a portrait, and the like (in any language). Otherwise painted is false and paintPrompt is "". When painted is true:
- placement is "chest" for every version.
- Still draw a simple svg for each version (it is the fallback if painting fails).
- Write paintPrompt in English for an image model: the artwork alone, as a square, centred composition that fills most of the square, in the style asked for, on a completely flat background that disappears on the fabric: pure black #000000 for dark blanks (black, navy, plum), pure white #FFFFFF for light ones (white, cream, sand, heather, sage). Say the hex. No T-shirt, mockup, model or person wearing clothes, no frame, no border, no text unless the person asked for words (then spell them exactly). Make the three paintPrompts clearly different takes.

Respect copyright and trademarks: no brand logos, sports club crests or characters owned by others. If the idea asks for one, make an original design in the same spirit and say so in the description.`;

const VariantSchema = z.object({
  name: z.string(),
  description: z.string(),
  garmentColor: z.string(),
  inkColors: z.array(z.string()),
  svg: z.string(),
  placement: z.enum(["chest", "sleeves", "hem"]),
  paintPrompt: z.string(),
});
const ResultSchema = z.object({
  painted: z.boolean(),
  brief: z.object({ palette: z.string(), motif: z.string(), print: z.string() }),
  variants: z.array(VariantSchema).length(3),
});

const jsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["painted", "brief", "variants"],
  properties: {
    painted: { type: "boolean", description: "true only if the person asked for a painting, photo or other non-vector picture" },
    brief: {
      type: "object",
      additionalProperties: false,
      required: ["palette", "motif", "print"],
      properties: {
        palette: { type: "string", description: "2-4 words, e.g. 'Sage · cream'" },
        motif: { type: "string", description: "2-4 words, e.g. 'Zellige stars'" },
        print: { type: "string", description: "e.g. 'DTF · 2 colours'" },
      },
    },
    variants: {
      type: "array",
      description: "Exactly three takes",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "description", "garmentColor", "inkColors", "svg", "placement", "paintPrompt"],
        properties: {
          name: { type: "string", description: "1-2 words, e.g. 'Chest panel'" },
          description: { type: "string", description: "One short sentence a customer understands" },
          garmentColor: { type: "string", enum: Object.values(BLANKS) },
          inkColors: { type: "array", items: { type: "string" } },
          svg: { type: "string" },
          placement: { type: "string", enum: ["chest", "sleeves", "hem"] },
          paintPrompt: { type: "string", description: "Only when painted is true, else empty" },
        },
      },
    },
  },
};

export class DesignError extends Error {}

const LANGUAGE: Record<string, string> = { ru: "Russian", uz: "Uzbek in Latin script" };

// "vector": Claude draws clean SVG prints (and paints only when asked).
// "painted": Higgsfield paints three versions straight from the words, no Claude needed.
export type DesignStyle = "vector" | "painted";
type Prefs = { color?: string; placement?: string; style?: DesignStyle; direction?: string };

// signal: aborted when the person presses Stop; every AI call stops with it.
export async function generateDesigns(prompt: string, product: Product, prefs: Prefs = {}, lang?: string, signal?: AbortSignal) {
  // Every design is painted by Higgsfield. Lettering included: Grok Image 2 spells
  // quoted words correctly ("Ikki muhandis", "Toshkent" tested), as long as the prompt
  // spells them out, so the exact words go into the prompt.
  const words = letteringIn(prompt);
  if (paintingOn()) return paintedDesigns(prompt, product, prefs, signal, words, lang);
  // Only without a Higgsfield key: Claude draws vector designs.
  return claudeDesigns(prompt, product, prefs, lang, signal, words);
}

// Does the idea ask for words on the print? Returns the exact words when they are
// quoted, true when it asks for text without quoting it, else false.
const QUOTED = /["“”«»„]\s*([^"“”«»„]{1,60}?)\s*["“”«»„]/g;
const WORDY = /\b(text|texts|words?|written|write|writing|lettering|letters|slogan|quote|caption|typography|font|name|says?|saying|inscription)\b|надпис|текст|слова|слово|написа|шрифт|\b(yozuv|yozilgan|yozing|yozib|matn|so['‘’`]z|shior|ism|ismi|ismim)\b/i;
export function letteringIn(prompt: string): string[] | true | false {
  const quoted = [...prompt.matchAll(QUOTED)].map((m) => m[1].trim()).filter(Boolean);
  if (quoted.length) return quoted;
  return WORDY.test(prompt) ? true : false;
}

const lum = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
};
const TAKES = [
  { name: "Bold print", description: "A bold graphic print in a few strong colours.", style: "bold flat graphic screen-print style, a few strong colours, clean confident shapes" },
  { name: "Painted", description: "A detailed painted version, rich in colour and texture.", style: "detailed hand-painted illustration, rich colour and brush texture" },
  { name: "Line art", description: "A light, elegant line drawing.", style: "elegant fine line-art drawing with a few small colour accents" },
];

// Claude as art director: the person's few words (in any language) become a full
// brief for the image model, so the painting is the best version of their idea.
const ART_DIRECTOR = `You are the art director at Forma, a print-on-demand clothing studio in Tashkent. A customer describes a design for a garment in a few words, in any language. Write the single prompt an image model will paint from, so the result is the best possible print of their idea.

Write in English, one paragraph of 60 to 120 words, with no preamble, quotes or notes. Include:
- The exact subject they asked for: keep every named thing, place, person type, animal, object and colour. Never swap in something else, and never add new objects, symbols, icons or words they didn't ask for. If they asked for something simple, minimal or "nothing else", keep it that plain.
- Everything they decided stays: their style, their colours, and every "no", "without" or "only" (no text, no red, only green and gold), including their answers to the designer's questions.
- One specific art style. If they named a style (watercolour, anime, oil, line art, photo...), use it precisely; otherwise pick the style that suits the idea best as streetwear print art (bold screen-print illustration, detailed ink illustration, vintage travel poster, painterly illustration...).
- Composition: one strong centred motif that fills most of a square, with a clear silhouette that reads from a distance.
- A palette of a few colours that stand out on the garment colour given, plus light and mood.
- Print rules, always: on a completely flat solid background in the exact colour given, with nothing else around the artwork; no garment, mockup, model, frame, border, watermark or signature; no text or letters unless the customer asked for words, and then the exact words in quotes.
Fan designs: if they name a film, series, game, band or team (for example "Avengers: Doomsday"), the design must clearly be for its fans. Keep that theme front and centre with an original illustration in its world, mood, colours and era. Print only the words they asked for (a player's name, a number, a title they wrote out): don't add the film or team name as text unless they asked for it to be written. Don't copy official logos or exact character likenesses, and never swap the theme for something generic.`;

async function artPrompt(idea: string, item: string, garment: string, bg: string, signal?: AbortSignal, direction?: string) {
  if (!claudeUp) throw new Error("Claude is unavailable"); // skip straight to the plain prompt
  // High effort: this brief decides everything the painter does, so it is worth the thinking.
  const response = await client.beta.messages.create(
    {
      model: "claude-opus-5-5",
      max_tokens: 12000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "high" },
      system: ART_DIRECTOR,
      messages: [{ role: "user", content: `Garment: ${item}, colour ${garment}\nBackground colour for the artwork: ${bg}\nCustomer's idea: ${idea}${direction ? `\nTheir answers to the designer's questions (follow every one): ${direction}` : ""}` }],
    },
    { signal },
  );
  claudeUp = true;
  const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("").trim();
  if (response.stop_reason === "refusal" || text.length < 20) throw new Error("no art prompt");
  return text.slice(0, 2000);
}

// One design per request, made the way a designer works: write the brief, paint it,
// make it print-ready, look at it critically on the garment, and if it isn't good
// enough, fix the brief and paint it once more (at most two paintings), keeping
// whichever the critic rates higher. The person sees one design and it counts as one.
async function paintedDesigns(prompt: string, product: Product, prefs: Prefs, signal?: AbortSignal, words: string[] | boolean = false, lang?: string) {
  const started = Date.now();
  const color = prefs.color ?? BLANKS.black;
  const dark = lum(color) < 128;
  const item = product === "hoodie" ? "hoodie" : "T-shirt";
  const bg = dark ? "black #000000" : "white #FFFFFF";
  // The exact words to print, spelled out so the image model copies them letter for letter.
  const lettering = Array.isArray(words)
    ? ` The lettering must read exactly ${words.map((w) => `"${w}"`).join(" and ")}, spelled letter for letter, large, clean and legible, as the main element. No other text.`
    : words
      ? " Include the words the description asks for, spelled exactly, large, clean and legible. No other text."
      : " No text or letters.";
  const idea = prefs.direction ? `${prompt}. Direction: ${prefs.direction}` : prompt;
  const plain = `Print artwork for a ${item}: ${idea}.${lettering} Square, centred composition filling most of the square, on a completely flat pure ${bg} background with nothing else around it. No T-shirt, no mockup, no person wearing it, no frame, no border, no watermark.`;
  const printRules = ` Square, centred, on a completely flat pure ${bg} background with nothing else around it.`;

  // Paint one picture and make it print-ready.
  const make = async (brief: string) => {
    const image = await paint(brief, 150_000, signal);
    const check = await makePrintReady(image, color).catch((e) => (console.error("print-ready", (e as Error).message), null));
    return { image, brief, check };
  };

  let best: { image: string; brief: string; check: PrintCheck | null; review?: Review };
  try {
    const brief = await artPrompt(prompt, item, color, bg, signal, prefs.direction).then((b) => b + (Array.isArray(words) ? lettering : "")).catch((e) => (signal?.aborted ? Promise.reject(e) : plain));
    best = await make(brief);
  } catch (e) {
    if (signal?.aborted) throw e;
    console.error("paint", (e as Error).message);
    throw new DesignError("Painting didn't work this time. Please try again.");
  }

  // The critic. Skipped quietly if Claude is unavailable; the first painting is kept.
  best.review = await critique(best.image, best.check, { idea, words, item, color, lang }, signal).catch((e) => {
    if (signal?.aborted) throw e;
    console.warn("critic", (e as Error).message.slice(0, 160));
    return undefined;
  });
  if (best.review && !best.review.pass && best.review.betterPrompt && Date.now() - started < 140_000) {
    try {
      const second = await make(best.review.betterPrompt + (Array.isArray(words) ? lettering : "") + printRules);
      const review = await critique(second.image, second.check, { idea, words, item, color, lang }, signal).catch(() => undefined);
      console.log(`critic: first ${best.review.score}/10, second ${review?.score ?? "?"}/10`);
      if (review && review.score >= best.review.score) best = { ...second, review };
    } catch (e) {
      if (signal?.aborted) throw e;
      console.warn("repaint", (e as Error).message.slice(0, 160)); // keep the first one
    }
  }

  const note = best.review?.note || "Painted from your words.";
  const variants: Variant[] = [
    { key: "A", name: "Painted", description: note, garmentColor: color, inkColors: [], svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600"></svg>', image: best.image, placement: "chest", ...(best.check?.cutout ? { cutout: true } : {}) },
  ];
  const motif = Array.isArray(words) ? words.join(" · ").slice(0, 40) : prompt.split(/\s+/).slice(0, 3).join(" ");
  return { brief: { palette: "Full colour", motif, print: best.check?.cutout ? "DTF · print-ready" : "DTF · full colour" }, variants };
}

// The critic: Claude looks at the finished artwork on the garment colour the way a
// print designer would before it goes to the shop.
type Review = { score: number; pass: boolean; problems: string[]; betterPrompt: string; note: string };
const CRITIC = `You are the senior print designer at Forma, a clothing studio in Tashkent. You check every artwork before a customer sees it. You are shown the artwork on the garment colour it will be printed on (about 25 x 25 cm, DTF transfer).

Judge it like a professional:
- Does it show exactly what the customer asked for (every named subject, place, colour, mood and direction)?
- Lettering: if words were asked for, are they spelled exactly, legible, and the only text? Any stray or garbled letters are a fail.
- Print: one clear motif that reads from a distance; nothing important lost against the garment colour; no muddy, tiny or noisy detail that won't print; no frame, mockup, watermark or leftover background box.
- Taste: would someone in Tashkent proudly wear it?

score is 1-10. pass is true when it is 7 or higher and has no spelling mistake.
problems: short, concrete, at most 4.
betterPrompt: when pass is false, a complete new prompt in English for the image model (60-120 words) that keeps everything the customer asked for and fixes the problems; otherwise "".
note: one short friendly sentence for the customer about this design, what makes it work on this garment, in LANGUAGE. No mention of scores, critics or problems.`;

const reviewSchema = {
  type: "object",
  additionalProperties: false,
  required: ["score", "pass", "problems", "betterPrompt", "note"],
  properties: {
    score: { type: "integer" },
    pass: { type: "boolean" },
    problems: { type: "array", items: { type: "string" } },
    betterPrompt: { type: "string" },
    note: { type: "string" },
  },
};

async function critique(image: string, check: PrintCheck | null, ctx: { idea: string; words: string[] | boolean; item: string; color: string; lang?: string }, signal?: AbortSignal): Promise<Review> {
  if (!claudeUp) throw new Error("Claude is unavailable");
  const jpeg = await onGarment(image, ctx.color);
  const language = LANGUAGE[ctx.lang?.slice(0, 2) ?? ""] ?? "English";
  const facts = check
    ? `Measured: the artwork covers ${Math.round(check.coverage * 100)}% of the print square; ${Math.round(check.lowContrast * 100)}% of it is close in brightness to the garment${check.lowContrast > 0.35 ? " (too much: parts will disappear)" : ""}.`
    : "";
  const response = await client.beta.messages.create(
    {
      model: "claude-opus-5-5",
      max_tokens: 8000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium", format: { type: "json_schema", schema: reviewSchema } },
      system: CRITIC.replace("LANGUAGE", language),
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: "image/jpeg", data: jpeg.toString("base64") } },
            {
              type: "text",
              text: [
                `Garment: ${ctx.item}, colour ${ctx.color}`,
                `Customer asked for: ${ctx.idea}`,
                Array.isArray(ctx.words) ? `Exact words to print: ${ctx.words.map((w) => JSON.stringify(w)).join(", ")}` : ctx.words ? "They asked for words on the print." : "No words were asked for: any text is a problem.",
                facts,
              ].filter(Boolean).join("\n"),
            },
          ],
        },
      ],
    },
    { signal },
  );
  claudeUp = true;
  if (response.stop_reason === "refusal") throw new Error("critic refused");
  const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  const r = JSON.parse(text) as Review;
  return { ...r, score: Math.max(1, Math.min(10, Math.round(r.score))), note: (r.note ?? "").slice(0, 200), problems: (r.problems ?? []).slice(0, 4) };
}

// 5. Before painting: a short interview, one question at a time, so the design is
// what the person really imagines. Each question has three answers to tap (or they
// type their own, or say "just paint it"). It stops when the designer understands
// enough, or after MAX_QUESTIONS. Free: no picture is made.
export type Question = { ask: boolean; question: string; options: { label: string; detail: string }[] };
export const MAX_QUESTIONS = 5;
const ASKER = `You are the designer at Forma, a clothing studio in Tashkent. A customer has described a design for a garment. Before painting anything, you interview them like a careful designer, one short question at a time, until you understand exactly what they imagine.

Each time, look at the idea and the answers so far, and ask the single most useful question you haven't asked yet. Good topics, roughly in this order: the main subject and its details; the style (illustration, watercolour, photo-like, minimal line art, vintage poster...); the mood and colours; the composition and how big it is on the garment; any words or names to print and how they should look; who it's for or the occasion.
Keep asking (ask true) while an answer would still change the design in a way that matters. Stop (ask false) when you could paint it exactly as they imagine, when they have already answered at least the subject and the style and nothing important is open, or when you have asked QUESTIONS_LEFT_TEXT.

When you ask: question is one short friendly sentence that builds on what they said. options are exactly three clearly different answers that fit their idea: label is 2-5 words, detail is a short phrase describing what it would look like. Write the question, labels and details in LANGUAGE. No brand logos or characters owned by others.
When you stop: question is "" and options is [].`;
const questionSchema = {
  type: "object",
  additionalProperties: false,
  required: ["ask", "question", "options"],
  properties: {
    ask: { type: "boolean" },
    question: { type: "string" },
    options: { type: "array", items: { type: "object", additionalProperties: false, required: ["label", "detail"], properties: { label: { type: "string" }, detail: { type: "string" } } } },
  },
};

export async function askQuestion(prompt: string, product: Product, color: string | undefined, lang?: string, signal?: AbortSignal, answers: { q: string; a: string }[] = []): Promise<Question> {
  const none: Question = { ask: false, question: "", options: [] };
  if (!claudeUp || answers.length >= MAX_QUESTIONS) return none;
  const left = MAX_QUESTIONS - answers.length;
  const sofar = answers.length ? `\nQuestions asked so far and the customer's answers:\n${answers.map((x, i) => `${i + 1}. ${x.q}\n   Answer: ${x.a}`).join("\n")}` : "\nNo questions asked yet.";
  const language = LANGUAGE[lang?.slice(0, 2) ?? ""] ?? "English";
  try {
    const response = await client.beta.messages.create(
      {
        model: "claude-opus-5-5",
        max_tokens: 3000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "low", format: { type: "json_schema", schema: questionSchema } },
        system: ASKER.replace("LANGUAGE", language).replace("QUESTIONS_LEFT_TEXT", `${MAX_QUESTIONS} questions in total (${left} left)`),
        messages: [{ role: "user", content: `Garment: ${product === "hoodie" ? "hoodie" : "T-shirt"}${color ? `, colour ${color}` : ""}\nIdea: ${prompt}${sofar}` }],
      },
      { signal },
    );
    claudeUp = true;
    if (response.stop_reason === "refusal") return none;
    const q = JSON.parse(response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("")) as Question;
    const options = (q.options ?? []).filter((o) => o.label?.trim()).slice(0, 3).map((o) => ({ label: o.label.slice(0, 60), detail: (o.detail ?? "").slice(0, 140) }));
    return q.ask && q.question && options.length >= 2 ? { ask: true, question: q.question.slice(0, 200), options } : none;
  } catch (e) {
    if (signal?.aborted) throw e;
    if (accountProblem(e)) claudeUp = false;
    console.warn("ask", (e as Error).message.slice(0, 160));
    return none;
  }
}

async function claudeDesigns(prompt: string, product: Product, prefs: Prefs = {}, lang?: string, signal?: AbortSignal, words: string[] | boolean = false) {
  const language = LANGUAGE[lang?.slice(0, 2) ?? ""];
  const response = await client.beta.messages.create({
    model: "claude-opus-5-5",
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: { type: "json_schema", schema: jsonSchema } },
    system: SYSTEM,
    messages: [
      {
        role: "user",
        content: [
          `Product: ${product === "hoodie" ? "hoodie" : "T-shirt"}`,
          prefs.color ? `Blank colour: ${prefs.color} for every version` : "",
          prefs.placement ? `Placement: ${prefs.placement} for every version` : "",
          language ? `Write every name, description, palette and motif in ${language}. Keep "print" in English (e.g. "DTF · 2 colours"). Text inside the artwork stays as the person asked.` : "",
          Array.isArray(words)
            ? `Lettering: the print must show exactly ${words.map((w) => JSON.stringify(w)).join(" and ")}, spelled letter for letter as written here (same letters, same case, no extra or missing letters). Set it as SVG <text>, make the words the main element, and keep painted false.`
            : words ? "The idea asks for words on the print: set them as SVG <text>, spelled exactly as the person wrote them, and keep painted false." : "",
          `Idea: ${prompt}`,
        ].filter(Boolean).join("\n"),
      },
    ],
  }, { signal });

  if (response.stop_reason === "refusal") {
    throw new DesignError("Forma can't design that one. Try describing it another way.");
  }
  const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  let parsed: z.infer<typeof ResultSchema>;
  try {
    parsed = ResultSchema.parse(JSON.parse(text));
  } catch {
    throw new DesignError("The designs came back incomplete. Please try again.");
  }

  const keys = ["A", "B", "C"] as const;
  const variants: (Variant & { paintPrompt?: string })[] = [];
  parsed.variants.forEach((v, i) => {
    const svg = sanitizeSvg(v.svg);
    if (!svg) return;
    variants.push({
      key: keys[variants.length] ?? keys[i],
      name: v.name,
      description: v.description,
      garmentColor: Object.values(BLANKS).includes(v.garmentColor) ? v.garmentColor : BLANKS.white,
      inkColors: v.inkColors.slice(0, 3),
      svg,
      placement: v.placement,
      paintPrompt: v.paintPrompt,
    });
  });
  if (!variants.length) throw new DesignError("The designs came back unusable. Please try again.");

  // A painting only when the person asked for one, and only ONE picture per request
  // (each painting costs API credit): version A is painted and is the design. If the
  // painting fails, the three vector versions are kept.
  let brief = parsed.brief;
  if (parsed.painted && paintingOn() && !words) {
    const first = variants[0];
    try {
      if (!first.paintPrompt) throw new Error("no prompt");
      first.image = await paint(first.paintPrompt, 150_000, signal);
      first.placement = "chest";
      brief = { ...brief, print: "DTF · full colour" };
      return { brief, variants: [first].map(({ paintPrompt: _p, ...v }) => v) };
    } catch (e) {
      if (signal?.aborted) throw e;
      console.error("paint", (e as Error).message);
    }
  } else if (parsed.painted) {
    console.warn("A painted design was asked for, but Higgsfield is not set up (HF_CREDENTIALS).");
  }
  return { brief, variants: variants.map(({ paintPrompt: _p, ...v }) => v) };
}

// "Improve my prompt": turns a rough idea into a clear, visual brief for a print,
// in the person's own language. Short, so it still reads like their idea.
export async function improvePrompt(prompt: string, product: Product, style: DesignStyle) {
  const response = await improveCall(prompt, product, style).catch((e) => {
    if (accountProblem(e)) claudeUp = false;
    throw e;
  });
  claudeUp = true;
  if (response.stop_reason === "refusal") throw new DesignError("Forma can't help with that one. Try describing it another way.");
  const text = response.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("").trim().replace(/^["“«]|["”»]$/g, "");
  if (text.length < 3) throw new DesignError("Couldn't improve it right now. Please try again.");
  return text.slice(0, 400);
}

function improveCall(prompt: string, product: Product, style: DesignStyle) {
  return client.beta.messages.create({
    model: "claude-opus-5-5",
    max_tokens: 2000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium" },
    system: `You help people in Tashkent describe a design for a ${product === "hoodie" ? "hoodie" : "T-shirt"} print. Rewrite their idea into a better prompt for ${style === "painted" ? "an image model that paints one full-colour picture" : "a designer who draws flat vector print art with at most 3 ink colours"}.
Their idea is the point: never drop, replace or water down anything they wrote. Keep every name exactly as they wrote it: films, series, games, bands, teams, people, places, brands, words to print (for example "Avengers: Doomsday" stays "Avengers: Doomsday", never "superhero"). Keep their subjects and colours too.
Only add what makes their own idea clearer: how it looks (the style, 2-3 colours, the composition) and where it goes. Never add new objects, symbols, icons, borders, crests or extra words they didn't ask for: describe what they asked for, nothing more. If they say simple, minimal, only or nothing else, keep it exactly that plain.
Keep everything they decided: their placement (back, pocket, sleeves, hem; chest only if they gave none), their style, their colours, and every "no", "without" or "only" (no text, no red, only green and gold). Words to print stay letter for letter in "quotes".
If they name a film, team or brand, write it as an original fan design inspired by it, keeping the name in the prompt, without its official logo or crest.
Write in the same language as their idea. One or two sentences, at most 50 words. Reply with the prompt only: no quotes, no preamble.`,
    messages: [{ role: "user", content: prompt }],
  });
}
