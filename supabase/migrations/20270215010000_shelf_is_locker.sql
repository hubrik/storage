-- Customers read "locker" for what we call a shelf. Only the words of what they are told change, in the
-- functions for their own places. `save_shelf` is also for the team, where a locker is a room, so it
-- says neither. The kind stays 'shelf' everywhere.
do $do$
declare
  v record;
  v_def text;
begin
  for v in
    select * from (values
      ('public.change_own_place_kind(uuid, public.location_kind)',
        'A shelf goes in an area or on a floor.', 'A locker goes in an area or on a floor.'),
      ('public.change_own_place_kind(uuid, public.location_kind)',
        'Only bins go on a shelf.', 'Only bins go in a locker.'),
      ('public.place_own_bin(uuid, uuid, integer, jsonb)',
        'Only a bin goes on a level of a shelf', 'Only a bin goes on a level of a locker'),
      ('public.place_own_bin(uuid, uuid, integer, jsonb)',
        'Say where on the shelf it goes', 'Say where in the locker it goes'),
      ('public.add_own_place(uuid, public.location_kind, text, uuid, text, uuid, boolean)',
        'That is a lot of bins and shelves.', 'That is a lot of bins and lockers.'),
      ('public.save_shelf(uuid, integer, integer, jsonb)',
        'A bin on this shelf was moved or removed.', 'One of these bins was moved or removed.'),
      ('public.save_shelf(uuid, integer, integer, jsonb)',
        '% is not on a level of this shelf', '% is not on one of these levels')
    ) as t (fn, was, becomes)
  loop
    v_def := pg_get_functiondef(v.fn::regprocedure);
    if position(v.was in v_def) = 0 then
      raise exception '% is not as expected', v.fn;
    end if;
    execute replace(v_def, v.was, v.becomes);
  end loop;
end;
$do$;
