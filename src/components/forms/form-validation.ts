/**
 * Felles klientsidevalidering for skjemaer.
 *
 * Nettleserens egne valideringsmeldinger er korte og på nettleserens språk.
 * Hjelperne her bruker de samme begrensningene (`required`, `type`, `min`,
 * `max`, `minLength`, `maxLength`, `pattern`), men returnerer feltspesifikke
 * meldinger på appens språk og setter en tydelig melding rett under feltet.
 * Brukes av `ValidatedForm` og rapportskjemaet, slik at begge oppfører seg likt.
 */

export type FormIssue = {
  /** Kontrollen som skal ha fokus (id på selve feltet). */
  fieldId: string;
  /**
   * Elementet oppsummeringslenken ruller til. For radiogrupper og avkrysninger
   * er dette gruppens fieldset, så lenken lander på spørsmålet og ikke på
   * første svaralternativ.
   */
  anchorId: string;
  name: string;
  label: string;
  message: string;
};

export type FormValidationControl =
  | HTMLInputElement
  | HTMLSelectElement
  | HTMLTextAreaElement;

export type FormValidationTranslator = (
  key: string,
  values?: Record<string, string | number>,
) => string;

export function isFormControl(
  element: Element,
): element is FormValidationControl {
  return (
    element instanceof HTMLInputElement ||
    element instanceof HTMLSelectElement ||
    element instanceof HTMLTextAreaElement
  );
}

/**
 * Bestemmer en lesbar etikett for kontrollen. For radioknapper og avkrysninger
 * er den nærmeste `label` bare valgteksten («OK»), så gruppens `legend` i
 * omsluttende `fieldset` brukes når den finnes.
 */
function controlLabel(control: FormValidationControl): string {
  const aria = control.getAttribute("aria-label");
  if (aria) return aria;

  if (control.type === "radio" || control.type === "checkbox") {
    const fieldset = control.closest("fieldset");
    const legend = fieldset?.querySelector(":scope > legend");
    if (legend?.textContent?.trim()) {
      return legend.textContent.replace(/\s*\*\s*$/, "").trim();
    }
  }

  if (control.id) {
    const explicit = document.querySelector<HTMLLabelElement>(
      `label[for="${CSS.escape(control.id)}"]`,
    );
    if (explicit?.textContent?.trim()) {
      return explicit.textContent.replace(/\s*\*\s*$/, "").trim();
    }
  }

  const wrapping = control.closest("label");
  if (wrapping?.textContent?.trim()) {
    return wrapping.textContent.replace(/\s*\*\s*$/, "").trim();
  }

  return control.name || control.id || "Felt";
}

function safeId(name: string, fallback: string): string {
  const normalized = name
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `field-${normalized || fallback}`;
}

export function formErrorMessage(
  control: FormValidationControl,
  label: string,
  t: FormValidationTranslator,
): string {
  const validity = control.validity;
  if (validity.valueMissing) {
    return t("components.formErrors.required", { field: label });
  }
  if (validity.typeMismatch) {
    return control.type === "email"
      ? t("components.formErrors.email", { field: label })
      : t("components.formErrors.invalid", { field: label });
  }
  if (validity.badInput) {
    return control.type === "date"
      ? t("components.formErrors.date", { field: label })
      : t("components.formErrors.invalid", { field: label });
  }
  if (validity.rangeUnderflow) {
    return t("components.formErrors.min", {
      field: label,
      min: control.getAttribute("min") ?? "",
    });
  }
  if (validity.rangeOverflow) {
    return t("components.formErrors.max", {
      field: label,
      max: control.getAttribute("max") ?? "",
    });
  }
  if (validity.tooShort) {
    return t("components.formErrors.minLength", {
      field: label,
      min: control.getAttribute("minlength") ?? "",
    });
  }
  if (validity.tooLong) {
    return t("components.formErrors.maxLength", {
      field: label,
      max: control.getAttribute("maxlength") ?? "",
    });
  }
  if (validity.patternMismatch) {
    return t("components.formErrors.pattern", { field: label });
  }
  return t("components.formErrors.invalid", { field: label });
}

