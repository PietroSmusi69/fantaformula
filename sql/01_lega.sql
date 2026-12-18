begin;
create schema ff;
revoke all on schema ff from public, anon, authenticated;
set local search_path=ff,pg_catalog;
create table seasons (year int primary key check(year between 1950 and 2200));
insert into seasons values (extract(year from now() at time zone 'Europe/Rome')::int);
create table league (
 singleton boolean primary key default true check(singleton), name text not null default 'FantaF1', logo text,
 year int not null references seasons, budget int not null default 100 check(budget>0),
 synced timestamptz, status text not null default 'Prima sincronizzazione da eseguire', scheduled boolean not null default false,
 lease timestamptz, calendar_at timestamptz, cooldown timestamptz, last_call timestamptz
);
insert into league(year) select year from seasons;
create table members (
 id uuid primary key references auth.users(id), admin boolean not null default false, suspended boolean not null default false,
 team text, manager text not null default '', color text not null default '#ff354a', logo text,
 joined timestamptz not null default now(), check(not (admin and suspended))
);
create unique index single_admin on members (admin) where admin;
create unique index team_unique on members(lower(trim(team)));
create table invites(
 id uuid primary key default gen_random_uuid(), digest text unique not null, expires timestamptz not null,
 cap int not null check(cap>0), uses int not null default 0 check(uses between 0 and cap), revoked boolean not null default false
);
create table gps (
 id uuid primary key default gen_random_uuid(), year int not null references seasons,
 round int not null check(round>0), name text not null, track text not null, circuit text not null,
 race timestamptz, qual timestamptz, deadline timestamptz, opened boolean not null default false,
 cancelled boolean not null default false, custom boolean not null default false, pinned boolean not null default false,
 budget int not null check(budget>0), version int not null default 1,
 entries jsonb not null default '[]' check(jsonb_typeof(entries)='array'),
 results jsonb not null default '{}', aliases jsonb not null default '{}', notice text not null default '',
 checked timestamptz, warning text not null default '', unique(year,circuit),
 check(not opened or (deadline is not null and qual is not null and race is not null and deadline<=qual and qual<race))
);
create index gp_dates on gps(year,race);
create table participants(
 gp uuid references gps,member uuid references members,primary key(gp,member)
);
create function ff.enroll() returns trigger language plpgsql set search_path=ff,pg_catalog as $$
begin
 if tg_table_name='members' then
  if new.team is not null and not new.suspended then
   insert into participants select id,new.id from gps where opened and not cancelled and deadline>clock_timestamp() on conflict do nothing;
  end if;
 else
  if new.opened and not new.cancelled then
   insert into participants select new.id,id from members where team is not null and not suspended on conflict do nothing;
  end if;
 end if;
 return new;
end $$;
create trigger enroll_member after update of team,suspended on members for each row execute function ff.enroll();
create trigger enroll_gp after update of opened on gps for each row execute function ff.enroll();
create table tickets(
 gp uuid references gps, member uuid references members, primary key(gp,member),
 draft jsonb, choices jsonb, issued timestamptz, cost int, valid boolean not null default false,
 score int not null default 0 check(score between 0 and 56), details jsonb not null default '[]',
 check(not valid or (choices is not null and cost is not null and issued is not null))
);
create index tickets_member on tickets(member);
create table logs(id bigint generated always as identity primary key, at timestamptz not null default now(), actor text not null, action text not null, reason text not null, before jsonb, after jsonb);
create table cache (key text primary key, fetched timestamptz not null default now(), data jsonb not null);
do $$ declare t text; begin
 foreach t in array array['seasons','league','members','invites','gps','participants','tickets','logs','cache'] loop
 execute format('alter table ff.%I enable row level security',t);
 execute format('revoke all on ff.%I from public, anon, authenticated',t);
 end loop;
end $$;
create policy solo_proprietario on tickets for select to authenticated using (member=auth.uid());
create function ff.freeze_ticket() returns trigger language plpgsql set search_path=ff,pg_catalog as $$
declare g gps; begin
 select * into g from gps where id=new.gp for update;
 if tg_op='INSERT' or (new.draft,new.choices,new.valid,new.cost,new.issued) is distinct from (old.draft,old.choices,old.valid,old.cost,old.issued) then
  if not g.opened or g.cancelled or g.deadline is null or clock_timestamp()>=g.deadline then raise exception 'GP_CLOSED'; end if;
 end if;
 return new;
end $$;
create trigger freeze_ticket before insert or update on tickets for each row execute function ff.freeze_ticket();
create function ff.freeze_gp() returns trigger language plpgsql as $$
begin
 if (old.cancelled or old.deadline<=clock_timestamp()) and
 (new.deadline,new.entries,new.budget,new.opened,new.qual,new.race,new.year,new.circuit,new.round) is distinct from
 (old.deadline,old.entries,old.budget,old.opened,old.qual,old.race,old.year,old.circuit,old.round)
 then raise exception 'GP_CLOSED'; end if;
 return new;
end $$;
create trigger freeze_gp before update on gps for each row execute function ff.freeze_gp();
revoke all on all functions in schema ff from public, anon, authenticated;
commit;
