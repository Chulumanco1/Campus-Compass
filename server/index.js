import "./config.js";
import express from "express";
import cors from "cors";
import pg from "pg";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import crypto from "node:crypto";
import fs from "node:fs";
import multer from "multer";

const { Pool } = pg;
const app = express();
const PORT = Number(process.env.PORT || 4000);
const JWT_SECRET = process.env.JWT_SECRET || "dev-secret-change-me";
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
fs.mkdirSync("server/uploads", { recursive: true });
const upload = multer({ dest: "server/uploads/" });

app.use(cors({ origin: process.env.CLIENT_ORIGIN ? process.env.CLIENT_ORIGIN.split(",").map(v => v.trim()) : true }));
app.use(express.json({ limit: "10mb" }));
app.use("/uploads", express.static("server/uploads"));

const id = prefix => `${prefix}-${crypto.randomUUID().slice(0,8).toUpperCase()}`;
const qr = prefix => `${prefix}:${crypto.randomUUID()}`;

function signUser(user) {
  return jwt.sign({ userId: user.user_id, role: user.role }, JWT_SECRET, { expiresIn: "12h" });
}

function auth(req,res,next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return res.status(401).json({ message: "Authentication required." });
  try { req.auth = jwt.verify(token, JWT_SECRET); next(); }
  catch { return res.status(401).json({ message: "Session expired or invalid." }); }
}

function allow(...roles) {
  return (req,res,next) => roles.includes(req.auth.role) ? next() : res.status(403).json({ message: "You do not have permission for this action." });
}

async function logActivity(userId, action, description) {
  await pool.query(`INSERT INTO activity_logs(log_id,user_id,action,description) VALUES($1,$2,$3,$4)`, [id("LOG"), userId, action, description]);
}

async function refreshGuestReservationStates(db = pool) {
  await db.query(`UPDATE guest_parking_reservations SET status='OVERDUE'
    WHERE status='CHECKED_IN' AND departure_at<=NOW()`);
  await db.query(`UPDATE guest_parking_reservations SET status='NO_SHOW'
    WHERE status='CONFIRMED' AND departure_at + INTERVAL '30 minutes'<=NOW()`);
}

async function createPermitExpiryReminders(db = pool) {
  for (const days of [30,7,1]) {
    await db.query(`INSERT INTO notifications(notification_id,recipient_id,notification_title,message,notification_type,status,dedupe_key)
      SELECT 'NOTIF-'||upper(substr(gen_random_uuid()::text,1,8)),p.user_id,
        'Parking permit expires in ${days} day${days===1?"":"s"}',
        'Your parking permit '||p.permit_number||' expires on '||to_char(p.expiry_date AT TIME ZONE 'Africa/Johannesburg','DD Mon YYYY')||'. Apply for renewal before it expires.',
        'PERMIT_EXPIRY','SENT','permit-expiry:'||p.permit_id||':${days}:'||to_char(p.expiry_date AT TIME ZONE 'Africa/Johannesburg','YYYY-MM-DD')
      FROM parking_permits p WHERE p.status='ACTIVE'
        AND (p.expiry_date AT TIME ZONE 'Africa/Johannesburg')::date=((NOW() AT TIME ZONE 'Africa/Johannesburg')::date+$1::int)
      ON CONFLICT(dedupe_key) DO NOTHING`,[days]);
  }
}

function guestVisitTimestamp(date, time) {
  const day = typeof date === "string" ? date.slice(0, 10) : date.toISOString().slice(0, 10);
  return new Date(`${day}T${String(time).slice(0, 5)}:00+02:00`);
}

app.get("/api/health", async (_req,res) => {
  try { await pool.query("SELECT 1"); res.json({ ok:true, service:"USPMS API", database:"connected" }); }
  catch { res.status(503).json({ ok:false, service:"USPMS API", database:"unavailable" }); }
});

app.post("/api/auth/login", async (req,res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ message: "Email and password are required." });
  const result = await pool.query(`SELECT * FROM users WHERE lower(user_email)=lower($1) AND status='ACTIVE'`, [email]);
  const user = result.rows[0];
  if (!user || !(await bcrypt.compare(password, user.password_hash))) return res.status(401).json({ message: "Incorrect email or password." });
  if (user.role === "visitor") return res.status(403).json({ message:"Visitors do not need accounts. Register a one-time campus visit from the sign-in screen." });
  const token = signUser(user);
  await logActivity(user.user_id, "LOGIN", "User signed in");
  res.json({ token, user:{ id:user.user_id, name:`${user.user_name} ${user.user_surname}`, role:user.role, email:user.user_email } });
});

app.post("/api/auth/register", async (req,res) => {
  const { firstName, lastName, email, phone, password, role="student", studentNumber, staffNumber, department, visitorId } = req.body || {};
  const allowedRoles = ["student","staff"];
  const normalizedEmail = String(email || "").trim().toLowerCase();
  if (!firstName || !lastName || !normalizedEmail || !password) return res.status(400).json({ message:"First name, surname, email and password are required." });
  if (!/^\S+@\S+\.\S+$/.test(normalizedEmail)) return res.status(400).json({ message:"Enter a valid email address." });
  if (!allowedRoles.includes(role)) return res.status(400).json({ message:"Only student and staff accounts can be created here. One-time visitors can register a visit without an account." });
  if (String(password).length < 8) return res.status(400).json({ message:"Password must be at least 8 characters." });
  if (role === "student" && !String(studentNumber || "").trim()) return res.status(400).json({ message:"Student number is required for student accounts." });
  if (role === "staff" && !String(staffNumber || "").trim()) return res.status(400).json({ message:"Staff number is required for staff accounts." });

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const exists = await client.query(`SELECT user_id FROM users WHERE lower(user_email)=lower($1)`, [normalizedEmail]);
    if (exists.rowCount) { await client.query("ROLLBACK"); return res.status(409).json({ message:"An account with that email already exists." }); }

    const userId = id(role === "student" ? "STU" : role === "staff" ? "STA" : "VIS");
    const passwordHash = await bcrypt.hash(String(password), 10);
    await client.query(`INSERT INTO users(user_id,user_name,user_surname,user_email,phone_number,password_hash,role,status) VALUES($1,$2,$3,$4,$5,$6,$7,'ACTIVE')`, [userId,String(firstName).trim(),String(lastName).trim(),normalizedEmail,String(phone || "").trim() || null,passwordHash,role]);

    if (role === "student") {
      await client.query(`INSERT INTO students(user_id,student_number,faculty_department) VALUES($1,$2,$3)`, [userId,String(studentNumber).trim(),String(department || "General").trim() || "General"]);
    } else if (role === "staff") {
      await client.query(`INSERT INTO staff(user_id,staff_number,faculty_department) VALUES($1,$2,$3)`, [userId,String(staffNumber).trim(),String(department || "General").trim() || "General"]);
    } else {
      const newVisitorId = String(visitorId || "").trim() || id("VIS");
      await client.query(`INSERT INTO visitors(user_id,visitor_id,registration_status) VALUES($1,$2,'APPROVED')`, [userId,newVisitorId]);
    }

    await client.query(`INSERT INTO activity_logs(log_id,user_id,action,description) VALUES($1,$2,'REGISTER_USER','Created a new account')`, [id("LOG"),userId]);
    await client.query(`INSERT INTO notifications(notification_id,recipient_id,notification_title,message,notification_type,status) VALUES($1,$2,'Welcome to Campus Compass',$3,'ACCOUNT','SENT')`, [id("NOTIF"),userId,`Your ${role} account has been created successfully.`]);
    await client.query("COMMIT");

    const user = { user_id:userId, user_name:String(firstName).trim(), user_surname:String(lastName).trim(), user_email:normalizedEmail, role };
    const token = signUser(user);
    res.status(201).json({ token, user:{ id:userId, name:`${user.user_name} ${user.user_surname}`, role, email:normalizedEmail, status:"ACTIVE" } });
  } catch (e) {
    await client.query("ROLLBACK");
    console.error(e);
    if (e?.code === "23505") return res.status(409).json({ message:"The supplied account identifier is already in use." });
    res.status(500).json({ message:"Could not create account." });
  } finally { client.release(); }
});

app.get("/api/auth/me", auth, async (req,res) => {
  const result = await pool.query(`SELECT user_id,user_name,user_surname,user_email,role,status FROM users WHERE user_id=$1`, [req.auth.userId]);
  if (!result.rowCount) return res.status(404).json({ message:"User not found." });
  const u = result.rows[0];
  if (u.role === "visitor") return res.status(403).json({ message:"Visitor accounts are no longer used. Register a one-time visit without an account." });
  res.json({ user:{ id:u.user_id, name:`${u.user_name} ${u.user_surname}`, role:u.role, email:u.user_email, status:u.status } });
});

app.get("/api/vehicles", auth, async (req,res) => {
  const ownerId = req.auth.role === "admin" ? (req.query.ownerId || null) : req.auth.userId;
  const result = ownerId ? await pool.query(`SELECT * FROM vehicles WHERE owner_id=$1 ORDER BY created_at DESC`, [ownerId]) : await pool.query(`SELECT * FROM vehicles ORDER BY created_at DESC`);
  res.json(result.rows);
});

app.post("/api/vehicles", auth, async (req,res) => {
  const { licencePlate, vehicleMake, vehicleModel, vehicleColour, vehicleType } = req.body || {};
  if (!licencePlate || !vehicleMake || !vehicleModel) return res.status(400).json({ message:"Licence plate, make and model are required." });
  const existing = await pool.query(`SELECT vehicle_id FROM vehicles WHERE owner_id=$1 AND upper(licence_plate)=upper($2)`, [req.auth.userId, licencePlate]);
  if (existing.rowCount) return res.json({ vehicleId: existing.rows[0].vehicle_id });
  const result = await pool.query(`INSERT INTO vehicles(vehicle_id,owner_id,licence_plate,vehicle_make,vehicle_model,vehicle_colour,vehicle_type) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`, [id("VEH"),req.auth.userId,licencePlate.toUpperCase(),vehicleMake,vehicleModel,vehicleColour||null,vehicleType||"Sedan"]);
  await logActivity(req.auth.userId,"CREATE_VEHICLE",`Registered ${licencePlate.toUpperCase()}`);
  res.status(201).json(result.rows[0]);
});

app.get("/api/parking/zones", auth, async (_req,res) => {
  const result = await pool.query(`
    SELECT z.*,l.access_note,l.access_level,
      COUNT(b.bay_id) FILTER (WHERE b.slot_source='PHYSICAL')::int AS total_bays,
      COUNT(b.bay_id) FILTER (WHERE b.slot_source='SYSTEM')::int AS system_slots,
      COUNT(b.bay_id) FILTER (WHERE b.slot_source='PHYSICAL' AND b.status='AVAILABLE')::int AS available_bays,
      COUNT(b.bay_id) FILTER (WHERE b.slot_source='PHYSICAL' AND b.status='OCCUPIED')::int AS occupied_bays,
      COUNT(b.bay_id) FILTER (WHERE b.slot_source='PHYSICAL' AND b.status='RESERVED')::int AS reserved_bays,
      COUNT(b.bay_id) FILTER (WHERE b.slot_source='SYSTEM' AND b.status='AVAILABLE'
        AND NOT EXISTS(SELECT 1 FROM guest_parking_reservations r WHERE r.bay_id=b.bay_id AND (r.status IN ('CHECKED_IN','OVERDUE') OR (r.status='CONFIRMED' AND NOW() BETWEEN r.arrival_at AND r.departure_at))))::int AS reservation_slots_available,
      COUNT(b.bay_id) FILTER (WHERE b.slot_source='SYSTEM' AND EXISTS(SELECT 1 FROM guest_parking_reservations r WHERE r.bay_id=b.bay_id AND r.status='CONFIRMED' AND NOW() BETWEEN r.arrival_at AND r.departure_at))::int AS reservation_slots_reserved,
      COUNT(b.bay_id) FILTER (WHERE b.slot_source='SYSTEM' AND EXISTS(SELECT 1 FROM guest_parking_reservations r WHERE r.bay_id=b.bay_id AND r.status IN ('CHECKED_IN','OVERDUE')))::int AS reservation_slots_occupied,
      (SELECT COUNT(*)::int FROM parking_sessions s WHERE s.zone_id=z.zone_id AND s.status='ACTIVE') AS member_sessions_active
    FROM parking_zones z JOIN campus_parking_locations l ON l.location_id=z.campus_location_id LEFT JOIN parking_bays b ON b.zone_id=z.zone_id
    WHERE z.campus_location_id IS NOT NULL
    GROUP BY z.zone_id,l.location_id ORDER BY l.map_number
  `);
  res.json(result.rows);
});