export function clearFormControlError(
  control: FormValidationControl,
  prefix: string,
): void {
  const describedBy = control
    .getAttribute("aria-describedby")
    ?.split(/\s+/)
    .filter(Boolean) ?? [];
  const kept = describedBy.filter((token) => {
    if (!token.startsWith(`${prefix}-`)) return true;
    document.getElementById(token)?.remove();
    return false;
  });
  if (kept.length > 0) {
    control.setAttribute("aria-describedby", kept.join(" "));
  } else {
    control.removeAttribute("aria-describedby");
  }
  control.removeAttribute("aria-invalid");
}

function addAriaDescribedBy(
  control: FormValidationControl,
  descriptionId: string,
): void {
  const existing =
    control
      .getAttribute("aria-describedby")
      ?.split(/\s+/)
      .filter(Boolean) ?? [];
  control.setAttribute("aria-invalid", "true");
  control.setAttribute(
    "aria-describedby",
    [...existing.filter((token) => token !== descriptionId), descriptionId].join(
      " ",
    ),
  );
}

export function showFormControlError(
  control: FormValidationControl,
  issue: FormIssue,
  prefix: string,
): string {
  clearFormControlError(control, prefix);
  const paragraph = document.createElement("p");
  paragraph.id = `${prefix}-${issue.fieldId}-error`;
  paragraph.className =
    "type-meta mt-1 font-bold text-[var(--risk-text,#b42318)]";
  paragraph.textContent = issue.message;
  // Meldingen leses opp via oppsummeringen og `aria-describedby`; flere
  // samtidige `role="alert"` ville gitt avbrytende opplesning per felt.
  const isChoice = control.type === "radio" || control.type === "checkbox";
  if (isChoice) {
    // En radio ligger inne i(label) for sitt eget alternativ. Meldingen settes
    // etter gruppens legend eller alternativets label, ikke midt i labelen.
    const fieldset = control.closest("fieldset");
    const legend = fieldset?.querySelector(":scope > legend");
    const wrapper = control.closest("label");
    if (legend) {
      legend.insertAdjacentElement("afterend", paragraph);
    } else if (wrapper) {
      wrapper.insertAdjacentElement("afterend", paragraph);
    } else {
      control.insertAdjacentElement("afterend", paragraph);
    }
  } else {
    control.insertAdjacentElement("afterend", paragraph);
  }
  addAriaDescribedBy(control, paragraph.id);
  return paragraph.id;
}

/**
 * Validerer alle synlige, validerbare kontroller i skjemaet. Ugyldige felt får
 * en innebygd feilmelding og `aria-invalid`, gyldige får feilmeldingen ryddet.
 */
export function validateFormControls(
  form: HTMLFormElement,
  options: {
    prefix: string;
    labels?: Record<string, string>;
    t: FormValidationTranslator;
  },
): FormIssue[] {
  const { prefix, labels, t } = options;
  const found: FormIssue[] = [];
  const seen = new Set<string>();
  const handledRadioGroups = new Set<string>();

  for (const element of Array.from(form.elements)) {
    if (!isFormControl(element)) continue;
    if (element.disabled || element.type === "hidden") continue;
    if (!element.willValidate) continue;

    const name = element.name || element.id;
    if (!name) continue;

    if (!element.checkValidity()) {
      // Alle radioknapper i samme påkrevde gruppe er ugyldige samtidig. Gruppen
      // skal gi én feil, og hvert alternativ skal få feilmeldingen knyttet til
      // seg – ikke bare det første.
      const isRadio = element.type === "radio";
      if (isRadio && element.name) {
        const groupKey = `radio:${element.name}`;
        if (handledRadioGroups.has(groupKey)) continue;
        handledRadioGroups.add(groupKey);
      }

      const label = labels?.[element.name] ?? controlLabel(element);
      const fieldId = element.id || safeId(name, `${seen.size + 1}`);
      element.id = fieldId;
      let anchorId = fieldId;
      if (element.type === "radio" || element.type === "checkbox") {
        const group = element.closest("fieldset");
        if (group) {
          if (!group.id) group.id = `${fieldId}-group`;
          anchorId = group.id;
        }
      }
      const issue: FormIssue = {
        fieldId,
        anchorId,
        name,
        label,
        message: formErrorMessage(element, label, t),
      };
      found.push(issue);
      seen.add(fieldId);
      const paragraphId = showFormControlError(element, issue, prefix);
      if (isRadio && element.name) {
        for (const peer of Array.from(form.elements)) {
          if (
            peer instanceof HTMLInputElement &&
            peer.type === "radio" &&
            peer.name === element.name &&
            peer !== element
          ) {
            addAriaDescribedBy(peer, paragraphId);
          }
        }
      }
    } else {
      clearFormControlError(element, prefix);
    }
  }

  return found;
}

