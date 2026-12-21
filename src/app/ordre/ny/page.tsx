import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import Icon from "@/components/icons";
import PageHeader from "@/components/PageHeader";
import PageShell from "@/components/PageShell";
import ErrorBanner from "@/components/ErrorBanner";
import { buttonClassName } from "@/components/ui/Button";
import { requireModulePage } from "@/lib/module-guards";
import { ORDERS_MODULE } from "@/lib/sales-order";
import { getCurrentUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import { getActiveDepartments } from "@/lib/departments";
import { toDateOnly, todayUtc } from "@/lib/dates";
import prisma from "@/lib/prisma";
import { listCurrencies, listTaxRates } from "@/server/billing-config";
import SalesOrderForm from "../order-form";
import { createSalesOrderAction } from "../actions";
import { orderErrorMessageKey } from "../feedback";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("common");
  return { title: t("ordersMinimum.new.title") };
}

export default async function NewSalesOrderPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  await requireModulePage(ORDERS_MODULE);
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  if (!hasPermission(user, "customers.manage")) redirect("/ordre");

  const t = await getTranslations("common");
  const params = await searchParams;
  const [customers, departments, currencies, taxRates] = await Promise.all([
    prisma.customer.findMany({
      where: { deletedAt: null },
      orderBy: { name: "asc" },
      take: 500,
      select: { id: true, name: true, customerNumber: true },
    }),
    user.role === "ADMIN" ? getActiveDepartments() : Promise.resolve([]),
    listCurrencies({ activeOnly: true }),
    listTaxRates({ activeOnly: true }),
  ]);
  const errorKey = orderErrorMessageKey(params.error);

  return (
    <PageShell size="narrow">
      <PageHeader
        title={t("ordersMinimum.new.title")}
        subtitle={t("ordersMinimum.new.description")}
        icon={<Icon name="plus" className="h-5 w-5" />}
        actions={
          <Link
            href="/ordre"
            className={buttonClassName({ variant: "secondary" })}
          >
            <Icon name="arrowRight" className="h-4 w-4 rotate-180" />
            {t("ordersMinimum.backToList")}
          </Link>
        }
      />

      {errorKey ? <ErrorBanner message={t(errorKey)} /> : null}

      <SalesOrderForm
        action={createSalesOrderAction}
        submitLabel={t("ordersMinimum.new.submit")}
        cancelHref="/ordre"
        defaults={{
          title: "",
          customerId: "",
          contactId: "",
          departmentId: "",
          orderDate: toDateOnly(todayUtc()),
          deliveryDate: "",
          currency: "NOK",
          exchangeRate: "1",
          discountPercent: "0",
          discountAmount: "0",
          vatRate: "25",
          notes: "",
          lines: [],
        }}
        options={{
          customers,
          contacts: [],
          departments: departments.map((department) => ({
            id: department.id,
            name: department.name,
          })),
          currencies: currencies.map((currency) => ({
            code: currency.code,
            name: currency.name,
            symbol: currency.symbol,
          })),
          taxRates: taxRates.map((rate) => ({
            id: rate.id,
            code: rate.code,
            name: rate.name,
            rate: rate.rate.toString(),
          })),
          isAdmin: user.role === "ADMIN",
        }}
      />
    </PageShell>
  );
}
