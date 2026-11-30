# Esport Hub

Community chat for gamers (in development). Next.js (App Router) PWA · Supabase (Auth, Postgres + RLS, Realtime) · Netlify.

```bash
pnpm install
cp .env.example .env.local   # fill Supabase URL + anon key
pnpm dev
pnpm test:db                 # migrations + RLS tests on a throwaway PostgreSQL 16
```

See `CLAUDE.md` for project rules and `docs/handover-esport.md` for status.
