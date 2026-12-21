import { getTranslations } from "next-intl/server";
import Icon from "@/components/icons";
import ErrorBanner from "@/components/ErrorBanner";
import SubmitButton from "@/components/SubmitButton";
import Card from "@/components/ui/Card";
import Field from "@/components/ui/Field";
import Input from "@/components/ui/Input";
import Select from "@/components/ui/Select";
import { buttonClassName } from "@/components/ui/Button";
import { controlClassName } from "@/components/ui/controlStyles";
import type {
  AbsenceKind,
  AbsenceSummary,
  SkillSummary,
  UserAvailabilityWindow,
  UserSkillSummary,
  WorkforceStaffSummary,
} from "@/server/workforce";
import type { CapacityPlanView } from "@/server/dispatch";
import type { WorkforceDepartment } from "@/server/workforce-admin";

type Action = (formData: FormData) => Promise<void>;

type Props = {
  skills: SkillSummary[];
  staff: WorkforceStaffSummary[];
  departments: WorkforceDepartment[];
  selectedStaffId: string | null;
  userSkills: UserSkillSummary[];
  availability: UserAvailabilityWindow[];
  absences: AbsenceSummary[];
  capacityPlans: CapacityPlanView[];
  capacityDepartmentId: string;
  capacityFrom: string;
  capacityTo: string;
  canReadSkills: boolean;
  canManageUsers: boolean;
  canManageDispatch: boolean;
  error?: string;
  ok?: string;
  createSkill: Action;
  updateSkill: Action;
  deleteSkill: Action;
  setUserSkills: Action;
  saveAvailability: Action;
  createAbsence: Action;
  updateAbsence: Action;
  deleteAbsence: Action;
  saveCapacityPlan: Action;
  deleteCapacityPlan: Action;
};

const WEEKDAYS = [
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
  "sun",
] as const;

const ABSENCE_KIND_KEYS: Record<
  AbsenceKind,
  "ferie" | "sykdom" | "kurs" | "annet"
> = {
  FERIE: "ferie",
  SYKDOM: "sykdom",
  KURS: "kurs",
  ANNET: "annet",
};

const osloDateTimeFormatter = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Oslo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function datetimeInput(value: Date): string {
  return osloDateTimeFormatter.format(value).replace(" ", "T").slice(0, 16);
}

