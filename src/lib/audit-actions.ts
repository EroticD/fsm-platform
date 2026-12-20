/**
 * Oversetter revisjonsloggens handlingsstrenger ved visning.
 *
 * Handlingsfeltet i `AuditLog` er lagret som ferdig norsk tekst, med tittel,
 * navn og antall flettet inn. Vi endrer ikke lagrede rader (det ville krevd en
 * migrering og gjort eldre logger uleselige), men gjenkjenner de stabile
 * mønstrene fra tjenestelaget og oversetter dem ved render. Ukjente handlinger
 * faller tilbake til den lagrede teksten, slik at historikken alltid vises.
 *
 * i18n-ignore-file: de norske strengene under er mønstre som matches mot
 * lagrede data, ikke UI-tekst.
 */
export type AuditTranslator = (
  key: string,
  values?: Record<string, string | number>,
) => string;

type Rule = {
  pattern: RegExp;
  translate: (match: RegExpExecArray, t: AuditTranslator) => string;
};

const rules: Rule[] = [
  // ------------------------------------------------------------------ oppdrag
  {
    pattern:
      /^(?:Kontoret|Montør) endret status til: (OPEN|PENDING|PLANNED|WAITING|IN_PROGRESS|COMPLETED|CANCELLED)$/,
    translate: (m, t) => {
      const statusKeys: Record<string, string> = {
        OPEN: "orders.detail.statusOpen",
        PENDING: "orders.detail.statusPending",
        PLANNED: "orders.detail.statusPlanned",
        WAITING: "orders.detail.statusWaiting",
        IN_PROGRESS: "orders.detail.statusInProgress",
        COMPLETED: "orders.detail.statusCompleted",
        CANCELLED: "orders.detail.statusCancelled",
      };
      return t("auditActions.workOrder.statusChanged", {
        status: t(statusKeys[m[1]] ?? m[1]),
      });
    },
  },
  {
    pattern: /^Kontoret opprettet nytt oppdrag: (.*)$/,
    translate: (m, t) => t("auditActions.workOrder.created", { title: m[1] }),
  },
  {
    pattern: /^Oppdaterte oppdraget: (.*)$/,
    translate: (m, t) => t("auditActions.workOrder.updated", { title: m[1] }),
  },
  {
    pattern: /^Endret dato til (.*)$/,
    translate: (m, t) =>
      t("auditActions.workOrder.dateChanged", { range: m[1] }),
  },
  {
    pattern: /^La til en sjekkliste på oppdraget$/,
    translate: (_m, t) => t("auditActions.workOrder.checklistAdded"),
  },
  {
    pattern: /^La til kommentar: "(.*)"$/,
    translate: (m, t) =>
      t("auditActions.workOrder.commentAdded", { snippet: m[1] }),
  },
  {
    pattern: /^Oppdaterte tags: (.*)$/,
    translate: (m, t) =>
      t("auditActions.workOrder.tagsUpdated", { tags: m[1] }),
  },
  {
    pattern: /^Valgte kontaktperson: (.*)$/,
    translate: (m, t) =>
      t("auditActions.workOrder.contactSelected", { name: m[1] }),
  },
  {
    pattern: /^Fjernet kontaktpersonen fra oppdraget$/,
    translate: (_m, t) => t("auditActions.workOrder.contactRemoved"),
  },
  {
    pattern: /^La til kontaktperson: (.*)$/,
    translate: (m, t) => t("auditActions.contact.created", { name: m[1] }),
  },
  {
    pattern: /^La til (.+) som montør$/,
    translate: (m, t) =>
      t("auditActions.workOrder.technicianAdded", { name: m[1] }),
  },
  {
    pattern: /^La til (.+) på oppdraget$/,
    translate: (m, t) =>
      t("auditActions.workOrder.personAdded", { name: m[1] }),
  },
  {
    pattern: /^Fjernet (.+) fra oppdraget$/,
    translate: (m, t) =>
      t("auditActions.workOrder.personRemoved", { name: m[1] }),
  },
  {
    pattern: /^Klonet oppdraget «(.*)» til nytt oppdrag$/,
    translate: (m, t) => t("auditActions.workOrder.cloned", { title: m[1] }),
  },
  {
    pattern: /^Slo på bevaringsplikt for oppdraget «(.*)»$/,
    translate: (m, t) =>
      t("auditActions.workOrder.legalHoldOn", { title: m[1] }),
  },
  {
    pattern:
      /^Slo av bevaringsplikt for oppdraget «(.*)» \(rapporter beholder sin egen bevaringsplikt\)$/,
    translate: (m, t) =>
      t("auditActions.workOrder.legalHoldOff", { title: m[1] }),
  },
  {
    pattern: /^Slo på bevaringsplikt for rapporten «(.*)»$/,
    translate: (m, t) =>
      t("auditActions.workOrder.reportLegalHoldOn", { name: m[1] }),
  },
  {
    pattern: /^Slo av bevaringsplikt for rapporten «(.*)»$/,
    translate: (m, t) =>
      t("auditActions.workOrder.reportLegalHoldOff", { name: m[1] }),
  },
  {
    pattern:
      /^Slettet oppdraget «(.*)»(?: \((.*)\))? \(myk sletting – kan gjenopprettes\)$/,
    translate: (m, t) =>
      t("auditActions.workOrder.deleted", {
        title: m[1],
        customer: m[2] || "none",
      }),
  },
  {
    pattern: /^Gjenopprettet oppdraget «(.*)»$/,
    translate: (m, t) => t("auditActions.workOrder.restored", { title: m[1] }),
  },

  // ------------------------------------------------------------------ visitt
  {
    pattern: /^Opprettet visitt: (.*) \((.*)\)$/,
    translate: (m, t) =>
      t("auditActions.visit.created", { title: m[1], range: m[2] }),
  },
  {
    pattern: /^Oppdaterte visitten: (.*) \((.*)\)$/,
    translate: (m, t) =>
      t("auditActions.visit.updated", { title: m[1], range: m[2] }),
  },
  {
    pattern: /^Flyttet visitt: (.*) \((.*)\)$/,
    translate: (m, t) =>
      t("auditActions.visit.moved", { title: m[1], range: m[2] }),
  },
  {
    pattern: /^Tildelte montør: (.*)$/,
    translate: (m, t) => t("auditActions.visit.assigned", { names: m[1] }),
  },
  {
    pattern: /^Fjernet montør: (.*)$/,
    translate: (m, t) => t("auditActions.visit.unassigned", { names: m[1] }),
  },
  {
    pattern:
      /^Endret visittstatus: (PLANNED|ASSIGNED|EN_ROUTE|ON_SITE|DONE|CANCELLED) → (PLANNED|ASSIGNED|EN_ROUTE|ON_SITE|DONE|CANCELLED)$/,
    translate: (m, t) => {
      const statusKeys: Record<string, string> = {
        PLANNED: "visits.status.planned",
        ASSIGNED: "visits.status.assigned",
        EN_ROUTE: "visits.status.enRoute",
        ON_SITE: "visits.status.onSite",
        DONE: "visits.status.done",
        CANCELLED: "visits.status.cancelled",
      };
      return t("auditActions.visit.statusChanged", {
        from: t(statusKeys[m[1]] ?? m[1]),
        to: t(statusKeys[m[2]] ?? m[2]),
      });
    },
  },
  {
    pattern: /^Slettet visitt: (.*) \((.*)\)$/,
    translate: (m, t) =>
      t("auditActions.visit.deleted", { title: m[1], range: m[2] }),
  },

  // ----------------------------------------------------------------- rapport
  {
    pattern: /^Kundens kvittering ble trukket tilbake ved ny innsending$/,
    translate: (_m, t) =>
      t("auditActions.report.acknowledgementWithdrawnResubmit"),
  },
  {
    pattern: /^Kundens kvittering ble trukket tilbake ved opplåsing$/,
    translate: (_m, t) =>
      t("auditActions.report.acknowledgementWithdrawnUnlock"),
  },
  {
    pattern: /^Tildelte rapportnummer (.*)$/,
    translate: (m, t) =>
      t("auditActions.report.numberAssigned", { number: m[1] }),
  },
  {
    pattern:
      /^Opprettet automatisk utbedringsoppdrag for (\d+) avvik fra rapporten «(.*)»$/,
    translate: (m, t) =>
      t("auditActions.report.remediationCreated", {
        count: Number(m[1]),
        name: m[2],
      }),
  },
  {
    pattern: /^Låste rapporten igjen$/,
    translate: (_m, t) => t("auditActions.report.locked"),
  },
  {
    pattern:
      /^Låste opp rapporten slik at den kan rettes \(sporbarhet: endringer logges\)$/,
    translate: (_m, t) => t("auditActions.report.unlocked"),
  },
  {
    pattern:
      /^(Rapport oppdatert|Kontoret fylte ut skjema|Montør fylte ut skjema): (.*) \((.*)\) – rapporten låses automatisk$/,
    translate: (m, t) => {
      const baseKey =
        m[1] === "Rapport oppdatert"
          ? "auditActions.report.savedUpdated"
          : m[1] === "Kontoret fylte ut skjema"
            ? "auditActions.report.savedOffice"
            : "auditActions.report.savedTechnician";
      const details = /^(?:(\d+) enheter?|uten enheter)(?:, (avvik|godkjent))?$/.exec(
        m[3],
      );
      if (!details) {
        return t(baseKey, { title: m[2], details: m[3] });
      }
      const units = details[1]
        ? t("auditActions.report.units", { count: Number(details[1]) })
        : t("auditActions.report.noUnits");
      const status =
        details[2] === "avvik"
          ? t("auditActions.report.deviation")
          : details[2] === "godkjent"
            ? t("auditActions.report.approved")
            : null;
      return t(baseKey, {
        title: m[2],
        details: status ? `${units}, ${status}` : units,
      });
    },
  },

  // ------------------------------------------------------------------ kunde
  {
    pattern: /^Opprettet kunde: (.*)$/,
    translate: (m, t) => t("auditActions.customer.created", { name: m[1] }),
  },
  {
    pattern: /^Endret kundeinformasjon: (.*)$/,
    translate: (m, t) => t("auditActions.customer.updated", { name: m[1] }),
  },
  {
    pattern: /^Endret kontaktperson: (.*)$/,
    translate: (m, t) => t("auditActions.contact.updated", { name: m[1] }),
  },
  {
    pattern: /^Slettet kontaktperson: (.*)$/,
    translate: (m, t) => t("auditActions.contact.deleted", { name: m[1] }),
  },
  {
    pattern: /^La til enhet: (.*?)(?: \(SN: (.*)\))?$/,
    translate: (m, t) =>
      t("auditActions.unit.added", { model: m[1], serial: m[2] || "none" }),
  },
  {
    pattern: /^Oppdaterte enhet: (.*?)(?: \(SN: (.*)\))?$/,
    translate: (m, t) =>
      t("auditActions.unit.updated", { model: m[1], serial: m[2] || "none" }),
  },
  {
    pattern: /^Slettet enhet: (.*?)(?: \(SN: (.*)\))?$/,
    translate: (m, t) =>
      t("auditActions.unit.deleted", { model: m[1], serial: m[2] || "none" }),
  },
  {
    pattern: /^Opprettet serviceavtale: (.*) \((.*)\)$/,
    translate: (m, t) =>
      t("auditActions.contract.created", {
        title: m[1],
        interval: m[2],
      }),
  },
  {
    pattern: /^Aktiverte serviceavtale: (.*)$/,
    translate: (m, t) =>
      t("auditActions.contract.activated", { title: m[1] }),
  },
  {
    pattern: /^Pauset serviceavtale: (.*)$/,
    translate: (m, t) => t("auditActions.contract.paused", { title: m[1] }),
  },
  {
    pattern: /^Slettet serviceavtale: (.*)$/,
    translate: (m, t) =>
      t("auditActions.contract.deleted", { title: m[1] }),
  },
  {
    pattern: /^La ved fil: (.*)$/,
    translate: (m, t) => t("auditActions.attachment.added", { name: m[1] }),
  },
  {
    pattern: /^Slettet vedlegg: (.*)$/,
    translate: (m, t) =>
      t("auditActions.attachment.deleted", { name: m[1] }),
  },
  {
    pattern:
      /^Slettet kunden «(.*)» \(myk sletting – kan gjenopprettes\)$/,
    translate: (m, t) => t("auditActions.customer.deleted", { name: m[1] }),
  },
  {
    pattern: /^Gjenopprettet kunden «(.*)»$/,
    translate: (m, t) => t("auditActions.customer.restored", { name: m[1] }),
  },


  // Eldre handlinger som fortsatt finnes i lagrede rader.
  {
    pattern: /^Fullførte oppdrag$/,
    translate: (_m, t) => t("auditActions.workOrder.completed"),
  },
  {
    pattern: /^Signerte rapport$/,
    translate: (_m, t) => t("auditActions.report.signed"),
  },
  {
    pattern: /^Endret status$/,
    translate: (_m, t) => t("auditActions.workOrder.statusGeneric"),
  },
  {
    pattern: /^Oppdatert$/,
    translate: (_m, t) => t("auditActions.workOrder.updatedGeneric"),
  },
  {
    pattern: /^Endret kunde$/,
    translate: (_m, t) => t("auditActions.customer.updatedGeneric"),
  },

  // --------------------------------------------------------------- innlogging
  {
    pattern: /^Logget inn$/,
    translate: (_m, t) => t("auditActions.auth.login"),
  },
  {
    pattern: /^Logget inn med gjenopprettingskode$/,
    translate: (_m, t) => t("auditActions.auth.loginRecovery"),
  },
  {
    pattern: /^Tilbakestilte passord med e-postlenke$/,
    translate: (_m, t) => t("auditActions.auth.passwordReset"),
  },
  {
    pattern: /^2FA: feilet verifisering$/,
    translate: (_m, t) => t("auditActions.security.twoFactorFailed"),
  },
  {
    pattern: /^2FA: oppsett utløpt$/,
    translate: (_m, t) => t("auditActions.security.twoFactorSetupExpired"),
  },
  {
    pattern: /^Startet oppsett av to-trinns verifisering$/,
    translate: (_m, t) => t("auditActions.security.twoFactorSetupStarted"),
  },
  {
    pattern: /^Avbrøt oppsett av to-trinns verifisering$/,
    translate: (_m, t) => t("auditActions.security.twoFactorSetupCancelled"),
  },
  {
    pattern: /^Slå på to-trinns verifisering$/,
    translate: (_m, t) => t("auditActions.security.twoFactorEnabled"),
  },
  {
    pattern: /^Slå av to-trinns verifisering$/,
    translate: (_m, t) => t("auditActions.security.twoFactorDisabled"),
  },
  {
    pattern: /^Genererte nye gjenopprettingskoder for to-trinns verifisering$/,
    translate: (_m, t) => t("auditActions.security.twoFactorRecoveryRegenerated"),
  },
  {
    pattern: /^Tilbaketstilte to-trinns verifisering for (.*)$/,
    translate: (m, t) =>
      t("auditActions.security.twoFactorReset", { name: m[1] }),
  },
  {
    pattern: /^2FA: påkrevd oppsett startet$/,
    translate: (_m, t) => t("auditActions.security.twoFactorRequiredStarted"),
  },
  {
    pattern: /^2FA: startet påkrevd oppsett$/,
    translate: (_m, t) =>
      t("auditActions.security.twoFactorRequiredEnrollmentStarted"),
  },
  {
    pattern: /^2FA: fullførte påkrevd oppsett$/,
    translate: (_m, t) => t("auditActions.security.twoFactorRequiredCompleted"),
  },
  {
    pattern: /^Logget inn med påkrevd 2FA$/,
    translate: (_m, t) => t("auditActions.security.loginRequiredTwoFactor"),
  },
  {
    pattern: /^2FA: break-glass nullstilte to-trinns verifisering$/,
    translate: (_m, t) => t("auditActions.security.twoFactorBreakGlass"),
  },
  {
    pattern: /^Opprettet API-nøkkel: (.*) \((.*)…\)$/,
    translate: (m, t) =>
      t("auditActions.security.apiKeyCreated", {
        name: m[1],
        prefix: m[2],
      }),
  },
  {
    pattern: /^Tilbakekalte API-nøkkel: (.*) \((.*)…\)$/,
    translate: (m, t) =>
      t("auditActions.security.apiKeyRevoked", {
        name: m[1],
        prefix: m[2],
      }),
  },
  {
    pattern: /^Rotert API-nøkkel: (.*) \((.*)… → (.*)…\)$/,
    translate: (m, t) =>
      t("auditActions.security.apiKeyRotated", {
        name: m[1],
        oldPrefix: m[2],
        newPrefix: m[3],
      }),
  },

  // -------------------------------------------------------------------- brukere
  {
    pattern: /^Opprettet bruker: (.*) \((.*)\)$/,
    translate: (m, t) =>
      t("auditActions.users.created", { name: m[1], role: m[2] }),
  },
  {
    pattern: /^Opprettet kundeportalbruker: (.*) \((.*)\)$/,
    translate: (m, t) =>
      t("auditActions.users.portalCreated", { name: m[1], email: m[2] }),
  },
  {
    pattern: /^Aktiverte bruker: (.*)$/,
    translate: (m, t) => t("auditActions.users.activated", { name: m[1] }),
  },
  {
    pattern: /^Deaktiverte bruker: (.*)$/,
    translate: (m, t) => t("auditActions.users.deactivated", { name: m[1] }),
  },
  {
    pattern: /^Aktiverte kundeportalbruker: (.*)$/,
    translate: (m, t) =>
      t("auditActions.users.portalActivated", { name: m[1] }),
  },
  {
    pattern: /^Deaktiverte kundeportalbruker: (.*)$/,
    translate: (m, t) =>
      t("auditActions.users.portalDeactivated", { name: m[1] }),
  },
  {
    pattern: /^Endret avdeling for (.*) til (.*)$/,
    translate: (m, t) =>
      t("auditActions.users.departmentChanged", {
        name: m[1],
        department: m[2],
      }),
  },
  {
    pattern: /^Endret rolle for (.*) til (.*)$/,
    translate: (m, t) =>
      t("auditActions.users.roleChanged", { name: m[1], role: m[2] }),
  },
  {
    pattern: /^Endret telefonnummer for (.*)$/,
    translate: (m, t) => t("auditActions.users.phoneChanged", { name: m[1] }),
  },
  {
    pattern: /^Genererte ny invitasjonslenke for: (.*)$/,
    translate: (m, t) =>
      t("auditActions.users.invitationCreated", { name: m[1] }),
  },
  {
    pattern: /^Sendte ny invitasjonslenke til kundeportalbruker: (.*)$/,
    translate: (m, t) =>
      t("auditActions.users.invitationResent", { name: m[1] }),
  },
  {
    pattern: /^Slettet bruker: (.*)$/,
    translate: (m, t) => t("auditActions.users.deleted", { name: m[1] }),
  },
  {
    pattern: /^Tilbakestilte rettigheter til rollen for (.*)$/,
    translate: (m, t) =>
      t("auditActions.users.permissionsReset", { name: m[1] }),
  },

  // ------------------------------------------------------------------ avdelinger
  {
    pattern: /^Opprettet avdeling: (.*)$/,
    translate: (m, t) => t("auditActions.departments.created", { name: m[1] }),
  },
  {
    pattern: /^Oppdaterte avdeling: (.*) → (.*)$/,
    translate: (m, t) =>
      t("auditActions.departments.updated", { from: m[1], to: m[2] }),
  },
  {
    pattern: /^Aktiverte avdeling: (.*)$/,
    translate: (m, t) =>
      t("auditActions.departments.activated", { name: m[1] }),
  },
  {
    pattern: /^Deaktiverte avdeling: (.*)$/,
    translate: (m, t) =>
      t("auditActions.departments.deactivated", { name: m[1] }),
  },
  {
    pattern: /^Satte (.*) som standardavdeling$/,
    translate: (m, t) =>
      t("auditActions.departments.defaultChanged", { name: m[1] }),
  },

  // ---------------------------------------------------------------------- roller
  {
    pattern: /^Opprettet rolle: (.*) \((\d+) rettigheter\)$/,
    translate: (m, t) =>
      t("auditActions.roles.created", { label: m[1], count: Number(m[2]) }),
  },
  {
    pattern: /^Oppdaterte rolle: (.*) → (.*) \((\d+) rettigheter\)$/,
    translate: (m, t) =>
      t("auditActions.roles.updated", {
        from: m[1],
        to: m[2],
        count: Number(m[3]),
      }),
  },
  {
    pattern: /^Slettet rolle: (.*)$/,
    translate: (m, t) => t("auditActions.roles.deleted", { label: m[1] }),
  },

  // ------------------------------------------------------------------ dokumenter
  {
    pattern: /^Lastet opp dokument: (.*)$/,
    translate: (m, t) => t("auditActions.documents.uploaded", { title: m[1] }),
  },
  {
    pattern: /^Oppdaterte dokument: (.*)$/,
    translate: (m, t) => t("auditActions.documents.updated", { title: m[1] }),
  },
  {
    pattern: /^Gjenopprettet dokumentet «(.*)»$/,
    translate: (m, t) => t("auditActions.documents.restored", { title: m[1] }),
  },
  {
    pattern: /^Gjenopprettet tidligere versjon av dokument: (.*)$/,
    translate: (m, t) =>
      t("auditActions.documents.versionRestored", { title: m[1] }),
  },
  {
    pattern: /^Reindekserte dokumentet for fulltekst-søk$/,
    translate: (_m, t) => t("auditActions.documents.reindexed"),
  },
  {
    pattern: /^Slettet dokumentet «(.*)» \(myk sletting – kan gjenopprettes\)$/,
    translate: (m, t) => t("auditActions.documents.deleted", { title: m[1] }),
  },
  {
    pattern: /^Opprettet mappe: (.*)$/,
    translate: (m, t) =>
      t("auditActions.documents.folderCreated", { name: m[1] }),
  },
  {
    pattern: /^Flyttet mappen: (.*)$/,
    translate: (m, t) =>
      t("auditActions.documents.folderMoved", { name: m[1] }),
  },
  {
    pattern: /^Ga mappen nytt navn: (.*) → (.*)$/,
    translate: (m, t) =>
      t("auditActions.documents.folderRenamed", { from: m[1], to: m[2] }),
  },
  {
    pattern: /^Slettet mappe: (.*)$/,
    translate: (m, t) =>
      t("auditActions.documents.folderDeleted", { name: m[1] }),
  },
  {
    pattern: /^La til tagger på dokumentet «(.*)»: (.*)$/,
    translate: (m, t) =>
      t("auditActions.documents.tagsAdded", { title: m[1], tags: m[2] }),
  },
  {
    pattern: /^Flyttet dokumentet «(.*)» til mappen (.*)$/,
    translate: (m, t) =>
      t("auditActions.documents.movedToFolder", {
        title: m[1],
        folder: m[2],
      }),
  },
  {
    pattern: /^Flyttet dokumentet «(.*)» til rot$/,
    translate: (m, t) =>
      t("auditActions.documents.movedToRoot", { title: m[1] }),
  },

  // ------------------------------------------------------------------ innstillinger
  {
    pattern: /^Oppdaterte merkevareinnstillinger: (.*)$/,
    translate: (m, t) =>
      t("auditActions.settings.brandingUpdated", { company: m[1] }),
  },
  {
    pattern: /^Oppdaterte kartinnstillinger$/,
    translate: (_m, t) => t("auditActions.settings.mapUpdated"),
  },
  {
    pattern: /^Opprettet sjekkliste: (.*)$/,
    translate: (m, t) =>
      t("auditActions.templates.created", { title: m[1] }),
  },
  {
    pattern: /^Slettet sjekkliste: (.*)$/,
    translate: (m, t) =>
      t("auditActions.templates.deleted", { title: m[1] }),
  },
  {
    pattern: /^Blokkerte sletting av sjekklisten «(.*)» fordi den er i bruk$/,
    translate: (m, t) =>
      t("auditActions.templates.deleteBlocked", { title: m[1] }),
  },
  {
    pattern: /^Opprettet tag: (.*)$/,
    translate: (m, t) => t("auditActions.templates.tagCreated", { name: m[1] }),
  },
  {
    pattern: /^Oppdaterte tag: (.*) -> (.*)$/,
    translate: (m, t) =>
      t("auditActions.templates.tagUpdated", { from: m[1], to: m[2] }),
  },
  {
    pattern: /^Slettet tag: (.*)$/,
    translate: (m, t) => t("auditActions.templates.tagDeleted", { name: m[1] }),
  },
  {
    pattern: /^Opprettet dokument-tag: (.*)$/,
    translate: (m, t) =>
      t("auditActions.documents.tagCreated", { name: m[1] }),
  },
  {
    pattern: /^Oppdaterte dokument-tag: (.*) -> (.*)$/,
    translate: (m, t) =>
      t("auditActions.documents.tagUpdated", { from: m[1], to: m[2] }),
  },
  {
    pattern: /^Slettet dokument-tag: (.*)$/,
    translate: (m, t) =>
      t("auditActions.documents.tagDeleted", { name: m[1] }),
  },

  // ------------------------------------------------------------------- bemanning
  {
    pattern: /^Opprettet kompetanse: (.*)$/,
    translate: (m, t) =>
      t("auditActions.workforce.skillCreated", { label: m[1] }),
  },
  {
    pattern: /^Endret kompetanse: (.*)$/,
    translate: (m, t) =>
      t("auditActions.workforce.skillUpdated", { label: m[1] }),
  },
  {
    pattern: /^Slettet kompetanse: (.*)$/,
    translate: (m, t) =>
      t("auditActions.workforce.skillDeleted", { label: m[1] }),
  },
  {
    pattern: /^Oppdaterte kompetanse for (.*)$/,
    translate: (m, t) =>
      t("auditActions.workforce.userSkillUpdated", { name: m[1] }),
  },
  {
    pattern: /^Registrerte fravær for (.*)$/,
    translate: (m, t) =>
      t("auditActions.workforce.absenceCreated", { name: m[1] }),
  },
  {
    pattern: /^Endret fravær for (.*)$/,
    translate: (m, t) =>
      t("auditActions.workforce.absenceUpdated", { name: m[1] }),
  },
  {
    pattern: /^Slettet fravær for (.*)$/,
    translate: (m, t) =>
      t("auditActions.workforce.absenceDeleted", { name: m[1] }),
  },
  {
    pattern: /^Endret arbeidstid for (.*)$/,
    translate: (m, t) =>
      t("auditActions.workforce.availabilityUpdated", { name: m[1] }),
  },

  // ------------------------------------------------------------------ kundeportal
  {
    pattern: /^Kunde booket nytt oppdrag: (.*)$/,
    translate: (m, t) =>
      t("auditActions.portal.bookingCreated", { title: m[1] }),
  },
  {
    pattern: /^Kunden ba om ny tid$/,
    translate: (_m, t) => t("auditActions.portal.rescheduleRequested"),
  },
  {
    pattern: /^Kunden kansellerte bestillingen$/,
    translate: (_m, t) => t("auditActions.portal.bookingCancelled"),
  },
  {
    pattern: /^Kunden kvitterte for rapporten$/,
    translate: (_m, t) => t("auditActions.report.acknowledged"),
  },
  {
    pattern: /^Opprettet gjentagende oppdrag fra serviceavtalen «(.*)»$/,
    translate: (m, t) =>
      t("auditActions.contract.recurringCreated", { title: m[1] }),
  },
  {
    pattern: /^Eksporterte kundepakke: (.*)$/,
    translate: (m, t) =>
      t("auditActions.customerTransfer.exported", { checksum: m[1] }),
  },
  {
    pattern: /^Lastet ned kundepakke: (.*)$/,
    translate: (m, t) =>
      t("auditActions.customerTransfer.downloaded", { checksum: m[1] }),
  },
  {
    pattern: /^Importerte kundepakke: (.*) \((\d+) kunder\)$/,
    translate: (m, t) =>
      t("auditActions.customerTransfer.imported", {
        checksum: m[1],
        count: m[2],
      }),
  },

  // ------------------------------------------------------------------- eksport
  {
    pattern: /^Eksporterte (\d+) fakturaer som CSV$/,
    translate: (m, t) =>
      t("auditActions.export.invoicesCsv", { count: Number(m[1]) }),
  },
  {
    pattern: /^Eksporterte egne oppdrag \((\d+) rader\) etter innsynsrett$/,
    translate: (m, t) =>
      t("auditActions.export.portalWorkOrders", { count: Number(m[1]) }),
  },
  {
    pattern:
      /^Eksporterte bevispakke for oppdraget «(.*)» \((\d+) filer, (\d+) manglende\)$/,
    translate: (m, t) =>
      t("auditActions.export.evidencePackage", {
        title: m[1],
        files: Number(m[2]),
        missing: Number(m[3]),
      }),
  },
  {
    pattern: /^Eksporterte (\d+) revisjonslogger som ZIP-arkiv$/,
    translate: (m, t) =>
      t("auditActions.export.auditLogZip", { count: Number(m[1]) }),
  },
  {
    pattern: /^Eksporterte lønnsomhetsrapport for ([^–]+)–([^–]+)$/,
    translate: (m, t) =>
      t("auditActions.export.profitabilityReport", {
        from: m[1],
        to: m[2],
      }),
  },
  {
    pattern: /^Eksporterte lønnsgrunnlag ([^–]+)–([^–]+)$/,
    translate: (m, t) =>
      t("auditActions.export.payrollBasis", { from: m[1], to: m[2] }),
  },

  // -------------------------------------------------------------- masseoperasjoner
  {
    pattern: /^Masseoperasjon: arkiverte kunden «(.*)»$/,
    translate: (m, t) =>
      t("auditActions.bulk.customerArchived", { name: m[1] }),
  },
  {
    pattern: /^Masseoperasjon: gjenopprettet kunden «(.*)»$/,
    translate: (m, t) =>
      t("auditActions.bulk.customerRestored", { name: m[1] }),
  },
  {
    pattern:
      /^Masseoperasjon: tildelte (.+) som ansvarlig for kunden «(.*)»$/,
    translate: (m, t) =>
      t("auditActions.bulk.customerAssigned", {
        technician: m[1],
        name: m[2],
      }),
  },
  {
    pattern: /^Masseoperasjon: arkiverte utstyret «(.*)»$/,
    translate: (m, t) =>
      t("auditActions.bulk.equipmentArchived", { name: m[1] }),
  },
  {
    pattern: /^Masseoperasjon: gjenopprettet utstyret «(.*)»$/,
    translate: (m, t) =>
      t("auditActions.bulk.equipmentRestored", { name: m[1] }),
  },
  {
    pattern:
      /^Masseoperasjon: endret status på utstyret «(.*)» til (ACTIVE|OUT_OF_SERVICE|RETIRED)$/,
    translate: (m, t) =>
      t("auditActions.bulk.equipmentStatusChanged", {
        name: m[1],
        status: t(`assets.status.${m[2]}`),
      }),
  },
  {
    pattern:
      /^Masseoperasjon: endret prioritet på utstyret «(.*)» til ([123])$/,
    translate: (m, t) =>
      t("auditActions.bulk.equipmentPriorityChanged", {
        name: m[1],
        priority: t(`assets.criticality.${m[2]}`),
      }),
  },
  {
    pattern: /^Masseoperasjon: arkiverte oppdraget «(.*)»$/,
    translate: (m, t) =>
      t("auditActions.bulk.workOrderArchived", { title: m[1] }),
  },
  {
    pattern: /^Masseoperasjon: gjenopprettet oppdraget «(.*)»$/,
    translate: (m, t) =>
      t("auditActions.bulk.workOrderRestored", { title: m[1] }),
  },
  {
    pattern:
      /^Masseoperasjon: tildelte (.+) som montør på oppdraget «(.*)»$/,
    translate: (m, t) =>
      t("auditActions.bulk.workOrderAssigned", {
        technician: m[1],
        title: m[2],
      }),
  },
  {
    pattern: /^Masseoperasjon: la til tags på oppdraget «(.*)»: (.*)$/,
    translate: (m, t) =>
      t("auditActions.bulk.workOrderTagsAdded", { title: m[1], tags: m[2] }),
  },
  {
    pattern: /^Masseoperasjon: fjernet tags fra oppdraget «(.*)»: (.*)$/,
    translate: (m, t) =>
      t("auditActions.bulk.workOrderTagsRemoved", {
        title: m[1],
        tags: m[2],
      }),
  },
  {
    pattern:
      /^Masseoperasjon: endret status på oppdraget «(.*)» til (OPEN|PENDING|PLANNED|WAITING|IN_PROGRESS|COMPLETED|CANCELLED)$/,
    translate: (m, t) => {
      const statusKeys: Record<string, string> = {
        OPEN: "orders.detail.statusOpen",
        PENDING: "orders.detail.statusPending",
        PLANNED: "orders.detail.statusPlanned",
        WAITING: "orders.detail.statusWaiting",
        IN_PROGRESS: "orders.detail.statusInProgress",
        COMPLETED: "orders.detail.statusCompleted",
        CANCELLED: "orders.detail.statusCancelled",
      };
      return t("auditActions.bulk.workOrderStatusChanged", {
        title: m[1],
        status: t(statusKeys[m[2]] ?? m[2]),
      });
    },
  },
  {
    pattern:
      /^Masseoperasjon avvist for (kunde|utstyr|oppdrag) «(.*)»: (.+)$/,
    translate: (m, t) => {
      const entityKeys: Record<string, string> = {
        kunde: "auditActions.bulk.entities.customer",
        utstyr: "auditActions.bulk.entities.equipment",
        oppdrag: "auditActions.bulk.entities.workOrder",
      };
      const reasonKeys: Record<string, string> = {
        not_found: "auditActions.bulk.reasons.not_found",
        forbidden: "auditActions.bulk.reasons.forbidden",
        legal_hold: "auditActions.bulk.reasons.legal_hold",
        locked: "auditActions.bulk.reasons.locked",
        not_archived: "auditActions.bulk.reasons.not_archived",
        invalid_technician: "auditActions.bulk.reasons.invalid_technician",
        unknown_tag: "auditActions.bulk.reasons.unknown_tag",
        conflict: "auditActions.bulk.reasons.conflict",
        unsupported: "auditActions.bulk.reasons.unsupported",
        error: "auditActions.bulk.reasons.error",
      };
      const reasonKey = reasonKeys[m[3]];
      return t("auditActions.bulk.denied", {
        entity: t(entityKeys[m[1]] ?? m[1]),
        label: m[2],
        reason: reasonKey ? t(reasonKey) : m[3],
      });
    },
  },

  // ------------------------------------------------------------ automatisk lukking (FLD-02)
  {
    pattern: /^Auto-lukket oppdrag: (.*)$/,
    translate: (m, t) =>
      t("auditActions.workOrder.autoClosed", { title: m[1] }),
  },

  // ------------------------------------------------------------- rapportbygger (BI-01)
  {
    pattern: /^Opprettet rapportdefinisjon «(.*)»$/,
    translate: (m, t) =>
      t("auditActions.reportDefinition.created", { name: m[1] }),
  },
  {
    pattern: /^Oppdaterte rapportdefinisjon «(.*)»$/,
    translate: (m, t) =>
      t("auditActions.reportDefinition.updated", { name: m[1] }),
  },
  {
    pattern: /^Slettet rapportdefinisjon «(.*)»$/,
    translate: (m, t) =>
      t("auditActions.reportDefinition.deleted", { name: m[1] }),
  },
  {
    pattern:
      /^Eksporterte rapport «(.*)» som (CSV|PDF) for ([^–]+)–([^–]+)$/,
    translate: (m, t) =>
      t("auditActions.reportDefinition.exported", {
        name:
          m[1] === "Uten navn"
            ? t("auditActions.reportDefinition.untitled")
            : m[1],
        format: m[2],
        from: m[3],
        to: m[4],
      }),
  },

  // ---------------------------------------------------------------- prisbøker (REV-03)
  {
    pattern: /^Opprettet prisbok: (.*)$/,
    translate: (m, t) =>
      t("auditActions.priceBook.created", { name: m[1] }),
  },
  {
    pattern: /^Oppdaterte prisbok: (.*)$/,
    translate: (m, t) =>
      t("auditActions.priceBook.updated", { name: m[1] }),
  },
  {
    pattern: /^Publiserte prisbok: (.*)$/,
    translate: (m, t) =>
      t("auditActions.priceBook.published", { name: m[1] }),
  },
  {
    pattern: /^Avpubliserte prisbok: (.*)$/,
    translate: (m, t) =>
      t("auditActions.priceBook.unpublished", { name: m[1] }),
  },
  {
    pattern: /^Slettet prisbok: (.*)$/,
    translate: (m, t) =>
      t("auditActions.priceBook.deleted", { name: m[1] }),
  },
  {
    pattern:
      /^La til prisboklinje (.*) \((GOOD|BETTER|BEST)\) i (.*)$/,
    translate: (m, t) =>
      t("auditActions.priceBook.itemAdded", {
        label: m[1],
        tier: m[2],
        book: m[3],
      }),
  },
  {
    pattern:
      /^Oppdaterte prisboklinje (.*) \((GOOD|BETTER|BEST)\) i (.*)$/,
    translate: (m, t) =>
      t("auditActions.priceBook.itemUpdated", {
        label: m[1],
        tier: m[2],
        book: m[3],
      }),
  },
  {
    pattern:
      /^Fjernet prisboklinje (.*) \((GOOD|BETTER|BEST)\) fra (.*)$/,
    translate: (m, t) =>
      t("auditActions.priceBook.itemRemoved", {
        label: m[1],
        tier: m[2],
        book: m[3],
      }),
  },
  {
    pattern:
      /^La til prisbok (.*) \((GOOD|BETTER|BEST)\) i tilbudet (.*)$/,
    translate: (m, t) =>
      t("auditActions.priceBook.appliedWithTier", {
        book: m[1],
        tier: m[2],
        quote: m[3],
      }),
  },
  {
    pattern: /^La til prisbok (.*) i tilbudet (.*)$/,
    translate: (m, t) =>
      t("auditActions.priceBook.appliedWithoutTier", {
        book: m[1],
        quote: m[2],
      }),
  },

  // ---------------------------------------------------------------- innkjøp (INV-01)
  {
    pattern: /^Opprettet leverandørfaktura (.*)$/,
    translate: (m, t) =>
      t("auditActions.purchasing.invoiceCreated", { number: m[1] }),
  },
  {
    pattern: /^Endret leverandørfaktura (.*)$/,
    translate: (m, t) =>
      t("auditActions.purchasing.invoiceUpdated", { number: m[1] }),
  },
  {
    pattern:
      /^Matchet leverandørfaktura (.+): (OPEN|MATCHED|DISPUTED)$/,
    translate: (m, t) => {
      const statusKeys: Record<string, string> = {
        OPEN: "auditActions.purchasing.invoiceStatuses.open",
        MATCHED: "auditActions.purchasing.invoiceStatuses.matched",
        DISPUTED: "auditActions.purchasing.invoiceStatuses.disputed",
      };
      return t("auditActions.purchasing.invoiceMatched", {
        number: m[1],
        status: t(statusKeys[m[2]] ?? m[2]),
      });
    },
  },
  {
    pattern:
      /^Endret status på leverandørfaktura (.+) til (OPEN|MATCHED|APPROVED|PAID|DISPUTED|CREDITED)$/,
    translate: (m, t) => {
      const statusKeys: Record<string, string> = {
        OPEN: "auditActions.purchasing.invoiceStatuses.open",
        MATCHED: "auditActions.purchasing.invoiceStatuses.matched",
        APPROVED: "auditActions.purchasing.invoiceStatuses.approved",
        PAID: "auditActions.purchasing.invoiceStatuses.paid",
        DISPUTED: "auditActions.purchasing.invoiceStatuses.disputed",
        CREDITED: "auditActions.purchasing.invoiceStatuses.credited",
      };
      return t("auditActions.purchasing.invoiceStatusChanged", {
        number: m[1],
        status: t(statusKeys[m[2]] ?? m[2]),
      });
    },
  },
  {
    pattern: /^Krediterte leverandørfaktura (.+) via retur (.+)$/,
    translate: (m, t) =>
      t("auditActions.purchasing.invoiceCredited", {
        number: m[1],
        returnNumber: m[2],
      }),
  },
  {
    pattern: /^Opprettet retur (.*)$/,
    translate: (m, t) =>
      t("auditActions.purchasing.returnCreated", { number: m[1] }),
  },
  {
    pattern: /^Sendte retur (.*)$/,
    translate: (m, t) =>
      t("auditActions.purchasing.returnSent", { number: m[1] }),
  },
  {
    pattern: /^Kansellerte retur (.*)$/,
    translate: (m, t) =>
      t("auditActions.purchasing.returnCancelled", { number: m[1] }),
  },
  {
    pattern: /^Krediterte retur (.*)$/,
    translate: (m, t) =>
      t("auditActions.purchasing.returnCredited", { number: m[1] }),
  },
  {
    pattern:
      /^Sendte innkjøpsordre (.+) via (EMAIL|EDI|CSV|MANUAL)$/,
    translate: (m, t) =>
      t("auditActions.purchasing.orderDispatched", {
        number: m[1],
        method: m[2],
      }),
  },
  {
    pattern:
      /^Lastet ned utsending for (.+) \((json|csv|edi)\)$/,
    translate: (m, t) =>
      t("auditActions.purchasing.orderDispatchDownloaded", {
        number: m[1],
        format: m[2],
      }),
  },
  {
    pattern: /^Opprettet etterfyllingsregel for (\S+) (.*)$/,
    translate: (m, t) =>
      t("auditActions.purchasing.reorderRuleCreated", {
        sku: m[1],
        name: m[2],
      }),
  },
  {
    pattern: /^Endret etterfyllingsregel for (\S+) (.*)$/,
    translate: (m, t) =>
      t("auditActions.purchasing.reorderRuleUpdated", {
        sku: m[1],
        name: m[2],
      }),
  },
  {
    pattern: /^Slettet etterfyllingsregel for (\S+) (.*)$/,
    translate: (m, t) =>
      t("auditActions.purchasing.reorderRuleDeleted", {
        sku: m[1],
        name: m[2],
      }),
  },
  {
    pattern: /^Etterfylling opprettet innkjøpsordre (.*)$/,
    translate: (m, t) =>
      t("auditActions.purchasing.reorderOrderCreated", {
        number: m[1],
      }),
  },
  {
    pattern: /^Utløste etterfylling for (\S+) (.*)$/,
    translate: (m, t) =>
      t("auditActions.purchasing.reorderTriggered", {
        sku: m[1],
        name: m[2],
      }),
  },

  // -------------------------------------------------------------- vedlikehold (PLAT-11)
  {
    pattern: /^Slått på vedlikeholdsmodus$/,
    translate: (_m, t) => t("auditActions.maintenance.enabled"),
  },
  {
    pattern: /^Slått av vedlikeholdsmodus$/,
    translate: (_m, t) => t("auditActions.maintenance.disabled"),
  },

  // ----------------------------------------------------------- kundeoverføring (XFER-01)
  {
    pattern: /^Startet kundeeksport for (\d+) kunder$/,
    translate: (m, t) =>
      t("auditActions.customerTransfer.exportStarted", {
        count: Number(m[1]),
      }),
  },
  {
    pattern: /^Bygde kundeeksport for (\d+) kunder$/,
    translate: (m, t) =>
      t("auditActions.customerTransfer.exportBuilt", {
        count: Number(m[1]),
      }),
  },
  {
    pattern: /^Kundeeksport feilet$/,
    translate: (_m, t) =>
      t("auditActions.customerTransfer.exportFailed"),
  },
  {
    pattern: /^Lastet ned eksportnøkkel: (.*)$/,
    translate: (m, t) =>
      t("auditActions.customerTransfer.exportKeyDownloaded", {
        checksum: m[1],
      }),
  },
  {
    pattern: /^Kunne ikke dekryptere importpakke$/,
    translate: (_m, t) =>
      t("auditActions.customerTransfer.importDecryptFailed"),
  },
  {
    pattern: /^Dekrypterte importpakke$/,
    translate: (_m, t) =>
      t("auditActions.customerTransfer.importDecrypted"),
  },

  // ------------------------------------------------------- tidskontroll på visitt
  {
    pattern: /^Pauset reise: (.*)$/,
    translate: (m, t) => t("auditActions.timeTracking.travelPaused", { title: m[1] }),
  },
  {
    pattern: /^Pauset arbeid: (.*)$/,
    translate: (m, t) => t("auditActions.timeTracking.workPaused", { title: m[1] }),
  },
  {
    pattern: /^Fortsett reise: (.*)$/,
    translate: (m, t) => t("auditActions.timeTracking.travelResumed", { title: m[1] }),
  },
  {
    pattern: /^Fortsett arbeid: (.*)$/,
    translate: (m, t) => t("auditActions.timeTracking.workResumed", { title: m[1] }),
  },
  {
    pattern: /^Avbrøt kjøring: (.*)$/,
    translate: (m, t) => t("auditActions.timeTracking.travelAborted", { title: m[1] }),
  },
  {
    pattern: /^Avbrøt tidskontroll: (.*)$/,
    translate: (m, t) => t("auditActions.timeTracking.workAborted", { title: m[1] }),
  },
  {
    pattern: /^Startet ny arbeidsøkt: (.*)$/,
    translate: (m, t) => t("auditActions.timeTracking.workSessionStarted", { title: m[1] }),
  },
  {
    pattern: /^SLA: første respons tilbakestilt$/,
    translate: (_m, t) => t("auditActions.timeTracking.slaResponseReset"),
  },
];

/**
 * Returnerer oversatt handling, eller `null` når strengen er ukjent (eldre
 * logger, egendefinerte handlinger eller handlinger fra andre tjenester).
 */
export function describeAuditAction(
  action: string,
  t: AuditTranslator,
): string | null {
  const value = String(action ?? "").trim();
  if (!value) return null;

  for (const rule of rules) {
    const match = rule.pattern.exec(value);
    if (match) return rule.translate(match, t);
  }
  return null;
}
