"use client";

import {
  useCallback,
  useEffect,
  useId,
  useReducer,
  useRef,
  useState,
} from "react";
import { useFormStatus } from "react-dom";
import { useLocale, useTranslations } from "next-intl";
import FieldInput, { type TemplateField } from "./FieldInput";
import UnitCompletionHeader from "./UnitCompletionHeader";
import MarkdownEditor from "@/components/MarkdownEditor";
import { ReportImageScope } from "@/components/ImageUploadField";
import SignaturePad from "@/components/SignaturePad";
import ErrorBanner from "@/components/ErrorBanner";
import ConfirmDialog from "@/components/ConfirmDialog";
import Icon from "@/components/icons";
import {
  FIELD_PRIMARY_BUTTON,
  FIELD_SHEET_PANEL,
  PAPER_FIELD_LABEL,
  PAPER_INFO_BOX,
  PAPER_SECTION_LABEL,
  PAPER_WARNING_BOX,
} from "@/components/field/fieldStyles";
import { Field, Input, Select } from "@/components/ui";
import {
  cancelPendingFormIssueScroll,
  clearFormIssue,
  focusFormIssue,
  isFormControl,
  validateFormControls,
  type FormIssue,
} from "@/components/forms/form-validation";
import {
  commentTriggerOptions,
  fieldOptions,
  lineCommentKey,
  parseImageUrls,
  readLineComment,
  REPORT_STATUS_UNASSESSED,
} from "@/lib/report-answers";
import { reportFormSections } from "./report-form-sections";
import {
  makeUnit,
  REPORT_WITHOUT_UNITS_KEY,
  restoreLocalDraft,
  type LocalDraftSnapshot,
  type ReportSeed,
  type UnitEntry,
} from "./draft-restore";
import { saveDraft, submitReport } from "./actions";
import { canSubmitReport, useOnlineStatus } from "./submit-connectivity";
import {
  countDuplicateUnitProductIds,
  dedupeUnitProductIds,
  linkUnitToProduct,
  selectableCustomerUnits,
} from "./unit-selection";
import {
  completionUndoReducer,
  evaluateUnitCompletion,
  findMissingRequiredAnswers,
  hasAnswer,
  isFieldVisible,
  undoUnitStatus,
  type UnitCompletionNotice,
  type UnitStatusUndo,
} from "./unit-completion";
import {
  loadDraftLocally,
  queueDraftForRetry,
  removeOutboxForReport,
  saveDraftLocally,
} from "@/lib/offline/draft-outbox";
import { isOfflineLockedError } from "@/lib/offline/crypto";
import { requestOfflineUnlock } from "@/lib/offline/lock";

export type CustomerUnit = {
  id: string;
  model: string;
  serialNumber: string | null;
  location: string | null;
};

export type InitialReport = ReportSeed;

/**
 * OK-verdien for et tilstandsfelt, eller null når feltet ikke har noe
 * OK-lignende valg.
 *
 * Verdien leses fra malens egne `options` (med standardvalgene som fallback via
 * `fieldOptions`), så en mal som skriver «OK», «ok» eller «OK – i orden» får
 * samme hurtigknapp. Et valg malen selv markerer som kommentarpliktig regnes
 * ikke som trygt: da ville knappen skjult et krav om oppfølging.
 */
export function okChoiceValue(field: TemplateField): string | null {
  if (field.type !== "STATUS") return null;
  const value = fieldOptions(field).find((option) =>
    /^ok\b/i.test(option.trim()),
  );
  if (!value) return null;
  return commentTriggerOptions(field).includes(value) ? null : value;
}

/** Ett felt hurtigknappen kan fylle, med malens eksakte valgtekst. */
export type AllOkTarget = { fieldId: string; value: string };

/**
 * Anker-id for ett sjekkpunkt i én enhet.
 *
 * Samme id settes på feltwrapperen i skjemaet og brukes av hopplenkene i
 * varselet om manglende svar, slik at `getElementById` alltid peker på det
 * faktiske feltet – også når to enheter har samme mal.
 */
export function checkpointAnchorId(
  formId: string,
  unitKey: string,
  fieldId: string,
): string {
  return `${formId}-${unitKey}-${fieldId}`;
}

/**
 * Ruller til et sjekkpunkt og setter fokus på første svaralternativ, så
 * montøren kan svare med én gang – uten å lete i et langt skjema på mobil.
 * Returnerer false når ankeret ikke finnes (feltet er skjult eller fjernet).
 */
export function focusCheckpoint(anchorId: string): boolean {
  if (typeof document === "undefined") return false;
  const target = document.getElementById(anchorId);
  if (!target) return false;
  const reduceMotion =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  target.scrollIntoView({
    behavior: reduceMotion ? "auto" : "smooth",
    block: "center",
  });
  const focusable = target.querySelector<HTMLElement>(
    'input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), select:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])',
  );
  focusable?.focus({ preventScroll: true });
  return true;
}

/**
 * Tilstandsfeltene i én enhet som kan settes til OK med ett trykk.
 *
 * Regelen er bevisst konservativ: bare felt uten svar fylles. Et felt som alt
 * har en verdi – også «Avvik»/«Utbedres» – står urørt, så ett trykk aldri kan
 * skjule et avvik montøren har registrert. Skjulte betingede felt hoppes over,
 * fordi de ikke vises i skjemaet.
 */
export function collectAllOkTargets(
  fields: TemplateField[],
  answers: Record<string, unknown>,
): AllOkTarget[] {
  const targets: AllOkTarget[] = [];
  for (const field of fields) {
    if (!isFieldVisible(field, answers)) continue;
    const value = okChoiceValue(field);
    if (!value) continue;
    if (hasAnswer(answers[field.id])) continue;
    targets.push({ fieldId: field.id, value });
  }
  return targets;
}

/**
 * Fjerner alle oppføringer som hører til én enhet – både nøkkelen selv og
 * nøkler med `enhetsnøkkel:`-prefiks (som `fieldRevisions`). Returnerer samme
 * objekt når ingenting ble fjernet, så React-state ikke mister identitet.
 */
export function dropUnitEntries<T>(
  entries: Record<string, T>,
  unitKey: string,
): Record<string, T> {
  const prefix = `${unitKey}:`;
  const next: Record<string, T> = {};
  let removed = false;
  for (const [key, value] of Object.entries(entries)) {
    if (key === unitKey || key.startsWith(prefix)) {
      removed = true;
      continue;
    }
    next[key] = value;
  }
  return removed ? next : entries;
}

/**
 * Fjerner `error`-parameteren fra en lenke, så en avvist innsending ikke
 * dukker opp igjen som gammel feilmelding ved reload. Returnerer samme streng
 * når parameteren ikke finnes.
 */
export function withoutErrorParam(href: string): string {
  try {
    const url = new URL(href);
    if (!url.searchParams.has("error")) return href;
    url.searchParams.delete("error");
    return url.toString();
  } catch {
    return href;
  }
}

/**
 * Legger tilbake svarene enheten hadde før hurtigknappen. Felt som var tomme
 * fjernes helt, slik at de blir stående ubesvart i stedet for som tom tekst.
 */
export function revertAllOkAnswers(
  answers: Record<string, unknown>,
  previous: Record<string, unknown>,
): Record<string, unknown> {
  const next = { ...answers };
  for (const [fieldId, value] of Object.entries(previous)) {
    if (value === undefined || value === null) delete next[fieldId];
    else next[fieldId] = value;
  }
  return next;
}

/**
 * Lagre-knapp som viser at skjemaet sendes, og hindrer dobbeltklikk.
 *
 * Uten nett er knappen grå og deaktivert, og forklaringen ligger rett over den
 * (se `report-offline-notice`), slik at montøren ikke tror rapporten ble sendt.
 */
function SubmitButton({
  isEditing,
  disabled = false,
  offline = false,
  descriptionIds = [],
  onIdle,
}: {
  isEditing: boolean;
  disabled?: boolean;
  offline?: boolean;
  /** Forklaringene som hører til den deaktiverte knappen. */
  descriptionIds?: string[];
  /** Kalles når en pågående innsending er over uten at siden har navigert. */
  onIdle?: () => void;
}) {
  const { pending } = useFormStatus();
  const t = useTranslations("common");
  const wasPending = useRef(false);
  useEffect(() => {
    if (wasPending.current && !pending) onIdle?.();
    wasPending.current = pending;
  }, [pending, onIdle]);
  const describedBy =
    [offline ? "report-offline-notice" : null, ...descriptionIds]
      .filter(Boolean)
      .join(" ") || undefined;
  return (
    <button
      type="submit"
      disabled={pending || disabled || offline}
      aria-disabled={pending || disabled || offline}
      aria-describedby={describedBy}
      className={`w-full transition disabled:opacity-80! disabled:cursor-not-allowed ${
        offline
          ? "flex min-h-14 items-center justify-center gap-2 rounded-xl bg-surface/10 py-4 font-black text-paper/80 shadow-none"
          : "field-cta shadow-[0_16px_36px_rgba(217,255,67,0.18)]"
      }`}
    >
      {pending
        ? t("orders.reportForm.saving")
        : offline
          ? t("orders.reportForm.submitOffline")
          : isEditing
            ? t("orders.reportForm.saveChanges")
            : t("orders.reportForm.saveReport")}
    </button>
  );
}

