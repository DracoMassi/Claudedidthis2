-- File d'attente minimale pour le relais d'arrière-plan Séquentia (Supabase Edge Function).
-- Aucune donnée utilisateur sensible n'est exposée : RLS activé sans politique publique
-- (seule la clé service_role utilisée côté Edge Function y accède).

create extension if not exists pgcrypto;

create table if not exists public.bg_jobs (
  id uuid primary key default gen_random_uuid(),
  owner_hash text not null default '',
  title text not null,
  from_page integer not null default 1 check (from_page >= 1),
  to_page integer not null default 1 check (to_page >= from_page),
  model text not null,
  status text not null check (status in ('queued', 'running', 'done', 'error')) default 'queued',
  result_md text,
  error text,
  push_subscription jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists bg_jobs_status_created_idx
  on public.bg_jobs (status, created_at desc);

create index if not exists bg_jobs_owner_created_idx
  on public.bg_jobs (owner_hash, created_at desc);

-- Si la table existait déjà avant cette mise à jour :
alter table public.bg_jobs add column if not exists owner_hash text not null default '';

alter table public.bg_jobs enable row level security;

-- Aucune policy anon / authenticated : accès strictement réservé à l'Edge Function (service_role).
