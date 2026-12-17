import { createContext } from 'preact';
import { useContext } from 'preact/hooks';
import type { Navigation } from './navigation';
import type { Preferences } from './preferences';
import type { Session } from './session';

export const SessionContext = createContext<Session | null>(null);
export const NavigationContext = createContext<Navigation | null>(null);
export const PreferencesContext = createContext<Preferences | null>(null);

function required<T>(value: T | null, name: string): T {
  if (!value) throw new Error(name + ' needs its provider (see app.tsx)');
  return value;
}

export const useSession = (): Session => required(useContext(SessionContext), 'useSession()');
export const useNavigation = (): Navigation => required(useContext(NavigationContext), 'useNavigation()');
export const usePreferences = (): Preferences => required(useContext(PreferencesContext), 'usePreferences()');