/**
 * Rydder feilmeldingen for én valideringsfeil, inkludert alle alternativene i
 * samme radiogruppe – alle fikk `aria-invalid` og `aria-describedby` da feilen
 * ble vist.
 */
export function clearFormIssue(
  form: HTMLFormElement,
  issue: FormIssue,
  prefix: string,
): void {
  const paragraphId = `${prefix}-${issue.fieldId}-error`;
  const control = form.querySelector<HTMLElement>(
    `#${CSS.escape(issue.fieldId)}`,
  );
  if (control && isFormControl(control)) {
    clearFormControlError(control, prefix);
    if (control.type === "radio" && control.name) {
      for (const peer of Array.from(form.elements)) {
        if (
          peer instanceof HTMLInputElement &&
          peer.type === "radio" &&
          peer.name === control.name
        ) {
          clearFormControlError(peer, prefix);
        }
      }
    }
    return;
  }

  // Kontrollen kan være borte (remount eller slettet enhet). Fjern bare denne
  // feilens melding og referansen til den, så feil på andre felt blir stående.
  document.getElementById(paragraphId)?.remove();
  for (const element of Array.from(form.elements)) {
    if (!isFormControl(element)) continue;
    const describedBy = element.getAttribute("aria-describedby");
    if (!describedBy) continue;
    const tokens = describedBy.split(/\s+/).filter(Boolean);
    if (!tokens.includes(paragraphId)) continue;
    const kept = tokens.filter((token) => token !== paragraphId);
    if (kept.length > 0) {
      element.setAttribute("aria-describedby", kept.join(" "));
    } else {
      element.removeAttribute("aria-describedby");
      element.removeAttribute("aria-invalid");
    }
  }
}

interface PendingIssueScroll {
  cancel: () => void;
}

let pendingIssueScroll: PendingIssueScroll | null = null;

/**
 * Avbryter en utsatt korreksjonsrulling. Kalles når skjemaet forsvinner, så en
 * timer ikke lever videre mot et frakoblet anker.
 */
export function cancelPendingFormIssueScroll(): void {
  pendingIssueScroll?.cancel();
  pendingIssueScroll = null;
}

/**
 * Fokuserer første ugyldige kontroll og ruller ankeret (fieldsettet for
 * radiogrupper) til midten av visningen. Fokus settes før rullingen: på mobil
 * åpner fokus tastaturet og endrer viewporten, så rullingen gjentas etter at
 * layoutet har fått roet seg. Ruller brukeren selv, eller navigerer bort, blir
 * den forsinkede rullingen avlyst.
 */
export function focusFormIssue(form: HTMLFormElement, issue: FormIssue): void {
  const control = form.querySelector<HTMLElement>(
    `#${CSS.escape(issue.fieldId)}`,
  );
  const anchor =
    form.querySelector<HTMLElement>(`#${CSS.escape(issue.anchorId)}`) ??
    control;
  control?.focus({ preventScroll: true });
  const scroll = () =>
    anchor?.scrollIntoView({ block: "center", behavior: "smooth" });

  cancelPendingFormIssueScroll();
  if (typeof window === "undefined") {
    scroll();
    return;
  }

  let raf = 0;
  let timer: number | null = null;
  const cancel = () => {
    window.cancelAnimationFrame(raf);
    if (timer !== null) window.clearTimeout(timer);
    window.removeEventListener("wheel", cancel);
    window.removeEventListener("touchstart", cancel);
    window.removeEventListener("keydown", cancel);
    pendingIssueScroll = null;
  };
  pendingIssueScroll = { cancel };
  // Tar brukeren over rullingen selv, skal ikke den forsinkede korreksjonen
  // dra visningen tilbake.
  window.addEventListener("wheel", cancel, { passive: true });
  window.addEventListener("touchstart", cancel, { passive: true });
  window.addEventListener("keydown", cancel);
  raf = window.requestAnimationFrame(() => {
    scroll();
    timer = window.setTimeout(() => {
      cancel();
      scroll();
    }, 350);
  });
}
