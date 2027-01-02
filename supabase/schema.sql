-- =====================================================================================
-- LUDO MASTER PRO : Supabase backend
-- Paste this WHOLE file into Supabase > SQL Editor > New query > Run. Safe to run again.
--
-- What it creates
--   * profiles (name, coins, wins, picture version)      * friends + friend requests
--   * bet challenges, private rooms, matches             * server-side Ludo engine (dice, rules, payouts)
--   * "avatars" storage bucket (profile pictures)        * leaderboard
-- Nothing can be changed directly from the browser: every action goes through the functions
-- below, which check who is calling, so coins and dice cannot be faked.
--
-- ALSO DO (once, in the dashboard): set up custom SMTP, then Authentication > Sign In / Providers > Email > turn ON "Confirm email" (see README step 3).
-- (Supabase's built-in mailer only sends to your own team and only 2 mails/hour, so players could not sign up.)
-- =====================================================================================

-- ------------------------------------------------------------------ tables
create table if not exists public.profiles (
  id              uuid primary key references auth.users(id) on delete cascade,
  username        text not null check (username ~ '^[A-Za-z0-9_]{3,16}$'),
  coins           integer not null default 5000 check (coins >= 0),
  wins            integer not null default 0,
  losses          integer not null default 0,
  av              integer not null default 0,      -- picture version (0 = no picture)
  av_seq          integer not null default 0,
  last_seen       timestamptz not null default now(),
  last_refill_at  timestamptz,
  created_at      timestamptz not null default now()
);
create unique index if not exists profiles_username_lower_key on public.profiles (lower(username));

create table if not exists public.friend_requests (
  from_id uuid not null references public.profiles(id) on delete cascade,
  to_id   uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (from_id, to_id)
);
create table if not exists public.friends (               -- stored in both directions
  user_id   uuid not null references public.profiles(id) on delete cascade,
  friend_id uuid not null references public.profiles(id) on delete cascade,
  primary key (user_id, friend_id)
);
create table if not exists public.challenges (
  id         uuid primary key default gen_random_uuid(),
  from_id    uuid not null references public.profiles(id) on delete cascade,
  to_id      uuid not null references public.profiles(id) on delete cascade,
  bet        integer not null,
  status     text not null default 'pending',            -- pending | accepted | declined | cancelled
  match_id   uuid,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create table if not exists public.rooms (
  code       text primary key,
  host_id    uuid not null references public.profiles(id) on delete cascade,
  match_id   uuid,
  created_at timestamptz not null default now()
);
create table if not exists public.room_players (
  room_code text not null references public.rooms(code) on delete cascade,
  user_id   uuid primary key references public.profiles(id) on delete cascade,  -- one room per player
  joined_at timestamptz not null default now()
);
create table if not exists public.room_invites (
  from_id uuid not null references public.profiles(id) on delete cascade,
  to_id   uuid not null references public.profiles(id) on delete cascade,
  code    text not null references public.rooms(code) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (from_id, to_id)
);
create table if not exists public.matches (
  id              uuid primary key default gen_random_uuid(),
  kind            text not null,                         -- challenge | room
  bet             integer not null default 0,
  status          text not null default 'active',        -- active | finished | aborted
  room_code       text,
  member_ids      uuid[] not null,
  state           jsonb not null,
  seq             integer not null default 0,
  turn_started_at timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  winner_id       uuid,
  created_at      timestamptz not null default now(),
  finished_at     timestamptz
);
create table if not exists public.match_members (
  match_id uuid not null references public.matches(id) on delete cascade,
  user_id  uuid not null references public.profiles(id) on delete cascade,
  color    text not null,
  seat     integer not null,
  afk      integer not null default 0,
  left_at  timestamptz,
  primary key (match_id, user_id)
);
create index if not exists match_members_user_idx on public.match_members (user_id);
create index if not exists matches_active_idx on public.matches (status) where status = 'active';

-- ------------------------------------------------------------------ new account -> profile
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_name text := coalesce(new.raw_user_meta_data ->> 'username', '');
begin
  if v_name !~ '^[A-Za-z0-9_]{3,16}$' then
    raise exception 'Username must be 3-16 letters, numbers or _';
  end if;
  insert into public.profiles (id, username) values (new.id, v_name);
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- =====================================================================================
-- LUDO ENGINE (internal, same rules as the offline game in the app)
-- state = { players:[colours], turn, phase: ROLL|SELECT|OVER, dice, sixes, pieces:{colour:[4 steps]},
--           valid:[idx], winner, left:[colours], log:[...], last:{...what just happened} }
-- step: -1 base, 0..50 shared circuit, 51..55 home column, 56 finished
-- =====================================================================================
create or replace function public.ludo_start_index(p_color text) returns int
language sql immutable as $$
  select case p_color when 'red' then 0 when 'green' then 13 when 'yellow' then 26 else 39 end $$;

create or replace function public.ludo_is_safe(p_abs int) returns boolean
language sql immutable as $$ select p_abs = any (array[0,8,13,21,26,34,39,47]) $$;

create or replace function public.ludo_seats(p_n int) returns text[]
language sql immutable as $$
  select case when p_n <= 2 then array['red','yellow']
              when p_n = 3  then array['red','green','yellow']
              else array['red','green','yellow','blue'] end $$;

create or replace function public.ludo_log(p_state jsonb, p_msg text) returns jsonb
language sql immutable as $$
  select p_state || jsonb_build_object('log',
    coalesce((select jsonb_agg(x order by ord) from (
        select x, ord from jsonb_array_elements(to_jsonb(p_msg) || (p_state -> 'log')) with ordinality as t(x, ord)
        order by ord limit 40) q), '[]'::jsonb)) $$;

create or replace function public.ludo_new_state(p_colors text[]) returns jsonb
language sql immutable as $$
  select jsonb_build_object(
    'players', to_jsonb(p_colors), 'turn', 0, 'phase', 'ROLL', 'dice', 0, 'sixes', 0,
    'pieces', jsonb_build_object('red','[-1,-1,-1,-1]'::jsonb,'green','[-1,-1,-1,-1]'::jsonb,
                                 'yellow','[-1,-1,-1,-1]'::jsonb,'blue','[-1,-1,-1,-1]'::jsonb),
    'valid', '[]'::jsonb, 'winner', null, 'left', '[]'::jsonb,
    'log', jsonb_build_array(initcap(p_colors[1]) || ' starts the match'),
    'last', jsonb_build_object('type', 'start')) $$;

create or replace function public.ludo_valid_moves(p_pieces jsonb, p_color text, p_dice int) returns jsonb
language plpgsql immutable as $$
declare i int; v_step int; v_res jsonb := '[]'::jsonb;
begin
  for i in 0..3 loop
    v_step := (p_pieces -> p_color ->> i)::int;
    if v_step = -1 then
      if p_dice = 6 then v_res := v_res || to_jsonb(i); end if;
    elsif v_step < 56 and v_step + p_dice <= 56 then
      v_res := v_res || to_jsonb(i);
    end if;
  end loop;
  return v_res;
end $$;

-- hand the turn to the next player who has not left the match
create or replace function public.ludo_next_turn(p_state jsonb) returns jsonb
language plpgsql immutable as $$
declare v_n int := jsonb_array_length(p_state -> 'players'); v_t int := (p_state ->> 'turn')::int; v_k int; v_c text;
begin
  for v_k in 1..v_n loop
    v_t := (v_t + 1) % v_n;
    v_c := p_state -> 'players' ->> v_t;
    exit when not ((p_state -> 'left') @> to_jsonb(v_c));
  end loop;
  return p_state || jsonb_build_object('turn', v_t, 'phase', 'ROLL', 'dice', 0, 'sixes', 0, 'valid', '[]'::jsonb);
end $$;

create or replace function public.ludo_apply_roll(p_state jsonb, p_dice int) returns jsonb
language plpgsql immutable as $$
declare
  v_s jsonb := p_state;
  v_color text := p_state -> 'players' ->> ((p_state ->> 'turn')::int);
  v_sixes int; v_moves jsonb;
begin
  v_sixes := case when p_dice = 6 then (v_s ->> 'sixes')::int + 1 else 0 end;
  if p_dice = 6 and v_sixes >= 3 then
    v_s := ludo_log(v_s, initcap(v_color) || ' rolled three sixes in a row. Turn forfeited');
    v_s := ludo_next_turn(v_s);
    return v_s || jsonb_build_object('last', jsonb_build_object('type','pass','color',v_color,'dice',p_dice,'reason','three_sixes'));
  end if;
  v_moves := ludo_valid_moves(v_s -> 'pieces', v_color, p_dice);
  if jsonb_array_length(v_moves) = 0 then
    v_s := ludo_log(v_s, initcap(v_color) || ' rolled ' || p_dice || '. No legal move');
    v_s := ludo_next_turn(v_s);
    return v_s || jsonb_build_object('last', jsonb_build_object('type','pass','color',v_color,'dice',p_dice,'reason','nomove'));
  end if;
  return v_s || jsonb_build_object('phase','SELECT','dice',p_dice,'sixes',v_sixes,'valid',v_moves,
                                   'last', jsonb_build_object('type','roll','color',v_color,'dice',p_dice));
end $$;

create or replace function public.ludo_apply_move(p_state jsonb, p_idx int) returns jsonb
language plpgsql immutable as $$
declare
  v_s jsonb := p_state;
  v_color text := p_state -> 'players' ->> ((p_state ->> 'turn')::int);
  v_dice int := (p_state ->> 'dice')::int;
  v_pieces jsonb := p_state -> 'pieces';
  v_players jsonb := p_state -> 'players';
  v_captured jsonb := '[]'::jsonb;
  v_from int; v_to int; v_abs int; v_opp text; v_v int; i int; k int;
  v_reached boolean; v_won boolean; v_last jsonb; v_victims text;
begin
  if p_state ->> 'phase' <> 'SELECT' or not ((p_state -> 'valid') @> to_jsonb(p_idx)) then
    raise exception 'That move is not allowed.';
  end if;
  v_from := (v_pieces -> v_color ->> p_idx)::int;
  v_to := case when v_from = -1 then 0 else v_from + v_dice end;
  v_pieces := jsonb_set(v_pieces, array[v_color, p_idx::text], to_jsonb(v_to));

  if v_to between 0 and 50 then
    v_abs := (ludo_start_index(v_color) + v_to) % 52;
    if not ludo_is_safe(v_abs) then
      for i in 0 .. jsonb_array_length(v_players) - 1 loop
        v_opp := v_players ->> i;
        if v_opp <> v_color then
          for k in 0..3 loop
            v_v := (v_pieces -> v_opp ->> k)::int;
            if v_v between 0 and 50 and (ludo_start_index(v_opp) + v_v) % 52 = v_abs then
              v_pieces := jsonb_set(v_pieces, array[v_opp, k::text], '-1'::jsonb);
              v_captured := v_captured || jsonb_build_object('color', v_opp, 'idx', k);
            end if;
          end loop;
        end if;
      end loop;
    end if;
  end if;

  v_reached := (v_to = 56);
  v_s := v_s || jsonb_build_object('pieces', v_pieces, 'valid', '[]'::jsonb);
  v_last := jsonb_build_object('type','move','color',v_color,'idx',p_idx,'from',v_from,'to',v_to,
                               'dice',v_dice,'captured',v_captured,'home',v_reached);
  if jsonb_array_length(v_captured) > 0 then
    select string_agg(distinct initcap(c ->> 'color'), ' & ') into v_victims from jsonb_array_elements(v_captured) c;
    v_s := ludo_log(v_s, initcap(v_color) || ' captured ' || v_victims || '!');
  end if;
  if v_reached then v_s := ludo_log(v_s, initcap(v_color) || ' brought a token home'); end if;

  select bool_and(x::int = 56) into v_won from jsonb_array_elements_text(v_pieces -> v_color) as t(x);
  if v_won then
    v_s := ludo_log(v_s, initcap(v_color) || ' wins the match!');
    return v_s || jsonb_build_object('phase','OVER','winner',v_color,'dice',0,'last',v_last);
  end if;

  if v_dice = 6 or jsonb_array_length(v_captured) > 0 or v_reached then
    v_s := ludo_log(v_s, initcap(v_color) || ' rolls again');
    v_s := v_s || jsonb_build_object('phase','ROLL','dice',0);
  else
    v_s := ludo_next_turn(v_s);
  end if;
  return v_s || jsonb_build_object('last', v_last);
end $$;

-- unbiased die from the database's secure random source
create or replace function public.ludo_roll_die() returns int
language plpgsql volatile as $$
declare v_b int;
begin
  loop
    v_b := get_byte(decode(substr(replace(gen_random_uuid()::text, '-', ''), 1, 2), 'hex'), 0);
    exit when v_b < 252;
  end loop;
  return 1 + (v_b % 6);
end $$;

-- =====================================================================================
-- internal helpers
-- =====================================================================================
create or replace function public._status_of(p_user uuid) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when exists (select 1 from match_members mm join matches m on m.id = mm.match_id
                 where mm.user_id = p_user and m.status = 'active' and mm.left_at is null) then 'in_match'
    when exists (select 1 from room_players rp where rp.user_id = p_user) then 'in_room'
    else 'idle' end $$;

create or replace function public._is_online(p_user uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select last_seen > now() - interval '50 seconds' from profiles where id = p_user), false) $$;

create or replace function public._is_room_member(p_code text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from room_players where room_code = p_code and user_id = auth.uid()) $$;

-- a match nobody touched for 10 minutes is cancelled and every bet is returned
create or replace function public._abort_stale(p_user uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare m matches;
begin
  for m in select * from matches where status = 'active' and p_user = any (member_ids)
                 and updated_at < now() - interval '10 minutes' for update loop
    update matches set status = 'aborted', finished_at = now() where id = m.id;
    if m.bet > 0 then update profiles set coins = coins + m.bet where id = any (m.member_ids); end if;
    if m.room_code is not null then update rooms set match_id = null where code = m.room_code; end if;
    update match_members set left_at = coalesce(left_at, now()) where match_id = m.id;
  end loop;
end $$;

create or replace function public._match_json(p_match uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'id', m.id, 'kind', m.kind, 'bet', m.bet, 'status', m.status, 'seq', m.seq, 'state', m.state,
    'turn_started_at', m.turn_started_at, 'server_now', now(), 'winner_id', m.winner_id,
    'players', coalesce((select jsonb_agg(jsonb_build_object('id', mm.user_id, 'username', p.username,
                               'color', mm.color, 'av', p.av) order by mm.seat)
                         from match_members mm join profiles p on p.id = mm.user_id where mm.match_id = m.id), '[]'::jsonb))
  from matches m where m.id = p_match $$;

create or replace function public._create_match(p_kind text, p_users uuid[], p_bet int, p_room text) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid := gen_random_uuid(); v_colors text[] := ludo_seats(array_length(p_users, 1)); i int;
begin
  insert into matches (id, kind, bet, room_code, member_ids, state)
  values (v_id, p_kind, p_bet, p_room, p_users, ludo_new_state(v_colors));
  for i in 1 .. array_length(p_users, 1) loop
    insert into match_members (match_id, user_id, color, seat) values (v_id, p_users[i], v_colors[i], i);
  end loop;
  if p_room is not null then update rooms set match_id = v_id where code = p_room; end if;
  delete from room_invites where code = p_room;
  update challenges set status = 'cancelled'
   where status = 'pending' and (from_id = any (p_users) or to_id = any (p_users));
  return v_id;
end $$;

-- store a new state; a finished game pays out exactly once (caller holds the match row lock)
create or replace function public._save_state(p_match uuid, p_state jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare m matches; v_winner uuid;
begin
  update matches set state = p_state, seq = seq + 1, turn_started_at = now(), updated_at = now() where id = p_match;
  if p_state ->> 'phase' = 'OVER' then
    select * into m from matches where id = p_match;
    select user_id into v_winner from match_members where match_id = p_match and color = p_state ->> 'winner';
    update matches set status = 'finished', winner_id = v_winner, finished_at = now() where id = p_match;
    if m.bet > 0 then
      update profiles set coins = coins + m.bet * array_length(m.member_ids, 1) where id = v_winner;  -- the pot
    end if;
    update profiles set wins = wins + 1 where id = v_winner;
    update profiles set losses = losses + 1 where id = any (m.member_ids) and id <> v_winner;
    if m.room_code is not null then update rooms set match_id = null where code = m.room_code; end if;
  end if;
end $$;

create or replace function public._forfeit(p_match uuid, p_user uuid, p_why text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare m matches; v_color text; v_state jsonb; v_active text[]; v_cur text;
begin
  select * into m from matches where id = p_match;
  if m.status <> 'active' then return; end if;
  select color into v_color from match_members where match_id = p_match and user_id = p_user and left_at is null;
  if v_color is null then return; end if;
  update match_members set left_at = now() where match_id = p_match and user_id = p_user;
  v_state := m.state || jsonb_build_object('left', (m.state -> 'left') || to_jsonb(v_color));
  v_state := ludo_log(v_state, initcap(v_color) || ' ' || p_why);
  select array_agg(c #>> '{}') into v_active
    from jsonb_array_elements(v_state -> 'players') c where not ((v_state -> 'left') @> c);
  if m.kind = 'challenge' or coalesce(array_length(v_active, 1), 0) <= 1 then
    v_state := ludo_log(v_state, initcap(coalesce(v_active[1], v_color)) || ' wins by forfeit');
    v_state := v_state || jsonb_build_object('phase','OVER','winner', v_active[1],'valid','[]'::jsonb,'dice',0,
                                             'last', jsonb_build_object('type','forfeit','color',v_color));
  else
    v_cur := v_state -> 'players' ->> ((v_state ->> 'turn')::int);
    if v_cur = v_color then v_state := ludo_next_turn(v_state); end if;
    v_state := v_state || jsonb_build_object('last', jsonb_build_object('type','forfeit','color',v_color));
    delete from room_players where user_id = p_user;
  end if;
  perform _save_state(p_match, v_state);
end $$;

-- =====================================================================================
-- PUBLIC API (called from the browser with supabase.rpc)
-- =====================================================================================
create or replace function public.username_available(p_username text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select p_username ~ '^[A-Za-z0-9_]{3,16}$' and not exists (select 1 from profiles where lower(username) = lower(p_username)) $$;

create or replace function public.leaderboard() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'username', username, 'wins', wins, 'losses', losses, 'av', av)
                            order by wins desc, losses asc, created_at asc), '[]'::jsonb)
  from (select * from profiles where wins + losses > 0 order by wins desc, losses asc, created_at asc limit 25) t $$;

-- Called every ~15 s by the app: marks you online and returns everything the Online screen needs.
create or replace function public.get_social() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); v_res jsonb;
begin
  if me is null then raise exception 'Please sign in first.'; end if;
  update profiles set last_seen = now() where id = me;
  perform _abort_stale(me);
  delete from challenges where created_at < now() - interval '1 day';
  delete from room_invites where created_at < now() - interval '10 minutes';
  if random() < 0.1 then
    delete from chat_messages where created_at < now() - interval '1 day';
    delete from match_signals where created_at < now() - interval '1 hour';
  end if;

  select jsonb_build_object(
    'serverNow', now(),
    'me', (select jsonb_build_object('id', p.id, 'username', p.username, 'coins', p.coins, 'wins', p.wins, 'losses', p.losses,
             'av', p.av, 'refillReady', (p.coins < 500 and (p.last_refill_at is null or p.last_refill_at < now() - interval '1 day')))
           from profiles p where p.id = me),
    'friends', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'av', p.av,
                 'online', (p.last_seen > now() - interval '50 seconds'),
                 'status', case when p.last_seen > now() - interval '50 seconds' then _status_of(p.id) else 'idle' end)
                 order by (p.last_seen > now() - interval '50 seconds') desc, p.username)
               from friends f join profiles p on p.id = f.friend_id where f.user_id = me), '[]'::jsonb),
    'incoming', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'av', p.av) order by r.created_at)
               from friend_requests r join profiles p on p.id = r.from_id where r.to_id = me), '[]'::jsonb),
    'outgoing', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'av', p.av) order by r.created_at)
               from friend_requests r join profiles p on p.id = r.to_id where r.from_id = me), '[]'::jsonb),
    'players', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'username', username, 'av', av, 'wins', wins,
                 'losses', losses, 'status', _status_of(id)) order by wins desc, username)
               from (select * from profiles where id <> me and last_seen > now() - interval '50 seconds'
                     order by wins desc limit 40) t), '[]'::jsonb),
    'challengesIn', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'from', p.username, 'fromId', p.id, 'bet', c.bet,
                 'secondsLeft', greatest(0, extract(epoch from (c.expires_at - now()))::int)) order by c.created_at)
               from challenges c join profiles p on p.id = c.from_id
               where c.to_id = me and c.status = 'pending' and c.expires_at > now()), '[]'::jsonb),
    'challengeOut', (select jsonb_build_object('id', c.id, 'to', p.username, 'toId', p.id, 'bet', c.bet,
                 'secondsLeft', greatest(0, extract(epoch from (c.expires_at - now()))::int))
               from challenges c join profiles p on p.id = c.to_id
               where c.from_id = me and c.status = 'pending' and c.expires_at > now() limit 1),
    'invites', coalesce((select jsonb_agg(jsonb_build_object('from', p.username, 'code', i.code) order by i.created_at)
               from room_invites i join profiles p on p.id = i.from_id where i.to_id = me), '[]'::jsonb),
    'room', (select jsonb_build_object('code', r.code, 'host', (select username from profiles where id = r.host_id),
                 'inMatch', r.match_id is not null, 'max', 4,
                 'players', coalesce((select jsonb_agg(jsonb_build_object('id', pp.id, 'username', pp.username, 'av', pp.av,
                      'color', (select mm.color from match_members mm where mm.match_id = r.match_id and mm.user_id = pp.id))
                      order by rp.joined_at)
                    from room_players rp join profiles pp on pp.id = rp.user_id where rp.room_code = r.code), '[]'::jsonb))
             from rooms r join room_players mine on mine.room_code = r.code and mine.user_id = me limit 1),
    'matchId', (select m.id from matches m
                where m.status = 'active' and me = any (m.member_ids)
                  and not exists (select 1 from match_members mm where mm.match_id = m.id and mm.user_id = me and mm.left_at is not null)
                limit 1)
  ) into v_res;
  return v_res;
