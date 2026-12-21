"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { uploadErrorMessage, uploadFailureText } from "@/lib/upload-error";
import EmptyState from "@/components/EmptyState";
import Icon from "@/components/icons";
import { Field, Input } from "@/components/ui";

export type EquipmentDocument = {
  id: string;
  originalName: string;
  mimeType: string;
  size: number;
  storedName: string;
  createdAt: Date | string;
};

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} kB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Dokumenter for en enhet. Selve filen lastes opp til /api/upload med
 * `equipmentId`, som setter eiertypen EQUIPMENT og arver kundens avdeling.
 */
export default function EquipmentDocuments({
  equipmentId,
  documents,
  canUpload,
}: {
  equipmentId: string;
  documents: EquipmentDocument[];
  canUpload: boolean;
}) {
  const t = useTranslations("common");
  const router = useRouter();
  const inputId = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function handleChange(event: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (files.length === 0) return;

    setBusy(true);
    setError("");
    const failed: Array<{ name: string; message: string }> = [];

    for (const file of files) {
      try {
        const body = new FormData();
        body.append("file", file);
        body.append("equipmentId", equipmentId);
        const response = await fetch("/api/upload", {
          method: "POST",
          body,
        });
        const json = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(
            uploadErrorMessage(
              response,
              json,
              t,
              t("assets.documents.uploadError"),
            ),
          );
        }
      } catch (error) {
        failed.push({
          name: file.name,
          message: error instanceof Error ? error.message : "",
        });
      }
    }

    setBusy(false);
    if (failed.length > 0) {
      setError(
        uploadFailureText(
          failed,
          (name) => `${t("assets.documents.uploadError")}: ${name}`,
          (count, names) =>
            `${t("assets.documents.uploadError")} (${count}): ${names}`,
        ),
      );
      return;
    }
    router.refresh();
  }

  return (
    <div className="space-y-3">
      {documents.length === 0 ? (
        <EmptyState variant="plain" title={t("assets.documents.empty")} />
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2">
          {documents.map((document) => (
            <li
              key={document.id}
              className="flex min-w-0 items-center gap-2 rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] p-2"
            >
              <Icon name="file" className="h-4 w-4 shrink-0" />
              <a
                href={`/uploads/${document.storedName}`}
                target="_blank"
                rel="noreferrer"
                className="type-meta min-w-0 flex-1 truncate font-bold text-[var(--ink,#101310)] underline decoration-[var(--signal,#d8ff3e)] decoration-2 underline-offset-4"
              >
                {document.originalName}
              </a>
              <span className="type-micro shrink-0 text-[var(--muted,#62685f)]">
                {formatSize(document.size)}
              </span>
            </li>
          ))}
        </ul>
      )}

      {canUpload && (
        <div>
          <Field
            id={inputId}
            label={t("assets.documents.uploadLabel")}
            hint={t("assets.documents.hint")}
            error={error || undefined}
          >
            <Input
              id={inputId}
              type="file"
              multiple
              accept="image/*,application/pdf,.pdf"
              disabled={busy}
              onChange={handleChange}
              className="p-2.5 text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-[var(--ink,#101310)] file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-[var(--paper,#f2efe6)]"
            />
          </Field>
          {busy && (
            <p className="type-meta mt-1 font-bold text-[var(--ink,#101310)]">
              {t("assets.documents.uploading")}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
