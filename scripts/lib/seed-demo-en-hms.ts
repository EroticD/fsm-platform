/**
 * Engelsk innhold for de seks innebygde HMS-malene som migrasjonen
 * `20261027120200_hms_seed_templates` installerer med norske titler og felt.
 *
 * Filen er selvstendig (ingen import av `src/`) fordi demo-seed-skriptet kjører
 * fra `/app/scripts` i runtime-imaget, der `src/` ikke finnes. Strukturen –
 * id-er, felttyper, `required`, rekkefølge og options-lengder – speiler
 * `HMS_TEMPLATE_DEFINITIONS` i `src/lib/hms.ts`; en paritetstest sammenligner
 * de to. Kun menneskelige strenger er oversatt til engelsk.
 */

export type SeedDemoEnHmsFormType =
  | "GENERAL"
  | "SJA"
  | "HOT_WORK"
  | "INTERNAL_CONTROL"
  | "DEVIATION"
  | "SAFETY_ROUND"
  | "WRITTEN_INSTRUCTION";

export type SeedDemoEnHmsField = {
  id: string;
  type: string;
  label: string;
  required?: boolean;
  options?: string[];
};

export type SeedDemoEnHmsTemplate = {
  id: string;
  title: string;
  reportName: string;
  description: string;
  hmsType: SeedDemoEnHmsFormType;
  fields: SeedDemoEnHmsField[];
};

const text = (id: string, label: string, required = false): SeedDemoEnHmsField => ({
  id,
  type: "TEXT",
  label,
  required,
});
const area = (id: string, label: string, required = false): SeedDemoEnHmsField => ({
  id,
  type: "TEXTAREA",
  label,
  required,
});
const check = (id: string, label: string): SeedDemoEnHmsField => ({
  id,
  type: "CHECKBOX",
  label,
});
const number = (id: string, label: string): SeedDemoEnHmsField => ({
  id,
  type: "NUMBER",
  label,
});
const date = (id: string, label: string): SeedDemoEnHmsField => ({
  id,
  type: "DATE",
  label,
});
const select = (
  id: string,
  label: string,
  options: string[],
): SeedDemoEnHmsField => ({ id, type: "SELECT", label, options });

const sjaRiskRows = (): SeedDemoEnHmsField[] =>
  Array.from({ length: 5 }, (_, index) => {
    const n = index + 1;
    return [
      text(`sja_risk_${n}_moment`, `Risk area ${n} – work step`),
      area(`sja_risk_${n}_fare`, `Risk area ${n} – hazard and possible incident`),
      number(`sja_risk_${n}_s`, `Risk area ${n} – probability (1–4)`),
      number(`sja_risk_${n}_k`, `Risk area ${n} – consequence (1–4)`),
      area(`sja_risk_${n}_tiltak`, `Risk area ${n} – measures and barriers`),
      text(`sja_risk_${n}_ansvarlig`, `Risk area ${n} – responsible`),
      text(`sja_risk_${n}_frist`, `Risk area ${n} – deadline/status`),
    ];
  }).flat();

const riskAssessmentRows = (): SeedDemoEnHmsField[] =>
  Array.from({ length: 4 }, (_, index) => {
    const n = index + 1;
    return [
      text(`ra_risk_${n}_fare`, `Risk ${n} – hazard/problem`),
      area(`ra_risk_${n}_konsekvens`, `Risk ${n} – possible consequence`),
      number(`ra_risk_${n}_s`, `Risk ${n} – probability (1–4)`),
      number(`ra_risk_${n}_k`, `Risk ${n} – consequence (1–4)`),
      select(`ra_risk_${n}_usikkerhet`, `Risk ${n} – uncertainty`, [
        "Low",
        "Medium",
        "High",
      ]),
      area(`ra_risk_${n}_eksisterende`, `Risk ${n} – existing measures`),
      area(`ra_risk_${n}_nye`, `Risk ${n} – new/improved measures`),
      text(`ra_risk_${n}_ansvarlig`, `Risk ${n} – responsible`),
      text(`ra_risk_${n}_frist`, `Risk ${n} – deadline`),
      select(`ra_risk_${n}_status`, `Risk ${n} – status`, [
        "Open",
        "In progress",
        "Closed",
      ]),
    ];
  }).flat();

