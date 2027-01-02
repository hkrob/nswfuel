import type { UsualFiles } from './data/cost';
import type { Fill } from './data/fills';
import type { Live } from './data/feed';
import type { SignalFile } from './data/history';
import type { Place } from './data/prices';
import type { SavedStation, Settings } from './data/settings';

export type Tab = 'nearby' | 'trends' | 'log' | 'saved' | 'settings';
/** What the screens can see and ask for. */
export interface App {
  settings: Settings;
  live: Live | null;
  /** The last request for prices failed: what is on screen is the saved copy. */
  failed: boolean;
  signal: SignalFile | null;
  usual: UsualFiles;
  fills: Fill[];
  setFills(f: Fill[]): void;
  say(text: string, action?: string, onAction?: () => void): void;
  install: (() => void) | null;
  /** redraw false: for a form field, which must stay where it is while someone types. */
  set(s: Partial<Settings>, redraw?: boolean): void;
  setPlace(p: Place): void;
  togglePlace(p: Place): void;
  toggleStation(s: SavedStation): void;
  locate(): void;
  refresh(): Promise<void>;
  go(t: Tab): void;
  open(code: string): void;
  back(): void;
  draw(): void;
}
