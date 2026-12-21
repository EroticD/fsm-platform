"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { apiErrorMessage } from "@/lib/api-error-message";
import { uploadErrorMessage, uploadFailureText } from "@/lib/upload-error";
import {
  addCustomerAttachment,
  removeCustomerAttachment,
} from "@/lib/attachment-actions";
import ConfirmDialog from "@/components/ConfirmDialog";
import EmptyState from "@/components/EmptyState";
import ErrorBanner from "@/components/ErrorBanner";
import SectionCard from "@/components/SectionCard";
import { Field, Input } from "@/components/ui";
import { buttonClassName } from "@/components/ui/Button";
import Icon from "@/components/icons";
import { useToast } from "@/components/ToastProvider";

export type CustomerAttachment = {
  id: string;
  fileName: string;
  dataUrl: string;
};

const IMAGE_URL = /\.(jpe?g|png|webp|gif)$/i;

function isImage(url: string) {
  return IMAGE_URL.test(url);
}

/**
 * Vedlegg på kundekortet: avtaler, dokumentasjon, bilder og annet som hører til
 * kunden – ikke til et enkelt oppdrag. Selve filen lastes opp via /api/upload,
 * og server action-en lagrer bare navn og URL.
 */
export default function CustomerAttachments({
  customerId,
  attachments,
  canUpload,
  canDelete,
}: {
  customerId: string;
  attachments: CustomerAttachment[];
  canUpload: boolean;
  canDelete: boolean;
}) {
  const router = useRouter();
  const t = useTranslations("common");
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState("");
  const [pendingDelete, setPendingDelete] = useState<CustomerAttachment | null>(null);

  const handleChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";

    if (files.length === 0) return;

    setError("");
    setBusy(true);
    setProgress({ done: 0, total: files.length });

    const failed: Array<{ name: string; message: string }> = [];

    for (const [index, file] of files.entries()) {
      try {
        const body = new FormData();
        body.append("file", file);
        body.append("customerId", customerId);

        const res = await fetch("/api/upload", { method: "POST", body });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.fileUrl) {
          throw new Error(
            uploadErrorMessage(
              res,
              json,
              t,
              t("customers.attachments.uploadFailed"),
            ),
          );
        }

        const attachmentData = new FormData();
        attachmentData.set("customerId", customerId);
        attachmentData.set("fileUrl", json.fileUrl);
        attachmentData.set("fileName", json.fileName || file.name);

        const result = await addCustomerAttachment(attachmentData);
        if (!result.ok) {
          throw new Error(
            apiErrorMessage(result, t, t("customers.attachments.saveFailed")),
          );
        }
      } catch (error) {
        failed.push({
          name: file.name,
          message: error instanceof Error ? error.message : "",
        });
      }
      setProgress({ done: index + 1, total: files.length });
    }

    setBusy(false);
    setProgress(null);

    if (failed.length > 0) {
      setError(
        uploadFailureText(
          failed,
          (name) => t("customers.attachments.uploadFailedOne", { name }),
          (count, names) =>
            t("customers.attachments.uploadFailedMany", { count, names }),
        ),
      );
    }

    if (failed.length === 0) {
      toast(t("components.toast.uploaded"), "success");
    }

    router.refresh();
  };

  const handleRemove = (attachment: CustomerAttachment) => {
    setPendingDelete(attachment);
  };

  const confirmRemove = async () => {
    const attachment = pendingDelete;
    if (!attachment) return;
    setPendingDelete(null);

    setError("");
    setBusy(true);

    const data = new FormData();
    data.set("attachmentId", attachment.id);

    const result = await removeCustomerAttachment(data);
    if (!result.ok) {
      setError(
        apiErrorMessage(result, t, t("customers.attachments.deleteFailed")),
      );
    }

    setBusy(false);
    router.refresh();
  };

  return (
    <SectionCard
      title={
        <span className="flex items-center gap-2">
          <Icon name="folder" className="h-5 w-5 shrink-0" strokeWidth={2} />
          {t("customers.attachments.title")}
        </span>
      }
      description={t("customers.attachments.description")}
      action={
        attachments.length > 0 ? (
          <span className="type-meta text-[var(--muted,#62685f)]">
            {t("customers.attachments.fileCount", { count: attachments.length })}
          </span>
        ) : undefined
      }
    >
      <div className="space-y-3">
        {attachments.length === 0 ? (
          <EmptyState
            variant="plain"
            title={t("customers.attachments.empty")}
          />
        ) : (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {attachments.map((attachment) => (
              <div
                key={attachment.id}
                className="flex flex-col overflow-hidden rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)]"
              >
                {isImage(attachment.dataUrl) ? (
                  <a
                    href={attachment.dataUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="block bg-[var(--surface,#fffdf8)]"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={attachment.dataUrl}
                      alt={attachment.fileName}
                      className="h-24 w-full object-cover"
                    />
                  </a>
                ) : (
                  <a
                    href={attachment.dataUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex h-24 flex-col items-center justify-center gap-1 bg-[var(--surface,#fffdf8)] text-[var(--ink,#101310)] transition hover:bg-[var(--paper,#f2efe6)]"
                  >
                    <Icon name="file" className="h-7 w-7" />
                    <span className="type-micro uppercase">PDF</span>
                  </a>
                )}

                <div className="flex items-center justify-between gap-1 px-2 py-1.5">
                  <a
                    href={attachment.dataUrl}
                    target="_blank"
                    rel="noreferrer"
                    title={attachment.fileName}
                    className="type-meta inline-flex min-h-11 min-w-0 items-center truncate font-bold text-[var(--ink,#101310)] underline decoration-[var(--signal,#d8ff3e)] decoration-2 underline-offset-4"
                  >
                    {attachment.fileName}
                  </a>
                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => handleRemove(attachment)}
                      disabled={busy}
                      aria-label={t("components.customerAttachments.deleteAria", {
                        name: attachment.fileName,
                      })}
                      className={`${buttonClassName({ variant: "danger-outline", size: "sm" })} min-w-11 px-2`}
                    >
                      <Icon name="trash" className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {canUpload && (
          <Field
            id="customer-attachments-upload"
            label={t("customers.attachments.title")}
            hint={t("customers.attachments.uploadLimit")}
          >
            <Input
              id="customer-attachments-upload"
              type="file"
              capture="environment"
              accept="image/*,application/pdf,.pdf"
              multiple
              onChange={handleChange}
              disabled={busy}
              className="p-2.5 text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-[var(--ink,#101310)] file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-[var(--paper,#f2efe6)]"
            />
          </Field>
        )}

        {busy && (
          <p className="type-meta animate-pulse font-bold text-[var(--ink,#101310)]">
            {t("customers.attachments.uploading", {
              progress: progress
                ? t("customers.attachments.uploadingProgress", {
                    done: progress.done + 1,
                    total: progress.total,
                  })
                : "",
            })}
          </p>
        )}

        {error && <ErrorBanner message={error} autoFocus={false} />}

        <ConfirmDialog
          open={pendingDelete !== null}
          title={t("customers.attachments.deleteTitle")}
          description={
            pendingDelete
              ? t("customers.attachments.deleteConfirm", {
                  name: pendingDelete.fileName,
                })
              : undefined
          }
          confirmLabel={t("delete")}
          cancelLabel={t("cancel")}
          danger
          onCancel={() => setPendingDelete(null)}
          onConfirm={confirmRemove}
          busy={busy}
        />
      </div>
    </SectionCard>
  );
}
