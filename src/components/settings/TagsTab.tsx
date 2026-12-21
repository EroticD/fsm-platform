import { getTranslations } from "next-intl/server";
import ConfirmSubmitForm from "@/components/ConfirmSubmitForm";
import Icon from "@/components/icons";
import SubmitButton from "@/components/SubmitButton";
import Card from "@/components/ui/Card";
import Field from "@/components/ui/Field";
import Input from "@/components/ui/Input";
import { buttonClassName } from "@/components/ui/Button";
import type { SettingsOverviewData } from "@/server/settings";

type TagsTabProps = {
  tags: SettingsOverviewData["tags"];
  documentTags: SettingsOverviewData["documentTags"];
  isAdmin: boolean;
  createTag: (formData: FormData) => Promise<void>;
  updateTag: (formData: FormData) => Promise<void>;
  deleteTag: (formData: FormData) => Promise<void>;
  createDocumentTag: (formData: FormData) => Promise<void>;
  updateDocumentTag: (formData: FormData) => Promise<void>;
  deleteDocumentTag: (formData: FormData) => Promise<void>;
};

export default async function TagsTab({
  tags,
  documentTags,
  isAdmin,
  createTag,
  updateTag,
  deleteTag,
  createDocumentTag,
  updateDocumentTag,
  deleteDocumentTag,
}: TagsTabProps) {
  const t = await getTranslations("common");

  const tagRow = ({
    tag,
    idPrefix,
    updateAction,
    deleteAction,
    deleteKey,
  }: {
    tag: { id: string; name: string; color: string };
    idPrefix: string;
    updateAction: (formData: FormData) => Promise<void>;
    deleteAction: (formData: FormData) => Promise<void>;
    deleteKey: "deleteTag" | "deleteDocumentTag";
  }) => (
    <div
      key={tag.id}
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] p-3"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2.5">
        <span
          className="inline-block h-6 w-6 rounded-full border border-[var(--line,#dedcd1)]"
          style={{ backgroundColor: tag.color }}
          suppressHydrationWarning
        />
        <span className="type-ui break-words text-[var(--ink,#101310)]">
          {tag.name}
        </span>
        <span className="font-mono text-xs text-[var(--muted,#62685f)]">
          {tag.color}
        </span>
      </div>
      <div className="flex flex-wrap gap-2">
        <details className="relative">
          <summary
            className={`${buttonClassName({ variant: "secondary", size: "sm" })} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}
          >
            {t("settings.tags.edit")}
          </summary>
          <div className="absolute top-full right-0 z-10 mt-2 w-72 rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4 shadow-lg">
            <form action={updateAction} className="space-y-3">
              <input type="hidden" name="id" value={tag.id} />
              <Field label={t("settings.tags.name")} required>
                <Input
                  id={`${idPrefix}-${tag.id}-name`}
                  type="text"
                  name="name"
                  defaultValue={tag.name}
                  required
                />
              </Field>
              <Field label={t("settings.tags.color")}>
                <input
                  id={`${idPrefix}-${tag.id}-color`}
                  type="color"
                  name="color"
                  defaultValue={tag.color}
                  className="h-10 w-10 cursor-pointer rounded-lg border border-[var(--line,#dedcd1)] p-1"
                />
              </Field>
              <SubmitButton
                pendingLabel={t("settings.tags.save")}
                className={`${buttonClassName({ variant: "secondary" })} w-full`}
              >
                {t("settings.tags.save")}
              </SubmitButton>
            </form>
          </div>
        </details>
        {isAdmin && (
          <ConfirmSubmitForm
            action={deleteAction}
            confirmMessage={
              deleteKey === "deleteTag"
                ? t("components.confirm.deleteTag", { name: tag.name })
                : t("components.confirm.deleteDocumentTag", { name: tag.name })
            }
            confirmLabel={
              deleteKey === "deleteTag"
                ? t("components.confirm.deleteTagLabel")
                : t("components.confirm.deleteDocumentTagLabel")
            }
            danger
          >
            <input type="hidden" name="id" value={tag.id} />
            <button
              type="submit"
              className={buttonClassName({
                variant: "danger-outline",
                size: "sm",
              })}
            >
              {t("settings.tags.delete")}
            </button>
          </ConfirmSubmitForm>
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-5">
      {/* OPPDRAG-TAGS */}
      <Card as="section" className="p-5 sm:p-6">
        <div className="mb-4 flex items-center gap-2 border-b border-[var(--line,#dedcd1)] pb-3">
          <Icon name="flag" className="h-4 w-4 shrink-0 text-[var(--ink,#101310)]" />
          <h2 className="type-title-3 text-[var(--ink,#101310)]">
            {t("settings.tags.workOrdersTitle")}
          </h2>
        </div>
        <p className="type-meta mb-4 text-[var(--muted,#62685f)]">
          {t("settings.tags.workOrdersDesc")}
        </p>

        <form action={createTag} className="mb-5 flex max-w-lg flex-wrap items-end gap-3">
          <Field label={t("settings.tags.name")} required className="min-w-[150px] flex-1">
            <Input
              type="text"
              name="name"
              placeholder={t("settings.tags.namePlaceholder")}
              required
            />
          </Field>
          <Field label={t("settings.tags.color")}>
            <input
              type="color"
              name="color"
              aria-label={t("settings.tags.color")}
              defaultValue="#3b82f6"
              className="h-11 w-11 cursor-pointer rounded-lg border border-[var(--line,#dedcd1)] p-1"
            />
          </Field>
          <SubmitButton
            pendingLabel={t("settings.tags.createButton")}
            className={`${buttonClassName({ variant: "primary" })} whitespace-nowrap`}
          >
            {t("settings.tags.createButton")}
          </SubmitButton>
        </form>

        {tags.length === 0 ? (
          <p className="type-meta italic text-[var(--muted,#62685f)]">
            {t("settings.tags.emptyWorkOrders")}
          </p>
        ) : (
          <div className="space-y-2">
            {tags.map((tag) =>
              tagRow({
                tag,
                idPrefix: "tag",
                updateAction: updateTag,
                deleteAction: deleteTag,
                deleteKey: "deleteTag",
              }),
            )}
          </div>
        )}
      </Card>

      {/* DOKUMENT-TAGS */}
      <Card as="section" className="p-5 sm:p-6">
        <div className="mb-4 flex items-center gap-2 border-b border-[var(--line,#dedcd1)] pb-3">
          <Icon name="file" className="h-4 w-4 shrink-0 text-[var(--ink,#101310)]" />
          <h2 className="type-title-3 text-[var(--ink,#101310)]">
            {t("settings.tags.documentsTitle")}
          </h2>
        </div>
        <p className="type-meta mb-4 text-[var(--muted,#62685f)]">
          {t("settings.tags.documentsDesc")}
        </p>

        <form
          action={createDocumentTag}
          className="mb-5 flex max-w-lg flex-wrap items-end gap-3"
        >
          <Field label={t("settings.tags.name")} required className="min-w-[150px] flex-1">
            <Input
              type="text"
              name="name"
              placeholder={t("settings.tags.namePlaceholder")}
              required
            />
          </Field>
          <Field label={t("settings.tags.color")}>
            <input
              type="color"
              name="color"
              aria-label={t("settings.tags.color")}
              defaultValue="#10b981"
              className="h-11 w-11 cursor-pointer rounded-lg border border-[var(--line,#dedcd1)] p-1"
            />
          </Field>
          <SubmitButton
            pendingLabel={t("settings.tags.createButton")}
            className={`${buttonClassName({ variant: "primary" })} whitespace-nowrap`}
          >
            {t("settings.tags.createButton")}
          </SubmitButton>
        </form>

        {documentTags.length === 0 ? (
          <p className="type-meta italic text-[var(--muted,#62685f)]">
            {t("settings.tags.emptyDocuments")}
          </p>
        ) : (
          <div className="space-y-2">
            {documentTags.map((tag) =>
              tagRow({
                tag,
                idPrefix: "doctag",
                updateAction: updateDocumentTag,
                deleteAction: deleteDocumentTag,
                deleteKey: "deleteDocumentTag",
              }),
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
