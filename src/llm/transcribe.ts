import { createGoogle } from '@ai-sdk/google';
import { createOpenAI } from '@ai-sdk/openai';
import { NoTranscriptGeneratedError, transcribe } from 'ai';
import type { ProviderKind } from './providers';

export interface VoiceModel {
  id: string;
  label: string;
}

export const VOICE_MODELS: Partial<Record<ProviderKind, VoiceModel[]>> = {
  openai: [{ id: 'gpt-transcribe', label: 'GPT Transcribe' }],
  gemini: [{ id: 'gemini-3.5-transcribe', label: 'Gemini 3.5 Transcribe' }],
};

export function voiceModelsFor(kind: ProviderKind): VoiceModel[] {
  return VOICE_MODELS[kind] ?? [];
}

export interface TranscriptionSpec {
  kind: ProviderKind;
  modelName: string;
  apiKey: string;
  baseUrl?: string;
}

export interface TranscribeOptions {
  language?: string;
  abortSignal?: AbortSignal;
  fetch?: typeof fetch;
}

const SCRIPT_PROMPTS: Record<string, string> = {
  'zh-CN': '以下是普通话的句子，用简体中文书写。',
  'zh-TW': '以下是普通話的句子，用繁體中文書寫。',
};

const GEMINI_CODES: Record<string, string> = {
  'en-US': 'en-US',
  'en-GB': 'en-GB',
  'zh-CN': 'cmn-Hans-CN',
  'ja-JP': 'ja-JP',
  'ko-KR': 'ko-KR',
  'fr-FR': 'fr-FR',
  'de-DE': 'de-DE',
  'it-IT': 'it-IT',
  'pt-BR': 'pt-BR',
};

export function languageOptions(kind: ProviderKind, language?: string): Record<string, Record<string, unknown>> {
  if (kind === 'gemini') {
    const code = language ? GEMINI_CODES[language] : undefined;
    return code ? { google: { languageCodes: [code] } } : {};
  }
  const prompt = language ? SCRIPT_PROMPTS[language] : undefined;
  return {
    openai: {
      responseFormat: 'json',
      timestampGranularities: [],
      ...(language ? { language: language.split('-')[0].toLowerCase() } : {}),
      ...(prompt ? { prompt } : {}),
    },
  };
}

export async function transcribeAudio(
  spec: TranscriptionSpec,
  audio: Uint8Array,
  options: TranscribeOptions = {},
): Promise<string> {
  const { kind, modelName, apiKey } = spec;
  const baseURL = spec.baseUrl?.trim() ? { baseURL: spec.baseUrl.trim() } : {};
  let model;
  if (kind === 'openai') model = createOpenAI({ apiKey, ...baseURL, fetch: options.fetch }).transcription(modelName);
  else if (kind === 'gemini')
    model = createGoogle({ apiKey, ...baseURL, fetch: options.fetch }).transcription(modelName);
  else throw new Error(`${kind} has no voice models`);
  try {
    const result = await transcribe({
      model,
      audio,
      providerOptions: languageOptions(kind, options.language) as never,
      maxRetries: 1,
      abortSignal: options.abortSignal,
    });
    return result.text.trim();
  } catch (error) {
    if (NoTranscriptGeneratedError.isInstance(error)) return '';
    throw error;
  }
}
