-- Prices on the home page: visitors read them, and nothing else changes.
begin;
select no_plan();

update public.settings
set bin_price_cents = 1600, shelf_price_cents = 1700, oversized_price_cents = 3100,
  intake_fee_cents = 400, bin_intake_fee_cents = 1100, commission_rate_bps = 2500,
  home_plan_price_cents = 1200, free_rooms = 2, free_things = 60;

set local role anon;
select results_eq(
  $$ select bin_price_cents, shelf_price_cents, oversized_price_cents, intake_fee_cents,
       bin_intake_fee_cents, commission_rate_bps from public.storefront_settings $$,
  $$ values (1600, 1700, 3100, 400, 1100, 2500) $$,
  'a visitor sees the prices as they are in Settings');
select results_eq(
  $$ select home_plan_price_cents, free_rooms, free_things from public.storefront_settings $$,
  $$ values (1200, 2, 60) $$, 'and the plan for home');
select throws_ok($$ update public.storefront_settings set bin_price_cents = 1 $$, '42501', null,
  'but cannot change one');
select throws_ok($$ select minimum_price_cents from public.settings $$, '42501', null,
  'or read the settings behind them');
reset role;

select columns_are('public', 'storefront_settings', array[
  'return_window_days', 'privacy_email', 'bin_price_cents', 'shelf_price_cents',
  'oversized_price_cents', 'intake_fee_cents', 'bin_intake_fee_cents', 'commission_rate_bps',
  'home_plan_price_cents', 'free_rooms', 'free_things',
  'business_name', 'business_address', 'support_email', 'support_phone'
], 'only these settings are public');

select * from finish();
rollback;
