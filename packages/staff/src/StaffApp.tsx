"use client";

import { useCallback, useEffect, useState } from "react";
import type { StaffMember, StaffRole } from "@kiosk/contracts";
import { Button } from "@kiosk/ui";

import type { StaffApi } from "./api";

const ROLES: StaffRole[] = ["cashier", "kitchen", "manager"];

export function StaffApp({ api }: { api: StaffApi }) {
  const [members, setMembers] = useState<StaffMember[]>([]);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<StaffRole>("cashier");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setMembers(await api.list());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load staff");
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const created = await api.create({ email: email.trim(), password, role });
      setMembers((current) => [created, ...current]);
      setEmail("");
      setPassword("");
      setRole("cashier");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create the account");
    } finally {
      setBusy(false);
    }
  };

  const changeRole = async (member: StaffMember, next: StaffRole) => {
    setBusy(true);
    setError(null);
    try {
      const updated = await api.update(member.email, { role: next });
      setMembers((current) =>
        current.map((item) => (item.staffId === updated.staffId ? updated : item)),
      );
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not change the role");
    } finally {
      setBusy(false);
    }
  };

  const resetPassword = async (member: StaffMember) => {
    const next = window.prompt(`New password for ${member.email} (at least 8 characters)`);
    if (!next) return;
    if (next.length < 8) {
      setError("Password must be at least 8 characters");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.update(member.email, { password: next });
      setError(`Password reset for ${member.email}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not reset the password");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-5xl flex-col gap-4 p-4 lg:p-6">
      <header className="flex flex-wrap items-end justify-between gap-3 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-neutral-200">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand-red">Manager</p>
          <h1 className="text-3xl font-black tracking-tight">Staff accounts</h1>
          <p className="text-sm text-neutral-500">Create logins, change roles, reset passwords.</p>
        </div>
        <div className="flex gap-2">
          <a href="/admin" className="min-h-11 rounded-xl px-4 py-2 text-sm font-bold text-neutral-700 hover:bg-neutral-100">
            Menu
          </a>
          <a href="/login" className="min-h-11 rounded-xl px-4 py-2 text-sm font-bold text-neutral-700 hover:bg-neutral-100">
            Sign in
          </a>
        </div>
      </header>

      {error && (
        <div role="status" className="rounded-2xl border border-amber-200 bg-amber-50 p-3 text-amber-900">
          {error}
        </div>
      )}

      <section className="space-y-3 rounded-3xl border border-neutral-200 bg-white p-5">
        <h2 className="text-sm font-bold uppercase tracking-wide text-neutral-500">New account</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-xs font-bold uppercase text-neutral-500">
            Email
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="mt-1 w-full rounded-xl border border-neutral-300 px-3 py-3 text-sm font-semibold"
            />
          </label>
          <label className="text-xs font-bold uppercase text-neutral-500">
            Temporary password
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="mt-1 w-full rounded-xl border border-neutral-300 px-3 py-3 text-sm font-semibold"
            />
          </label>
          <label className="text-xs font-bold uppercase text-neutral-500">
            Role
            <select
              aria-label="Role"
              value={role}
              onChange={(event) => setRole(event.target.value as StaffRole)}
              className="mt-1 w-full rounded-xl border border-neutral-300 px-3 py-3 text-sm font-semibold"
            >
              {ROLES.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </label>
        </div>
        <Button
          disabled={busy || !email.includes("@") || password.length < 8}
          onClick={() => void create()}
        >
          {busy ? "Working…" : "Create account"}
        </Button>
      </section>

      <div className="overflow-hidden rounded-3xl border border-neutral-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="bg-neutral-50 text-xs uppercase tracking-wide text-neutral-500">
            <tr>
              <th className="px-4 py-3">Email</th>
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3">Branch</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {members.map((member) => (
              <tr key={member.staffId} className="border-t border-neutral-100">
                <td className="px-4 py-3 font-semibold">{member.email}</td>
                <td className="px-4 py-3">
                  <select
                    aria-label={`Role for ${member.email}`}
                    value={member.role}
                    disabled={busy}
                    onChange={(event) => void changeRole(member, event.target.value as StaffRole)}
                    className="min-h-10 rounded-xl border border-neutral-300 px-2 text-sm font-semibold"
                  >
                    {ROLES.map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="px-4 py-3 text-neutral-500">{member.branchId}</td>
                <td className="px-4 py-3 text-right">
                  <Button
                    size="md"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => void resetPassword(member)}
                  >
                    Reset password
                  </Button>
                </td>
              </tr>
            ))}
            {members.length === 0 && (
              <tr>
                <td className="px-4 py-8 text-center text-neutral-500" colSpan={4}>
                  No staff accounts yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </main>
  );
}
