import Icon from "@/components/icons";
import SubmitButton from "@/components/SubmitButton";
import EmptyState from "@/components/EmptyState";
import { Field, Input } from "@/components/ui";
import { buttonClassName } from "@/components/ui/Button";
import { getTranslations } from "next-intl/server";
import type { CustomerDetailData } from "@/server/customers";
import CustomerTabPanel from "./CustomerTabPanel";
import CustomerContactCard from "./CustomerContactCard";
import { CUSTOMER_INSET } from "./customerStyles";

type ContactsTabProps = {
  customerId: string;
  contacts: CustomerDetailData["customer"]["contacts"];
  office: boolean;
  isAdmin: boolean;
  addContact: (formData: FormData) => Promise<void>;
  updateContact: (formData: FormData) => Promise<void>;
  deleteContact: (formData: FormData) => Promise<void>;
};

export default async function CustomerContactsTab({
  contacts,
  office,
  isAdmin,
  addContact,
  updateContact,
  deleteContact,
}: ContactsTabProps) {
  const t = await getTranslations("common");

  return (
    <CustomerTabPanel
      title={
        <>
          <Icon name="user" className="h-4 w-4 shrink-0" />
          {t("customers.contacts.title")}
        </>
      }
      description={t("customers.contacts.description")}
    >
      {/* Skjema for ny kontaktperson – kun kontor/admin */}
      {office && (
        <form
          action={addContact}
          className={`${CUSTOMER_INSET} space-y-3 p-3 sm:p-4`}
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field id="contact-name" label={t("customers.contacts.name")} required>
              <Input
                id="contact-name"
                type="text"
                name="name"
                required
                placeholder={t("customers.contacts.namePlaceholder")}
              />
            </Field>
            <Field id="contact-role" label={t("customers.contacts.role")}>
              <Input
                id="contact-role"
                type="text"
                name="role"
                placeholder={t("customers.contacts.rolePlaceholder")}
              />
            </Field>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field id="contact-email" label={t("customers.contacts.email")}>
              <Input
                id="contact-email"
                type="email"
                name="email"
                placeholder={t("customers.contacts.emailPlaceholder")}
              />
            </Field>
            <Field id="contact-phone" label={t("customers.contacts.phone")}>
              <Input
                id="contact-phone"
                type="tel"
                name="phone"
                placeholder="+47 900 00 000"
              />
            </Field>
          </div>
          <SubmitButton
            className={`${buttonClassName({ variant: "secondary" })} w-full`}
          >
            {t("customers.contacts.add")}
          </SubmitButton>
        </form>
      )}

      {contacts.length === 0 ? (
        <EmptyState variant="plain" title={t("customers.contacts.empty")} />
      ) : (
        <div className="space-y-2">
          {contacts.map((contact) => (
            <CustomerContactCard
              key={contact.id}
              contact={contact}
              onUpdate={updateContact}
              onDelete={deleteContact}
              readOnly={!office}
              canDelete={isAdmin}
            />
          ))}
        </div>
      )}
    </CustomerTabPanel>
  );
}
