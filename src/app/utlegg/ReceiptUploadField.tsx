"use client";

import { useState } from "react";
import { Field, Input } from "@/components/ui";

/**
 * Laster kvittering gjennom den eksisterende `/api/upload`-ruten og legger
 * den returnerte filadressen i et skjult felt. Selve vedlegget valideres på
 * nytt av tjenestelaget når utlegget lagres.
 */
export default function ReceiptUploadField({
  workOrderId,
  existingUrl,
  label,
  uploadingLabel,
  errorLabel,
}: {
  workOrderId?: string;
  existingUrl?: string | null;
  label: string;
  uploadingLabel: string;
  errorLabel: string;
}) {
  const [url, setUrl] = useState(existingUrl ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function upload(file: File) {
    setBusy(true);
    setError("");
    try {
      const body = new FormData();
      body.set("file", file);
      if (workOrderId) body.set("workOrderId", workOrderId);
      const response = await fetch("/api/upload", {
        method: "POST",
        body,
      });
      const data = (await response.json().catch(() => ({}))) as {
        fileUrl?: string;
      };
      if (!response.ok || !data.fileUrl) {
        setError(errorLabel);
        return;
      }
      setUrl(data.fileUrl);
    } catch {
      setError(errorLabel);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-1">
      <Field
        id="receipt-file"
        label={label}
        error={error || undefined}
      >
        <Input
          id="receipt-file"
          type="file"
          accept="image/*,application/pdf"
          className="text-sm"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void upload(file);
          }}
        />
      </Field>
      <input type="hidden" name="receiptUrl" value={url} />
      {busy && <p className="type-meta">{uploadingLabel}</p>}
      {url && !busy && (
        <a
          className="type-meta font-bold underline underline-offset-2"
          href={url}
          target="_blank"
          rel="noreferrer"
        >
          {url}
        </a>
      )}
    </div>
  );
}
