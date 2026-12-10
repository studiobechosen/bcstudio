-- Be Chosen Studio client content portal (already applied to the live project)
create table public.admins (user_id uuid primary key references auth.users(id) on delete cascade, created_at timestamptz not null default now());
create table public.clients (id uuid primary key default gen_random_uuid(), user_id uuid unique references auth.users(id) on delete set null, business_name text not null, contact_email text, created_at timestamptz not null default now());
create table public.posts (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  type text not null check (type in ('post','carousel','reel')),
  title text not null default '',
  scheduled_date date not null,
  status text not null default 'scheduled' check (status in ('scheduled','posted')),
  posted_at timestamptz,
  caption_instagram text, caption_tiktok text, caption_facebook text, caption_linkedin text, caption_pinned text, hashtags text, notes text,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create index posts_client_date_idx on public.posts (client_id, scheduled_date);
create table public.post_media (id uuid primary key default gen_random_uuid(), post_id uuid not null references public.posts(id) on delete cascade, kind text not null check (kind in ('image','video','thumb')), path text not null, position int not null default 0, size bigint, created_at timestamptz not null default now());
create index post_media_post_idx on public.post_media (post_id);
-- helper functions, RLS policies, private "content" storage bucket and storage policies:
-- see the migration "content_portal_schema" in the Supabase project (supabase/migrations history).