end $$;

create or replace function public.get_match(p_match uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Please sign in first.'; end if;
  if not exists (select 1 from matches where id = p_match and me = any (member_ids)) then raise exception 'Match not found.'; end if;
  update profiles set last_seen = now() where id = me;
  return _match_json(p_match);
end $$;

create or replace function public.claim_refill() returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Please sign in first.'; end if;
  update profiles set coins = coins + 1000, last_refill_at = now()
   where id = me and coins < 500 and (last_refill_at is null or last_refill_at < now() - interval '1 day');
  if not found then raise exception 'Refill is not available right now.'; end if;
  return '+1000 free coins';
end $$;

create or replace function public.set_avatar() returns int          -- call after uploading avatars/<your id>/avatar.jpg
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); v int;
begin
  if me is null then raise exception 'Please sign in first.'; end if;
  update profiles set av_seq = av_seq + 1, av = av_seq + 1 where id = me returning av into v;
  return v;
end $$;

create or replace function public.clear_avatar() returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Please sign in first.'; end if;
  update profiles set av = 0 where id = auth.uid();
end $$;

-- ---------------------------------------------------------------- friends
create or replace function public.send_friend_request(p_username text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); v_tgt uuid;
begin
  if me is null then raise exception 'Please sign in first.'; end if;
  select id into v_tgt from profiles where lower(username) = lower(trim(p_username));
  if v_tgt is null then raise exception 'No player with that username.'; end if;
  if v_tgt = me then raise exception 'You can''t add yourself.'; end if;
  if exists (select 1 from friends where user_id = me and friend_id = v_tgt) then raise exception 'You are already friends.'; end if;
  if exists (select 1 from friend_requests where from_id = me and to_id = v_tgt) then raise exception 'Request already sent.'; end if;
  if exists (select 1 from friend_requests where from_id = v_tgt and to_id = me) then   -- they asked first: accept
    delete from friend_requests where from_id = v_tgt and to_id = me;
    insert into friends values (me, v_tgt), (v_tgt, me) on conflict do nothing;
    return 'You are now friends';
  end if;
  insert into friend_requests (from_id, to_id) values (me, v_tgt);
  return 'Friend request sent';
