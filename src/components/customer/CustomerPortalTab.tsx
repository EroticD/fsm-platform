import InviteActionForm from "@/components/InviteActionForm";
import Icon from "@/components/icons";
import ErrorBanner from "@/components/ErrorBanner";
import EmptyState from "@/components/EmptyState";
import StatusBadge from "@/components/StatusBadge";
import { Field, Input, Select } from "@/components/ui";
import { buttonClassName } from "@/components/ui/Button";
import { getTranslations } from "next-intl/server";
import type { CustomerDetailData } from "@/server/customers";
import type { InviteActionState } from "@/lib/invite-action-state";
import CustomerTabPanel from "./CustomerTabPanel";
import { CUSTOMER_INSET, CUSTOMER_MUTED } from "./customerStyles";

type PortalTabProps = {
  customerId: string;
  contacts: CustomerDetailData["customer"]["contacts"];
  portalUsers: CustomerDetailData["portalUsers"];
  office: boolean;
  portalError: string | null;
  createPortalUser: (
    state: InviteActionState,
    formData: FormData,
  ) => Promise<InviteActionState>;
  setPortalUserActive: (formData: FormData) => Promise<void>;
  savePortalDelegation: (formData: FormData) => Promise<void>;
  resendPortalInvite: (
    state: InviteActionState,
    formData: FormData,
  ) => Promise<InviteActionState>;
};

