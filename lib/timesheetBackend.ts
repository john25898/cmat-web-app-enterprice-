// ─── Shared Timesheet Backend Sync ──────────────────────────────────────────
// Timesheets are stored server-side (see app/api/store/[collection]/route.ts)
// so the staff member who submits a timesheet and the facility in-charge who
// approves it read and write the SAME data, from any browser or device.
//
// localStorage is still used as an instant local cache, but it is no longer the
// only copy — that was the bug that hid submitted timesheets from the approver
// whenever the two people used different browsers or devices.
// ─────────────────────────────────────────────────────────────────────────────

const ENDPOINT = "/api/store/timesheets";

/** Fire-and-forget upsert. Resolves true when the server accepted the data. */
export async function pushTimesheetsToBackend(subs: any[]): Promise<boolean> {
  try {
    if (!Array.isArray(subs) || subs.length === 0) return true;

    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        records: subs.filter((s) => s && s.id != null),
      }),
    });

    if (!res.ok) throw new Error(`store responded ${res.status}`);
    return true;
  } catch (err) {
    console.warn("[timesheetBackend] push failed:", err);
    return false;
  }
}

// Fetch every timesheet held by the server (all facilities).
export async function pullTimesheetsFromBackend(): Promise<any[]> {
  try {
    const res = await fetch(ENDPOINT, { cache: "no-store" });
    if (!res.ok) {
      console.warn(
        `[timesheetBackend] pull failed: store responded ${res.status}`,
      );
      return [];
    }
    const body = await res.json();
    const records = Array.isArray(body?.records) ? body.records : [];
    return records.filter(Boolean);
  } catch (err) {
    console.warn("[timesheetBackend] pull failed:", err);
    return [];
  }
}

// Merge backend entries into the local array. Backend wins by id; local-only
// entries are preserved (so nothing is ever lost).
export function mergeTimesheets(local: any[], remote: any[]): any[] {
  const byId = new Map<string, any>();
  for (const r of remote) {
    if (r && r.id != null) byId.set(String(r.id), r);
  }
  for (const l of local) {
    if (l && l.id != null && !byId.has(String(l.id))) byId.set(String(l.id), l);
  }
  return Array.from(byId.values());
}

// True when the merged set differs from `local` (used to avoid pointless writes)
export function timesheetsChanged(local: any[], merged: any[]): boolean {
  if (local.length !== merged.length) return true;
  const key = (x: any) => JSON.stringify(x);
  const localSet = new Set(local.map(key));
  return merged.some((m) => !localSet.has(key(m)));
}