const deviationActionRows = (): SeedDemoEnHmsField[] =>
  Array.from({ length: 4 }, (_, index) => {
    const n = index + 1;
    return [
      text(`dev_action_${n}_tiltak`, `Measure ${n}`),
      text(`dev_action_${n}_ansvarlig`, `Measure ${n} – responsible`),
      date(`dev_action_${n}_frist`, `Measure ${n} – deadline`),
      select(`dev_action_${n}_status`, `Measure ${n} – status`, [
        "Not started",
        "In progress",
        "Completed",
      ]),
      date(`dev_action_${n}_lukket`, `Measure ${n} – date closed`),
    ];
  }).flat();

const safetyRoundFindings = (): SeedDemoEnHmsField[] =>
  Array.from({ length: 4 }, (_, index) => {
    const n = index + 1;
    return [
      area(`vr_funn_${n}`, `Finding ${n} – description`),
      select(`vr_funn_${n}_alvor`, `Finding ${n} – severity`, [
        "Low",
        "Medium",
        "High",
      ]),
      text(`vr_funn_${n}_tiltak`, `Finding ${n} – measure`),
      text(`vr_funn_${n}_ansvarlig`, `Finding ${n} – responsible`),
      date(`vr_funn_${n}_frist`, `Finding ${n} – deadline`),
      select(`vr_funn_${n}_status`, `Finding ${n} – status`, [
        "Open",
        "In progress",
        "Closed",
      ]),
    ];
  }).flat();

const instructionHazardRows = (): SeedDemoEnHmsField[] =>
  Array.from({ length: 4 }, (_, index) => {
    const n = index + 1;
    return [
      text(`si_fare_${n}`, `Hazard ${n}`),
      text(`si_konsekvens_${n}`, `Hazard ${n} – possible consequence`),
      area(`si_tiltak_${n}`, `Hazard ${n} – measure`),
    ];
  }).flat();

const instructionStepRows = (): SeedDemoEnHmsField[] =>
  Array.from({ length: 8 }, (_, index) => {
    const n = index + 1;
    return [
      text(`si_trinn_${n}`, `Step ${n} – what is to be done`),
      area(`si_trinn_${n}_sikkerhet`, `Step ${n} – safety measures`),
      text(`si_trinn_${n}_ansvarlig`, `Step ${n} – responsible`),
    ];
  }).flat();

const signatureFields = (prefix: string, labels: string[]): SeedDemoEnHmsField[] =>
  labels.map((label, index) => text(`${prefix}_sig_${index + 1}`, label));

