/**
 * Asks the browser not to delete what the app saved. Firefox shows a question, and can remember a "no" for good.
 * Chrome and Safari decide alone, and can say yes later, for example after an install.
 */
const ASKED = 'nf.asked';

/** Null: this browser can't say. */
export const isProtected = (): Promise<boolean | null> => navigator.storage?.persisted?.().catch(() => null) ?? Promise.resolve(null);
export const protect = (): Promise<boolean> => navigator.storage?.persist?.().catch(() => false) ?? Promise.resolve(false);

const state = async () => {
  try { return (await navigator.permissions.query({ name: 'persistent-storage' as PermissionName })).state; } catch { return 'prompt'; }
};
/** After something is saved. One question at most, ever: after that, only when no question can appear. */
export async function protectAfterSave(): Promise<void> {
  if (await isProtected() !== false) return;
  let asked = true;
  try { asked = localStorage.getItem(ASKED) !== null; localStorage.setItem(ASKED, '1'); } catch { /* private mode: nothing to protect */ }
  if (!asked || await state() === 'granted') await protect();
}
