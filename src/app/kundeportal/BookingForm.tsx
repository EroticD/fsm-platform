"use client";

import { useActionState, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { formatDateLocalized } from "@/lib/dates";
import ValidatedForm from "@/components/forms/ValidatedForm";
import MarkdownEditor from "@/components/MarkdownEditor";
import Button from "@/components/ui/Button";
import { Field, Input, Select } from "@/components/ui";
import ErrorBanner from "@/components/ErrorBanner";
import { portalLink, successNotice } from "@/components/portal/portalStyles";
import {
  bookWorkOrderAction,
  type BookingActionState,
} from "./booking-actions";

const INITIAL_STATE: BookingActionState = { status: "idle" };
const NEW_SITE = "__new__";

const ERROR_KEYS: Record<string, string> = {
  forbidden: "portal.booking.errors.forbidden",
  missing_fields: "portal.booking.errors.missingFields",
  invalid: "portal.booking.errors.invalid",
  rate_limited: "portal.booking.errors.rateLimited",
  conflict: "portal.booking.errors.conflict",
  deadline_passed: "portal.booking.errors.deadlinePassed",
  error: "portal.booking.errors.generic",
  not_found: "portal.booking.errors.generic",
};

const SERVICE_TYPES = [
  "general",
  "maintenance",
  "repair",
  "inspection",
] as const;

type BookingEquipment = { id: string; label: string };
type BookingSite = { id: string; name: string; address?: string | null };

/**
 * Kundens bestillingsskjema i tre steg: sted → tjeneste → ønsket dato.
 *
 * Kunden velger bare en dato. Ønsket klokkeslett skrives i beskrivelsen, og
 * bestillingen opprettes alltid som en ny, ubekreftet forespørsel. Kontoret
 * eller montøren bekrefter og planlegger den senere.
 */
export default function BookingForm({
  minDate,
  horizonEnd,
  defaultContactName,
  defaultContactPhone,
  equipment,
  sites,
}: {
  minDate: string;
  horizonEnd: string;
  defaultContactName: string;
  defaultContactPhone: string;
  equipment: BookingEquipment[];
  sites: BookingSite[];
}) {
  const t = useTranslations("common");
  const locale = useLocale();
  const [title, setTitle] = useState(() =>
    t("portal.bookingWizard.services.general"),
  );
  const [titleTouched, setTitleTouched] = useState(false);
  const [serviceType, setServiceType] = useState<string>("general");
  const [siteId, setSiteId] = useState(sites[0]?.id ?? NEW_SITE);
  const [newSiteName, setNewSiteName] = useState("");
  const [newSiteAddress, setNewSiteAddress] = useState("");
  const [newSitePostalCode, setNewSitePostalCode] = useState("");
  const [newSiteCity, setNewSiteCity] = useState("");
  const [equipmentId, setEquipmentId] = useState("");
  const [contactName, setContactName] = useState(defaultContactName);
  const [contactPhone, setContactPhone] = useState(defaultContactPhone);
  const [requestedDate, setRequestedDate] = useState("");
  const [formVersion, setFormVersion] = useState(0);

  const [state, formAction, pending] = useActionState(
    async (previous: BookingActionState, formData: FormData) => {
      const result = await bookWorkOrderAction(previous, formData);
      if (result.status === "success") {
        const form = document.getElementById("booking-form");
        if (form instanceof HTMLFormElement) form.reset();
        setTitle(t("portal.bookingWizard.services.general"));
        setTitleTouched(false);
        setServiceType("general");
        setSiteId(sites[0]?.id ?? NEW_SITE);
        setNewSiteName("");
        setNewSiteAddress("");
        setNewSitePostalCode("");
        setNewSiteCity("");
        setEquipmentId("");
        setContactName(defaultContactName);
        setContactPhone(defaultContactPhone);
        setRequestedDate("");
        setFormVersion((current) => current + 1);
      }
      return result;
    },
    INITIAL_STATE,
  );

  const serviceLabel = (type: string) =>
    t(`portal.bookingWizard.services.${type}`);

  const newSiteSelected = siteId === NEW_SITE;
  const canSubmit =
    !pending &&
    requestedDate.length > 0 &&
    title.trim().length > 0 &&
    contactName.trim().length > 0 &&
    contactPhone.trim().length >= 5 &&
    (!newSiteSelected || newSiteName.trim().length > 0);

  const changeSite = (value: string) => {
    if (value === siteId) return;
    setSiteId(value);
  };

  return (
    <ValidatedForm
      id="booking-form"
      action={formAction}
      className="scroll-mt-24 space-y-5"
    >
      {state.status === "success" && (
        <div role="status" className={`${successNotice} space-y-2`}>
          <p className="type-title-3">
            {state.duplicate
              ? t("portal.booking.successDuplicateTitle")
              : state.bookingStatus === "CONFIRMED"
                ? t("portal.bookingWizard.successConfirmedTitle")
                : t("portal.booking.successTitle")}
          </p>
          <p className="type-ui">
            {t("portal.booking.reference", { reference: state.reference })}
          </p>
          <div className="text-sm">
            <p className="font-bold">
              {state.bookingStatus === "CONFIRMED"
                ? t("portal.bookingWizard.successConfirmedBody", {
                    technician:
                      state.technicianName ||
                      t("portal.availability.unknownName"),
                  })
                : t("portal.booking.nextTitle")}
            </p>
            {state.bookingStatus !== "CONFIRMED" && (
              <ol className="mt-1 list-decimal space-y-1 pl-5">
                <li>{t("portal.booking.nextStep1")}</li>
                <li>{t("portal.booking.nextStep2")}</li>
                <li>{t("portal.booking.nextStep3")}</li>
              </ol>
            )}
          </div>
          <a href="#bestillinger" className={portalLink}>
            {t("portal.booking.seeRequests")}
          </a>
        </div>
      )}

      {state.status === "error" && (
        <ErrorBanner
          message={t(ERROR_KEYS[state.reason] ?? "portal.booking.errors.generic")}
        />
      )}

      {/* STEG 1: STED */}
      <fieldset className="space-y-3 rounded-2xl border border-line bg-paper p-4">
        <legend className="type-ui px-1 text-ink">
          {t("portal.bookingWizard.siteStep")}
        </legend>
        <Field id="booking-site" label={t("portal.bookingWizard.siteLabel")}>
          <Select
            id="booking-site"
            value={siteId}
            onChange={(event) => changeSite(event.target.value)}
          >
            {sites.map((site) => (
              <option key={site.id} value={site.id}>
                {site.name}
                {site.address ? ` — ${site.address}` : ""}
              </option>
            ))}
            <option value={NEW_SITE}>{t("portal.bookingWizard.newSiteOption")}</option>
          </Select>
        </Field>

        {newSiteSelected && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field
              id="booking-new-site-name"
              label={t("portal.bookingWizard.newSiteName")}
              required
              className="sm:col-span-2"
            >
              <Input
                id="booking-new-site-name"
                type="text"
                name="newSiteName"
                required
                maxLength={200}
                value={newSiteName}
                onChange={(event) => setNewSiteName(event.target.value)}
              />
            </Field>
            <Field
              id="booking-new-site-address"
              label={t("portal.bookingWizard.newSiteAddress")}
              className="sm:col-span-2"
            >
              <Input
                id="booking-new-site-address"
                type="text"
                name="newSiteAddress"
                maxLength={500}
                value={newSiteAddress}
                onChange={(event) => setNewSiteAddress(event.target.value)}
              />
            </Field>
            <Field
              id="booking-new-site-postal"
              label={t("portal.bookingWizard.newSitePostalCode")}
            >
              <Input
                id="booking-new-site-postal"
                type="text"
                name="newSitePostalCode"
                maxLength={120}
                value={newSitePostalCode}
                onChange={(event) => setNewSitePostalCode(event.target.value)}
              />
            </Field>
            <Field
              id="booking-new-site-city"
              label={t("portal.bookingWizard.newSiteCity")}
            >
              <Input
                id="booking-new-site-city"
                type="text"
                name="newSiteCity"
                maxLength={120}
                value={newSiteCity}
                onChange={(event) => setNewSiteCity(event.target.value)}
              />
            </Field>
          </div>
        )}
        <input
          type="hidden"
          name="siteId"
          value={newSiteSelected ? "" : siteId}
        />
      </fieldset>

      {/* STEG 2: TJENESTE */}
      <fieldset className="space-y-3 rounded-2xl border border-line bg-paper p-4">
        <legend className="type-ui px-1 text-ink">
          {t("portal.bookingWizard.serviceStep")}
        </legend>
        <Field
          id="booking-service"
          label={t("portal.bookingWizard.serviceLabel")}
        >
          <Select
            id="booking-service"
            name="serviceType"
            value={serviceType}
            onChange={(event) => {
              const next = event.target.value;
              setServiceType(next);
              if (!titleTouched) setTitle(serviceLabel(next));
            }}
          >
            {SERVICE_TYPES.map((type) => (
              <option key={type} value={type}>
                {serviceLabel(type)}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          id="booking-title"
          label={t("portal.booking.titleLabel")}
          required
        >
          <Input
            id="booking-title"
            type="text"
            name="title"
            required
            maxLength={200}
            value={title}
            onChange={(event) => {
              setTitleTouched(true);
              setTitle(event.target.value);
            }}
            placeholder={t("portal.booking.titlePlaceholder")}
          />
        </Field>
        <Field
          id="booking-description"
          label={t("portal.booking.descriptionLabel")}
        >
          <MarkdownEditor
            key={formVersion}
            id="booking-description"
            name="description"
            rows={2}
            placeholder={t("portal.booking.descriptionPlaceholder")}
          />
        </Field>
        <Field
          id="booking-equipment"
          label={t("portal.booking.equipmentLabel")}
        >
          <Select
            id="booking-equipment"
            name="equipmentId"
            value={equipmentId}
            onChange={(event) => setEquipmentId(event.target.value)}
          >
            <option value="">{t("portal.booking.equipmentNone")}</option>
            {equipment.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </Select>
        </Field>
      </fieldset>

      {/* STEG 3: ØNSKET DATO */}
      <fieldset className="space-y-3 rounded-2xl border border-line bg-paper p-4">
        <legend className="type-ui px-1 text-ink">
          {t("portal.bookingWizard.dateStep")}
        </legend>
        <Field
          id="booking-requested-date"
          label={t("portal.bookingWizard.dateLabel")}
          hint={t("portal.bookingWizard.dateHint", {
            date: formatDateLocalized(minDate, locale),
            horizon: formatDateLocalized(horizonEnd, locale),
          })}
          required
        >
          <Input
            id="booking-requested-date"
            type="date"
            name="requestedDate"
            required
            min={minDate}
            max={horizonEnd}
            value={requestedDate}
            onChange={(event) => setRequestedDate(event.target.value)}
          />
        </Field>
        <p className="rounded-lg border border-line bg-surface px-3 py-2 text-xs font-bold leading-5 text-ink">
          {t("portal.bookingWizard.timeInDescription")}
        </p>
      </fieldset>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field
          id="booking-contact-name"
          label={t("portal.booking.contactNameLabel")}
          required
        >
          <Input
            id="booking-contact-name"
            type="text"
            name="contactName"
            required
            maxLength={120}
            value={contactName}
            onChange={(event) => setContactName(event.target.value)}
            placeholder={t("portal.booking.contactNamePlaceholder")}
          />
        </Field>
        <Field
          id="booking-contact-phone"
          label={t("portal.booking.contactPhoneLabel")}
          required
        >
          <Input
            id="booking-contact-phone"
            type="tel"
            name="contactPhone"
            required
            maxLength={40}
            value={contactPhone}
            onChange={(event) => setContactPhone(event.target.value)}
            placeholder={t("portal.booking.contactPhonePlaceholder")}
          />
        </Field>
      </div>

      <Button
        type="submit"
        disabled={!canSubmit}
        pending={pending}
        className="w-full whitespace-nowrap"
      >
        {pending
          ? t("portal.bookingWizard.confirming")
          : t("portal.bookingWizard.confirm")}
      </Button>
    </ValidatedForm>
  );
}