end $$;

create or replace function public.respond_friend_request(p_from uuid, p_accept boolean) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Please sign in first.'; end if;
  delete from friend_requests where from_id = p_from and to_id = me;
  if not found then raise exception 'That request is no longer there.'; end if;
  if p_accept then
    insert into friends values (me, p_from), (p_from, me) on conflict do nothing;
    return 'You are now friends';
  end if;
  return 'Request declined';
end $$;

create or replace function public.cancel_friend_request(p_to uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Please sign in first.'; end if;
  delete from friend_requests where from_id = auth.uid() and to_id = p_to;
end $$;

create or replace function public.remove_friend(p_friend uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Please sign in first.'; end if;
  delete from friends where (user_id = auth.uid() and friend_id = p_friend) or (user_id = p_friend and friend_id = auth.uid());
end $$;

-- ---------------------------------------------------------------- rooms
create or replace function public.create_room() returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); v_code text; v_chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; i int;
begin
  if me is null then raise exception 'Please sign in first.'; end if;
  perform _abort_stale(me);
  if _status_of(me) <> 'idle' then raise exception 'Leave your current room or match first.'; end if;
  loop
    v_code := '';
    for i in 1..6 loop v_code := v_code || substr(v_chars, 1 + (get_byte(decode(substr(replace(gen_random_uuid()::text, '-', ''), 2 * i - 1, 2), 'hex'), 0) % 32), 1); end loop;
    exit when not exists (select 1 from rooms where code = v_code);
  end loop;
  insert into rooms (code, host_id) values (v_code, me);
  insert into room_players (room_code, user_id) values (v_code, me);
  return v_code;
end $$;

create or replace function public.join_room(p_code text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); r rooms; v_code text := upper(trim(p_code));
begin
  if me is null then raise exception 'Please sign in first.'; end if;
  perform _abort_stale(me);
  if _status_of(me) <> 'idle' then raise exception 'Leave your current room or match first.'; end if;
  select * into r from rooms where code = v_code for update;
  if not found then raise exception 'Room not found. Check the code.'; end if;
  if r.match_id is not null then raise exception 'That match has already started.'; end if;
  if (select count(*) from room_players where room_code = v_code) >= 4 then raise exception 'Room is full.'; end if;
  insert into room_players (room_code, user_id) values (v_code, me);
  delete from room_invites where to_id = me;
  update challenges set status = 'cancelled' where status = 'pending' and (from_id = me or to_id = me);
end $$;

create or replace function public.leave_room() returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); v_code text; v_next uuid;
begin
  if me is null then raise exception 'Please sign in first.'; end if;
  if _status_of(me) = 'in_match' then raise exception 'Use Forfeit to leave a running match.'; end if;
  delete from room_players where user_id = me returning room_code into v_code;
  if v_code is null then return; end if;
  select user_id into v_next from room_players where room_code = v_code order by joined_at limit 1;
  if v_next is null then delete from rooms where code = v_code;
  else update rooms set host_id = v_next where code = v_code and host_id = me; end if;
