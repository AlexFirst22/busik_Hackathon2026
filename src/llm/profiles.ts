import { defaults, findRow, isCloudEndpoint, MIN_OUTPUT_LIMIT, OUTPUT_LIMIT, sendRule } from './catalogue';
import type { ReasoningEffort, ReasoningSupport, WireEffort } from './catalogue';
import type { ProviderKind } from './providers';

export interface ModelProfile {
  contextWindow: number;
  maxOutput: number;
  vision: boolean;
  reasoning?: ReasoningSupport;
  wire?: Partial<Record<ReasoningEffort, WireEffort>>;
  countFactor?: number;
}

export interface LearntFacts {
  contextWindow?: number;
  maxOutput?: number;
  vision?: boolean;
  reasons?: boolean;
  acceptsNone?: boolean;
  at: string;
}

export interface ProfileInput {
  kind: ProviderKind;
  modelName: string;
  baseUrl?: string;
  overrides?: { contextWindow?: number; maxOutput?: number; vision?: boolean };
  detectedContext?: number;
  detectedLoaded?: boolean;
  fromApi?: LearntFacts;
  tested?: LearntFacts;
}

export function capabilityFrom(
  reasons: boolean | undefined,
  acceptsNone: boolean | undefined,
): ReasoningSupport | undefined {
  if (reasons === undefined) return undefined;
  if (!reasons) return 'none';
  return acceptsNone ? 'optional' : 'always';
}

function reasoningFacts(input: ProfileInput) {
  const cloud = isCloudEndpoint(input.kind, input.baseUrl);
  const row = findRow(input.kind, input.modelName, undefined, cloud);
  const { tested, fromApi, overrides } = input;
  const rowReasons = row?.reasoning === undefined ? undefined : row.reasoning !== 'none';
  const rowNone =
    row && !row.family && row.reasoning !== 'none' && row.reasoning !== undefined
      ? row.reasoning === 'optional'
      : undefined;
  return {
    cloud,
    row,
    reasons: tested?.reasons ?? fromApi?.reasons ?? rowReasons,
    acceptsNone: tested?.acceptsNone ?? fromApi?.acceptsNone ?? rowNone,
    visionStated:
      overrides?.vision !== undefined ||
      tested?.vision !== undefined ||
      fromApi?.vision !== undefined ||
      (!!row && !row.family),
  };
}

export function resolveProfile(input: ProfileInput): ModelProfile {
  const { cloud, row, reasons, acceptsNone } = reasoningFacts(input);
  const base = row ?? (cloud ? defaults.cloud : defaults.local);
  const { tested, fromApi, overrides } = input;
  const profile: ModelProfile = {
    contextWindow: overrides?.contextWindow || tested?.contextWindow || fromApi?.contextWindow || base.contextWindow,
    maxOutput: overrides?.maxOutput || tested?.maxOutput || fromApi?.maxOutput || OUTPUT_LIMIT,
    vision: overrides?.vision ?? tested?.vision ?? fromApi?.vision ?? base.vision,
  };
  const reasoning = capabilityFrom(reasons, acceptsNone);
  if (reasoning) profile.reasoning = reasoning;
  if (row?.wire) profile.wire = row.wire;
  if (input.detectedContext && input.detectedContext > 0) {
    profile.contextWindow =
      input.detectedLoaded && !overrides?.contextWindow
        ? input.detectedContext
        : Math.min(profile.contextWindow, input.detectedContext);
  }
  profile.maxOutput = Math.min(profile.maxOutput, profile.contextWindow);
  const factor = defaults.countFactor[input.kind];
  if (factor) profile.countFactor = factor;
  return profile;
}

export function probeAsk(input: ProfileInput): {
  reasons?: boolean;
  none: boolean;
  noneWire?: WireEffort;
  image: boolean;
} {
  const { row, reasons, acceptsNone, visionStated } = reasoningFacts(input);
  return {
    ...(reasons !== undefined ? { reasons } : {}),
    none: reasons !== false && acceptsNone === undefined,
    ...(row?.wire?.none ? { noneWire: row.wire.none } : {}),
    image: !visionStated,
  };
}

export function requestOutputLimit(profile: ModelProfile): number {
  return Math.max(MIN_OUTPUT_LIMIT, Math.min(profile.maxOutput, OUTPUT_LIMIT, Math.floor(profile.contextWindow / 4)));
}

export function wireEffort(profile: ModelProfile, effort: ReasoningEffort): WireEffort | undefined {
  return sendRule(profile.reasoning, effort, profile.wire);
}

export function makePair<M>(
  model: M,
  setting: ReasoningEffort,
  capability: ReasoningSupport | undefined,
): { model: M; reasoning: ReasoningEffort } {
  return { model, reasoning: capability === 'optional' || capability === 'always' ? setting : 'none' };
}
