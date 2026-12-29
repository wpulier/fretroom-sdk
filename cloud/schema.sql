-- Bootstrap a dedicated, empty Supabase project. Clients use a publishable key.
begin;
create table public.fr_documents (
  owner uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null check (id ~ '^[a-z0-9][a-z0-9-]{0,60}$'),
  rev uuid not null default gen_random_uuid(),
  document jsonb not null check (jsonb_typeof(document->'items') = 'array' and octet_length(document::text) <= 1500000),
  primary key (owner,id)
);
create table public.fr_versions (
  owner uuid not null,
  id text not null,
  rev uuid not null,
  document jsonb not null,
  sequence bigint generated always as identity,
  foreign key (owner,id) references public.fr_documents on delete cascade,
  primary key(owner,id,sequence)
);
create table public.fr_preferences (
  owner uuid not null default auth.uid() references auth.users on delete cascade,
  key text not null check (length(key) between 1 and 256),
  value jsonb not null check (octet_length(value::text) <= 1000000),
  primary key(owner,key)
);
create table public.fr_clients (
  owner uuid not null default auth.uid() references auth.users on delete cascade,
  client_id text not null check (length(client_id) between 1 and 128),
  primary key(owner,client_id)
);
create table public.fr_commands (
  owner uuid not null default auth.uid() references auth.users on delete cascade,
  client_id text not null default (auth.jwt()->>'client_id'),
  id uuid primary key default gen_random_uuid(),
  created timestamptz not null default now(),
  command jsonb not null check (octet_length(command::text) <= 1000000),
  claimed boolean not null default false,
  result jsonb,
  foreign key(owner,client_id) references public.fr_clients on delete cascade
);
create index fr_pending on public.fr_commands(owner, created);

do $$
declare t text;
begin
  foreach t in array array['fr_documents','fr_versions','fr_preferences','fr_clients','fr_commands'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public, anon, authenticated',t);
    execute format('grant select,insert,update,delete on public.%I to authenticated',t);
    execute format('create policy studio on public.%I for all to authenticated
      using ((select auth.uid()) = owner and (select auth.jwt()->>''client_id'') is null and coalesce((select auth.jwt()->>''is_anonymous''),''false'') = ''false'')
      with check ((select auth.uid()) = owner and (select auth.jwt()->>''client_id'') is null and coalesce((select auth.jwt()->>''is_anonymous''),''false'') = ''false'')',t);
  end loop;
end $$;
-- Only approved OAuth clients can submit commands. No direct music table access.
create policy approved on public.fr_clients for select to authenticated using (
  owner = (select auth.uid()) and client_id = (select auth.jwt()->>'client_id'));
create policy enqueue on public.fr_commands for insert to authenticated with check (
  owner = (select auth.uid()) and client_id = (select auth.jwt()->>'client_id')
  and exists(select 1 from public.fr_clients c where c.owner = fr_commands.owner and c.client_id = fr_commands.client_id)
  and not claimed and result is null and created between now() - interval '5 seconds' and now() + interval '1 second');
create policy replies on public.fr_commands for select to authenticated using (
  owner = (select auth.uid()) and client_id = (select auth.jwt()->>'client_id'));
create or replace function public.fr_history() returns trigger language plpgsql security invoker set search_path='' as $$
begin
  insert into public.fr_versions(owner,id,rev,document) values (new.owner,new.id,new.rev,new.document);
  delete from public.fr_versions where owner=new.owner and id=new.id and sequence in (
    select sequence from public.fr_versions where owner=new.owner and id=new.id order by sequence desc offset 20);
  return new;
end $$;
revoke execute on function public.fr_history() from public, anon, authenticated;
create trigger fr_history after insert or update on public.fr_documents for each row execute function public.fr_history();
alter publication supabase_realtime add table public.fr_documents, public.fr_commands, public.fr_preferences;
commit;
