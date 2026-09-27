# USPMS Backend

Node.js + Express + PostgreSQL backend for the Campus Compass / USPMS frontend.

## Requirements

- Node.js 20.19+ or 22.12+ (required by Vite 8 in the frontend)
- PostgreSQL 15 or newer

## Configuration

Copy `.env.example` to `server/.env` if it does not exist, then set `DATABASE_URL` and `JWT_SECRET`. Backend scripts load this file relative to the server source, so they work when invoked from the project root or the `server` directory. The Vite frontend reads the root `.env` file.

The default connection string is for the PostgreSQL service in the root Docker Compose file, published on localhost port 5433 to avoid colliding with a local PostgreSQL service on port 5432.

## Database setup

From the project root, run:

```powershell
npm run db:setup
npm run server:seed
```

Schema setup is repeatable and does not drop existing data. It adds the guest visit and campus parking location tables, makes permits independent of a single zone, and seeds the P1–P18 campus map directory.

## Run the API

From the project root:

```powershell
npm run server
```

API: <http://localhost:4000>

Health check: <http://localhost:4000/api/health>

## Demo accounts

All demo accounts use password `password`:

- student@ufs.ac.za
- staff@ufs.ac.za
- admin@ufs.ac.za
- security@ufs.ac.za

One-time visitors register through the frontend without creating an account. They can later retrieve or cancel a bay reservation using the visit reference and private pass code. Staff can also register hosted visits from their Visitors screen.

Students and staff with an active permit use **My Parking Session** in the app to check in to an allowed zone and check out when leaving. Active app-reported sessions update zone occupancy and remaining capacity. No gate hardware or real-time occupancy feed is assumed.

Fine payment is a sandbox simulation only. It does not connect to a payment provider and does not collect money.
