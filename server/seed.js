import "./config.js";
import pg from "pg";
import bcrypt from "bcryptjs";

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

const accounts = [
  { id: "STU-2024-0441", name: "Thabo", surname: "Mokoena", email: "student@ufs.ac.za", phone: "0634567890", role: "student", password: "password", studentNumber: "2019123456", faculty: "Natural & Agricultural Sciences" },
  { id: "STA-2024-001", name: "Nomsa", surname: "Khumalo", email: "staff@ufs.ac.za", phone: "0720000001", role: "staff", password: "password", staffNumber: "EMP-18-221", faculty: "Academic Affairs" },
  { id: "ADM-2024-001", name: "Sarah", surname: "Botha", email: "admin@ufs.ac.za", phone: "0510000003", role: "admin", password: "password", adminId: "ADM-2024-001" },
  { id: "SEC-2024-022", name: "Dlamini", surname: "Officer", email: "security@ufs.ac.za", phone: "0510000004", role: "security", password: "password", securityId: "SEC-2024-022", employeeNumber: "SEC-022", assignedCampus: "Bloemfontein" },
];

async function main() {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const a of accounts) {
      const hash = await bcrypt.hash(a.password, 10);
      await client.query(`
        INSERT INTO users (user_id, user_name, user_surname, user_email, phone_number, password_hash, role)
        VALUES ($1,$2,$3,$4,$5,$6,$7)
        ON CONFLICT (user_id) DO UPDATE SET user_name=EXCLUDED.user_name, user_surname=EXCLUDED.user_surname,
          user_email=EXCLUDED.user_email, phone_number=EXCLUDED.phone_number, password_hash=EXCLUDED.password_hash, role=EXCLUDED.role
      `, [a.id,a.name,a.surname,a.email,a.phone,hash,a.role]);
      if (a.role === "student") await client.query(`INSERT INTO students(user_id,student_number,faculty_department) VALUES($1,$2,$3) ON CONFLICT DO NOTHING`, [a.id,a.studentNumber,a.faculty]);
      if (a.role === "staff") await client.query(`INSERT INTO staff(user_id,staff_number,faculty_department) VALUES($1,$2,$3) ON CONFLICT DO NOTHING`, [a.id,a.staffNumber,a.faculty]);
      if (a.role === "visitor") await client.query(`INSERT INTO visitors(user_id,visitor_id,registration_status) VALUES($1,$2,'APPROVED') ON CONFLICT DO NOTHING`, [a.id,a.visitorId]);
      if (a.role === "admin") await client.query(`INSERT INTO administrators(user_id,admin_id) VALUES($1,$2) ON CONFLICT DO NOTHING`, [a.id,a.adminId]);
      if (a.role === "security") await client.query(`INSERT INTO campus_security(user_id,security_id,assigned_campus,employee_number) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`, [a.id,a.securityId,a.assignedCampus,a.employeeNumber]);
    }

    const permitTypes = [
      ["PT-STUDENT","Student Annual Permit","Full academic year; subject to parking-area restrictions",10,"STUDENT"],
      ["PT-STAFF","Staff Annual Permit","Full year; subject to parking-area restrictions",20,"STAFF"],
      ["PT-EXECUTIVE","Executive Staff Permit","Restricted access to executive staff parking areas P17 and P18",30,"STAFF"],
      ["PT-TEMP","Temporary Permit","Short-term parking permit",5,"GENERAL"],
      ["PT-VISITOR","Visitor Permit","Temporary visitor access",1,"VISITOR"],
    ];
    for (const pt of permitTypes) await client.query(`INSERT INTO permit_types(permit_type_id,type_name,description,priority,access_level) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`, pt);

    await client.query(`INSERT INTO system_configuration(configuration_id,setting_name,setting_value) VALUES
      ('CFG-1','permit_expiry_warning_days','30'),
      ('CFG-2','visitor_max_duration_hours','8'),
      ('CFG-3','default_fine_due_days','30')
      ON CONFLICT(setting_name) DO NOTHING`);

    const vehicle = await client.query(`SELECT vehicle_id FROM vehicles WHERE owner_id='STU-2024-0441' AND licence_plate='ABC 123 GP'`);
    let vehicleId = vehicle.rows[0]?.vehicle_id;
    if (!vehicleId) {
      const v = await client.query(`INSERT INTO vehicles(vehicle_id,owner_id,licence_plate,vehicle_make,vehicle_model,vehicle_colour,vehicle_type) VALUES('VEH-STU-01','STU-2024-0441','ABC 123 GP','Honda','Civic','White','Sedan') RETURNING vehicle_id`);
      vehicleId = v.rows[0].vehicle_id;
    }

    await client.query(`INSERT INTO permit_applications(application_id,user_id,vehicle_id,permit_type_id,zone_id,application_date,submission_date,status,decision_date,rejection_reason)
      VALUES('APP-DEMO-REJECTED','STU-2024-0441',$1,'PT-STUDENT',NULL,NOW()-INTERVAL '10 days',NOW()-INTERVAL '10 days','REJECTED',NOW()-INTERVAL '7 days','The submitted proof of registration was incomplete. Uploading the missing document may support a review.')
      ON CONFLICT(application_id) DO NOTHING`, [vehicleId]);

    // Fictional campus activity for demonstrations. Counts intentionally vary
    // by zone and are capped so the demo remains quick to seed and easy to read.
    const demoPasswordHash=await bcrypt.hash("DemoPass!2026",10);
    const memberZones=await client.query(`SELECT z.zone_id,z.zone_type,z.capacity,z.campus_location_id,l.map_number
      FROM parking_zones z JOIN campus_parking_locations l ON l.location_id=z.campus_location_id
      WHERE z.status='ACTIVE' AND z.zone_type IN ('STUDENT','STAFF','EXECUTIVE') ORDER BY l.map_number`);
    const firstNames=["Aiden","Amara","Boitumelo","Chloe","Dineo","Ethan","Fatima","Jabu","Kea","Liam","Mia","Neo","Onthatile","Reitumetse","Sam","Zanele"];
    const surnames=["Adams","Botha","Dlamini","Jacobs","Khumalo","Mokoena","Naidoo","Petersen","Sithole","Van der Merwe"];
    for(const zone of memberZones.rows){
      const fraction=[0.07,0.11,0.16,0.22,0.29][Number(zone.map_number)%5];
      const activeCount=Math.max(3,Math.min(75,Math.round(Number(zone.capacity)*fraction)));
      const role=zone.zone_type==='STUDENT'?'student':'staff';
      const permitType=zone.zone_type==='STUDENT'?'PT-STUDENT':zone.zone_type==='EXECUTIVE'?'PT-EXECUTIVE':'PT-STAFF';
      for(let index=1;index<=activeCount;index++){
        const suffix=String(index).padStart(3,'0');
        const userId=`DEMO-${zone.zone_id}-${suffix}`;
        const first=firstNames[(Number(zone.map_number)+index)%firstNames.length];
        const surname=surnames[(Number(zone.map_number)*3+index)%surnames.length];
        const email=`${userId.toLowerCase()}@example.test`;
        await client.query(`INSERT INTO users(user_id,user_name,user_surname,user_email,phone_number,password_hash,role)
          VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(user_id) DO UPDATE SET user_name=EXCLUDED.user_name,user_surname=EXCLUDED.user_surname,user_email=EXCLUDED.user_email,password_hash=EXCLUDED.password_hash,role=EXCLUDED.role`,
          [userId,first,surname,email,`070${String((Number(zone.map_number)*997+index*31)%10000000).padStart(7,'0')}`,demoPasswordHash,role]);
        if(role==='student')await client.query(`INSERT INTO students(user_id,student_number,faculty_department) VALUES($1,$2,$3) ON CONFLICT(user_id) DO UPDATE SET faculty_department=EXCLUDED.faculty_department`,[userId,`D${zone.map_number}${suffix}`,["Natural Sciences","Business School","Humanities","Health Sciences"][index%4]]);
        else await client.query(`INSERT INTO staff(user_id,staff_number,faculty_department) VALUES($1,$2,$3) ON CONFLICT(user_id) DO UPDATE SET faculty_department=EXCLUDED.faculty_department`,[userId,`D${zone.map_number}${suffix}`,zone.zone_type==='EXECUTIVE'?'University Management':'Academic Services']);
        const vehicleId=`DEMO-VEH-${zone.zone_id}-${suffix}`;
        const plate=`DM${String(zone.map_number).padStart(2,'0')} ${String(index).padStart(3,'0')} FS`;
        await client.query(`INSERT INTO vehicles(vehicle_id,owner_id,licence_plate,vehicle_make,vehicle_model,vehicle_colour,vehicle_type)
          VALUES($1,$2,$3,$4,$5,$6,'Sedan') ON CONFLICT(vehicle_id) DO UPDATE SET licence_plate=EXCLUDED.licence_plate,vehicle_make=EXCLUDED.vehicle_make,vehicle_model=EXCLUDED.vehicle_model,vehicle_colour=EXCLUDED.vehicle_colour`,
          [vehicleId,userId,plate,["Toyota","Volkswagen","Hyundai","Suzuki","Honda"][index%5],["Corolla","Polo","i20","Swift","Civic"][index%5],["White","Silver","Blue","Red","Black"][index%5]]);
        const permitId=`DEMO-PRM-${zone.zone_id}-${suffix}`;
        await client.query(`INSERT INTO parking_permits(permit_id,permit_number,user_id,vehicle_id,permit_type_id,zone_id,start_date,expiry_date,status,qr_code)
          VALUES($1,$1,$2,$3,$4,NULL,CURRENT_DATE-30,CURRENT_DATE+300,'ACTIVE',$5)
          ON CONFLICT(permit_id) DO UPDATE SET status='ACTIVE',expiry_date=CURRENT_DATE+300,qr_code=EXCLUDED.qr_code`,
          [permitId,userId,vehicleId,permitType,`DEMO:${permitId}`]);
        const sessionId=`DEMO-SES-${zone.zone_id}-${suffix}`;
        const entryMinutes=20+((Number(zone.map_number)*41+index*17)%360);
        await client.query(`INSERT INTO parking_sessions(session_id,permit_id,permit_reference,user_id,vehicle_id,zone_id,campus_location_id,licence_plate,entry_at,status)
          VALUES($1,$2,$2,$3,$4,$5,$6,$7,NOW()-($8::text||' minutes')::interval,'ACTIVE')
          ON CONFLICT(session_id) DO UPDATE SET entry_at=EXCLUDED.entry_at,status='ACTIVE',zone_id=EXCLUDED.zone_id,campus_location_id=EXCLUDED.campus_location_id`,
          [sessionId,permitId,userId,vehicleId,zone.zone_id,zone.campus_location_id,plate,entryMinutes]);
      }
    }

    const visitorZones=await client.query(`SELECT z.zone_id,z.capacity,z.campus_location_id,l.map_number
      FROM parking_zones z JOIN campus_parking_locations l ON l.location_id=z.campus_location_id
      WHERE z.status='ACTIVE' AND z.zone_type='VISITOR' ORDER BY l.map_number`);
    for(const zone of visitorZones.rows){
      const bookingCount=Math.max(5,Math.min(40,Math.round(Number(zone.capacity)*([0.08,0.13,0.19,0.25][Number(zone.map_number)%4]))));
      const checkedInCount=Math.max(1,Math.round(bookingCount*([0.25,0.4,0.6,0.75][Number(zone.map_number)%4])));
      for(let index=1;index<=bookingCount;index++){
        const suffix=String(index).padStart(3,'0');
        const guestId=`DEMO-GUEST-${zone.zone_id}-${suffix}`;
        const reference=`DEMO-VIS-${zone.zone_id}-${suffix}`;
        const checkedIn=index<=checkedInCount;
        const bayId=`BAY-${zone.campus_location_id}-${String(index).padStart(3,'0')}`;
        await client.query(`INSERT INTO guest_visits(guest_visit_id,reference_number,pass_token,full_name,email,contact_number,visit_date,arrival_time,departure_time,vehicle_registration,purpose_of_visit,parking_location_id,status)
          VALUES($1,$2,$3,$4,$5,$6,CURRENT_DATE,TIME '09:00',TIME '13:00',$7,'Demonstration campus visit',$8,'APPROVED')
          ON CONFLICT(guest_visit_id) DO UPDATE SET status='APPROVED',visit_date=CURRENT_DATE,arrival_time=EXCLUDED.arrival_time,departure_time=EXCLUDED.departure_time,parking_location_id=EXCLUDED.parking_location_id`,
          [guestId,reference,`DEMO-PASS:${reference}`,`${firstNames[index%firstNames.length]} ${surnames[(index+Number(zone.map_number))%surnames.length]}`,`visitor-${zone.zone_id}-${suffix}@example.test`,`071${String((Number(zone.map_number)*617+index*23)%10000000).padStart(7,'0')}`,`VIS ${String(zone.map_number).padStart(2,'0')} ${suffix} FS`,zone.campus_location_id]);
        await client.query(`INSERT INTO guest_parking_reservations(reservation_id,guest_visit_id,bay_id,arrival_at,departure_at,status,checked_in_at)
          VALUES($1,$2,$3,NOW()-INTERVAL '1 hour',NOW()+INTERVAL '3 hours',$4,CASE WHEN $4='CHECKED_IN' THEN NOW()-INTERVAL '35 minutes' ELSE NULL END)
          ON CONFLICT(reservation_id) DO UPDATE SET arrival_at=EXCLUDED.arrival_at,departure_at=EXCLUDED.departure_at,status=EXCLUDED.status,checked_in_at=EXCLUDED.checked_in_at`,
          [`DEMO-RES-${zone.zone_id}-${suffix}`,guestId,bayId,checkedIn?'CHECKED_IN':'CONFIRMED']);
      }
    }

    const app = await client.query(`SELECT application_id FROM permit_applications WHERE application_id='APP-2024-0088'`);
    if (!app.rowCount) {
      await client.query(`INSERT INTO permit_applications(application_id,user_id,vehicle_id,permit_type_id,zone_id,application_date,submission_date,status) VALUES('APP-2024-0088','STU-2024-0441',$1,'PT-STUDENT',NULL,NOW(),NOW(),'PENDING')`, [vehicleId]);
    }

    await client.query(`INSERT INTO notifications(notification_id,recipient_id,notification_title,message,notification_type,status) VALUES
      ('NOTIF-1','STU-2024-0441','Application Received','Your parking permit application APP-2024-0088 has been received.','APPLICATION','SENT'),
      ('NOTIF-2','STU-2024-0441','Permit Expiry Reminder','Your parking permit expires soon.','EXPIRY','SENT'),
      ('NOTIF-3','STU-2024-0441','Parking Map Available','Use the campus map to find a parking area. Availability is not yet connected.','PARKING','SENT')
      ON CONFLICT(notification_id) DO NOTHING`);

    await client.query("COMMIT");
    console.log("USPMS database seeded successfully.");
  } catch (err) {
    await client.query("ROLLBACK");
    console.error(err);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

main();