end $$;

create or replace function public.start_room() returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); r rooms; v_users uuid[];
begin
  if me is null then raise exception 'Please sign in first.'; end if;
  select r2.* into r from rooms r2 join room_players rp on rp.room_code = r2.code where rp.user_id = me for update of r2;
  if not found or r.host_id <> me then raise exception 'Only the host can start the match.'; end if;
  if r.match_id is not null then raise exception 'A match is already running.'; end if;
  select array_agg(user_id order by joined_at) into v_users from room_players where room_code = r.code;
  if coalesce(array_length(v_users, 1), 0) < 2 then raise exception 'Need at least 2 players.'; end if;
  return _create_match('room', v_users, 0, r.code);
end $$;

create or replace function public.invite_to_room(p_to uuid) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); v_code text;
begin
  if me is null then raise exception 'Please sign in first.'; end if;
  select room_code into v_code from room_players where user_id = me;
  if v_code is null or exists (select 1 from rooms where code = v_code and match_id is not null) then raise exception 'Create a room first.'; end if;
  if not exists (select 1 from friends where user_id = me and friend_id = p_to) then raise exception 'You can only invite friends.'; end if;
  if not _is_online(p_to) then raise exception 'Your friend is offline.'; end if;
  if _status_of(p_to) <> 'idle' then raise exception 'Your friend is busy.'; end if;
  if (select count(*) from room_players where room_code = v_code) >= 4 then raise exception 'Room is full.'; end if;
  insert into room_invites (from_id, to_id, code) values (me, p_to, v_code)
    on conflict (from_id, to_id) do update set code = excluded.code, created_at = now();
  return 'Invite sent';
