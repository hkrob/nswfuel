import type { Live } from './data/feed';
import type { SignalFile } from './data/history';
import type { Place } from './data/prices';
import type { SavedStation, Settings } from './data/settings';

export type Tab = 'nearby' | 'trends' | 'saved' | 'settings';
/** What the screens can see and ask for. */
export interface App {
  settings: Settings;
  live: Live | null;
  /** The last request for prices failed: what is on screen is the saved copy. */
  failed: boolean;
  signal: SignalFile | null;
  install: (() => void) | null;
  set(s: Partial<Settings>): void;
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
