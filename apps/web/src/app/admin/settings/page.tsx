import { getSettings } from '@storage/api';
import { requireTeam } from '@/lib/auth';
import { SettingsForm } from './form';

export const metadata = { title: 'Settings' };

export default async function SettingsPage() {
  const { supabase, role } = await requireTeam();
  const settings = await getSettings(supabase);
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-display text-3xl font-bold">Settings</h1>
        <p className="text-muted">
          Prices and rules used for every bill and sale.
          {role !== 'admin' && ' Only admins can change them.'}
        </p>
      </div>
      <SettingsForm settings={settings} editable={role === 'admin'} />
    </div>
  );
}