end $$;

-- ---------------------------------------------------------------- bet challenges
create or replace function public.create_challenge(p_to uuid, p_bet int) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); v_id uuid;
begin
  if me is null then raise exception 'Please sign in first.'; end if;
  perform _abort_stale(me);
  if p_to is null or p_to = me then raise exception 'Pick another player.'; end if;
  if p_bet not in (500, 1000, 1500, 2000, 2500, 3000, 5000) then raise exception 'Invalid bet.'; end if;
  if not _is_online(p_to) then raise exception 'That player is offline.'; end if;
  if _status_of(me) <> 'idle' then raise exception 'Finish your current room or match first.'; end if;
  if _status_of(p_to) <> 'idle' then raise exception 'That player is busy right now.'; end if;
  if exists (select 1 from challenges where from_id = me and status = 'pending' and expires_at > now()) then
    raise exception 'You already have a challenge pending.';
  end if;
  if (select coins from profiles where id = me) < p_bet then raise exception 'You need % coins for this bet.', p_bet; end if;
  if (select coins from profiles where id = p_to) < p_bet then raise exception 'That player doesn''t have enough coins for this bet.'; end if;
  insert into challenges (from_id, to_id, bet, expires_at) values (me, p_to, p_bet, now() + interval '30 seconds') returning id into v_id;
  return v_id;
end $$;

create or replace function public.cancel_challenge(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Please sign in first.'; end if;
  update challenges set status = 'cancelled' where id = p_id and from_id = auth.uid() and status = 'pending';
end $$;

create or replace function public.respond_challenge(p_id uuid, p_accept boolean) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); c challenges; v_users uuid[]; v_coins_a int; v_coins_b int; v_match uuid;
begin
  if me is null then raise exception 'Please sign in first.'; end if;
  select * into c from challenges where id = p_id for update;
  if not found or c.to_id <> me or c.status <> 'pending' or c.expires_at <= now() then
    raise exception 'That challenge is no longer available.';
  end if;
  if not p_accept then
    update challenges set status = 'declined' where id = p_id;
    return null;
  end if;
  perform _abort_stale(c.from_id); perform _abort_stale(me);
  if not _is_online(c.from_id) or _status_of(c.from_id) <> 'idle' or _status_of(me) <> 'idle' then
    update challenges set status = 'cancelled' where id = p_id;
    raise exception 'Challenge cancelled: a player is busy or offline.';
  end if;
  -- lock both wallets in a fixed order (no deadlocks), then move the stakes into the match
  perform 1 from profiles where id in (c.from_id, me) order by id for update;
  select coins into v_coins_a from profiles where id = c.from_id;
  select coins into v_coins_b from profiles where id = me;
  if v_coins_a < c.bet or v_coins_b < c.bet then
    update challenges set status = 'cancelled' where id = p_id;
    raise exception 'Challenge cancelled: not enough coins.';
  end if;
  update profiles set coins = coins - c.bet where id in (c.from_id, me);
  v_users := case when ludo_roll_die() % 2 = 0 then array[c.from_id, me] else array[me, c.from_id] end;  -- random who goes first
  v_match := _create_match('challenge', v_users, c.bet, null);
  update challenges set status = 'accepted', match_id = v_match where id = p_id;
  return v_match;
end $$;

-- ---------------------------------------------------------------- playing
create or replace function public.game_roll(p_match uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); m matches; v_color text;
begin
  if me is null then raise exception 'Please sign in first.'; end if;
  select * into m from matches where id = p_match for update;
  if not found or m.status <> 'active' or not (me = any (m.member_ids)) then raise exception 'Match not available.'; end if;
  select color into v_color from match_members where match_id = p_match and user_id = me and left_at is null;
  if v_color is distinct from (m.state -> 'players' ->> ((m.state ->> 'turn')::int)) or m.state ->> 'phase' <> 'ROLL' then
    raise exception 'It is not your turn to roll.';
  end if;
  update profiles set last_seen = now() where id = me;
  update match_members set afk = 0 where match_id = p_match and user_id = me;
  perform _save_state(p_match, ludo_apply_roll(m.state, ludo_roll_die()));
  return _match_json(p_match);
end $$;

create or replace function public.game_move(p_match uuid, p_idx int) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); m matches; v_color text;
begin
  if me is null then raise exception 'Please sign in first.'; end if;
  select * into m from matches where id = p_match for update;
  if not found or m.status <> 'active' or not (me = any (m.member_ids)) then raise exception 'Match not available.'; end if;
  select color into v_color from match_members where match_id = p_match and user_id = me and left_at is null;
  if v_color is distinct from (m.state -> 'players' ->> ((m.state ->> 'turn')::int)) or m.state ->> 'phase' <> 'SELECT' then
    raise exception 'It is not your turn to move.';
  end if;
  update profiles set last_seen = now() where id = me;
  update match_members set afk = 0 where match_id = p_match and user_id = me;
  perform _save_state(p_match, ludo_apply_move(m.state, p_idx));
  return _match_json(p_match);
end $$;

create or replace function public.game_forfeit(p_match uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); m matches;
begin
  if me is null then raise exception 'Please sign in first.'; end if;
  select * into m from matches where id = p_match for update;
  if not found or not (me = any (m.member_ids)) then raise exception 'Match not available.'; end if;
  perform _forfeit(p_match, me, 'forfeited');
  return _match_json(p_match);
end $$;

