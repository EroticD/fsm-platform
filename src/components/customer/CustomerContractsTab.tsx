import Link from "next/link";
import Icon from "@/components/icons";
import ConfirmSubmitForm from "@/components/ConfirmSubmitForm";
import EmptyState from "@/components/EmptyState";
import StatusBadge from "@/components/StatusBadge";
import { Field, Input, Select } from "@/components/ui";
import { buttonClassName } from "@/components/ui/Button";
import { getLocale, getTranslations } from "next-intl/server";
import { CONTRACT_INTERVAL_MONTHS } from "@/lib/contracts";
import { formatDateLocalized, toDateOnly } from "@/lib/dates";
import type { CustomerDetailData } from "@/server/customers";
import CustomerTabPanel from "./CustomerTabPanel";
import ContractDateFields from "./ContractDateFields";
import { CUSTOMER_INSET, CUSTOMER_LINK, CUSTOMER_MUTED } from "./customerStyles";

type CustomerContract = CustomerDetailData["customer"]["contracts"][number];
type Department = CustomerDetailData["departments"][number];
type Template = CustomerDetailData["templates"][number];
type SlaPolicy = CustomerDetailData["slaPolicies"][number];
type PriceList = CustomerDetailData["priceLists"][number];
type ContractProduct = CustomerDetailData["contractProducts"][number];

type ContractsTabProps = {
  customer: CustomerDetailData["customer"];
  templates: Template[];
  departments: Department[];
  defaultDepartmentId: string | null;
  slaPolicies: SlaPolicy[];
  priceLists: PriceList[];
  contractProducts: ContractProduct[];
  office: boolean;
  isAdmin: boolean;
  ownDepartmentId: string | null;
  userDepartmentName: string | null;
  createContract: (formData: FormData) => Promise<void>;
  deleteContract: (formData: FormData) => Promise<void>;
  updateContract: (formData: FormData) => Promise<void>;
  pauseContract: (formData: FormData) => Promise<void>;
  resumeContract: (formData: FormData) => Promise<void>;
  terminateContract: (formData: FormData) => Promise<void>;
  renewContract: (formData: FormData) => Promise<void>;
  addContractLine: (formData: FormData) => Promise<void>;
  deleteContractLine: (formData: FormData) => Promise<void>;
};

const CONTRACT_STATUS_BADGE: Record<string, string> = {
  DRAFT: "DRAFT",
  ACTIVE: "IN_PROGRESS",
  PAUSED: "WAITING",
  EXPIRED: "OVERDUE",
  TERMINATED: "CREDITED",
};

function productLabel(product: CustomerContract["lines"][number]["product"]) {
  if (!product) return "";
  return [product.model, product.serialNumber].filter(Boolean).join(" · ");
}