export default async function CustomerPortalTab({
  customerId,
  contacts,
  portalUsers,
  office,
  portalError,
  createPortalUser,
  setPortalUserActive,
  savePortalDelegation,
  resendPortalInvite,
}: PortalTabProps) {
  const t = await getTranslations("common");
  const inviteLabels = {
    ready: t("customers.portal.inviteReady", { name: "{name}" }),
    sent: t("customers.portal.inviteSent"),
    manual: t("customers.portal.inviteManual"),
    copy: t("customers.portal.copyLink"),
    error: t("customers.portal.inviteFailed"),
  };

  if (!office) return null;

  return (
    <CustomerTabPanel
      title={
        <>
          <Icon name="shield" className="h-4 w-4 shrink-0" />
          {t("customers.portal.title")}
        </>
      }
      description={t("customers.portal.description")}
    >
      {portalError && (
        <ErrorBanner message={portalError} autoFocus={false} />
      )}

      {contacts.length > 0 && (
        <div className="space-y-2">
          <div>
            <h3 className="type-title-3 text-[var(--ink,#101310)]">
              {t("customers.portal.delegation.title")}
            </h3>
            <p className={`type-meta mt-1 ${CUSTOMER_MUTED}`}>
              {t("customers.portal.delegation.description")}
            </p>
          </div>
          {contacts.map((contact) => {
            const delegation = contact.portalDelegation;
            const value = (flag: keyof NonNullable<typeof delegation>) =>
              delegation ? Boolean(delegation[flag]) : true;
            return (
              <form
                key={contact.id}
                action={savePortalDelegation}
                className={`${CUSTOMER_INSET} space-y-3 p-3`}
              >
                <input type="hidden" name="contactId" value={contact.id} />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="type-ui text-[var(--ink,#101310)]">
                    {contact.name}
                    {contact.role ? (
                      <span className={`type-meta ml-1 font-normal ${CUSTOMER_MUTED}`}>
                        ({contact.role})
                      </span>
                    ) : null}
                  </p>
                  {!delegation && (
                    <StatusBadge
                      status="OPEN"
                      label={t("customers.portal.delegation.fullAccessFallback")}
                    />
                  )}
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {(
                    [
                      "isActive",
                      "canBook",
                      "canViewDocuments",
                      "canViewContracts",
                      "canViewEquipment",
                    ] as const
                  ).map((key) => (
                    <label
                      key={key}
                      className="type-ui flex min-h-11 items-center gap-2 rounded-[10px] border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-2 py-1.5 text-[var(--ink,#101310)]"
                    >
                      <input
                        type="checkbox"
                        name={key}
                        value="true"
                        defaultChecked={value(key)}
                        className="h-4 w-4 shrink-0 accent-[var(--ink,#101310)]"
                      />
                      {t(`customers.portal.delegation.${key}`)}
                    </label>
                  ))}
                </div>
                <button
                  type="submit"
                  className={`${buttonClassName({ variant: "secondary" })} w-full`}
                >
                  {t("customers.portal.delegation.save")}
                </button>
              </form>
            );
          })}
        </div>
      )}

      {contacts.length === 0 ? (
        <EmptyState
          variant="plain"
          title={t("customers.portal.addContactFirst")}
        />
      ) : (
        <InviteActionForm
          action={createPortalUser}
          formClassName={`${CUSTOMER_INSET} space-y-3 p-3 sm:p-4`}
          submitLabel={t("customers.portal.createAndInvite")}
          buttonClassName={`${buttonClassName({ variant: "secondary" })} w-full`}
          labels={inviteLabels}
        >
          <input type="hidden" name="customerId" value={customerId} />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field id="portal-user-name" label={t("customers.portal.name")} required>
              <Input
                id="portal-user-name"
                type="text"
                name="name"
                required
                placeholder={t("customers.portal.namePlaceholder")}
              />
            </Field>
            <Field
              id="portal-user-email"
              label={t("customers.portal.email")}
              required
            >
              <Input
                id="portal-user-email"
                type="email"
                name="email"
                required
                placeholder={t("customers.portal.emailPlaceholder")}
              />
            </Field>
          </div>
          <Field
            id="portal-user-contact"
            label={t("customers.portal.contact")}
            required
          >
            <Select
              id="portal-user-contact"
              name="contactId"
              required
              defaultValue=""
            >
              <option value="">{t("customers.portal.chooseContact")}</option>
              {contacts.map((contact) => (
                <option key={contact.id} value={contact.id}>
                  {contact.name}
                  {contact.role ? ` (${contact.role})` : ""}
                </option>
              ))}
            </Select>
          </Field>
        </InviteActionForm>
      )}

      {portalUsers.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-[var(--line,#dedcd1)]">
          {portalUsers.map((u) => {
            const hasPendingInvite =
              !!u.resetToken &&
              !!u.resetTokenExpiry &&
              u.resetTokenExpiry > new Date();
            return (
              <div
                key={u.id}
                className="flex flex-col justify-between gap-3 border-b border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] p-3 last:border-0 sm:flex-row sm:items-center"
              >
                <div className="min-w-0">
                  <p className="type-ui text-[var(--ink,#101310)]">
                    {u.name || t("customers.portal.noName")}
                  </p>
                  <p className={`type-meta truncate ${CUSTOMER_MUTED}`}>
                    {u.email}
                    {u.contact ? ` • ${u.contact.name}` : ""}
                  </p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    <StatusBadge
                      status={u.isActive ? "IN_PROGRESS" : "WAITING"}
                      label={
                        u.isActive
                          ? t("customers.portal.active")
                          : t("customers.portal.inactive")
                      }
                    />
                    {!u.password && (
                      <StatusBadge
                        status="OPEN"
                        label={t("customers.portal.missingPassword")}
                      />
                    )}
                    {hasPendingInvite && (
                      <StatusBadge
                        status="PLANNED"
                        label={t("customers.portal.invited")}
                      />
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <InviteActionForm
                    action={resendPortalInvite}
                    wrapperClassName="contents"
                    submitLabel={
                      <>
                        <Icon name="route" className="h-3.5 w-3.5 shrink-0" />
                        {t("customers.portal.newLink")}
                      </>
                    }
                    buttonClassName={buttonClassName({
                      variant: "secondary",
                      size: "sm",
                    })}
                    bannerClassName="w-full rounded-xl border border-[color-mix(in_srgb,var(--success-text,#283509)_22%,transparent)] bg-[var(--success-surface,#eef7d6)] p-3 text-xs text-[var(--success-text,#283509)]"
                    labels={inviteLabels}
                  >
                    <input type="hidden" name="customerId" value={customerId} />
                    <input type="hidden" name="id" value={u.id} />
                  </InviteActionForm>
                  <form action={setPortalUserActive}>
                    <input type="hidden" name="customerId" value={customerId} />
                    <input type="hidden" name="id" value={u.id} />
                    <input
                      type="hidden"
                      name="active"
                      value={u.isActive ? "false" : "true"}
                    />
                    <button
                      type="submit"
                      className={buttonClassName({
                        variant: "secondary",
                        size: "sm",
                      })}
                    >
                      {u.isActive
                        ? t("customers.portal.deactivate")
                        : t("customers.portal.activate")}
                    </button>
                  </form>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </CustomerTabPanel>
  );
}
