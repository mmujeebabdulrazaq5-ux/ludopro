-- Run once in the Supabase SQL Editor: the lucky wheel now pays 8 coin prizes (0 to 1,000).
create or replace function public.spin_wheel() returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  me uuid := auth.uid();
  amounts int[] := array[50, 200, 0, 500, 100, 1000, 300, 400];   -- same order as WHEEL_REWARDS in src/App.tsx
  weights int[] := array[25, 18, 10, 4, 25, 2, 10, 6];            -- chance in % (they add up to 100)
  roll numeric := random() * 100;
  acc numeric := 0;
  idx int := 0;
  i int;
begin
  if me is null then raise exception 'Please sign in first.'; end if;
  for i in 1..8 loop
    acc := acc + weights[i];
    if roll < acc then idx := i - 1; exit; end if;
  end loop;
  update profiles
     set last_spin_at = now(), coins = coins + amounts[idx + 1]
   where id = me and (last_spin_at is null or last_spin_at < now() - interval '24 hours');
  if not found then raise exception 'You already spun today. Come back later.'; end if;
  return idx;
end $$;

notify pgrst, 'reload schema';
