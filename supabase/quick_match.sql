-- =====================================================================================
-- QUICK MATCH: play a bet match against a random online player (same bet), no friend needed.
-- Run this whole file once in the Supabase SQL Editor (safe to re-run).
-- =====================================================================================
create table if not exists public.match_queue (
  user_id   uuid primary key references public.profiles(id) on delete cascade,
  bet       integer not null,
  joined_at timestamptz not null default now(),
  last_ping timestamptz not null default now()
);
alter table public.match_queue enable row level security;     -- no policies: only the functions below touch it
revoke all on public.match_queue from anon, authenticated;

-- Called when you tap "Find opponent" and then again every few seconds while you wait.
-- Returns 'matched' (a match now exists, the app opens it) or 'waiting'.
create or replace function public.find_match(p_bet int) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); opp uuid; v_users uuid[]; v_match uuid; ca int; cb int;
begin
  if me is null then raise exception 'Please sign in first.'; end if;
  if p_bet not in (500, 1000, 1500, 2000, 2500, 3000, 5000) then raise exception 'Invalid bet.'; end if;
  perform _abort_stale(me);
  if _status_of(me) = 'in_match' then delete from match_queue where user_id = me; return 'matched'; end if;
  if _status_of(me) <> 'idle' then raise exception 'Finish your current room or match first.'; end if;
  if (select coins from profiles where id = me) < p_bet then raise exception 'You need % coins for this bet.', p_bet; end if;

  delete from match_queue where last_ping < now() - interval '25 seconds';

  -- take the player who has waited longest with the same bet
  select q.user_id into opp from match_queue q
   where q.bet = p_bet and q.user_id <> me and _is_online(q.user_id) and _status_of(q.user_id) = 'idle'
   order by q.joined_at limit 1 for update skip locked;

  if opp is not null then
    perform 1 from profiles where id in (me, opp) order by id for update;   -- lock both wallets in a fixed order
    select coins into ca from profiles where id = me;
    select coins into cb from profiles where id = opp;
    if cb < p_bet then
      delete from match_queue where user_id = opp;                           -- he can no longer afford it
    elsif ca >= p_bet then
      update profiles set coins = coins - p_bet where id in (me, opp);
      v_users := case when ludo_roll_die() % 2 = 0 then array[opp, me] else array[me, opp] end;
      v_match := _create_match('random', v_users, p_bet, null);
      delete from match_queue where user_id in (me, opp);
      return 'matched';
    end if;
  end if;

  insert into match_queue (user_id, bet) values (me, p_bet)
  on conflict (user_id) do update
    set last_ping = now(),
        bet = excluded.bet,
        joined_at = case when match_queue.bet = excluded.bet then match_queue.joined_at else now() end;
  return 'waiting';
end $$;

create or replace function public.cancel_find_match() returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Please sign in first.'; end if;
  delete from match_queue where user_id = auth.uid();
end $$;

revoke execute on function public.find_match(int), public.cancel_find_match() from public, anon;
grant execute on function public.find_match(int), public.cancel_find_match() to authenticated;
notify pgrst, 'reload schema';
