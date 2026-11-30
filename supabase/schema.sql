-- Kaartpost database. Run once in the Supabase SQL editor.
-- The site talks to these tables only from the server (api/), with the service role key.
-- Row level security is on with no policies, so the public anon key can read or write nothing.

create table if not exists invites (
  id          text primary key,
  token_hash  text not null,            -- sha-256 of the owner's edit token; the token itself is never stored
  theme       text not null,
  data        jsonb not null,
  plan        text not null default '', -- '', 'feest', 'groot' or 'bruiloft'; set only by the payment webhook
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists rsvps (
  id          text primary key,
  invite_id   text not null references invites(id) on delete cascade,
  name        text not null,
  coming      boolean not null,
  count       integer not null default 0,
  note        text not null default '',
  created_at  timestamptz not null default now()
);
create index if not exists rsvps_invite_idx on rsvps (invite_id, created_at);

create table if not exists payments (
  id          text primary key,         -- Mollie payment id (tr_...)
  invite_id   text not null references invites(id) on delete cascade,
  plan        text not null,
  amount      text not null,
  status      text not null,
  created_at  timestamptz not null default now()
);

alter table invites  enable row level security;
alter table rsvps    enable row level security;
alter table payments enable row level security;
