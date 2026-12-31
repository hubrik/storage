-- The team reads "locker" for a shelf too now, as customers do, and "room" for what it called a
-- locker. Only the words of what people are told change. The kinds stay 'shelf' and 'locker'.
do $do$
declare
  v record;
  v_def text;
begin
  for v in
    select * from (values
      ('public.set_floor(uuid, uuid)',
        'Only a locker or a floor spot can move', 'Only a room or a floor spot can move'),
      ('public.save_map(uuid, integer, integer, text, jsonb, jsonb)',
        'No such site, floor or locker', 'No such site, floor or room'),
      ('public.save_shelf(uuid, integer, integer, jsonb)', 'No such shelf', 'No such locker'),
      ('private.check_shelf_on_floor()',
        'A shelf cannot sit inside a floor', 'A locker cannot sit inside a floor'),
      ('private.check_item_size()', 'move it to a shelf or spot first', 'move it to a locker or spot first'),
      ('public.move_bin_to_shelf(text, text)', 'Then scan a shelf label', 'Then scan a locker label'),
      ('public.receive_item(text, text)',
        'Scan a bin, shelf or floor spot first', 'Scan a bin, locker or floor spot first'),
      ('public.put_back_item(uuid, text, text)',
        'Scan a bin, shelf or spot label', 'Scan a bin, locker or spot label'),
      ('public.intake_item(uuid, text, uuid, public.size_category, text, text)',
        'Scan a bin, shelf or spot label first', 'Scan a bin, locker or spot label first'),
      ('public.intake_item(uuid, text, uuid, public.size_category, text, text)',
        'On a shelf it needs its own label.', 'In a locker it needs its own label.'),
      ('public.intake_item(uuid, text, uuid, public.size_category, text, text)',
        'Oversized items go on a shelf or in a spot', 'Oversized items go in a locker or in a spot'),
      ('private.put_item(uuid, uuid, text, boolean)',
        'Put the item in a bin, on a shelf or in a spot', 'Put the item in a bin, in a locker or in a spot'),
      ('private.put_item(uuid, uuid, text, boolean)',
        'Oversized items go on a shelf or in a spot', 'Oversized items go in a locker or in a spot'),
      ('private.put_item(uuid, uuid, text, boolean)',
        'Store an arriving item in a bin, on a shelf or in a spot first',
        'Store an arriving item in a bin, in a locker or in a spot first'),
      ('public.pull_item(uuid, text, text)', 'Scan the collection shelf', 'Scan the collection locker'),
      -- Customers read these two, about the same locker.
      ('public.keep_stored(uuid)', 'waiting on the collection shelf', 'waiting in the collection locker'),
      ('private.notify_item_status()', 'It is on the collection shelf', 'It is in the collection locker')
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
