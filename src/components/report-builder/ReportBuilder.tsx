"use client";

import { useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import Icon from "@/components/icons";
import Button, { buttonClassName } from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import EmptyState from "@/components/EmptyState";
import ErrorBanner from "@/components/ErrorBanner";
import { brandInset } from "@/components/ui/brandStyles";
import { Field, Input, Select } from "@/components/ui";
import { FIELD_ROLES } from "@/lib/field-rbac";
import { roleLabel } from "@/lib/permissions";
import {
  REPORT_SECTIONS,
  formatReportMetricDisplay,
  type ReportData,
  type ReportSectionId,
} from "@/lib/report-builder";

export type ReportFiltersState = {
  from: string;
  to: string;
  departmentId: string;
  customerId: string;
  technicianId: string;
};

export type ReportDefinitionDto = {
  id: string;
  name: string;
  description: string | null;
  sections: ReportSectionId[];
  filters: {
    from: string;
    to: string;
    departmentId: string | null;
    customerId: string | null;
    technicianId: string | null;
  };
  allowedRoles: string[];
  createdById: string | null;
  createdAt: string;
  updatedAt: string;
};

function filtersToState(filters: {
  from: string;
  to: string;
  departmentId: string | null;
  customerId: string | null;
  technicianId: string | null;
}): ReportFiltersState {
  return {
    from: filters.from,
    to: filters.to,
    departmentId: filters.departmentId ?? "",
    customerId: filters.customerId ?? "",
    technicianId: filters.technicianId ?? "",
  };
}

const SUCCESS_NOTICE =
  "rounded-xl border border-[color-mix(in_srgb,var(--success-text,#283509)_22%,transparent)] bg-[var(--success-surface,#eef7d6)] px-4 py-3 text-sm font-bold text-[var(--success-text,#283509)]";

function errorKeyForStatus(status: number): string {
  if (status === 403) return "forbidden";
  if (status === 404) return "notFound";
  if (status === 409) return "conflict";
  if (status === 413) return "tooLarge";
  if (status === 400 || status === 422) return "invalid";
  return "generic";
}

async function readData<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const error = new Error("request_failed") as Error & { status?: number };
    error.status = response.status;
    throw error;
  }
  const body = (await response.json()) as { data?: T };
  if (body.data === undefined) {
    const error = new Error("missing_data") as Error & { status?: number };
    error.status = response.status;
    throw error;
  }
  return body.data;
}

function statusOf(error: unknown): number {
  if (
    error &&
    typeof error === "object" &&
    "status" in error &&
    typeof (error as { status?: unknown }).status === "number"
  ) {
    return (error as { status: number }).status;
  }
  return 500;
}

