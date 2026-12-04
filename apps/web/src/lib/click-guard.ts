export const BUTTON_COOLDOWN_MS = 2000;

let installed = false;

/**
 * Global leading-edge click & submit cooldown guard (2s per button / form).
 * - First click executes immediately with zero latency.
 * - Clicking the same button or submitting the same form again within 2000ms is blocked.
 * - Elements with `data-no-cooldown` (e.g. modal close buttons) are exempted.
 */
export function installGlobalButtonCooldown(cooldownMs = BUTTON_COOLDOWN_MS): void {
  if (installed || typeof document === 'undefined') return;
  installed = true;

  const lastClickAt = new WeakMap<HTMLElement, number>();
  const clearTimers = new WeakMap<HTMLElement, number>();
  const lastSubmitAt = new WeakMap<HTMLFormElement, number>();

  document.addEventListener(
    'click',
    (event) => {
      if (!event.isTrusted) return;
      const target = event.target;
      if (!(target instanceof Element)) return;

      const control = target.closest('button, a[href*="/download"]');
      if (!(control instanceof HTMLElement)) return;
      if (control.hasAttribute('data-no-cooldown')) return;
      if (control instanceof HTMLButtonElement && control.disabled) return;

      const now = Date.now();
      const prev = lastClickAt.get(control) ?? 0;
      if (now - prev < cooldownMs) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        return;
      }

      lastClickAt.set(control, now);
      control.dataset.cooldown = 'true';

      const prevTimer = clearTimers.get(control);
      if (prevTimer !== undefined) {
        window.clearTimeout(prevTimer);
      }
      const timer = window.setTimeout(() => {
        delete control.dataset.cooldown;
        clearTimers.delete(control);
      }, cooldownMs);
      clearTimers.set(control, timer);
    },
    true,
  );

  document.addEventListener(
    'submit',
    (event) => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement)) return;
      if (form.hasAttribute('data-no-cooldown')) return;

      const now = Date.now();
      const prev = lastSubmitAt.get(form) ?? 0;
      if (now - prev < cooldownMs) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        return;
      }

      lastSubmitAt.set(form, now);
    },
    true,
  );
}