export default async function CustomerContractsTab({
  customer,
  templates,
  departments,
  defaultDepartmentId,
  slaPolicies,
  priceLists,
  contractProducts,
  office,
  isAdmin,
  ownDepartmentId,
  userDepartmentName,
  createContract,
  deleteContract,
  updateContract,
  pauseContract,
  resumeContract,
  terminateContract,
  renewContract,
  addContractLine,
  deleteContractLine,
}: ContractsTabProps) {
  const t = await getTranslations("common");
  const locale = await getLocale();

  const statusLabel = (status: string) => {
    switch (status) {
      case "DRAFT":
        return t("customers.contracts.status.draft");
      case "ACTIVE":
        return t("customers.contracts.status.active");
      case "PAUSED":
        return t("customers.contracts.status.paused");
      case "EXPIRED":
        return t("customers.contracts.status.expired");
      case "TERMINATED":
        return t("customers.contracts.status.terminated");
      default:
        return status;
    }
  };

  return (
    <CustomerTabPanel
      title={
        <>
          <Icon name="file" className="h-4 w-4 shrink-0" />
          {t("customers.contracts.title")}
        </>
      }
      description={t("customers.contracts.description")}
    >
      {office && (isAdmin || ownDepartmentId) && (
        <form
          action={createContract}
          className={`${CUSTOMER_INSET} space-y-3 p-3 sm:p-4`}
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field
              id="contract-title"
              label={t("customers.contracts.titleLabel")}
              required
              className="sm:col-span-2"
            >
              <Input
                id="contract-title"
                type="text"
                name="title"
                required
                placeholder={t("customers.contracts.titlePlaceholder")}
              />
            </Field>
            <Field
              id="contract-number"
              label={t("customers.contracts.contractNumber")}
            >
              <Input
                id="contract-number"
                type="text"
                name="contractNumber"
              />
            </Field>
            <Field
              id="contract-department"
              label={t("customers.contracts.department")}
              required
            >
              {isAdmin ? (
                <Select
                  id="contract-department"
                  name="departmentId"
                  required
                  defaultValue={defaultDepartmentId ?? ""}
                >
                  {departments.map((department) => (
                    <option key={department.id} value={department.id}>
                      {department.name}
                      {department.isDefault
                        ? ` ${t("customers.contracts.defaultDepartment")}`
                        : ""}
                    </option>
                  ))}
                </Select>
              ) : (
                <div className="w-full rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] p-2.5 type-ui text-[var(--ink,#101310)]">
                  {userDepartmentName || t("customers.contracts.noDepartment")}
                </div>
              )}
            </Field>
            <ContractDateFields
              startId="contract-start-date"
              endId="contract-end-date"
              intervalId="contract-interval"
              startLabel={t("customers.contracts.startDate")}
              endLabel={t("customers.contracts.endDate")}
              intervalLabel={t("customers.contracts.interval")}
              hint={t("customers.contracts.endDateHint")}
              defaultStartDate={toDateOnly(new Date())}
              defaultIntervalMonths={12}
              intervalOptions={CONTRACT_INTERVAL_MONTHS.map((months) => ({
                value: months,
                label: t("customers.contracts.intervalMonths", { months }),
              }))}
              startRequired
              intervalRequired
            />
            <Field
              id="contract-status"
              label={t("customers.contracts.statusLabel")}
            >
              <Select
                id="contract-status"
                name="status"
                defaultValue="ACTIVE"
              >
                <option value="DRAFT">
                  {t("customers.contracts.status.draft")}
                </option>
                <option value="ACTIVE">
                  {t("customers.contracts.status.active")}
                </option>
              </Select>
            </Field>
            <Field
              id="contract-renewal"
              label={t("customers.contracts.renewalMode")}
            >
              <Select
                id="contract-renewal"
                name="renewalMode"
                defaultValue="MANUAL"
              >
                <option value="MANUAL">
                  {t("customers.contracts.renewal.manual")}
                </option>
                <option value="AUTO">
                  {t("customers.contracts.renewal.auto")}
                </option>
              </Select>
            </Field>
            <Field
              id="contract-notice"
              label={t("customers.contracts.noticeDays")}
            >
              <Input
                id="contract-notice"
                type="number"
                name="noticeDays"
                min={0}
                max={3650}
                defaultValue={30}
              />
            </Field>
            <Field
              id="contract-indexation"
              label={t("customers.contracts.indexationPercent")}
            >
              <Input
                id="contract-indexation"
                type="number"
                name="indexationPercent"
                step="0.01"
                min={-100}
                max={100}
              />
            </Field>
            <Field
              id="contract-contact"
              label={t("customers.contracts.contact")}
            >
              <Select
                id="contract-contact"
                name="contactId"
                defaultValue=""
              >
                <option value="">{t("customers.contracts.firstContact")}</option>
                {customer.contacts.map((contact) => (
                  <option key={contact.id} value={contact.id}>
                    {contact.name}
                    {contact.role ? ` (${contact.role})` : ""}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              id="contract-template"
              label={t("customers.contracts.template")}
            >
              <Select
                id="contract-template"
                name="templateId"
                defaultValue=""
              >
                <option value="">{t("customers.contracts.noTemplate")}</option>
                {templates.map((template) => (
                  <option key={template.id} value={template.id}>
                    {template.title}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              id="contract-sla"
              label={t("customers.contracts.slaPolicy")}
            >
              <Select
                id="contract-sla"
                name="slaPolicyId"
                defaultValue=""
              >
                <option value="">{t("customers.contracts.noSlaPolicy")}</option>
                {slaPolicies.map((policy) => (
                  <option key={policy.id} value={policy.id}>
                    {policy.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              id="contract-price-list"
              label={t("customers.contracts.priceList")}
            >
              <Select
                id="contract-price-list"
                name="priceListId"
                defaultValue=""
              >
                <option value="">{t("customers.contracts.noPriceList")}</option>
                {priceLists.map((list) => (
                  <option key={list.id} value={list.id}>
                    {list.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              id="contract-line-product"
              label={t("customers.contracts.lineEquipment")}
            >
              <Select
                id="contract-line-product"
                name="lineProductId"
                defaultValue=""
              >
                <option value="">
                  {t("customers.contracts.lineAllEquipment")}
                </option>
                {contractProducts.map((product) => (
                  <option key={product.id} value={product.id}>
                    {product.model}
                    {product.serialNumber ? ` · ${product.serialNumber}` : ""}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              id="contract-line-scope"
              label={t("customers.contracts.lineScope")}
            >
              <Input
                id="contract-line-scope"
                type="text"
                name="lineScope"
              />
            </Field>
          </div>
          <p className={`type-meta ${CUSTOMER_MUTED}`}>
            {t("customers.contracts.hint")}
          </p>
          <button
            type="submit"
            className={`${buttonClassName({ variant: "secondary" })} w-full`}
          >
            {t("customers.contracts.create")}
          </button>
        </form>
      )}

      {office && !isAdmin && !ownDepartmentId && (
        <p className="type-ui rounded-xl border border-[color-mix(in_srgb,var(--warning-text,#7a4f0c)_22%,transparent)] bg-[var(--warning-surface,#fdf5e4)] p-3 text-[var(--warning-text,#7a4f0c)]">
          {t("customers.contracts.missingDepartment")}
        </p>
      )}

      {customer._count.contracts === 0 ? (
        <EmptyState variant="plain" title={t("customers.contracts.empty")} />
      ) : (
        <div className="space-y-3">
          {customer.contracts.map((contract) => {
            const latestOrder = contract.workOrders[0];
            const status = contract.status ?? (contract.isActive ? "ACTIVE" : "PAUSED");
            const canEdit =
              office &&
              (isAdmin || contract.departmentId === ownDepartmentId);
            return (
              <article
                key={contract.id}
                className={`${CUSTOMER_INSET} space-y-3 p-3 sm:p-4`}
              >
                <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
                  <div className="min-w-0">
                    <p className="type-ui text-[var(--ink,#101310)]">
                      {contract.title}
                    </p>
                    <p
                      className={`type-meta mt-0.5 flex flex-wrap items-center gap-x-1.5 ${CUSTOMER_MUTED}`}
                    >
                      {contract.contractNumber ? (
                        <>
                          <span>
                            {t("customers.contracts.contractNumberValue", {
                              number: contract.contractNumber,
                            })}
                          </span>
                          <span aria-hidden>•</span>
                        </>
                      ) : null}
                      <span>
                        {t("customers.contracts.startDateValue", {
                          date: formatDateLocalized(
                            contract.startDate,
                            locale,
                            undefined,
                            "–",
                          ),
                        })}
                      </span>
                      <span aria-hidden>•</span>
                      <span>
                        {t("customers.contracts.endDateValue", {
                          date: contract.endDate
                            ? formatDateLocalized(
                                contract.endDate,
                                locale,
                                undefined,
                                "–",
                              )
                            : t("customers.contracts.noEndDate"),
                        })}
                      </span>
                      <span aria-hidden>•</span>
                      <span>
                        {t("customers.contracts.intervalValue", {
                          interval: t("customers.contracts.intervalMonths", {
                            months: contract.intervalMonths,
                          }),
                        })}
                      </span>
                      <span aria-hidden>•</span>
                      <span>
                        {t("customers.contracts.nextService", {
                          date: formatDateLocalized(
                            contract.nextServiceDate,
                            locale,
                            undefined,
                            "–",
                          ),
                        })}
                      </span>
                    </p>
                    <p className={`type-meta ${CUSTOMER_MUTED}`}>
                      {t("customers.contracts.checklist")}{" "}
                      <span className={CUSTOMER_LINK}>
                        {contract.template?.title ||
                          t("customers.contracts.none")}
                      </span>
                    </p>
                    <p
                      className={`type-meta flex flex-wrap items-center gap-x-1.5 ${CUSTOMER_MUTED}`}
                    >
                      <Icon name="flag" className="h-3.5 w-3.5 shrink-0" />
                      {t("customers.contracts.departmentValue")}{" "}
                      <span className="font-bold text-[var(--ink,#101310)]">
                        {contract.department.name}
                      </span>
                    </p>
                    <p className={`type-meta ${CUSTOMER_MUTED}`}>
                      {t("customers.contracts.renewalValue", {
                        mode:
                          contract.renewalMode === "AUTO"
                            ? t("customers.contracts.renewal.auto")
                            : t("customers.contracts.renewal.manual"),
                        days: contract.noticeDays,
                      })}
                      {contract.indexationPercent !== null
                        ? ` • ${t("customers.contracts.indexationValue", {
                            percent: Number(contract.indexationPercent),
                          })}`
                        : ""}
                    </p>
                    <p className={`type-meta ${CUSTOMER_MUTED}`}>
                      {t("customers.contracts.slaValue", {
                        name:
                          contract.slaPolicy?.name ??
                          t("customers.contracts.noSlaPolicy"),
                        response:
                          contract.slaPolicy?.responseMinutes ??
                          t("customers.contracts.notSet"),
                        resolution:
                          contract.slaPolicy?.resolutionMinutes ??
                          t("customers.contracts.notSet"),
                      })}
                    </p>
                    {contract.priceList ? (
                      <p className={`type-meta ${CUSTOMER_MUTED}`}>
                        {t("customers.contracts.priceListValue", {
                          name: contract.priceList.name,
                          count: contract.priceList.items.length,
                        })}
                      </p>
                    ) : null}
                  </div>
                  <span className="self-start">
                    <StatusBadge
                      status={CONTRACT_STATUS_BADGE[status] ?? "WAITING"}
                      label={statusLabel(status)}
                    />
                  </span>
                </div>

                <div className="space-y-1">
                  <p className={`type-eyebrow ${CUSTOMER_MUTED}`}>
                    {t("customers.contracts.linesTitle", {
                      count: contract.lines.length,
                    })}
                  </p>
                  {contract.lines.length === 0 ? (
                    <p className={`type-meta italic ${CUSTOMER_MUTED}`}>
                      {t("customers.contracts.linesEmpty")}
                    </p>
                  ) : (
                    <ul className="space-y-1">
                      {contract.lines.map((line) => (
                        <li
                          key={line.id}
                          className="type-meta flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--line,#dedcd1)] bg-[var(--surface,#fffdf8)] px-2 py-1.5"
                        >
                          <span className="font-bold">
                            {productLabel(line.product) ||
                              t("customers.contracts.lineAllEquipment")}
                            {line.scope ? ` · ${line.scope}` : ""}
                          </span>
                          <span className={`flex items-center gap-2 ${CUSTOMER_MUTED}`}>
                            {line.visitsPerYear !== null
                              ? t("customers.contracts.visitsPerYearValue", {
                                  count: line.visitsPerYear,
                                })
                              : null}
                            {line.responseMinutes !== null
                              ? t("customers.contracts.minutesValue", {
                                  count: line.responseMinutes,
                                })
                              : null}
                            {canEdit ? (
                              <form action={deleteContractLine}>
                                <input
                                  type="hidden"
                                  name="id"
                                  value={line.id}
                                />
                                <input
                                  type="hidden"
                                  name="contractId"
                                  value={contract.id}
                                />
                                <button
                                  type="submit"
                                  className={buttonClassName({
                                    variant: "danger-outline",
                                    size: "sm",
                                  })}
                                >
                                  {t("delete")}
                                </button>
                              </form>
                            ) : null}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {latestOrder && (
                  <Link
                    href={`/oppdrag/${latestOrder.id}`}
                    className={`inline-flex min-h-11 items-center gap-1 ${CUSTOMER_LINK}`}
                  >
                    {t("customers.contracts.latestOrder", {
                      title: latestOrder.title,
                      date: formatDateLocalized(
                        latestOrder.scheduledFor,
                        locale,
                        undefined,
                        t("customers.overview.noDate"),
                      ),
                    })}
                    <Icon name="arrowRight" className="h-3.5 w-3.5 shrink-0" />
                  </Link>
                )}

                <div className="flex flex-wrap gap-2 border-t border-[var(--line,#dedcd1)] pt-2">
                  <a
                    href={`/api/avtaler/${contract.id}/pdf?locale=${locale}`}
                    className={buttonClassName({ variant: "secondary", size: "sm" })}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <Icon name="file" className="h-4 w-4 shrink-0" />
                    {t("customers.contracts.pdf")}
                  </a>
                  {canEdit && contract.status === "ACTIVE" ? (
                    <form action={pauseContract}>
                      <input type="hidden" name="id" value={contract.id} />
                      <button
                        type="submit"
                        className={buttonClassName({
                          variant: "secondary",
                          size: "sm",
                        })}
                      >
                        {t("customers.contracts.pause")}
                      </button>
                    </form>
                  ) : null}
                  {canEdit &&
                  (contract.status === "PAUSED" ||
                    contract.status === "DRAFT") ? (
                    <form action={resumeContract}>
                      <input type="hidden" name="id" value={contract.id} />
                      <button
                        type="submit"
                        className={buttonClassName({
                          variant: "secondary",
                          size: "sm",
                        })}
                      >
                        {t("customers.contracts.activate")}
                      </button>
                    </form>
                  ) : null}
                  {canEdit &&
                  contract.status !== "TERMINATED" &&
                  contract.status !== "EXPIRED" ? (
                    <form action={renewContract}>
                      <input type="hidden" name="id" value={contract.id} />
                      <button
                        type="submit"
                        className={buttonClassName({
                          variant: "secondary",
                          size: "sm",
                        })}
                      >
                        {t("customers.contracts.renew")}
                      </button>
                    </form>
                  ) : null}
                  {canEdit &&
                  contract.status !== "TERMINATED" ? (
                    <ConfirmSubmitForm
                      action={terminateContract}
                      confirmMessage={t("customers.contracts.terminateConfirm", {
                        title: contract.title,
                      })}
                      confirmLabel={t("customers.contracts.terminate")}
                      danger
                      className="inline-flex"
                    >
                      <input type="hidden" name="id" value={contract.id} />
                      <button
                        type="submit"
                        className={buttonClassName({
                          variant: "danger-outline",
                          size: "sm",
                        })}
                      >
                        {t("customers.contracts.terminate")}
                      </button>
                    </ConfirmSubmitForm>
                  ) : null}
                  {isAdmin && (
                    <ConfirmSubmitForm
                      action={deleteContract}
                      confirmMessage={t("customers.contracts.deleteConfirm", {
                        title: contract.title,
                      })}
                      confirmLabel={t("delete")}
                      danger
                      className="inline-flex"
                    >
                      <input type="hidden" name="id" value={contract.id} />
                      <button
                        type="submit"
                        className={buttonClassName({
                          variant: "danger-outline",
                          size: "sm",
                        })}
                      >
                        <Icon name="trash" className="h-4 w-4 shrink-0" />
                        {t("customers.contracts.delete")}
                      </button>
                    </ConfirmSubmitForm>
                  )}
                </div>

                {canEdit && (
                  <>
                    <form action={updateContract} className="space-y-3 border-t border-[var(--line,#dedcd1)] pt-3">
                      <input type="hidden" name="id" value={contract.id} />
                      <p className={`type-eyebrow ${CUSTOMER_MUTED}`}>
                        {t("customers.contracts.editTitle")}
                      </p>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <Field
                          id={`contract-title-${contract.id}`}
                          label={t("customers.contracts.titleLabel")}
                          required
                          className="sm:col-span-2"
                        >
                          <Input
                            id={`contract-title-${contract.id}`}
                            name="title"
                            required
                            defaultValue={contract.title}
                          />
                        </Field>
                        <Field
                          id={`contract-number-${contract.id}`}
                          label={t("customers.contracts.contractNumber")}
                        >
                          <Input
                            id={`contract-number-${contract.id}`}
                            name="contractNumber"
                            defaultValue={contract.contractNumber ?? ""}
                          />
                        </Field>
                        <Field
                          id={`contract-status-${contract.id}`}
                          label={t("customers.contracts.statusLabel")}
                        >
                          <Select
                            id={`contract-status-${contract.id}`}
                            name="status"
                            defaultValue={status}
                          >
                            <option value="DRAFT">
                              {t("customers.contracts.status.draft")}
                            </option>
                            <option value="ACTIVE">
                              {t("customers.contracts.status.active")}
                            </option>
                            <option value="PAUSED">
                              {t("customers.contracts.status.paused")}
                            </option>
                            <option value="EXPIRED">
                              {t("customers.contracts.status.expired")}
                            </option>
                            <option value="TERMINATED">
                              {t("customers.contracts.status.terminated")}
                            </option>
                          </Select>
                        </Field>
                        <ContractDateFields
                          startId={`contract-start-${contract.id}`}
                          endId={`contract-end-${contract.id}`}
                          intervalId={`contract-interval-${contract.id}`}
                          startLabel={t("customers.contracts.startDate")}
                          endLabel={t("customers.contracts.endDate")}
                          intervalLabel={t("customers.contracts.interval")}
                          hint={t("customers.contracts.endDateHint")}
                          defaultStartDate={toDateOnly(contract.startDate)}
                          defaultEndDate={
                            contract.endDate ? toDateOnly(contract.endDate) : ""
                          }
                          defaultIntervalMonths={contract.intervalMonths}
                          intervalOptions={CONTRACT_INTERVAL_MONTHS.map(
                            (months) => ({
                              value: months,
                              label: t("customers.contracts.intervalMonths", {
                                months,
                              }),
                            }),
                          )}
                          startRequired
                        />
                        <Field
                          id={`contract-renewal-${contract.id}`}
                          label={t("customers.contracts.renewalMode")}
                        >
                          <Select
                            id={`contract-renewal-${contract.id}`}
                            name="renewalMode"
                            defaultValue={contract.renewalMode}
                          >
                            <option value="MANUAL">
                              {t("customers.contracts.renewal.manual")}
                            </option>
                            <option value="AUTO">
                              {t("customers.contracts.renewal.auto")}
                            </option>
                          </Select>
                        </Field>
                        <Field
                          id={`contract-notice-${contract.id}`}
                          label={t("customers.contracts.noticeDays")}
                        >
                          <Input
                            id={`contract-notice-${contract.id}`}
                            type="number"
                            name="noticeDays"
                            min={0}
                            max={3650}
                            defaultValue={contract.noticeDays}
                          />
                        </Field>
                        <Field
                          id={`contract-indexation-${contract.id}`}
                          label={t("customers.contracts.indexationPercent")}
                        >
                          <Input
                            id={`contract-indexation-${contract.id}`}
                            type="number"
                            step="0.01"
                            min={-100}
                            max={100}
                            name="indexationPercent"
                            defaultValue={
                              contract.indexationPercent !== null
                                ? Number(contract.indexationPercent)
                                : ""
                            }
                          />
                        </Field>
                        {isAdmin ? (
                          <Field
                            id={`contract-department-${contract.id}`}
                            label={t("customers.contracts.department")}
                          >
                            <Select
                              id={`contract-department-${contract.id}`}
                              name="departmentId"
                              defaultValue={contract.departmentId}
                            >
                              {departments.map((department) => (
                                <option key={department.id} value={department.id}>
                                  {department.name}
                                </option>
                              ))}
                            </Select>
                          </Field>
                        ) : null}
                        <Field
                          id={`contract-contact-${contract.id}`}
                          label={t("customers.contracts.contact")}
                        >
                          <Select
                            id={`contract-contact-${contract.id}`}
                            name="contactId"
                            defaultValue={contract.contactId ?? ""}
                          >
                            <option value="">
                              {t("customers.contracts.firstContact")}
                            </option>
                            {customer.contacts.map((contact) => (
                              <option key={contact.id} value={contact.id}>
                                {contact.name}
                              </option>
                            ))}
                          </Select>
                        </Field>
                        <Field
                          id={`contract-template-${contract.id}`}
                          label={t("customers.contracts.template")}
                        >
                          <Select
                            id={`contract-template-${contract.id}`}
                            name="templateId"
                            defaultValue={contract.templateId ?? ""}
                          >
                            <option value="">
                              {t("customers.contracts.noTemplate")}
                            </option>
                            {templates.map((template) => (
                              <option key={template.id} value={template.id}>
                                {template.title}
                              </option>
                            ))}
                          </Select>
                        </Field>
                        <Field
                          id={`contract-sla-${contract.id}`}
                          label={t("customers.contracts.slaPolicy")}
                        >
                          <Select
                            id={`contract-sla-${contract.id}`}
                            name="slaPolicyId"
                            defaultValue={contract.slaPolicyId ?? ""}
                          >
                            <option value="">
                              {t("customers.contracts.noSlaPolicy")}
                            </option>
                            {slaPolicies.map((policy) => (
                              <option key={policy.id} value={policy.id}>
                                {policy.name}
                              </option>
                            ))}
                          </Select>
                        </Field>
                        <Field
                          id={`contract-price-list-${contract.id}`}
                          label={t("customers.contracts.priceList")}
                        >
                          <Select
                            id={`contract-price-list-${contract.id}`}
                            name="priceListId"
                            defaultValue={contract.priceListId ?? ""}
                          >
                            <option value="">
                              {t("customers.contracts.noPriceList")}
                            </option>
                            {priceLists.map((list) => (
                              <option key={list.id} value={list.id}>
                                {list.name}
                              </option>
                            ))}
                          </Select>
                        </Field>
                      </div>
                      <button
                        type="submit"
                        className={buttonClassName({ variant: "secondary" })}
                      >
                        {t("customers.contracts.saveChanges")}
                      </button>
                    </form>

                    <form
                      action={addContractLine}
                      className="grid grid-cols-1 gap-2 border-t border-[var(--line,#dedcd1)] pt-3 sm:grid-cols-[1.3fr_1.3fr_0.6fr_0.6fr_0.6fr_auto]"
                    >
                      <input type="hidden" name="contractId" value={contract.id} />
                      <Field
                        id={`line-product-${contract.id}`}
                        label={t("customers.contracts.lineEquipment")}
                      >
                        <Select
                          id={`line-product-${contract.id}`}
                          name="productId"
                          defaultValue=""
                        >
                          <option value="">
                            {t("customers.contracts.lineAllEquipment")}
                          </option>
                          {contractProducts.map((product) => (
                            <option key={product.id} value={product.id}>
                              {product.model}
                              {product.serialNumber
                                ? ` · ${product.serialNumber}`
                                : ""}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <Field
                        id={`line-scope-${contract.id}`}
                        label={t("customers.contracts.lineScope")}
                      >
                        <Input
                          id={`line-scope-${contract.id}`}
                          name="scope"
                        />
                      </Field>
                      <Field
                        id={`line-visits-${contract.id}`}
                        label={t("customers.contracts.visitsPerYear")}
                      >
                        <Input
                          id={`line-visits-${contract.id}`}
                          name="visitsPerYear"
                          type="number"
                          min={0}
                          max={1000}
                        />
                      </Field>
                      <Field
                        id={`line-response-${contract.id}`}
                        label={t("customers.contracts.responseMinutes")}
                      >
                        <Input
                          id={`line-response-${contract.id}`}
                          name="responseMinutes"
                          type="number"
                          min={0}
                        />
                      </Field>
                      <Field
                        id={`line-resolution-${contract.id}`}
                        label={t("customers.contracts.resolutionMinutes")}
                      >
                        <Input
                          id={`line-resolution-${contract.id}`}
                          name="resolutionMinutes"
                          type="number"
                          min={0}
                        />
                      </Field>
                      <div className="flex items-end">
                        <button
                          type="submit"
                          className={buttonClassName({
                            variant: "secondary",
                            size: "sm",
                          })}
                        >
                          <Icon name="plus" className="h-4 w-4" />
                          {t("customers.contracts.addLine")}
                        </button>
                      </div>
                    </form>
                  </>
                )}
              </article>
            );
          })}
        </div>
      )}
    </CustomerTabPanel>
  );
}
