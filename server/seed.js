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
