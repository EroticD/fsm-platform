import Link from "next/link";
import { redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import type { Metadata } from "next";
import { requireModulePage } from "@/lib/module-guards";
import { getCurrentUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import { formatDateTimeLocalized } from "@/lib/dates";
import { formatQuantity } from "@/lib/inventory";
import { listInventory } from "@/server/inventory";
import { listSuppliers } from "@/server/purchasing";
import { listReorderRules } from "@/server/reorder";
import {
  createReorderRuleAction,
  deleteReorderRuleAction,
  runReorderJobAction,
  updateReorderRuleAction,
} from "./actions";
import EmptyState from "@/components/EmptyState";
import ErrorBanner from "@/components/ErrorBanner";
import PageHeader from "@/components/PageHeader";
import PageShell from "@/components/PageShell";
import Card from "@/components/ui/Card";
import { Field, Input, Select } from "@/components/ui";
import { buttonClassName } from "@/components/ui/Button";
import Icon from "@/components/icons";

function param(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("common");
  return { title: t("purchasing.reorder.title") };
}

export default async function ReorderPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireModulePage("inventory");
  const t = await getTranslations("common");
  const locale = await getLocale();
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  if (!hasPermission(user, "equipment.view")) redirect("/");
  const canManage = hasPermission(user, "equipment.manage");

  const resolved = await searchParams;
  const meldt = param(resolved.meldt);
  const feil = param(resolved.feil);
  const evaluated = Number(param(resolved.evaluated) || "0");
  const triggered = Number(param(resolved.triggered) || "0");

  const [rulesResult, inventoryResult, suppliersResult] = await Promise.all([
    listReorderRules(user),
    listInventory(user),
    listSuppliers(user),
  ]);
  if (!rulesResult.ok || !inventoryResult.ok || !suppliersResult.ok) redirect("/");
  const { rules } = rulesResult.data;
  const { items, locations } = inventoryResult.data;
  const { suppliers } = suppliersResult.data;
  const activeSuppliers = suppliers.filter((supplier) => supplier.active);

  return (
    <PageShell>
      <PageHeader
        eyebrow={t("purchasing.reorder.eyebrow")}
        title={t("purchasing.reorder.title")}
        subtitle={t("purchasing.reorder.description")}
        icon={<Icon name="clock" className="h-5 w-5" />}
        actions={
          <Link href="/lager/innkjop" className={buttonClassName({ variant: "secondary", size: "sm" })}>
            <Icon name="arrowRight" className="h-4 w-4 rotate-180" />
            {t("purchasing.common.back")}
          </Link>
        }
      />
      {meldt && (
        <p className="rounded-xl border border-[color-mix(in_srgb,var(--success-text,#283509)_22%,transparent)] bg-[var(--success-surface,#eef7d6)] px-4 py-3 text-sm font-bold text-[var(--success-text,#283509)]">
          {meldt === "run"
            ? t("purchasing.reorder.runSummary", { evaluated, triggered })
            : t("purchasing.common.saved")}
        </p>
      )}
      <ErrorBanner message={feil ? t("purchasing.common.error") : undefined} />

      {canManage && (
        <Card as="section" className="p-4 sm:p-5">
          <h2 className="type-eyebrow text-ink">{t("purchasing.reorder.runTitle")}</h2>
          <p className="mt-1 text-sm text-muted">{t("purchasing.reorder.runDescription")}</p>
          <form action={runReorderJobAction} className="mt-3">
            <input type="hidden" name="returnTo" value="/lager/innkjop/etterfylling" />
            <button className={buttonClassName({ variant: "primary" })} type="submit">
              {t("purchasing.reorder.runButton")}
            </button>
          </form>
        </Card>
      )}

      {canManage && (
        <Card as="section" className="p-4 sm:p-5">
          <h2 className="type-eyebrow text-ink">{t("purchasing.reorder.create.title")}</h2>
          <form action={createReorderRuleAction} className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <input type="hidden" name="returnTo" value="/lager/innkjop/etterfylling" />
            <Field id="rule-item" label={t("purchasing.reorder.create.item")} required>
              <Select id="rule-item" name="itemId" required>
                <option value="">{t("purchasing.reorder.create.chooseItem")}</option>
                {items.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.sku} · {item.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="rule-location" label={t("purchasing.reorder.create.location")}>
              <Select id="rule-location" name="locationId" defaultValue={locations[0]?.id ?? ""}>
                <option value="">{t("purchasing.reorder.create.locationAny")}</option>
                {locations.map((location) => (
                  <option key={location.id} value={location.id}>
                    {location.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="rule-min" label={t("purchasing.reorder.create.minQuantity")} required>
              <Input id="rule-min" name="minQuantity" type="number" step="0.001" min="0" required />
            </Field>
            <Field id="rule-reorder" label={t("purchasing.reorder.create.reorderQuantity")} required>
              <Input id="rule-reorder" name="reorderQuantity" type="number" step="0.001" min="0.001" required />
            </Field>
            <Field id="rule-supplier" label={t("purchasing.reorder.create.supplier")}>
              <Select id="rule-supplier" name="preferredSupplierId">
                <option value="">{t("purchasing.reorder.create.noSupplier")}</option>
                {activeSuppliers.map((supplier) => (
                  <option key={supplier.id} value={supplier.id}>
                    {supplier.name}
                  </option>
                ))}
              </Select>
            </Field>
            <label className="flex min-h-11 items-center gap-2 text-sm font-bold">
              <input type="checkbox" name="isActive" value="true" defaultChecked className="h-5 w-5" />
              {t("purchasing.reorder.create.active")}
            </label>
            <label className="flex min-h-11 items-center gap-2 text-sm font-bold">
              <input type="checkbox" name="autoApprove" value="true" className="h-5 w-5" />
              {t("purchasing.reorder.create.autoApprove")}
            </label>
            <button
              className={`${buttonClassName({ variant: "primary" })} self-end justify-self-start`}
              type="submit"
            >
              {t("purchasing.reorder.create.createButton")}
            </button>
          </form>
        </Card>
      )}

      <Card as="section" className="p-4 sm:p-5">
        <h2 className="type-eyebrow text-ink">{t("purchasing.reorder.rulesTitle")}</h2>
        {rules.length === 0 ? (
          <EmptyState variant="plain" icon={<Icon name="clock" className="h-6 w-6" />} title={t("purchasing.reorder.empty")} />
        ) : (
          <div className="mt-3 grid gap-3">
            {rules.map((rule) => (
              <div key={rule.id} className="rounded-xl border border-line p-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <span className="font-bold">{rule.itemName}</span>{" "}
                    <span className="font-mono text-xs text-muted">{rule.sku}</span>
                    <span className="block text-xs text-muted">
                      {rule.locationName ?? t("purchasing.reorder.create.locationAny")} ·{" "}
                      {t("purchasing.reorder.table.min")} {formatQuantity(rule.minQuantity)} ·{" "}
                      {t("purchasing.reorder.table.reorder")} {formatQuantity(rule.reorderQuantity)} ·{" "}
                      {rule.preferredSupplierName ?? t("purchasing.reorder.create.noSupplier")}
                    </span>
                  </div>
                  <div className="text-right text-xs text-muted">
                    <span className="block font-bold text-ink">
                      {rule.isActive ? t("purchasing.reorder.table.active") : "—"}
                      {rule.autoApprove ? ` · ${t("purchasing.reorder.table.autoApprove")}` : ""}
                    </span>
                    <span className="block">
                      {t("purchasing.reorder.table.lastTriggered")}:{" "}
                      {rule.lastTriggeredAt
                        ? formatDateTimeLocalized(rule.lastTriggeredAt, locale)
                        : t("purchasing.reorder.never")}
                    </span>
                  </div>
                </div>
                {canManage && (
                  <details className="mt-3">
                    <summary className="cursor-pointer text-sm font-bold">
                      {t("purchasing.reorder.editTitle")}
                    </summary>
                    <form action={updateReorderRuleAction} className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <input type="hidden" name="id" value={rule.id} />
                      <input type="hidden" name="itemId" value={rule.itemId} />
                      <input type="hidden" name="returnTo" value="/lager/innkjop/etterfylling" />
                      <Field id={`rule-location-${rule.id}`} label={t("purchasing.reorder.create.location")}>
                        <Select id={`rule-location-${rule.id}`} name="locationId" defaultValue={rule.locationId ?? ""}>
                          <option value="">{t("purchasing.reorder.create.locationAny")}</option>
                          {locations.map((location) => (
                            <option key={location.id} value={location.id}>
                              {location.name}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <Field id={`rule-min-${rule.id}`} label={t("purchasing.reorder.create.minQuantity")}>
                        <Input id={`rule-min-${rule.id}`} name="minQuantity" type="number" step="0.001" min="0" defaultValue={rule.minQuantity} />
                      </Field>
                      <Field id={`rule-reorder-${rule.id}`} label={t("purchasing.reorder.create.reorderQuantity")}>
                        <Input id={`rule-reorder-${rule.id}`} name="reorderQuantity" type="number" step="0.001" min="0.001" defaultValue={rule.reorderQuantity} />
                      </Field>
                      <Field id={`rule-supplier-${rule.id}`} label={t("purchasing.reorder.create.supplier")}>
                        <Select id={`rule-supplier-${rule.id}`} name="preferredSupplierId" defaultValue={rule.preferredSupplierId ?? ""}>
                          <option value="">{t("purchasing.reorder.create.noSupplier")}</option>
                          {activeSuppliers.map((supplier) => (
                            <option key={supplier.id} value={supplier.id}>
                              {supplier.name}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <label className="flex min-h-11 items-center gap-2 text-sm font-bold">
                        <input type="checkbox" name="isActive" value="true" defaultChecked={rule.isActive} className="h-5 w-5" />
                        {t("purchasing.reorder.create.active")}
                      </label>
                      <label className="flex min-h-11 items-center gap-2 text-sm font-bold">
                        <input type="checkbox" name="autoApprove" value="true" defaultChecked={rule.autoApprove} className="h-5 w-5" />
                        {t("purchasing.reorder.create.autoApprove")}
                      </label>
                      <button className={`${buttonClassName({ variant: "primary" })} self-end justify-self-start`} type="submit">
                        {t("purchasing.reorder.editButton")}
                      </button>
                    </form>
                    <form action={deleteReorderRuleAction} className="mt-2">
                      <input type="hidden" name="id" value={rule.id} />
                      <input type="hidden" name="returnTo" value="/lager/innkjop/etterfylling" />
                      <button className={buttonClassName({ variant: "secondary", size: "sm" })} type="submit">
                        {t("purchasing.reorder.deleteButton")}
                      </button>
                    </form>
                  </details>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>
    </PageShell>
  );
}
