import { z } from "zod";
import { brandConfigSchema } from "../../shared/brand/schema.ts";

// Optional Workers AI listing draft (SR: sourcing). It translates and rewrites a candidate's notes in a brand's
// voice and hands the text back to the operator's form. It saves nothing and publishes nothing: the operator
// reads it, edits it, and saves it as the candidate's listing text, and a product made from it is a draft (CT-03).

export const LISTING_MODEL = "@cf/meta/llama-3.1-8b-instruct";

export interface ListingSource {
  title: string;
  trendNotes: string;
  rubricNotes: string;
  platform: string;
  brand: { name: string; tagline: string; preset: string } | null;
}

export interface ListingDraft {
  title: string;
  description: string;
}

/** The brand's name, tagline and layout preset, from stored brand JSON; null when it is missing or invalid. */
export function brandVoice(configJson: string | null): ListingSource["brand"] {
  if (!configJson) return null;
  try {
    const parsed = brandConfigSchema.safeParse(JSON.parse(configJson));
    return parsed.success ? { name: parsed.data.name, tagline: parsed.data.tagline, preset: parsed.data.layoutPreset } : null;
  } catch {
    return null;
  }
}

export function buildPrompt(source: ListingSource): { system: string; user: string } {
  const voice = source.brand
    ? `Write in the voice of the brand "${source.brand.name}" (tagline: "${source.brand.tagline}"; ${source.brand.preset === "playful" ? "a playful, warm tone" : "a clean, calm, plain tone"}).`
    : "Write in a clear, friendly, plain tone.";
  return {
    system: [
      "You write product listings for a small online store.",
      voice,
      "The notes may be in Chinese or English. Translate them to English.",
      "Use only facts in the notes. Do not invent sizes, materials, certifications, safety claims, or performance. Do not name any other brand or character.",
      'Answer with JSON only, like {"title": "...", "description": "..."}. The title is at most 70 characters. The description is 2 to 4 short sentences, plain text.',
    ].join(" "),
    user: [`Product idea: ${source.title}`, `Found on: ${source.platform}`, `Notes:\n${source.trendNotes || "(none)"}`, source.rubricNotes ? `Evaluation notes:\n${source.rubricNotes}` : ""].filter(Boolean).join("\n\n"),
  };
}

const answer = z.object({ title: z.string(), description: z.string() });

const clean = (text: string, max: number) => text.replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim().slice(0, max);

/** Reads the model's text. It asks for JSON; when the model answers in prose, that prose becomes the description. */
export function parseListing(text: string, fallbackTitle: string): ListingDraft | null {
  const match = text.match(/\{[\s\S]*\}/);
  if (match) {
    try {
      const parsed = answer.safeParse(JSON.parse(match[0]));
      if (parsed.success) {
        const title = clean(parsed.data.title, 100);
        const description = clean(parsed.data.description, 4000);
        if (title && description) return { title, description };
      }
    } catch {
      // Fall through to the prose reading.
    }
  }
  const prose = clean(text, 4000);
  return prose ? { title: clean(fallbackTitle, 100), description: prose } : null;
}

export async function draftListing(ai: Ai, source: ListingSource): Promise<ListingDraft | null> {
  const { system, user } = buildPrompt(source);
  const result = (await (ai as unknown as { run(model: string, input: unknown): Promise<unknown> }).run(LISTING_MODEL, {
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    max_tokens: 500,
  })) as { response?: unknown } | null;
  const text = typeof result?.response === "string" ? result.response : "";
  return parseListing(text, source.title);
}
