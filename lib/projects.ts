// ─── Projects ────────────────────────────────────────────────────────────────
// The projects a staff member can log hours against. The "Add activity" form
// in the timesheet renders this list as a dropdown so the project name is
// spelled identically on every record — reports, PDFs and payroll grouping all
// key off the project string.
//
// Add a new project by appending it here; nothing else needs to change.
// ─────────────────────────────────────────────────────────────────────────────

export const PROJECTS = ["AFGHS-CHAK Daraja Project"] as const;

export type ProjectName = (typeof PROJECTS)[number];

/** Project preselected in the Add activity form. */
export const DEFAULT_PROJECT: ProjectName = "AFGHS-CHAK Daraja Project";

/** Sentinel select value that reveals a free-text project input. */
export const OTHER_PROJECT = "__other__";
