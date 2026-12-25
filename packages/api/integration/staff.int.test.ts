import { describe, expect, it } from 'vitest';
import { addStaff, clockIn, clockOut, getMyProfile, getStaffMember, removeStaff } from '../src';
import { serviceClient, signedIn } from './setup';

const address = () => `team-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@storage.test`;
const SITE = '10000000-0000-4000-a000-000000000002';
const person = { full_name: 'Tess Team', phone: '', role: 'staff' as const, site_id: SITE };

describe('add-staff edge function', () => {
  it('lets an admin add someone, who can work until they leave, and come back', async () => {
    const admin = await signedIn('admin@storage.test');
    const svc = serviceClient();
    const email = address();
    const { id } = await addStaff(admin, { ...person, email });
    const { data: mail } = await svc.from('emails').select('subject').eq('to_email', email);
    expect(mail).toEqual([{ subject: 'You are on the STOR.IST team' }]);
    expect((await getStaffMember(admin, id))?.site?.name).toBe('Nelson unit');

    await svc.auth.admin.updateUserById(id, { password: 'password123' });
    const them = await signedIn(email);
    expect((await getMyProfile(them))?.role).toBe('staff');
    expect((await clockIn(them)).ended_at).toBeNull();
    expect((await clockOut(them, 0)).ended_at).not.toBeNull();
    await expect(addStaff(admin, { ...person, email })).rejects.toThrow('on the team already');

    await removeStaff(admin, id);
    expect((await getMyProfile(them))?.role).toBe('customer');
    await expect(clockIn(them)).rejects.toThrow('Only the team can clock in');

    const back = await addStaff(admin, { ...person, email, role: 'driver' });
    expect(back.id).toBe(id);
    expect((await getMyProfile(them))?.role).toBe('driver');
  });

  it('refuses staff, and an email that a customer uses', async () => {
    const staff = await signedIn('staff@storage.test');
    await expect(addStaff(staff, { ...person, email: address() })).rejects.toThrow('Only admins');
    const admin = await signedIn('admin@storage.test');
    await expect(addStaff(admin, { ...person, email: 'maya@storage.test' })).rejects.toThrow(
      'belongs to a customer',
    );
    await expect(addStaff(admin, { ...person, email: address(), site_id: null })).rejects.toThrow(
      'Pick the site they work at',
    );
  });
});