app.get("/api/campus/parking-locations", async (_req,res) => {
  const result = await pool.query(`
    SELECT l.location_id,l.map_number,l.location_name,l.map_x,l.map_y,l.access_note,l.access_level,l.required_permit_type,l.status,
      z.zone_id,z.zone_name,z.zone_type,z.capacity,
      inventory.tracked_bays,inventory.occupied,inventory.reserved,inventory.closed,inventory.available,inventory.member_sessions_active,
      inventory.system_slots,inventory.reservation_slots_available,inventory.reservation_slots_reserved,inventory.reservation_slots_occupied,
      (inventory.tracked_bays >= z.capacity) AS physical_inventory_complete,
      (inventory.system_slots >= z.capacity) AS reservation_inventory_configured,
      z.occupancy_tracking_enabled,
      CASE WHEN l.access_level='VISITOR' THEN inventory.system_slots >= z.capacity ELSE z.capacity>0 END AS inventory_complete,
      CASE WHEN l.access_level='VISITOR' THEN inventory.reservation_slots_available
        ELSE GREATEST(z.capacity-inventory.member_sessions_active,0) END AS map_available,
      CASE WHEN l.access_level='EXECUTIVE' THEN 'RESTRICTED' WHEN z.capacity IS NULL OR z.capacity=0 THEN 'NOT_CONFIGURED'
        WHEN l.access_level='VISITOR' AND inventory.system_slots < z.capacity THEN 'INVENTORY_INCOMPLETE'
        WHEN l.access_level='VISITOR' AND inventory.reservation_slots_available=0 THEN 'FULL'
        WHEN l.access_level<>'VISITOR' AND z.capacity<=inventory.member_sessions_active THEN 'FULL' ELSE 'OPEN' END AS parking_status
    FROM campus_parking_locations l
    LEFT JOIN parking_zones z ON z.campus_location_id=l.location_id AND z.status='ACTIVE'
    LEFT JOIN LATERAL (
      SELECT COUNT(b.bay_id) FILTER (WHERE b.slot_source='PHYSICAL')::int AS tracked_bays,
        COUNT(b.bay_id) FILTER (WHERE b.slot_source='PHYSICAL' AND (b.status='OCCUPIED' OR EXISTS(SELECT 1 FROM guest_parking_reservations gpr WHERE gpr.bay_id=b.bay_id AND gpr.status IN ('CHECKED_IN','OVERDUE'))))::int AS occupied,
        COUNT(b.bay_id) FILTER (WHERE b.slot_source='PHYSICAL' AND (b.status='RESERVED' OR EXISTS(SELECT 1 FROM guest_parking_reservations gpr WHERE gpr.bay_id=b.bay_id AND gpr.status='CONFIRMED' AND NOW() BETWEEN gpr.arrival_at AND gpr.departure_at)))::int AS reserved,
        COUNT(b.bay_id) FILTER (WHERE b.slot_source='PHYSICAL' AND b.status='CLOSED')::int AS closed,
        COUNT(b.bay_id) FILTER (WHERE b.slot_source='PHYSICAL' AND b.status='AVAILABLE'
          AND NOT EXISTS(SELECT 1 FROM guest_parking_reservations gpr WHERE gpr.bay_id=b.bay_id AND (gpr.status IN ('CHECKED_IN','OVERDUE') OR (gpr.status='CONFIRMED' AND NOW() BETWEEN gpr.arrival_at AND gpr.departure_at)))
          AND NOT EXISTS(SELECT 1 FROM visitor_reservations vr WHERE vr.bay_id=b.bay_id AND vr.status='CONFIRMED' AND NOW() BETWEEN vr.arrival_time AND vr.departure_time))::int AS available,
        COUNT(b.bay_id) FILTER (WHERE b.slot_source='SYSTEM')::int AS system_slots,
        COUNT(b.bay_id) FILTER (WHERE b.slot_source='SYSTEM' AND b.status='AVAILABLE'
          AND NOT EXISTS(SELECT 1 FROM guest_parking_reservations gpr WHERE gpr.bay_id=b.bay_id AND (gpr.status IN ('CHECKED_IN','OVERDUE') OR (gpr.status='CONFIRMED' AND NOW() BETWEEN gpr.arrival_at AND gpr.departure_at)))
          AND NOT EXISTS(SELECT 1 FROM visitor_reservations vr WHERE vr.bay_id=b.bay_id AND vr.status='CONFIRMED' AND NOW() BETWEEN vr.arrival_time AND vr.departure_time))::int AS reservation_slots_available
        ,COUNT(b.bay_id) FILTER (WHERE b.slot_source='SYSTEM' AND EXISTS(SELECT 1 FROM guest_parking_reservations gpr WHERE gpr.bay_id=b.bay_id AND gpr.status='CONFIRMED' AND NOW() BETWEEN gpr.arrival_at AND gpr.departure_at))::int AS reservation_slots_reserved
        ,COUNT(b.bay_id) FILTER (WHERE b.slot_source='SYSTEM' AND EXISTS(SELECT 1 FROM guest_parking_reservations gpr WHERE gpr.bay_id=b.bay_id AND gpr.status IN ('CHECKED_IN','OVERDUE')))::int AS reservation_slots_occupied
        ,(SELECT COUNT(*)::int FROM parking_sessions s WHERE s.zone_id=z.zone_id AND s.status='ACTIVE') AS member_sessions_active
      FROM parking_bays b WHERE b.zone_id=z.zone_id
    ) inventory ON TRUE
    WHERE l.status='ACTIVE' ORDER BY l.map_number
  `);
  res.json(result.rows);
});