-- Anyone in the match may call this every few seconds: it enforces the 20 s turn timer
-- (3 missed turns = forfeit) and forfeits a player who has been offline for 60 s on their turn.
create or replace function public.game_tick(p_match uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); m matches; v_cur text; v_user uuid; v_afk int; v_seen timestamptz;
begin
  if me is null then raise exception 'Please sign in first.'; end if;
  select * into m from matches where id = p_match for update;
  if not found or not (me = any (m.member_ids)) then raise exception 'Match not available.'; end if;
  if m.status = 'active' and m.state ->> 'phase' in ('ROLL', 'SELECT') then
    v_cur := m.state -> 'players' ->> ((m.state ->> 'turn')::int);
    select user_id into v_user from match_members where match_id = p_match and color = v_cur;
    select last_seen into v_seen from profiles where id = v_user;
    if m.turn_started_at < now() - interval '22 seconds' then
      update match_members set afk = afk + 1 where match_id = p_match and user_id = v_user returning afk into v_afk;
      if v_afk >= 3 then
        perform _forfeit(p_match, v_user, 'was away too long');
      else
        perform _save_state(p_match, ludo_next_turn(ludo_log(m.state, initcap(v_cur) || ' ran out of time'))
                                     || jsonb_build_object('last', jsonb_build_object('type','pass','color',v_cur,'dice',0,'reason','timeout')));
      end if;
    elsif v_seen < now() - interval '60 seconds' and m.turn_started_at < now() - interval '15 seconds' then
      perform _forfeit(p_match, v_user, 'disconnected');
    end if;
  end if;
  return _match_json(p_match);
end $$;

-- ---------------------------------------------------------------- chat + voice signalling
create table if not exists public.chat_messages (
  id         bigserial primary key,
  scope      text not null,                              -- 'match:<match id>' or 'room:<room code>'
  user_id    uuid not null references public.profiles(id) on delete cascade,
  username   text not null,
  body       text not null,
  created_at timestamptz not null default now()
);
create index if not exists chat_messages_scope_idx on public.chat_messages (scope, id);
create table if not exists public.match_signals (         -- WebRTC handshake messages for voice chat (never contain audio)
  id         bigserial primary key,
  match_id   uuid not null references public.matches(id) on delete cascade,
  from_id    uuid not null references public.profiles(id) on delete cascade,
  to_id      uuid not null references public.profiles(id) on delete cascade,
  kind       text not null,
  payload    jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists match_signals_to_idx on public.match_signals (match_id, to_id, id);

create or replace function public._can_chat(p_scope text, p_user uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when p_scope like 'match:%' then exists (select 1 from match_members mm where mm.match_id::text = substr(p_scope, 7) and mm.user_id = p_user)
    when p_scope like 'room:%'  then exists (select 1 from room_players rp where rp.room_code = substr(p_scope, 6) and rp.user_id = p_user)
    else false end $$;

create or replace function public.send_chat(p_scope text, p_body text) returns bigint
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); v_body text; v_id bigint; v_name text;
begin
  if me is null then raise exception 'Please sign in first.'; end if;
  v_body := btrim(regexp_replace(coalesce(p_body, ''), '[\x00-\x1F\x7F]', '', 'g'));
  if v_body = '' then raise exception 'Type a message first.'; end if;
  if char_length(v_body) > 200 then raise exception 'Message is too long (200 characters max).'; end if;
  if not _can_chat(p_scope, me) then raise exception 'You are not in that chat.'; end if;
  if exists (select 1 from chat_messages where user_id = me and created_at > now() - interval '700 milliseconds')
     or (select count(*) from chat_messages where user_id = me and created_at > now() - interval '1 minute') >= 30 then
    raise exception 'Slow down a little.';
  end if;
  select username into v_name from profiles where id = me;
  insert into chat_messages (scope, user_id, username, body) values (p_scope, me, v_name, v_body) returning id into v_id;
  return v_id;
end $$;

create or replace function public.get_chat(p_scope text, p_after bigint default 0) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Please sign in first.'; end if;
  if not _can_chat(p_scope, me) then raise exception 'You are not in that chat.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'userId', user_id, 'username', username, 'body', body, 'at', created_at) order by id)
                   from (select * from chat_messages where scope = p_scope and id > coalesce(p_after, 0) order by id desc limit 50) t), '[]'::jsonb);
end $$;

create or replace function public.send_signal(p_match uuid, p_to uuid, p_kind text, p_payload jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Please sign in first.'; end if;
  if p_kind not in ('hello', 'bye', 'offer', 'answer', 'ice') then raise exception 'Bad signal.'; end if;
  if length(coalesce(p_payload, '{}'::jsonb)::text) > 20000 then raise exception 'Signal too large.'; end if;
  if not exists (select 1 from matches where id = p_match and status = 'active' and me = any (member_ids) and p_to = any (member_ids)) or p_to = me then
    raise exception 'Voice is only available between players of a running match.';
  end if;
  if (select count(*) from match_signals where match_id = p_match and from_id = me) >= 800 then raise exception 'Too many voice signals.'; end if;
  insert into match_signals (match_id, from_id, to_id, kind, payload) values (p_match, me, p_to, p_kind, coalesce(p_payload, '{}'::jsonb));
end $$;

create or replace function public.get_signals(p_match uuid, p_after bigint default 0) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Please sign in first.'; end if;
  if not exists (select 1 from matches where id = p_match and me = any (member_ids)) then raise exception 'Match not found.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'from', from_id, 'kind', kind, 'payload', payload) order by id)
                   from (select * from match_signals where match_id = p_match and to_id = me and id > coalesce(p_after, 0) order by id limit 200) t), '[]'::jsonb);
end $$;

-- =====================================================================================
-- SECURITY: the browser can only READ its own rows; all changes go through the functions above
-- =====================================================================================
alter table public.profiles        enable row level security;
alter table public.friend_requests enable row level security;
alter table public.friends         enable row level security;
alter table public.challenges      enable row level security;
alter table public.rooms           enable row level security;
alter table public.room_players    enable row level security;
alter table public.room_invites    enable row level security;
alter table public.matches         enable row level security;
alter table public.match_members   enable row level security;
alter table public.chat_messages   enable row level security;
alter table public.match_signals   enable row level security;   -- no policy: only the functions can touch it

drop policy if exists p_profiles_self on public.profiles;
create policy p_profiles_self on public.profiles for select to authenticated using (id = auth.uid());
drop policy if exists p_fr on public.friend_requests;
create policy p_fr on public.friend_requests for select to authenticated using (from_id = auth.uid() or to_id = auth.uid());
drop policy if exists p_friends on public.friends;
create policy p_friends on public.friends for select to authenticated using (user_id = auth.uid());
drop policy if exists p_challenges on public.challenges;
create policy p_challenges on public.challenges for select to authenticated using (from_id = auth.uid() or to_id = auth.uid());
drop policy if exists p_rooms on public.rooms;
create policy p_rooms on public.rooms for select to authenticated using (public._is_room_member(code));
drop policy if exists p_room_players on public.room_players;
create policy p_room_players on public.room_players for select to authenticated using (public._is_room_member(room_code));
drop policy if exists p_room_invites on public.room_invites;
create policy p_room_invites on public.room_invites for select to authenticated using (to_id = auth.uid());
drop policy if exists p_matches on public.matches;
create policy p_matches on public.matches for select to authenticated using (auth.uid() = any (member_ids));
drop policy if exists p_chat on public.chat_messages;
create policy p_chat on public.chat_messages for select to authenticated using (public._can_chat(scope, auth.uid()));
drop policy if exists p_match_members on public.match_members;
create policy p_match_members on public.match_members for select to authenticated using (user_id = auth.uid());

