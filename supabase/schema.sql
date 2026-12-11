-- Pixelgroet database. Run once in the Supabase SQL editor.
-- The site talks to these tables only from the server (api/), with the service role key.
-- Row level security is on with no policies, so the public anon key can read or write nothing.

create table if not exists invites (
  id          text primary key,
  token_hash  text not null,            -- sha-256 of the owner's edit token; the token itself is never stored
  theme       text not null,
  data        jsonb not null,
  plan        text not null default '', -- '' (not paid yet), 'kaart:<number>' (single cards), 'feest', 'groot' or 'bruiloft'; set only by the payment webhook
  owner_email text not null default '', -- optional; gets the owner link and a note on every reply. Never shown to guests
  emails_sent integer not null default 0, -- invitations emailed from the site, capped by the plan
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

-- guests Pixelgroet emailed, so the maker can see who opened the invitation and who still has to reply
create table if not exists guests (
  id           text primary key,          -- also the code in the guest's personal link (?g=...)
  invite_id    text not null references invites(id) on delete cascade,
  name         text not null default '',
  email        text not null,
  opened_at    timestamptz,               -- first time the guest opened their personal link
  rsvp_id      text not null default '',
  coming       boolean,                   -- null until the guest replies
  replied_at   timestamptz,
  reminded_at  timestamptz,               -- last reminder sent by the maker
  reminders    integer not null default 0,
  created_at   timestamptz not null default now(),
  unique (invite_id, email)
);
create index if not exists guests_invite_idx on guests (invite_id, created_at);

-- for databases created before email was added
alter table invites add column if not exists owner_email text not null default '';
alter table invites add column if not exists emails_sent integer not null default 0;
-- automatic reminder a few days before the date (0 = off), and when it went out
alter table invites add column if not exists remind_days integer not null default 3;
alter table invites add column if not exists reminder_sent_at timestamptz;

alter table invites  enable row level security;
alter table rsvps    enable row level security;
alter table payments enable row level security;
alter table guests   enable row level security;
