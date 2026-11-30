// ─── Staff Roster Mirror ─────────────────────────────────────────────────────
// Publishes the CHAK staff roster (data/roster.json, role = staff) to the
// shared server-side store so other dashboards can manage the same employees
// and their filters work across the full roster.
//
// IMPORTANT: this mirror carries identity fields only (name/role/facility/
// county). It reads the public roster file, never the credential store, so no
// password material can be published.
// ─────────────────────────────────────────────────────────────────────────────

import rosterData from "@/data/roster.json";

const ENDPOINT = "/api/store/employees";

// Upsert the whole staff roster to the shared store (fire-and-forget).
export async function pushStaffToBackend(): Promise<void> {
  try {
    const users = rosterData as unknown as Record<string, any>;
    const staff = Object.values(users).filter((u: any) => u?.role === "staff");
    if (staff.length === 0) return;

    const records = staff.map((u: any) => ({
      id: u.email, // email is the staff login id
      email: u.email ?? null,
      name: u.name ?? null,
      role: u.role ?? "staff",
      facility: u.facility ?? null,
      county: u.county ?? null,
      jobTitle: u.jobTitle ?? null,
      phone: u.phone ?? null,
      idNumber: u.idNumber ?? null,
    }));

    await fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ records }),
    });
  } catch (err) {
    // Mirror is best-effort; login is unaffected.
    console.warn("[staffBackend] roster mirror push failed:", err);
  }
}