revoke all on all tables in schema public from anon, authenticated;
grant select on public.profiles, public.friend_requests, public.friends, public.challenges, public.rooms,
                public.room_players, public.room_invites, public.matches, public.match_members, public.chat_messages to authenticated;

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.username_available(text), public.leaderboard() to anon, authenticated;
grant execute on function
  public.get_social(), public.get_match(uuid), public.claim_refill(), public.set_avatar(), public.clear_avatar(),
  public.send_friend_request(text), public.respond_friend_request(uuid, boolean), public.cancel_friend_request(uuid),
  public.remove_friend(uuid), public.create_room(), public.join_room(text), public.leave_room(), public.start_room(),
  public.invite_to_room(uuid), public.create_challenge(uuid, int), public.cancel_challenge(uuid),
  public.respond_challenge(uuid, boolean), public.game_roll(uuid), public.game_move(uuid, int),
  public.game_forfeit(uuid), public.game_tick(uuid),
  public.send_chat(text, text), public.get_chat(text, bigint), public.send_signal(uuid, uuid, text, jsonb), public.get_signals(uuid, bigint)
  to authenticated;
-- the policies call this helper, so the browser role needs to be allowed to run it
grant execute on function public._is_room_member(text), public._can_chat(text, uuid) to authenticated;

-- ------------------------------------------------------------------ profile pictures (Storage)
insert into storage.buckets (id, name, public) values ('avatars', 'avatars', true) on conflict (id) do nothing;
drop policy if exists "avatars upload own" on storage.objects;
create policy "avatars upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "avatars update own" on storage.objects;
create policy "avatars update own" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "avatars delete own" on storage.objects;
create policy "avatars delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- ------------------------------------------------------------------ realtime nudges (instant refresh in the app)
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['matches','challenges','friend_requests','friends','room_players','rooms','room_invites','chat_messages'] loop
      begin
        execute format('alter publication supabase_realtime add table public.%I', t);
      exception when duplicate_object then null;
      end;
    end loop;
  end if;
end $$;

-- =====================================================================================
-- COIN SHOP (real money, manual approval)
-- A player pays the real PKR price by JazzCash / Easypaisa / bank transfer, then sends the transaction ID
-- from the app. An ADMIN approves the order (in the app: Shop > Admin) and the coins are added to the wallet.
--
-- Make yourself admin ONCE (SQL Editor), using your in-game username:
--     insert into public.admins (user_id) select id from public.profiles where lower(username) = lower('YourName')
--     on conflict do nothing;
-- =====================================================================================
create table if not exists public.admins (user_id uuid primary key references public.profiles(id) on delete cascade);

create table if not exists public.shop_coin_packs (
  id         text primary key,
  coins      integer not null check (coins > 0),
  price_pkr  integer not null check (price_pkr > 0),
  active     boolean not null default true
);
-- Keep these in step with COIN_PACKS in src/store.tsx (the server price is the one that counts).
insert into public.shop_coin_packs (id, coins, price_pkr) values
  ('starter',   5000,    100),
  ('regular',  12000,    200),
  ('plus',     35000,    500),
  ('pro',      80000,   1000),
  ('mega',    200000,   2000),
  ('legend',  550000,   5000)
on conflict (id) do update set coins = excluded.coins, price_pkr = excluded.price_pkr;

create table if not exists public.shop_coin_orders (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,
  pack_id     text not null references public.shop_coin_packs(id),
  coins       integer not null,
  price_pkr   integer not null,
  method      text not null check (method in ('jazzcash','easypaisa','bank')),
  trx_id      text not null,
  sender_phone text not null,
  status      text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at  timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid
);
create unique index if not exists shop_coin_orders_trx_key on public.shop_coin_orders (method, upper(trx_id));
create index if not exists shop_coin_orders_user_idx on public.shop_coin_orders (user_id, created_at desc);
alter table public.admins      enable row level security;
alter table public.shop_coin_packs  enable row level security;
alter table public.shop_coin_orders enable row level security;   -- no policies: only the functions below can touch them

create or replace function public._is_admin(p_user uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from admins where user_id = p_user) $$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select _is_admin(auth.uid()) $$;

create or replace function public.place_coin_order(p_pack text, p_method text, p_trx text, p_phone text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); pk shop_coin_packs; trx text := upper(btrim(coalesce(p_trx, ''))); ph text := regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g');
begin
  if me is null then raise exception 'Please sign in first.'; end if;
  select * into pk from shop_coin_packs where id = p_pack and active;
  if not found then raise exception 'That coin pack does not exist.'; end if;
  if p_method not in ('jazzcash','easypaisa','bank') then raise exception 'Choose how you paid.'; end if;
  if trx !~ '^[A-Z0-9]{6,32}$' then raise exception 'Enter the transaction ID exactly as in your payment SMS (6-32 letters/numbers).'; end if;
  if length(ph) < 10 or length(ph) > 15 then raise exception 'Enter the phone number you paid from.'; end if;
  if (select count(*) from shop_coin_orders where user_id = me and status = 'pending') >= 3 then
    raise exception 'You already have 3 orders waiting for approval. Please wait for them to be checked.';
  end if;
  begin
    insert into shop_coin_orders (user_id, pack_id, coins, price_pkr, method, trx_id, sender_phone)
    values (me, pk.id, pk.coins, pk.price_pkr, p_method, trx, ph);
  exception when unique_violation then
    raise exception 'That transaction ID was already submitted.';
  end;
  return 'Order sent. Your ' || pk.coins || ' coins will be added after the payment is checked (usually a few minutes).';
end $$;

create or replace function public.my_coin_orders() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'coins', coins, 'price', price_pkr, 'method', method,
           'trx', trx_id, 'status', status, 'at', created_at) order by created_at desc), '[]'::jsonb)
  from (select * from shop_coin_orders where user_id = auth.uid() order by created_at desc limit 20) t $$;

create or replace function public.admin_coin_orders() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not _is_admin(auth.uid()) then raise exception 'Admins only.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'user', p.username, 'coins', o.coins, 'price', o.price_pkr,
           'method', o.method, 'trx', o.trx_id, 'phone', o.sender_phone, 'status', o.status, 'at', o.created_at)
           order by (o.status = 'pending') desc, o.created_at desc)
         from (select * from shop_coin_orders order by (status = 'pending') desc, created_at desc limit 60) o
         join profiles p on p.id = o.user_id), '[]'::jsonb);
end $$;

