// What they have at home, what is free, and the monthly plan. On an iPhone it is sold here.
import { appTermsToAccept, getHomePlan, moneyDay } from '@storage/api';
import { APPLE_SUBSCRIPTIONS_URL, formatPrice, usedLine, type HomePlan } from '@storage/core';
import { useFocusEffect } from 'expo-router';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useState } from 'react';
import { BackScreen } from '@/components/back-screen';
import { LegalButton, TermsFirst } from '@/components/legal-button';
import { Body, Button, ErrorText, Outcome } from '@/components/primitives';
import { plainError } from '@/lib/plain-error';
import { SELLS_PLAN, usePlanStore } from '@/lib/plan-store';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

/** Apple's own terms for apps, which cover what is bought in the App Store. */
const APPLE_TERMS = 'https://www.apple.com/legal/internet-services/itunes/dev/stdeula/';

export default function PlanScreen() {
  const me = useSession().profile?.id;
  const [plan, setPlan] = useState<HomePlan>();
  const [problem, setProblem] = useState<string>();
  /** The terms are open, and buying goes on once they are accepted. */
  const [accepting, setAccepting] = useState(false);
  const [checking, setChecking] = useState(false);
  const [notYet, setNotYet] = useState<string>();

  const reload = useCallback(async () => {
    if (!me) return;
    try {
      setPlan(await getHomePlan(supabase, me));
      setProblem(undefined);
    } catch {
      setProblem('Could not load your plan. Check your connection.');
    }
  }, [me]);
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );
  const store = usePlanStore(me, () => void reload());

  /** Our terms first, unless they accepted the ones in force. */
  async function buy() {
    if (!me) return;
    setChecking(true);
    setNotYet(undefined);
    try {
      if (await appTermsToAccept(supabase, me)) setAccepting(true);
      else store.buy();
    } catch (e) {
      setNotYet(plainError(e, 'Could not open the terms. Check your connection and try again.'));
    } finally {
      setChecking(false);
    }
  }

  return (
    <BackScreen
      title="Your plan"
      detail="For what you keep at home. What you store with us is on your bill, and does not count here."
      loading={!plan}
      problem={plan ? undefined : problem}
      onReload={reload}
    >
      {plan &&
        (plan.unlimited ? (
          <Unlimited plan={plan} />
        ) : (
          <Body>
            Free. You use {usedLine(plan)}. When that is full, you can still move, change and remove
            everything.
          </Body>
        ))}
      {plan && !plan.unlimited && SELLS_PLAN && (
        <>
          {store.price ? (
            <>
              <Body>
                Unlimited: as many areas and things as you like, for {store.price} a month. Apple
                charges it to your Apple Account every month until you cancel. You can cancel any
                time in the settings of your iPhone, at least a day before the next payment.
              </Body>
              <Button
                label={`Get Unlimited for ${store.price} a month`}
                onPress={() => void buy()}
                busy={checking || !!store.busy}
              />
              {notYet && <ErrorText>{notYet}</ErrorText>}
              <TermsFirst
                visible={accepting}
                customerId={me}
                onAccepted={() => {
                  setAccepting(false);
                  store.buy();
                }}
                onClose={() => setAccepting(false)}
              />
            </>
          ) : (
            !store.loading && (
              <ErrorText>
                The App Store cannot be reached now. Try again later to get Unlimited.
              </ErrorText>
            )
          )}
          <Button
            label="Restore what I bought"
            variant="secondary"
            onPress={store.restore}
            busy={!!store.busy}
          />
          <LegalButton kind="app_terms" label="App and plan terms" customerId={me} />
          <Button
            label="Apple’s terms of use"
            variant="secondary"
            onPress={() => void WebBrowser.openBrowserAsync(APPLE_TERMS)}
          />
          <LegalButton kind="privacy" label="Privacy policy" />
        </>
      )}
      {store.result && <Outcome {...store.result} />}
    </BackScreen>
  );
}

function Unlimited({ plan }: { plan: HomePlan }) {
  const until = plan.paid_until && moneyDay(plan.paid_until);
  return (
    <>
      <Body>Unlimited. You have {usedLine(plan)}.</Body>
      {!plan.status ? (
        <Body>It is free for you.</Body>
      ) : plan.status === 'past_due' ? (
        <ErrorText>
          {plan.source === 'apple'
            ? 'Apple could not take your last payment, and will try again. Check how you pay Apple.'
            : 'Your last card payment did not go through. We will try again in a few days.'}
        </ErrorText>
      ) : plan.cancels ? (
        <Body>It ends on {until}, and nothing more is charged.</Body>
      ) : (
        <Body>
          {formatPrice(plan.price_cents, plan.currency)} a month. The next payment is on {until}.
        </Body>
      )}
      {plan.source === 'apple' && (
        <>
          <Body muted>You pay through Apple. Change or cancel it with your Apple Account.</Body>
          <Button
            label="Open my Apple subscriptions"
            variant="secondary"
            onPress={() => void Linking.openURL(APPLE_SUBSCRIPTIONS_URL)}
          />
        </>
      )}
    </>
  );
}