export default function ReportForm({
  workOrderId,
  userId,
  templateId,
  fields,
  customerUnits,
  defaultUnitId,
  requiresUnits = true,
  workOrderStatus,
  technicianName,
  defaultCustomerName,
  initialReport,
  initialDraft,
  draftUpdatedAt,
  returnTo,
  submitError,
}: {
  workOrderId: string;
  userId: string;
  templateId: string;
  fields: TemplateField[];
  customerUnits: CustomerUnit[];
  defaultUnitId?: string | null;
  /** Når false brukes én anonym oppføring uten enhetsfelter. */
  requiresUnits?: boolean;
  /** Oppdragets status, så fullføring bare tilbys på åpne oppdrag. */
  workOrderStatus?: string;
  technicianName?: string;
  /** Oppdragets kontaktperson – forhåndsutfyller kundens signaturnavn. */
  defaultCustomerName?: string;
  initialReport?: InitialReport;
  /** Autolagret kladd – brukes hvis den finnes, ellers den lagrede rapporten. */
  initialDraft?: InitialReport;
  draftUpdatedAt?: string;
  /** Siden skjemaet ble åpnet fra, så vi kan sende brukeren tilbake dit. */
  returnTo?: string;
  /** Feilkode fra server-handlingen etter en avvist innsending. */
  submitError?: string;
}) {
  const isEditing = Boolean(initialReport);
  const initialSeed = initialDraft ?? initialReport;
  // Startobjektet skal bare brukes ved første gjenoppretting. Uten denne ref-en
  // ville en ny objektidentitet fra router.refresh startet restaureringen på nytt.
  const initialSeedRef = useRef(initialSeed);
  // Startobjektet kan oppdateres når en nyere lokal kladd gjenopprettes.
  // Skjemaet er delvis ukontrollert, så `formVersion` tvinger feltene til å
  // rendres på nytt med de gjenopprettede verdiene.
  const [seed, setSeed] = useState<InitialReport | undefined>(
    () => initialSeed,
  );
  const [formVersion, setFormVersion] = useState(0);
  const [localDraftRestored, setLocalDraftRestored] = useState(false);
  // Fullføring av oppdraget er et bevisst valg i forhåndskontrollen, ikke et
  // standardvalg: avkrysningen står av, og nullstilles hver gang dialogen
  // lukkes, slik at et tidligere valg aldri blir med på en ny innsending uten
  // at montøren ser det.
  const [completeWorkOrder, setCompleteWorkOrder] = useState(false);
  // En feil fra forrige innsending kommer fra URL-en og skal bare stå til
  // montøren begynner å rette på skjemaet eller prøver å sende på nytt.
  const [submitErrorDismissed, setSubmitErrorDismissed] = useState(false);
  // Validering av påkrevde felt vises først når montøren har begynt å fylle ut
  // eller har forsøkt å sende, slik at et tomt skjema ikke møter en liste over
  // alt som mangler før det er en faktisk situasjon.
  const [hasInteracted, setHasInteracted] = useState(false);
  // Den faste stegstripen komprimeres til bare fremdrift, avvik og kladd når
  // siden er rullet ned, slik at den ikke dekker feltene under.
  const [compactHeader, setCompactHeader] = useState(false);
  const [formIssues, setFormIssues] = useState<FormIssue[]>([]);
  const t = useTranslations("common");
  const locale = useLocale();
  const formId = useId();
  // Egen prefiks for de innebygde feilmeldingene, så de ikke kolliderer med
  // andre skjemaers meldinger i samme dokument.
  const validationPrefix = useId().replace(/[^a-zA-Z0-9_-]+/g, "");
  // Hydreringssikker nettstatus: antar online på serveren og oppdateres rett
  // etterpå i nettleseren. Endres automatisk når nettet forsvinner/kommer
  // tilbake, så innsendingen låses opp uten reload.
  const online = useOnlineStatus();

  const [state, setState] = useState(() => {
    // Rapport uten enheter: én anonym oppføring med fast nøkkel. Svarene
    // gjenopprettes fra kladden/den opplåste rapporten, men enhetsmetadata
    // ignoreres.
    if (!requiresUnits) {
      const previous = seed?.units[0];
      return {
        counter: 1,
        units: [
          makeUnit(REPORT_WITHOUT_UNITS_KEY, {
            status: previous?.status,
            comment: previous?.comment,
            answers: previous?.answers,
          }),
        ],
      };
    }

    // Gjenopprett kladd/opplåst rapport: vis de lagrede enhetene og svarene.
    const startUnits =
      seed && seed.units.length > 0
        ? seed.units.map((unit, index) => makeUnit(`unit-${index}`, unit))
        : (() => {
            const from = customerUnits.find((u) => u.id === defaultUnitId) ?? null;
            return [
              makeUnit("unit-0", from
                ? {
                    productId: from.id,
                    label: from.model,
                    serialNumber: from.serialNumber ?? "",
                    location: from.location ?? "",
                  }
                : null),
            ];
          })();

    return {
      counter: startUnits.length,
      units: dedupeUnitProductIds(startUnits).units,
    };
  });

  const { units } = state;
  // En rapport skrevet før enhetsregelen kan ha samme registrerte enhet i
  // flere rader. Da er duplikatene alt ryddet i startstate-en, og montøren får
  // en tydelig melding om at raden må kobles på nytt.
  const [duplicateProductsCleared, setDuplicateProductsCleared] = useState(
    () => (requiresUnits ? countDuplicateUnitProductIds(seed?.units ?? []) : 0),
  );
  // Raden som sist prøvde å velge en enhet som alt er brukt. Vises som en
  // tilgjengelig feilmelding under riktig select.
  const [duplicateProductUnitKey, setDuplicateProductUnitKey] = useState<
    string | null
  >(null);
  const imageFields = fields.filter((field) => field.type === "IMAGE");

  // Bildeantallet oppdateres av bildefeltene etter hvert som opplastinger
  // fullføres. Nøkkelen er enhet + felt, slik at to enheter med samme mal
  // ikke overskriver hverandres telling.
  const [photoCounts, setPhotoCounts] = useState<Record<string, number>>(() => {
    const counts: Record<string, number> = {};
    for (const unit of state.units) {
      for (const field of imageFields) {
        counts[`${unit.key}:${field.id}`] = parseImageUrls(
          unit.answers[field.id],
        ).length;
      }
    }
    return counts;
  });
  const registerPhotoCount = useCallback((key: string, count: number) => {
    setPhotoCounts((current) =>
      current[key] === count ? current : { ...current, [key]: count },
    );
  }, []);
  // Bilder som fortsatt lastes opp eller ligger i den lokale køen. Innsending
  // sperres til de er ferdige, så en fersk bilde ikke blir utelatt fra en låst
  // rapport uten at montøren ser det.
  const [pendingPhotoCounts, setPendingPhotoCounts] = useState<
    Record<string, number>
  >({});
  const registerPendingPhotoCount = useCallback(
    (key: string, count: number) => {
      setPendingPhotoCounts((current) => {
        if ((current[key] ?? 0) === count) return current;
        if (count === 0) {
          const next = { ...current };
          delete next[key];
          return next;
        }
        return { ...current, [key]: count };
      });
    },
    [],
  );
  const pendingPhotos = Object.values(pendingPhotoCounts).reduce(
    (total, count) => total + count,
    0,
  );
  /** Antall ferdig opplastede bilder per bildefelt for én enhet. */
  const imageCountsForUnit = (unit: UnitEntry): Record<string, number> => {
    const counts: Record<string, number> = {};
    for (const field of fields) {
      if (field.type !== "IMAGE") continue;
      counts[field.id] =
        photoCounts[`${unit.key}:${field.id}`] ??
        parseImageUrls(unit.answers[field.id]).length;
    }
    return counts;
  };
  /** Antall bilder som fortsatt lastes opp eller ligger i kø, per bildefelt. */
  const pendingImageCountsForUnit = (
    unit: UnitEntry,
  ): Record<string, number> => {
    const counts: Record<string, number> = {};
    for (const field of fields) {
      if (field.type !== "IMAGE") continue;
      counts[field.id] = pendingPhotoCounts[`${unit.key}:${field.id}`] ?? 0;
    }
    return counts;
  };
  const photoCount = units.reduce(
    (total, unit) =>
      total +
      imageFields.reduce(
        (unitTotal, field) =>
          unitTotal +
          (photoCounts[`${unit.key}:${field.id}`] ??
            parseImageUrls(unit.answers[field.id]).length),
        0,
      ),
    0,
  );

  // Signaturene er ukontrollerte bildefelt. Padene melder fra om de har en
  // signatur, slik at stegstripen og forhåndskontrollen viser faktisk status.
  const initialSeedSignatures = seed ?? initialSeed;
  const [signed, setSigned] = useState({
    technician: Boolean(initialSeedSignatures?.technicianSignatureUrl),
    customer: Boolean(initialSeedSignatures?.customerSignatureUrl),
  });
  const handleTechnicianSigned = useCallback((value: boolean) => {
    setSigned((current) =>
      current.technician === value
        ? current
        : { ...current, technician: value },
    );
  }, []);
  const handleCustomerSigned = useCallback((value: boolean) => {
    setSigned((current) =>
      current.customer === value ? current : { ...current, customer: value },
    );
  }, []);
  const signedCount = Number(signed.technician) + Number(signed.customer);

  // --- Autolagring av kladd -------------------------------------------------
  // Skjemaet er i stor grad ukontrollert (defaultValue), så vi leser feltene
  // med `new FormData(form)` når vi lagrer. Den lokale kladden skrives kort
  // etter hver endring, uavhengig av om serverlagringen lykkes. Serverkladden
  // sendes med lengre pause, så vi ikke hamrer på API-et for hvert tastetrykk.
  const formRef = useRef<HTMLFormElement>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const localSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Restaureringen skal maksimalt kjøre én gang per kladdidentitet. En ny
  // render fra router.refresh må ikke remontere feltene mens montøren skriver.
  const restoreAttemptedKey = useRef<string | null>(null);
  const restoreSettledKey = useRef<string | null>(null);
  const userEditedRef = useRef(false);
  // Sperrer autolagring fra det øyeblikket en lokal kladd tas inn i skjemaet
  // til de remonterte feltene (`formVersion`) faktisk står i DOM-en. Ellers
  // kan en lagring som ble satt i kø før gjenopprettingen lese et halvt
  // remountet skjema og overskrive den nyere lokale kladden med tomme felt.
  const restorePendingRef = useRef(false);
  // Skriver lokale kladder sekvensielt, så en senere (nyere) snapshot alltid
  // havner etter en eldre – også om to lagringer skulle overlappe.
  const localWriteChain = useRef<Promise<void>>(Promise.resolve());
  const localLockRef = useRef(false);
  const [draftStatus, setDraftStatus] = useState<
    "idle" | "saving" | "saved" | "error" | "offline" | "locked"
  >(initialDraft ? "saved" : "idle");
  const [draftSavedAt, setDraftSavedAt] = useState<Date | null>(
    draftUpdatedAt ? new Date(draftUpdatedAt) : null,
  );

  // Holder siste state tilgjengelig i autolagringen uten å gjenskape callbacken
  // på hver tastetrykk.
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  // Hold fallbacken fersk dersom serverkladden endrer seg, uten å starte en ny
  // gjenoppretting (den styres av kladdidentiteten lenger ned).
  useEffect(() => {
    initialSeedRef.current = initialSeed;
  }, [initialSeed]);

  /** Leser hele skjemaet som strenger – samme format som serverkladden. */
  const readFormPayload = (form: HTMLFormElement): Record<string, string> => {
    const formData = new FormData(form);
    return Object.fromEntries(
      [...formData.entries()].filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      ),
    );
  };

  /**
   * Skriver kladden til IndexedDB. Inneholder både React-state (enheter,
   * svar og betingelser) og hele FormData (notater, navn og signaturer), slik
   * at alle felter kan gjenopprettes nøyaktig slik de ble vist.
   */
  const writeLocalDraft = useCallback(async (): Promise<boolean> => {
    const form = formRef.current;
    if (!form || restorePendingRef.current) return false;
    const payload = readFormPayload(form);
    const snapshot: LocalDraftSnapshot = {
      state: stateRef.current,
      form: payload,
      notes: payload.notes ?? "",
    };
    localLockRef.current = false;
    const write = localWriteChain.current
      .catch(() => undefined)
      .then(() =>
        saveDraftLocally({
          userId,
          workOrderId,
          templateId,
          payload: snapshot,
        }),
      )
      .then(() => true)
      .catch((error: unknown) => {
        // En låst PIN-nøkkel er ikke det samme som utilgjengelig IndexedDB:
        // montøren må få et tydelig valg om å låse opp, ellers tror hen at
        // kladden er trygt lagret.
        if (isOfflineLockedError(error)) {
          localLockRef.current = true;
          setDraftStatus("locked");
        }
        // Ellers: IndexedDB utilgjengelig – serverlagringen kan fortsatt lykkes.
        return false;
      });
    localWriteChain.current = write.then(
      () => undefined,
      () => undefined,
    );
    return write;
  }, [templateId, userId, workOrderId]);

  const saveDraftNow = useCallback(async () => {
    const form = formRef.current;
    if (!form || restorePendingRef.current) return;

    const formData = new FormData(form);

    setDraftStatus("saving");

    // Lokal først: kladden overlever nettbrudd og fanelukkinger.
    await writeLocalDraft();

    // Kladder som er lagret lokalt etter dette tidspunktet kom inn mens
    // serverkallet pågikk, og skal ikke ryddes bort av svaret.
    const saveCutoff = Date.now();

    try {
      const result = await saveDraft(formData);
      if (result.ok) {
        // Serverkladden er nå nyere enn alt som måtte ligge i outboxen fra
        // tidligere nettbrudd. Fjern de gamle oppføringene, så de ikke senere
        // replayer over den ferske kladden.
        await removeOutboxForReport(
          { workOrderId, templateId, before: saveCutoff },
          userId,
        );
        setDraftStatus("saved");
        setDraftSavedAt(result.savedAt ? new Date(result.savedAt) : new Date());
      } else {
        setDraftStatus(localLockRef.current ? "locked" : "error");
      }
    } catch {
      setDraftStatus(localLockRef.current ? "locked" : "offline");
      // Den lokale kladden er skrevet selv om serveren ikke nås. Vis tiden
      // den ble lagret på, slik at montøren ser at endringen ikke er tapt.
      if (!localLockRef.current) setDraftSavedAt(new Date());
      try {
        await queueDraftForRetry(readFormPayload(form));
      } catch {
        // Outbox er også utilgjengelig; den lokale kladden er likevel skrevet.
      }
    }
  }, [writeLocalDraft, templateId, userId, workOrderId]);

  /**
   * Skjuler feilbanneret fra en avvist innsending og fjerner `?error=` fra
   * adressen, så meldingen ikke kommer tilbake ved reload.
   */
  const dismissSubmitError = useCallback(() => {
    setSubmitErrorDismissed((previous) => (previous ? previous : true));
    if (typeof window === "undefined") return;
    const current = window.location.href;
    const next = withoutErrorParam(current);
    if (next !== current) {
      window.history.replaceState(null, "", next);
    }
  }, []);

  const scheduleSave = useCallback(() => {
    userEditedRef.current = true;
    // Første endring etter en avvist innsending skjuler feilbanneret fra
    // søkeparameteren, så det ikke blir stående mens rapporten rettes.
    dismissSubmitError();
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      void saveDraftNow();
    }, 1200);

    // Lokal kladd lagres raskere enn serverkladden, og uten nettavhengighet.
    if (localSaveTimer.current) clearTimeout(localSaveTimer.current);
    localSaveTimer.current = setTimeout(() => {
      localSaveTimer.current = null;
      void writeLocalDraft();
    }, 200);
  }, [dismissSubmitError, saveDraftNow, writeLocalDraft]);

  /**
   * Fjerner valideringsfeil for felt som ikke lenger finnes i skjemaet – en
   * enhet som er slettet, eller et betinget felt som er blitt skjult – sammen
   * med selve feilmeldingen. Kjøres etter at DOM-en har fått sin oppdatering.
   */
  const pruneStaleFormIssues = (current: FormIssue[]) => {
    if (current.length === 0 || typeof window === "undefined") return;
    window.requestAnimationFrame(() => {
      const form = formRef.current;
      if (!form) return;
      const remaining = current.filter((issue) =>
        form.querySelector(`#${CSS.escape(issue.fieldId)}`),
      );
      if (remaining.length === current.length) return;
      for (const issue of current) {
        if (!remaining.includes(issue)) {
          document
            .getElementById(`${validationPrefix}-${issue.fieldId}-error`)
            ?.remove();
        }
      }
      setFormIssues(remaining);
    });
  };

  /**
   * Rydder valideringsfeilen for feltet montøren nettopp rettet, og beholder
   * feilene for resten til de også er rettet eller skjemaet sendes på nytt.
   */
  const handleFormEdit = (event: React.FormEvent<HTMLFormElement>) => {
    setHasInteracted(true);
    let nextIssues = formIssues;
    if (formIssues.length > 0) {
      const target = event.target;
      const control =
        target instanceof Element ? target.closest("input, select, textarea") : null;
      if (control && isFormControl(control)) {
        const name = control.name || control.id;
        const issue = formIssues.find((entry) => entry.name === name);
        if (issue) {
          if (formRef.current) {
            clearFormIssue(formRef.current, issue, validationPrefix);
          }
          nextIssues = formIssues.filter((entry) => entry.name !== name);
          setFormIssues(nextIssues);
        }
      }
    }
    scheduleSave();
    pruneStaleFormIssues(nextIssues);
  };

  // En utsatt korreksjonsrulling skal ikke leve videre etter at skjemaet er
  // borte (navigasjon eller bytte av oppdrag).
  useEffect(() => () => cancelPendingFormIssueScroll(), []);

  // Komprimer stegstripen når siden rulles nedover, og utvid den igjen øverst.
  useEffect(() => {
    if (typeof window === "undefined") return;
    let frame = 0;
    const update = () => {
      frame = 0;
      setCompactHeader(window.scrollY > 64);
    };
    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  // Lagre når fanen skjules eller lukkes, så siste endring ikke går tapt.
  useEffect(() => {
    const flush = () => {
      if (localSaveTimer.current) {
        clearTimeout(localSaveTimer.current);
        localSaveTimer.current = null;
        void writeLocalDraft();
      }
      if (saveTimer.current) {
        clearTimeout(saveTimer.current);
        saveTimer.current = null;
        void saveDraftNow();
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flush);
      if (saveTimer.current) clearTimeout(saveTimer.current);
      if (localSaveTimer.current) clearTimeout(localSaveTimer.current);
    };
  }, [saveDraftNow, writeLocalDraft]);

  // Gjenopprett en nyere lokal kladd (f.eks. laget offline) når serverkladden
  // er eldre. En signert rapport skal aldri overskrives av en lokal kladd.
  // Kjører bare én gang per kladdidentitet, og aldri etter at montøren har
  // begynt å skrive – ellers ville en refresh remontert feltene midt i utfyllingen.
  useEffect(() => {
    if (initialReport) return;

    const draftIdentity = [userId, workOrderId, templateId, draftUpdatedAt ?? ""].join("|");
    if (restoreAttemptedKey.current === draftIdentity) return;
    restoreAttemptedKey.current = draftIdentity;
    if (userEditedRef.current) return;

    let active = true;
    void loadDraftLocally({ userId, workOrderId, templateId })
      .then((local) => {
        // Marker at oppslaget er fullført, også når det ikke finnes en kladd.
        restoreSettledKey.current = draftIdentity;
        if (!active || !local) return;
        const serverTime = draftUpdatedAt
          ? new Date(draftUpdatedAt).getTime()
          : 0;
        if (local.updatedAt <= serverTime) return;
        const restored = restoreLocalDraft({
          snapshot: local.payload as LocalDraftSnapshot,
          requiresUnits,
          fallback: initialSeedRef.current,
        });
        if (!restored) return;
        // State og startobjekt oppdateres i samme render, og `formVersion`
        // remonterer de ukontrollerte feltene med de gjenopprettede verdiene.
        // Sperr autolagring og kast timere som ble satt i kø før kladden kom
        // inn, slik at ingenting leses fra et halvt remountet skjema.
        restorePendingRef.current = true;
        if (localSaveTimer.current) {
          clearTimeout(localSaveTimer.current);
          localSaveTimer.current = null;
        }
        if (saveTimer.current) {
          clearTimeout(saveTimer.current);
          saveTimer.current = null;
        }
        setState(restored.state);
        setSeed(restored.seed);
        setDuplicateProductsCleared(restored.duplicateProductsCleared);
        setFormVersion((version) => version + 1);
        setLocalDraftRestored(true);
        setDraftStatus("saved");
        setDraftSavedAt(new Date(local.updatedAt));
      })
      .catch((error: unknown) => {
        restoreSettledKey.current = draftIdentity;
        // En låst lokal kladd skal ikke skjules som «ingen kladd». Vis at det
        // finnes lokalt arbeid, men at det må låses opp før det kan hentes.
        if (isOfflineLockedError(error)) setDraftStatus("locked");
      });
    return () => {
      active = false;
      // React StrictMode kjører effekten på nytt etter en umiddelbar cleanup.
      // Slipp derfor identiteten fri igjen når oppslaget ikke rakk å fullføre,
      // slik at neste kjøring kan gjenopprette kladden.
      if (
        restoreSettledKey.current !== draftIdentity &&
        restoreAttemptedKey.current === draftIdentity
      ) {
        restoreAttemptedKey.current = null;
      }
    };
  }, [draftUpdatedAt, initialReport, requiresUnits, templateId, userId, workOrderId]);

  // Når remounten av de gjenopprettede feltene har committet, kan
  // autolagringen lese skjemaet igjen.
  useEffect(() => {
    if (formVersion === 0) return;
    restorePendingRef.current = false;
  }, [formVersion]);

  // Sjekkpunkter som krever oppfølging (f.eks. «Utbedres»), gruppert per enhet.
  // Brukes til å advare hvis enheten likevel er satt til «Godkjent».
  const [followUps, setFollowUps] = useState<Record<string, string[]>>({});
  const [unitToRemove, setUnitToRemove] = useState<string | null>(null);
  // Mobil hurtigfullføring: inline forklaring per enhet og én angre-toast.
  const [completionNotices, setCompletionNotices] = useState<
    Record<string, UnitCompletionNotice>
  >({});
  /**
   * De manglende sjekkpunktene i varselet, per enhet. Bare `fieldId` lagres;
   * anker-id-en regnes ut ved klikk, så hopplenken fortsatt virker etter en
   * remount eller kladdegjenoppretting.
   */
  const [completionTargets, setCompletionTargets] = useState<
    Record<string, { fieldId: string; label: string }[]>
  >({});
  const [undoState, dispatchUndo] = useReducer(completionUndoReducer, {
    undo: null,
  });
  const [announcement, setAnnouncement] = useState("");
  // «Sett alle til OK» per enhet: hva knappen fylte, slik at «Angre» kan legge
  // tilbake nøyaktig de verdiene feltene hadde før trykket.
  const [allOkUndo, setAllOkUndo] = useState<
    Record<string, { count: number; previous: Record<string, unknown> }>
  >({});
  // Radiogruppene holder valget sitt i komponenten, så et felt som fylles fra
  // state må tegnes på nytt for å vise OK. Vi remonterer bare feltene knappen
  // faktisk rørte – resten (kommentarer, tekstsvar) står urørt i skjemaet.
  const [fieldRevisions, setFieldRevisions] = useState<Record<string, number>>(
    {},
  );
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setFieldNeedsComment = (unitKey: string, fieldId: string, needs: boolean) =>
    setFollowUps((prev) => {
      const current = prev[unitKey] ?? [];
      const next = needs
        ? current.includes(fieldId)
          ? current
          : [...current, fieldId]
        : current.filter((id) => id !== fieldId);
      if (next === current || (next.length === current.length && next.every((v, i) => v === current[i]))) {
        return prev;
      }
      return { ...prev, [unitKey]: next };
    });

  const patchUnit = (key: string, patch: Partial<UnitEntry>) => {
    setState((s) => ({ ...s, units: s.units.map((u) => (u.key === key ? { ...u, ...patch } : u)) }));
    scheduleSave();
  };

  const clearUndoTimer = () => {
    if (undoTimer.current) {
      clearTimeout(undoTimer.current);
      undoTimer.current = null;
    }
  };

  /**
   * Fjerner en aktiv angre-toast for én enhet. Alle andre handlinger som
   * endrer samme rad bruker denne, slik at to angre-mekanismer (enhetens
   * hurtigfullføring og «Sett alle til OK») aldri holder hver sin utdaterte
   * tilstand for samme enhet.
   */
  const clearCompletionUndoFor = (key: string) => {
    if (undoState.undo?.unitKey !== key) return;
    clearUndoTimer();
    dispatchUndo({ type: "clear" });
  };

  const clearCompletionNotice = (key: string) => {
    setCompletionNotices((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setCompletionTargets((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  /** Holder de manglende punktene i takt med varselet for én enhet. */
  const setUnitCompletionTargets = (
    key: string,
    targets: { fieldId: string; label: string }[],
  ) => {
    setCompletionTargets((prev) => {
      if (targets.length === 0) {
        if (!prev[key]) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      }
      return { ...prev, [key]: targets };
    });
  };

  /**
   * Fullfører en enhet fra mobilhodet (sveip eller fallback-knapp).
   *
   * Samme kontroll som skjemaet ellers krever: alle synlige, påkrevde
   * sjekkpunkter må være besvart, og ingen synlig tilstand må kreve oppfølging.
   * En enhet med avvik overskrives aldri – der må radioknappen brukes.
   */
  const completeUnit = (unit: UnitEntry, unitNumber: number) => {
    const imageCounts = imageCountsForUnit(unit);
    const pendingImageCounts = pendingImageCountsForUnit(unit);

    const check = evaluateUnitCompletion({
      unit,
      fields,
      imageCounts,
      pendingImageCounts,
    });
    if (!check.ok) {
      if (check.blocker.kind === "status-approved") return;
      if (check.blocker.kind === "uploading") {
        setCompletionNotices((prev) => ({
          ...prev,
          [unit.key]: { kind: "uploading" },
        }));
        setUnitCompletionTargets(unit.key, []);
        return;
      }
      if (check.blocker.kind === "status-deviation") {
        setCompletionNotices((prev) => ({
          ...prev,
          [unit.key]: { kind: "deviation" },
        }));
        setUnitCompletionTargets(unit.key, []);
        return;
      }
      if (check.blocker.kind === "unit-label") {
        setCompletionNotices((prev) => ({
          ...prev,
          [unit.key]: { kind: "unit-label" },
        }));
        setUnitCompletionTargets(unit.key, []);
        return;
      }

      const { missing, triggers } = check.blocker;
      const notice: UnitCompletionNotice =
        triggers.length > 0
          ? {
              kind: "trigger",
              field: triggers[0].label,
              value: triggers[0].value,
              missingCount: missing.length,
              missingFields: missing.map((entry) => entry.label),
            }
          : {
              kind: "missing",
              count: missing.length,
              fields: missing.map((entry) => entry.label),
            };
      setCompletionNotices((prev) => ({ ...prev, [unit.key]: notice }));
      // Hvert manglende punkt får adressen til feltet sitt, slik at varselet
      // kan tilby ett trykk per punkt i stedet for én lang tekst.
      setUnitCompletionTargets(
        unit.key,
        missing.map((entry) => ({
          fieldId: entry.fieldId,
          label: entry.label,
        })),
      );
      return;
    }

    clearCompletionNotice(unit.key);
    const undo: UnitStatusUndo = {
      unitKey: unit.key,
      previousStatus: unit.status,
    };
    dispatchUndo({ type: "offer", undo });
    patchUnit(unit.key, { status: "GODKJENT" });
    setAnnouncement(t("orders.reportForm.undoAnnouncement", { number: unitNumber }));
    clearUndoTimer();
    undoTimer.current = setTimeout(() => {
      undoTimer.current = null;
      dispatchUndo({ type: "expire" });
    }, 3000);
  };

  /** Gjenoppretter nøyaktig statusen enheten hadde før hurtigfullføringen. */
  const undoCompletion = () => {
    const undo = undoState.undo;
    if (!undo) return;
    clearUndoTimer();
    setState((s) => ({ ...s, units: undoUnitStatus(s.units, undo) }));
    scheduleSave();
    dispatchUndo({ type: "clear" });
    setAnnouncement(t("orders.reportForm.undoDone"));
  };

  /** Vanlig radiovalg skal alltid vinne over en pågående angre-toast. */
  const changeUnitStatus = (key: string, status: UnitEntry["status"]) => {
    clearCompletionUndoFor(key);
    clearCompletionNotice(key);
    patchUnit(key, { status });
  };

  /**
   * Setter alle tomme tilstandsfelt i én enhet til OK med ett trykk.
   *
   * Samme oppdatering som et enkeltvalg gjør: svaret skrives i skjemaets state
   * (samme `answers`-objekt som `onValueChange` bruker), kommentarkravet for
   * linjen nullstilles, og varselet om manglende svar for enheten ryddes.
   * Felt som alt har et svar – også et avvik – røres ikke, se
   * `collectAllOkTargets`. «Angre» får et øyeblikksbilde av de gamle verdiene.
   */
  const setAllFieldsOk = (unitKey: string) => {
    const unit = stateRef.current.units.find((entry) => entry.key === unitKey);
    if (!unit) return;
    const targets = collectAllOkTargets(fields, unit.answers);
    if (targets.length === 0) return;

    const previous: Record<string, unknown> = {};
    for (const target of targets) {
      previous[target.fieldId] = unit.answers[target.fieldId];
      setFieldNeedsComment(unitKey, target.fieldId, false);
    }

    setState((s) => ({
      ...s,
      units: s.units.map((entry) => {
        if (entry.key !== unitKey) return entry;
        const answers = { ...entry.answers };
        for (const target of targets) answers[target.fieldId] = target.value;
        return { ...entry, answers };
      }),
    }));
    clearCompletionNotice(unitKey);
    // Hurtigfullføringen av samme enhet må ikke tilby «Angre» som setter
    // statusen tilbake til uvurdert etter at feltene er fylt på nytt.
    clearCompletionUndoFor(unitKey);
    setAllOkUndo((prev) => ({
      ...prev,
      [unitKey]: { count: targets.length, previous },
    }));
    setFieldRevisions((prev) => {
      const next = { ...prev };
      for (const target of targets) {
        const key = `${unitKey}:${target.fieldId}`;
        next[key] = (next[key] ?? 0) + 1;
      }
      return next;
    });
    scheduleSave();
  };

  /** Legger tilbake verdiene feltene hadde før «Sett alle til OK». */
  const undoAllFieldsOk = (unitKey: string) => {
    const entry = allOkUndo[unitKey];
    if (!entry) return;
    clearCompletionUndoFor(unitKey);

    setState((s) => ({
      ...s,
      units: s.units.map((unit) =>
        unit.key === unitKey
          ? { ...unit, answers: revertAllOkAnswers(unit.answers, entry.previous) }
          : unit,
      ),
    }));
    setAllOkUndo((prev) => {
      const next = { ...prev };
      delete next[unitKey];
      return next;
    });
    // Feltene må tegnes på nytt for at radioene skal vise de gamle verdiene.
    setFieldRevisions((prev) => {
      const next = { ...prev };
      for (const fieldId of Object.keys(entry.previous)) {
        const key = `${unitKey}:${fieldId}`;
        next[key] = (next[key] ?? 0) + 1;
      }
      return next;
    });
    scheduleSave();
  };

  useEffect(
    () => () => {
      if (undoTimer.current) clearTimeout(undoTimer.current);
    },
    [],
  );

  const addUnit = () => {
    setState((s) => ({ counter: s.counter + 1, units: [...s.units, makeUnit(`unit-${s.counter}`)] }));
    scheduleSave();
  };

  const removeUnit = (key: string) => {
    clearCompletionUndoFor(key);
    clearCompletionNotice(key);
    // Enhetslokal midlertidig tilstand må ryddes sammen med raden, ellers kan
    // en senere rad med samme nøkkel (eller en ny sidetilstand) arve et gammelt
    // «Sett alle til OK»-angre eller en utdatert revisjon.
    setAllOkUndo((prev) => dropUnitEntries(prev, key));
    setFollowUps((prev) => dropUnitEntries(prev, key));
    setFieldRevisions((prev) => dropUnitEntries(prev, key));
    setPendingPhotoCounts((prev) => dropUnitEntries(prev, key));
    setDuplicateProductUnitKey((prev) => (prev === key ? null : prev));
    setState((s) => ({ ...s, units: s.units.filter((u) => u.key !== key) }));
    scheduleSave();
    pruneStaleFormIssues(formIssues);
  };

  /**
   * Velger en registrert enhet fra kundekortet og fyller inn feltene.
   *
   * En registrert enhet skal bare brukes én gang i rapporten. Valget avvises
   * hvis en annen rad alt bruker den – også hvis to valg skulle komme i samme
   * render. Kontrollen kjøres derfor både mot fersk state og inne i updateren.
   */
  const linkRegisteredUnit = (key: string, productId: string) => {
    const found = customerUnits.find((u) => u.id === productId) ?? null;
    const linked = linkUnitToProduct(stateRef.current.units, key, found);
    if (linked.duplicate) {
      setDuplicateProductUnitKey(key);
      return;
    }

    setDuplicateProductUnitKey(null);
    if (!linked.changed) return;

    setState((s) => {
      const latest = linkUnitToProduct(s.units, key, found);
      // En samtidig endring kan ha tatt enheten mens denne raden ventet.
      // Da står begge radene urørt og enheten forblir unik.
      if (latest.duplicate || !latest.changed) return s;
      return { ...s, units: latest.units };
    });
    scheduleSave();
  };

  // Samlet resultat er bare godkjent når hver enhet er eksplisitt godkjent.
  // Så lenge noen enhet er uvurdert, er resultatet nøytralt – ikke godkjent.
  const overallStatus =
    !requiresUnits || units.length === 0
      ? REPORT_STATUS_UNASSESSED
      : units.some((unit) => unit.status === "AVVIK")
        ? "AVVIK"
        : units.every((unit) => unit.status === "GODKJENT")
          ? "GODKJENT"
          : REPORT_STATUS_UNASSESSED;

  // En rapport med enheter kan ikke sendes uten minst én enhet. Serveren
  // avviser den også med `mangler-enhet`, men knappen skal aldri invitere til det.
  const missingUnits = requiresUnits && units.length === 0;

  // Hver enhet må være vurdert som Godkjent eller Avvik før innsending. En
  // uvurdert enhet skal aldri kunne bli en stille godkjenning.
  const missingAssessment =
    requiresUnits &&
    units.some(
      (unit) => unit.status !== "GODKJENT" && unit.status !== "AVVIK",
    );

  // Påkrevde, synlige sjekkpunkter som mangler svar. Serveren avviser dem
  // uansett; her stoppes skjemaet før forhåndskontrollen, også for bildefelt
  // som bevisst ikke har HTML `required` (kamera og galleri er to innganger).
  const missingRequired = findMissingRequiredAnswers(
    units,
    fields,
    Object.fromEntries(
      units.map((unit) => [unit.key, imageCountsForUnit(unit)]),
    ),
    Object.fromEntries(
      units.map((unit) => [unit.key, pendingImageCountsForUnit(unit)]),
    ),
  );
  // Bilder som fortsatt lastes opp eller ligger i kø må bli ferdige før en
  // signert rapport låses, ellers blir bildet utelatt uten at montøren ser det.
  const photosBusy = pendingPhotos > 0;

  // Fullføring tilbys bare når oppdraget ikke allerede er avsluttet.
  const showCompleteWorkOrderOption =
    workOrderStatus !== "COMPLETED" && workOrderStatus !== "CANCELLED";

  const overallStatusClass =
    overallStatus === "AVVIK"
      ? "bg-alarm/10 border-alarm/40 text-alarm"
      : overallStatus === "GODKJENT"
        ? "bg-signal/10 border-signal/40 text-signal"
        : "field-card text-paper/70";
  const overallStatusLabel =
    overallStatus === "AVVIK"
      ? t("orders.reportForm.overallDeviation")
      : overallStatus === "GODKJENT"
        ? t("orders.reportForm.overallApproved")
        : t("orders.reportForm.overallUnassessed");

  // --- Forhåndskontroll før innsending --------------------------------------
  // Rapporten låses når den sendes, så montøren får se en oppsummering og et
  // eksplisitt låsevarsel før server-handlingen kjøres.
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewSummary, setReviewSummary] = useState<{
    units: number;
    deviations: number;
    photos: number;
    technicianSigned: boolean;
    customerSigned: boolean;
  } | null>(null);
  const bypassReview = useRef(false);
  // Hindrer at et nytt bekreft-klikk sender inn på nytt mens server-handlingen
  // pågår. Nullstilles av `SubmitButton` når innsendingen er over uten at
  // siden navigerte (f.eks. avvist av serveren eller nettbrudd).
  const submittingRef = useRef(false);
  const handleSubmitIdle = useCallback(() => {
    submittingRef.current = false;
    bypassReview.current = false;
  }, []);

  /**
   * Lukker forhåndskontrollen. Avkrysningen for å fullføre oppdraget
   * nullstilles alltid, slik at den aldri står igjen som et usynlig
   * standardvalg for en senere innsending.
   */
  const closeReview = () => {
    setReviewOpen(false);
    setCompleteWorkOrder(false);
  };

  // Forsvinner nettet mens forhåndskontrollen står åpen, skal rapporten ikke
  // sendes. Vi lukker dialogen og skriver siste endring lokalt, slik at
  // montøren kan fortsette der han slapp når nettet er tilbake.
  useEffect(() => {
    const onOffline = () => {
      setReviewOpen(false);
      setCompleteWorkOrder(false);
      void writeLocalDraft();
    };
    window.addEventListener("offline", onOffline);
    return () => window.removeEventListener("offline", onOffline);
  }, [writeLocalDraft]);

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    setHasInteracted(true);
    // Innsending krever nett. Knappen er deaktivert, men Enter i et felt kan
    // fortsatt utløse submit i noen nettlesere.
    if (!online) {
      event.preventDefault();
      bypassReview.current = false;
      closeReview();
      return;
    }
    // En bekreftet innsending som allerede er sluppet gjennom: la nettleseren
    // sende skjemaet. Flagget forbrukes her, så en gjentatt submit mens
    // server-handlingen pågår havner i sperren lenger ned i stedet.
    if (bypassReview.current) {
      bypassReview.current = false;
      return;
    }
    event.preventDefault();
    if (submittingRef.current) return;
    dismissSubmitError();
    if (missingUnits || missingAssessment || missingRequired.length > 0 || photosBusy) {
      return;
    }
    const form = formRef.current;
    if (!form) return;
    // Påkrevde felt (tekst, valg, kommentar) valideres med appens egne,
    // oversatte meldinger før forhåndskontrollen åpnes – ikke nettleserens
    // egen melding på nettleserens språk.
    const issues = validateFormControls(form, {
      prefix: validationPrefix,
      t,
    });
    setFormIssues(issues);
    if (issues.length > 0) {
      focusFormIssue(form, issues[0]);
      return;
    }

    const payload = readFormPayload(form);
    const imageFieldIds = new Set(imageFields.map((field) => field.id));
    let photos = 0;
    for (const [key, value] of Object.entries(payload)) {
      // Bare bildefelt teller som foto. Signaturene ligger i egne felt.
      if (!key.startsWith("answer__")) continue;
      const fieldId = key.slice(key.lastIndexOf("__") + 2);
      if (imageFieldIds.has(fieldId)) photos += parseImageUrls(value).length;
    }

    setReviewSummary({
      units: units.length,
      deviations: units.filter((unit) => unit.status === "AVVIK").length,
      photos,
      // En opplåst rapport beholder en eksisterende signatur når feltet står
      // tomt ved innsending. Review må derfor regne den lagrede signaturen som
      // signert, mens en nytegnet signatur kommer fra skjemaet.
      technicianSigned:
        Boolean(payload.technicianSignature) ||
        Boolean(seed?.technicianSignatureUrl),
      customerSigned:
        Boolean(payload.customerSignature) ||
        Boolean(seed?.customerSignatureUrl),
    });
    setReviewOpen(true);
  };

  const confirmSubmit = () => {
    const form = formRef.current;
    setReviewOpen(false);
    if (
      submittingRef.current ||
      !canSubmitReport({
        online,
        missingUnits,
        missingAssessment,
        missingRequired: missingRequired.length > 0,
        photosBusy,
      }) ||
      !form
    ) {
      setCompleteWorkOrder(false);
      return;
    }
    // Samme oversatte validering som i handleSubmit, som en siste kontroll før
    // skjemaet slippes gjennom.
    const issues = validateFormControls(form, { prefix: validationPrefix, t });
    if (issues.length > 0) {
      setFormIssues(issues);
      setCompleteWorkOrder(false);
      focusFormIssue(form, issues[0]);
      return;
    }
    submittingRef.current = true;
    bypassReview.current = true;
    form.requestSubmit();
    // Nullstill avkrysningen etter at skjemaets FormData er hentet ut, så et
    // tidligere valg ikke blir med på en senere innsending.
    window.setTimeout(() => setCompleteWorkOrder(false), 0);
  };

  // Linjekommentaren (tilstandsfelt) holdes i state i tillegg til DOM-en, slik
  // at et remount av feltet eller en kladdegjenoppretting beholder teksten når
  // montøren velger et kommentarpliktig svar igjen. Selve innsendingen styres
  // av om kommentarfeltet er synlig (se `StatusInput`).
  const setLineComment = (unitKey: string, fieldId: string, value: string) => {
    setState((s) => ({
      ...s,
      units: s.units.map((unit) =>
        unit.key === unitKey
          ? {
              ...unit,
              answers: {
                ...unit.answers,
                [lineCommentKey(fieldId)]: value,
              },
            }
          : unit,
      ),
    }));
  };

  // Enhetslisten sendes som JSON, mens svarene sendes som vanlige felt
  // (answer__<enhetsnøkkel>__<feltId>) slik at de blir enkle å lese på serveren.
  const unitsJson = JSON.stringify(
    units.map(({ key, productId, label, serialNumber, location }) => ({
      key,
      productId,
      label,
      serialNumber,
      location,
    })),
  );

  const visibility = reportFormSections(requiresUnits);
  // Hver rad får bare de registrerte enhetene som ikke er valgt i en annen rad.
  const selectableUnitsByKey = new Map(
    units.map((unit) => [
      unit.key,
      selectableCustomerUnits(customerUnits, units, unit.key),
    ]),
  );

  // Stegstripen viser hvor langt montøren er, uten å måtte lese hele skjemaet.
  const checkpointProgress = units.reduce(
    (progress, unit) => {
      for (const field of fields) {
        if (!isFieldVisible(field, unit.answers)) continue;
        progress.total += 1;
        const answered =
          field.type === "IMAGE"
            ? (photoCounts[`${unit.key}:${field.id}`] ??
                parseImageUrls(unit.answers[field.id]).length) > 0
            : hasAnswer(unit.answers[field.id]);
        if (answered) progress.answered += 1;
      }
      return progress;
    },
    { answered: 0, total: 0 },
  );
  const deviationCount = units.filter((unit) => unit.status === "AVVIK").length;
  const firstImageFieldId = imageFields[0]?.id;
  const hasPhotosSection = imageFields.length > 0;
  // Bare første synlige bildefelt i første synlige enhet får ankeret «bilder».
  // Ellers ville flere enheter fått samme DOM-id, og hopplenken ville pekt
  // vilkårlig på første treff.
  const photoAnchorField = fields.find((field) => field.id === firstImageFieldId);
  const photoAnchorUnitKey = photoAnchorField
    ? units.find((unit) => isFieldVisible(photoAnchorField, unit.answers))?.key
    : undefined;
  const draftProgressLabel =
    draftStatus === "saving"
      ? t("orders.reportForm.stepDraftSaving")
      : draftStatus === "error"
        ? t("orders.reportForm.stepDraftError")
        : draftStatus === "offline"
          ? t("orders.reportForm.stepDraftOffline")
          : draftStatus === "locked"
            ? t("orders.reportForm.stepDraftLocked")
            : draftStatus === "saved"
              ? t("orders.reportForm.stepDraftSaved")
              : t("orders.reportForm.stepDraftIdle");
  const draftTimeLabel =
    (draftStatus === "saved" || draftStatus === "offline") && draftSavedAt
      ? draftSavedAt.toLocaleTimeString(locale, {
          hour: "2-digit",
          minute: "2-digit",
        })
      : null;
  const draftIcon =
    draftStatus === "error"
      ? "alert"
      : draftStatus === "locked"
        ? "shield"
        : draftStatus === "saving" || draftStatus === "offline"
          ? "sync"
          : draftStatus === "saved"
            ? "check"
            : "clock";

  // Aktivt steg følger faktisk rulleposisjon. Bildesteget finnes bare når
  // malen har et bildefelt; ellers vises bare sjekkpunkter og signaturer.
  const [activeStep, setActiveStep] = useState<
    "sjekkpunkter" | "bilder" | "signer"
  >("sjekkpunkter");
  useEffect(() => {
    const ids = hasPhotosSection
      ? (["sjekkpunkter", "bilder", "signer"] as const)
      : (["sjekkpunkter", "signer"] as const);
    let frame = 0;

    const update = () => {
      frame = 0;
      // Den faste stegstripen dekker toppen av visningen. Et punkt regnes som
      // aktivt når overskriften har passert denne linjen. Terskelen ligger litt
      // under scroll-margin (160 px), slik at avrunding ikke holder steget igjen.
      const threshold = 200;
      let current: (typeof ids)[number] = "sjekkpunkter";
      for (const id of ids) {
        const section = document.getElementById(id);
        if (section && section.getBoundingClientRect().top <= threshold) {
          current = id;
        }
      }
      setActiveStep(current);
    };

    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(update);
    };

    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [hasPhotosSection]);

  // Stegene nummereres etter hvilke som faktisk finnes: en mal uten bildefelt
  // skal ikke vise et bildesteg som peker på en seksjon som ikke finnes.
  const stepItems = [
    {
      id: "sjekkpunkter" as const,
      href: "#sjekkpunkter",
      label: t("orders.reportForm.stepCheckpoints"),
      icon: "check" as const,
      count: `${checkpointProgress.answered}/${checkpointProgress.total}`,
      countLabel: t("orders.reportForm.stepProgress", {
        answered: checkpointProgress.answered,
        total: checkpointProgress.total,
      }),
    },
    ...(hasPhotosSection
      ? [
          {
            id: "bilder" as const,
            href: photoAnchorUnitKey ? "#bilder" : "#sjekkpunkter",
            label: t("orders.reportForm.stepPhotos"),
            icon: "camera" as const,
            count: photosBusy
              ? `${photoCount}+${pendingPhotos}`
              : `${photoCount}`,
            countLabel: photosBusy
              ? `${t("orders.imageUpload.uploaded", { count: photoCount })} · ${t("orders.imageUpload.uploadingShort")}`
              : t("orders.imageUpload.uploaded", { count: photoCount }),
          },
        ]
      : []),
    {
      id: "signer" as const,
      href: "#signer",
      label: t("orders.reportForm.stepSignatures"),
      icon: "pen" as const,
      count: `${signedCount}/2`,
      countLabel: t("orders.reportForm.stepSignatures"),
    },
  ].map((step, index) => ({ ...step, number: index + 1 }));

  const submitErrorMessages: Record<string, string> = {
    "ugyldig-data": t("orders.reportForm.errorInvalidData"),
    "mangler-enhet": t("orders.reportForm.errorMissingUnit"),
    "mangler-vurdering": t("orders.reportForm.errorMissingAssessment"),
    signatur: t("orders.reportForm.errorSignature"),
    "ugyldig-signaturnavn": t("orders.reportForm.errorInvalidSignerName"),
    locked: t("orders.reportForm.errorLocked"),
    "legal-hold": t("orders.reportForm.errorLegalHold"),
  };
  // Feilen fra en avvist innsending ble vist mens montøren rettet skjemaet;
  // etter første endring eller nytt innsendingsforsøk er den utdatert.
  const submitErrorMessage =
    submitError && !submitErrorDismissed
      ? (submitErrorMessages[submitError] ?? t("orders.reportForm.errorGeneric"))
      : undefined;

  // Samlet beskrivelse av hva som mangler: med enhetsnavn når rapporten har
  // flere enheter, slik at montøren vet hvilken rad som mangler svar.
  const missingRequiredSummary = (() => {
    if (missingRequired.length === 0) return "";
    if (!requiresUnits) {
      return Array.from(new Set(missingRequired.map((entry) => entry.label))).join(
        ", ",
      );
    }
    return units
      .map((unit, index) => {
        const labels = Array.from(
          new Set(
            missingRequired
              .filter((entry) => entry.unitKey === unit.key)
              .map((entry) => entry.label),
          ),
        );
        return labels.length > 0
          ? `${t("orders.reportForm.unitName", { number: index + 1 })}: ${labels.join(", ")}`
          : null;
      })
      .filter((line): line is string => line !== null)
      .join(" · ");
  })();

  // Alle grunner til at innsendingen er sperret – ikke bare den første – så
  // montøren ser hele listen uten flere runder. Også manglende vurdering
  // navngir enhetene, på samme måte som manglende svar.
  const missingAssessmentUnits = requiresUnits
    ? units
        .map((unit, index) =>
          unit.status !== "GODKJENT" && unit.status !== "AVVIK"
            ? {
                unitKey: unit.key,
                label: t("orders.reportForm.unitName", { number: index + 1 }),
              }
            : null,
        )
        .filter(
          (entry): entry is { unitKey: string; label: string } => entry !== null,
        )
    : [];
  const missingAssessmentLabels = missingAssessmentUnits.map(
    (entry) => entry.label,
  );
  const unitNumberByKey = new Map(
    units.map((unit, index) => [unit.key, index + 1]),
  );
  const submitBlockedReasons = [
    missingUnits ? t("orders.reportForm.noUnits") : null,
    missingAssessment
      ? [
          t("orders.reportForm.missingAssessment"),
          ...(missingAssessmentLabels.length > 0
            ? [missingAssessmentLabels.join(", ")]
            : []),
        ].join(" ")
      : null,
    missingRequired.length > 0
      ? t("orders.reportForm.missingRequired", {
          fields: missingRequiredSummary,
        })
      : null,
  ].filter((line): line is string => line !== null);
  const submitBlockedReason =
    submitBlockedReasons.length > 0 ? submitBlockedReasons.join(" ") : null;
  const showSubmitIssues = hasInteracted || formIssues.length > 0;

  const signedLabel = t("orders.reportForm.reviewSigned");
  const notSignedLabel = t("orders.reportForm.reviewNotSigned");
  const reviewDescription = reviewSummary
    ? [
        requiresUnits
          ? t("orders.reportForm.reviewUnits", { count: reviewSummary.units })
          : t("orders.reportForm.reviewWithoutUnits"),
        t("orders.reportForm.reviewDeviations", {
          count: reviewSummary.deviations,
        }),
        t("orders.reportForm.reviewPhotos", { count: reviewSummary.photos }),
        t("orders.reportForm.reviewSignatures", {
          technician: reviewSummary.technicianSigned
            ? signedLabel
            : notSignedLabel,
          customer: reviewSummary.customerSigned ? signedLabel : notSignedLabel,
        }),
        t("orders.reportForm.reviewLockWarning"),
      ].join(" · ")
    : undefined;

  return (
    // Bildefeltene trenger rapportens mal for å kunne gjenopprette bilder som
    // ble tatt uten nett. `FieldInput` får den ikke i dag, så den sendes via
    // context i stedet for å endre felt-API-et.
    <ReportImageScope workOrderId={workOrderId} templateId={templateId}>
    <form
      ref={formRef}
      action={submitReport}
      onChange={handleFormEdit}
      onInput={handleFormEdit}
      onSubmit={handleSubmit}
      className="report-form space-y-5"
    >
      <input type="hidden" name="workOrderId" value={workOrderId} />
      <input type="hidden" name="templateId" value={templateId} />
      <input type="hidden" name="unitsJson" value={unitsJson} />
      <input type="hidden" name="status" value={overallStatus} />
      {showCompleteWorkOrderOption && (
        <input
          type="hidden"
          name="completeWorkOrder"
          value={completeWorkOrder ? "1" : "0"}
        />
      )}
      {returnTo && <input type="hidden" name="returnTo" value={returnTo} />}

      <ErrorBanner message={submitErrorMessage} />

      {/* Skjermlesere får beskjed om fullføring og angre uten at fokus flyttes. */}
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>

      {/* Fast 3-stegsstripe med levende telling, kladdestatus og tid.
          Når siden rulles nedover, skjules selve stegknappene og bare
          fremdrift, avvik og kladd (nederste del) blir stående. */}
      <nav
        aria-label={t("orders.reportForm.stepsLabel")}
        data-compact={compactHeader}
        className={`field-card sticky top-0 z-30 shadow-[0_18px_40px_rgba(0,0,0,0.35)] sm:top-2 ${
          compactHeader ? "p-3" : "p-3 sm:p-4"
        }`}
      >
        {!compactHeader && (
          <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
            {stepItems.map((step) => {
              const active = activeStep === step.id;
              return (
                <a
                  key={step.id}
                  href={step.href}
                  aria-current={active ? "step" : undefined}
                  className={`min-h-14 rounded-xl border p-2.5 transition sm:p-3 ${
                    active
                      ? "border-signal bg-signal text-ink shadow-sm"
                      : "border-[var(--field-line)] bg-field text-paper hover:border-signal/60 hover:bg-surface/[0.08]"
                  }`}
                >
                  <span
                    className={`flex items-center gap-1 text-2xs font-black uppercase tracking-[0.14em] ${
                      active ? "text-ink/60" : "text-paper/55"
                    }`}
                  >
                    <Icon name={step.icon} className="h-3.5 w-3.5 shrink-0" />
                    {t("orders.reportForm.stepNumber", {
                      number: step.number,
                    })}
                  </span>
                  <span className="mt-1 block text-2xs font-black leading-tight sm:text-sm">
                    {step.label}
                  </span>
                  <span
                    title={step.countLabel}
                    aria-label={step.countLabel}
                    className={`mt-1 block text-2xs font-black ${
                      active ? "text-ink/75" : "text-signal"
                    }`}
                  >
                    {step.count}
                  </span>
                </a>
              );
            })}
          </div>
        )}

        <div
          className={`flex flex-wrap items-center justify-between gap-2 ${
            compactHeader
              ? ""
              : "mt-2 border-t border-[var(--field-line)] pt-2"
          }`}
        >
          <div className="min-w-0 flex-1">
            <p
              className="flex flex-wrap items-center gap-x-2 gap-y-1 text-2xs font-bold text-paper/70"
              aria-live="polite"
            >
              <span className="inline-flex items-center gap-1.5">
                <Icon
                  name={draftIcon}
                  className={`h-3.5 w-3.5 ${
                    draftStatus === "error" ? "text-alarm" : "text-signal"
                  }`}
                />
                {draftProgressLabel}
                {draftTimeLabel ? (
                  <span className="font-black text-paper/90">
                    · {draftTimeLabel}
                  </span>
                ) : null}
              </span>
              <span aria-hidden className="text-paper/30">
                ·
              </span>
              <span
                className={`inline-flex items-center gap-1.5 ${
                  deviationCount > 0 ? "text-alarm" : "text-paper/55"
                }`}
              >
                <Icon name="alert" className="h-3.5 w-3.5" />
                {t("orders.reportForm.stepDeviations", {
                  count: deviationCount,
                })}
              </span>
            </p>
            {draftStatus === "locked" && (
              <button
                type="button"
                onClick={() => requestOfflineUnlock()}
                className="mt-1 inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-signal/60 bg-signal/10 px-2.5 py-1 text-xs font-black text-signal transition hover:bg-signal/20"
              >
                <Icon name="shield" className="h-3.5 w-3.5" />
                {t("orders.reportForm.unlockDraft")}
              </button>
            )}
            {checkpointProgress.total > 0 && (
              <div
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={checkpointProgress.total}
                aria-valuenow={checkpointProgress.answered}
                aria-label={t("orders.reportForm.stepProgress", {
                  answered: checkpointProgress.answered,
                  total: checkpointProgress.total,
                })}
                className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface/10"
              >
                <div
                  className="h-full rounded-full bg-signal transition-[width]"
                  style={{
                    width: `${Math.round(
                      (checkpointProgress.answered /
                        checkpointProgress.total) *
                        100,
                    )}%`,
                  }}
                />
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => void saveDraftNow()}
            className="inline-flex min-h-12 shrink-0 items-center gap-1.5 rounded-xl border border-field-line bg-surface/5 px-3 py-1.5 text-xs font-bold text-paper transition hover:border-signal/60 hover:bg-surface/10"
          >
            <Icon name="sync" className="h-3.5 w-3.5" />
            {t("orders.reportForm.saveDraftNow")}
          </button>
        </div>
      </nav>

      {(initialDraft || localDraftRestored) && (
        <div className={PAPER_INFO_BOX}>
          {t("orders.reportForm.draftRestored")}
        </div>
      )}

      {duplicateProductsCleared > 0 && (
        <div
          role="status"
          aria-live="polite"
          className={`${PAPER_WARNING_BOX} flex items-start gap-2`}
        >
          <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            {t("orders.reportForm.duplicateProductsCleared", {
              count: duplicateProductsCleared,
            })}
          </span>
        </div>
      )}

      {isEditing && (
        <div className={`${PAPER_WARNING_BOX} font-medium`}>
          {t("orders.reportForm.editingWarning")}
        </div>
      )}

      {/* SAMLET RESULTAT – bare for maler som bruker enheter. */}
      <div key={formVersion}>
      {visibility.showOverallResult && (
        <div className={`p-4 rounded-2xl border-2 shadow-[0_18px_40px_rgba(0,0,0,0.16)] ${overallStatusClass}`}>
          <p className="text-2xs font-black uppercase tracking-wider opacity-70 mb-1">{t("orders.reportForm.overallResult")}</p>
          <p className="font-black">
            {overallStatusLabel}
          </p>
          <p className="text-2xs opacity-70 mt-1">{t("orders.reportForm.overallHint")}</p>
        </div>
      )}

      {/* ENHETER – eller sjekkpunkter for en rapport uten enheter */}
      <div
        id="sjekkpunkter"
        className="scroll-mt-48 space-y-4 py-2"
      >
        {requiresUnits ? (
          <div className="flex flex-wrap justify-between items-start gap-3">
            <div>
              <h2 className="text-lg font-black text-paper">{t("orders.reportForm.unitsTitle")}</h2>
              <p className="text-2xs text-paper/70">{t("orders.reportForm.unitsHint")}</p>
              {missingUnits && (
                <p className="mt-1 text-xs font-bold text-warning-text">
                  {t("orders.reportForm.noUnits")}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={addUnit}
              className={`${FIELD_PRIMARY_BUTTON} min-h-12 whitespace-nowrap`}
            >
              {t("orders.reportForm.addUnit")}
            </button>
          </div>
        ) : (
          <div>
            <h2 className="text-lg font-black text-paper">{t("orders.reportForm.checkpoints")}</h2>
            <p className="text-2xs text-paper/70">{t("orders.reportForm.reportNoUnitsHint")}</p>
          </div>
        )}

        {units.map((unit, index) => (
          <div
            key={unit.key}
            className={`${FIELD_SHEET_PANEL} space-y-4`}
          >
            {requiresUnits && (
              <>
                {/* Mobil: sveip høyre eller bruk den vanlige knappen. Begge
                    går gjennom samme kontroll og gir samme angre. */}
                <UnitCompletionHeader
                  unitNumber={index + 1}
                  status={unit.status}
                  notice={completionNotices[unit.key]}
                  missingFields={completionTargets[unit.key]}
                  onJumpToField={(fieldId) =>
                    focusCheckpoint(checkpointAnchorId(formId, unit.key, fieldId))
                  }
                  undoAvailable={undoState.undo?.unitKey === unit.key}
                  onComplete={() => completeUnit(unit, index + 1)}
                  onUndo={undoCompletion}
                  onRemove={() => setUnitToRemove(unit.key)}
                />
                <div className="hidden justify-between items-center gap-3 sm:flex">
                  <h3 className="font-black text-ink">{t("orders.reportForm.unitTitle", { number: index + 1 })}</h3>
                  <button
                    type="button"
                    onClick={() => setUnitToRemove(unit.key)}
                    className="inline-flex min-h-12 items-center text-2xs font-bold text-risk bg-risk-surface hover:bg-risk-surface px-3 py-1.5 rounded-lg border border-risk/30 transition whitespace-nowrap"
                  >
                    {t("orders.reportForm.removeUnit")}
                  </button>
                </div>
              </>
            )}

            {/* Enhetsvalg og metadata ligger øverst i hver sjekkliste, slik
                at montøren vet hvilken enhet som kontrolleres før resultatet. */}
            {requiresUnits && (
              <details open className="group rounded-xl border border-line bg-surface/40">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-3 text-sm font-bold text-ink sm:hidden [&::-webkit-details-marker]:hidden">
                  <span className="flex items-center gap-2">
                    <Icon name="wrench" className="h-4 w-4" />
                    {t("orders.reportForm.unitDetails")}
                  </span>
                  <span aria-hidden className="text-muted group-open:hidden">
                    <Icon name="plus" className="h-4 w-4" />
                  </span>
                  <span aria-hidden className="hidden text-muted group-open:inline">
                    <Icon name="close" className="h-4 w-4" />
                  </span>
                </summary>
                <div className="hidden space-y-3 border-t border-line p-3 group-open:block sm:block sm:border-0 sm:p-0">
                  {customerUnits.length > 0 && (
                    <Field
                      id={`${formId}-${unit.key}-product`}
                      label={t("orders.reportForm.fromCustomerEquipment")}
                      hint={t("orders.reportForm.unitUniqueHint")}
                      error={
                        duplicateProductUnitKey === unit.key
                          ? t("orders.reportForm.unitAlreadyUsed")
                          : undefined
                      }
                    >
                      <Select
                        id={`${formId}-${unit.key}-product`}
                        value={unit.productId}
                        onChange={(e) => linkRegisteredUnit(unit.key, e.target.value)}
                        aria-invalid={
                          duplicateProductUnitKey === unit.key || undefined
                        }
                      >
                        <option value="">{t("orders.reportForm.newUnit")}</option>
                        {(selectableUnitsByKey.get(unit.key) ?? []).map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.model}
                            {u.serialNumber ? ` (SN: ${u.serialNumber})` : ""}
                            {u.location ? ` – ${u.location}` : ""}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <Field
                      id={`${formId}-${unit.key}-label`}
                      label={t("orders.reportForm.labelField")}
                      required
                    >
                      <Input
                        id={`${formId}-${unit.key}-label`}
                        type="text"
                        required
                        value={unit.label}
                        onChange={(e) => patchUnit(unit.key, { label: e.target.value })}
                        onInvalid={(e) => {
                          // Åpne enhetsdetaljene når et påkrevd felt skjuler seg
                          // bak den sammenklappede seksjonen på mobil.
                          const details =
                            e.currentTarget.closest<HTMLDetailsElement>("details");
                          if (details) details.open = true;
                        }}
                        placeholder={t("orders.reportForm.labelPlaceholder")}
                      />
                    </Field>
                    <Field
                      id={`${formId}-${unit.key}-serial`}
                      label={t("orders.reportForm.serialNumber")}
                    >
                      <Input
                        id={`${formId}-${unit.key}-serial`}
                        type="text"
                        value={unit.serialNumber}
                        onChange={(e) => patchUnit(unit.key, { serialNumber: e.target.value })}
                        placeholder={t("orders.reportForm.serialNumberPlaceholder")}
                      />
                    </Field>
                    <Field
                      id={`${formId}-${unit.key}-location`}
                      label={t("orders.reportForm.location")}
                    >
                      <Input
                        id={`${formId}-${unit.key}-location`}
                        type="text"
                        value={unit.location}
                        onChange={(e) => patchUnit(unit.key, { location: e.target.value })}
                        placeholder={t("orders.reportForm.locationPlaceholder")}
                      />
                    </Field>
                  </div>

                  {unit.productId ? (
                    <p className="text-2xs font-bold text-success-text">{t("orders.reportForm.linkedUnit")}</p>
                  ) : (
                    unit.label.trim() !== "" && (
                      <p className="text-2xs font-bold text-success-text">{t("orders.reportForm.newUnitSaved")}</p>
                    )
                  )}
                </div>
              </details>
            )}

            {/* RESULTAT – enhetsstatus finnes bare når malen bruker enheter. */}
            {visibility.showUnitResult && (
              <fieldset
                id={`${formId}-${unit.key}-result`}
                className="scroll-mt-48"
              >
                <legend className={PAPER_FIELD_LABEL}>{t("orders.reportForm.unitResult")}</legend>
                {unit.status === REPORT_STATUS_UNASSESSED && (
                  <p className="mb-3 text-xs font-bold text-warning-text">
                    {t("orders.reportForm.unassessed")}
                  </p>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label
                    className={`flex items-center gap-3 p-4 border-2 rounded-xl cursor-pointer transition ${
                      unit.status === "GODKJENT"
                        ? "border-success-text bg-success-surface"
                        : "border-line bg-surface hover:bg-success-surface"
                    }`}
                  >
                    <input
                      type="radio"
                      name={`status__${unit.key}`}
                      value="GODKJENT"
                      checked={unit.status === "GODKJENT"}
                      onChange={() => changeUnitStatus(unit.key, "GODKJENT")}
                      className="w-5 h-5 accent-[var(--success-text)]"
                    />
                    <span className="font-bold text-ink">{t("orders.reportForm.approved")}</span>
                  </label>

                  <label
                    className={`flex items-center gap-3 p-4 border-2 rounded-xl cursor-pointer transition ${
                      unit.status === "AVVIK"
                        ? "border-alarm bg-risk-surface"
                        : "border-line bg-surface hover:bg-risk-surface"
                    }`}
                  >
                    <input
                      type="radio"
                      name={`status__${unit.key}`}
                      value="AVVIK"
                      checked={unit.status === "AVVIK"}
                      onChange={() => changeUnitStatus(unit.key, "AVVIK")}
                      className="w-5 h-5 accent-[var(--alarm)]"
                    />
                    <span className="font-bold text-ink">{t("orders.reportForm.deviation")}</span>
                  </label>
                </div>
              </fieldset>
            )}

            {/* Hurtigknapp: ett trykk fyller alle tomme tilstandsfelt i denne
                enheten med OK. Vises bare når enheten har minst to slike felt,
                og rører aldri et felt som alt er besvart. Etter trykket blir
                knappen til «Angre», som legger tilbake de gamle verdiene. */}
            {(() => {
              const okCapable = fields.filter(
                (field) =>
                  isFieldVisible(field, unit.answers) &&
                  okChoiceValue(field) !== null,
              );
              if (okCapable.length < 2) return null;
              const targets = collectAllOkTargets(fields, unit.answers);
              const undoEntry = allOkUndo[unit.key];
              if (targets.length === 0 && !undoEntry) return null;

              return (
                <div className="flex flex-wrap items-center gap-2 rounded-xl border-2 border-signal/40 bg-signal/5 px-3 py-2">
                  {targets.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setAllFieldsOk(unit.key)}
                      className="inline-flex min-h-12 items-center gap-1.5 rounded-xl border-2 border-signal/60 bg-signal/10 px-3 py-2 text-sm font-black text-ink transition hover:bg-signal/20"
                    >
                      <Icon name="check" className="h-4 w-4 shrink-0" />
                      {t("orders.reportForm.allOk")}
                    </button>
                  )}
                  {undoEntry && (
                    <button
                      type="button"
                      onClick={() => undoAllFieldsOk(unit.key)}
                      className="inline-flex min-h-12 items-center gap-1.5 rounded-xl border-2 border-line bg-surface px-3 py-2 text-sm font-bold text-ink transition hover:border-signal/60"
                    >
                      {t("orders.reportForm.allOkUndo")}
                    </button>
                  )}
                  {/* Kvittering som også leses opp: regionen finnes hele
                      tiden, så meldingen annonseres når den dukker opp. */}
                  <p
                    role="status"
                    aria-live="polite"
                    className="text-2xs font-bold text-ink/70"
                  >
                    {undoEntry
                      ? t("orders.reportForm.allOkDone", {
                          count: undoEntry.count,
                        })
                      : ""}
                  </p>
                </div>
              );
            })()}

            {/* SJEKKPUNKTER */}
            {fields.length > 0 && (
              <div className="space-y-4 border-t-2 border-line pt-4">
                {requiresUnits && (
                  <h4 className={PAPER_SECTION_LABEL}>{t("orders.reportForm.checkpoints")}</h4>
                )}
                {fields
                  .filter((field) => isFieldVisible(field, unit.answers))
                  .map((field) => (
                    // Ankeret gjør at et manglende sjekkpunkt kan nås med ett
                    // trykk fra varselet i mobilhodet. `scroll-mt-48` holder
                    // feltet unna den faste stegstripen.
                    <div
                      key={`${field.id}#${
                        fieldRevisions[`${unit.key}:${field.id}`] ?? 0
                      }`}
                      id={checkpointAnchorId(formId, unit.key, field.id)}
                      className="scroll-mt-48"
                    >
                      <FieldInput
                        field={field}
                        name={`answer__${unit.key}__${field.id}`}
                        commentName={`linecomment__${unit.key}__${field.id}`}
                        defaultValue={unit.answers[field.id]}
                        defaultComment={readLineComment(unit.answers, field.id)}
                        onNeedsComment={(needs) =>
                          setFieldNeedsComment(unit.key, field.id, needs)
                        }
                        onValueChange={(value) => {
                          // Et svar som retter opp en manglende verdi gjør den
                          // gamle forklaringen utdatert.
                          clearCompletionNotice(unit.key);
                          patchUnit(unit.key, {
                            answers: { ...unit.answers, [field.id]: value },
                          });
                        }}
                        onCommentChange={(comment) =>
                          setLineComment(unit.key, field.id, comment)
                        }
                        onImageCountChange={(count) => {
                          clearCompletionNotice(unit.key);
                          registerPhotoCount(`${unit.key}:${field.id}`, count);
                        }}
                        onPendingPhotosChange={(count) =>
                          registerPendingPhotoCount(
                            `${unit.key}:${field.id}`,
                            count,
                          )
                        }
                        workOrderId={workOrderId}
                        anchorId={
                          field.type === "IMAGE" &&
                          field.id === firstImageFieldId &&
                          unit.key === photoAnchorUnitKey
                            ? "bilder"
                            : undefined
                        }
                      />
                    </div>
                  ))}
              </div>
            )}

            {(() => {
              if (!visibility.showFollowUpWarning) return null;
              const pending = followUps[unit.key] ?? [];
              if (pending.length === 0) return null;
              return (
                <div className={`${PAPER_WARNING_BOX} space-y-2`}>
                  <p className="flex items-start gap-2">
                    <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      {pending.length === 1
                        ? t("orders.reportForm.followUpOne")
                        : t("orders.reportForm.followUpMany", { count: pending.length })}
                      {unit.status === "GODKJENT" &&
                        t("orders.reportForm.followUpConfirm")}
                    </span>
                  </p>
                  {unit.status === "GODKJENT" && (
                    <button
                      type="button"
                      onClick={() => patchUnit(unit.key, { status: "AVVIK" })}
                      className="signal-button text-xs"
                    >
                      {t("orders.reportForm.setDeviation")}
                    </button>
                  )}
                </div>
              );
            })()}

            {/* KOMMENTAR – per-enhet bare når malen bruker enheter. Generelle
                notater under dekker rapporter uten enheter. */}
            {visibility.showUnitComment && (
              <div>
                <label htmlFor={`${formId}-${unit.key}-comment`} className={PAPER_FIELD_LABEL}>{t("orders.reportForm.unitComment")}</label>
                <MarkdownEditor
                  id={`${formId}-${unit.key}-comment`}
                  name={`comment__${unit.key}`}
                  defaultValue={unit.comment}
                  rows={2}
                  placeholder={t("orders.reportForm.unitCommentPlaceholder")}
                />
              </div>
            )}

          </div>
        ))}
      </div>

      {/* GENERELLE NOTATER */}
      <div className={FIELD_SHEET_PANEL}>
        <label htmlFor={`${formId}-notes`} className="mb-2 block type-eyebrow text-ink">
          {t("orders.reportForm.generalNotes")}
        </label>
        <MarkdownEditor
          id={`${formId}-notes`}
          name="notes"
          rows={4}
          defaultValue={seed?.notes ?? ""}
          placeholder={t("orders.reportForm.generalNotesPlaceholder")}
        />
      </div>

      {/* SIGNATURER */}
      <div
        id="signer"
        className={`${FIELD_SHEET_PANEL} scroll-mt-48 space-y-6`}
      >
        <div>
          <h2 className="text-lg font-black text-ink">{t("orders.reportForm.signatures")}</h2>
          <p className="text-2xs text-muted">
            {t("orders.reportForm.signaturesHint")}
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <SignaturePad
            name="technicianSignature"
            nameFieldName="technicianName"
            defaultName={seed?.technicianName ?? technicianName}
            label={t("orders.reportForm.technicianSignature")}
            helperText={t("orders.reportForm.technicianHelper")}
            existingUrl={seed?.technicianSignatureUrl}
            initialDataUrl={seed?.technicianSignatureUrl ?? undefined}
            onSignedChange={handleTechnicianSigned}
          />
          <SignaturePad
            name="customerSignature"
            nameFieldName="customerName"
            defaultName={
              seed?.customerName?.trim() ? seed.customerName : defaultCustomerName
            }
            label={t("orders.reportForm.customerSignature")}
            helperText={t("orders.reportForm.customerHelper")}
            existingUrl={seed?.customerSignatureUrl}
            initialDataUrl={seed?.customerSignatureUrl ?? undefined}
            onSignedChange={handleCustomerSigned}
          />
        </div>
      </div>
      </div>

      {/* Send-seksjonen ligger i normal dokumentflyt nederst i skjemaet, etter
          signaturfeltene. Den skal ikke være sticky/fixed over feltene;
          snarveiene gjør det likevel raskt å hoppe til det som mangler. */}
      <section
        id="report-submit"
        className="report-submit mt-8 space-y-4 border-t-2 border-field-line pt-6"
      >
        {(formIssues.length > 0 ||
          (showSubmitIssues && submitBlockedReasons.length > 0) ||
          photosBusy ||
          !online) && (
          <div className="report-submit-notices space-y-2">
            {formIssues.length > 0 && (
              <div
                id="report-validation-summary"
                role="alert"
                className="rounded-xl border-2 border-[var(--risk,#f04427)] bg-[var(--risk-surface,#fdf4f2)] px-3 py-2 text-sm text-[var(--risk-text,#b42318)]"
              >
                <p className="font-bold">
                  {t("components.formErrors.summary", {
                    count: formIssues.length,
                  })}
                </p>
                <ul className="mt-1 list-disc space-y-0.5 pl-5">
                  {formIssues.map((issue) => (
                    <li key={issue.fieldId}>
                      <a
                        href={`#${issue.anchorId}`}
                        className="font-bold underline decoration-2 underline-offset-2"
                        onClick={(event) => {
                          event.preventDefault();
                          if (formRef.current) {
                            focusFormIssue(formRef.current, issue);
                          }
                        }}
                      >
                        {issue.message}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {showSubmitIssues && submitBlockedReason && (
              <p
                id="report-submit-reason"
                role="status"
                className={PAPER_WARNING_BOX}
              >
                {submitBlockedReasons.map((line) => (
                  <span key={line} className="block">
                    {line}
                  </span>
                ))}
              </p>
            )}
            {!!photosBusy && (
              <p
                id="report-photos-busy"
                role="status"
                aria-live="polite"
                className="rounded-xl border border-signal/40 bg-signal/10 px-3 py-2 text-sm font-bold text-signal"
              >
                {t("orders.reportForm.photosBusy")}
              </p>
            )}
            {!online && (
              <p
                id="report-offline-notice"
                role="status"
                aria-live="polite"
                className="rounded-xl border border-signal/40 bg-signal/10 px-3 py-2 text-sm font-bold text-signal"
              >
                {t("orders.reportForm.offlineNotice")}
              </p>
            )}
          </div>
        )}
        {showSubmitIssues &&
          (missingRequired.length > 0 ||
            missingAssessmentUnits.length > 0) && (
          <div className="rounded-xl border border-field-line bg-surface/40 p-3">
            <p className="text-xs font-black uppercase tracking-wide text-paper/60">
              {t("orders.reportForm.jumpToMissing")}
            </p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {missingAssessmentUnits.map((entry) => {
                const anchorId = `${formId}-${entry.unitKey}-result`;
                return (
                  <li key={`result-${entry.unitKey}`}>
                    <a
                      href={`#${anchorId}`}
                      onClick={(event) => {
                        event.preventDefault();
                        focusCheckpoint(anchorId);
                      }}
                      className="inline-flex min-h-11 items-center rounded-lg border border-field-line bg-field px-3 py-1.5 text-xs font-bold text-paper transition hover:border-signal/60"
                    >
                      {entry.label}: {t("orders.reportForm.unitResult")}
                    </a>
                  </li>
                );
              })}
              {missingRequired.map((entry) => {
                const anchorId = checkpointAnchorId(
                  formId,
                  entry.unitKey,
                  entry.fieldId,
                );
                const unitNumber = unitNumberByKey.get(entry.unitKey);
                const label = unitNumber
                  ? `${t("orders.reportForm.unitName", {
                      number: unitNumber,
                    })}: ${entry.label}`
                  : entry.label;
                return (
                  <li key={`required-${entry.unitKey}-${entry.fieldId}`}>
                    <a
                      href={`#${anchorId}`}
                      onClick={(event) => {
                        event.preventDefault();
                        focusCheckpoint(anchorId);
                      }}
                      className="inline-flex min-h-11 items-center rounded-lg border border-field-line bg-field px-3 py-1.5 text-xs font-bold text-paper transition hover:border-signal/60"
                    >
                      {label}
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        <div className="report-submit-action">
          <SubmitButton
            isEditing={isEditing}
            disabled={
              missingUnits ||
              missingAssessment ||
              missingRequired.length > 0 ||
              photosBusy
            }
            offline={!online}
            onIdle={handleSubmitIdle}
            descriptionIds={[
              showSubmitIssues && submitBlockedReason
                ? "report-submit-reason"
                : "",
              formIssues.length > 0 ? "report-validation-summary" : "",
              photosBusy ? "report-photos-busy" : "",
            ]}
          />
        </div>
      </section>

      <ConfirmDialog
        open={reviewOpen && online}
        title={t("orders.reportForm.reviewTitle")}
        description={reviewDescription}
        confirmLabel={t("orders.reportForm.reviewConfirm")}
        cancelLabel={t("orders.reportForm.reviewCancel")}
        onCancel={closeReview}
        onConfirm={confirmSubmit}
      >
        {showCompleteWorkOrderOption && (
          <label className="flex items-start gap-3 rounded-xl border-2 border-line bg-surface/50 p-3 text-sm text-ink">
            <input
              type="checkbox"
              checked={completeWorkOrder}
              onChange={(event) => setCompleteWorkOrder(event.target.checked)}
              className="mt-0.5 h-5 w-5 shrink-0 accent-ink"
            />
            <span>
              <span className="block font-bold">
                {t("orders.reportForm.completeWorkOrder")}
              </span>
              <span className="block text-xs text-muted">
                {t("orders.reportForm.completeWorkOrderHint")}
              </span>
            </span>
          </label>
        )}
      </ConfirmDialog>

      <ConfirmDialog
        open={unitToRemove !== null}
        title={t("orders.reportForm.removeUnitTitle")}
        description={t("orders.reportForm.removeUnitConfirm")}
        confirmLabel={t("orders.reportForm.removeUnit")}
        danger
        onCancel={() => setUnitToRemove(null)}
        onConfirm={() => {
          if (unitToRemove) removeUnit(unitToRemove);
          setUnitToRemove(null);
        }}
      />
    </form>
    </ReportImageScope>
  );
}
