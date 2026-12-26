-- The home page shows what keeping things costs, to people who are not signed in. Same view as
-- before with the prices added; the other settings stay private.
create or replace view public.storefront_settings as
select
  return_window_days,
  privacy_email,
  bin_price_cents,
  shelf_price_cents,
  oversized_price_cents,
  intake_fee_cents,
  bin_intake_fee_cents,
  commission_rate_bps
from public.settings;