create or replace function public.admin_review_order(p_order uuid, p_approve boolean) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); o shop_coin_orders;
begin
  if not _is_admin(me) then raise exception 'Admins only.'; end if;
  select * into o from shop_coin_orders where id = p_order for update;
  if not found then raise exception 'Order not found.'; end if;
  if o.status <> 'pending' then raise exception 'This order was already checked.'; end if;
  update shop_coin_orders set status = case when p_approve then 'approved' else 'rejected' end, reviewed_at = now(), reviewed_by = me where id = o.id;
  if p_approve then update profiles set coins = coins + o.coins where id = o.user_id; end if;
  return case when p_approve then 'Approved: ' || o.coins || ' coins added.' else 'Order rejected.' end;
end $$;

-- spend coins on shop skins (a player can only ever lower their own balance here)
create or replace function public.spend_coins(p_amount int) returns int
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); bal int;
begin
  if me is null then raise exception 'Please sign in first.'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > 1000000 then raise exception 'Invalid amount.'; end if;
  update profiles set coins = coins - p_amount where id = me and coins >= p_amount returning coins into bal;
  if not found then raise exception 'Not enough coins.'; end if;
  return bal;
end $$;

-- daily lucky wheel for signed-in players: the server picks the prize and pays coins into the wallet
-- (8 coin prizes; the order and chances must match WHEEL_REWARDS in src/App.tsx)
alter table public.profiles add column if not exists last_spin_at timestamptz;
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

revoke all on public.admins, public.shop_coin_packs, public.shop_coin_orders from anon, authenticated;
revoke execute on function public._is_admin(uuid) from public, anon, authenticated;
grant execute on function public.is_admin(), public.place_coin_order(text, text, text, text), public.my_coin_orders(),
  public.admin_coin_orders(), public.admin_review_order(uuid, boolean), public.spend_coins(int), public.spin_wheel() to authenticated;

-- =====================================================================================
-- AUTO CONFIRM: your phone forwards the JazzCash / Easypaisa "money received" SMS to this function.
-- An order is approved when the SMS contains BOTH the order's transaction ID and its exact price.
-- Run this whole file once in the Supabase SQL Editor (safe to re-run).
-- Then set your secret (pick 20+ random letters/numbers):
--     insert into public.shop_settings (key, value) values ('sms_secret', 'PUT-A-LONG-RANDOM-SECRET-HERE')
--     on conflict (key) do update set value = excluded.value;
-- =====================================================================================
create table if not exists public.shop_settings (key text primary key, value text not null);
create table if not exists public.shop_sms_inbox (
  id          bigint generated always as identity primary key,
  received_at timestamptz not null default now(),
  body        text not null,
  used        boolean not null default false
);
alter table public.shop_settings enable row level security;
alter table public.shop_sms_inbox enable row level security;
revoke all on public.shop_settings, public.shop_sms_inbox from anon, authenticated;

-- does this SMS mention that transaction ID and that exact amount?
create or replace function public._sms_matches(p_body text, p_trx text, p_price int) returns boolean
language sql immutable set search_path = public, pg_temp as $$
  select upper(p_body) like '%' || upper(p_trx) || '%'
     and replace(p_body, ',', '') ~ ('(^|[^0-9])' || p_price::text || '(\.0+)?([^0-9]|$)')
$$;

create or replace function public._approve_order(p_order uuid, p_by uuid) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare o shop_coin_orders;
begin
  update shop_coin_orders set status = 'approved', reviewed_at = now(), reviewed_by = p_by
   where id = p_order and status = 'pending' returning * into o;
  if not found then return false; end if;
  update profiles set coins = coins + o.coins where id = o.user_id;
  return true;
end $$;

-- look for a not-yet-used SMS (last 3 days) that proves this order was paid
create or replace function public._auto_confirm_order(p_order uuid) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare o shop_coin_orders; m bigint;
begin
  select * into o from shop_coin_orders where id = p_order and status = 'pending';
  if not found then return false; end if;
  select id into m from shop_sms_inbox
   where not used and received_at > now() - interval '3 days' and _sms_matches(body, o.trx_id, o.price_pkr)
   order by id limit 1 for update skip locked;
  if m is null then return false; end if;
  update shop_sms_inbox set used = true where id = m;
  return _approve_order(o.id, null);
end $$;

-- called by the SMS-forwarder app on your phone
create or replace function public.sms_confirm(p_secret text, p_body text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare sec text; r record; n int := 0;
begin
  select value into sec from shop_settings where key = 'sms_secret';
  if sec is null or length(sec) < 16 or p_secret is distinct from sec then raise exception 'forbidden'; end if;
  delete from shop_sms_inbox where received_at < now() - interval '14 days';
  insert into shop_sms_inbox (body) values (left(coalesce(p_body, ''), 600));
  for r in select id from shop_coin_orders where status = 'pending' and created_at > now() - interval '3 days' loop
    if _auto_confirm_order(r.id) then n := n + 1; end if;
  end loop;
  return 'ok, approved ' || n;
end $$;

-- when a player sends an order, check at once whether the SMS already arrived
create or replace function public.place_coin_order(p_pack text, p_method text, p_trx text, p_phone text) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare me uuid := auth.uid(); pk shop_coin_packs; new_id uuid; trx text := upper(btrim(coalesce(p_trx, ''))); ph text := regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g');
begin
  if me is null then raise exception 'Please sign in first.'; end if;
  select * into pk from shop_coin_packs where id = p_pack and active;
  if not found then raise exception 'That coin pack does not exist.'; end if;
  if p_method not in ('jazzcash','easypaisa','bank') then raise exception 'Choose how you paid.'; end if;
  if trx !~ '^[A-Z0-9]{6,32}$' then raise exception 'Enter the transaction ID exactly as in your payment SMS (6-32 letters/numbers).'; end if;
  if length(ph) < 10 or length(ph) > 15 then raise exception 'Enter the phone number you paid from.'; end if;
  if (select count(*) from shop_coin_orders where user_id = me and status = 'pending') >= 3 then
    raise exception 'You already have 3 orders waiting for approval. Please wait for them to be checked.';
  end if;
  begin
    insert into shop_coin_orders (user_id, pack_id, coins, price_pkr, method, trx_id, sender_phone)
    values (me, pk.id, pk.coins, pk.price_pkr, p_method, trx, ph) returning id into new_id;
  exception when unique_violation then
    raise exception 'That transaction ID was already submitted.';
  end;
  if _auto_confirm_order(new_id) then
    return 'Payment confirmed! ' || pk.coins || ' coins were added to your wallet.';
  end if;
  return 'Order sent. Your ' || pk.coins || ' coins are added automatically as soon as your payment arrives (usually within a minute).';
end $$;

revoke execute on function public._sms_matches(text, text, int), public._approve_order(uuid, uuid), public._auto_confirm_order(uuid) from public, anon, authenticated;
grant execute on function public.sms_confirm(text, text) to anon, authenticated;
notify pgrst, 'reload schema';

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

-- make the new functions visible to the API right away
notify pgrst, 'reload schema';
