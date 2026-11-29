// Reading a document's photo into fields. One function does it, `digitize`; by default a model that sees images reads
// the photo and answers with one tool call. A program of its own (an OCR service) can take its place with
// `setDigitizer`, and the wallet's form stays the same: the user checks every field before anything is kept.
import { createModel, resolveProfile, streamTurn } from '@src/llm';
import type { ProviderConfig } from '@src/store/settings';
import { learnt } from '@src/store/settings';
import type { ModelRef } from '@src/store/types';
import { DOC_KINDS, isoDate } from '@src/store/wallet';
import type { DocKind, WalletField } from '@src/store/wallet';

export interface Digitized {
  kind: DocKind;
  title: string;
  fields: WalletField[];
  issued?: string;
  expires?: string;
}

export interface DigitizeInput {
  /** The photo, downscaled: base64 without the data: prefix. */
  base64: string;
  mediaType: string;
  /** The file's name, a hint for the reader. */
  name: string;
}

export type Digitizer = (input: DigitizeInput, signal?: AbortSignal) => Promise<Digitized>;

let custom: Digitizer | null = null;

/** Puts another reader in place of the model, such as the team's OCR program; null goes back to the model. */
export function setDigitizer(reader: Digitizer | null): void {
  custom = reader;
}

/** Why a document cannot be read: no model that sees images is set up. */
export class NoVisionModel extends Error {}

/** The models that see images, the given one first when it does. */
export function visionModels(providers: ProviderConfig[], prefer?: ModelRef | null): ModelRef[] {
  const out: ModelRef[] = [];
  for (const provider of providers) {
    for (const model of provider.models) {
      const profile = resolveProfile({
        kind: provider.kind,
        modelName: model.name,
        baseUrl: provider.baseUrl,
        ...learnt(model),
        ...(model.overrides ? { overrides: model.overrides } : {}),
      });
      if (profile.vision) out.push({ providerId: provider.id, model: model.name });
    }
  }
  const first = out.findIndex(r => r.providerId === prefer?.providerId && r.model === prefer?.model);
  return first > 0 ? [out[first], ...out.filter((_, i) => i !== first)] : out;
}

const REPORT_TOOL = {
  report_document: {
    description: 'Report what the document says.',
    parameters: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: [...DOC_KINDS] },
        title: { type: 'string', description: 'A short name, e.g. "Welder certificate EN ISO 9606-1"' },
        issued: { type: 'string', description: 'Date of issue as YYYY-MM-DD, or empty' },
        expires: { type: 'string', description: 'Valid until, as YYYY-MM-DD, or empty' },
        fields: {
          type: 'array',
          maxItems: 30,
          items: {
            type: 'object',
            properties: {
              key: { type: 'string', description: 'snake_case key' },
              label: { type: 'string', description: 'Short English label' },
              value: { type: 'string', description: 'Exactly as written on the document' },
            },
            required: ['key', 'label', 'value'],
            additionalProperties: false,
          },
        },
      },
      required: ['kind', 'title', 'fields'],
      additionalProperties: false,
    },
  },
};

const SYSTEM = `You read photos of a migrant's documents (certificates, diplomas, language certificates, residence cards, insurance cards, work records) and report their fields with the tool report_document.
- Copy every value exactly as written; never guess a value that is not readable, leave the field out.
- Use these keys when they fit: full_name, first_name, last_name, date_of_birth, place_of_birth, nationality, address, document_number, issuer, qualification, specialization, standard, education_level, institution, graduation_year, language, language_level. Other fields: a short snake_case key.
- Dates in fields as on the document; issued and expires as YYYY-MM-DD.
- Leave out bank or card numbers and personal identification numbers (rodné číslo).`;

/** Reads the document with the given model. */
export async function digitizeWithModel(
  input: DigitizeInput,
  model: { provider: ProviderConfig; name: string; apiKey?: string },
  signal?: AbortSignal,
): Promise<Digitized> {
  const chat = createModel({
    kind: model.provider.kind,
    modelName: model.name,
    apiKey: model.apiKey,
    baseUrl: model.provider.baseUrl,
    maxOutputTokens: 4096,
  });
  const result = await streamTurn({
    chat,
    system: SYSTEM,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: `Read this document (file ${input.name}) and call report_document.` },
          { type: 'image', image: input.base64, mediaType: input.mediaType },
        ],
      },
    ],
    tools: REPORT_TOOL,
    toolChoice: 'required',
    retry: { attempts: 2, baseMs: 500, maxMs: 2000 },
    signal,
  });
  if (result.error) throw new Error(result.error.message);
  const call = result.toolCalls.find(c => c.toolName === 'report_document' && !c.invalid);
  if (!call) throw new Error('The model did not read the document. Try a sharper photo, or another model.');
  return parseReport(call.input);
}

/** The tool's answer as a document: unknown kinds become `other`, dates YYYY-MM-DD or none. */
export function parseReport(raw: unknown): Digitized {
  const r = (raw ?? {}) as Record<string, unknown>;
  const kind = (DOC_KINDS as readonly string[]).includes(String(r.kind)) ? (r.kind as DocKind) : 'other';
  const fields = (Array.isArray(r.fields) ? r.fields : [])
    .map(f => f as Record<string, unknown>)
    .filter(f => typeof f.value === 'string' && f.value.trim())
    .map(f => ({ key: String(f.key ?? ''), label: String(f.label ?? f.key ?? ''), value: String(f.value).trim() }));
  const issued = isoDate(typeof r.issued === 'string' ? r.issued : undefined);
  const expires = isoDate(typeof r.expires === 'string' ? r.expires : undefined);
  return {
    kind,
    title: typeof r.title === 'string' && r.title.trim() ? r.title.trim() : 'Document',
    fields,
    ...(issued ? { issued } : {}),
    ...(expires ? { expires } : {}),
  };
}

/**
 * Reads a document: with the reader set by `setDigitizer`, else with the first model that sees images (the
 * conversation's own model first). Throws NoVisionModel when there is none.
 */
export async function digitize(
  input: DigitizeInput,
  setup: { providers: ProviderConfig[]; keys: Record<string, string>; prefer?: ModelRef | null },
  signal?: AbortSignal,
): Promise<Digitized> {
  if (custom) return custom(input, signal);
  const [ref] = visionModels(setup.providers, setup.prefer);
  const provider = ref && setup.providers.find(p => p.id === ref.providerId);
  if (!ref || !provider) throw new NoVisionModel();
  return digitizeWithModel(input, { provider, name: ref.model, apiKey: setup.keys[provider.id] }, signal);
}

/** A picture scaled to fit `max` pixels, as a JPEG: base64 and a data: URL. */
export async function scaledJpeg(file: Blob, max: number, quality = 0.85): Promise<{ base64: string; url: string }> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const base64 = btoa(binary);
  return { base64, url: `data:image/jpeg;base64,${base64}` };
}
