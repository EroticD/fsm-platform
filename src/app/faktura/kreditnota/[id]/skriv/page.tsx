import { notFound, redirect } from "next/navigation";
import { requireModulePage } from "@/lib/module-guards";
import { getCurrentUser } from "@/lib/session";
import { getCreditNotePrintSnapshot } from "@/server/invoices";
import DocumentPrintView from "../../../document-print";

export default async function CreditNotePrintPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireModulePage("invoicing");
  const user = await getCurrentUser();
  if (!user) redirect("/api/auth/signin");
  const { id } = await params;
  const result = await getCreditNotePrintSnapshot(user, id);
  if (!result.ok) notFound();

  return (
    <DocumentPrintView
      snapshot={result.data.snapshot}
      backHref={`/faktura/${result.data.invoiceId}`}
    />
  );
}
