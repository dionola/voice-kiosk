import { desc, eq } from "drizzle-orm";
import type { StaffCreateInput, StaffMember, StaffUpdateInput } from "@kiosk/contracts";

import { hashPassword } from "../auth";
import { db } from "../db";
import { staffUsers } from "../db/schema";
import { ConflictError, NotFoundError } from "../domain/errors";
import { newId } from "../domain/ids";

const BRANCH_ID = "demo";

type StaffRow = typeof staffUsers.$inferSelect;

function view(row: StaffRow): StaffMember {
  return {
    staffId: row.id,
    email: row.email,
    role: row.role as StaffMember["role"],
    branchId: row.branchId,
  };
}

export async function listStaff(): Promise<StaffMember[]> {
  const rows = await db.select().from(staffUsers).orderBy(desc(staffUsers.createdAt));
  return rows.map(view);
}

export async function createStaff(input: StaffCreateInput): Promise<StaffMember> {
  const email = input.email.trim().toLowerCase();
  const [existing] = await db
    .select({ id: staffUsers.id })
    .from(staffUsers)
    .where(eq(staffUsers.email, email))
    .limit(1);
  if (existing) throw new ConflictError("That email is already registered");
  const [row] = await db
    .insert(staffUsers)
    .values({
      id: newId("staff"),
      email,
      passwordHash: hashPassword(input.password),
      role: input.role,
      branchId: BRANCH_ID,
    })
    .returning();
  if (!row) throw new ConflictError("Could not create the staff account");
  return view(row);
}

export async function updateStaff(email: string, input: StaffUpdateInput): Promise<StaffMember> {
  const [current] = await db
    .select()
    .from(staffUsers)
    .where(eq(staffUsers.email, email.toLowerCase()))
    .limit(1);
  if (!current) throw new NotFoundError("Staff member not found");
  const [row] = await db
    .update(staffUsers)
    .set({
      role: input.role ?? current.role,
      passwordHash: input.password ? hashPassword(input.password) : current.passwordHash,
    })
    .where(eq(staffUsers.id, current.id))
    .returning();
  if (!row) throw new NotFoundError("Staff member not found");
  return view(row);
}
