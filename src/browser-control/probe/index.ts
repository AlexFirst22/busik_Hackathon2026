import { probeMain } from './source';

export type {
  FileInfo,
  FileInputFacts,
  FormFacts,
  GuardReport,
  GuardStep,
  HitVerdict,
  NavigationTarget,
  OptionResult,
  PageFacts,
  ProbeApi,
  ProbeState,
  ScrollInfo,
  SelectedOption,
} from './source';

export const PROBE_WORLD_NAME = 'migra-perun-probe';

export const PROBE_SOURCE = `(${probeMain.toString()})();`;
