# AaiixZ Chat

(formerly AaiixZ Arena · renamed 27 Dec 2026 #brand-aaiixz-chat · domain, cookies, file and binding names keep "arena")

Repo `esport-hub` · production domain `arena.aaiixz.com` (not bound yet).

Community chat for gamers (in development). Next.js (App Router) PWA on Cloudflare Workers via `@opennextjs/cloudflare` ·
D1 (data) · Durable Objects (live chat, presence, typing) · R2 (images/stickers) · custom auth (Google, email link).

```bash
pnpm install
pnpm test                                        # permissions, Durable Objects, auth (runs in workerd)
cp .dev.vars.example .dev.vars
npx wrangler d1 migrations apply esport-hub --local
pnpm preview                                     # build + wrangler dev on http://localhost:8787
```

See `CLAUDE.md` for project rules and `docs/handover-esport.md` for status.

## License

Source code: [AGPL-3.0-only](LICENSE) © 2026 HASHBX GLOBAL COMPANY LIMITED. Names, logos and brand assets are not covered — see [TRADEMARKS.md](TRADEMARKS.md).
Secrets are never stored in this repository; report security issues privately to support@aaiixz.com (do not open a public issue).
