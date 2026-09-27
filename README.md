# USPMS / Campus Compass

Full-stack University Smart Parking & Permit Management System.

## Stack

- Frontend: React + Vite
- Backend: Node.js + Express
- Database: PostgreSQL
- Authentication: JWT + bcrypt
- Payments: sandbox/test workflow
- Campus map: UFS Bloemfontein PDF with selectable parking locations P1–P18

## Requirements

- Node.js 20.19+ or 22.12+ and npm (required by Vite 8)
- Docker Desktop with Docker Compose, or a local PostgreSQL 15+ server

## Quick start (Windows PowerShell)

Run these commands from the project root (`uspms_work`):

```powershell
npm install
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
if (-not (Test-Path server/.env)) { Copy-Item server/.env.example server/.env }
docker compose up -d db
docker compose ps
npm run db:setup
npm run server:seed
npm run dev:full
```

Wait for the `db` service to show `healthy` before setting up the schema. The backend reads its settings from `server/.env`; the frontend reads `VITE_API_URL` from the root `.env`. Keep your existing `.env` files and JWT secret when updating the project.

The example backend settings connect to the Compose database on `localhost:5433` (Compose maps this to PostgreSQL's container port 5432). This avoids clashing with a local PostgreSQL service already using port 5432. The frontend is at <http://localhost:8443>, the API at <http://localhost:4000>, and the API health check at <http://localhost:4000/api/health>.

`npm run db:setup` creates the guest-visit, parking-session, and campus-map tables, and seeds the P1–P18 zone directory and supplied capacities without dropping existing records. It also creates sequential visitor reservation slots for P1, P2, P4 and P13: P1-001 through P1-450, P2-001 through P2-650, P4-001 through P4-250 and P13-001 through P13-350. Those labels are reservable in the system, but they do not identify painted/signposted physical spaces until UFS matches the on-site signs to them.

To use PostgreSQL installed on the host instead of Docker, configure `DATABASE_URL` in `server/.env` to point to that server, then run the database setup and seed commands above.

## Demo accounts

All demo accounts use password `password`:

- `student@ufs.ac.za`
- `staff@ufs.ac.za`
- `admin@ufs.ac.za`
- `security@ufs.ac.za`

## Core workflows

1. Student/staff login → zone-independent permit application → admin approval/rejection → QR parking permit.
2. One-time visitor → account-free visit registration → automatic time-based bay-slot assignment → QR pass.
3. Staff login → register a guest visit → share the pass and assigned slot with the visitor.
4. Visitors can later open **Manage or cancel an existing visit** from the sign-in screen and use their visit reference and private pass code to retrieve the visit or cancel its bay reservation. The current browser remembers recent pass credentials; visitors can also keep the reference and code to manage the pass on another device. A no-show slot is released after the visit ends plus 30 minutes; a checked-in visitor remains counted until checkout.
5. Students and staff open **My Parking Session**, select a zone and vehicle covered by an active permit, and check in after parking. They check out when leaving; the server records timestamps and updates that zone’s session count and remaining capacity.
6. Security can record violations, evidence and fines. Fine payment is a labelled sandbox simulation; no money is collected.
7. In-app notifications include permit-expiry reminders 30, 7 and 1 day before expiry. Visitor email delivery still needs an SMTP/email provider and credentials.
8. The campus map shows the 18 locations and current reservation/session status. Google Maps links search the area name; precise turn-by-turn directions need verified GPS coordinates or entrance pins.

### Self-registration

The login screen supports account creation for students and staff. One-time visitors use **Register a one-time campus visit** and do not create an account. The pass is shown for saving or printing. Its reference and private pass code can later retrieve or cancel a reservation; automated email delivery is not configured.

## Occupancy and physical setup

Visitor slots are reserved automatically based on overlapping visit times and are released when a reservation is cancelled, becomes a no-show, or Security checks the guest out. Security check-in/out is the source of actual visitor occupancy. Until the numbered labels have matching signs or a bay layout, the number is a booking identifier and Security must direct the driver.

For student/staff zones, users record their own arrivals and departures in **My Parking Session**. Each user can have one active session; starting another is blocked until the current one is checked out. The system counts active user sessions against each zone’s declared capacity. These counts are app-reported, not independently sensed: a user who forgets to check in or out can make the displayed availability inaccurate. Visitor bays continue to use timed reservations and visitor/security check-in/out.

## Phone and QR camera setup

The frontend uses the same-origin `/api` path and Vite proxies requests to the API, so a phone on the same Wi-Fi can open the laptop's LAN address on port 8443 and sign in. Browsers require a secure HTTPS origin for camera access; local HTTP is suitable for login and manual reference entry, but QR camera scanning on a phone requires HTTPS. Deploy behind a trusted TLS certificate before using the camera workflow on phones.
