import { getTranslations } from "next-intl/server";
import Icon from "@/components/icons";
import ValidatedForm from "@/components/forms/ValidatedForm";
import ErrorBanner from "@/components/ErrorBanner";
import SubmitButton from "@/components/SubmitButton";
import Card from "@/components/ui/Card";
import Field from "@/components/ui/Field";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import { buttonClassName } from "@/components/ui/Button";
import type { MapLayer, MapProvider, MapSettingsView } from "@/server/map-settings";

/**
 * Globale kartinnstillinger. API-nøkkelen sendes aldri tilbake til nettleseren
 * etter lagring; feltet er tomt og viser bare om en nøkkel allerede finnes.
 */
export default async function MapSettingsTab({
  settings,
  error,
  saved,
  action,
}: {
  settings: MapSettingsView;
  error?: string;
  saved?: boolean;
  action: (formData: FormData) => void | Promise<void>;
}) {
  const t = await getTranslations("common");
  const providers: Array<{ value: MapProvider; label: string }> = [
    { value: "osm", label: t("settings.map.providers.osm") },
    { value: "maptiler", label: t("settings.map.providers.maptiler") },
    { value: "mapbox", label: t("settings.map.providers.mapbox") },
  ];
  const layers: Array<{ value: MapLayer; label: string }> = [
    { value: "osm", label: t("settings.map.layers.osm") },
    { value: "topo", label: t("settings.map.layers.topo") },
    { value: "light", label: t("settings.map.layers.light") },
    { value: "satellite", label: t("settings.map.layers.satellite") },
  ];

  return (
    <Card as="section" className="p-5 sm:p-6">
      <div className="mb-4 flex items-center gap-2 border-b border-[var(--line,#dedcd1)] pb-3">
        <Icon name="map" className="h-4 w-4 shrink-0 text-[var(--ink,#101310)]" />
        <h2 className="type-title-3 text-[var(--ink,#101310)]">
          {t("settings.map.title")}
        </h2>
      </div>
      <p className="type-body text-[var(--muted,#62685f)]">
        {t("settings.map.description")}
      </p>

      {saved && (
        <p role="status" className="type-ui mt-4 flex items-center gap-2 rounded-xl border border-[var(--line,#dedcd1)] border-l-4 border-l-[var(--signal,#d8ff3e)] bg-[var(--paper,#f2efe6)] px-4 py-3 text-[var(--ink,#101310)]">
          <Icon name="check" className="h-4 w-4 shrink-0" />
          {t("settings.map.saved")}
        </p>
      )}
      {error && (
        <ErrorBanner
          className="mt-4"
          message={
            error === "map-key"
              ? t("settings.map.missingKey")
              : t("settings.map.invalid")
          }
        />
      )}

      <ValidatedForm action={action} className="mt-6 max-w-2xl space-y-5">
        <Field label={t("settings.map.provider")}>
          <Select name="provider" defaultValue={settings.provider}>
            {providers.map((provider) => (
              <option key={provider.value} value={provider.value}>
                {provider.label}
              </option>
            ))}
          </Select>
        </Field>

        <Field
          id="map-api-key"
          label={t("settings.map.apiKey")}
          hint={t("settings.map.keyHint")}
        >
          <Input
            id="map-api-key"
            name="apiKey"
            type="password"
            autoComplete="off"
            placeholder={
              settings.hasApiKey
                ? t("settings.map.keyStored")
                : t("settings.map.keyPlaceholder")
            }
          />
        </Field>
        {settings.hasApiKey && (
          <label className="flex min-h-11 items-center gap-2 text-xs font-bold text-[var(--ink,#101310)]">
            <input
              type="checkbox"
              name="clearApiKey"
              className="h-4 w-4 accent-[var(--ink,#101310)]"
            />
            {t("settings.map.clearKey")}
          </label>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={t("settings.map.defaultLayer")}>
            <Select name="defaultLayer" defaultValue={settings.defaultLayer}>
              {layers.map((layer) => (
                <option key={layer.value} value={layer.value}>
                  {layer.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("settings.map.defaultZoom")}>
            <Input
              name="defaultZoom"
              type="number"
              min={2}
              max={19}
              defaultValue={settings.defaultZoom}
            />
          </Field>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label={t("settings.map.centerLat")}>
            <Input
              name="centerLat"
              type="number"
              step="any"
              min={-90}
              max={90}
              defaultValue={settings.centerLat ?? ""}
            />
          </Field>
          <Field label={t("settings.map.centerLng")}>
            <Input
              name="centerLng"
              type="number"
              step="any"
              min={-180}
              max={180}
              defaultValue={settings.centerLng ?? ""}
            />
          </Field>
        </div>
        <p className="type-meta -mt-3 text-[var(--muted,#62685f)]">
          {t("settings.map.centerHint")}
        </p>

        <label className="flex min-h-11 items-center gap-3 text-sm font-bold text-[var(--ink,#101310)]">
          <input
            type="checkbox"
            name="scrollWheelZoom"
            defaultChecked={settings.scrollWheelZoom}
            className="h-5 w-5 accent-[var(--ink,#101310)]"
          />
          {t("settings.map.scrollWheel")}
        </label>

        <SubmitButton
          pendingLabel={t("settings.map.save")}
          className={buttonClassName({ variant: "primary" })}
        >
          {t("settings.map.save")}
        </SubmitButton>
      </ValidatedForm>
    </Card>
  );
}
