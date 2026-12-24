-- Butikken kobler til kassen sin selv (markedsplass trinn 1, del 4. Oppgave fra Halvor 23.12.2026).
--
-- Garnly lager en lenke i admin. Butikken åpner den og velger WooCommerce eller regneark. Butikken i `stores` lages med
-- active = false: den synkes ikke, får ingen tilbud og vises ikke i kassen før Garnly har satt opp resten og slår den på.
-- Rører ingen butikk som finnes. Kan kjøres flere ganger.

alter type public.pos_system add value if not exists 'woocommerce';

create table if not exists public.store_connections (
  store_id         uuid primary key references public.stores(id),
  token_hash       text not null unique,
  token_expires_at timestamptz not null,
  -- venter: ikke begynt. godkjennes: sendt til WooCommerce. leser: nøkkelen virker, varene leses. koblet / feil: ferdig.
  status           text not null default 'venter' check (status in ('venter', 'godkjennes', 'leser', 'koblet', 'feil')),
  system           text check (system in ('woocommerce', 'csv')),
  shop_url         text,
  -- Svaret fra WooCommerce må høre til en påbegynt tilkobling. Virker én gang.
  state_hash       text unique,
  state_expires_at timestamptz,
  message          text,
  -- { lest, med_strekkode, uten_telling, hos_garnly }
  counts           jsonb,
  connected_at     timestamptz,
  updated_at       timestamptz not null default now(),
  created_at       timestamptz not null default now(),
  created_by       text
);
alter table public.store_connections enable row level security;
revoke all on public.store_connections from public, anon, authenticated;
grant select, insert, update on public.store_connections to service_role;

-- Siste regneark fra butikken, ferdig lest. Adapteren `csv` leser herfra.
create table if not exists public.store_stock_files (
  store_id    uuid primary key references public.stores(id),
  file_name   text not null,
  lines       jsonb not null,
  uploaded_at timestamptz not null default now(),
  uploaded_by text
);
alter table public.store_stock_files enable row level security;
revoke all on public.store_stock_files from public, anon, authenticated;
grant select, insert, update on public.store_stock_files to service_role;

-- Nøkkelen fra butikken ligger kryptert i Vault, aldri i en tabell. Bare service role når de to funksjonene.
create or replace function public.set_store_key(p_store uuid, p_key text)
returns void language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  select id into v_id from vault.secrets where name = 'butikk_' || p_store;
  if v_id is null then
    perform vault.create_secret(p_key, 'butikk_' || p_store, 'Nøkkel til butikkens nettbutikk (058)');
  else
    perform vault.update_secret(v_id, p_key);
  end if;
end $$;

create or replace function public.get_store_key(p_store uuid)
returns text language sql stable security definer set search_path = public as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'butikk_' || p_store
$$;

-- Ny butikk med lenke, eller ny lenke til en som ikke er slått på ennå. En butikk i drift kan aldri få en slik lenke.
create or replace function public.create_store_connection(p_name text, p_country text, p_email text, p_token_hash text, p_actor text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_slug text;
begin
  v_slug := coalesce(nullif(trim(both '-' from regexp_replace(translate(lower(p_name), 'æøåäöü', 'aoaaou'), '[^a-z0-9]+', '-', 'g')), ''), 'butikk')
            || '-' || substr(gen_random_uuid()::text, 1, 6);
  -- Lageret i et regneark blir fort gammelt, så stoppen fra 057 er på fra første dag.
  insert into stores (name, slug, pos_system, country, contact_email, active, pause_when_stale)
  values (trim(p_name), v_slug, 'manual', upper(p_country), nullif(trim(p_email), ''), false, true)
  returning id into v_id;
  insert into store_connections (store_id, token_hash, token_expires_at, created_by)
  values (v_id, p_token_hash, now() + interval '14 days', p_actor);
  return v_id;
end $$;

-- En butikk i drift kan også få ny lenke, så den kan fornye en nøkkel som er trukket tilbake. koble-til hindrer at den bytter
-- system. Butikker som ikke er koblet til på denne måten (Duell, Mystore, Shopify), har ingen rad her og kan ikke få lenke.
create or replace function public.renew_store_connection(p_store uuid, p_token_hash text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  update store_connections c set token_hash = p_token_hash, token_expires_at = now() + interval '14 days', updated_at = now()
   where c.store_id = p_store;
  return found;
end $$;

revoke all on function public.set_store_key(uuid, text) from public, anon, authenticated;
revoke all on function public.get_store_key(uuid) from public, anon, authenticated;
revoke all on function public.create_store_connection(text, text, text, text, text) from public, anon, authenticated;
revoke all on function public.renew_store_connection(uuid, text) from public, anon, authenticated;
grant execute on function public.set_store_key(uuid, text) to service_role;
grant execute on function public.get_store_key(uuid) to service_role;
grant execute on function public.create_store_connection(text, text, text, text, text) to service_role;
grant execute on function public.renew_store_connection(uuid, text) to service_role;
