"use client";

import { useRef, useState } from "react";
import Field from "@/components/ui/Field";
import Select from "@/components/ui/Select";

export type CustomerContactOption = {
  id: string;
  name: string;
  customerNumber?: string | null;
};

export type ContactOption = {
  id: string;
  name: string;
  role?: string | null;
  customerId: string;
};

type Labels = {
  customer: string;
  chooseCustomer: string;
  contact: string;
  noContact: string;
  loadingContacts: string;
  noContacts: string;
};

/**
 * Kunde- og kontaktvelger med hard kundescoping.
 *
 * Kontaktfeltet rendres først når en kunde er valgt. Kontaktene hentes fra
 * `/api/kunder/kontakter?customerId=...` og filtreres på nytt i klienten, slik
 * at en kontakt fra en annen kunde aldri kan vises eller sendes inn.
 */
export default function CustomerContactSelect({
  customers,
  defaultCustomerId = "",
  defaultContactId = "",
  initialContacts = [],
  labels,
}: {
  customers: CustomerContactOption[];
  defaultCustomerId?: string;
  defaultContactId?: string;
  initialContacts?: ContactOption[];
  labels: Labels;
}) {
  const [customerId, setCustomerId] = useState(defaultCustomerId);
  const [contacts, setContacts] = useState<ContactOption[]>(() =>
    initialContacts.filter(
      (contact) => contact.customerId === defaultCustomerId,
    ),
  );
  const [contactId, setContactId] = useState(() =>
    initialContacts.some(
      (contact) =>
        contact.customerId === defaultCustomerId &&
        contact.id === defaultContactId,
    )
      ? defaultContactId
      : "",
  );
  const [loading, setLoading] = useState(false);
  const requestRef = useRef(0);

  function changeCustomer(nextCustomerId: string) {
    setCustomerId(nextCustomerId);
    setContactId("");
    setContacts([]);
    if (!nextCustomerId) {
      setLoading(false);
      return;
    }

    const requestId = requestRef.current + 1;
    requestRef.current = requestId;
    setLoading(true);
    fetch(`/api/kunder/kontakter?customerId=${encodeURIComponent(nextCustomerId)}`, {
      credentials: "same-origin",
      headers: { accept: "application/json" },
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("contacts");
        const payload = (await response.json()) as {
          contacts?: ContactOption[];
        };
        return Array.isArray(payload.contacts) ? payload.contacts : [];
      })
      .then((next) => {
        if (requestRef.current !== requestId) return;
        const own = next.filter(
          (contact) => contact.customerId === nextCustomerId,
        );
        setContacts(own);
        setContactId("");
      })
      .catch(() => {
        if (requestRef.current !== requestId) return;
        // Feil skal aldri falle tilbake til en ufiltrert kontaktliste.
        setContacts([]);
        setContactId("");
      })
      .finally(() => {
        if (requestRef.current === requestId) setLoading(false);
      });
  }

  return (
    <>
      <Field label={labels.customer} required>
        <Select
          name="customerId"
          value={customerId}
          onChange={(event) => changeCustomer(event.target.value)}
          required
        >
          <option value="">{labels.chooseCustomer}</option>
          {customers.map((customer) => (
            <option key={customer.id} value={customer.id}>
              {customer.name}
              {customer.customerNumber ? ` · ${customer.customerNumber}` : ""}
            </option>
          ))}
        </Select>
      </Field>

      {customerId ? (
        loading ? (
          <Field label={labels.contact}>
            <Select disabled aria-busy="true">
              <option>{labels.loadingContacts}</option>
            </Select>
          </Field>
        ) : contacts.length === 0 ? (
          <div>
            <span className="type-eyebrow block text-[var(--ink,#101310)]">
              {labels.contact}
            </span>
            <p className="type-meta mt-1.5 text-[var(--muted,#62685f)]">
              {labels.noContacts}
            </p>
            <input type="hidden" name="contactId" value="" />
          </div>
        ) : (
          <Field label={labels.contact}>
            <Select
              name="contactId"
              value={contactId}
              onChange={(event) => setContactId(event.target.value)}
            >
              <option value="">{labels.noContact}</option>
              {contacts.map((contact) => (
                <option key={contact.id} value={contact.id}>
                  {contact.name}
                  {contact.role ? ` · ${contact.role}` : ""}
                </option>
              ))}
            </Select>
          </Field>
        )
      ) : null}
    </>
  );
}
