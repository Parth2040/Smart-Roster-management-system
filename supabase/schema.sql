-- Smart Roster Management System: database schema (Supabase / Postgres)
--
-- Run this once in the Supabase SQL Editor, then run `npm run seed`.
-- It is safe to re-run: it drops and recreates every table.
--
-- Security model: row-level security is ON for every table and there are NO
-- policies, so the public `anon` key can read or write nothing. All access goes
-- through the Next.js server using the service-role key, which never reaches
-- the browser.

drop table if exists roster_changes cascade;
drop table if exists roster_entries cascade;
drop table if exists rosters cascade;
drop table if exists leaves cascade;
drop table if exists holidays cascade;
drop table if exists assignments cascade;
drop table if exists brand_processes cascade;
drop table if exists brands cascade;
drop table if exists processes cascade;
drop table if exists employees cascade;
drop table if exists pods cascade;

-- Operational pods, each with a lead (an employee).
create table pods (
  id        text primary key,
  name      text not null,
  lead_id   text            -- FK added below (employees is created after pods)
);

create table employees (
  id                  text primary key,
  name                text not null,
  pod_id              text references pods(id) on delete set null,
  offs_per_week       int  not null default 1 check (offs_per_week between 0 and 7),
  max_consecutive     int  not null default 6 check (max_consecutive between 1 and 31),
  preferred_off_days  int[] not null default '{}',          -- 0 = Sunday … 6 = Saturday
  skills              text[] not null default '{}',         -- process ids this person can cover
  capacity            double precision not null default 1.5 check (capacity > 0),
  comp_off_balance    int  not null default 0 check (comp_off_balance >= 0),
  active              boolean not null default true
);

alter table pods
  add constraint pods_lead_fk foreign key (lead_id) references employees(id) on delete set null;

-- Process types: CS, ACC, NDR, RET, RTO …
create table processes (
  id    text primary key,
  code  text not null unique,
  name  text not null
);

create table brands (
  id      text primary key,
  name    text not null,
  pod_id  text references pods(id) on delete set null,
  active  boolean not null default true
);

-- The operating calendar of one process for one brand. Coverage is measured here.
create table brand_processes (
  id                text primary key,
  brand_id          text not null references brands(id) on delete cascade,
  process_id        text not null references processes(id) on delete cascade,
  calendar_rule     text not null check (calendar_rule in ('ALL_365','NO_PH','NO_SUN_PH','CUSTOM')),
  working_days      int[] not null,                         -- weekdays it operates
  open_on_holidays  boolean not null,
  min_staff         int not null default 1 check (min_staff >= 0),
  day_overrides     jsonb not null default '{}'::jsonb,     -- {"SAT": 3, "2027-01-26": 0}
  shift             text not null default 'GENERAL' check (shift in ('MORNING','GENERAL','EVENING')),
  effort            double precision not null default 0.5 check (effort >= 0),
  active            boolean not null default true,
  unique (brand_id, process_id)
);

-- Who owns (PRIMARY) or backs up (BACKUP) a brand-process.
create table assignments (
  id                text primary key,
  employee_id       text not null references employees(id) on delete cascade,
  brand_process_id  text not null references brand_processes(id) on delete cascade,
  role              text not null check (role in ('PRIMARY','BACKUP')),
  unique (employee_id, brand_process_id)
);

create table holidays (
  id    text primary key,
  date  date not null unique,
  name  text not null
);

create table leaves (
  id           text primary key,
  employee_id  text not null references employees(id) on delete cascade,
  start_date   date not null,
  end_date     date not null,
  type         text not null check (type in ('PLANNED','SICK','COMP_OFF')),
  status       text not null check (status in ('APPROVED','PENDING')),
  note         text not null default '',
  created_at   timestamptz not null default now(),
  check (end_date >= start_date)
);
create index leaves_employee_idx on leaves (employee_id, start_date);

-- One roster per month.
create table rosters (
  id            text primary key,
  month         text not null unique check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  status        text not null check (status in ('DRAFT','PUBLISHED')),
  version       int  not null default 1,
  generated_at  timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  published_at  timestamptz,
  publish_note  text not null default ''
);

-- One cell of the roster: an employee on a date.
create table roster_entries (
  roster_id    text not null references rosters(id) on delete cascade,
  employee_id  text not null references employees(id) on delete cascade,
  date         date not null,
  status       text not null check (status in ('WORK','WEEK_OFF','LEAVE','HOLIDAY','COMP_OFF')),
  extra_cover  text[] not null default '{}',   -- brand-processes covered as backup
  is_manual    boolean not null default false,
  locked       boolean not null default false,
  note         text not null default '',
  primary key (roster_id, employee_id, date)
);

-- Audit log of every change to a roster, with the issue counts before and after.
create table roster_changes (
  id           text primary key,
  roster_id    text not null references rosters(id) on delete cascade,
  at           timestamptz not null default now(),
  kind         text not null,
  summary      text not null,
  details      jsonb not null default '{}'::jsonb,
  hard_before  int not null default 0,
  hard_after   int not null default 0,
  after_publish boolean not null default false
);
create index roster_changes_roster_idx on roster_changes (roster_id, at desc);

alter table pods            enable row level security;
alter table employees       enable row level security;
alter table processes       enable row level security;
alter table brands          enable row level security;
alter table brand_processes enable row level security;
alter table assignments     enable row level security;
alter table holidays        enable row level security;
alter table leaves          enable row level security;
alter table rosters         enable row level security;
alter table roster_entries  enable row level security;
alter table roster_changes  enable row level security;

-- Newer Supabase projects do not give the API roles access to tables made in
-- SQL. Only the server's service-role key may read and write; anon and
-- authenticated get nothing (and RLS has no policies for them anyway).
grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
