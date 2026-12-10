# Be Chosen Studio: client content portal

A mobile-first web app where each business logs in to see its social content calendar, download posts / carousels / reels, copy captions per platform (Instagram, TikTok, Facebook, LinkedIn, pinned comment, hashtags), mark items as posted and track monthly progress.
Admins (Be Chosen Studio) create clients and upload content to a calendar date.

- **Frontend:** plain HTML, CSS and ES modules. No build step. Deploys as a static site on Vercel.
- **Backend:** Supabase (Postgres + Row Level Security, private Storage bucket `content`, Auth, Edge Function `admin-api`).
- **Config:** `js/config.js` holds the Supabase URL and the public anon key (safe to expose; RLS protects the data).

## Run locally
```
npx serve .
```

## Roles
- **Admin:** a user listed in `public.admins`. Can create/reset/delete clients and manage all content.
- **Client:** a user linked from `public.clients.user_id`. Can only read their own posts and files, and mark items as posted.

## Supabase
- `supabase/migrations/` documents the schema. `supabase/functions/admin-api/` is the Edge Function used to create client logins (needs the service role, which never reaches the browser).
- Reels up to 200 MB are accepted by the bucket. Your Supabase plan's global upload limit may be lower (50 MB on Free).
