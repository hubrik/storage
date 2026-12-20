// The last customers picked, kept on the phone so intake can start without signal.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { z } from 'zod';

const KEY = 'storage.staff.recent-customers.v1';
const recentSchema = z.array(
  z.object({
    id: z.uuid(),
    full_name: z.string().nullable(),
    email: z.string().nullable(),
    phone: z.string().nullable(),
  }),
);
export type RecentCustomer = z.infer<typeof recentSchema>[number];

export async function loadRecent(): Promise<RecentCustomer[]> {
  const raw = await AsyncStorage.getItem(KEY);
  const parsed = recentSchema.safeParse(raw ? JSON.parse(raw) : []);
  return parsed.success ? parsed.data : [];
}

export async function rememberCustomer(c: RecentCustomer) {
  const list = (await loadRecent()).filter((r) => r.id !== c.id);
  const pick = { id: c.id, full_name: c.full_name, email: c.email, phone: c.phone };
  await AsyncStorage.setItem(KEY, JSON.stringify([pick, ...list].slice(0, 20)));
}
