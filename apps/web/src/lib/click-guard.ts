export const BUTTON_COOLDOWN_MS = 2000;

let installed = false;

/**
 * Global leading-edge click & submit cooldown guard (2s per button / form).
 * - First click executes immediately with zero latency.
 * - Clicking the same button (or any remounted button sharing `data-cooldown-key`)
 *   or submitting the same form again within 2000ms is blocked.
 * - Elements with `data-no-cooldown` (or inside a `[data-no-cooldown]` container,
 *   e.g. modal/toast close buttons, tree expand/collapse controls, and dropdown pickers) are exempted.
 */
export function installGlobalButtonCooldown(cooldownMs = BUTTON_COOLDOWN_MS): void {
  if (installed || typeof document === 'undefined') return;
  installed = true;

  const lastClickByEl = new WeakMap<HTMLElement, number>();
  const lastClickByKey = new Map<string, number>();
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
      if (control.closest('[data-no-cooldown]')) return;
      if (control instanceof HTMLButtonElement && control.disabled) return;

      const now = Date.now();
      const cooldownKey = control.dataset.cooldownKey || '';
      const prevEl = lastClickByEl.get(control) ?? 0;
      const prevKey = cooldownKey ? (lastClickByKey.get(cooldownKey) ?? 0) : 0;
      const prev = Math.max(prevEl, prevKey);

      if (now - prev < cooldownMs) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        return;
      }

      lastClickByEl.set(control, now);
      if (cooldownKey) {
        lastClickByKey.set(cooldownKey, now);
        // Prune stale keys occasionally to keep memory bounded
        if (lastClickByKey.size > 200) {
          for (const [k, ts] of lastClickByKey) {
            if (now - ts >= cooldownMs) lastClickByKey.delete(k);
          }
        }
      }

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
