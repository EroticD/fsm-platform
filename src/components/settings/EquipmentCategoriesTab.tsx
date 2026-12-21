import { getTranslations } from "next-intl/server";
import ConfirmSubmitForm from "@/components/ConfirmSubmitForm";
import Icon from "@/components/icons";
import ErrorBanner from "@/components/ErrorBanner";
import EmptyState from "@/components/EmptyState";
import SubmitButton from "@/components/SubmitButton";
import Card from "@/components/ui/Card";
import Field from "@/components/ui/Field";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import { buttonClassName } from "@/components/ui/Button";
import { EQUIPMENT_ERROR_KEYS } from "@/lib/equipment-feedback";
import type { EquipmentCategoryNode } from "@/server/equipment";

type CategoryAction = (formData: FormData) => void | Promise<void>;

type EquipmentCategoriesTabProps = {
  tree: EquipmentCategoryNode[];
  flat: Array<{ id: string; name: string; parentId: string | null }>;
  canManage: boolean;
  error?: string;
  ok?: string;
  createCategory: CategoryAction;
  updateCategory: CategoryAction;
  deleteCategory: CategoryAction;
};

function descendants(node: EquipmentCategoryNode): Set<string> {
  const ids = new Set<string>();
  const walk = (current: EquipmentCategoryNode) => {
    for (const child of current.children) {
      ids.add(child.id);
      walk(child);
    }
  };
  walk(node);
  return ids;
}

