"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { uploadErrorMessage } from "@/lib/upload-error";
import TagSelector from "@/components/TagSelector";
import Icon from "@/components/icons";
import { Field, Input, Textarea } from "@/components/ui";
import { buttonClassName } from "@/components/ui/Button";
import SubmitButton from "@/components/SubmitButton";
import DocumentContextFields from "./DocumentContextFields";
import type { DocumentFormContext } from "./action-types";

const SIGNAL_BUTTON = buttonClassName({ variant: "primary" });

export default function UploadDocumentForm({
  folderId,
  allTags,
  createDocument,
  context,
}: {
  folderId: string | null;
  allTags: { id: string; name: string; color: string }[];
  createDocument: (formData: FormData) => Promise<void>;
  context: DocumentFormContext;
}) {
  const t = useTranslations("common");
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fileUrl, setFileUrl] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string>("");
  const [fileSize, setFileSize] = useState<number>(0);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type !== "application/pdf") {
      setError(t("documents.upload.pdfOnly"));
      return;
    }
    setUploading(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("purpose", "document");
      const res = await fetch("/api/upload", { method: "POST", body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(uploadErrorMessage(res, data, t, t("documents.upload.uploadFailed")));
      setFileUrl(data.fileUrl);
      setFileName(data.fileName);
      setFileSize(data.fileSize);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : t("documents.upload.uploadFailed"),
      );
      setFileUrl(null);
    } finally {
      setUploading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!fileUrl) {
      setError(t("documents.upload.uploadFirst"));
      return;
    }
    const form = e.currentTarget;
    const formData = new FormData(form);
    formData.set("fileUrl", fileUrl);
    formData.set("fileName", fileName);
    formData.set("fileSize", String(fileSize));
    if (folderId) formData.set("folderId", folderId);
    await createDocument(formData);
    // Reset
    setFileUrl(null);
    setFileName("");
    setFileSize(0);
    form.reset();
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <DocumentContextFields context={context} />
      <Field id="upload-pdf-input" label={t("documents.upload.pdfFile")}>
        <Input
          id="upload-pdf-input"
          type="file"
          accept="application/pdf"
          onChange={handleFileChange}
        />
      </Field>
      <div className="space-y-1">
        {uploading && (
          <p className="type-meta text-[var(--muted,#62685f)]">
            {t("documents.upload.uploading")}
          </p>
        )}
        {fileUrl && (
          <p className="type-meta flex items-center gap-1.5 text-[var(--ink,#101310)]">
            <Icon name="check" className="h-3.5 w-3.5 shrink-0" />
            {t("documents.upload.uploaded", { name: fileName })}
          </p>
        )}
        {error && (
          <p role="alert" className="type-meta font-bold text-[var(--risk-text,#b42318)]">
            {error}
          </p>
        )}
      </div>
      <Field id="upload-document-title" label={t("documents.upload.title")} required>
        <Input
          id="upload-document-title"
          type="text"
          name="title"
          required
          placeholder={t("documents.upload.titlePlaceholder")}
        />
      </Field>
      <Field
        id="upload-document-description"
        label={t("documents.upload.description")}
      >
        <Textarea
          id="upload-document-description"
          name="description"
          rows={2}
          placeholder={t("documents.upload.descriptionPlaceholder")}
        />
      </Field>
      <div>
        <span className="type-eyebrow block text-[var(--ink,#101310)]">
          {t("documents.upload.tags")}
        </span>
        <div className="mt-1.5">
          <TagSelector allTags={allTags} />
        </div>
      </div>
      <SubmitButton
        disabled={!fileUrl || uploading}
        className={`${SIGNAL_BUTTON} w-full`}
      >
        <Icon name="check" className="h-4 w-4" />
        {t("documents.upload.save")}
      </SubmitButton>
    </form>
  );
}