export default function ReportBuilder({
  initialReport,
  initialDefinitions,
  currentUserId,
  isAdmin,
}: {
  initialReport: ReportData;
  initialDefinitions: ReportDefinitionDto[];
  currentUserId: string;
  isAdmin: boolean;
}) {
  const t = useTranslations("common");
  const locale = useLocale();

  const [report, setReport] = useState<ReportData>(initialReport);
  const [definitions, setDefinitions] =
    useState<ReportDefinitionDto[]>(initialDefinitions);
  const [sections, setSections] = useState<ReportSectionId[]>(
    initialReport.sections,
  );
  const [filters, setFilters] = useState<ReportFiltersState>(
    filtersToState(initialReport.filters),
  );
  const [name, setName] = useState(initialReport.name ?? "");
  const [description, setDescription] = useState(
    initialReport.description ?? "",
  );
  const [allowedRoles, setAllowedRoles] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [statusKey, setStatusKey] = useState<string | null>(null);

  function toggleSection(section: ReportSectionId) {
    setSections((current) =>
      current.includes(section)
        ? current.filter((entry) => entry !== section)
        : [...current, section],
    );
  }

  function toggleRole(role: string) {
    setAllowedRoles((current) =>
      current.includes(role)
        ? current.filter((entry) => entry !== role)
        : [...current, role],
    );
  }

  async function fetchPreview(next: {
    sections: ReportSectionId[];
    filters: ReportFiltersState;
    name: string;
    description: string;
  }) {
    setPreviewing(true);
    setErrorKey(null);
    setStatusKey(null);
    try {
      const response = await fetch("/api/rapportbygger/forhandsvisning", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sections: next.sections,
          filters: next.filters,
          name: next.name.trim() || null,
          description: next.description.trim() || null,
        }),
      });
      const data = await readData<ReportData>(response);
      setReport(data);
    } catch (error) {
      setErrorKey(errorKeyForStatus(statusOf(error)));
    } finally {
      setPreviewing(false);
    }
  }

  async function refreshDefinitions() {
    try {
      const response = await fetch("/api/rapportbygger");
      const data = await readData<ReportDefinitionDto[]>(response);
      setDefinitions(data);
    } catch (error) {
      setErrorKey(errorKeyForStatus(statusOf(error)));
    }
  }

  async function handlePreview(event: FormEvent) {
    event.preventDefault();
    await fetchPreview({ sections, filters, name, description });
  }

  async function handleSave(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setErrorKey(null);
    setStatusKey(null);
    try {
      const payload = {
        name,
        description: description.trim() || null,
        sections,
        filters,
        allowedRoles,
      };
      const url = editingId
        ? `/api/rapportbygger/${editingId}`
        : "/api/rapportbygger";
      const response = await fetch(url, {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const saved = await readData<ReportDefinitionDto>(response);
      setEditingId(saved.id);
      await refreshDefinitions();
      setStatusKey("saved");
    } catch (error) {
      setErrorKey(errorKeyForStatus(statusOf(error)));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    setDeletingId(id);
    setErrorKey(null);
    setStatusKey(null);
    try {
      const response = await fetch(`/api/rapportbygger/${id}`, {
        method: "DELETE",
      });
      await readData<{ id: string }>(response);
      if (editingId === id) {
        setEditingId(null);
        setAllowedRoles([]);
      }
      await refreshDefinitions();
      setStatusKey("deleted");
    } catch (error) {
      setErrorKey(errorKeyForStatus(statusOf(error)));
    } finally {
      setDeletingId(null);
    }
  }

  async function handleLoad(definition: ReportDefinitionDto) {
    const nextFilters = filtersToState(definition.filters);
    const nextName = definition.name;
    const nextDescription = definition.description ?? "";
    setEditingId(definition.id);
    setSections(definition.sections);
    setFilters(nextFilters);
    setName(nextName);
    setDescription(nextDescription);
    setAllowedRoles(definition.allowedRoles);
    await fetchPreview({
      sections: definition.sections,
      filters: nextFilters,
      name: nextName,
      description: nextDescription,
    });
  }

  function handleReset() {
    setEditingId(null);
    setName("");
    setDescription("");
    setAllowedRoles([]);
    setStatusKey(null);
    setErrorKey(null);
  }

  function exportHref(format: "csv" | "pdf", definitionId?: string): string {
    const params = new URLSearchParams({ format, locale });
    if (definitionId) {
      params.set("id", definitionId);
    } else {
      params.set("sections", sections.join(","));
      params.set("fra", filters.from);
      params.set("til", filters.to);
      if (filters.departmentId) params.set("avdeling", filters.departmentId);
      if (filters.customerId) params.set("kunde", filters.customerId);
      if (filters.technicianId) params.set("tekniker", filters.technicianId);
      if (name.trim()) params.set("navn", name.trim());
    }
    return `/api/rapportbygger/eksport?${params.toString()}`;
  }

  const displayLabels = {
    masked: t("reportBuilder.flags.masked"),
    empty: t("reportBuilder.flags.empty"),
    yes: t("reportBuilder.flags.yes"),
    no: t("reportBuilder.flags.no"),
    hourSuffix: ` ${t("reportBuilder.unitsShort.hour")}`,
    percentSuffix: ` ${t("reportBuilder.unitsShort.percent")}`,
  };

  const dateFormatter = new Intl.DateTimeFormat(
    locale.toLowerCase().startsWith("en") ? "en-GB" : "nb-NO",
    { dateStyle: "medium" },
  );

  return (
    <div className="space-y-4">
      {errorKey ? (
        <ErrorBanner message={t(`reportBuilder.errors.${errorKey}`)} />
      ) : null}
      {statusKey ? (
        <p role="status" className={SUCCESS_NOTICE}>
          {t(`reportBuilder.builder.${statusKey}`)}
        </p>
      ) : null}

      <Card as="section" className="p-4 sm:p-5" aria-labelledby="rb-builder-title">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="rb-builder-title" className="type-title-3 text-ink">
              {t("reportBuilder.builder.title")}
            </h2>
            {editingId ? (
              <p className="type-meta mt-0.5 text-muted">{name}</p>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <a
              href={exportHref("csv")}
              className={buttonClassName({ variant: "secondary", size: "sm" })}
            >
              <Icon name="file" className="h-4 w-4" />
              {t("reportBuilder.builder.exportCsv")}
            </a>
            <a
              href={exportHref("pdf")}
              className={buttonClassName({ variant: "secondary", size: "sm" })}
            >
              <Icon name="file" className="h-4 w-4" />
              {t("reportBuilder.builder.exportPdf")}
            </a>
            {editingId ? (
              <Button variant="ghost" size="sm" onClick={handleReset}>
                {t("reportBuilder.builder.new")}
              </Button>
            ) : null}
          </div>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          <fieldset>
            <legend className="type-eyebrow text-ink">
              {t("reportBuilder.builder.sectionsLegend")}
            </legend>
            <p className="type-meta mt-0.5 text-muted">
              {t("reportBuilder.builder.sectionsHint")}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {REPORT_SECTIONS.map((section) => {
                const active = sections.includes(section);
                return (
                  <label
                    key={section}
                    className={`type-micro inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 transition ${
                      active
                        ? "border-[var(--ink,#101310)] bg-[var(--signal,#d8ff3e)] text-ink"
                        : "border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] text-ink"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={active}
                      onChange={() => toggleSection(section)}
                      className="h-4 w-4 accent-[var(--ink,#101310)]"
                    />
                    {t(`reportBuilder.sections.${section}`)}
                  </label>
                );
              })}
            </div>
          </fieldset>

          <fieldset>
            <legend className="type-eyebrow text-ink">
              {t("reportBuilder.builder.filtersLegend")}
            </legend>
            <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <Field id="rb-from" label={t("reportBuilder.filters.from")} className="min-w-0">
                <Input
                  id="rb-from"
                  type="date"
                  value={filters.from}
                  onChange={(event) =>
                    setFilters({ ...filters, from: event.target.value })
                  }
                />
              </Field>
              <Field id="rb-to" label={t("reportBuilder.filters.to")} className="min-w-0">
                <Input
                  id="rb-to"
                  type="date"
                  value={filters.to}
                  onChange={(event) =>
                    setFilters({ ...filters, to: event.target.value })
                  }
                />
              </Field>
              <Field
                id="rb-department"
                label={t("reportBuilder.filters.department")}
                className="min-w-0"
              >
                <Select
                  id="rb-department"
                  value={filters.departmentId}
                  onChange={(event) =>
                    setFilters({ ...filters, departmentId: event.target.value })
                  }
                >
                  <option value="">
                    {t("reportBuilder.filters.allDepartments")}
                  </option>
                  {report.options.departments.map((department) => (
                    <option key={department.id} value={department.id}>
                      {department.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                id="rb-customer"
                label={t("reportBuilder.filters.customer")}
                className="min-w-0"
              >
                <Select
                  id="rb-customer"
                  value={filters.customerId}
                  onChange={(event) =>
                    setFilters({ ...filters, customerId: event.target.value })
                  }
                >
                  <option value="">{t("reportBuilder.filters.allCustomers")}</option>
                  {report.options.customers.map((customer) => (
                    <option key={customer.id} value={customer.id}>
                      {customer.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                id="rb-technician"
                label={t("reportBuilder.filters.technician")}
                className="min-w-0"
              >
                <Select
                  id="rb-technician"
                  value={filters.technicianId}
                  onChange={(event) =>
                    setFilters({ ...filters, technicianId: event.target.value })
                  }
                >
                  <option value="">
                    {t("reportBuilder.filters.allTechnicians")}
                  </option>
                  {report.options.technicians.map((technician) => (
                    <option key={technician.id} value={technician.id}>
                      {technician.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          </fieldset>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field id="rb-name" label={t("reportBuilder.builder.name")} required>
              <Input
                id="rb-name"
                value={name}
                maxLength={80}
                required
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
            <Field id="rb-description" label={t("reportBuilder.builder.description")}>
              <Input
                id="rb-description"
                value={description}
                maxLength={300}
                placeholder={t("reportBuilder.builder.descriptionPlaceholder")}
                onChange={(event) => setDescription(event.target.value)}
              />
            </Field>
          </div>

          <fieldset>
            <legend className="type-eyebrow text-ink">
              {t("reportBuilder.builder.allowedRolesLegend")}
            </legend>
            <p className="type-meta mt-0.5 text-muted">
              {t("reportBuilder.builder.allowedRolesHint")}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {FIELD_ROLES.map((role) => {
                const active = allowedRoles.includes(role);
                return (
                  <label
                    key={role}
                    className={`type-micro inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 transition ${
                      active
                        ? "border-[var(--ink,#101310)] bg-[var(--paper,#f2efe6)] text-ink"
                        : "border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] text-ink"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={active}
                      onChange={() => toggleRole(role)}
                      className="h-4 w-4 accent-[var(--ink,#101310)]"
                    />
                    {roleLabel(role, t)}
                  </label>
                );
              })}
            </div>
          </fieldset>

          <div className="flex flex-wrap gap-2">
            <Button
              type="submit"
              variant="primary"
              pending={saving}
              disabled={saving || sections.length === 0 || !name.trim()}
            >
              {editingId
                ? t("reportBuilder.builder.update")
                : t("reportBuilder.builder.save")}
            </Button>
            <Button
              type="button"
              variant="secondary"
              pending={previewing}
              disabled={previewing || sections.length === 0}
              onClick={handlePreview}
            >
              <Icon name="sync" className="h-4 w-4" />
              {previewing
                ? t("reportBuilder.builder.previewing")
                : t("reportBuilder.builder.preview")}
            </Button>
            {editingId ? (
              <Button type="button" variant="ghost" onClick={handleReset}>
                {t("reportBuilder.builder.cancelEdit")}
              </Button>
            ) : null}
          </div>
        </form>
      </Card>

      <Card
        as="section"
        className="min-w-0 p-4 sm:p-5"
        aria-labelledby="rb-preview-title"
      >
        <div className="mb-3">
          <h2 id="rb-preview-title" className="type-title-3 text-ink">
            {t("reportBuilder.preview.title")}
          </h2>
          <p className="type-meta mt-0.5 text-muted">
            {report.name || t("reportBuilder.preview.noName")} ·{" "}
            {report.filters.from} – {report.filters.to}
          </p>
        </div>
        {report.redactedFields.length > 0 ? (
          <p className="type-meta mb-3 rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] px-3 py-2 text-ink">
            {t("reportBuilder.preview.maskedNote")}
          </p>
        ) : null}
        {report.sections.length === 0 ? (
          <EmptyState
            variant="plain"
            icon={<Icon name="chart" className="h-5 w-5" />}
            title={t("reportBuilder.preview.empty")}
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {report.sections.map((section) => {
              const metrics = report.metrics.filter(
                (metric) => metric.section === section,
              );
              return (
                <div key={section} className="min-w-0">
                  <h3 className="type-eyebrow mb-1 text-muted">
                    {t(`reportBuilder.sections.${section}`)}
                  </h3>
                  {metrics.length === 0 ? (
                    <p className="type-meta text-muted">
                      {t("reportBuilder.preview.emptySection")}
                    </p>
                  ) : (
                    <table className="office-table w-full">
                      <thead>
                        <tr>
                          <th scope="col">{t("reportBuilder.preview.metric")}</th>
                          <th scope="col" className="text-right">
                            {t("reportBuilder.preview.value")}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {metrics.map((metric) => (
                          <tr key={metric.id}>
                            <td>{t(`reportBuilder.metrics.${metric.id}`)}</td>
                            <td className="text-right font-bold tabular-nums text-ink">
                              {formatReportMetricDisplay(
                                metric,
                                locale,
                                displayLabels,
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Card
        as="section"
        className="min-w-0 p-4 sm:p-5"
        aria-labelledby="rb-saved-title"
      >
        <div className="mb-3">
          <h2 id="rb-saved-title" className="type-title-3 text-ink">
            {t("reportBuilder.saved.title")}
          </h2>
          <p className="type-meta mt-0.5 text-muted">
            {t("reportBuilder.saved.description")}
          </p>
        </div>
        {definitions.length === 0 ? (
          <EmptyState
            variant="plain"
            icon={<Icon name="folder" className="h-5 w-5" />}
            title={t("reportBuilder.saved.empty")}
          />
        ) : (
          <ul className="space-y-3">
            {definitions.map((definition) => {
              const canManage =
                isAdmin || definition.createdById === currentUserId;
              return (
                <li key={definition.id} className={`${brandInset} p-3`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="type-ui text-ink">{definition.name}</p>
                      {definition.description ? (
                        <p className="type-meta mt-0.5 text-muted">
                          {definition.description}
                        </p>
                      ) : null}
                      <p className="type-meta mt-1 text-muted">
                        {definition.allowedRoles.length > 0
                          ? t("reportBuilder.saved.roles", {
                              roles: definition.allowedRoles
                                .map((role) => roleLabel(role, t))
                                .join(", "),
                            })
                          : t("reportBuilder.saved.allRoles")}
                        {" · "}
                        {t("reportBuilder.saved.updated", {
                          date: dateFormatter.format(new Date(definition.updatedAt)),
                        })}
                        {!canManage
                          ? ` · ${t("reportBuilder.saved.ownedByOther")}`
                          : ""}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        variant="secondary"
                        size="sm"
                        pending={previewing}
                        onClick={() => handleLoad(definition)}
                      >
                        {t("reportBuilder.saved.load")}
                      </Button>
                      <a
                        href={exportHref("csv", definition.id)}
                        className={buttonClassName({
                          variant: "secondary",
                          size: "sm",
                        })}
                      >
                        {t("reportBuilder.saved.exportCsv")}
                      </a>
                      <a
                        href={exportHref("pdf", definition.id)}
                        className={buttonClassName({
                          variant: "secondary",
                          size: "sm",
                        })}
                      >
                        {t("reportBuilder.saved.exportPdf")}
                      </a>
                      {canManage ? (
                        <Button
                          variant="danger-outline"
                          size="sm"
                          pending={deletingId === definition.id}
                          disabled={deletingId === definition.id}
                          onClick={() => handleDelete(definition.id)}
                        >
                          <Icon name="trash" className="h-4 w-4" />
                          {deletingId === definition.id
                            ? t("reportBuilder.saved.deleting")
                            : t("reportBuilder.saved.delete")}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
