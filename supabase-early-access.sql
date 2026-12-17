-- Tide Pool Tussle — Closed Early Access email allowlist
-- Run this migration in Supabase Dashboard -> SQL Editor.
-- To approve a tester, add their account email through SQL Editor (example below).
-- Do not expose the allowlist table to client-side users.

create table if not exists public.early_access_allowlist (
  email_normalized text primary key,
  approved_at timestamptz not null default now(),
  approved_by text,
  note text,
  constraint early_access_email_not_blank check (length(trim(email_normalized)) > 3)
);

alter table public.early_access_allowlist enable row level security;
revoke all on table public.early_access_allowlist from anon, authenticated;

create or replace function public.tpt_is_early_access_approved()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    auth.uid() is not null
    and exists (
      select 1
      from public.early_access_allowlist a
      where a.email_normalized = lower(trim(coalesce(auth.jwt() ->> 'email', '')))
    );
$$;

revoke all on function public.tpt_is_early_access_approved() from public;
grant execute on function public.tpt_is_early_access_approved() to authenticated;

-- Example approval (replace with the tester's actual Supabase account email):
-- insert into public.early_access_allowlist (email_normalized, note)
-- values (lower(trim('tester@example.com')), 'Closed playtest invite')
-- on conflict (email_normalized) do update
-- set note = excluded.note, approved_at = now();

-- Example revocation:
-- delete from public.early_access_allowlist
-- where email_normalized = lower(trim('tester@example.com'));

-- IMPORTANT:
-- This allowlist RPC securely answers whether a signed-in email is approved.
-- The current game's HTML/JavaScript is publicly downloadable, so a front-end
-- gate alone cannot make the entire client impossible to bypass. Before public
-- hosting of a truly restricted test, apply the same allowlist check to every
-- protected backend table/RPC and keep test-only content behind authenticated
-- server endpoints. Do not put a Supabase service-role key in the game client.
