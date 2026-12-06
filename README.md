# Clandle

Daily Roblox clanning guessing game. Three modes, reset at 00:00 UTC:

- **Members**: pick which of two clans has more members (3 rounds).
- **Bases**: guess a base's clan, type and ratio in 5 tries (3 rounds). Yellow clan = same class; arrows point to the real ratio.
- **Vote**: pick the best and worst of 3 bases. Points = % of voters who agree.

## Data

- `data/bases.txt`: `CLASS|CLAN|BASE|RATIO|TYPE`. Only bases with a parseable ratio and type Fairzone/Base/Swords are played.
- `data/groups.json`: clan name -> Roblox group ID (`null` = left out of Members). `npm run find-groups` prints candidate IDs for missing clans.

Member counts are fetched by the server every 6 hours. Votes and counts are stored in `DATA_DIR` (`/state` in Docker).

## Run

```sh
node server.mjs                 # http://localhost:3000
docker compose up -d --build    # binds 127.0.0.1:3000, state in a named volume
```

Point the Cloudflare tunnel at `http://localhost:3000`. The server reads `CF-Connecting-IP` to limit votes per IP.
