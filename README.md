# FoodLoop

**v0.1.0** — early open-source release from [NS Labs](https://nabeel-a.netlify.app).

In-memory HTTP API that matches surplus food from donors (restaurants, homes, events) to nearby NGO receivers. Matches are ranked by haversine distance and expiry urgency. Expired donations are skipped.

> Data lives only in process memory. Restarting the server clears everything. This is a prototype, not a production food-safety system.

## Requirements

- Node.js 18+ (zero npm dependencies — uses `node:http` and `node:test`)

## Quick start

```bash
node server.js
# FoodLoop v0.1.0 listening on http://127.0.0.1:3847
```

Register a donation:

```bash
curl -s -X POST http://127.0.0.1:3847/donations \
  -H 'Content-Type: application/json' \
  -d '{"name":"Rice packets","quantity":"20 boxes","expiresAt":"2099-12-31T18:00:00Z","lat":12.97,"lon":77.59}'
```

Register a receiver:

```bash
curl -s -X POST http://127.0.0.1:3847/receivers \
  -H 'Content-Type: application/json' \
  -d '{"name":"Helping Hands NGO","lat":12.971,"lon":77.591,"capacity":50}'
```

List matches:

```bash
curl -s 'http://127.0.0.1:3847/matches'
```

## API

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/health` | Liveness |
| POST | `/donations` | Add surplus food |
| GET | `/donations` | List donations |
| POST | `/receivers` | Register NGO / receiver |
| GET | `/receivers` | List receivers |
| GET | `/matches?receiverId=` | Ranked matches |

## Tests

```bash
npm test
# or: node --test tests/test_server.js
```

## Roadmap

- Persist donations/receivers to a JSON file or SQLite
- Claim / pickup workflow so two NGOs cannot claim the same lot
- SMS or WhatsApp notify when a nearby match appears
- Simple static map page for volunteers
- Expiry sweep job that archives stale donations

## License

MIT © 2026 Nabeel Mohammad A
