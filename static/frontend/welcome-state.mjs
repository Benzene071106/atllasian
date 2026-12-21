// The guide's "skipped" flag lives in the browser (localStorage), never in Forge storage.
// If localStorage is blocked or throws, the guide simply shows again next time; nothing breaks.
export const WELCOME_KEY = 'lp-welcome-hidden';
export function guideHidden(storage) {
  try { return storage?.getItem(WELCOME_KEY) === '1'; } catch { return false; }
}
export function setGuideHidden(storage, hidden) {
  try { hidden ? storage.setItem(WELCOME_KEY, '1') : storage.removeItem(WELCOME_KEY); return true; } catch { return false; }
}
