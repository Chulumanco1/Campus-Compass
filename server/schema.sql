CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
    user_id TEXT PRIMARY KEY,
    user_name TEXT NOT NULL,
    user_surname TEXT NOT NULL,
    user_email TEXT NOT NULL UNIQUE,
    phone_number TEXT,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('student','staff','visitor','admin','security')),
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS students (
    user_id TEXT PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
    student_number TEXT NOT NULL UNIQUE,
    faculty_department TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS staff (
    user_id TEXT PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
    staff_number TEXT NOT NULL UNIQUE,
    faculty_department TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS visitors (
    user_id TEXT PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
    visitor_id TEXT NOT NULL UNIQUE,
    registration_status TEXT NOT NULL DEFAULT 'PENDING'
);

CREATE TABLE IF NOT EXISTS administrators (
    user_id TEXT PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
    admin_id TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS campus_security (
    user_id TEXT PRIMARY KEY REFERENCES users(user_id) ON DELETE CASCADE,
    security_id TEXT NOT NULL UNIQUE,
    assigned_campus TEXT,
    employee_number TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS vehicles (
    vehicle_id TEXT PRIMARY KEY DEFAULT ('VEH-' || upper(substr(gen_random_uuid()::text, 1, 8))),
    owner_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    licence_plate TEXT NOT NULL UNIQUE,
    vehicle_make TEXT NOT NULL,
    vehicle_model TEXT NOT NULL,
    vehicle_colour TEXT,
    vehicle_type TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(owner_id, licence_plate)
);

CREATE TABLE IF NOT EXISTS parking_zones (
    zone_id TEXT PRIMARY KEY,
    zone_name TEXT NOT NULL,
    location TEXT NOT NULL,
    zone_type TEXT NOT NULL,
    capacity INTEGER NOT NULL CHECK (capacity >= 0),
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    occupancy_tracking_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    occupancy_tracking_started_at TIMESTAMPTZ
);

ALTER TABLE parking_zones ADD COLUMN IF NOT EXISTS occupancy_tracking_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE parking_zones ADD COLUMN IF NOT EXISTS occupancy_tracking_started_at TIMESTAMPTZ;

-- Parking areas from the official Bloemfontein campus map. These are map
-- locations; bay counts and availability remain separate operational data.
CREATE TABLE IF NOT EXISTS campus_parking_locations (
    location_id TEXT PRIMARY KEY,
    map_number INTEGER NOT NULL UNIQUE,
    location_name TEXT NOT NULL,
    map_x NUMERIC(6,3) NOT NULL CHECK (map_x BETWEEN 0 AND 100),
    map_y NUMERIC(6,3) NOT NULL CHECK (map_y BETWEEN 0 AND 100),
    access_note TEXT,
    access_level TEXT NOT NULL DEFAULT 'GENERAL',
    status TEXT NOT NULL DEFAULT 'ACTIVE'
);

-- Account-free visit passes. The opaque pass_token is the value encoded in
-- the QR and is checked against this row by Campus Security.
CREATE TABLE IF NOT EXISTS guest_visits (
    guest_visit_id TEXT PRIMARY KEY,
    reference_number TEXT NOT NULL UNIQUE,
    pass_token TEXT NOT NULL UNIQUE,
    host_user_id TEXT REFERENCES users(user_id) ON DELETE SET NULL,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL,
    contact_number TEXT NOT NULL,
    visit_date DATE NOT NULL,
    arrival_time TIME NOT NULL,
    departure_time TIME NOT NULL,
    vehicle_registration TEXT NOT NULL,
    purpose_of_visit TEXT NOT NULL,
    parking_location_id TEXT REFERENCES campus_parking_locations(location_id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'APPROVED',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (departure_time > arrival_time)
);

CREATE TABLE IF NOT EXISTS parking_bays (
    bay_id TEXT PRIMARY KEY,
    bay_number TEXT NOT NULL,
    zone_id TEXT NOT NULL REFERENCES parking_zones(zone_id) ON DELETE CASCADE,
    campus_location_id TEXT REFERENCES campus_parking_locations(location_id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'AVAILABLE',
    location TEXT,
    bay_type TEXT,
    slot_source TEXT NOT NULL DEFAULT 'PHYSICAL' CHECK (slot_source IN ('PHYSICAL','SYSTEM')),
    physical_location_confirmed BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE(zone_id, bay_number)
);

ALTER TABLE parking_bays ADD COLUMN IF NOT EXISTS slot_source TEXT NOT NULL DEFAULT 'PHYSICAL';
ALTER TABLE parking_bays ADD COLUMN IF NOT EXISTS physical_location_confirmed BOOLEAN NOT NULL DEFAULT TRUE;

-- Time-based bookings for account-free guest passes. A slot is assigned
-- automatically at registration from the selected visitor area's capacity.
CREATE TABLE IF NOT EXISTS guest_parking_reservations (
    reservation_id TEXT PRIMARY KEY,
    guest_visit_id TEXT NOT NULL REFERENCES guest_visits(guest_visit_id) ON DELETE CASCADE,
    bay_id TEXT NOT NULL REFERENCES parking_bays(bay_id) ON DELETE RESTRICT,
    arrival_at TIMESTAMPTZ NOT NULL,
    departure_at TIMESTAMPTZ NOT NULL,
    status TEXT NOT NULL DEFAULT 'CONFIRMED',
    checked_in_at TIMESTAMPTZ,
    checked_in_by TEXT REFERENCES users(user_id) ON DELETE SET NULL,
    checked_out_at TIMESTAMPTZ,
    checked_out_by TEXT REFERENCES users(user_id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (departure_at > arrival_at)
);

ALTER TABLE guest_parking_reservations DROP CONSTRAINT IF EXISTS guest_parking_reservations_guest_visit_id_key;
ALTER TABLE guest_parking_reservations ADD COLUMN IF NOT EXISTS checked_in_at TIMESTAMPTZ;
ALTER TABLE guest_parking_reservations ADD COLUMN IF NOT EXISTS checked_in_by TEXT REFERENCES users(user_id) ON DELETE SET NULL;
ALTER TABLE guest_parking_reservations ADD COLUMN IF NOT EXISTS checked_out_at TIMESTAMPTZ;
ALTER TABLE guest_parking_reservations ADD COLUMN IF NOT EXISTS checked_out_by TEXT REFERENCES users(user_id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS parking_restrictions (
    restriction_id TEXT PRIMARY KEY,
    zone_id TEXT REFERENCES parking_zones(zone_id) ON DELETE CASCADE,
    campus_location_id TEXT REFERENCES campus_parking_locations(location_id) ON DELETE CASCADE,
    restriction_type TEXT NOT NULL,
    description TEXT,
    start_time TIME,
    end_time TIME,
    access_level TEXT,
    required_permit_type TEXT,
    status TEXT NOT NULL DEFAULT 'ACTIVE'
);

ALTER TABLE parking_restrictions ALTER COLUMN start_time TYPE TIME USING start_time::time;
ALTER TABLE parking_restrictions ALTER COLUMN end_time TYPE TIME USING end_time::time;

CREATE TABLE IF NOT EXISTS permit_types (
    permit_type_id TEXT PRIMARY KEY,
    type_name TEXT NOT NULL UNIQUE,
    description TEXT,
    priority INTEGER NOT NULL DEFAULT 0,
    access_level TEXT
);

CREATE TABLE IF NOT EXISTS permit_applications (
    application_id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    vehicle_id TEXT NOT NULL REFERENCES vehicles(vehicle_id) ON DELETE RESTRICT,
    permit_type_id TEXT NOT NULL REFERENCES permit_types(permit_type_id) ON DELETE RESTRICT,
    zone_id TEXT REFERENCES parking_zones(zone_id) ON DELETE SET NULL,
    application_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    submission_date TIMESTAMPTZ,
    status TEXT NOT NULL DEFAULT 'PENDING',
    decision_date TIMESTAMPTZ,
    rejection_reason TEXT,
    appeal_status TEXT
);

CREATE TABLE IF NOT EXISTS permit_appeals (
    appeal_id TEXT PRIMARY KEY,
    application_id TEXT NOT NULL UNIQUE REFERENCES permit_applications(application_id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    appeal_reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED')),
    submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    decision_at TIMESTAMPTZ,
    reviewed_by TEXT REFERENCES users(user_id) ON DELETE SET NULL,
    decision_note TEXT
);

CREATE TABLE IF NOT EXISTS supporting_documents (
    document_id TEXT PRIMARY KEY,
    application_id TEXT NOT NULL REFERENCES permit_applications(application_id) ON DELETE CASCADE,
    file_name TEXT NOT NULL,
    document_type TEXT NOT NULL,
    upload_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    file_path TEXT
);

CREATE TABLE IF NOT EXISTS parking_permits (
    permit_id TEXT PRIMARY KEY,
    permit_number TEXT NOT NULL UNIQUE,
    application_id TEXT UNIQUE REFERENCES permit_applications(application_id) ON DELETE SET NULL,
    user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    vehicle_id TEXT NOT NULL REFERENCES vehicles(vehicle_id) ON DELETE RESTRICT,
    permit_type_id TEXT NOT NULL REFERENCES permit_types(permit_type_id) ON DELETE RESTRICT,
    zone_id TEXT REFERENCES parking_zones(zone_id) ON DELETE SET NULL,
    issue_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    start_date TIMESTAMPTZ NOT NULL,
    expiry_date TIMESTAMPTZ NOT NULL,
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    qr_code TEXT NOT NULL UNIQUE
);

-- Students/staff can record their own arrival and departure in-app; Security
-- may also record a session. Counts are app-reported, not sensor-detected.
CREATE TABLE IF NOT EXISTS parking_sessions (
    session_id TEXT PRIMARY KEY,
    permit_id TEXT REFERENCES parking_permits(permit_id) ON DELETE SET NULL,
    permit_reference TEXT NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    vehicle_id TEXT NOT NULL REFERENCES vehicles(vehicle_id) ON DELETE RESTRICT,
    zone_id TEXT NOT NULL REFERENCES parking_zones(zone_id) ON DELETE RESTRICT,
    campus_location_id TEXT NOT NULL REFERENCES campus_parking_locations(location_id) ON DELETE RESTRICT,
    licence_plate TEXT NOT NULL,
    entry_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    entry_officer TEXT REFERENCES users(user_id) ON DELETE SET NULL,
    exit_at TIMESTAMPTZ,
    exit_officer TEXT REFERENCES users(user_id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','COMPLETED'))
);

CREATE INDEX IF NOT EXISTS idx_parking_sessions_zone_active ON parking_sessions(zone_id,status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_parking_sessions_vehicle_active ON parking_sessions(vehicle_id) WHERE status='ACTIVE';

CREATE TABLE IF NOT EXISTS visitor_registrations (
    registration_id TEXT PRIMARY KEY,
    visitor_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    full_name TEXT NOT NULL,
    id_number TEXT,
    contact_number TEXT,
    visit_date TIMESTAMPTZ NOT NULL,
    vehicle_registration TEXT NOT NULL,
    vehicle_id TEXT REFERENCES vehicles(vehicle_id) ON DELETE SET NULL,
    purpose_of_visit TEXT,
    status TEXT NOT NULL DEFAULT 'PENDING'
);

CREATE TABLE IF NOT EXISTS visitor_reservations (
    reservation_id TEXT PRIMARY KEY,
    registration_id TEXT NOT NULL REFERENCES visitor_registrations(registration_id) ON DELETE CASCADE,
    visitor_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    vehicle_id TEXT NOT NULL REFERENCES vehicles(vehicle_id) ON DELETE RESTRICT,
    bay_id TEXT NOT NULL REFERENCES parking_bays(bay_id) ON DELETE RESTRICT,
    reference_number TEXT NOT NULL UNIQUE,
    reservation_date TIMESTAMPTZ NOT NULL,
    arrival_time TIMESTAMPTZ NOT NULL,
    departure_time TIMESTAMPTZ NOT NULL,
    status TEXT NOT NULL DEFAULT 'CONFIRMED'
);

CREATE TABLE IF NOT EXISTS temporary_permits (
    temporary_permit_id TEXT PRIMARY KEY,
    reservation_id TEXT NOT NULL UNIQUE REFERENCES visitor_reservations(reservation_id) ON DELETE CASCADE,
    reference_number TEXT NOT NULL UNIQUE,
    issue_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    valid_from TIMESTAMPTZ NOT NULL,
    valid_until TIMESTAMPTZ NOT NULL,
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    qr_code TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS parking_violations (
    violation_id TEXT PRIMARY KEY,
    vehicle_id TEXT NOT NULL REFERENCES vehicles(vehicle_id) ON DELETE RESTRICT,
    permit_id TEXT REFERENCES parking_permits(permit_id) ON DELETE SET NULL,
    bay_id TEXT REFERENCES parking_bays(bay_id) ON DELETE SET NULL,
    recorded_by TEXT NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
    violation_type TEXT NOT NULL,
    date_time TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    location TEXT,
    description TEXT,
    status TEXT NOT NULL DEFAULT 'RECORDED'
);

CREATE TABLE IF NOT EXISTS evidence (
    evidence_id TEXT PRIMARY KEY,
    violation_id TEXT NOT NULL REFERENCES parking_violations(violation_id) ON DELETE CASCADE,
    evidence_type TEXT NOT NULL,
    file_path TEXT,
    description TEXT,
    captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS fines (
    fine_id TEXT PRIMARY KEY,
    fine_reference TEXT NOT NULL UNIQUE,
    violation_id TEXT NOT NULL UNIQUE REFERENCES parking_violations(violation_id) ON DELETE CASCADE,
    user_id TEXT REFERENCES users(user_id) ON DELETE SET NULL,
    fine_type TEXT NOT NULL,
    amount NUMERIC(10,2) NOT NULL CHECK (amount >= 0),
    issue_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    due_date DATE NOT NULL,
    status TEXT NOT NULL DEFAULT 'UNPAID'
);

CREATE TABLE IF NOT EXISTS payments (
    payment_id TEXT PRIMARY KEY,
    fine_id TEXT NOT NULL REFERENCES fines(fine_id) ON DELETE CASCADE,
    amount NUMERIC(10,2) NOT NULL CHECK (amount >= 0),
    payment_date TIMESTAMPTZ,
    payment_method TEXT,
    payment_reference TEXT UNIQUE,
    status TEXT NOT NULL DEFAULT 'PENDING'
);

CREATE TABLE IF NOT EXISTS notifications (
    notification_id TEXT PRIMARY KEY,
    recipient_id TEXT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
    delivery_method TEXT NOT NULL DEFAULT 'IN_APP',
    notification_title TEXT NOT NULL,
    message TEXT NOT NULL,
    notification_type TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sent_at TIMESTAMPTZ,
    status TEXT NOT NULL DEFAULT 'SENT',
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    dedupe_key TEXT UNIQUE
);

ALTER TABLE notifications ADD COLUMN IF NOT EXISTS dedupe_key TEXT UNIQUE;

CREATE TABLE IF NOT EXISTS system_configuration (
    configuration_id TEXT PRIMARY KEY,
    setting_name TEXT NOT NULL UNIQUE,
    setting_value TEXT NOT NULL,
    last_updated TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_by TEXT REFERENCES users(user_id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS activity_logs (
    log_id TEXT PRIMARY KEY,
    user_id TEXT REFERENCES users(user_id) ON DELETE SET NULL,
    action TEXT NOT NULL,
    timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    description TEXT
);

CREATE INDEX IF NOT EXISTS idx_vehicles_owner ON vehicles(owner_id);
CREATE INDEX IF NOT EXISTS idx_applications_user ON permit_applications(user_id);
CREATE INDEX IF NOT EXISTS idx_applications_status ON permit_applications(status);
CREATE INDEX IF NOT EXISTS idx_permit_appeals_user ON permit_appeals(user_id,submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_permit_appeals_status ON permit_appeals(status,submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_permits_user ON parking_permits(user_id);
CREATE INDEX IF NOT EXISTS idx_reservations_visitor ON visitor_reservations(visitor_id);
CREATE INDEX IF NOT EXISTS idx_violations_vehicle ON parking_violations(vehicle_id);
CREATE INDEX IF NOT EXISTS idx_fines_user ON fines(user_id);
CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON notifications(recipient_id);
CREATE INDEX IF NOT EXISTS idx_guest_visits_host_date ON guest_visits(host_user_id, visit_date);
CREATE INDEX IF NOT EXISTS idx_guest_visits_pass ON guest_visits(pass_token);
DROP INDEX IF EXISTS idx_guest_reservations_bay_time;
CREATE INDEX idx_guest_reservations_bay_time ON guest_parking_reservations(bay_id,arrival_at,departure_at) WHERE status IN ('CONFIRMED','CHECKED_IN','OVERDUE');
CREATE UNIQUE INDEX IF NOT EXISTS idx_guest_res_active_visit ON guest_parking_reservations(guest_visit_id) WHERE status IN ('CONFIRMED','CHECKED_IN','OVERDUE');

ALTER TABLE parking_permits ALTER COLUMN zone_id DROP NOT NULL;
ALTER TABLE parking_restrictions ALTER COLUMN zone_id DROP NOT NULL;
ALTER TABLE parking_restrictions ADD COLUMN IF NOT EXISTS campus_location_id TEXT REFERENCES campus_parking_locations(location_id) ON DELETE CASCADE;
ALTER TABLE parking_bays ADD COLUMN IF NOT EXISTS campus_location_id TEXT REFERENCES campus_parking_locations(location_id) ON DELETE SET NULL;
ALTER TABLE campus_parking_locations ADD COLUMN IF NOT EXISTS access_level TEXT NOT NULL DEFAULT 'GENERAL';
ALTER TABLE campus_parking_locations ADD COLUMN IF NOT EXISTS required_permit_type TEXT;
ALTER TABLE parking_zones ADD COLUMN IF NOT EXISTS campus_location_id TEXT REFERENCES campus_parking_locations(location_id) ON DELETE RESTRICT;
ALTER TABLE parking_zones ADD COLUMN IF NOT EXISTS required_permit_type TEXT;
CREATE INDEX IF NOT EXISTS idx_restrictions_location ON parking_restrictions(campus_location_id);
CREATE INDEX IF NOT EXISTS idx_bays_campus_location ON parking_bays(campus_location_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_parking_zones_campus_location ON parking_zones(campus_location_id) WHERE campus_location_id IS NOT NULL;

INSERT INTO campus_parking_locations(location_id,map_number,location_name,map_x,map_y,access_note,access_level,required_permit_type)
VALUES
 ('P01',1,'Central Campus',75.3,27.1,'Visitors and unreserved parking','VISITOR',NULL),
 ('P02',2,'Callie Human Centre',90.9,70.6,'Visitors and event parking','VISITOR',NULL),
 ('P03',3,'Main Building',82.1,56.1,'General staff parking; active staff permit required','STAFF','PT-STAFF'),
 ('P04',4,'Odeion',95.2,40.6,'Visitors and theatre parking','VISITOR',NULL),
 ('P05',5,'Thakaneng Bridge',68.8,37.5,'Education staff parking; active staff permit required','STAFF','PT-STAFF'),
 ('P06',6,'Thakaneng Bridge',65.2,45.1,'Student overflow parking; active student permit required','STUDENT','PT-STUDENT'),
 ('P07',7,'Library',62.2,52.0,'Library staff parking; active staff permit required','STAFF','PT-STAFF'),
 ('P08',8,'Library / Panel',50.7,55.1,'Library and affiliate staff parking; active staff permit required','STAFF','PT-STAFF'),
 ('P09',9,'Francois Retief Building',59.9,60.2,'Health Sciences staff parking; active staff permit required','STAFF','PT-STAFF'),
 ('P10',10,'George du Toit Building',64.0,82.1,'Administration staff parking; active staff permit required','STAFF','PT-STAFF'),
 ('P11',11,'Scaena Theatre',90.8,58.3,'Day and residence student parking; active student permit required','STUDENT','PT-STUDENT'),
 ('P12',12,'Sports Centre',84.6,63.1,'Day and residence student parking; active student permit required','STUDENT','PT-STUDENT'),
 ('P13',13,'Centenary Complex',55.0,35.8,'Visitors and conference parking','VISITOR',NULL),
 ('P14',14,'Stef Coetzee Building',81.5,62.4,'Reserved staff parking; active staff permit required','STAFF','PT-STAFF'),
 ('P15',15,'Stabilis',69.1,57.0,'Reserved staff parking; active staff permit required','STAFF','PT-STAFF'),
 ('P16',16,'Flippie Groenewoud Building',67.0,60.1,'Reserved staff parking; active staff permit required','STAFF','PT-STAFF'),
 ('P17',17,'Dekaan Street',73.1,44.4,'Executive staff only; approved executive permit required','EXECUTIVE','PT-EXECUTIVE'),
 ('P18',18,'Main Building (Reserved)',62.7,64.7,'Executive staff only; approved executive permit required','EXECUTIVE','PT-EXECUTIVE')
ON CONFLICT(location_id) DO UPDATE SET map_number=EXCLUDED.map_number, location_name=EXCLUDED.location_name,
  map_x=EXCLUDED.map_x, map_y=EXCLUDED.map_y, access_note=EXCLUDED.access_note, access_level=EXCLUDED.access_level,
  required_permit_type=EXCLUDED.required_permit_type;

INSERT INTO permit_types(permit_type_id,type_name,description,priority,access_level)
VALUES ('PT-EXECUTIVE','Executive Staff Permit','Restricted access to executive staff parking areas P17 and P18',30,'STAFF')
ON CONFLICT(permit_type_id) DO UPDATE SET type_name=EXCLUDED.type_name,description=EXCLUDED.description,priority=EXCLUDED.priority,access_level=EXCLUDED.access_level;

INSERT INTO parking_zones(zone_id,zone_name,location,zone_type,capacity,status,campus_location_id,required_permit_type)
VALUES
 ('P01','P1 · Visitors & Unreserved','Central Campus','VISITOR',450,'ACTIVE','P01',NULL),
 ('P02','P2 · Visitors & Events','Callie Human Centre','VISITOR',650,'ACTIVE','P02',NULL),
 ('P03','P3 · General Staff','Main Building','STAFF',350,'ACTIVE','P03','PT-STAFF'),
 ('P04','P4 · Visitors & Theatre','Odeion','VISITOR',250,'ACTIVE','P04',NULL),
 ('P05','P5 · Education Staff','Thakaneng Bridge','STAFF',180,'ACTIVE','P05','PT-STAFF'),
 ('P06','P6 · Student Overflow','Thakaneng Bridge','STUDENT',220,'ACTIVE','P06','PT-STUDENT'),
 ('P07','P7 · Library Staff','Library','STAFF',250,'ACTIVE','P07','PT-STAFF'),
 ('P08','P8 · Library & Affiliate Staff','Library / Panel','STAFF',180,'ACTIVE','P08','PT-STAFF'),
 ('P09','P9 · Health Sciences Staff','Francois Retief Building','STAFF',250,'ACTIVE','P09','PT-STAFF'),
 ('P10','P10 · Administration Staff','George du Toit Building','STAFF',200,'ACTIVE','P10','PT-STAFF'),
 ('P11','P11 · Day & Residence Students','Scaena Theatre','STUDENT',1200,'ACTIVE','P11','PT-STUDENT'),
 ('P12','P12 · Day & Residence Students','Sports Centre','STUDENT',2050,'ACTIVE','P12','PT-STUDENT'),
 ('P13','P13 · Visitors & Conferences','Centenary Complex','VISITOR',350,'ACTIVE','P13',NULL),
 ('P14','P14 · Reserved Staff','Stef Coetzee Building','STAFF',60,'ACTIVE','P14','PT-STAFF'),
 ('P15','P15 · Reserved Staff','Stabilis','STAFF',45,'ACTIVE','P15','PT-STAFF'),
 ('P16','P16 · Reserved Staff','Flippie Groenewoud Building','STAFF',55,'ACTIVE','P16','PT-STAFF'),
 ('P17','P17 · Executive Staff','Dekaan Street','EXECUTIVE',30,'ACTIVE','P17','PT-EXECUTIVE'),
 ('P18','P18 · Executive Staff','Main Building (Reserved)','EXECUTIVE',30,'ACTIVE','P18','PT-EXECUTIVE')
ON CONFLICT(zone_id) DO UPDATE SET zone_name=EXCLUDED.zone_name,location=EXCLUDED.location,zone_type=EXCLUDED.zone_type,
  capacity=EXCLUDED.capacity,status=EXCLUDED.status,campus_location_id=EXCLUDED.campus_location_id,required_permit_type=EXCLUDED.required_permit_type;

-- Visitor reservation slots use sequential system labels up to the declared
-- zone capacity. They are reservable inventory, not verified physical signage.
INSERT INTO parking_bays(bay_id,bay_number,zone_id,campus_location_id,status,location,bay_type,slot_source,physical_location_confirmed)
SELECT 'BAY-'||l.location_id||'-'||LPAD(slot.slot_number::text,3,'0'),
       'P'||l.map_number||'-'||LPAD(slot.slot_number::text,3,'0'),
       z.zone_id,l.location_id,'AVAILABLE',
       'Sequential visitor reservation slot; physical position requires on-site marking',
       'VISITOR RESERVATION SLOT','SYSTEM',FALSE
FROM campus_parking_locations l
JOIN parking_zones z ON z.campus_location_id=l.location_id AND z.status='ACTIVE'
CROSS JOIN LATERAL generate_series(1,z.capacity) AS slot(slot_number)
WHERE l.access_level='VISITOR'
ON CONFLICT(zone_id,bay_number) DO NOTHING;

INSERT INTO parking_restrictions(restriction_id,zone_id,campus_location_id,restriction_type,description,access_level,required_permit_type,status)
SELECT 'MAP-RULE-'||l.location_id,z.zone_id,l.location_id,'ACCESS',l.access_note,
  CASE WHEN l.access_level='EXECUTIVE' THEN 'STAFF' ELSE l.access_level END,z.required_permit_type,'ACTIVE'
FROM campus_parking_locations l JOIN parking_zones z ON z.campus_location_id=l.location_id
ON CONFLICT(restriction_id) DO NOTHING;
