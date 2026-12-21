"use client";

import { useTranslations } from "next-intl";
import Icon from "@/components/icons";
import Button from "@/components/ui/Button";

/** Utskrift av A6-etiketten. Skjules når siden selv skrives ut. */
export default function PrintButton() {
  const t = useTranslations("common");
  return (
    <Button type="button" size="sm" onClick={() => window.print()}>
      <Icon name="file" className="h-4 w-4" />
      {t("assets.label.print")}
    </Button>
  );
}
