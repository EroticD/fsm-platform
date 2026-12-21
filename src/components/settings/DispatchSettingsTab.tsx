import { getTranslations } from "next-intl/server";
import Icon from "@/components/icons";
import ConfirmSubmitForm from "@/components/ConfirmSubmitForm";
import ValidatedForm from "@/components/forms/ValidatedForm";
import ErrorBanner from "@/components/ErrorBanner";
import SubmitButton from "@/components/SubmitButton";
import Card from "@/components/ui/Card";
import Field from "@/components/ui/Field";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import { buttonClassName } from "@/components/ui/Button";
import type {
  DispatchPolicyView,
  TerritoryView,
} from "@/server/dispatch";

type Department = { id: string; name: string; isDefault: boolean };

type Props = {
  policies: DispatchPolicyView[];
  territories: TerritoryView[];
  departments: Department[];
  departmentId: string;
  error?: string;
  ok?: string;
  savePolicy: (formData: FormData) => Promise<void>;
  saveTerritory: (formData: FormData) => Promise<void>;
  deleteTerritory: (formData: FormData) => Promise<void>;
};

const WEIGHTS = [
  "skills",
  "distance",
  "travel",
  "free",
  "sla",
  "load",
] as const;

function weightField(key: (typeof WEIGHTS)[number]) {
  return `weight${key.charAt(0).toUpperCase()}${key.slice(1)}`;
}

function activeBadge(active: boolean, t: (key: string) => string) {
  return (
    <span
      className={`rounded-full border px-2 py-0.5 text-2xs font-bold ${
        active
          ? "border-[var(--line,#dedcd1)] bg-[var(--success-surface,#eef7d6)] text-[var(--success-text,#283509)]"
          : "border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] text-[var(--muted,#62685f)]"
      }`}
    >
      {active
        ? t("settings.dispatch.active")
        : t("settings.dispatch.inactive")}
    </span>
  );
}

