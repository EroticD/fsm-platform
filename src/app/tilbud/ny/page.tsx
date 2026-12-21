import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import Link from "next/link";
import prisma from "@/lib/prisma";
import Icon from "@/components/icons";
import PageHeader from "@/components/PageHeader";
import PageShell from "@/components/PageShell";
import { buttonClassName } from "@/components/ui/Button";
import ErrorBanner from "@/components/ErrorBanner";
import { requireModulePage } from "@/lib/module-guards";
import { getCurrentUser } from "@/lib/session";
import { hasPermission } from "@/lib/permissions";
import { getActiveDepartments } from "@/lib/departments";
import { addDaysUtc, todayUtc, toDateOnly } from "@/lib/dates";
import { getBillingSettings } from "@/server/invoices";
import { getQuoteBillingOptions } from "@/server/quotes";
import QuoteForm from "../quote-form";
import { createQuoteAction } from "../actions";
import { quoteErrorKey } from "../feedback";

export default async function NewQuotePage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  await requireModulePage("quotes");
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  if (!hasPermission(user, "customers.manage")) redirect("/tilbud");

  const t = await getTranslations("common");
  const params = await searchParams;
  const settings = await getBillingSettings();
  const isAdmin = user.role === "ADMIN";
  const departmentScope = isAdmin ? {} : { departmentId: user.departmentId ?? "__none__" };
  const [customers, workOrders, contracts, products, departments, billingOptions] =
    await Promise.all([
      prisma.customer.findMany({
        where: { deletedAt: null, ...departmentScope },
        orderBy: { name: "asc" },
        take: 500,
        select: { id: true, name: true, customerNumber: true },
      }),
      prisma.workOrder.findMany({
        where: { deletedAt: null, ...departmentScope },
        orderBy: { createdAt: "desc" },
        take: 100,
        select: { id: true, title: true, reference: true },
      }),
      prisma.contract.findMany({
        where: isAdmin ? undefined : { departmentId: user.departmentId ?? "__none__" },
        orderBy: { title: "asc" },
        take: 100,
        select: { id: true, title: true, customerId: true },
      }),
      prisma.product.findMany({
        where: isAdmin
          ? undefined
          : { customer: { departmentId: user.departmentId ?? "__none__", deletedAt: null } },
        orderBy: { model: "asc" },
        take: 100,
        select: { id: true, model: true, customerId: true },
      }),
      isAdmin ? getActiveDepartments() : Promise.resolve([]),
      getQuoteBillingOptions(),
    ]);

  const validUntil = toDateOnly(addDaysUtc(todayUtc(), settings.quoteValidityDays));
  const errorMessage = params.error ? t(quoteErrorKey(params.error) ?? "quotes.errors.generic") : null;
  const defaultCurrency = billingOptions.currencies.find((currency) => currency.code === "NOK");

  return (
    <PageShell size="narrow">
      <PageHeader
        title={t("quotes.new.title")}
        subtitle={t("quotes.new.subtitle")}
        icon={<Icon name="plus" className="h-5 w-5" />}
        actions={
          <Link
            href="/tilbud"
            className={buttonClassName({ variant: "secondary" })}
          >
            <Icon name="arrowRight" className="h-4 w-4 rotate-180" />
            {t("quotes.new.back")}
          </Link>
        }
      />
      {errorMessage ? <ErrorBanner message={errorMessage} /> : null}
      <QuoteForm
        action={createQuoteAction}
        submitLabel={t("quotes.new.submit")}
        cancelHref="/tilbud"
        defaults={{
          title: "",
          customerId: "",
          contactId: "",
          workOrderId: "",
          contractId: "",
          productId: "",
          departmentId: user.departmentId ?? "",
          validUntil,
          vatRate: settings.vatRate.toFixed(2),
          currency: "NOK",
          exchangeRate: defaultCurrency?.exchangeRateToNok ?? "1",
          discountPercent: "0",
          discountAmount: "",
          notes: "",
          lines: [],
        }}
        options={{
          customers,
          contacts: [],
          workOrders,
          contracts,
          products,
          departments,
          taxRates: billingOptions.taxRates,
          currencies: billingOptions.currencies,
          isAdmin,
        }}
      />
    </PageShell>
  );
}