export default async function EquipmentCategoriesTab({
  tree,
  flat,
  canManage,
  error,
  ok,
  createCategory,
  updateCategory,
  deleteCategory,
}: EquipmentCategoriesTabProps) {
  const t = await getTranslations("common");
  const errorKey =
    error && EQUIPMENT_ERROR_KEYS.has(error)
      ? error
      : error
        ? "assets.errors.generic"
        : null;
  const successKey =
    ok === "category-created"
      ? "settings.equipmentCategories.created"
      : ok === "category-updated"
        ? "settings.equipmentCategories.updated"
        : ok === "category-deleted"
          ? "settings.equipmentCategories.deleted"
          : null;

  const parentOptions = (excluded: Set<string> = new Set()) =>
    flat
      .filter((category) => !excluded.has(category.id))
      .map((category) => (
        <option key={category.id} value={category.id}>
          {category.name}
        </option>
      ));

  const renderNode = (node: EquipmentCategoryNode, depth: number) => {
    const blocked = node.productCount > 0 || node.children.length > 0;
    const excluded = descendants(node);
    excluded.add(node.id);
    return (
      <li key={node.id} className="space-y-2">
        <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-3">
          <div className="min-w-0">
            <p className="type-ui flex items-center gap-2 break-words text-[var(--ink,#101310)]">
              <Icon
                name={node.children.length > 0 ? "folder" : "wrench"}
                className="h-4 w-4 shrink-0 text-[var(--muted,#62685f)]"
              />
              {node.name}
            </p>
            <p className="type-meta mt-1 text-[var(--muted,#62685f)]">
              {t("settings.equipmentCategories.products", {
                count: node.productCount,
              })}
              {node.children.length > 0
                ? ` • ${t("settings.equipmentCategories.children", {
                    count: node.children.length,
                  })}`
                : ""}
            </p>
          </div>
          {canManage && (
            <div className="flex flex-wrap items-center gap-2">
              <details className="relative">
                <summary
                  className={`${buttonClassName({ variant: "secondary", size: "sm" })} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}
                >
                  {t("settings.equipmentCategories.edit")}
                </summary>
                <div className="absolute top-full right-0 z-20 mt-2 w-[min(22rem,80vw)] rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] p-4 shadow-lg">
                  <form action={updateCategory} className="space-y-3">
                    <input type="hidden" name="id" value={node.id} />
                    <Field label={t("settings.equipmentCategories.name")} required>
                      <Input
                        id={`category-${node.id}-name`}
                        name="name"
                        type="text"
                        required
                        maxLength={120}
                        defaultValue={node.name}
                      />
                    </Field>
                    <Field label={t("settings.equipmentCategories.parent")}>
                      <Select
                        id={`category-${node.id}-parent`}
                        name="parentId"
                        defaultValue={node.parentId ?? ""}
                      >
                        <option value="">
                          {t("settings.equipmentCategories.noParent")}
                        </option>
                        {parentOptions(excluded)}
                      </Select>
                    </Field>
                    <SubmitButton
                      pendingLabel={t("settings.equipmentCategories.save")}
                      className={`${buttonClassName({ variant: "secondary" })} w-full`}
                    >
                      {t("settings.equipmentCategories.save")}
                    </SubmitButton>
                  </form>
                </div>
              </details>
              {blocked ? (
                <span
                  className={`${buttonClassName({ variant: "danger-outline", size: "sm" })} cursor-not-allowed`}
                  title={t("settings.equipmentCategories.inUse")}
                >
                  {t("settings.equipmentCategories.delete")}
                </span>
              ) : (
                <ConfirmSubmitForm
                  action={deleteCategory}
                  confirmMessage={t(
                    "settings.equipmentCategories.deleteConfirm",
                    { name: node.name },
                  )}
                  confirmLabel={t("settings.equipmentCategories.delete")}
                  danger
                >
                  <input type="hidden" name="id" value={node.id} />
                  <button
                    type="submit"
                    className={buttonClassName({
                      variant: "danger-outline",
                      size: "sm",
                    })}
                  >
                    {t("settings.equipmentCategories.delete")}
                  </button>
                </ConfirmSubmitForm>
              )}
            </div>
          )}
        </div>
        {node.children.length > 0 && (
          <ul className="ml-4 space-y-2 border-l border-[var(--line,#dedcd1)] pl-3">
            {node.children.map((child) => renderNode(child, depth + 1))}
          </ul>
        )}
      </li>
    );
  };

  return (
    <section className="space-y-5">
      <Card className="p-4 sm:p-5">
        <h2 className="type-title-3 flex items-center gap-2 text-[var(--ink,#101310)]">
          <Icon name="wrench" className="h-4 w-4" />
          {t("settings.equipmentCategories.title")}
        </h2>
        <p className="type-meta mt-1 text-[var(--muted,#62685f)]">
          {t("settings.equipmentCategories.description")}
        </p>
        {!canManage && (
          <p className="type-meta mt-3 rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] px-3 py-2 text-[var(--muted,#62685f)]">
            {t("settings.equipmentCategories.readOnly")}
          </p>
        )}
        {successKey && (
          <p
            role="status"
            className="type-ui mt-3 rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--success-surface,#eef7d6)] px-3 py-2 text-[var(--success-text,#283509)]"
          >
            {t(successKey)}
          </p>
        )}
        {errorKey && (
          <ErrorBanner
            className="mt-3"
            autoFocus={false}
            message={t(errorKey as Parameters<typeof t>[0])}
          />
        )}
      </Card>

      {canManage && (
        <Card className="p-4 sm:p-5">
          <h3 className="type-ui text-[var(--ink,#101310)]">
            {t("settings.equipmentCategories.createTitle")}
          </h3>
          <form
            action={createCategory}
            className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end"
          >
            <Field label={t("settings.equipmentCategories.name")} required>
              <Input
                name="name"
                type="text"
                required
                maxLength={120}
                placeholder={t("settings.equipmentCategories.namePlaceholder")}
              />
            </Field>
            <Field label={t("settings.equipmentCategories.parent")}>
              <Select name="parentId" defaultValue="">
                <option value="">
                  {t("settings.equipmentCategories.noParent")}
                </option>
                {parentOptions()}
              </Select>
            </Field>
            <SubmitButton
              pendingLabel={t("settings.equipmentCategories.create")}
              className={buttonClassName({ variant: "primary" })}
            >
              {t("settings.equipmentCategories.create")}
            </SubmitButton>
          </form>
        </Card>
      )}

      <Card className="p-4 sm:p-5">
        {tree.length === 0 ? (
          <EmptyState
            variant="plain"
            title={t("settings.equipmentCategories.empty")}
            icon={<Icon name="wrench" className="h-6 w-6" />}
          />
        ) : (
          <ul className="space-y-2">{tree.map((node) => renderNode(node, 0))}</ul>
        )}
      </Card>
    </section>
  );
}
