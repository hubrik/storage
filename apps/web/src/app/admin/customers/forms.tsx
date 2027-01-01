'use client';
import { ActionForm, Field, plain } from '@/components/action-form';
import {
  changeEmail,
  removeEmail,
  saveDetails,
  switchEarlyAccess,
  switchHomeUnlimited,
  switchHostInvited,
  switchHostRenterInvited,
  switchOwnPlaces,
  switchUnlimitedAi,
} from './actions';

export function DetailsForm({
  customer,
}: {
  customer: { id: string; full_name: string | null; phone: string | null };
}) {
  return (
    <ActionForm action={saveDetails} submit="Save details">
      <input type="hidden" name="customer_id" value={customer.id} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Name"
          name="full_name"
          autoComplete="off"
          defaultValue={customer.full_name ?? ''}
          maxLength={120}
          required
        />
        <Field
          label="Phone"
          name="phone"
          type="tel"
          autoComplete="off"
          defaultValue={customer.phone ?? ''}
          maxLength={30}
        />
      </div>
    </ActionForm>
  );
}

export function EmailForm({ customerId, email }: { customerId: string; email: string | null }) {
  return (
    <ActionForm action={changeEmail} submit="Change email">
      <input type="hidden" name="customer_id" value={customerId} />
      <Field
        key={email}
        label="Main email"
        name="email"
        type="email"
        autoComplete="off"
        defaultValue={email ?? ''}
        maxLength={254}
        required
      />
      <p className="text-sm text-muted">
        They sign in with this one. After a change, the old email is told about it and stays below,
        where it still gets copies. Remove it if it was wrong.
      </p>
    </ActionForm>
  );
}

export function RemoveEmailForm({ customerId, email }: { customerId: string; email: string }) {
  return (
    <ActionForm action={removeEmail} submit={`Remove ${email}`} buttonClass={plain}>
      <input type="hidden" name="customer_id" value={customerId} />
      <input type="hidden" name="email" value={email} />
    </ActionForm>
  );
}

export function OwnPlacesForm({ customerId, on }: { customerId: string; on: boolean }) {
  return (
    <ActionForm
      action={switchOwnPlaces}
      submit={on ? 'Switch it off' : 'Switch it on'}
      buttonClass={plain}
    >
      <input type="hidden" name="customer_id" value={customerId} />
      <input type="hidden" name="on" value={on ? 'no' : 'yes'} />
    </ActionForm>
  );
}

export function UnlimitedAiForm({ customerId, on }: { customerId: string; on: boolean }) {
  return (
    <ActionForm
      action={switchUnlimitedAi}
      submit={on ? 'Put the limit back' : 'Take the limit off'}
      buttonClass={plain}
    >
      <input type="hidden" name="customer_id" value={customerId} />
      <input type="hidden" name="on" value={on ? 'no' : 'yes'} />
    </ActionForm>
  );
}

export function HomeUnlimitedForm({ customerId, on }: { customerId: string; on: boolean }) {
  return (
    <ActionForm
      action={switchHomeUnlimited}
      submit={on ? 'Stop giving it for free' : 'Give Unlimited for free'}
      buttonClass={plain}
    >
      <input type="hidden" name="customer_id" value={customerId} />
      <input type="hidden" name="on" value={on ? 'no' : 'yes'} />
    </ActionForm>
  );
}

export function EarlyAccessForm({ customerId, on }: { customerId: string; on: boolean }) {
  return (
    <ActionForm
      action={switchEarlyAccess}
      submit={on ? 'Stop early access' : 'Give early access'}
      buttonClass={plain}
    >
      <input type="hidden" name="customer_id" value={customerId} />
      <input type="hidden" name="on" value={on ? 'no' : 'yes'} />
    </ActionForm>
  );
}

export function HostInvitedForm({ customerId, on }: { customerId: string; on: boolean }) {
  return (
    <ActionForm
      action={switchHostInvited}
      submit={on ? 'Take the invitation back' : 'Let them apply to be a host'}
      buttonClass={plain}
    >
      <input type="hidden" name="customer_id" value={customerId} />
      <input type="hidden" name="on" value={on ? 'no' : 'yes'} />
    </ActionForm>
  );
}

export function HostRenterInvitedForm({ customerId, on }: { customerId: string; on: boolean }) {
  return (
    <ActionForm
      action={switchHostRenterInvited}
      submit={on ? 'Stop them finding a host' : 'Let them store with a host'}
      buttonClass={plain}
    >
      <input type="hidden" name="customer_id" value={customerId} />
      <input type="hidden" name="on" value={on ? 'no' : 'yes'} />
    </ActionForm>
  );
}
