# USPMS Development Log

| Date | Area | Work completed | Notes |
|---|---|---|---|
| 2026-09-18 | Architecture | Connected React frontend to Express API and PostgreSQL design | 3-tier implementation started |
| 2026-09-18 | Authentication | Replaced hardcoded login accounts with JWT authentication | Demo accounts remain for testing |
| 2026-09-18 | Permit management | Connected permit application and admin approval workflow | Approval generates an active permit |
| 2026-09-18 | Visitor management | Connected visitor registration, reservation and temporary permit workflow | Reservations assign available bays |
| 2026-09-18 | Security | Connected reference/vehicle permit lookup and violation recording | Evidence upload added |
| 2026-09-18 | Fines | Connected fine issuance and sandbox payment workflow | Payment records are persisted |
| 2026-09-18 | Notifications | Connected user notification retrieval and read state | Approval/reservation/fine events create notifications |
| 2026-09-18 | Parking | Connected parking map to database availability | Availability is no longer hardcoded in that view |
| 2026-09-18 | Administration | Replaced static admin permits, zones, bays, violations, monitor, reservations and notifications with API-backed screens | Added user management and parking restriction management |
| 2026-09-18 | Dashboard integration | Connected student/staff and visitor dashboards to live permit, reservation, parking and notification data | Added live visitor navigation destination |
| 2026-09-19 | Registration | Added database-backed self-registration for student, staff and visitor accounts | Passwords are hashed; account creation returns a JWT session |
| 2026-09-19 | Workflow hardening | Added validation for duplicate fine issuance, repeat fine payments, and non-pending permit approval | Reduced inconsistent database states |
| 2026-09-19 | ERD | Added ERD.dbml generated from the PostgreSQL schema | Ready to import into dbdiagram.io |