/** Engelsk versjon av de seks innebygde HMS-malene. */
export const SEED_DEMO_EN_HMS_TEMPLATES: SeedDemoEnHmsTemplate[] = [
  {
    id: "hms_sja_v1",
    title: "Safe Job Analysis (SJA)",
    reportName: "Safe Job Analysis (SJA)",
    description:
      "Review of a specific, high-risk work task before starting. Used when the work is unusual, high-risk or changing.",
    hmsType: "SJA",
    fields: [
      text("sja_company", "Company"),
      text("sja_project", "Project / work site", true),
      text("sja_number", "SJA number"),
      date("sja_date", "Date"),
      text("sja_time", "Time"),
      text("sja_duration", "Planned duration"),
      text("sja_prepared_by", "Prepared by"),
      text("sja_approved_by", "Approved by (name/role)"),
      area("sja_task", "What is to be done?", true),
      area("sja_place", "Where will it be done?"),
      area("sja_when", "When and for how long?"),
      area("sja_who", "Who will carry out the work?"),
      area("sja_equipment", "Equipment, machinery and chemicals"),
      area("sja_permits", "Which permits are required?"),
      area("sja_affected", "Who else may be affected?"),
      area("sja_participants", "Participants and roles"),
      ...[
        "Work at height / fall hazard",
        "Falling objects",
        "Heavy lifting or awkward working posture",
        "Crushing hazard / moving parts",
        "Electrical hazard / live voltage",
        "Hot work, sparks or fire hazard",
        "Chemicals, dust, smoke or gas",
        "Confined space / poor ventilation",
        "Noise, vibration or radiation",
        "Traffic, transport or lifting operations",
        "Weather, ground conditions, slippery surfaces or darkness",
        "Lone working",
        "Simultaneous work / other companies",
        "First aid, emergency response and evacuation",
        "Other conditions",
      ].map((label, index) => check(`sja_hazard_${index + 1}`, label)),
      ...sjaRiskRows(),
      select("sja_decision", "Decision before start", [
        "Work can start as planned",
        "Work can start once the measures are completed",
        "Work cannot start – new SJA required",
      ]),
      area("sja_reason", "Reason for the decision"),
      area("sja_changes", "Changes during the work"),
      ...signatureFields("sja", [
        "Signature – supervisor / foreman",
        "Signature – safety representative",
        "Signature – executing representative",
        "Signature – approved by manager",
      ]),
    ],
  },
  {
    id: "hms_hot_work_v1",
    title: "Hot Work Permit",
    reportName: "Hot Work Permit",
    description:
      "Operational checks before welding, grinding, soldering, cutting and other work involving heat or sparks.",
    hmsType: "HOT_WORK",
    fields: [
      text("hw_number", "Permit no."),
      text("hw_from", "Valid from (date/time)", true),
      text("hw_to", "Valid to (date/time)", true),
      text("hw_area", "Work site / area", true),
      area("hw_description", "Work description", true),
      text("hw_company", "Executing company"),
      text("hw_persons", "Executing person(s)"),
      text("hw_training", "Documented training / certificate"),
      date("hw_training_expiry", "Training expiry date"),
      text("hw_leader", "Supervisor"),
      text("hw_firewatch", "Fire watch"),
      text("hw_issuer", "Issuer / approver"),
      ...[
        ["hw_a_risk", "Risk assessment or SJA has been carried out"],
        ["hw_a_permission", "Written permit has been obtained where required"],
        ["hw_a_training", "Executing personnel have documented training"],
        ["hw_a_notified", "Fire safety officer and affected parties have been notified"],
        ["hw_a_alarm", "Fire alarm/sprinkler has been clarified"],
        ["hw_a_escape", "Escape routes are clear and known"],
        ["hw_a_extinguisher", "Firefighting equipment is inspected and available"],
        ["hw_a_emergency", "Emergency number 110 and internal notification procedure are known"],
        ["hw_a_weather", "Weather conditions have been assessed"],
        ["hw_a_other", "Other necessary permits have been obtained"],
        ["hw_a_ready", "Preconditions are met before starting"],
      ].map(([id, label]) => check(id, label)),
      ...[
        ["hw_b_combustible", "Combustible material has been removed or covered"],
        ["hw_b_hidden", "Concealed combustible material has been checked"],
        ["hw_b_openings", "Openings and penetrations have been sealed"],
        ["hw_b_below", "Combustible material below the work site has been protected"],
        ["hw_b_gas", "Gas cylinders are secured and correctly positioned"],
        ["hw_b_equipment", "Hoses, couplings and equipment have been checked"],
        ["hw_b_barrier", "The area is barricaded and marked"],
        ["hw_b_screen", "Screens against heat, UV and splatter are in place"],
        ["hw_b_ventilation", "Ventilation or extraction is in place"],
        ["hw_b_extinguishers", "At least two hand-held extinguishers are ready"],
        ["hw_b_firewatch", "A fire watch has been appointed and is present"],
        ["hw_b_firewatch_equipment", "The fire watch has firefighting equipment and communication"],
      ].map(([id, label]) => check(id, label)),
      ...[
        ["hw_c_confined_oxygen", "Confined space – oxygen 19.5–23.5 %"],
        ["hw_c_confined_gas", "Confined space – gas below 10 % LEL"],
        ["hw_c_confined_hazard", "Confined space – harmful gases assessed"],
        ["hw_c_confined_vent", "Confined space – ventilation and monitoring in place"],
        ["hw_c_confined_watch", "Confined space – watch and rescue equipment ready"],
        ["hw_c_tank_empty", "Container/tank has been emptied and cleaned"],
        ["hw_c_tank_isolated", "Container is isolated, depressurised and LOTO-secured"],
        ["hw_c_tank_measure", "Gas measurement has been carried out and documented"],
        ["hw_c_height_fall", "Height – fall protection/scaffold/lift has been checked"],
        ["hw_c_height_area", "Height – the area below is barricaded"],
        ["hw_c_electric_dead", "Electrical – system is de-energised and LOTO-secured"],
        ["hw_c_electric_test", "Electrical – voltage test has been performed"],
      ].map(([id, label]) => check(id, label)),
      ...[
        ["hw_d_flame", "Flame-resistant workwear"],
        ["hw_d_shoes", "Safety boots"],
        ["hw_d_gloves", "Protective gloves"],
        ["hw_d_eyes", "Eye protection / welding shield"],
        ["hw_d_hearing", "Hearing protection"],
        ["hw_d_respiration", "Respiratory protection"],
      ].map(([id, label]) => check(id, label)),
      text("hw_e_start_time", "Pre-start check – time"),
      text("hw_e_start_by", "Pre-start check – performed by"),
      text("hw_e_firewatch_time", "Fire watch in place – time"),
      text("hw_e_end_time", "Work finished – time"),
      text("hw_e_after_time", "Post-check after 1 hour – time"),
      text("hw_e_after_by", "Post-check – performed by"),
      text("hw_e_returned", "Permit closed and returned"),
      ...[
        ["hw_f_off", "All equipment is switched off and gas cylinders closed"],
        ["hw_f_checked", "The work site has been checked for embers and smoke"],
        ["hw_f_firewatch", "Fire watch has ended after at least 1 hour"],
        ["hw_f_cleared", "The area is cleared and barricades removed"],
        ["hw_f_archived", "The permit is signed and filed"],
      ].map(([id, label]) => check(id, label)),
      area("hw_notes", "Notes / deviations"),
      ...signatureFields("hw", [
        "Signature – executor",
        "Signature – fire watch",
        "Signature – supervisor",
        "Signature – issuer / approver",
      ]),
    ],
  },
  {
    id: "hms_risk_assessment_v1",
    title: "Risk Assessment and Action Plan",
    reportName: "Risk Assessment and Action Plan",
    description:
      "Systematic identification and assessment of risks in a work process, with measures and follow-up.",
    hmsType: "INTERNAL_CONTROL",
    fields: [
      text("ra_company", "Company / department"),
      text("ra_process", "Work process / area", true),
      text("ra_leader", "Responsible manager"),
      text("ra_participants", "Participants (name/role)"),
      text("ra_safety_rep", "Safety representative"),
      date("ra_date", "Assessment date"),
      date("ra_reviewed", "Last reviewed"),
      text("ra_version", "Version"),
      area("ra_tasks", "Which work tasks are included?"),
      area("ra_place", "Where is the work performed?"),
      area("ra_people", "Who performs the work?"),
      area("ra_equipment", "Equipment, machinery and chemicals"),
      area("ra_history", "Undesired incidents that have occurred previously"),
      area("ra_existing", "Existing measures and barriers"),
      ...riskAssessmentRows(),
      area("ra_criteria", "Company acceptance criteria"),
      area("ra_actions_done", "Have all measures been completed?"),
      area("ra_effect", "Have the measures had the desired effect?"),
      area("ra_new_hazards", "Have the measures created new hazards?"),
      area("ra_next_review", "When will the risk assessment be reviewed again?"),
      ...signatureFields("ra", [
        "Signature – responsible manager",
        "Signature – safety representative",
        "Signature – participant representative",
      ]),
    ],
  },
  {
    id: "hms_deviation_v1",
    title: "Deviation Report",
    reportName: "Deviation Report",
    description:
      "Registration, investigation and closure of HSE deviations, accidents and near misses.",
    hmsType: "DEVIATION",
    fields: [
      text("dev_number", "Deviation number"),
      text("dev_occurred", "Date and time of the incident"),
      text("dev_reported_by", "Reported by"),
      date("dev_reported_date", "Date reported"),
      text("dev_area", "Department / work site"),
      text("dev_leader", "Responsible manager"),
      text("dev_safety_notified", "Safety representative notified (date)"),
      ...[
        ["dev_type_injury", "Injury accident"],
        ["dev_type_near", "Near miss"],
        ["dev_type_rule", "Breach of routine, procedure or regulations"],
        ["dev_type_material", "Property damage"],
        ["dev_type_fire", "Fire or explosion"],
        ["dev_type_environment", "Environmental release"],
        ["dev_type_threat", "Harassment, violence or threats"],
        ["dev_type_other", "Other deviation"],
      ].map(([id, label]) => check(id, label)),
      area("dev_what", "What happened?", true),
      area("dev_where", "Where did it happen?"),
      area("dev_involved", "Who was involved?"),
      area("dev_witnesses", "Who witnessed it?"),
      area("dev_equipment", "Equipment / chemical involved"),
      area("dev_consequences", "Immediate consequences"),
      ...[
        ["dev_action_secured", "The work site is secured and barricaded"],
        ["dev_action_firstaid", "First aid provided / medical assistance summoned"],
        ["dev_action_emergency", "Emergency services notified"],
        ["dev_action_people", "Affected persons have been looked after"],
        ["dev_action_equipment", "Equipment stopped and secured"],
        ["dev_action_leader", "Manager and safety representative notified"],
        ["dev_action_more", "Other measures carried out"],
      ].map(([id, label]) => check(id, label)),
      ...[
        ["dev_notify_labour", "Labour Inspection Authority"],
        ["dev_notify_nav", "NAV – occupational injury"],
        ["dev_notify_fire", "Fire service / police"],
        ["dev_notify_owner", "Building owner / client"],
        ["dev_notify_health", "Occupational health service"],
        ["dev_notify_insurance", "Insurance company"],
      ].map(([id, label]) => check(id, label)),
      area("dev_why_1", "Why did it happen? (1)"),
      area("dev_why_2", "Why did that happen? (2)"),
      area("dev_why_3", "Why did that happen? (3)"),
      area("dev_why_4", "Why did that happen? (4)"),
      area("dev_why_5", "Why did that happen? (5)"),
      area("dev_root_cause", "Root cause"),
      ...[
        ["dev_cause_technical", "Technical fault / equipment failure"],
        ["dev_cause_routine", "Missing or unclear routine"],
        ["dev_cause_followed", "The routine was not followed"],
        ["dev_cause_training", "Lack of training or competence"],
        ["dev_cause_ppe", "Lack of personal protective equipment"],
        ["dev_cause_pressure", "Organisation, time pressure or staffing"],
        ["dev_cause_communication", "Communication or collaboration"],
        ["dev_cause_external", "External factors"],
      ].map(([id, label]) => check(id, label)),
      number("dev_risk_s", "Risk after the incident – probability (1–4)"),
      number("dev_risk_k", "Risk after the incident – consequence (1–4)"),
      area("dev_risk_note", "Assessment of risk after the incident"),
      ...deviationActionRows(),
      area("dev_actions_verified", "Have the measures been completed and verified?"),
      area("dev_routines_updated", "Have routines or instructions been updated?"),
      area("dev_training_done", "Has training been carried out?"),
      area("dev_experience_shared", "Has the experience been shared with relevant employees?"),
      date("dev_closed_date", "Date closed"),
      text("dev_closed_by", "Closed by"),
      ...signatureFields("dev", [
        "Signature – responsible manager",
        "Signature – safety representative",
        "Signature – reporter",
      ]),
    ],
  },
  {
    id: "hms_safety_round_v1",
    title: "Safety Round – Checklist",
    reportName: "Safety Round",
    description:
      "Systematic inspection of the workplace to identify hazards, deficiencies and areas for improvement.",
    hmsType: "SAFETY_ROUND",
    fields: [
      text("vr_company", "Company / department"),
      text("vr_area", "Area inspected", true),
      date("vr_date", "Date"),
      text("vr_participants", "Participants (name/role)"),
      text("vr_safety_rep", "Safety representative"),
      text("vr_leader", "Responsible manager"),
      ...([
        ["vr_order_1", "Floors, walkways and work surfaces are clear"],
        ["vr_order_2", "Waste and packaging have been removed"],
        ["vr_order_3", "Spills, grease and liquids have been removed or secured"],
        ["vr_order_4", "Storage and materials are stably positioned"],
        ["vr_fire_1", "Escape routes are clear and marked"],
        ["vr_fire_2", "Emergency exits can be opened without a key"],
        ["vr_fire_3", "Fire extinguishers are inspected and accessible"],
        ["vr_fire_4", "Firefighting and first aid equipment is complete"],
        ["vr_el_1", "Cables and wires are free from damage"],
        ["vr_el_2", "Sockets and extension leads are used correctly"],
        ["vr_el_3", "Defective electrical equipment has been taken out of use"],
        ["vr_el_4", "Electrical installations are protected against contact and moisture"],
        ["vr_machine_1", "Equipment has been inspected and maintained"],
        ["vr_machine_2", "Safety devices are in place and working"],
        ["vr_machine_3", "Emergency stop is marked and working"],
        ["vr_machine_4", "Operating instructions and written instructions are available"],
        ["vr_ergo_1", "Working height and work surfaces are adapted"],
        ["vr_ergo_2", "Heavy lifting has been reduced using aids"],
        ["vr_ergo_3", "Monotonous and repetitive work is limited"],
        ["vr_ergo_4", "Breaks and variation are facilitated"],
        ["vr_chem_1", "Chemicals are labelled and safety data sheets are available"],
        ["vr_chem_2", "Chemicals are stored safely and separately"],
        ["vr_chem_3", "Ventilation and extraction are working"],
        ["vr_chem_4", "Personal protective equipment is adapted and available"],
        ["vr_climate_1", "Noise levels have been assessed"],
        ["vr_climate_2", "Vibration-prone tools are used with breaks"],
        ["vr_climate_3", "Lighting is sufficient"],
        ["vr_climate_4", "Temperature, draughts and air quality are satisfactory"],
        ["vr_ppe_1", "Necessary protective equipment is available and in good condition"],
        ["vr_ppe_2", "Protective equipment is used correctly"],
        ["vr_ppe_3", "Protective equipment is adapted to the individual"],
        ["vr_psych_1", "Workload and pace are manageable"],
        ["vr_psych_2", "Employees participate in their own work"],
        ["vr_psych_3", "Roles and responsibilities are clear"],
        ["vr_psych_4", "There is a low threshold for reporting deviations"],
        ["vr_out_1", "Access, parking and walkways are safe"],
        ["vr_out_2", "Traffic and transport are signposted and secured"],
        ["vr_out_3", "Outdoor equipment is secured against weather and wind"],
        ["vr_out_4", "Light and visibility are sufficient in darkness"],
      ] as Array<[string, string]>).map(([id, label]) => check(id, label)),
      ...safetyRoundFindings(),
      area("vr_summary", "Overall impression of the workplace"),
      area("vr_immediate", "Measures that must be carried out immediately"),
      area("vr_planned", "Measures that require planning"),
      date("vr_next", "Date of next safety round"),
      ...signatureFields("vr", [
        "Signature – safety representative",
        "Signature – responsible manager",
        "Signature – participant representative",
      ]),
    ],
  },
  {
    id: "hms_written_instruction_v1",
    title: "Written Instruction",
    reportName: "Written Work Instruction",
    description:
      "Template for a written instruction for work that may involve a particular danger to life or health.",
    hmsType: "WRITTEN_INSTRUCTION",
    fields: [
      text("si_company", "Company"),
      text("si_department", "Department / unit"),
      text("si_title", "Title of the instruction", true),
      text("si_number", "Instruction number"),
      text("si_version", "Version"),
      text("si_prepared_by", "Prepared by"),
      date("si_date", "Date"),
      text("si_approved_by", "Approved by"),
      text("si_next_revision", "Next revision"),
      area("si_scope_work", "Which work does the instruction cover?"),
      area("si_scope_place", "Where will the work be performed?"),
      area("si_scope_who", "Who does the instruction apply to?"),
      area("si_scope_included", "Which tasks are included?"),
      area("si_scope_excluded", "Which tasks are not included?"),
      area("si_resp_employer", "Employer / manager – responsibilities and competence requirements"),
      area("si_resp_leader", "Supervisor / foreman – responsibilities and competence requirements"),
      area("si_resp_executor", "Executor – responsibilities and competence requirements"),
      ...instructionHazardRows(),
      ...[
        ["si_pre_risk", "Risk assessment / SJA has been carried out"],
        ["si_pre_permits", "Necessary permits have been obtained"],
        ["si_pre_area", "The work site is secured and barricaded"],
        ["si_pre_equipment", "Equipment has been checked and is working"],
        ["si_pre_ppe", "Protective equipment is available and inspected"],
        ["si_pre_notified", "Affected persons have been notified"],
        ["si_pre_emergency", "Emergency response and notification procedure are known"],
        ["si_pre_weather", "Weather and lighting conditions have been assessed"],
      ].map(([id, label]) => check(id, label)),
      ...instructionStepRows(),
      area(
        "si_barriers",
        "Safety measures and barriers (barricading, LOTO, ventilation, gas monitoring, fire watch, fall protection, emergency stop, communication)",
      ),
      ...[
        ["si_ppe_helmet", "Helmet"],
        ["si_ppe_eyes", "Safety glasses / face shield"],
        ["si_ppe_hearing", "Hearing protection"],
        ["si_ppe_gloves", "Protective gloves"],
        ["si_ppe_shoes", "Safety boots"],
        ["si_ppe_flame", "Flame-resistant clothing"],
        ["si_ppe_respiration", "Respiratory protection"],
        ["si_ppe_fall", "Fall protection"],
        ["si_ppe_other", "Other protective equipment"],
      ].map(([id, label]) => check(id, label)),
      ...[
        ["si_close_order", "Work has been completed in the correct order"],
        ["si_close_off", "Equipment is switched off, depressurised and secured"],
        ["si_close_cleared", "The work site has been cleared"],
        ["si_close_checked", "The area has been checked for hazards"],
        ["si_close_barrier", "Barricades have been removed"],
        ["si_close_deviation", "Deviation has been reported"],
        ["si_close_documented", "Completed work has been documented"],
      ].map(([id, label]) => check(id, label)),
      area("si_emergency_injury", "Emergency response – personal injury"),
      area("si_emergency_fire", "Emergency response – fire / explosion"),
      area("si_emergency_gas", "Emergency response – gas leak"),
      area("si_emergency_electric", "Emergency response – electrical accident"),
      area("si_references", "References (risk assessment, SJA, safety data sheet, regulations)"),
      area("si_change_log", "Revision and change log"),
      ...signatureFields("si", [
        "Signature – prepared by",
        "Signature – safety representative",
        "Signature – approved by employer",
      ]),
    ],
  },
];