function minuteToTime(minute: number): string {
  const safe = Math.max(0, Math.min(1440, minute));
  const hour = Math.floor(safe / 60);
  const rest = safe % 60;
  if (safe === 1440) return "23:59";
  return `${String(hour).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}

export default async function WorkforceSettingsTab({
  skills,
  staff,
  departments,
  selectedStaffId,
  userSkills,
  availability,
  absences,
  capacityPlans,
  capacityDepartmentId,
  capacityFrom,
  capacityTo,
  canReadSkills,
  canManageUsers,
  canManageDispatch,
  error,
  ok,
  createSkill,
  updateSkill,
  deleteSkill,
  setUserSkills,
  saveAvailability,
  createAbsence,
  updateAbsence,
  deleteAbsence,
  saveCapacityPlan,
  deleteCapacityPlan,
}: Props) {
  const t = await getTranslations("common");

  const selectedStaff = staff.find((person) => person.id === selectedStaffId);
  const skillById = new Map(skills.map((skill) => [skill.id, skill]));
  const userSkillById = new Map(
    userSkills.map((entry) => [entry.skillId, entry]),
  );
  const windowsPerDay = Math.min(
    7,
    Math.max(
      3,
      ...WEEKDAYS.map(
        (_, weekday) =>
          availability.filter((window) => window.weekday === weekday).length,
      ),
    ),
  );
  const windowsFor = (weekday: number) =>
    availability
      .filter((window) => window.weekday === weekday)
      .sort((left, right) => left.startMinute - right.startMinute);

  return (
    <div className="space-y-5">
      {error ? <ErrorBanner message={t("settings.workforce.error")} /> : null}
      {ok ? (
        <p
          role="status"
          className="type-ui rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--success-surface,#eef7d6)] p-3 text-[var(--success-text,#283509)]"
        >
          {t("settings.workforce.saved")}
        </p>
      ) : null}

      {canReadSkills && (
        <Card as="section" className="space-y-4 p-4 sm:p-5">
          <div>
            <h2
              id="workforce-skills-title"
              className="type-title-3 flex items-center gap-2 text-[var(--ink,#101310)]"
            >
              <Icon name="shield" className="h-4 w-4" />
              {t("settings.workforce.skills.title")}
            </h2>
            <p className="type-meta mt-1 text-[var(--muted,#62685f)]">
              {t("settings.workforce.skills.hint")}
            </p>
          </div>

          {skills.length === 0 ? (
            <p className="type-meta italic text-[var(--muted,#62685f)]">
              {t("settings.workforce.skills.empty")}
            </p>
          ) : (
            <ul className="space-y-2">
              {skills.map((skill) => (
                <li
                  key={skill.id}
                  className="rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] p-3"
                >
                  <details>
                    <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center justify-between gap-2 [&::-webkit-details-marker]:hidden">
                      <span className="min-w-0">
                        <span className="type-ui block break-words text-[var(--ink,#101310)]">
                          {skill.label}
                        </span>
                        <span className="type-meta block text-[var(--muted,#62685f)]">
                          {skill.key}
                          {skill.category ? ` · ${skill.category}` : ""} ·{" "}
                          {t("settings.workforce.skills.usage", {
                            users: skill.userCount,
                            orders: skill.workOrderCount,
                          })}
                        </span>
                      </span>
                      <span className="type-meta font-bold text-[var(--muted,#62685f)]">
                        {canManageUsers
                          ? t("settings.workforce.edit")
                          : t("settings.workforce.readOnly")}
                      </span>
                    </summary>
                    {canManageUsers && (
                      <div className="mt-3 flex flex-col gap-2 border-t border-[var(--line,#dedcd1)] pt-3 sm:flex-row sm:items-end">
                        <form
                          action={updateSkill}
                          className="grid flex-1 grid-cols-1 gap-2 sm:grid-cols-3"
                        >
                          <input type="hidden" name="id" value={skill.id} />
                          <Field label={t("settings.workforce.skills.key")} required>
                            <Input
                              name="key"
                              defaultValue={skill.key}
                              required
                              maxLength={64}
                            />
                          </Field>
                          <Field label={t("settings.workforce.skills.label")} required>
                            <Input
                              name="label"
                              defaultValue={skill.label}
                              required
                              maxLength={80}
                            />
                          </Field>
                          <Field label={t("settings.workforce.skills.category")}>
                            <Input
                              name="category"
                              defaultValue={skill.category ?? ""}
                              maxLength={80}
                            />
                          </Field>
                          <div className="sm:col-span-3">
                            <SubmitButton
                              pendingLabel={t("settings.workforce.skills.save")}
                              className={buttonClassName({ variant: "secondary" })}
                            >
                              <Icon name="check" className="h-4 w-4" />
                              {t("settings.workforce.skills.save")}
                            </SubmitButton>
                          </div>
                        </form>
                        <form action={deleteSkill}>
                          <input type="hidden" name="id" value={skill.id} />
                          <button
                            type="submit"
                            className={buttonClassName({ variant: "danger-outline" })}
                          >
                            {t("settings.workforce.skills.delete")}
                          </button>
                        </form>
                      </div>
                    )}
                  </details>
                </li>
              ))}
            </ul>
          )}

          {canManageUsers && (
            <form
              action={createSkill}
              className="grid grid-cols-1 gap-3 border-t border-[var(--line,#dedcd1)] pt-4 sm:grid-cols-3"
            >
              <Field label={t("settings.workforce.skills.key")} required>
                <Input
                  name="key"
                  required
                  maxLength={64}
                  placeholder={t("settings.workforce.skills.keyPlaceholder")}
                />
              </Field>
              <Field label={t("settings.workforce.skills.label")} required>
                <Input name="label" required maxLength={80} />
              </Field>
              <Field label={t("settings.workforce.skills.category")}>
                <Input name="category" maxLength={80} />
              </Field>
              <div className="sm:col-span-3">
                <SubmitButton
                  pendingLabel={t("settings.workforce.skills.create")}
                  className={buttonClassName({ variant: "primary" })}
                >
                  <Icon name="plus" className="h-4 w-4" />
                  {t("settings.workforce.skills.create")}
                </SubmitButton>
              </div>
            </form>
          )}
        </Card>
      )}

      {canReadSkills && (
        <Card as="section" className="space-y-4 p-4 sm:p-5">
          <div>
            <h2
              id="workforce-staff-title"
              className="type-title-3 flex items-center gap-2 text-[var(--ink,#101310)]"
            >
              <Icon name="users" className="h-4 w-4" />
              {t("settings.workforce.staff.title")}
            </h2>
            <p className="type-meta mt-1 text-[var(--muted,#62685f)]">
              {t("settings.workforce.staff.hint")}
            </p>
          </div>

          {staff.length === 0 ? (
            <p className="type-meta italic text-[var(--muted,#62685f)]">
              {t("settings.workforce.staff.noStaff")}
            </p>
          ) : (
            <>
              <form
                action="/innstillinger"
                method="get"
                className="flex flex-col gap-2 sm:flex-row sm:items-end"
              >
                <input type="hidden" name="tab" value="kompetanse" />
                <input
                  type="hidden"
                  name="department"
                  value={capacityDepartmentId}
                />
                <Field
                  label={t("settings.workforce.staff.select")}
                  className="flex-1"
                >
                  <Select name="staff" defaultValue={selectedStaffId ?? ""}>
                    {staff.map((person) => (
                      <option key={person.id} value={person.id}>
                        {person.name ?? person.email ?? person.id}
                        {person.departmentName
                          ? ` – ${person.departmentName}`
                          : ""}
                      </option>
                    ))}
                  </Select>
                </Field>
                <button
                  type="submit"
                  className={buttonClassName({ variant: "secondary" })}
                >
                  <Icon name="check" className="h-4 w-4" />
                  {t("settings.workforce.staff.show")}
                </button>
              </form>

              {selectedStaff && (
                <p className="type-meta leading-5 text-[var(--muted,#62685f)]">
                  {t("settings.workforce.staff.departmentFallback", {
                    department:
                      selectedStaff.departmentName ??
                      t("settings.workforce.staff.noDepartment"),
                  })}
                </p>
              )}

              {!canManageUsers ? (
                <p className="type-meta italic text-[var(--muted,#62685f)]">
                  {t("settings.workforce.readOnlyHint")}
                </p>
              ) : (
                selectedStaffId && (
                  <div className="space-y-4 border-t border-[var(--line,#dedcd1)] pt-4">
                    <form action={setUserSkills} className="space-y-3">
                      <input
                        type="hidden"
                        name="userId"
                        value={selectedStaffId}
                      />
                      <div>
                        <h3 className="type-ui text-[var(--ink,#101310)]">
                          {t("settings.workforce.userSkills.title")}
                        </h3>
                        <p className="type-meta leading-5 text-[var(--muted,#62685f)]">
                          {t("settings.workforce.userSkills.hint")}
                        </p>
                      </div>
                      {skills.length === 0 ? (
                        <p className="type-meta italic text-[var(--muted,#62685f)]">
                          {t("settings.workforce.userSkills.noSkills")}
                        </p>
                      ) : (
                        <div
                          className="overflow-x-auto"
                          role="region"
                          aria-label={t("settings.workforce.userSkills.title")}
                          tabIndex={0}
                        >
                          <table className="office-table min-w-[34rem]">
                            <thead>
                              <tr>
                                <th scope="col">
                                  {t("settings.workforce.userSkills.skill")}
                                </th>
                                <th scope="col">
                                  {t("settings.workforce.userSkills.level")}
                                </th>
                                <th scope="col">
                                  {t("settings.workforce.userSkills.validUntil")}
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {skills.map((skill) => {
                                const assigned = userSkillById.get(skill.id);
                                return (
                                  <tr key={skill.id}>
                                    <td>
                                      <label className="flex min-h-11 items-center gap-2 font-bold">
                                        <input
                                          type="checkbox"
                                          name="skillIds"
                                          value={skill.id}
                                          defaultChecked={Boolean(assigned)}
                                          className="h-4 w-4 rounded accent-[var(--ink,#101310)]"
                                        />
                                        {skill.label}
                                      </label>
                                    </td>
                                    <td>
                                      <input
                                        type="number"
                                        name={`level-${skill.id}`}
                                        min={1}
                                        max={5}
                                        step={1}
                                        defaultValue={assigned?.level ?? ""}
                                        aria-label={t(
                                          "settings.workforce.userSkills.levelFor",
                                          { skill: skill.label },
                                        )}
                                        className={controlClassName("min-h-11")}
                                      />
                                    </td>
                                    <td>
                                      <input
                                        type="date"
                                        name={`validUntil-${skill.id}`}
                                        defaultValue={
                                          assigned?.validUntil
                                            ? assigned.validUntil
                                                .toISOString()
                                                .slice(0, 10)
                                            : ""
                                        }
                                        aria-label={t(
                                          "settings.workforce.userSkills.validUntilFor",
                                          { skill: skill.label },
                                        )}
                                        className={controlClassName("min-h-11")}
                                      />
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                      <SubmitButton
                        pendingLabel={t("settings.workforce.userSkills.save")}
                        className={buttonClassName({ variant: "secondary" })}
                      >
                        <Icon name="check" className="h-4 w-4" />
                        {t("settings.workforce.userSkills.save")}
                      </SubmitButton>
                    </form>

                    <form
                      action={saveAvailability}
                      className="space-y-3 border-t border-[var(--line,#dedcd1)] pt-4"
                    >
                      <input
                        type="hidden"
                        name="userId"
                        value={selectedStaffId}
                      />
                      <div>
                        <h3 className="type-ui text-[var(--ink,#101310)]">
                          {t("settings.workforce.availability.title")}
                        </h3>
                        <p className="type-meta leading-5 text-[var(--muted,#62685f)]">
                          {t("settings.workforce.availability.hint")}
                        </p>
                      </div>
                      <div className="space-y-2">
                        {WEEKDAYS.map((day, weekday) => {
                          const windows = windowsFor(weekday);
                          return (
                            <fieldset
                              key={day}
                              className="rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] p-3"
                            >
                              <legend className="type-eyebrow px-1 text-[var(--ink,#101310)]">
                                {t(`settings.workforce.weekdays.${day}`)}
                              </legend>
                              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                                {Array.from(
                                  { length: windowsPerDay },
                                  (_, index) => {
                                    const window = windows[index];
                                    return (
                                      <div
                                        key={`${day}-${index}`}
                                        className="grid grid-cols-2 gap-2"
                                      >
                                        <input
                                          type="hidden"
                                          name="weekday"
                                          value={weekday}
                                        />
                                        <Field
                                          label={t(
                                            "settings.workforce.availability.from",
                                          )}
                                        >
                                          <Input
                                            type="time"
                                            name="start"
                                            step={900}
                                            defaultValue={
                                              window
                                                ? minuteToTime(
                                                    window.startMinute,
                                                  )
                                                : ""
                                            }
                                            aria-label={t(
                                              "settings.workforce.availability.fromFor",
                                              {
                                                day: t(
                                                  `settings.workforce.weekdays.${day}`,
                                                ),
                                              },
                                            )}
                                          />
                                        </Field>
                                        <Field
                                          label={t(
                                            "settings.workforce.availability.to",
                                          )}
                                        >
                                          <Input
                                            type="time"
                                            name="end"
                                            step={900}
                                            defaultValue={
                                              window
                                                ? minuteToTime(window.endMinute)
                                                : ""
                                            }
                                            aria-label={t(
                                              "settings.workforce.availability.toFor",
                                              {
                                                day: t(
                                                  `settings.workforce.weekdays.${day}`,
                                                ),
                                              },
                                            )}
                                          />
                                        </Field>
                                      </div>
                                    );
                                  },
                                )}
                              </div>
                            </fieldset>
                          );
                        })}
                      </div>
                      <SubmitButton
                        pendingLabel={t("settings.workforce.availability.save")}
                        className={buttonClassName({ variant: "secondary" })}
                      >
                        <Icon name="check" className="h-4 w-4" />
                        {t("settings.workforce.availability.save")}
                      </SubmitButton>
                    </form>

                    <div className="space-y-3 border-t border-[var(--line,#dedcd1)] pt-4">
                      <div>
                        <h3 className="type-ui text-[var(--ink,#101310)]">
                          {t("settings.workforce.absences.title")}
                        </h3>
                        <p className="type-meta leading-5 text-[var(--muted,#62685f)]">
                          {t("settings.workforce.absences.hint")}
                        </p>
                      </div>

                      {absences.length === 0 ? (
                        <p className="type-meta italic text-[var(--muted,#62685f)]">
                          {t("settings.workforce.absences.empty")}
                        </p>
                      ) : (
                        <ul className="space-y-2">
                          {absences.map((absence) => (
                            <li
                              key={absence.id}
                              className="rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] p-3"
                            >
                              <form action={updateAbsence} className="space-y-2">
                                <input
                                  type="hidden"
                                  name="id"
                                  value={absence.id}
                                />
                                <input
                                  type="hidden"
                                  name="returnStaff"
                                  value={selectedStaffId}
                                />
                                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                                  <Field
                                    label={t("settings.workforce.absences.start")}
                                    required
                                  >
                                    <Input
                                      type="datetime-local"
                                      name="startsAt"
                                      defaultValue={datetimeInput(
                                        absence.startsAt,
                                      )}
                                      required
                                    />
                                  </Field>
                                  <Field
                                    label={t("settings.workforce.absences.end")}
                                    required
                                  >
                                    <Input
                                      type="datetime-local"
                                      name="endsAt"
                                      defaultValue={datetimeInput(
                                        absence.endsAt,
                                      )}
                                      required
                                    />
                                  </Field>
                                  <Field
                                    label={t("settings.workforce.absences.kind")}
                                  >
                                    <Select name="kind" defaultValue={absence.kind}>
                                      {Object.entries(ABSENCE_KIND_KEYS).map(
                                        ([kind, key]) => (
                                          <option key={kind} value={kind}>
                                            {t(
                                              `settings.workforce.absences.kinds.${key}`,
                                            )}
                                          </option>
                                        ),
                                      )}
                                    </Select>
                                  </Field>
                                  <Field
                                    label={t("settings.workforce.absences.note")}
                                  >
                                    <Input
                                      name="note"
                                      defaultValue={absence.note ?? ""}
                                      maxLength={500}
                                    />
                                  </Field>
                                </div>
                                <div className="flex flex-wrap gap-2">
                                  <SubmitButton
                                    pendingLabel={t("settings.workforce.absences.save")}
                                    className={buttonClassName({ variant: "secondary" })}
                                  >
                                    <Icon name="check" className="h-4 w-4" />
                                    {t("settings.workforce.absences.save")}
                                  </SubmitButton>
                                </div>
                              </form>
                              <form action={deleteAbsence} className="mt-2">
                                <input
                                  type="hidden"
                                  name="id"
                                  value={absence.id}
                                />
                                <input
                                  type="hidden"
                                  name="returnStaff"
                                  value={selectedStaffId}
                                />
                                <button
                                  type="submit"
                                  className={buttonClassName({ variant: "danger-outline" })}
                                >
                                  {t("settings.workforce.absences.delete")}
                                </button>
                              </form>
                            </li>
                          ))}
                        </ul>
                      )}

                      <form
                        action={createAbsence}
                        className="space-y-2 border-t border-[var(--line,#dedcd1)] pt-3"
                      >
                        <input
                          type="hidden"
                          name="userId"
                          value={selectedStaffId}
                        />
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                          <Field
                            label={t("settings.workforce.absences.start")}
                            required
                          >
                            <Input
                              type="datetime-local"
                              name="startsAt"
                              required
                            />
                          </Field>
                          <Field
                            label={t("settings.workforce.absences.end")}
                            required
                          >
                            <Input type="datetime-local" name="endsAt" required />
                          </Field>
                          <Field label={t("settings.workforce.absences.kind")}>
                            <Select name="kind">
                              {Object.entries(ABSENCE_KIND_KEYS).map(
                                ([kind, key]) => (
                                  <option key={kind} value={kind}>
                                    {t(`settings.workforce.absences.kinds.${key}`)}
                                  </option>
                                ),
                              )}
                            </Select>
                          </Field>
                          <Field label={t("settings.workforce.absences.note")}>
                            <Input name="note" maxLength={500} />
                          </Field>
                        </div>
                        <SubmitButton
                          pendingLabel={t("settings.workforce.absences.create")}
                          className={buttonClassName({ variant: "secondary" })}
                        >
                          <Icon name="plus" className="h-4 w-4" />
                          {t("settings.workforce.absences.create")}
                        </SubmitButton>
                      </form>
                    </div>
                  </div>
                )
              )}
            </>
          )}
        </Card>
      )}

      {canManageDispatch && (
        <Card as="section" className="space-y-4 p-4 sm:p-5">
          <div>
            <h2
              id="workforce-capacity-title"
              className="type-title-3 flex items-center gap-2 text-[var(--ink,#101310)]"
            >
              <Icon name="clock" className="h-4 w-4" />
              {t("settings.workforce.capacity.title")}
            </h2>
            <p className="type-meta mt-1 text-[var(--muted,#62685f)]">
              {t("settings.workforce.capacity.hint")}
            </p>
            <p className="type-meta mt-1 leading-5 text-[var(--muted,#62685f)]">
              {t("settings.workforce.capacity.fallbackHint")}
            </p>
          </div>

          <form
            action="/innstillinger"
            method="get"
            className="grid grid-cols-1 gap-3 border-y border-[var(--line,#dedcd1)] py-3 sm:grid-cols-4 sm:items-end"
          >
            <input type="hidden" name="tab" value="kompetanse" />
            {selectedStaffId && (
              <input type="hidden" name="staff" value={selectedStaffId} />
            )}
            <Field label={t("settings.workforce.capacity.department")}>
              <Select
                name="department"
                defaultValue={capacityDepartmentId}
              >
                {departments.map((department) => (
                  <option key={department.id} value={department.id}>
                    {department.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("settings.workforce.capacity.from")}>
              <Input type="date" name="fra" defaultValue={capacityFrom} />
            </Field>
            <Field label={t("settings.workforce.capacity.to")}>
              <Input type="date" name="til" defaultValue={capacityTo} />
            </Field>
            <div className="flex items-end">
              <button
                type="submit"
                className={`${buttonClassName({ variant: "secondary" })} w-full`}
              >
                <Icon name="check" className="h-4 w-4" />
                {t("settings.workforce.capacity.filter")}
              </button>
            </div>
          </form>

          {capacityPlans.length === 0 ? (
            <p className="type-meta italic text-[var(--muted,#62685f)]">
              {t("settings.workforce.capacity.empty")}
            </p>
          ) : (
            <ul className="space-y-2">
              {capacityPlans.map((plan) => (
                <li
                  key={plan.id}
                  className="rounded-xl border border-[var(--line,#dedcd1)] bg-[var(--paper,#f2efe6)] p-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="type-ui text-[var(--ink,#101310)]">
                        {plan.date} ·{" "}
                        {plan.technicianName ??
                          t("settings.workforce.capacity.departmentWide")}
                      </p>
                      <p className="type-meta text-[var(--muted,#62685f)]">
                        {t("settings.workforce.capacity.current", {
                          minutes: plan.capacityMinutes,
                        })}
                      </p>
                    </div>
                    <form action={deleteCapacityPlan}>
                      <input type="hidden" name="id" value={plan.id} />
                      <input
                        type="hidden"
                        name="department"
                        value={plan.departmentId}
                      />
                      <button
                        type="submit"
                        className={buttonClassName({ variant: "danger-outline" })}
                      >
                        {t("settings.workforce.capacity.delete")}
                      </button>
                    </form>
                  </div>
                  <form
                    action={saveCapacityPlan}
                    className="mt-2 flex flex-wrap items-end gap-2"
                  >
                    <input
                      type="hidden"
                      name="departmentId"
                      value={plan.departmentId}
                    />
                    <input type="hidden" name="date" value={plan.date} />
                    <input
                      type="hidden"
                      name="technicianId"
                      value={plan.technicianId ?? ""}
                    />
                    <Field label={t("settings.workforce.capacity.minutes")} required>
                      <Input
                        type="number"
                        name="capacityMinutes"
                        min={0}
                        max={1440}
                        step={1}
                        required
                        defaultValue={plan.capacityMinutes}
                      />
                    </Field>
                    <SubmitButton
                      pendingLabel={t("settings.workforce.capacity.save")}
                      className={buttonClassName({ variant: "secondary" })}
                    >
                      <Icon name="check" className="h-4 w-4" />
                      {t("settings.workforce.capacity.save")}
                    </SubmitButton>
                  </form>
                </li>
              ))}
            </ul>
          )}

          <form
            action={saveCapacityPlan}
            className="grid grid-cols-1 gap-3 border-t border-[var(--line,#dedcd1)] pt-4 sm:grid-cols-4"
          >
            <Field label={t("settings.workforce.capacity.department")} required>
              <Select
                name="departmentId"
                defaultValue={capacityDepartmentId}
                required
              >
                {departments.map((department) => (
                  <option key={department.id} value={department.id}>
                    {department.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("settings.workforce.capacity.date")} required>
              <Input
                type="date"
                name="date"
                required
                defaultValue={capacityFrom}
              />
            </Field>
            <Field label={t("settings.workforce.capacity.technician")}>
              <Select name="technicianId">
                <option value="">
                  {t("settings.workforce.capacity.departmentWide")}
                </option>
                {staff.map((person) => (
                  <option key={person.id} value={person.id}>
                    {person.name ?? person.email ?? person.id}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t("settings.workforce.capacity.minutes")} required>
              <Input
                type="number"
                name="capacityMinutes"
                min={0}
                max={1440}
                step={1}
                required
                defaultValue={480}
              />
            </Field>
            <div className="sm:col-span-4">
              <SubmitButton
                pendingLabel={t("settings.workforce.capacity.save")}
                className={buttonClassName({ variant: "primary" })}
              >
                <Icon name="plus" className="h-4 w-4" />
                {t("settings.workforce.capacity.save")}
              </SubmitButton>
            </div>
          </form>
        </Card>
      )}

      {!canReadSkills && !canManageDispatch && (
        <p className="type-meta italic text-[var(--muted,#62685f)]">
          {t("settings.workforce.readOnlyHint")}
        </p>
      )}

      {selectedStaffId && !canManageUsers && skillById.size > 0 && (
        <p className="type-meta leading-5 text-[var(--muted,#62685f)]">
          {t("settings.workforce.userSkills.hidden")}
        </p>
      )}
    </div>
  );
}