async function createGuestVisit(req, res, hostUserId = null) {
  const { fullName, email, contactNumber, visitDate, arrivalTime, departureTime, vehicleRegistration, purposeOfVisit, parkingLocationId } = req.body || {};
  const normalizedEmail = String(email || "").trim().toLowerCase();
  const date = String(visitDate || "");
  const arrival = String(arrivalTime || "");
  const departure = String(departureTime || "");
  if (!String(fullName || "").trim() || !/^\S+@\S+\.\S+$/.test(normalizedEmail) || !String(contactNumber || "").trim() || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(arrival) || !/^\d{2}:\d{2}$/.test(departure) || departure <= arrival || !String(vehicleRegistration || "").trim() || !String(purposeOfVisit || "").trim() || !parkingLocationId) {
    return res.status(400).json({ message:"Name, valid email and phone, visit date and times, vehicle registration, purpose and parking location are required." });
  }
  const visitDay = new Date(`${date}T00:00:00Z`);
  const localDateParts=new Intl.DateTimeFormat("en-US",{timeZone:"Africa/Johannesburg",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
  const todayInSouthAfrica=localDateParts.find(part=>part.type==="year")?.value+"-"+localDateParts.find(part=>part.type==="month")?.value+"-"+localDateParts.find(part=>part.type==="day")?.value;
  if (Number.isNaN(visitDay.getTime()) || visitDay.toISOString().slice(0,10)!==date || date<todayInSouthAfrica) return res.status(400).json({ message:"Enter a valid visit date today or later." });
  if (guestVisitTimestamp(date, arrival).getTime() <= Date.now()) return res.status(400).json({ message:"Choose an arrival time in the future." });
  const location = await pool.query(`SELECT location_id,access_note,access_level FROM campus_parking_locations WHERE location_id=$1 AND status='ACTIVE'`, [parkingLocationId]);
  if (!location.rowCount) return res.status(400).json({ message:"Choose an active parking location from the campus map." });
  if (String(location.rows[0].access_level).toUpperCase()!=="VISITOR") return res.status(403).json({ message:"Visitor passes can only be registered for visitor parking areas P1, P2, P4, and P13." });
  const referenceNumber = id("VISIT");
  const passToken = crypto.randomBytes(24).toString("base64url");
  const client=await pool.connect();
  try {
    await client.query("BEGIN");
    const zone=await client.query(`SELECT z.zone_id,z.capacity,l.map_number,l.location_name
      FROM parking_zones z JOIN campus_parking_locations l ON l.location_id=z.campus_location_id
      WHERE l.location_id=$1 AND l.access_level='VISITOR' AND z.status='ACTIVE' FOR UPDATE OF z`,[parkingLocationId]);
    if(!zone.rowCount){await client.query("ROLLBACK");return res.status(400).json({message:"Choose one of the configured visitor parking areas P1, P2, P4, or P13."});}
    const guestVisitId=id("GUEST");
    const result = await client.query(`
    INSERT INTO guest_visits(guest_visit_id,reference_number,pass_token,host_user_id,full_name,email,contact_number,visit_date,arrival_time,departure_time,vehicle_registration,purpose_of_visit,parking_location_id,status)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'APPROVED')
    RETURNING guest_visit_id,reference_number,pass_token,full_name,visit_date,arrival_time,departure_time,vehicle_registration,purpose_of_visit,parking_location_id,status
    `, [guestVisitId,referenceNumber,passToken,hostUserId,String(fullName).trim(),normalizedEmail,String(contactNumber).trim(),date,arrival,departure,String(vehicleRegistration).trim().toUpperCase(),String(purposeOfVisit).trim(),parkingLocationId]);
    const reservation=await assignGuestBay(client,result.rows[0]);
    if (hostUserId) await client.query(`INSERT INTO notifications(notification_id,recipient_id,notification_title,message,notification_type,status)
      VALUES($1,$2,'Visitor visit registered',$3,'RESERVATION','SENT')`,[id("NOTIF"),hostUserId,`Visit ${referenceNumber} for ${String(fullName).trim()} was registered${reservation?`. Assigned visitor slot: ${reservation.bay_number}.`:`. No slot was available; Security must direct the visitor.`}`]);
    await client.query("COMMIT");
    if (hostUserId) await logActivity(hostUserId,"REGISTER_HOSTED_VISIT",`Registered visit ${referenceNumber}`);
    return res.status(201).json({ ...result.rows[0], qrValue:passToken, reservation, email_delivery:"NOT_CONFIGURED" });
  } catch(error){
    await client.query("ROLLBACK");
    console.error("Visitor registration failed",error);
    return res.status(500).json({message:"Could not register this campus visit. Please retry or contact Security."});
  } finally {client.release();}
}

async function assignGuestBay(client, visit) {
  await refreshGuestReservationStates(client);
  const existing=await client.query(`SELECT r.reservation_id,r.arrival_at,r.departure_at,r.status,b.bay_id,b.bay_number,b.slot_source,b.physical_location_confirmed
    FROM guest_parking_reservations r JOIN parking_bays b ON b.bay_id=r.bay_id
    WHERE r.guest_visit_id=$1 AND r.status IN ('CONFIRMED','CHECKED_IN','OVERDUE') ORDER BY r.created_at DESC LIMIT 1`,[visit.guest_visit_id]);
  if(existing.rowCount)return existing.rows[0];
  const zone=await client.query(`SELECT z.zone_id FROM parking_zones z JOIN campus_parking_locations l ON l.location_id=z.campus_location_id
    WHERE l.location_id=$1 AND l.access_level='VISITOR' AND z.status='ACTIVE' FOR UPDATE OF z`,[visit.parking_location_id]);
  if(!zone.rowCount)return null;
  const visitStart=guestVisitTimestamp(visit.visit_date,visit.arrival_time).toISOString();
  const visitEnd=guestVisitTimestamp(visit.visit_date,visit.departure_time).toISOString();
  const candidate=await client.query(`SELECT b.bay_id,b.bay_number,b.slot_source,b.physical_location_confirmed
    FROM parking_bays b WHERE b.campus_location_id=$1 AND b.status='AVAILABLE'
      AND NOT EXISTS(SELECT 1 FROM guest_parking_reservations r WHERE r.bay_id=b.bay_id AND
        (r.status IN ('CHECKED_IN','OVERDUE') OR (r.status='CONFIRMED' AND r.arrival_at < $3::timestamptz AND r.departure_at + INTERVAL '30 minutes' > $2::timestamptz)))
      AND NOT EXISTS(SELECT 1 FROM visitor_reservations r WHERE r.bay_id=b.bay_id AND r.status='CONFIRMED' AND r.arrival_time < $3::timestamptz AND r.departure_time + INTERVAL '30 minutes' > $2::timestamptz)
    ORDER BY b.physical_location_confirmed DESC,CASE WHEN b.slot_source='PHYSICAL' THEN 0 ELSE 1 END,b.bay_number
    LIMIT 1 FOR UPDATE OF b SKIP LOCKED`,[visit.parking_location_id,visitStart,visitEnd]);
  if(!candidate.rowCount)return null;
  const reserved=await client.query(`INSERT INTO guest_parking_reservations(reservation_id,guest_visit_id,bay_id,arrival_at,departure_at,status)
    VALUES($1,$2,$3,$4,$5,'CONFIRMED') RETURNING reservation_id,arrival_at,departure_at,status`,[id("GRES"),visit.guest_visit_id,candidate.rows[0].bay_id,visitStart,visitEnd]);
  return {...reserved.rows[0],bay_id:candidate.rows[0].bay_id,bay_number:candidate.rows[0].bay_number,slot_source:candidate.rows[0].slot_source,physical_location_confirmed:candidate.rows[0].physical_location_confirmed};
}

app.post("/api/guest-visits", (req,res) => createGuestVisit(req,res));
app.post("/api/staff/guest-visits", auth, allow("staff"), (req,res) => createGuestVisit(req,res,req.auth.userId));
app.post("/api/guest-visits/:reference", async (req,res) => {
  const {passToken}=req.body||{};
  if(!passToken)return res.status(400).json({message:"The visit pass code is required to view this visit."});
  await refreshGuestReservationStates();
  const result=await pool.query(`SELECT g.reference_number,g.full_name,g.email,g.visit_date,g.arrival_time,g.departure_time,g.vehicle_registration,
      g.purpose_of_visit,g.parking_location_id,g.status,l.map_number,l.location_name,
      r.reservation_id,r.status AS reservation_status,b.bay_number,b.physical_location_confirmed
    FROM guest_visits g JOIN campus_parking_locations l ON l.location_id=g.parking_location_id
    LEFT JOIN LATERAL (SELECT * FROM guest_parking_reservations WHERE guest_visit_id=g.guest_visit_id ORDER BY created_at DESC LIMIT 1) r ON TRUE
    LEFT JOIN parking_bays b ON b.bay_id=r.bay_id
    WHERE g.reference_number=$1 AND g.pass_token=$2`,[req.params.reference,passToken]);
  if(!result.rowCount)return res.status(404).json({message:"Visit not found. Check the reference and pass code."});
  res.json(result.rows[0]);
});
app.post("/api/guest-visits/:reference/reservation", async (req,res) => {
  const client=await pool.connect();
  try {
    const {passToken}=req.body||{};
    if(!passToken)return res.status(400).json({message:"The visit pass token is required to reserve a bay."});
    await client.query("BEGIN");
    const visit=await client.query(`SELECT g.guest_visit_id,g.reference_number,g.pass_token,g.visit_date,g.arrival_time,g.departure_time,g.parking_location_id,g.status,l.access_level FROM guest_visits g JOIN campus_parking_locations l ON l.location_id=g.parking_location_id WHERE g.reference_number=$1 AND g.pass_token=$2 FOR UPDATE OF g`,[req.params.reference,passToken]);
    if(!visit.rowCount){await client.query("ROLLBACK");return res.status(404).json({message:"Visit pass not found. Check the reference and use the QR pass from the registration page."});}
    const v=visit.rows[0];
    if(v.status!=='APPROVED'){await client.query("ROLLBACK");return res.status(409).json({message:"This visit pass is not active."});}
    if(String(v.access_level).toUpperCase()!=="VISITOR"){await client.query("ROLLBACK");return res.status(409).json({message:"This visit is not assigned to an approved visitor parking area."});}
    if(guestVisitTimestamp(v.visit_date,v.arrival_time).getTime()<=Date.now()){await client.query("ROLLBACK");return res.status(409).json({message:"A bay cannot be reserved after the visit arrival time has passed."});}
    await refreshGuestReservationStates(client);
    const reservation=await assignGuestBay(client,v);
    if(!reservation){await client.query("ROLLBACK");return res.status(409).json({message:"No visitor slot is available for that time. The visit pass remains valid for its listed location; Security can direct the visitor."});}
    await client.query("COMMIT");
    res.status(201).json({...reservation,parking_location_id:v.parking_location_id});
  } catch(error){await client.query("ROLLBACK");console.error("Guest parking reservation failed",error);res.status(500).json({message:"Could not reserve a bay for this visit. The visitor pass is still valid."});}
  finally{client.release();}
});

app.post("/api/guest-visits/:reference/reservation/cancel", async (req,res) => {
  const {passToken}=req.body||{};
  if(!passToken)return res.status(400).json({message:"The visit pass token is required to cancel this reservation."});
  const client=await pool.connect();
  try {
    await client.query("BEGIN");
    const reservation=await client.query(`SELECT r.reservation_id,r.status,r.arrival_at,g.guest_visit_id
      FROM guest_visits g JOIN guest_parking_reservations r ON r.guest_visit_id=g.guest_visit_id
      WHERE g.reference_number=$1 AND g.pass_token=$2 AND r.status='CONFIRMED'
      ORDER BY r.created_at DESC LIMIT 1 FOR UPDATE OF g,r`,[req.params.reference,passToken]);
    if(!reservation.rowCount){await client.query("ROLLBACK");return res.status(404).json({message:"An active reservation for this visit was not found."});}
    if(new Date(reservation.rows[0].arrival_at).getTime()<=Date.now()){await client.query("ROLLBACK");return res.status(409).json({message:"A reservation cannot be cancelled after its visit window begins. Ask Security for help."});}
    await client.query(`UPDATE guest_parking_reservations SET status='CANCELLED' WHERE reservation_id=$1`,[reservation.rows[0].reservation_id]);
    await client.query("COMMIT");
    res.json({message:"Visitor bay reservation cancelled.",status:"CANCELLED"});
  } catch(error){await client.query("ROLLBACK");console.error("Guest reservation cancellation failed",error);res.status(500).json({message:"Could not cancel this reservation."});}
  finally{client.release();}
});

app.post("/api/security/guest-visits/:reference/check-in", auth, allow("security","admin"), async (req,res) => {
  const {passToken,locationId}=req.body||{};
  if(!passToken||!locationId)return res.status(400).json({message:"Scan the visit pass and select the parking area before check-in."});
  const client=await pool.connect();
  try {
    await client.query("BEGIN");
    await refreshGuestReservationStates(client);
    const found=await client.query(`SELECT g.guest_visit_id,g.reference_number,g.pass_token,g.status AS visit_status,g.parking_location_id,
        g.full_name,g.vehicle_registration,g.visit_date,g.arrival_time,g.departure_time,
        r.reservation_id,r.status AS reservation_status,r.arrival_at,r.departure_at,r.bay_id,b.bay_number,b.status AS bay_status
      FROM guest_visits g JOIN guest_parking_reservations r ON r.guest_visit_id=g.guest_visit_id
      JOIN parking_bays b ON b.bay_id=r.bay_id
      WHERE g.reference_number=$1 AND g.pass_token=$2 AND r.status='CONFIRMED'
      ORDER BY r.created_at DESC LIMIT 1 FOR UPDATE OF g,r,b`,[req.params.reference,passToken]);
    if(!found.rowCount){await client.query("ROLLBACK");return res.status(404).json({message:"No active reservation was found for this visit pass."});}
    const visit=found.rows[0];
    if(visit.parking_location_id!==locationId){await client.query("ROLLBACK");return res.status(403).json({message:"This pass is assigned to a different visitor parking area."});}
    const access=await addLocationAccess({permit_category:"GUEST VISIT",parking_location_id:visit.parking_location_id,holder_role:"visitor",permit_type_id:"PT-TEMP"},locationId);
    if(access.location_access!=="ALLOWED"){await client.query("ROLLBACK");return res.status(403).json({message:"The current access rules do not allow this pass at the selected parking area."});}
    const now=Date.now(),windowStart=new Date(visit.arrival_at).getTime()-30*60*1000,windowEnd=new Date(visit.departure_at).getTime()+30*60*1000;
    if(now<windowStart||now>windowEnd){await client.query("ROLLBACK");return res.status(409).json({message:"Check-in is allowed from 30 minutes before arrival until 30 minutes after the visit ends."});}
    await client.query(`UPDATE guest_parking_reservations SET status='CHECKED_IN',checked_in_at=NOW(),checked_in_by=$2 WHERE reservation_id=$1`,[visit.reservation_id,req.auth.userId]);
    await client.query(`UPDATE parking_bays SET status='OCCUPIED' WHERE bay_id=$1`,[visit.bay_id]);
    await client.query("COMMIT");
    await logActivity(req.auth.userId,"CHECK_IN_GUEST",`Checked in ${visit.reference_number} to ${visit.bay_number}`);
    res.json({status:"CHECKED_IN",reference_number:visit.reference_number,bay_number:visit.bay_number,checked_in_at:new Date().toISOString()});
  } catch(error){await client.query("ROLLBACK");console.error("Guest check-in failed",error);res.status(500).json({message:"Could not check in this visitor."});}
  finally{client.release();}
});

app.post("/api/security/guest-visits/:reference/check-out", auth, allow("security","admin"), async (req,res) => {
  const {passToken,locationId}=req.body||{};
  if(!passToken||!locationId)return res.status(400).json({message:"Scan the visit pass and select the parking area before check-out."});
  const client=await pool.connect();
  try {
    await client.query("BEGIN");
    await refreshGuestReservationStates(client);
    const found=await client.query(`SELECT g.reference_number,g.parking_location_id,r.reservation_id,r.status AS reservation_status,r.bay_id,b.bay_number
      FROM guest_visits g JOIN guest_parking_reservations r ON r.guest_visit_id=g.guest_visit_id
      JOIN parking_bays b ON b.bay_id=r.bay_id
      WHERE g.reference_number=$1 AND g.pass_token=$2 AND r.status IN ('CHECKED_IN','OVERDUE')
      ORDER BY r.created_at DESC LIMIT 1 FOR UPDATE OF g,r,b`,[req.params.reference,passToken]);
    if(!found.rowCount){await client.query("ROLLBACK");return res.status(404).json({message:"No checked-in visitor reservation was found for this pass."});}
    const visit=found.rows[0];
    if(visit.parking_location_id!==locationId){await client.query("ROLLBACK");return res.status(403).json({message:"This pass belongs to a different visitor parking area."});}
    await client.query(`UPDATE guest_parking_reservations SET status='COMPLETED',checked_out_at=NOW(),checked_out_by=$2 WHERE reservation_id=$1`,[visit.reservation_id,req.auth.userId]);
    await client.query(`UPDATE parking_bays SET status='AVAILABLE' WHERE bay_id=$1`,[visit.bay_id]);
    await client.query("COMMIT");
    await logActivity(req.auth.userId,"CHECK_OUT_GUEST",`Checked out ${visit.reference_number} from ${visit.bay_number}`);
    res.json({status:"COMPLETED",reference_number:visit.reference_number,bay_number:visit.bay_number,checked_out_at:new Date().toISOString()});
  } catch(error){await client.query("ROLLBACK");console.error("Guest check-out failed",error);res.status(500).json({message:"Could not check out this visitor."});}
  finally{client.release();}
});
app.get("/api/staff/guest-visits", auth, allow("staff"), async (req,res) => {
  await refreshGuestReservationStates();
  const result = await pool.query(`SELECT g.*,l.map_number,l.location_name,r.status AS reservation_status,b.bay_number AS assigned_bay,b.slot_source,b.physical_location_confirmed
    FROM guest_visits g LEFT JOIN campus_parking_locations l ON l.location_id=g.parking_location_id
    LEFT JOIN LATERAL (SELECT * FROM guest_parking_reservations r WHERE r.guest_visit_id=g.guest_visit_id ORDER BY r.created_at DESC LIMIT 1) r ON TRUE
    LEFT JOIN parking_bays b ON b.bay_id=r.bay_id WHERE g.host_user_id=$1 ORDER BY g.visit_date DESC,g.arrival_time DESC`, [req.auth.userId]);
  res.json(result.rows);
});

app.get("/api/admin/guest-visits", auth, allow("admin"), async (_req,res) => {
  await refreshGuestReservationStates();
  const result = await pool.query(`SELECT g.*,l.map_number,l.location_name,u.user_name||' '||u.user_surname AS host_name,r.status AS reservation_status,b.bay_number AS assigned_bay,b.slot_source,b.physical_location_confirmed
    FROM guest_visits g LEFT JOIN campus_parking_locations l ON l.location_id=g.parking_location_id LEFT JOIN users u ON u.user_id=g.host_user_id
    LEFT JOIN LATERAL (SELECT * FROM guest_parking_reservations r WHERE r.guest_visit_id=g.guest_visit_id ORDER BY r.created_at DESC LIMIT 1) r ON TRUE
    LEFT JOIN parking_bays b ON b.bay_id=r.bay_id ORDER BY g.visit_date DESC,g.arrival_time DESC`);
  res.json(result.rows);
});

app.get("/api/parking/zones/:zoneId/bays", auth, async (req,res) => {
  const limit=Math.min(100,Math.max(1,Number(req.query.limit)||80));
  const offset=Math.max(0,Number(req.query.offset)||0);
  const source=String(req.query.source||"ALL").toUpperCase();
  const search=String(req.query.search||"").trim();
  const counts=await pool.query(`SELECT COUNT(*) FILTER(WHERE slot_source='PHYSICAL')::int AS physical_count,
      COUNT(*) FILTER(WHERE slot_source='SYSTEM')::int AS system_count,
      COUNT(*) FILTER(WHERE slot_source='SYSTEM' AND physical_location_confirmed)::int AS confirmed_system_count,
      COUNT(*) FILTER(WHERE slot_source='PHYSICAL' AND status='AVAILABLE')::int AS available,
      COUNT(*) FILTER(WHERE slot_source='PHYSICAL' AND status='OCCUPIED')::int AS occupied,
      COUNT(*) FILTER(WHERE slot_source='PHYSICAL' AND status='RESERVED')::int AS reserved,
      COUNT(*) FILTER(WHERE slot_source='PHYSICAL' AND status='CLOSED')::int AS closed,
      COUNT(*) FILTER(WHERE slot_source='SYSTEM' AND status='AVAILABLE'
        AND NOT EXISTS(SELECT 1 FROM guest_parking_reservations r WHERE r.bay_id=parking_bays.bay_id AND (r.status IN ('CHECKED_IN','OVERDUE') OR (r.status='CONFIRMED' AND NOW() BETWEEN r.arrival_at AND r.departure_at))))::int AS reservation_available,
      COUNT(*) FILTER(WHERE slot_source='SYSTEM' AND EXISTS(SELECT 1 FROM guest_parking_reservations r WHERE r.bay_id=parking_bays.bay_id AND r.status IN ('CHECKED_IN','OVERDUE')))::int AS reservation_occupied,
      COUNT(*) FILTER(WHERE slot_source='SYSTEM' AND EXISTS(SELECT 1 FROM guest_parking_reservations r WHERE r.bay_id=parking_bays.bay_id AND r.status='CONFIRMED' AND NOW() BETWEEN r.arrival_at AND r.departure_at))::int AS reservation_reserved
    FROM parking_bays WHERE zone_id=$1`,[req.params.zoneId]);
  const result=await pool.query(`SELECT b.*,
      CASE
        WHEN b.slot_source='SYSTEM' AND EXISTS(SELECT 1 FROM guest_parking_reservations r WHERE r.bay_id=b.bay_id AND r.status IN ('CHECKED_IN','OVERDUE')) THEN 'OCCUPIED'
        WHEN b.slot_source='SYSTEM' AND EXISTS(SELECT 1 FROM guest_parking_reservations r WHERE r.bay_id=b.bay_id AND r.status='CONFIRMED' AND NOW() BETWEEN r.arrival_at AND r.departure_at) THEN 'RESERVED'
        WHEN b.slot_source='SYSTEM' THEN 'AVAILABLE'
        ELSE b.status
      END AS effective_status
    FROM parking_bays b WHERE b.zone_id=$1
      AND ($2='ALL' OR b.slot_source=$2) AND ($3='' OR b.bay_number ILIKE '%'||$3||'%' OR COALESCE(b.location,'') ILIKE '%'||$3||'%')
    ORDER BY b.bay_number LIMIT $4 OFFSET $5`,[req.params.zoneId,source,search,limit,offset]);
  const total=await pool.query(`SELECT COUNT(*)::int AS total FROM parking_bays WHERE zone_id=$1
      AND ($2='ALL' OR slot_source=$2) AND ($3='' OR bay_number ILIKE '%'||$3||'%' OR COALESCE(location,'') ILIKE '%'||$3||'%')`,[req.params.zoneId,source,search]);
  res.json({bays:result.rows,total:Number(total.rows[0].total),limit,offset,...counts.rows[0]});
});

app.get("/api/parking/availability", auth, async (_req,res) => {
  const result = await pool.query(`
    SELECT z.zone_id,z.zone_name,z.zone_type,z.capacity,
      COUNT(b.bay_id) FILTER (WHERE b.slot_source='PHYSICAL')::int AS tracked_bays,
      COUNT(b.bay_id) FILTER (WHERE b.slot_source='SYSTEM')::int AS system_slots,
      z.capacity::int AS total,z.occupancy_tracking_enabled,z.occupancy_tracking_started_at,
      (SELECT COUNT(*)::int FROM parking_sessions s WHERE s.zone_id=z.zone_id AND s.status='ACTIVE') AS sessions_active,
      CASE WHEN z.zone_type='VISITOR' AND COUNT(b.bay_id) FILTER (WHERE b.slot_source='SYSTEM')>=z.capacity
        THEN COUNT(b.bay_id) FILTER (WHERE b.slot_source='SYSTEM' AND b.status='AVAILABLE'
          AND NOT EXISTS(SELECT 1 FROM guest_parking_reservations r WHERE r.bay_id=b.bay_id AND (r.status IN ('CHECKED_IN','OVERDUE') OR (r.status='CONFIRMED' AND NOW() BETWEEN r.arrival_at AND r.departure_at))))
        WHEN z.zone_type<>'VISITOR' THEN GREATEST(z.capacity-(SELECT COUNT(*) FROM parking_sessions s WHERE s.zone_id=z.zone_id AND s.status='ACTIVE'),0) END::int AS available,
      CASE WHEN z.zone_type='VISITOR' THEN COUNT(b.bay_id) FILTER (WHERE b.slot_source='SYSTEM' AND EXISTS(SELECT 1 FROM guest_parking_reservations r WHERE r.bay_id=b.bay_id AND r.status IN ('CHECKED_IN','OVERDUE')))
        WHEN z.zone_type<>'VISITOR' THEN (SELECT COUNT(*)::int FROM parking_sessions s WHERE s.zone_id=z.zone_id AND s.status='ACTIVE') END::int AS occupied,
      COUNT(b.bay_id) FILTER (WHERE b.slot_source='PHYSICAL' AND b.status='RESERVED')::int AS reserved,
      COUNT(b.bay_id) FILTER (WHERE b.slot_source='SYSTEM' AND EXISTS(SELECT 1 FROM guest_parking_reservations r WHERE r.bay_id=b.bay_id AND r.status IN ('CHECKED_IN','OVERDUE')))::int AS visitor_occupied,
      COUNT(b.bay_id) FILTER (WHERE b.slot_source='SYSTEM' AND EXISTS(SELECT 1 FROM guest_parking_reservations r WHERE r.bay_id=b.bay_id AND r.status='CONFIRMED' AND NOW() BETWEEN r.arrival_at AND r.departure_at))::int AS visitor_reserved,
      (z.zone_type='VISITOR' AND COUNT(b.bay_id) FILTER (WHERE b.slot_source='SYSTEM')>=z.capacity) AS reservation_inventory_configured,
      (z.capacity>0 AND (z.zone_type<>'VISITOR' OR COUNT(b.bay_id) FILTER (WHERE b.slot_source='SYSTEM')>=z.capacity)) AS inventory_complete
    FROM parking_zones z LEFT JOIN parking_bays b ON b.zone_id=z.zone_id
    WHERE z.campus_location_id IS NOT NULL
    GROUP BY z.zone_id ORDER BY z.zone_id
  `);
  res.json(result.rows);
});

app.get("/api/permits/my", auth, async (req,res) => {
  const result = await pool.query(`
    SELECT p.*, pt.type_name, z.zone_name, v.licence_plate, v.vehicle_make, v.vehicle_model
    FROM parking_permits p
    JOIN permit_types pt ON pt.permit_type_id=p.permit_type_id
    LEFT JOIN parking_zones z ON z.zone_id=p.zone_id
    JOIN vehicles v ON v.vehicle_id=p.vehicle_id
    WHERE p.user_id=$1 ORDER BY p.issue_date DESC
  `,[req.auth.userId]);
  res.json(result.rows);
});

app.get("/api/permit-applications/my", auth, async (req,res) => {
  const result = await pool.query(`
    SELECT a.*, pt.type_name, z.zone_name, v.licence_plate, v.vehicle_make, v.vehicle_model
    FROM permit_applications a
    JOIN permit_types pt ON pt.permit_type_id=a.permit_type_id
    LEFT JOIN parking_zones z ON z.zone_id=a.zone_id
    JOIN vehicles v ON v.vehicle_id=a.vehicle_id
    WHERE a.user_id=$1 ORDER BY a.application_date DESC
  `,[req.auth.userId]);
  res.json(result.rows);
});

app.get("/api/permit-appeals/my", auth, allow("student","staff"), async (req,res) => {
  const result = await pool.query(`
    SELECT pa.*, a.status AS application_status, a.rejection_reason, pt.type_name,
      v.licence_plate, v.vehicle_make, v.vehicle_model
    FROM permit_appeals pa
    JOIN permit_applications a ON a.application_id=pa.application_id
    JOIN permit_types pt ON pt.permit_type_id=a.permit_type_id
    JOIN vehicles v ON v.vehicle_id=a.vehicle_id
    WHERE pa.user_id=$1 ORDER BY pa.submitted_at DESC
  `,[req.auth.userId]);
  res.json(result.rows);
});

app.post("/api/permit-applications/:id/appeal", auth, allow("student","staff"), async (req,res) => {
  const reason=String(req.body?.reason||"").trim();
  if(reason.length<20)return res.status(400).json({message:"Explain why the decision should be reviewed (at least 20 characters)."});
  if(reason.length>3000)return res.status(400).json({message:"Appeal explanations must be 3,000 characters or fewer."});
  const client=await pool.connect();
  try{
    await client.query("BEGIN");
    const application=await client.query(`SELECT application_id,user_id,status FROM permit_applications WHERE application_id=$1 FOR UPDATE`,[req.params.id]);
    if(!application.rowCount||application.rows[0].user_id!==req.auth.userId){await client.query("ROLLBACK");return res.status(404).json({message:"Rejected application not found."});}
    if(application.rows[0].status!=="REJECTED"){await client.query("ROLLBACK");return res.status(409).json({message:"Only rejected permit applications can be appealed."});}
    const existing=await client.query(`SELECT appeal_id,status FROM permit_appeals WHERE application_id=$1`,[req.params.id]);
    if(existing.rowCount){await client.query("ROLLBACK");return res.status(409).json({message:"An appeal has already been submitted for this application."});}
    const appealId=id("APL");
    await client.query(`INSERT INTO permit_appeals(appeal_id,application_id,user_id,appeal_reason) VALUES($1,$2,$3,$4)`,[appealId,req.params.id,req.auth.userId,reason]);
    await client.query(`UPDATE permit_applications SET appeal_status='PENDING' WHERE application_id=$1`,[req.params.id]);
    await client.query(`INSERT INTO notifications(notification_id,recipient_id,notification_title,message,notification_type,status) VALUES($1,$2,'Permit appeal submitted',$3,'APPEAL','SENT')`,[id("NOTIF"),req.auth.userId,`Your appeal for application ${req.params.id} has been submitted for review.`]);
    await client.query("COMMIT");
    await logActivity(req.auth.userId,"SUBMIT_PERMIT_APPEAL",`Submitted appeal ${appealId} for ${req.params.id}`);
    res.status(201).json({appealId,applicationId:req.params.id,status:"PENDING"});
  }catch(e){await client.query("ROLLBACK");console.error("Permit appeal submission failed",e);res.status(500).json({message:"Could not submit your appeal."});}
  finally{client.release();}
});

app.post("/api/permit-applications", auth, allow("student","staff"), async (req,res) => {
  const { licencePlate, vehicleMake, vehicleModel, vehicleColour, vehicleType, permitTypeId, supportingDocuments=[] } = req.body || {};
  if (!licencePlate || !vehicleMake || !vehicleModel || !permitTypeId) return res.status(400).json({ message:"Vehicle and permit type details are required." });
  const allowedPermitTypes=req.auth.role==="staff"?["PT-STAFF","PT-EXECUTIVE","PT-TEMP"]:["PT-STUDENT","PT-TEMP"];
  if(!allowedPermitTypes.includes(permitTypeId))return res.status(403).json({message:"That permit type is not available for your account role."});
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const v = await client.query(`
      INSERT INTO vehicles(vehicle_id,owner_id,licence_plate,vehicle_make,vehicle_model,vehicle_colour,vehicle_type)
      VALUES($1,$2,$3,$4,$5,$6,$7)
      ON CONFLICT(owner_id, licence_plate) DO UPDATE SET vehicle_make=EXCLUDED.vehicle_make, vehicle_model=EXCLUDED.vehicle_model, vehicle_colour=EXCLUDED.vehicle_colour, vehicle_type=EXCLUDED.vehicle_type
      RETURNING *
    `.replace("CONFLICT(owner_id, licence_plate)","CONFLICT(owner_id, licence_plate)"), [id("VEH"),req.auth.userId,licencePlate.toUpperCase(),vehicleMake,vehicleModel,vehicleColour||null,vehicleType||"Sedan"]);
    const vehicle = v.rows[0];
    const appId = id("APP");
    await client.query(`INSERT INTO permit_applications(application_id,user_id,vehicle_id,permit_type_id,zone_id,submission_date,status) VALUES($1,$2,$3,$4,NULL,NOW(),'PENDING')`, [appId,req.auth.userId,vehicle.vehicle_id,permitTypeId]);
    for (const doc of supportingDocuments) {
      await client.query(`INSERT INTO supporting_documents(document_id,application_id,file_name,document_type,file_path) VALUES($1,$2,$3,$4,$5)`, [id("DOC"),appId,doc.fileName||"document.pdf",doc.documentType||"Supporting Document",doc.filePath||null]);
    }
    await client.query(`INSERT INTO notifications(notification_id,recipient_id,notification_title,message,notification_type,status) VALUES($1,$2,'Application Received',$3,'APPLICATION','SENT')`, [id("NOTIF"),req.auth.userId,`Your parking permit application ${appId} has been submitted and is pending review.`]);
    await client.query("COMMIT");
    await logActivity(req.auth.userId,"SUBMIT_APPLICATION",`Submitted ${appId}`);
    res.status(201).json({ applicationId:appId, status:"PENDING" });
  } catch (e) { await client.query("ROLLBACK"); console.error(e); res.status(500).json({ message:"Could not submit application." }); }
  finally { client.release(); }
});

app.get("/api/admin/permits", auth, allow("admin"), async (_req,res) => {
  const result = await pool.query(`
    SELECT p.*,u.user_name||' '||u.user_surname AS owner_name,u.user_email,
      v.licence_plate,v.vehicle_make,v.vehicle_model,z.zone_name,pt.type_name
    FROM parking_permits p
    JOIN users u ON u.user_id=p.user_id
    JOIN vehicles v ON v.vehicle_id=p.vehicle_id
    LEFT JOIN parking_zones z ON z.zone_id=p.zone_id
    JOIN permit_types pt ON pt.permit_type_id=p.permit_type_id
    ORDER BY p.issue_date DESC
  `);
  res.json(result.rows);
});

app.get("/api/admin/zones/:zoneId/restrictions", auth, allow("admin"), async (req,res) => {
  const result = await pool.query(`SELECT * FROM parking_restrictions WHERE zone_id=$1 ORDER BY restriction_id`, [req.params.zoneId]);
  res.json(result.rows);
});

app.get("/api/admin/campus-locations/:locationId/restrictions", auth, allow("admin"), async (req,res) => {
  const result=await pool.query(`SELECT * FROM parking_restrictions WHERE campus_location_id=$1 ORDER BY restriction_id`,[req.params.locationId]);
  res.json(result.rows);
});

app.post("/api/admin/restrictions", auth, allow("admin"), async (req,res) => {
  const { restrictionId,zoneId,campusLocationId,restrictionType,description,startTime,endTime,accessLevel,requiredPermitType,status="ACTIVE" }=req.body||{};
  if((!zoneId&&!campusLocationId)||!restrictionType||!description)return res.status(400).json({message:"Choose a parking zone or campus map location and provide a restriction description."});
  try {
    const result=await pool.query(`INSERT INTO parking_restrictions(restriction_id,zone_id,campus_location_id,restriction_type,description,start_time,end_time,access_level,required_permit_type,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,[restrictionId||id("REST"),zoneId||null,campusLocationId||null,restrictionType,description,startTime||null,endTime||null,accessLevel||null,requiredPermitType||null,status]);
    await logActivity(req.auth.userId,"CREATE_RESTRICTION",`Created restriction for ${campusLocationId||zoneId}`);
    res.status(201).json(result.rows[0]);
  } catch(e){res.status(409).json({message:"Could not create restriction. Check that the zone exists."});}
});

app.patch("/api/admin/restrictions/:id", auth, allow("admin"), async (req,res) => {
  const { restrictionType,description,startTime,endTime,accessLevel,requiredPermitType,status }=req.body||{};
  const result=await pool.query(`UPDATE parking_restrictions SET restriction_type=COALESCE($2,restriction_type),description=COALESCE($3,description),start_time=COALESCE($4,start_time),end_time=COALESCE($5,end_time),access_level=COALESCE($6,access_level),required_permit_type=COALESCE($7,required_permit_type),status=COALESCE($8,status) WHERE restriction_id=$1 RETURNING *`,[req.params.id,restrictionType||null,description||null,startTime||null,endTime||null,accessLevel||null,requiredPermitType||null,status||null]);
  if(!result.rowCount)return res.status(404).json({message:"Restriction not found."});
  await logActivity(req.auth.userId,"UPDATE_RESTRICTION",`Updated ${req.params.id}`);
  res.json(result.rows[0]);
});

app.delete("/api/admin/restrictions/:id", auth, allow("admin"), async (req,res) => {
  const result=await pool.query(`DELETE FROM parking_restrictions WHERE restriction_id=$1 RETURNING restriction_id`,[req.params.id]);
  if(!result.rowCount)return res.status(404).json({message:"Restriction not found."});
  await logActivity(req.auth.userId,"DELETE_RESTRICTION",`Deleted ${req.params.id}`);
  res.json({message:"Restriction deleted."});
});

app.patch("/api/admin/permits/:id/status", auth, allow("admin"), async (req,res) => {
  const { status }=req.body||{};
  if(!["ACTIVE","REVOKED","CANCELLED"].includes(status))return res.status(400).json({message:"Invalid permit status."});
  const result=await pool.query(`UPDATE parking_permits SET status=$2 WHERE permit_id=$1 RETURNING *`,[req.params.id,status]);
  if(!result.rowCount)return res.status(404).json({message:"Permit not found."});
  await logActivity(req.auth.userId,"UPDATE_PERMIT_STATUS",`Updated ${req.params.id} to ${status}`);
  res.json(result.rows[0]);
});

app.post("/api/admin/zones", auth, allow("admin"), async (req,res) => {
  const { zoneId, zoneName, location, zoneType, capacity } = req.body || {};
  if(!zoneName || !location || !zoneType || capacity === undefined) return res.status(400).json({message:"Zone name, location, type and capacity are required."});
  const zone_id=zoneId || id("ZONE");
  const result=await pool.query(`INSERT INTO parking_zones(zone_id,zone_name,location,zone_type,capacity) VALUES($1,$2,$3,$4,$5) RETURNING *`,[zone_id,zoneName,location,zoneType,Number(capacity)]);
  await logActivity(req.auth.userId,"CREATE_ZONE",`Created ${zone_id}`);
  res.status(201).json(result.rows[0]);
});

app.patch("/api/admin/zones/:id", auth, allow("admin"), async (req,res) => {
  const { zoneName, location, zoneType, capacity, status }=req.body||{};
  const result=await pool.query(`UPDATE parking_zones SET zone_name=COALESCE($2,zone_name),location=COALESCE($3,location),zone_type=COALESCE($4,zone_type),capacity=COALESCE($5,capacity),status=COALESCE($6,status) WHERE zone_id=$1 RETURNING *`,[req.params.id,zoneName||null,location||null,zoneType||null,capacity===undefined?null:Number(capacity),status||null]);
  if(!result.rowCount)return res.status(404).json({message:"Zone not found."});
  await logActivity(req.auth.userId,"UPDATE_ZONE",`Updated ${req.params.id}`);
  res.json(result.rows[0]);
});

app.post("/api/admin/zones/:id/occupancy-tracking", auth, allow("admin"), async (req,res) => {
  const client=await pool.connect();
  try {
    await client.query("BEGIN");
    const zone=await client.query(`SELECT zone_id,zone_type,occupancy_tracking_enabled FROM parking_zones WHERE zone_id=$1 AND campus_location_id IS NOT NULL FOR UPDATE`,[req.params.id]);
    if(!zone.rowCount){await client.query("ROLLBACK");return res.status(404).json({message:"Select one of the official campus zones."});}
    if(zone.rows[0].zone_type==="VISITOR"){await client.query("ROLLBACK");return res.status(409).json({message:"Visitor occupancy is tracked through bay reservations and security check-in/out."});}
    const updated=await client.query(`UPDATE parking_zones SET occupancy_tracking_enabled=TRUE,occupancy_tracking_started_at=COALESCE(occupancy_tracking_started_at,NOW()) WHERE zone_id=$1 RETURNING *`,[req.params.id]);
    await client.query("COMMIT");
    await logActivity(req.auth.userId,"ENABLE_GATE_TRACKING",`Enabled gate session tracking for ${req.params.id}`);
    res.json(updated.rows[0]);
  } catch(error){await client.query("ROLLBACK");console.error("Could not enable gate tracking",error);res.status(500).json({message:"Could not enable gate session tracking."});}
  finally{client.release();}
});

app.delete("/api/admin/zones/:id", auth, allow("admin"), async (req,res) => {
  try {
    const mapped=await pool.query(`SELECT 1 FROM parking_zones WHERE zone_id=$1 AND campus_location_id IS NOT NULL`,[req.params.id]);
    if(mapped.rowCount)return res.status(409).json({message:"The 18 official campus parking zones cannot be deleted. Change their access rules or bay records instead."});
    const result=await pool.query(`DELETE FROM parking_zones WHERE zone_id=$1 RETURNING zone_id`,[req.params.id]);
    if(!result.rowCount)return res.status(404).json({message:"Zone not found."});
    await logActivity(req.auth.userId,"DELETE_ZONE",`Deleted ${req.params.id}`);
    res.json({message:"Zone deleted."});
  } catch(e){res.status(409).json({message:"Zone cannot be deleted while it contains related parking records."});}
});

app.post("/api/admin/bays", auth, allow("admin"), async (req,res) => {
  const { bayId,bayNumber,zoneId,location,bayType,status="AVAILABLE" }=req.body||{};
  if(!bayNumber||!zoneId)return res.status(400).json({message:"Bay number and zone are required."});
  const client=await pool.connect();
  try {
    await client.query("BEGIN");
    const zone=await client.query(`SELECT capacity,campus_location_id FROM parking_zones WHERE zone_id=$1 AND campus_location_id IS NOT NULL AND status='ACTIVE' FOR UPDATE`,[zoneId]);
    if(!zone.rowCount){await client.query("ROLLBACK");return res.status(404).json({message:"Choose one of the 18 active campus zones."});}
    const count=await client.query(`SELECT COUNT(*) FILTER(WHERE slot_source='PHYSICAL')::int AS total FROM parking_bays WHERE zone_id=$1`,[zoneId]);
    if(Number(count.rows[0].total)>=Number(zone.rows[0].capacity)){await client.query("ROLLBACK");return res.status(409).json({message:"This zone already has physical bay records for its declared capacity."});}
    const mapped=await client.query(`SELECT l.access_level FROM campus_parking_locations l WHERE l.location_id=$1`,[zone.rows[0].campus_location_id]);
    if(String(mapped.rows[0]?.access_level).toUpperCase()==="VISITOR"){await client.query("ROLLBACK");return res.status(409).json({message:"Visitor capacity is represented by sequential reservation slots. Edit a slot and confirm its physical sign instead of creating duplicate inventory."});}
    const result=await client.query(`INSERT INTO parking_bays(bay_id,bay_number,zone_id,campus_location_id,status,location,bay_type) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`,[bayId||id("BAY"),bayNumber,zoneId,zone.rows[0].campus_location_id,status,location||null,bayType||"STANDARD"]);
    await client.query("COMMIT");
    await logActivity(req.auth.userId,"CREATE_BAY",`Created bay ${bayNumber}`);
    res.status(201).json(result.rows[0]);
  } catch(e){await client.query("ROLLBACK");res.status(409).json({message:"Could not create bay. Check that the zone and bay number are valid and unique."});}
  finally{client.release();}
});

app.patch("/api/admin/bays/:id", auth, allow("admin"), async (req,res) => {
  const { bayNumber,zoneId,campusLocationId,status,location,bayType,physicalLocationConfirmed }=req.body||{};
  try {
    const result=await pool.query(`UPDATE parking_bays SET bay_number=COALESCE($2,bay_number),zone_id=COALESCE($3,zone_id),campus_location_id=CASE WHEN $3 IS NOT NULL THEN (SELECT campus_location_id FROM parking_zones WHERE zone_id=$3) ELSE campus_location_id END,status=COALESCE($4,status),location=COALESCE($5,location),bay_type=COALESCE($6,bay_type),physical_location_confirmed=COALESCE($7,physical_location_confirmed) WHERE bay_id=$1 RETURNING *`,[req.params.id,bayNumber||null,zoneId||null,status||null,location||null,bayType||null,typeof physicalLocationConfirmed==="boolean"?physicalLocationConfirmed:null]);
    if(!result.rowCount)return res.status(404).json({message:"Bay not found."});
    await logActivity(req.auth.userId,"UPDATE_BAY",`Updated bay ${req.params.id}`);
    res.json(result.rows[0]);
  } catch(e){res.status(409).json({message:"Could not update bay."});}
});

app.delete("/api/admin/bays/:id", auth, allow("admin"), async (req,res) => {
  try {
    const source=await pool.query(`SELECT slot_source FROM parking_bays WHERE bay_id=$1`,[req.params.id]);
    if(source.rows[0]?.slot_source==="SYSTEM")return res.status(409).json({message:"Sequential visitor reservation slots cannot be deleted. Close a slot or correct its physical sign information instead."});
    const result=await pool.query(`DELETE FROM parking_bays WHERE bay_id=$1 RETURNING bay_id`,[req.params.id]);
    if(!result.rowCount)return res.status(404).json({message:"Bay not found."});
    await logActivity(req.auth.userId,"DELETE_BAY",`Deleted bay ${req.params.id}`);
    res.json({message:"Bay deleted."});
  } catch(e){res.status(409).json({message:"Bay cannot be deleted while it is referenced by reservations or violations."});}
});

app.get("/api/admin/applications", auth, allow("admin"), async (_req,res) => {
  const result = await pool.query(`
    SELECT a.application_id,a.application_date,a.submission_date,a.status,a.decision_date,a.rejection_reason,
      u.user_id,u.user_name,u.user_surname,u.user_email,
      pt.type_name,z.zone_name,v.licence_plate,v.vehicle_make,v.vehicle_model
    FROM permit_applications a
    JOIN users u ON u.user_id=a.user_id
    JOIN permit_types pt ON pt.permit_type_id=a.permit_type_id
    LEFT JOIN parking_zones z ON z.zone_id=a.zone_id
    JOIN vehicles v ON v.vehicle_id=a.vehicle_id
    ORDER BY a.application_date DESC
  `);
  res.json(result.rows);
});

app.patch("/api/admin/applications/:id/approve", auth, allow("admin"), async (req,res) => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const a = await client.query(`SELECT * FROM permit_applications WHERE application_id=$1 FOR UPDATE`, [req.params.id]);
    if (!a.rowCount) { await client.query("ROLLBACK"); return res.status(404).json({ message:"Application not found." });}
    const application = a.rows[0];
    if (application.status !== 'PENDING') { await client.query("ROLLBACK"); return res.status(409).json({ message:"Only pending applications can be approved." }); }
    await client.query(`UPDATE permit_applications SET status='APPROVED',decision_date=NOW(),rejection_reason=NULL WHERE application_id=$1`, [req.params.id]);
    const existing = await client.query(`SELECT permit_id FROM parking_permits WHERE application_id=$1`, [req.params.id]);
    if (!existing.rowCount) {
      await client.query(`UPDATE parking_permits SET status='REVOKED' WHERE user_id=$1 AND status='ACTIVE'`, [application.user_id]);
      await client.query(`INSERT INTO parking_permits(permit_id,permit_number,application_id,user_id,vehicle_id,permit_type_id,zone_id,start_date,expiry_date,status,qr_code) VALUES($1,$2,$3,$4,$5,$6,$7,CURRENT_DATE,CURRENT_DATE + INTERVAL '1 year','ACTIVE',$8)`, [id("PRM"),id("PRM"),req.params.id,application.user_id,application.vehicle_id,application.permit_type_id,application.zone_id,qr("PRM")]);
    }
    await client.query(`INSERT INTO notifications(notification_id,recipient_id,notification_title,message,notification_type,status) VALUES($1,$2,'Permit Approved',$3,'PERMIT','SENT')`, [id("NOTIF"),application.user_id,`Your application ${req.params.id} has been approved and a parking permit is now active.`]);
    await client.query("COMMIT");
    await logActivity(req.auth.userId,"APPROVE_APPLICATION",`Approved ${req.params.id}`);
    res.json({ message:"Application approved.", status:"APPROVED" });
  } catch (e) { await client.query("ROLLBACK"); console.error(e); res.status(500).json({ message:"Could not approve application." }); }
  finally { client.release(); }
});

app.patch("/api/admin/applications/:id/reject", auth, allow("admin"), async (req,res) => {
  const { reason } = req.body || {};
  if (!reason) return res.status(400).json({ message:"A rejection reason is required." });
  const result = await pool.query(`UPDATE permit_applications SET status='REJECTED',decision_date=NOW(),rejection_reason=$2 WHERE application_id=$1 AND status='PENDING' RETURNING *`, [req.params.id,reason]);
  if (!result.rowCount) return res.status(409).json({ message:"Only pending applications can be rejected." });
  await pool.query(`INSERT INTO notifications(notification_id,recipient_id,notification_title,message,notification_type,status) VALUES($1,$2,'Permit Application Rejected',$3,'PERMIT','SENT')`, [id("NOTIF"),result.rows[0].user_id,`Your application ${req.params.id} was rejected. Reason: ${reason}`]);
  await logActivity(req.auth.userId,"REJECT_APPLICATION",`Rejected ${req.params.id}`);
  res.json({ message:"Application rejected.", status:"REJECTED" });
});

app.get("/api/admin/permit-appeals", auth, allow("admin"), async (_req,res) => {
  const result=await pool.query(`
    SELECT pa.*,a.status AS application_status,a.rejection_reason,
      u.user_name,u.user_surname,u.user_email,pt.type_name,z.zone_name,
      v.licence_plate,v.vehicle_make,v.vehicle_model
    FROM permit_appeals pa
    JOIN permit_applications a ON a.application_id=pa.application_id
    JOIN users u ON u.user_id=pa.user_id
    JOIN permit_types pt ON pt.permit_type_id=a.permit_type_id
    LEFT JOIN parking_zones z ON z.zone_id=a.zone_id
    JOIN vehicles v ON v.vehicle_id=a.vehicle_id
    ORDER BY CASE WHEN pa.status='PENDING' THEN 0 ELSE 1 END,pa.submitted_at DESC
  `);
  res.json(result.rows);
});

app.patch("/api/admin/permit-appeals/:id/decision", auth, allow("admin"), async (req,res) => {
  const decision=String(req.body?.decision||"").toUpperCase();
  const note=String(req.body?.note||"").trim();
  if(!["APPROVED","REJECTED"].includes(decision))return res.status(400).json({message:"Choose whether to approve or reject this appeal."});
  if(decision==="REJECTED"&&!note)return res.status(400).json({message:"Provide a reason when rejecting an appeal."});
  if(note.length>2000)return res.status(400).json({message:"Decision notes must be 2,000 characters or fewer."});
  const client=await pool.connect();
  try{
    await client.query("BEGIN");
    const found=await client.query(`SELECT pa.*,a.status AS application_status,a.permit_type_id,a.vehicle_id,a.zone_id,a.user_id AS applicant_id FROM permit_appeals pa JOIN permit_applications a ON a.application_id=pa.application_id WHERE pa.appeal_id=$1 FOR UPDATE OF pa,a`,[req.params.id]);
    if(!found.rowCount){await client.query("ROLLBACK");return res.status(404).json({message:"Appeal not found."});}
    const appeal=found.rows[0];
    if(appeal.status!=="PENDING"){await client.query("ROLLBACK");return res.status(409).json({message:"This appeal has already been decided."});}
    await client.query(`UPDATE permit_appeals SET status=$2,decision_at=NOW(),reviewed_by=$3,decision_note=$4 WHERE appeal_id=$1`,[req.params.id,decision,req.auth.userId,note||null]);
    if(decision==="APPROVED"){
      await client.query(`UPDATE permit_applications SET status='APPROVED',decision_date=NOW(),rejection_reason=NULL,appeal_status='APPROVED' WHERE application_id=$1`,[appeal.application_id]);
      const existing=await client.query(`SELECT permit_id FROM parking_permits WHERE application_id=$1`,[appeal.application_id]);
      if(!existing.rowCount){
        await client.query(`UPDATE parking_permits SET status='REVOKED' WHERE user_id=$1 AND status='ACTIVE'`,[appeal.applicant_id]);
        const permitId=id("PRM");
        await client.query(`INSERT INTO parking_permits(permit_id,permit_number,application_id,user_id,vehicle_id,permit_type_id,zone_id,start_date,expiry_date,status,qr_code) VALUES($1,$2,$3,$4,$5,$6,$7,CURRENT_DATE,CURRENT_DATE + INTERVAL '1 year','ACTIVE',$8)`,[permitId,permitId,appeal.application_id,appeal.applicant_id,appeal.vehicle_id,appeal.permit_type_id,appeal.zone_id,qr("PRM")]);
      }
    }else{
      await client.query(`UPDATE permit_applications SET appeal_status='REJECTED' WHERE application_id=$1`,[appeal.application_id]);
    }
    await client.query(`INSERT INTO notifications(notification_id,recipient_id,notification_title,message,notification_type,status) VALUES($1,$2,$3,$4,'APPEAL','SENT')`,[id("NOTIF"),appeal.applicant_id,decision==="APPROVED"?"Permit appeal approved":"Permit appeal declined",decision==="APPROVED"?`Your appeal for application ${appeal.application_id} was approved. An active permit has been issued.`:`Your appeal for application ${appeal.application_id} was declined. ${note}`]);
    await client.query("COMMIT");
    await logActivity(req.auth.userId,"DECIDE_PERMIT_APPEAL",`${decision} appeal ${req.params.id}`);
    res.json({appealId:req.params.id,status:decision});
  }catch(e){await client.query("ROLLBACK");console.error("Permit appeal decision failed",e);res.status(500).json({message:"Could not save the appeal decision."});}
  finally{client.release();}
});

app.get("/api/visitor/registration", auth, allow("visitor"), async (req,res) => {
  const result = await pool.query(`
    SELECT vr.*, v.vehicle_id, v.licence_plate, v.vehicle_make, v.vehicle_model, v.vehicle_colour
    FROM visitor_registrations vr
    LEFT JOIN vehicles v ON v.vehicle_id=vr.vehicle_id
    WHERE vr.visitor_id=$1
    ORDER BY vr.visit_date DESC
    LIMIT 1
  `, [req.auth.userId]);
  res.json(result.rows[0] || null);
});

app.get("/api/visitor/reservations", auth, allow("visitor","admin"), async (req,res) => {
  const result = req.auth.role === "admin"
    ? await pool.query(`SELECT r.*,u.user_name||' '||u.user_surname AS visitor_name,v.licence_plate,b.bay_number,z.zone_name FROM visitor_reservations r JOIN users u ON u.user_id=r.visitor_id JOIN vehicles v ON v.vehicle_id=r.vehicle_id JOIN parking_bays b ON b.bay_id=r.bay_id JOIN parking_zones z ON z.zone_id=b.zone_id ORDER BY r.reservation_date DESC`)
    : await pool.query(`SELECT r.*,b.bay_number,z.zone_name,tp.temporary_permit_id,tp.qr_code FROM visitor_reservations r JOIN parking_bays b ON b.bay_id=r.bay_id JOIN parking_zones z ON z.zone_id=b.zone_id LEFT JOIN temporary_permits tp ON tp.reservation_id=r.reservation_id WHERE r.visitor_id=$1 ORDER BY r.reservation_date DESC`, [req.auth.userId]);
  res.json(result.rows);
});

app.post("/api/visitor/registrations", auth, allow("visitor"), async (req,res) => {
  const { fullName, idNumber, contactNumber, visitDate, vehicleRegistration, purposeOfVisit, vehicleMake, vehicleModel, vehicleColour } = req.body || {};
  if (!fullName || !visitDate || !vehicleRegistration) return res.status(400).json({ message:"Name, visit date and vehicle registration are required." });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const v = await client.query(`INSERT INTO vehicles(vehicle_id,owner_id,licence_plate,vehicle_make,vehicle_model,vehicle_colour,vehicle_type) VALUES($1,$2,$3,$4,$5,$6,'Visitor') ON CONFLICT(owner_id, licence_plate) DO UPDATE SET vehicle_make=EXCLUDED.vehicle_make,vehicle_model=EXCLUDED.vehicle_model,vehicle_colour=EXCLUDED.vehicle_colour RETURNING *`, [id("VEH"),req.auth.userId,vehicleRegistration.toUpperCase(),vehicleMake||"Unknown",vehicleModel||"Unknown",vehicleColour||null]);
    const registrationId = id("REG");
    await client.query(`INSERT INTO visitor_registrations(registration_id,visitor_id,full_name,id_number,contact_number,visit_date,vehicle_registration,vehicle_id,purpose_of_visit,status) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'APPROVED')`, [registrationId,req.auth.userId,fullName,idNumber||null,contactNumber||null,visitDate,vehicleRegistration.toUpperCase(),v.rows[0].vehicle_id,purposeOfVisit||null]);
    await client.query("COMMIT");
    await logActivity(req.auth.userId,"REGISTER_VISITOR",`Created ${registrationId}`);
    res.status(201).json({ registrationId, vehicleId:v.rows[0].vehicle_id });
  } catch(e) { await client.query("ROLLBACK"); console.error(e); res.status(500).json({ message:"Could not register visitor." }); }
  finally { client.release(); }
});

app.post("/api/visitor/reservations", auth, allow("visitor","admin"), async (req,res) => {
  const { registrationId, vehicleId, zoneId, arrivalTime, departureTime } = req.body || {};
  if (!registrationId || !vehicleId || !zoneId || !arrivalTime || !departureTime) return res.status(400).json({ message:"Registration, vehicle, zone and times are required." });
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const visitorId = req.auth.userId;
    const registration = await client.query(`SELECT registration_id,vehicle_id,status FROM visitor_registrations WHERE registration_id=$1 AND visitor_id=$2 FOR UPDATE`,[registrationId,visitorId]);
    if(!registration.rowCount){await client.query("ROLLBACK");return res.status(403).json({message:"The registration does not belong to this visitor."});}
    if(String(registration.rows[0].vehicle_id)!==String(vehicleId)){await client.query("ROLLBACK");return res.status(400).json({message:"The selected vehicle is not linked to this registration."});}
    const bay = await client.query(`SELECT b.* FROM parking_bays b WHERE b.zone_id=$1 AND b.status='AVAILABLE' AND NOT EXISTS (SELECT 1 FROM visitor_reservations r WHERE r.bay_id=b.bay_id AND r.status='CONFIRMED' AND r.arrival_time < $3 AND r.departure_time > $2) ORDER BY b.bay_number LIMIT 1 FOR UPDATE SKIP LOCKED`, [zoneId,arrivalTime,departureTime]);
    if (!bay.rowCount) { await client.query("ROLLBACK"); return res.status(409).json({ message:"No parking bay is available for the selected time." }); }
    const reservationId = id("RES");
    const referenceNumber = id("RES");
    await client.query(`INSERT INTO visitor_reservations(reservation_id,registration_id,visitor_id,vehicle_id,bay_id,reference_number,reservation_date,arrival_time,departure_time,status) VALUES($1,$2,$3,$4,$5,$6,NOW(),$7,$8,'CONFIRMED')`, [reservationId,registrationId,visitorId,vehicleId,bay.rows[0].bay_id,referenceNumber,arrivalTime,departureTime]);
    await client.query(`UPDATE parking_bays SET status='RESERVED' WHERE bay_id=$1`, [bay.rows[0].bay_id]);
    await client.query(`INSERT INTO temporary_permits(temporary_permit_id,reservation_id,reference_number,valid_from,valid_until,status,qr_code) VALUES($1,$2,$3,$4,$5,'ACTIVE',$6)`, [id("TMP"),reservationId,referenceNumber,arrivalTime,departureTime,qr("TMP")]);
    await client.query(`INSERT INTO notifications(notification_id,recipient_id,notification_title,message,notification_type,status) VALUES($1,$2,'Reservation Confirmed',$3,'RESERVATION','SENT')`, [id("NOTIF"),visitorId,`Your reservation ${referenceNumber} has been confirmed. Assigned bay: ${bay.rows[0].bay_number}.`]);
    await client.query("COMMIT");
    await logActivity(req.auth.userId,"CREATE_RESERVATION",`Created ${referenceNumber}`);
    res.status(201).json({ reservationId, referenceNumber, bayId:bay.rows[0].bay_id, bayNumber:bay.rows[0].bay_number });
  } catch(e) { await client.query("ROLLBACK"); console.error(e); res.status(500).json({ message:"Could not create reservation." }); }
  finally { client.release(); }
});

app.post("/api/visitor/reservations/:id/cancel", auth, allow("visitor","admin"), async (req,res) => {
  const r = await pool.query(`SELECT * FROM visitor_reservations WHERE reservation_id=$1`, [req.params.id]);
  if (!r.rowCount) return res.status(404).json({ message:"Reservation not found." });
  if (req.auth.role !== "admin" && r.rows[0].visitor_id !== req.auth.userId) return res.status(403).json({ message:"Not allowed." });
  await pool.query(`UPDATE visitor_reservations SET status='CANCELLED' WHERE reservation_id=$1`, [req.params.id]);
  await pool.query(`UPDATE parking_bays SET status='AVAILABLE' WHERE bay_id=$1`, [r.rows[0].bay_id]);
  await pool.query(`UPDATE temporary_permits SET status='CANCELLED' WHERE reservation_id=$1`, [req.params.id]);
  await logActivity(req.auth.userId,"CANCEL_RESERVATION",`Cancelled ${req.params.id}`);
  res.json({ message:"Reservation cancelled." });
});

app.get("/api/visitor/permit", auth, allow("visitor"), async (req,res) => {
  const result = await pool.query(`SELECT tp.*,r.reference_number,r.arrival_time,r.departure_time,b.bay_number,z.zone_name,v.licence_plate,u.user_name,u.user_surname FROM temporary_permits tp JOIN visitor_reservations r ON r.reservation_id=tp.reservation_id JOIN parking_bays b ON b.bay_id=r.bay_id JOIN parking_zones z ON z.zone_id=b.zone_id JOIN vehicles v ON v.vehicle_id=r.vehicle_id JOIN users u ON u.user_id=r.visitor_id WHERE r.visitor_id=$1 ORDER BY tp.issue_date DESC LIMIT 1`, [req.auth.userId]);
  res.json(result.rows[0] || null);
});

async function addLocationAccess(permit, locationId) {
  if (!locationId) return { ...permit, location_access:"NOT_CHECKED" };
  const locationResult = await pool.query(`SELECT l.location_id,l.location_name,l.access_level,l.required_permit_type,z.zone_id,z.zone_name AS checked_zone_name,z.capacity AS zone_capacity,z.occupancy_tracking_enabled
    FROM campus_parking_locations l LEFT JOIN parking_zones z ON z.campus_location_id=l.location_id AND z.status='ACTIVE'
    WHERE l.location_id=$1 AND l.status='ACTIVE'`, [locationId]);
  if (!locationResult.rowCount) return { ...permit, location_access:"UNKNOWN_LOCATION" };
  const location = locationResult.rows[0];
  const accessLevel=String(location.access_level||"GENERAL").toUpperCase();
  const holderRole=String(permit.holder_role||"visitor").toUpperCase();
  const actualType=String(permit.permit_type_id||permit.type_name||"").toUpperCase();
  const requiredLocationType=String(location.required_permit_type||"").toUpperCase();
  let allowed=accessLevel==="GENERAL"||accessLevel==="ANY"||accessLevel===holderRole||(accessLevel==="EXECUTIVE"&&holderRole==="STAFF");
  if(requiredLocationType&&requiredLocationType!==actualType)allowed=false;
  if (permit.permit_category === "GUEST VISIT" && permit.parking_location_id !== locationId) allowed = false;
  const rules = await pool.query(`SELECT access_level,required_permit_type FROM parking_restrictions
    WHERE status='ACTIVE' AND (campus_location_id=$1 OR zone_id=$2)
      AND (start_time IS NULL OR start_time<=(NOW() AT TIME ZONE 'Africa/Johannesburg')::time)
      AND (end_time IS NULL OR end_time>=(NOW() AT TIME ZONE 'Africa/Johannesburg')::time)`, [locationId,location.zone_id]);
  for (const rule of rules.rows) {
    const level = String(rule.access_level || "GENERAL").toUpperCase();
    const requiredType = String(rule.required_permit_type || "").toUpperCase();
    if ((level !== "GENERAL" && level !== "ANY" && level !== holderRole) || (requiredType && requiredType !== actualType)) allowed = false;
  }
  let activeSession=null;
  if(permit.permit_id&&permit.permit_category==="PARKING") {
    const session=await pool.query(`SELECT session_id,zone_id,campus_location_id,entry_at,status FROM parking_sessions WHERE (permit_id=$1 OR vehicle_id=$2) AND status='ACTIVE' ORDER BY entry_at DESC LIMIT 1`,[permit.permit_id,permit.vehicle_id||null]);
    activeSession=session.rows[0]||null;
  }
  return { ...permit, checked_location:location.location_name, checked_zone_id:location.zone_id, checked_zone_name:location.checked_zone_name,
    zone_capacity:location.zone_capacity,occupancy_tracking_enabled:Boolean(location.occupancy_tracking_enabled),active_session:activeSession,
    location_access:allowed?"ALLOWED":"RESTRICTED" };
}

app.get("/api/parking/sessions/my", auth, allow("student","staff"), async (req,res) => {
  await refreshGuestReservationStates();
  const active=await pool.query(`SELECT s.session_id,s.entry_at,s.licence_plate,s.campus_location_id,s.zone_id,
      l.map_number,l.location_name,z.zone_name
    FROM parking_sessions s JOIN campus_parking_locations l ON l.location_id=s.campus_location_id
    JOIN parking_zones z ON z.zone_id=s.zone_id
    WHERE s.user_id=$1 AND s.status='ACTIVE' ORDER BY s.entry_at DESC LIMIT 1`,[req.auth.userId]);
  if(active.rowCount)return res.json({activeSession:active.rows[0],options:[]});

  const permits=await pool.query(`SELECT p.permit_id,p.permit_number,p.status,p.start_date,p.expiry_date,p.user_id,p.vehicle_id,p.permit_type_id,
      u.role AS holder_role,v.licence_plate,pt.type_name
    FROM parking_permits p JOIN users u ON u.user_id=p.user_id JOIN vehicles v ON v.vehicle_id=p.vehicle_id
    JOIN permit_types pt ON pt.permit_type_id=p.permit_type_id
    WHERE p.user_id=$1 AND p.status='ACTIVE'
      AND (NOW() AT TIME ZONE 'Africa/Johannesburg')::date BETWEEN (p.start_date AT TIME ZONE 'Africa/Johannesburg')::date AND (p.expiry_date AT TIME ZONE 'Africa/Johannesburg')::date
    ORDER BY p.issue_date DESC`,[req.auth.userId]);
  const locations=await pool.query(`SELECT l.location_id,l.map_number,l.location_name,l.access_note,l.access_level,
      z.zone_id,z.zone_name,z.capacity,z.status AS zone_status,
      (SELECT COUNT(*)::int FROM parking_sessions s WHERE s.zone_id=z.zone_id AND s.status='ACTIVE') AS occupied
    FROM campus_parking_locations l JOIN parking_zones z ON z.campus_location_id=l.location_id
    WHERE l.status='ACTIVE' AND z.status='ACTIVE' ORDER BY l.map_number`);
  const options=[];
  for(const location of locations.rows){
    const eligible=[];
    for(const permit of permits.rows){
      const access=await addLocationAccess({...permit,permit_category:"PARKING"},location.location_id);
      if(access.location_access==="ALLOWED")eligible.push({permit_id:permit.permit_id,permit_number:permit.permit_number,type_name:permit.type_name,vehicle_id:permit.vehicle_id,licence_plate:permit.licence_plate});
    }
    if(eligible.length)options.push({...location,occupied:Number(location.occupied),available:Math.max(0,Number(location.capacity)-Number(location.occupied)),eligiblePermits:eligible});
  }
  res.json({activeSession:null,options});
});

app.post("/api/parking/sessions/my/check-in", auth, allow("student","staff"), async (req,res) => {
  const {permitId,locationId}=req.body||{};
  if(!permitId||!locationId)return res.status(400).json({message:"Choose an active permit and an allowed parking area."});
  const client=await pool.connect();
  try{
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))",[req.auth.userId]);
    const found=await client.query(`SELECT p.permit_id,p.permit_number,p.status,p.start_date,p.expiry_date,p.user_id,p.vehicle_id,p.permit_type_id,
        u.role AS holder_role,v.licence_plate,pt.type_name
      FROM parking_permits p JOIN users u ON u.user_id=p.user_id JOIN vehicles v ON v.vehicle_id=p.vehicle_id
      JOIN permit_types pt ON pt.permit_type_id=p.permit_type_id
      WHERE p.permit_id=$1 AND p.user_id=$2 AND p.status='ACTIVE'
        AND (NOW() AT TIME ZONE 'Africa/Johannesburg')::date BETWEEN (p.start_date AT TIME ZONE 'Africa/Johannesburg')::date AND (p.expiry_date AT TIME ZONE 'Africa/Johannesburg')::date
      LIMIT 1 FOR UPDATE OF p`,[permitId,req.auth.userId]);
    if(!found.rowCount){await client.query("ROLLBACK");return res.status(403).json({message:"An active permit for your account was not found."});}
    const permit={...found.rows[0],permit_category:"PARKING"};
    const access=await addLocationAccess(permit,locationId);
    if(access.location_access!=="ALLOWED"){await client.query("ROLLBACK");return res.status(403).json({message:"Your permit does not allow parking in this area."});}
    const zone=await client.query(`SELECT z.zone_id,z.zone_name,z.capacity FROM parking_zones z JOIN campus_parking_locations l ON l.location_id=z.campus_location_id WHERE l.location_id=$1 AND z.status='ACTIVE' AND l.status='ACTIVE' FOR UPDATE OF z`,[locationId]);
    if(!zone.rowCount){await client.query("ROLLBACK");return res.status(404).json({message:"The selected parking area is not active."});}
    const current=await client.query(`SELECT session_id,campus_location_id FROM parking_sessions WHERE user_id=$1 AND status='ACTIVE' FOR UPDATE`,[req.auth.userId]);
    if(current.rowCount){await client.query("ROLLBACK");return res.status(409).json({message:"You already have an active parking session. Check out before starting another."});}
    const count=await client.query(`SELECT COUNT(*)::int AS active FROM parking_sessions WHERE zone_id=$1 AND status='ACTIVE'`,[zone.rows[0].zone_id]);
    if(Number(count.rows[0].active)>=Number(zone.rows[0].capacity)){await client.query("ROLLBACK");return res.status(409).json({message:"This parking area is at its recorded capacity."});}
    const session=await client.query(`INSERT INTO parking_sessions(session_id,permit_id,permit_reference,user_id,vehicle_id,zone_id,campus_location_id,licence_plate)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING session_id,entry_at,status`,[id("PARKSESSION"),permit.permit_id,permit.permit_number,req.auth.userId,permit.vehicle_id,zone.rows[0].zone_id,locationId,permit.licence_plate]);
    await client.query("COMMIT");
    await logActivity(req.auth.userId,"SELF_CHECK_IN",`Started parking session for ${permit.licence_plate} in ${zone.rows[0].zone_name}`);
    res.status(201).json({...session.rows[0],zone_name:zone.rows[0].zone_name,location_id:locationId,licence_plate:permit.licence_plate});
  }catch(error){await client.query("ROLLBACK");console.error("Self-service parking check-in failed",error);res.status(500).json({message:"Could not start the parking session."});}
  finally{client.release();}
});

app.post("/api/parking/sessions/my/check-out", auth, allow("student","staff"), async (req,res) => {
  const client=await pool.connect();
  try{
    await client.query("BEGIN");
    const session=await client.query(`SELECT s.session_id,s.licence_plate,s.zone_id,z.zone_name FROM parking_sessions s
      JOIN parking_zones z ON z.zone_id=s.zone_id WHERE s.user_id=$1 AND s.status='ACTIVE' FOR UPDATE OF s`,[req.auth.userId]);
    if(!session.rowCount){await client.query("ROLLBACK");return res.status(404).json({message:"You do not have an active parking session."});}
    const updated=await client.query(`UPDATE parking_sessions SET status='COMPLETED',exit_at=NOW() WHERE session_id=$1 RETURNING exit_at,status`,[session.rows[0].session_id]);
    await client.query("COMMIT");
    await logActivity(req.auth.userId,"SELF_CHECK_OUT",`Ended parking session for ${session.rows[0].licence_plate} from ${session.rows[0].zone_name}`);
    res.json({...updated.rows[0],zone_name:session.rows[0].zone_name,licence_plate:session.rows[0].licence_plate});
  }catch(error){await client.query("ROLLBACK");console.error("Self-service parking check-out failed",error);res.status(500).json({message:"Could not end the parking session."});}
  finally{client.release();}
});

app.get("/api/security/permit/:reference", auth, allow("security","admin"), async (req,res) => {
  await refreshGuestReservationStates();
  const reference = String(req.params.reference || "").trim();
  const permanent = await pool.query(`
    SELECT p.permit_id,p.permit_number,p.status,p.start_date,p.expiry_date,p.qr_code,
      (p.status='ACTIVE' AND (NOW() AT TIME ZONE 'Africa/Johannesburg')::date BETWEEN (p.start_date AT TIME ZONE 'Africa/Johannesburg')::date AND (p.expiry_date AT TIME ZONE 'Africa/Johannesburg')::date) AS valid_now,
      u.user_name||' '||u.user_surname AS owner_name,u.role AS holder_role,p.permit_type_id,
      v.licence_plate,v.vehicle_make,v.vehicle_model,v.vehicle_colour,
      z.zone_name,pt.type_name, 'PARKING' AS permit_category
    FROM parking_permits p
    JOIN users u ON u.user_id=p.user_id
    JOIN vehicles v ON v.vehicle_id=p.vehicle_id
    LEFT JOIN parking_zones z ON z.zone_id=p.zone_id
    JOIN permit_types pt ON pt.permit_type_id=p.permit_type_id
    WHERE p.permit_number=$1 OR p.qr_code=$1
    LIMIT 1
  `,[reference]);
  if (permanent.rowCount) return res.json(await addLocationAccess(permanent.rows[0],req.query.locationId));

  const temporary = await pool.query(`
    SELECT tp.temporary_permit_id AS permit_id,tp.reference_number AS permit_number,tp.status,
      tp.valid_from AS start_date,tp.valid_until AS expiry_date,tp.qr_code,
      (tp.status='ACTIVE' AND NOW() BETWEEN tp.valid_from AND tp.valid_until) AS valid_now,
      u.user_name||' '||u.user_surname AS owner_name,'visitor' AS holder_role,
      v.licence_plate,v.vehicle_make,v.vehicle_model,v.vehicle_colour,
      'PT-TEMP' AS permit_type_id,z.zone_name,'Visitor Temporary' AS type_name,'VISITOR' AS permit_category,
      r.reservation_id,r.bay_id,b.bay_number
    FROM temporary_permits tp
    JOIN visitor_reservations r ON r.reservation_id=tp.reservation_id
    JOIN users u ON u.user_id=r.visitor_id
    JOIN vehicles v ON v.vehicle_id=r.vehicle_id
    JOIN parking_bays b ON b.bay_id=r.bay_id
    JOIN parking_zones z ON z.zone_id=b.zone_id
    WHERE tp.reference_number=$1 OR tp.qr_code=$1
    LIMIT 1
  `,[reference]);
  if (temporary.rowCount) return res.json(await addLocationAccess(temporary.rows[0],req.query.locationId));

  const guest = await pool.query(`
    SELECT g.guest_visit_id AS permit_id,g.reference_number AS permit_number,g.status,
      (g.visit_date + g.arrival_time) AS start_date,(g.visit_date + g.departure_time) AS expiry_date,
      g.pass_token AS qr_code,(g.status='APPROVED' AND (CURRENT_TIMESTAMP AT TIME ZONE 'Africa/Johannesburg') BETWEEN g.visit_date + g.arrival_time AND g.visit_date + g.departure_time) AS valid_now,
      g.full_name AS owner_name,g.vehicle_registration AS licence_plate,g.purpose_of_visit AS type_name,'visitor' AS holder_role,
      'PT-TEMP' AS permit_type_id,g.parking_location_id,'GUEST VISIT' AS permit_category,
      l.location_name AS zone_name,b.bay_number AS bay_number,r.reservation_id,r.status AS reservation_status,
      b.slot_source,b.physical_location_confirmed
    FROM guest_visits g LEFT JOIN campus_parking_locations l ON l.location_id=g.parking_location_id
    LEFT JOIN LATERAL (SELECT * FROM guest_parking_reservations r WHERE r.guest_visit_id=g.guest_visit_id ORDER BY r.created_at DESC LIMIT 1) r ON TRUE
    LEFT JOIN parking_bays b ON b.bay_id=r.bay_id
    WHERE g.reference_number=$1 OR g.pass_token=$1 LIMIT 1
  `, [reference]);
  res.json(guest.rowCount?await addLocationAccess(guest.rows[0],req.query.locationId):null);
});

app.post("/api/security/zone-sessions/check-in", auth, allow("security","admin"), async (req,res) => {
  const {reference,locationId}=req.body||{};
  if(!reference||!locationId)return res.status(400).json({message:"Permit QR/reference and parking area are required."});
  const client=await pool.connect();
  try {
    await client.query("BEGIN");
    const found=await client.query(`SELECT p.permit_id,p.permit_number,p.qr_code,p.status,p.start_date,p.expiry_date,p.user_id,p.vehicle_id,p.permit_type_id,
        u.role AS holder_role,u.user_name||' '||u.user_surname AS owner_name,v.licence_plate
      FROM parking_permits p JOIN users u ON u.user_id=p.user_id JOIN vehicles v ON v.vehicle_id=p.vehicle_id
      WHERE (p.permit_number=$1 OR p.qr_code=$1) AND p.status='ACTIVE'
        AND (NOW() AT TIME ZONE 'Africa/Johannesburg')::date BETWEEN (p.start_date AT TIME ZONE 'Africa/Johannesburg')::date AND (p.expiry_date AT TIME ZONE 'Africa/Johannesburg')::date
      LIMIT 1 FOR UPDATE OF p`,[String(reference).trim()]);
    if(!found.rowCount){await client.query("ROLLBACK");return res.status(404).json({message:"An active permanent permit was not found for this pass."});}
    const permit={...found.rows[0],permit_category:"PARKING"};
    const access=await addLocationAccess(permit,locationId);
    if(access.location_access!=="ALLOWED"){await client.query("ROLLBACK");return res.status(403).json({message:"This permit is not allowed in the selected parking area."});}
    if(!access.occupancy_tracking_enabled){await client.query("ROLLBACK");return res.status(409).json({message:"Gate session tracking has not been enabled for this zone. Ask the administrator to enable it after the zone occupancy baseline is clear."});}
    const zone=await client.query(`SELECT zone_id,capacity FROM parking_zones WHERE campus_location_id=$1 AND status='ACTIVE' FOR UPDATE`,[locationId]);
    if(!zone.rowCount){await client.query("ROLLBACK");return res.status(409).json({message:"This mapped parking area does not have an active zone."});}
    const current=await client.query(`SELECT session_id,zone_id,campus_location_id,entry_at FROM parking_sessions WHERE vehicle_id=$1 AND status='ACTIVE' FOR UPDATE`,[permit.vehicle_id]);
    if(current.rowCount){if(current.rows[0].campus_location_id===locationId){await client.query("COMMIT");return res.json({status:"ACTIVE",session_id:current.rows[0].session_id,already_checked_in:true});}await client.query("ROLLBACK");return res.status(409).json({message:"This vehicle already has an active parking session. Check it out from its current zone first."});}
    const count=await client.query(`SELECT COUNT(*)::int AS active FROM parking_sessions WHERE zone_id=$1 AND status='ACTIVE'`,[zone.rows[0].zone_id]);
    if(Number(count.rows[0].active)>=Number(zone.rows[0].capacity)){await client.query("ROLLBACK");return res.status(409).json({message:"This parking zone has reached its declared capacity."});}
    const session=await client.query(`INSERT INTO parking_sessions(session_id,permit_id,permit_reference,user_id,vehicle_id,zone_id,campus_location_id,licence_plate,entry_officer)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING session_id,entry_at,status`,[id("PARKSESSION"),permit.permit_id,permit.permit_number,permit.user_id,permit.vehicle_id,zone.rows[0].zone_id,locationId,permit.licence_plate,req.auth.userId]);
    await client.query("COMMIT");
    await logActivity(req.auth.userId,"CHECK_IN_VEHICLE",`Checked in ${permit.licence_plate} to ${access.checked_zone_name}`);
    res.status(201).json({...session.rows[0],zone_name:access.checked_zone_name,licence_plate:permit.licence_plate});
  } catch(error){await client.query("ROLLBACK");console.error("Member vehicle check-in failed",error);res.status(409).json({message:"Could not check in this vehicle. Check for an existing active session."});}
  finally{client.release();}
});

app.post("/api/security/zone-sessions/check-out", auth, allow("security","admin"), async (req,res) => {
  const {reference,locationId}=req.body||{};
  if(!reference||!locationId)return res.status(400).json({message:"Permit QR/reference and parking area are required."});
  const client=await pool.connect();
  try {
    await client.query("BEGIN");
    const permit=await client.query(`SELECT p.permit_id,p.vehicle_id,p.permit_number FROM parking_permits p WHERE p.permit_number=$1 OR p.qr_code=$1 LIMIT 1`,[String(reference).trim()]);
    if(!permit.rowCount){await client.query("ROLLBACK");return res.status(404).json({message:"Permit record was not found."});}
    const session=await client.query(`SELECT s.session_id,s.campus_location_id,s.licence_plate,s.zone_id,z.zone_name FROM parking_sessions s JOIN parking_zones z ON z.zone_id=s.zone_id WHERE s.vehicle_id=$1 AND s.status='ACTIVE' FOR UPDATE OF s`,[permit.rows[0].vehicle_id]);
    if(!session.rowCount){await client.query("ROLLBACK");return res.status(404).json({message:"This vehicle has no active gate session."});}
    if(session.rows[0].campus_location_id!==locationId){await client.query("ROLLBACK");return res.status(403).json({message:"Select the parking zone where this vehicle entered."});}
    const updated=await client.query(`UPDATE parking_sessions SET status='COMPLETED',exit_at=NOW(),exit_officer=$2 WHERE session_id=$1 RETURNING session_id,exit_at,status`,[session.rows[0].session_id,req.auth.userId]);
    await client.query("COMMIT");
    await logActivity(req.auth.userId,"CHECK_OUT_VEHICLE",`Checked out ${session.rows[0].licence_plate} from ${session.rows[0].zone_name}`);
    res.json({...updated.rows[0],zone_name:session.rows[0].zone_name,licence_plate:session.rows[0].licence_plate});
  } catch(error){await client.query("ROLLBACK");console.error("Member vehicle check-out failed",error);res.status(500).json({message:"Could not check out this vehicle."});}
  finally{client.release();}
});

app.get("/api/security/search", auth, allow("security","admin"), async (req,res) => {
  const plate = String(req.query.plate || "").trim().toUpperCase();
  if (!plate) return res.status(400).json({ message:"Licence plate is required." });
  const result = await pool.query(`SELECT v.*,u.user_name||' '||u.user_surname AS owner_name,p.permit_number,p.status AS permit_status,p.start_date,p.expiry_date,(p.status='ACTIVE' AND CURRENT_DATE BETWEEN p.start_date AND p.expiry_date) AS permit_valid_now,z.zone_name,pt.type_name FROM vehicles v LEFT JOIN users u ON u.user_id=v.owner_id LEFT JOIN parking_permits p ON p.vehicle_id=v.vehicle_id AND p.status IN ('ACTIVE','EXPIRED','REVOKED','CANCELLED') LEFT JOIN parking_zones z ON z.zone_id=p.zone_id LEFT JOIN permit_types pt ON pt.permit_type_id=p.permit_type_id WHERE upper(v.licence_plate)=upper($1)`, [plate]);
  res.json(result.rows[0] || null);
});

app.post("/api/security/violations", auth, allow("security","admin"), async (req,res) => {
  const { vehicleId, licencePlate, permitId, bayId, violationType, location, description } = req.body || {};
  if ((!vehicleId && !licencePlate) || !violationType) return res.status(400).json({ message:"Vehicle and violation type are required." });
  let resolvedVehicleId = vehicleId;
  if (!resolvedVehicleId) {
    const v = await pool.query(`SELECT vehicle_id FROM vehicles WHERE upper(licence_plate)=upper($1) LIMIT 1`, [licencePlate]);
    if (!v.rowCount) return res.status(404).json({ message:"Vehicle not found." });
    resolvedVehicleId = v.rows[0].vehicle_id;
  }
  const result = await pool.query(`INSERT INTO parking_violations(violation_id,vehicle_id,permit_id,bay_id,recorded_by,violation_type,location,description) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`, [id("VIO"),resolvedVehicleId,permitId||null,bayId||null,req.auth.userId,violationType,location||null,description||null]);
  await logActivity(req.auth.userId,"RECORD_VIOLATION",`Recorded ${result.rows[0].violation_id}`);
  res.status(201).json(result.rows[0]);
});

app.post("/api/security/violations/:id/evidence", auth, allow("security","admin"), upload.single("file"), async (req,res) => {
  const description = req.body?.description || null;
  const evidenceType = req.body?.evidenceType || "PHOTO";
  const filePath = req.file ? `/uploads/${req.file.filename}` : (req.body?.filePath || null);
  const violation = await pool.query(`SELECT violation_id FROM parking_violations WHERE violation_id=$1`, [req.params.id]);
  if (!violation.rowCount) return res.status(404).json({ message:"Violation not found." });
  if (!filePath && !description) return res.status(400).json({ message:"Evidence file or description is required." });
  const result = await pool.query(`INSERT INTO evidence(evidence_id,violation_id,evidence_type,file_path,description) VALUES($1,$2,$3,$4,$5) RETURNING *`, [id("EVD"),req.params.id,evidenceType,filePath,description]);
  await logActivity(req.auth.userId,"CAPTURE_EVIDENCE",`Added evidence to ${req.params.id}`);
  res.status(201).json(result.rows[0]);
});

app.post("/api/security/violations/:id/fine", auth, allow("security","admin"), async (req,res) => {
  const { fineType="STANDARD", amount=250, dueDate } = req.body || {};
  const v = await pool.query(`SELECT pv.*,v.owner_id FROM parking_violations pv JOIN vehicles v ON v.vehicle_id=pv.vehicle_id WHERE pv.violation_id=$1`, [req.params.id]);
  if (!v.rowCount) return res.status(404).json({ message:"Violation not found." });
  const existingFine = await pool.query(`SELECT fine_id FROM fines WHERE violation_id=$1`, [req.params.id]);
  if (existingFine.rowCount) return res.status(409).json({ message:"A fine has already been issued for this violation." });
  const fineId = id("FINE"), reference = id("FIN");
  const result = await pool.query(`INSERT INTO fines(fine_id,fine_reference,violation_id,user_id,fine_type,amount,due_date,status) VALUES($1,$2,$3,$4,$5,$6,COALESCE($7::date,CURRENT_DATE + INTERVAL '30 days'),'UNPAID') RETURNING *`, [fineId,reference,req.params.id,v.rows[0].owner_id,fineType,amount,dueDate||null]);
  await pool.query(`INSERT INTO notifications(notification_id,recipient_id,notification_title,message,notification_type,status) VALUES($1,$2,'Parking Fine Issued',$3,'FINE','SENT')`, [id("NOTIF"),v.rows[0].owner_id,`Fine ${reference} for R${amount} has been issued.`]);
  res.status(201).json(result.rows[0]);
});

app.get("/api/admin/violations", auth, allow("admin"), async (_req,res) => {
  const result=await pool.query(`
    SELECT pv.*,v.licence_plate,u.user_name||' '||u.user_surname AS officer_name,
      f.fine_reference,f.amount AS fine_amount,f.status AS fine_status
    FROM parking_violations pv
    JOIN vehicles v ON v.vehicle_id=pv.vehicle_id
    JOIN users u ON u.user_id=pv.recorded_by
    LEFT JOIN fines f ON f.violation_id=pv.violation_id
    ORDER BY pv.date_time DESC
  `);
  res.json(result.rows);
});

app.get("/api/fines/my", auth, async (req,res) => {
  const result = await pool.query(`SELECT f.*,v.violation_type,v.date_time,v.location,p.payment_reference,p.status AS payment_status FROM fines f JOIN parking_violations v ON v.violation_id=f.violation_id LEFT JOIN payments p ON p.fine_id=f.fine_id WHERE f.user_id=$1 ORDER BY f.issue_date DESC`, [req.auth.userId]);
  res.json(result.rows);
});

app.post("/api/fines/:id/pay", auth, async (req,res) => {
  const paymentMethod = "SANDBOX_DEMO";
  const result = await pool.query(`SELECT * FROM fines WHERE fine_id=$1 AND user_id=$2`, [req.params.id,req.auth.userId]);
  if (!result.rowCount) return res.status(404).json({ message:"Fine not found." });
  const fine = result.rows[0];
  if (fine.status === 'PAID' || fine.status === 'DEMO_PAID') return res.status(409).json({ message:"This fine has already been processed in this demo." });
  const reference = id("PAY");
  await pool.query(`INSERT INTO payments(payment_id,fine_id,amount,payment_date,payment_method,payment_reference,status) VALUES($1,$2,$3,NOW(),$4,$5,'DEMO_COMPLETED')`, [id("PAYMENT"),fine.fine_id,fine.amount,paymentMethod,reference]);
  await pool.query(`UPDATE fines SET status='DEMO_PAID' WHERE fine_id=$1`, [fine.fine_id]);
  await pool.query(`INSERT INTO notifications(notification_id,recipient_id,notification_title,message,notification_type,status) VALUES($1,$2,'Demo Payment Recorded',$3,'PAYMENT','SENT')`, [id("NOTIF"),req.auth.userId,`Demo payment ${reference} was simulated for fine ${fine.fine_reference}. No money was collected.`]);
  await logActivity(req.auth.userId,"SIMULATE_FINE_PAYMENT",`Simulated ${fine.fine_reference}; no money collected`);
  res.json({ status:"DEMO_PAID", paymentReference:reference, amount:fine.amount, message:"Demo only: no money was collected." });
});

app.get("/api/notifications", auth, async (req,res) => {
  const result = await pool.query(`SELECT * FROM notifications WHERE recipient_id=$1 ORDER BY created_at DESC`, [req.auth.userId]);
  res.json(result.rows);
});

app.patch("/api/notifications/:id/read", auth, async (req,res) => {
  const result = await pool.query(`UPDATE notifications SET is_read=true,status='READ' WHERE notification_id=$1 AND recipient_id=$2 RETURNING *`, [req.params.id,req.auth.userId]);
  if (!result.rowCount) return res.status(404).json({ message:"Notification not found." });
  res.json(result.rows[0]);
});

app.get("/api/admin/notifications", auth, allow("admin"), async (_req,res) => {
  const result=await pool.query(`SELECT n.*,u.user_name||' '||u.user_surname AS recipient_name,u.user_email FROM notifications n JOIN users u ON u.user_id=n.recipient_id ORDER BY n.created_at DESC LIMIT 100`);
  res.json(result.rows);
});

app.post("/api/admin/notifications", auth, allow("admin"), async (req,res) => {
  const { recipientId,title,message,notificationType="ANNOUNCEMENT",deliveryMethod="IN_APP" }=req.body||{};
  if(!recipientId||!title||!message)return res.status(400).json({message:"Recipient, title and message are required."});
  const result=await pool.query(`INSERT INTO notifications(notification_id,recipient_id,delivery_method,notification_title,message,notification_type,status,sent_at) VALUES($1,$2,$3,$4,$5,$6,'SENT',NOW()) RETURNING *`,[id("NOTIF"),recipientId,deliveryMethod,title,message,notificationType]);
  await logActivity(req.auth.userId,"SEND_NOTIFICATION",`Sent notification to ${recipientId}`);
  res.status(201).json(result.rows[0]);
});

app.get("/api/admin/users", auth, allow("admin"), async (_req,res) => {
  const result=await pool.query(`SELECT user_id,user_name,user_surname,user_email,role,status,created_at FROM users ORDER BY created_at DESC`);
  res.json(result.rows);
});

app.patch("/api/admin/users/:id", auth, allow("admin"), async (req,res) => {
  const { status }=req.body||{};
  if(!["ACTIVE","INACTIVE","SUSPENDED"].includes(status))return res.status(400).json({message:"Invalid user status."});
  const result=await pool.query(`UPDATE users SET status=$2 WHERE user_id=$1 RETURNING user_id,status`,[req.params.id,status]);
  if(!result.rowCount)return res.status(404).json({message:"User not found."});
  await logActivity(req.auth.userId,"UPDATE_USER_STATUS",`Updated ${req.params.id} to ${status}`);
  res.json(result.rows[0]);
});

app.get("/api/admin/config", auth, allow("admin"), async (_req,res) => {
  const result = await pool.query(`SELECT * FROM system_configuration ORDER BY setting_name`);
  res.json(result.rows);
});

app.patch("/api/admin/config/:id", auth, allow("admin"), async (req,res) => {
  const { settingValue } = req.body || {};
  const result = await pool.query(`UPDATE system_configuration SET setting_value=$2,last_updated=NOW(),updated_by=$3 WHERE configuration_id=$1 RETURNING *`, [req.params.id,settingValue,req.auth.userId]);
  if (!result.rowCount) return res.status(404).json({ message:"Configuration not found." });
  await logActivity(req.auth.userId,"UPDATE_CONFIGURATION",`Updated ${result.rows[0].setting_name}`);
  res.json(result.rows[0]);
});

app.get("/api/admin/activity", auth, allow("admin"), async (_req,res) => {
  const result = await pool.query(`SELECT a.*,u.user_name||' '||u.user_surname AS user_name FROM activity_logs a LEFT JOIN users u ON u.user_id=a.user_id ORDER BY a.timestamp DESC LIMIT 100`);
  res.json(result.rows);
});

app.use("/api", (req,res) => res.status(404).json({message:`API route ${req.method} ${req.originalUrl} was not found. Confirm the app and API are using the same project version and restart the API server.`}));

const reservationSweep=setInterval(()=>refreshGuestReservationStates().catch(error=>console.error("Visitor reservation status refresh failed",error)),60_000);
reservationSweep.unref();
createPermitExpiryReminders().catch(error=>console.error("Permit expiry reminder refresh failed",error));
const permitReminderSweep=setInterval(()=>createPermitExpiryReminders().catch(error=>console.error("Permit expiry reminder refresh failed",error)),60*60_000);
permitReminderSweep.unref();
app.listen(PORT, "0.0.0.0", () => console.log(`USPMS API listening on port ${PORT}`));
