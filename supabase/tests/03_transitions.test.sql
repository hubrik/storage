-- Phase 1 check: every allowed and every blocked status transition.
begin;
select plan(1 + 9 * 8 + 5);

-- The rule table matches docs/build-plan.md exactly (21 rules).
select set_eq(
  $$ select coalesce(from_status::text, 'new'), to_status::text from private.item_transitions $$,
  $$ values ('new','expected'), ('expected','in_transit'), ('in_transit','expected'), ('new','in_transit'), ('in_transit','stored'),
            ('new','stored'), ('stored','for_sale'), ('for_sale','stored'), ('for_sale','sold'),
            ('sold','handed_over'), ('handed_over','stored'), ('sold','for_sale'), ('stored','return_requested'),
            ('for_sale','return_requested'), ('return_requested','ready'), ('return_requested','stored'), ('ready','stored'), ('ready','returned'), ('stored','returned'), ('stored','handed_over'), ('return_requested','returned') $$,
  'transition rules match the plan');

-- One item per starting status, created directly (bypassing RPCs on purpose).
create temporary table t_items (from_status public.item_status, item_id uuid) on commit drop;
grant select on t_items to authenticated;
select set_config('storage.item_write', 'on', true);
select set_config('storage.transition', 'on', true);
insert into t_items
select s, private.create_item('00000000-0000-4000-a000-000000000011', 'stored')
from unnest(enum_range(null::public.item_status)) as s;
update public.items i set status = t.from_status from t_items t where t.item_id = i.id;
select set_config('storage.transition', '', true);

-- For every (from, to) pair with from <> to, transition_item lives iff the rule exists.
-- Each check runs in a savepoint so a blocked attempt does not change the item.
create function pg_temp.try_transition(p_item uuid, p_to public.item_status)
returns boolean language plpgsql as $$
begin
  perform private.transition_item(p_item, p_to);
  raise exception 'rollback' using errcode = 'P0003';
exception
  when sqlstate 'P0003' then return true;
  when sqlstate '22023' then return false;
end;
$$;

select is(
  pg_temp.try_transition(t.item_id, to_s),
  private.transition_allowed(t.from_status, to_s),
  format('%s -> %s is %s', t.from_status, to_s,
    case when private.transition_allowed(t.from_status, to_s) then 'allowed' else 'blocked' end)
)
from t_items t
cross join unnest(enum_range(null::public.item_status)) as to_s
where to_s <> t.from_status
order by t.from_status, to_s;

-- New items: only expected, in_transit and stored are valid starting statuses.
select throws_ok(
  $$ select private.create_item('00000000-0000-4000-a000-000000000011', 'for_sale') $$,
  '22023', null, 'a new item cannot start as for_sale');
select lives_ok(
  $$ select private.create_item('00000000-0000-4000-a000-000000000011', 'expected') $$,
  'a new item can start as expected');

-- Status cannot be changed by a plain update, even by staff.
select tests.act_as('00000000-0000-4000-a000-000000000002');
select throws_ok(
  format($$ update public.items set status = 'sold' where id = %L $$,
    (select item_id from t_items where from_status = 'for_sale')),
  '42501', null, 'staff cannot set status with a plain update');
select throws_ok(
  $$ select private.transition_item(gen_random_uuid(), 'stored') $$,
  '42501', null, 'clients cannot call transition_item directly');
select tests.reset_role();

-- A transition to the same status is a no-op, not an error.
select is(private.transition_item((select item_id from t_items where from_status = 'stored'), 'stored'),
  'stored'::public.item_status, 'transitioning to the current status changes nothing');

select * from finish();
rollback;
