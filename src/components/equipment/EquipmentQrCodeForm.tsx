"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import BarcodeScanner from "@/components/scanner/BarcodeScanner";
import Icon from "@/components/icons";
import SubmitButton from "@/components/SubmitButton";
import { Field, Input } from "@/components/ui";
import Button, { buttonClassName } from "@/components/ui/Button";
import { addEquipmentQrCodeAction } from "@/app/enheter/actions";

/**
 * Skjema for å registrere en QR-kode som allerede sitter på utstyret.
 * Kameraet er bare en hjelp til å fylle feltet; manuell innliming virker alltid.
 */
export default function EquipmentQrCodeForm({
  equipmentId,
  customerId,
}: {
  equipmentId: string;
  customerId: string;
}) {
  const t = useTranslations("common");
  const valueId = useId();
  const labelId = useId();
  const [value, setValue] = useState("");
  const [source, setSource] = useState<"MANUAL" | "SCAN">("MANUAL");
  const [scanning, setScanning] = useState(false);

  function handleDetected(code: string) {
    setValue(code);
    setSource("SCAN");
    setScanning(false);
  }

  return (
    <form action={addEquipmentQrCodeAction} className="mt-4 space-y-3">
      <input type="hidden" name="id" value={equipmentId} />
      <input type="hidden" name="customerId" value={customerId} />
      <input type="hidden" name="source" value={source} />

      <Field
        id={valueId}
        label={t("assets.externalQr.form.value")}
        hint={t("assets.externalQr.form.valueHint")}
        required
      >
        <Input
          id={valueId}
          name="value"
          type="text"
          required
          maxLength={2048}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            setSource("MANUAL");
          }}
          placeholder={t("assets.externalQr.form.valuePlaceholder")}
        />
      </Field>

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => setScanning((current) => !current)}
        >
          <Icon name={scanning ? "close" : "camera"} className="h-4 w-4" />
          {scanning
            ? t("assets.externalQr.form.cancelScan")
            : t("assets.externalQr.form.scan")}
        </Button>
      </div>

      {scanning && (
        <div className="rounded-2xl bg-[var(--ink,#101310)] p-3">
          <BarcodeScanner
            autoStart
            showManual={false}
            onDetected={handleDetected}
          />
        </div>
      )}

      <Field id={labelId} label={t("assets.externalQr.form.label")}>
        <Input
          id={labelId}
          name="label"
          type="text"
          maxLength={120}
          autoComplete="off"
          placeholder={t("assets.externalQr.form.labelPlaceholder")}
        />
      </Field>

      <SubmitButton
        className={buttonClassName({ variant: "secondary" })}
      >
        <Icon name="plus" className="h-4 w-4" />
        {t("assets.externalQr.form.submit")}
      </SubmitButton>
    </form>
  );
}
