# Database: MongoDB

Schemas live in code at `backend/src/models/index.js` (Mongoose). There are no SQL migrations; instead:

```bash
cd backend
npm run migrate   # creates collections and builds every index (safe to repeat; also runs automatically on server start)
npm run seed      # demo data into an empty database
```

See `schema/collections.md` for the collections, relationships and indexes.
Works with a standalone `mongod`, Docker (`docker compose up -d db`) or MongoDB Atlas. Replica sets / transactions are **not** required.