export default async function DispatchSettingsTab({
  policies,
  territories,
  departments,
  departmentId,
  error,
  ok,
  savePolicy,
  saveTerritory,
  deleteTerritory,
}: Props) {
  const t = await getTranslations("common");
  const departmentName = (id: string) =>
    departments.find((department) => department.id === id)?.name ?? id;
  const departmentOptions = departments.map((department) => (
    <option key={department.id} value={department.id}>
      {department.name}
    </option>
  ));

  const policyForm = (
    policy: DispatchPolicyView | null,
    onSave: (formData: FormData) => Promise<void>,
    heading: string,
    submitLabel: string,
  ) => (
    <ValidatedForm action={onSave} className="space-y-4">
      <input type="hidden" name="id" value={policy?.id ?? ""} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label={t("settings.dispatch.department")}>
          <Select
            name="departmentId"
            defaultValue={policy?.departmentId ?? departmentId}
            required
          >
            {departmentOptions}
          </Select>
        </Field>
        <Field label={t("settings.dispatch.mode")}>
          <Select name="mode" defaultValue={policy?.mode ?? "SKILLS"}>
            <option value="SKILLS">{t("settings.dispatch.modes.skills")}</option>
            <option value="DISTANCE">{t("settings.dispatch.modes.distance")}</option>
            <option value="EARLIEST">{t("settings.dispatch.modes.earliest")}</option>
            <option value="CUSTOM">{t("settings.dispatch.modes.custom")}</option>
          </Select>
        </Field>
      </div>

      <fieldset>
        <legend className="type-eyebrow mb-1 text-[var(--ink,#101310)]">
          {t("settings.dispatch.weights")}
        </legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {WEIGHTS.map((key) => (
            <Field
              key={key}
              label={t(`settings.dispatch.weightLabels.${key}`)}
            >
              <Input
                type="number"
                name={weightField(key)}
                min={0}
                max={100}
                step={1}
                defaultValue={policy?.weights[key] ?? 10}
              />
            </Field>
          ))}
        </div>
      </fieldset>

      <label className="flex min-h-11 items-center gap-2 text-sm font-bold text-[var(--ink,#101310)]">
        <input
          type="checkbox"
          name="isActive"
          defaultChecked={policy?.isActive ?? true}
          className="h-5 w-5 rounded border-[var(--line,#dedcd1)]"
        />
        {t("settings.dispatch.active")}
      </label>

      <SubmitButton
        pendingLabel={submitLabel}
        className={buttonClassName({ variant: "primary" })}
        aria-label={heading}
      >
        <Icon name="check" className="h-4 w-4" />
        {submitLabel}
      </SubmitButton>
    </ValidatedForm>
  );

  return (
    <div className="space-y-5">
      {error ? <ErrorBanner message={t("settings.dispatch.error")} /> : null}
      {ok ? (
        <p
          role="status"
          className="type-ui rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--success-surface,#eef7d6)] p-3 text-[var(--success-text,#283509)]"
        >
          {t("settings.dispatch.saved")}
        </p>
      ) : null}

      <Card as="section" className="space-y-4 p-4 sm:p-5">
        <div>
          <h2
            id="dispatch-policy-title"
            className="type-title-3 flex items-center gap-2 text-[var(--ink,#101310)]"
          >
            <Icon name="route" className="h-4 w-4" />
            {t("settings.dispatch.policyTitle")}
          </h2>
          <p className="type-meta mt-1 text-[var(--muted,#62685f)]">
            {t("settings.dispatch.policyHint")}
          </p>
        </div>

        {policies.length > 0 ? (
          <ul className="space-y-2">
            {policies.map((policy) => (
              <li key={policy.id}>
                <details className="rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] p-3">
                  <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center justify-between gap-2 [&::-webkit-details-marker]:hidden">
                    <span className="min-w-0">
                      <span className="type-ui block text-[var(--ink,#101310)]">
                        {departmentName(policy.departmentId)} ·{" "}
                        {t(`settings.dispatch.modes.${policy.mode.toLowerCase()}`)}
                      </span>
                      <span className="type-meta mt-0.5 block text-[var(--muted,#62685f)]">
                        {t("settings.dispatch.editPolicy")}
                      </span>
                    </span>
                    {activeBadge(policy.isActive, t)}
                  </summary>
                  <div className="mt-3 border-t border-[var(--line,#dedcd1)] pt-3">
                    {policyForm(
                      policy,
                      savePolicy,
                      `${departmentName(policy.departmentId)} ${policy.mode}`,
                      t("settings.dispatch.savePolicy"),
                    )}
                  </div>
                </details>
              </li>
            ))}
          </ul>
        ) : (
          <p className="type-meta italic text-[var(--muted,#62685f)]">
            {t("settings.dispatch.noPolicies")}
          </p>
        )}

        <details className="border-t border-[var(--line,#dedcd1)] pt-4">
          <summary className="type-ui min-h-11 cursor-pointer list-none text-[var(--ink,#101310)] [&::-webkit-details-marker]:hidden">
            {t("settings.dispatch.newPolicy")}
          </summary>
          <div className="mt-3">
            {policyForm(
              null,
              savePolicy,
              t("settings.dispatch.newPolicy"),
              t("settings.dispatch.createPolicy"),
            )}
          </div>
        </details>
      </Card>

      <Card as="section" className="space-y-4 p-4 sm:p-5">
        <div>
          <h2
            id="dispatch-territories-title"
            className="type-title-3 flex items-center gap-2 text-[var(--ink,#101310)]"
          >
            <Icon name="pin" className="h-4 w-4" />
            {t("settings.dispatch.territoryTitle")}
          </h2>
          <p className="type-meta mt-1 text-[var(--muted,#62685f)]">
            {t("settings.dispatch.territoryHint")}
          </p>
        </div>

        {territories.length > 0 ? (
          <ul className="space-y-2">
            {territories.map((territory) => (
              <li key={territory.id}>
                <details className="rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] p-3">
                  <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-start justify-between gap-2 [&::-webkit-details-marker]:hidden">
                    <span className="min-w-0">
                      <span className="type-ui block text-[var(--ink,#101310)]">
                        {territory.name}
                      </span>
                      <span className="type-meta mt-0.5 block text-[var(--muted,#62685f)]">
                        {t("settings.dispatch.territorySummary", {
                          postal: territory.postalPrefixes.join(", ") || "–",
                          municipalities:
                            territory.municipalityCodes.join(", ") || "–",
                          radius: territory.radiusKm ?? "–",
                        })}
                      </span>
                    </span>
                    {activeBadge(territory.isActive, t)}
                  </summary>
                  <ValidatedForm
                    action={saveTerritory}
                    className="mt-3 space-y-3 border-t border-[var(--line,#dedcd1)] pt-3"
                  >
                    <input type="hidden" name="id" value={territory.id} />
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <Field label={t("settings.dispatch.department")}>
                        <Select
                          name="departmentId"
                          defaultValue={territory.departmentId}
                          required
                        >
                          {departmentOptions}
                        </Select>
                      </Field>
                      <Field label={t("settings.dispatch.territoryName")} required>
                        <Input
                          name="name"
                          required
                          maxLength={120}
                          defaultValue={territory.name}
                        />
                      </Field>
                      <Field label={t("settings.dispatch.postalPrefixes")}>
                        <Input
                          name="postalPrefixes"
                          defaultValue={territory.postalPrefixes.join(", ")}
                          placeholder={t("settings.dispatch.postalPrefixesPlaceholder")}
                        />
                      </Field>
                      <Field label={t("settings.dispatch.municipalityCodes")}>
                        <Input
                          name="municipalityCodes"
                          defaultValue={territory.municipalityCodes.join(", ")}
                          placeholder={t("settings.dispatch.municipalityCodesPlaceholder")}
                        />
                      </Field>
                      <Field label={t("settings.dispatch.radiusKm")}>
                        <Input
                          type="number"
                          name="radiusKm"
                          min={0}
                          max={500}
                          step={1}
                          defaultValue={territory.radiusKm ?? ""}
                        />
                      </Field>
                      <Field label={t("settings.dispatch.center")}>
                        <div className="grid grid-cols-2 gap-2">
                          <Input
                            type="number"
                            name="centerLat"
                            min={-90}
                            max={90}
                            step="0.000001"
                            defaultValue={territory.centerLat ?? ""}
                            placeholder={t("settings.dispatch.latitude")}
                          />
                          <Input
                            type="number"
                            name="centerLng"
                            min={-180}
                            max={180}
                            step="0.000001"
                            defaultValue={territory.centerLng ?? ""}
                            placeholder={t("settings.dispatch.longitude")}
                          />
                        </div>
                      </Field>
                    </div>
                    <label className="flex min-h-11 items-center gap-2 text-sm font-bold text-[var(--ink,#101310)]">
                      <input
                        type="checkbox"
                        name="isActive"
                        defaultChecked={territory.isActive}
                        className="h-5 w-5 rounded border-[var(--line,#dedcd1)]"
                      />
                      {t("settings.dispatch.active")}
                    </label>
                    <SubmitButton
                      pendingLabel={t("settings.dispatch.saveTerritoryChanges")}
                      className={buttonClassName({ variant: "secondary" })}
                    >
                      <Icon name="check" className="h-4 w-4" />
                      {t("settings.dispatch.saveTerritoryChanges")}
                    </SubmitButton>
                  </ValidatedForm>
                  <ConfirmSubmitForm
                    action={deleteTerritory}
                    confirmMessage={t("settings.dispatch.deleteTerritoryConfirm")}
                    confirmLabel={t("settings.dispatch.deleteTerritory")}
                    danger
                    className="mt-3 border-t border-[var(--line,#dedcd1)] pt-3"
                  >
                    <input type="hidden" name="id" value={territory.id} />
                    <input
                      type="hidden"
                      name="departmentId"
                      value={territory.departmentId}
                    />
                    <button
                      type="submit"
                      className={buttonClassName({ variant: "danger-outline" })}
                    >
                      {t("settings.dispatch.deleteTerritory")}
                    </button>
                  </ConfirmSubmitForm>
                </details>
              </li>
            ))}
          </ul>
        ) : (
          <p className="type-meta italic text-[var(--muted,#62685f)]">
            {t("settings.dispatch.noTerritories")}
          </p>
        )}

        <details className="border-t border-[var(--line,#dedcd1)] pt-4">
          <summary className="type-ui min-h-11 cursor-pointer list-none text-[var(--ink,#101310)] [&::-webkit-details-marker]:hidden">
            {t("settings.dispatch.newTerritory")}
          </summary>
          <ValidatedForm action={saveTerritory} className="mt-3 space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label={t("settings.dispatch.department")}>
                <Select name="departmentId" defaultValue={departmentId} required>
                  {departmentOptions}
                </Select>
              </Field>
              <Field label={t("settings.dispatch.territoryName")} required>
                <Input name="name" required maxLength={120} />
              </Field>
              <Field label={t("settings.dispatch.postalPrefixes")}>
                <Input
                  name="postalPrefixes"
                  placeholder={t("settings.dispatch.postalPrefixesPlaceholder")}
                />
              </Field>
              <Field label={t("settings.dispatch.municipalityCodes")}>
                <Input
                  name="municipalityCodes"
                  placeholder={t("settings.dispatch.municipalityCodesPlaceholder")}
                />
              </Field>
              <Field label={t("settings.dispatch.radiusKm")}>
                <Input
                  type="number"
                  name="radiusKm"
                  min={0}
                  max={500}
                  step={1}
                />
              </Field>
              <Field label={t("settings.dispatch.center")}>
                <div className="grid grid-cols-2 gap-2">
                  <Input
                    type="number"
                    name="centerLat"
                    min={-90}
                    max={90}
                    step="0.000001"
                    placeholder={t("settings.dispatch.latitude")}
                  />
                  <Input
                    type="number"
                    name="centerLng"
                    min={-180}
                    max={180}
                    step="0.000001"
                    placeholder={t("settings.dispatch.longitude")}
                  />
                </div>
              </Field>
            </div>
            <label className="flex min-h-11 items-center gap-2 text-sm font-bold text-[var(--ink,#101310)]">
              <input
                type="checkbox"
                name="isActive"
                defaultChecked
                className="h-5 w-5 rounded border-[var(--line,#dedcd1)]"
              />
              {t("settings.dispatch.active")}
            </label>
            <SubmitButton
              pendingLabel={t("settings.dispatch.saveTerritory")}
              className={buttonClassName({ variant: "primary" })}
            >
              <Icon name="plus" className="h-4 w-4" />
              {t("settings.dispatch.saveTerritory")}
            </SubmitButton>
          </ValidatedForm>
        </details>
      </Card>
    </div>
  );
}
