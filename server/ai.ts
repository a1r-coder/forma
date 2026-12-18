import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { sanitizeSvg } from "./svg.ts";
import type { Product, Variant } from "../shared/types.ts";

const client = new Anthropic();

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

Respect copyright and trademarks: no brand logos, sports club crests or characters owned by others. If the idea asks for one, make an original design in the same spirit and say so in the description.`;

const VariantSchema = z.object({
  name: z.string(),
  description: z.string(),
  garmentColor: z.string(),
  inkColors: z.array(z.string()),
  svg: z.string(),
  placement: z.enum(["chest", "sleeves", "hem"]),
});
const ResultSchema = z.object({
  brief: z.object({ palette: z.string(), motif: z.string(), print: z.string() }),
  variants: z.array(VariantSchema).length(3),
});

const jsonSchema = {
  type: "object",
  additionalProperties: false,
  required: ["brief", "variants"],
  properties: {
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
        required: ["name", "description", "garmentColor", "inkColors", "svg", "placement"],
        properties: {
          name: { type: "string", description: "1-2 words, e.g. 'Chest panel'" },
          description: { type: "string", description: "One short sentence a customer understands" },
          garmentColor: { type: "string", enum: Object.values(BLANKS) },
          inkColors: { type: "array", items: { type: "string" } },
          svg: { type: "string" },
          placement: { type: "string", enum: ["chest", "sleeves", "hem"] },
        },
      },
    },
  },
};

export class DesignError extends Error {}

const LANGUAGE: Record<string, string> = { ru: "Russian", uz: "Uzbek in Latin script" };

export async function generateDesigns(prompt: string, product: Product, prefs: { color?: string; placement?: string } = {}, lang?: string) {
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
          `Idea: ${prompt}`,
        ].filter(Boolean).join("\n"),
      },
    ],
  });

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
  const variants: Variant[] = [];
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
    });
  });
  if (!variants.length) throw new DesignError("The designs came back unusable. Please try again.");
  return { brief: parsed.brief, variants };
}
