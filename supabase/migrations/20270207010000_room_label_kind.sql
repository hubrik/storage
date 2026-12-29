-- A label can go on a whole place, a floor or an area too. One word for the three, so that an area that
-- becomes a floor keeps its label. On its own, because a new value cannot be used where it is added.
alter type public.label_target add value 'room';
