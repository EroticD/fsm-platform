import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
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
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--muted,#62685f)]">
            {t("nav.orders")}
          </p>
          <h1 className="text-2xl font-black">{t("ordersMinimum.new.title")}</h1>
          <p className="text-sm text-[var(--muted,#62685f)]">
            {t("ordersMinimum.new.description")}
          </p>
        </div>
        <Link
          href="/ordre"
          className="rounded-[10px] border border-[var(--ink,#101310)] px-3 py-2 text-xs font-bold"
        >
          {t("ordersMinimum.backToList")}
        </Link>
      </header>

      {errorKey ? (
        <p
          role="alert"
          className="rounded-xl border border-[#e0b4a8] bg-[#fdf0ec] px-4 py-3 text-sm font-bold text-[#8a2a12]"
        >
          {t(errorKey)}
        </p>
      ) : null}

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
    </div>
  );
}
