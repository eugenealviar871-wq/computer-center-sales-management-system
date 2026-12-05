-- Registration profile fields on the users table.

alter table public.users add column if not exists full_name text;
alter table public.users add column if not exists email text;

create unique index if not exists users_email_unique on public.users (email);
