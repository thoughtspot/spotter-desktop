import { useSyncExternalStore } from 'react';

const QUERY = '(prefers-color-scheme: dark)';

function subscribe(onChange) {
  const media = window.matchMedia(QUERY);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

const isDark = () => window.matchMedia(QUERY).matches;

// Whether the app is currently showing its dark appearance.
//
// The titlebar switch sets nativeTheme.themeSource in the main process, and
// that is what prefers-color-scheme reports here — so this one query covers
// Light, Dark and System, including the system flipping at sunset while the
// app is open.
export function usePrefersDark() {
  return useSyncExternalStore(subscribe, isDark);
}
