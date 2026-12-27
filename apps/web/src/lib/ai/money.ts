import 'server-only';
import {
  cancelHomePlan,
  cardLine,
  describeBill,
  describePlanPayment,
  describeStatement,
  getHomePlan,
  getMyBill,
  getMyCard,
  getPayoutSummary,
  listMyStatements,
  listPlanPayments,
  moneyDay,
  paymentDay,
  requestPayout,
  statementMonth,
} from '@storage/api';
import { APPLE_SUBSCRIPTIONS_URL, formatCents, formatPrice } from '@storage/core';
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { addTool, page, type Asker } from './tool';

/** Bills, sales money and the plan. Only the person's own, never those of a team. */
export function moneyTools(server: McpServer, me: Asker) {
  addTool(server, me, 'get_money', {
    title: 'Look at bills, sales and the plan',
    description:
      'This month’s storage bill so far, past bills, the card on file, money from sales that can be paid out, and the Unlimited plan with its payments.',
    kind: 'look',
    input: {},
    run: async () => {
      const [bill, card, statements, payout, plan, payments] = await Promise.all([
        getMyBill(me.db),
        getMyCard(me.db, me.userId),
        listMyStatements(me.db, me.userId),
        getPayoutSummary(me.db),
        getHomePlan(me.db, me.userId),
        listPlanPayments(me.db, me.userId),
      ]);
      const words = describeBill(bill);
      return {
        this_month: {
          storage: formatCents(bill.storage),
          made_up_of: words.parts,
          taking_in_and_trips: formatCents(bill.intake),
          from_sales: formatCents(bill.credit),
          to_pay: formatCents(bill.due),
          note: words.coverLine,
        },
        card: cardLine(card),
        change_the_card_at: page('/money'),
        past_bills: statements.map((s) => ({
          month: statementMonth(s.period),
          to_pay: formatCents(s.amount_due),
          ...describeStatement(s),
        })),
        payout: {
          can_be_paid_out: formatCents(payout.payable),
          not_yet: formatCents(payout.pending_credit),
          more_from: payout.next_available_at && moneyDay(payout.next_available_at),
          smallest_payout: formatCents(payout.minimum),
          bank_account: payout.bank_ready ? 'Ready' : `They add one at ${page('/money')}`,
          asked_for: payout.open_request && {
            amount: formatCents(payout.open_request.amount),
            on: moneyDay(payout.open_request.created_at),
          },
        },
        plan: {
          name: plan.unlimited ? 'Unlimited' : 'Free',
          price: plan.source && `${formatPrice(plan.price_cents, plan.currency)} a month`,
          paid_through: plan.source === 'apple' ? 'Apple' : plan.source && 'the website',
          [plan.cancels ? 'ends_on' : 'renews_on']: plan.paid_until && moneyDay(plan.paid_until),
          payments: payments.map((p) => ({
            on: paymentDay(p.paid_at),
            amount: formatPrice(p.amount_cents, p.currency),
            how: describePlanPayment(p),
          })),
        },
      };
    },
  });

  addTool(server, me, 'request_payout', {
    title: 'Ask for a payout',
    description: 'Asks for all the money from sales that can be paid out, to their bank account.',
    kind: 'change',
    input: {},
    ask: async () => {
      const p = await getPayoutSummary(me.db);
      if (p.open_request) throw new Error('They already asked for a payout. It is on its way.');
      if (!p.bank_ready)
        throw new Error(`They have to add their bank account first, at ${page('/money')}.`);
      if (p.payable < p.minimum || p.payable <= 0)
        throw new Error(
          `There is ${formatCents(p.payable)} to pay out now, and the smallest payout is ${formatCents(p.minimum)}.`,
        );
      return `Pay out ${formatCents(p.payable)} to their bank account. It then no longer pays for their storage.`;
    },
    run: async (_, a) => ({
      done: true,
      amount: formatCents((await requestPayout(me.db, a.newId)).amount),
    }),
  });

  addTool(server, me, 'change_plan', {
    title: 'Stop or keep the Unlimited plan',
    description:
      'stop: the plan ends after the month that is paid. keep: it goes on after all. An AI like you works only with this plan.',
    kind: 'change',
    input: { action: z.enum(['stop', 'keep']) },
    ask: async (_, a) => {
      const plan = await getHomePlan(me.db, me.userId);
      if (!plan.source)
        throw new Error('They have Unlimited for free, so there is nothing to stop or keep.');
      if (plan.source === 'apple')
        throw new Error(
          `They bought the plan from Apple, and change it at ${APPLE_SUBSCRIPTIONS_URL}.`,
        );
      const until = plan.paid_until ? moneyDay(plan.paid_until) : 'the end of this month';
      return a.action === 'stop'
        ? `Stop the Unlimited plan. It works until ${until}. After that they can still see and change what they have at home, but not add more than the free plan has, and their AI is no longer connected.`
        : `Keep the Unlimited plan, for ${formatPrice(plan.price_cents, plan.currency)} a month. The next payment is on ${until}.`;
    },
    run: async (_, a) => {
      await cancelHomePlan(me.db, a.action === 'stop');
      return 'Done.';
    },
  });
}
