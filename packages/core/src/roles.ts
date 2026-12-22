import { z } from 'zod';

export const ROLES = ['customer', 'staff', 'driver', 'admin'] as const;
export const roleSchema = z.enum(ROLES);
export type Role = z.infer<typeof roleSchema>;

/** Staff, drivers and admins are invited; customers sign up with an email code. */
export function isStaffRole(role: Role): boolean {
  return role === 'staff' || role === 'driver' || role === 'admin';
}

export const ROLE_LABELS: Record<Role, string> = {
  customer: 'Customer',
  staff: 'Staff',
  driver: 'Driver',
  admin: 'Admin',
};
