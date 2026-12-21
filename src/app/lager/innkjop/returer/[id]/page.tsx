import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import type { Metadata } from "next";
import { requireModulePage } from "@/lib/module-guards";
import { getCurrentUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import { formatDateTimeLocalized } from "@/lib/dates";
import { formatAmount } from "@/lib/billing";
import { formatQuantity } from "@/lib/inventory";
import { getSupplierReturn } from "@/server/supplier-returns";
import { transitionReturnAction } from "../actions";
import ErrorBanner from "@/components/ErrorBanner";
import PageHeader from "@/components/PageHeader";
import PageShell from "@/components/PageShell";
import StatusBadge from "@/components/StatusBadge";
import Card from "@/components/ui/Card";
import { Field, Select } from "@/components/ui";
import { buttonClassName } from "@/components/ui/Button";
import Icon from "@/components/icons";
import {
  SUPPLIER_RETURN_BADGE_STATUS,
  sectionTitle,
  successNotice,
} from "../../../_ui";
import SubmitButton from "@/components/SubmitButton";

function param(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const t = await getTranslations("common");
  const { id } = await params;
  return { title: `${t("purchasing.returns.title")} ${id}` };
}

export default async function SupplierReturnPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireModulePage("inventory");
  const t = await getTranslations("common");
  const locale = await getLocale();
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  if (!hasPermission(user, "equipment.view")) redirect("/");
  const canManage = hasPermission(user, "equipment.manage");

  const { id } = await params;
  const resolved = await searchParams;
  const meldt = param(resolved.meldt);
  const feil = param(resolved.feil);
  const result = await getSupplierReturn(user, id);
  if (!result.ok) notFound();
  const { header, lines, availableTransitions } = result.data;
  const returnTo = `/lager/innkjop/returer/${header.id}`;

  return (
    <PageShell>
      <PageHeader
        eyebrow={t("purchasing.returns.detail.eyebrow")}
        title={header.number}
        subtitle={`${header.supplierName} · ${formatAmount(header.total)}`}
        icon={<Icon name="arrowRight" className="h-5 w-5 rotate-180" />}
        actions={
          <Link href="/lager/innkjop/returer" className={buttonClassName({ variant: "secondary", size: "sm" })}>
            <Icon name="arrowRight" className="h-4 w-4 rotate-180" />
            {t("purchasing.returns.title")}
          </Link>
        }
      />
      {meldt && (
        <p role="status" className={successNotice}>
          {t("purchasing.common.saved")}
        </p>
      )}
      <ErrorBanner message={feil ? t("purchasing.common.error") : undefined} />

      <Card as="section" className="grid gap-3 p-4 text-sm sm:grid-cols-2 sm:p-5 lg:grid-cols-4">
        <div>
          <p className="type-eyebrow text-muted">{t("purchasing.returns.detail.supplier")}</p>
          <p className="font-bold">{header.supplierName}</p>
        </div>
        <div>
          <p className="type-eyebrow text-muted">{t("purchasing.returns.detail.order")}</p>
          <p className="font-bold">{header.purchaseOrderNumber ?? "—"}</p>
        </div>
        <div>
          <p className="type-eyebrow text-muted">{t("purchasing.returns.detail.invoice")}</p>
          <p className="font-bold">{header.supplierInvoiceNumber ?? "—"}</p>
        </div>
        <div>
          <p className="type-eyebrow text-muted">{t("purchasing.common.status")}</p>
          <div className="mt-1">
            <StatusBadge
              status={SUPPLIER_RETURN_BADGE_STATUS[header.status] ?? header.status}
              label={t(`purchasing.status.${header.status.toLowerCase()}`)}
            />
          </div>
          <p className="mt-1 text-xs text-muted">{formatDateTimeLocalized(header.createdAt, locale)}</p>
        </div>
        <div className="sm:col-span-2 lg:col-span-4">
          <p className="type-eyebrow text-muted">{t("purchasing.returns.detail.reason")}</p>
          <p className="font-bold">{header.reason || t("purchasing.returns.detail.noReason")}</p>
        </div>
      </Card>

      <Card as="section" className="p-4 sm:p-5">
        <h2 className={sectionTitle}>{t("purchasing.returns.detail.linesTitle")}</h2>
        <div className="mt-3 overflow-x-auto" role="region" aria-label={t("purchasing.returns.detail.linesTitle")} tabIndex={0}>
          <table className="office-table min-w-[48rem]">
            <thead>
              <tr>
                <th scope="col">{t("purchasing.returns.detail.item")}</th>
                <th scope="col">{t("purchasing.returns.detail.location")}</th>
                <th scope="col" className="text-right">{t("purchasing.returns.detail.quantity")}</th>
                <th scope="col" className="text-right">{t("purchasing.returns.detail.unitCost")}</th>
                <th scope="col" className="text-right">{t("purchasing.returns.detail.lineTotal")}</th>
                <th scope="col">{t("purchasing.returns.detail.tracking")}</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line) => (
                <tr key={line.id}>
                  <td>
                    <Link className="font-bold hover:underline" href={`/lager/varer/${line.itemId}`}>
                      {line.name}
                    </Link>
                    <span className="block font-mono text-xs text-muted">{line.sku}</span>
                  </td>
                  <td>{line.locationName}</td>
                  <td className="text-right tabular-nums">{formatQuantity(line.quantity)} {line.unit}</td>
                  <td className="text-right tabular-nums">{formatAmount(line.unitCost)}</td>
                  <td className="text-right font-bold tabular-nums">{formatAmount(line.lineTotal)}</td>
                  <td className="text-xs">
                    {line.serialTracking && <span className="block">{t("purchasing.returns.detail.serial")}</span>}
                    {line.lotTracking && <span className="block">{t("purchasing.returns.detail.lot")}</span>}
                    {!line.serialTracking && !line.lotTracking && "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {canManage && availableTransitions.length > 0 && (
        <Card as="section" className="p-4 sm:p-5">
          <h2 className={sectionTitle}>{t("purchasing.returns.detail.actionsTitle")}</h2>
          <p className="mt-1 text-xs text-muted">
            {t("purchasing.returns.detail.sendHint")} {t("purchasing.returns.detail.creditedHint")}
          </p>
          <form action={transitionReturnAction} className="mt-3 flex flex-wrap items-end gap-2">
            <input type="hidden" name="id" value={header.id} />
            <input type="hidden" name="returnTo" value={returnTo} />
            <Field id="return-status" label={t("purchasing.common.status")}>
              <Select id="return-status" name="status" defaultValue={availableTransitions[0]}>
                {availableTransitions.map((status) => (
                  <option key={status} value={status}>
                    {t(`purchasing.status.${status.toLowerCase()}`)}
                  </option>
                ))}
              </Select>
            </Field>
            <SubmitButton className={buttonClassName({ variant: "primary" })}>
              {t("purchasing.returns.detail.transitionButton")}
            </SubmitButton>
          </form>
        </Card>
      )}
    </PageShell>
  );
}
