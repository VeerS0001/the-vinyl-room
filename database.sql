-- Accounts for The Vinyl Room. Paste all of this into your Supabase project's SQL Editor and run it once.
-- It is safe to run again. Everyone can read and change their own row, and nobody else's.

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  name text not null default '' check (char_length(name) <= 24),
  place text not null default 'home' check (char_length(place) <= 24),
  player text not null default 'turntable' check (char_length(player) <= 24),
  settings jsonb not null default '{}'::jsonb check (pg_column_size(settings) <= 8192),
  friends jsonb check (friends is null or pg_column_size(friends) <= 131072), -- private: it holds what proves who you are to your friends
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.profiles force row level security;

revoke all on public.profiles from anon, authenticated;
grant select, insert, update, delete on public.profiles to authenticated;

drop policy if exists "Read your own profile" on public.profiles;
create policy "Read your own profile" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);

drop policy if exists "Make your own profile" on public.profiles;
create policy "Make your own profile" on public.profiles
  for insert to authenticated with check ((select auth.uid()) = id);

drop policy if exists "Change your own profile" on public.profiles;
create policy "Change your own profile" on public.profiles
  for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

drop policy if exists "Delete your own profile" on public.profiles;
create policy "Delete your own profile" on public.profiles
  for delete to authenticated using ((select auth.uid()) = id);

create or replace function public.note_profile_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists profile_changed on public.profiles;
create trigger profile_changed before insert or update on public.profiles
  for each row execute function public.note_profile_change();
