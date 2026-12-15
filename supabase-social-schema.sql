-- Tide Pool Tussle shared social backend
-- Run once in Supabase Dashboard -> SQL Editor. Uses the existing Supabase Auth project.
create extension if not exists pgcrypto;

create table if not exists public.social_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint social_username_length check (char_length(username) between 3 and 18),
  constraint social_username_chars check (username ~ '^[A-Za-z0-9_]+$')
);

create table if not exists public.friend_requests (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.social_profiles(user_id) on delete cascade,
  receiver_id uuid not null references public.social_profiles(user_id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted','declined')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint friend_no_self check (sender_id <> receiver_id),
  unique(sender_id, receiver_id)
);

create table if not exists public.friendships (
  user_low uuid not null references public.social_profiles(user_id) on delete cascade,
  user_high uuid not null references public.social_profiles(user_id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(user_low,user_high),
  constraint friendship_order check (user_low < user_high)
);

create table if not exists public.tribes (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 3 and 30),
  tag text not null unique check (tag ~ '^[A-Z0-9]{2,8}$'),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.tribe_members (
  tribe_id uuid not null references public.tribes(id) on delete cascade,
  user_id uuid not null references public.social_profiles(user_id) on delete cascade,
  role text not null default 'Member' check (role in ('Leader','Co-Leader','Elder','Member')),
  joined_at timestamptz not null default now(),
  primary key(tribe_id,user_id)
);
create unique index if not exists tpt_one_tribe_per_user on public.tribe_members(user_id);

create table if not exists public.user_blocks (
  blocker_id uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key(blocker_id,blocked_id),
  constraint block_no_self check (blocker_id <> blocked_id)
);

create table if not exists public.chat_messages (
  id bigint generated always as identity primary key,
  channel_kind text not null check (channel_kind in ('lobby','tribe')),
  tribe_id uuid references public.tribes(id) on delete cascade,
  sender_id uuid not null references public.social_profiles(user_id) on delete cascade,
  body text not null check (char_length(body) between 1 and 240),
  created_at timestamptz not null default now(),
  constraint chat_channel_tribe_match check (
    (channel_kind='lobby' and tribe_id is null) or
    (channel_kind='tribe' and tribe_id is not null)
  )
);

create table if not exists public.chat_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.social_profiles(user_id) on delete cascade,
  message_id bigint references public.chat_messages(id) on delete set null,
  reported_user_id uuid references public.social_profiles(user_id) on delete set null,
  reason text not null check (reason in ('spam','bullying','inappropriate','personal_info','other')),
  details text check (details is null or char_length(details) <= 240),
  created_at timestamptz not null default now()
);

create or replace function public.tpt_is_tribe_member(p_tribe_id uuid)
returns boolean language sql stable security definer set search_path=public
as $$ select exists(select 1 from public.tribe_members where tribe_id=p_tribe_id and user_id=auth.uid()); $$;

create or replace function public.tpt_is_blocked(p_other uuid)
returns boolean language sql stable security definer set search_path=public
as $$ select exists(
  select 1 from public.user_blocks
  where (blocker_id=auth.uid() and blocked_id=p_other)
     or (blocker_id=p_other and blocked_id=auth.uid())
); $$;

create or replace function public.tpt_lock_friend_request_identity()
returns trigger language plpgsql
as $
begin
  if new.sender_id <> old.sender_id or new.receiver_id <> old.receiver_id then
    raise exception 'Friend request participants cannot be changed.';
  end if;
  if old.status <> 'pending' and new.status is distinct from old.status then
    raise exception 'A responded-to friend request cannot be changed again.';
  end if;
  return new;
end; $;

drop trigger if exists tpt_friend_request_identity_trigger on public.friend_requests;
create trigger tpt_friend_request_identity_trigger before update on public.friend_requests
for each row execute function public.tpt_lock_friend_request_identity();

create or replace function public.tpt_friend_accept()
returns trigger language plpgsql security definer set search_path=public
as $$
declare a uuid; b uuid;
begin
  if new.status='accepted' and old.status is distinct from 'accepted' then
    a := least(new.sender_id,new.receiver_id);
    b := greatest(new.sender_id,new.receiver_id);
    insert into public.friendships(user_low,user_high) values(a,b) on conflict do nothing;
  end if;
  return new;
end; $$;

drop trigger if exists tpt_friend_accept_trigger on public.friend_requests;
create trigger tpt_friend_accept_trigger after update of status on public.friend_requests
for each row execute function public.tpt_friend_accept();

create or replace function public.tpt_add_tribe_leader()
returns trigger language plpgsql security definer set search_path=public
as $$
begin
  insert into public.tribe_members(tribe_id,user_id,role) values(new.id,new.created_by,'Leader')
  on conflict do nothing;
  return new;
end; $$;

drop trigger if exists tpt_tribe_leader_trigger on public.tribes;
create trigger tpt_tribe_leader_trigger after insert on public.tribes
for each row execute function public.tpt_add_tribe_leader();

-- Server-side chat guard: message length, contact/link sharing, common profanity filter,
-- and per-account rate limits. Client-side checks are repeated in the game UI.
create or replace function public.tpt_guard_chat_message()
returns trigger language plpgsql security definer set search_path=public
as $$
declare recent_count integer;
begin
  if new.sender_id <> auth.uid() then raise exception 'Invalid chat sender.'; end if;
  new.body := btrim(new.body);
  if char_length(new.body) < 1 or char_length(new.body) > 240 then
    raise exception 'Messages must be 1–240 characters.';
  end if;
  if new.body ~* '(https?://|www\.|[[:alnum:]._%+-]+@[[:alnum:].-]+\.[A-Za-z]{2,}|[0-9]{7,})' then
    raise exception 'Links and personal contact information are not allowed in chat.';
  end if;
  if new.body ~* '\m(fuck|shit|bitch|asshole|cunt|nigger|faggot)\M' then
    raise exception 'Please keep chat respectful.';
  end if;
  -- Serialize per-user sends so simultaneous requests cannot bypass the rate limit.
  perform pg_advisory_xact_lock(hashtextextended(new.sender_id::text, 0));
  select count(*) into recent_count from public.chat_messages
   where sender_id=new.sender_id and created_at > now()-interval '10 seconds';
  if recent_count >= 4 then raise exception 'Slow down a little before sending another message.'; end if;
  return new;
end; $$;

drop trigger if exists tpt_chat_guard_trigger on public.chat_messages;
create trigger tpt_chat_guard_trigger before insert on public.chat_messages
for each row execute function public.tpt_guard_chat_message();

alter table public.social_profiles enable row level security;
alter table public.friend_requests enable row level security;
alter table public.friendships enable row level security;
alter table public.tribes enable row level security;
alter table public.tribe_members enable row level security;
alter table public.user_blocks enable row level security;
alter table public.chat_messages enable row level security;
alter table public.chat_reports enable row level security;

drop policy if exists "profiles readable by signed-in users" on public.social_profiles;
create policy "profiles readable by signed-in users" on public.social_profiles for select to authenticated using (true);
drop policy if exists "users create own social profile" on public.social_profiles;
create policy "users create own social profile" on public.social_profiles for insert to authenticated with check (user_id=auth.uid());
drop policy if exists "users update own social profile" on public.social_profiles;
create policy "users update own social profile" on public.social_profiles for update to authenticated using (user_id=auth.uid()) with check (user_id=auth.uid());

drop policy if exists "friend requests visible to participants" on public.friend_requests;
create policy "friend requests visible to participants" on public.friend_requests for select to authenticated using (sender_id=auth.uid() or receiver_id=auth.uid());
drop policy if exists "users send friend requests" on public.friend_requests;
create policy "users send friend requests" on public.friend_requests for insert to authenticated with check (sender_id=auth.uid() and receiver_id<>auth.uid());
drop policy if exists "receiver responds to friend requests" on public.friend_requests;
create policy "receiver responds to friend requests" on public.friend_requests for update to authenticated using (receiver_id=auth.uid()) with check (receiver_id=auth.uid() and status in ('accepted','declined'));
drop policy if exists "participants remove friend requests" on public.friend_requests;
create policy "participants remove friend requests" on public.friend_requests for delete to authenticated using (sender_id=auth.uid() or receiver_id=auth.uid());

drop policy if exists "friendships visible to participants" on public.friendships;
create policy "friendships visible to participants" on public.friendships for select to authenticated using (user_low=auth.uid() or user_high=auth.uid());
drop policy if exists "users remove own friendships" on public.friendships;
create policy "users remove own friendships" on public.friendships for delete to authenticated using (user_low=auth.uid() or user_high=auth.uid());

drop policy if exists "tribes visible to signed-in users" on public.tribes;
create policy "tribes visible to signed-in users" on public.tribes for select to authenticated using (true);
drop policy if exists "users create tribes" on public.tribes;
create policy "users create tribes" on public.tribes for insert to authenticated with check (created_by=auth.uid());
drop policy if exists "leaders update tribes" on public.tribes;
create policy "leaders update tribes" on public.tribes for update to authenticated using (exists(select 1 from public.tribe_members tm where tm.tribe_id=id and tm.user_id=auth.uid() and tm.role='Leader')) with check (exists(select 1 from public.tribe_members tm where tm.tribe_id=id and tm.user_id=auth.uid() and tm.role='Leader'));

drop policy if exists "tribe rosters visible to signed-in users" on public.tribe_members;
create policy "tribe rosters visible to signed-in users" on public.tribe_members for select to authenticated using (true);
drop policy if exists "users join tribes" on public.tribe_members;
create policy "users join tribes" on public.tribe_members for insert to authenticated with check (user_id=auth.uid() and role='Member');
drop policy if exists "users leave tribes" on public.tribe_members;
create policy "users leave tribes" on public.tribe_members for delete to authenticated using (user_id=auth.uid());

drop policy if exists "users manage their own blocks" on public.user_blocks;
create policy "users manage their own blocks" on public.user_blocks for select to authenticated using (blocker_id=auth.uid());
drop policy if exists "users create blocks" on public.user_blocks;
create policy "users create blocks" on public.user_blocks for insert to authenticated with check (blocker_id=auth.uid() and blocked_id<>auth.uid());
drop policy if exists "users remove blocks" on public.user_blocks;
create policy "users remove blocks" on public.user_blocks for delete to authenticated using (blocker_id=auth.uid());

drop policy if exists "lobby and member tribe chat readable" on public.chat_messages;
create policy "lobby and member tribe chat readable" on public.chat_messages for select to authenticated using (
  (channel_kind='lobby' and not public.tpt_is_blocked(sender_id))
  or (channel_kind='tribe' and public.tpt_is_tribe_member(tribe_id) and not public.tpt_is_blocked(sender_id))
);
drop policy if exists "signed-in users send lobby or member tribe chat" on public.chat_messages;
create policy "signed-in users send lobby or member tribe chat" on public.chat_messages for insert to authenticated with check (
  sender_id=auth.uid()
  and (
    (channel_kind='lobby' and tribe_id is null)
    or (channel_kind='tribe' and public.tpt_is_tribe_member(tribe_id))
  )
);

drop policy if exists "users submit chat reports" on public.chat_reports;
create policy "users submit chat reports" on public.chat_reports for insert to authenticated with check (reporter_id=auth.uid());
drop policy if exists "users view own chat reports" on public.chat_reports;
create policy "users view own chat reports" on public.chat_reports for select to authenticated using (reporter_id=auth.uid());

-- Explicit API privileges for Supabase client roles (RLS still controls each row).
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.social_profiles to authenticated;
grant select, insert, update, delete on public.friend_requests to authenticated;
grant select, delete on public.friendships to authenticated;
grant select, insert, update on public.tribes to authenticated;
grant select, insert, delete on public.tribe_members to authenticated;
grant select, insert, delete on public.user_blocks to authenticated;
grant select, insert on public.chat_messages to authenticated;
grant usage, select on sequence public.chat_messages_id_seq to authenticated;
grant select, insert on public.chat_reports to authenticated;
revoke all on function public.tpt_is_tribe_member(uuid) from public;
revoke all on function public.tpt_is_blocked(uuid) from public;
revoke all on function public.tpt_is_tribe_member(uuid) from anon;
revoke all on function public.tpt_is_blocked(uuid) from anon;
grant execute on function public.tpt_is_tribe_member(uuid) to authenticated;
grant execute on function public.tpt_is_blocked(uuid) to authenticated;

-- Enable realtime delivery for the chat feed.
do $$
begin
  alter publication supabase_realtime add table public.chat_messages;
exception when duplicate_object then null;
end $$;


-- Reassert social API privileges on every setup run. RLS policies above remain
-- the row-level security boundary for all authenticated requests.
grant all privileges on table
  public.social_profiles,
  public.friend_requests,
  public.friendships,
  public.tribes,
  public.tribe_members,
  public.user_blocks,
  public.chat_messages,
  public.chat_reports
to authenticated;
grant usage, select on all sequences in schema public to authenticated;
