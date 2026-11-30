// ─── Shared Leave Backend Sync ───────────────────────────────────────────────
// Leave requests are stored server-side (see app/api/store/[collection]/route.ts)
// so approvers at facility, county and HR level read the SAME data as the staff
// member who filed the request, from any browser or device.
//
// localStorage remains as an instant local cache / offline fallback.
// ─────────────────────────────────────────────────────────────────────────────

const ENDPOINT = "/api/store/leave_requests";

/** Fire-and-forget upsert. Resolves true when the server accepted the data. */
export async function pushLeavesToBackend(leaves: any[]): Promise<boolean> {
  try {
    if (!Array.isArray(leaves) || leaves.length === 0) return true;

    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        records: leaves.filter((l) => l && l.id != null),
      }),
    });

    if (!res.ok) throw new Error(`store responded ${res.status}`);
    return true;
  } catch (err) {
    console.warn("[leaveBackend] push failed:", err);
    return false;
  }
}

// Fetch every leave request held by the server (all facilities).
export async function pullLeavesFromBackend(): Promise<any[]> {
  try {
    const res = await fetch(ENDPOINT, { cache: "no-store" });
    if (!res.ok) {
      console.warn(`[leaveBackend] pull failed: store responded ${res.status}`);
      return [];
    }
    const body = await res.json();
    const records = Array.isArray(body?.records) ? body.records : [];
    return records.filter(Boolean);
  } catch (err) {
    console.warn("[leaveBackend] pull failed:", err);
    return [];
  }
}

// Merge backend entries into the local array. Backend wins by id; local-only
// entries are preserved (so nothing is ever lost).
export function mergeLeaves(local: any[], remote: any[]): any[] {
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
export function leavesChanged(local: any[], merged: any[]): boolean {
  if (local.length !== merged.length) return true;
  const key = (x: any) => JSON.stringify(x);
  const localSet = new Set(local.map(key));
  return merged.some((m) => !localSet.has(key(m)));
}
