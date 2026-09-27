export interface CampusParkingLocation {
  id: string;
  number: number;
  name: string;
  x: number;
  y: number;
  capacity: number;
  audience: "VISITOR" | "STUDENT" | "STAFF" | "EXECUTIVE";
  permitType?: string;
  note: string;
}

// Marker positions use the source PDF's page-one canvas (percent coordinates).
export const CAMPUS_PARKING_LOCATIONS: CampusParkingLocation[] = [
  { id: "P01", number: 1, name: "Central Campus", x: 75.3, y: 27.1, capacity: 450, audience: "VISITOR", note: "Visitors and unreserved parking." },
  { id: "P02", number: 2, name: "Callie Human Centre", x: 90.9, y: 70.6, capacity: 650, audience: "VISITOR", note: "Visitors and event parking." },
  { id: "P03", number: 3, name: "Main Building", x: 82.1, y: 56.1, capacity: 350, audience: "STAFF", permitType: "PT-STAFF", note: "General staff parking; active staff permit required." },
  { id: "P04", number: 4, name: "Odeion", x: 95.2, y: 40.6, capacity: 250, audience: "VISITOR", note: "Visitors and theatre parking." },
  { id: "P05", number: 5, name: "Thakaneng Bridge", x: 68.8, y: 37.5, capacity: 180, audience: "STAFF", permitType: "PT-STAFF", note: "Education staff parking; active staff permit required." },
  { id: "P06", number: 6, name: "Thakaneng Bridge", x: 65.2, y: 45.1, capacity: 220, audience: "STUDENT", permitType: "PT-STUDENT", note: "Student overflow parking; active student permit required." },
  { id: "P07", number: 7, name: "Library", x: 62.2, y: 52.0, capacity: 250, audience: "STAFF", permitType: "PT-STAFF", note: "Library staff parking; active staff permit required." },
  { id: "P08", number: 8, name: "Library / Panel", x: 50.7, y: 55.1, capacity: 180, audience: "STAFF", permitType: "PT-STAFF", note: "Library and affiliate staff parking; active staff permit required." },
  { id: "P09", number: 9, name: "Francois Retief Building", x: 59.9, y: 60.2, capacity: 250, audience: "STAFF", permitType: "PT-STAFF", note: "Health Sciences staff parking; active staff permit required." },
  { id: "P10", number: 10, name: "George du Toit Building", x: 64.0, y: 82.1, capacity: 200, audience: "STAFF", permitType: "PT-STAFF", note: "Administration staff parking; active staff permit required." },
  { id: "P11", number: 11, name: "Scaena Theatre", x: 90.8, y: 58.3, capacity: 1200, audience: "STUDENT", permitType: "PT-STUDENT", note: "Day and residence student parking; active student permit required." },
  { id: "P12", number: 12, name: "Sports Centre", x: 84.6, y: 63.1, capacity: 2050, audience: "STUDENT", permitType: "PT-STUDENT", note: "Day and residence student parking; active student permit required." },
  { id: "P13", number: 13, name: "Centenary Complex", x: 55.0, y: 35.8, capacity: 350, audience: "VISITOR", note: "Visitors and conference parking." },
  { id: "P14", number: 14, name: "Stef Coetzee Building", x: 81.5, y: 62.4, capacity: 60, audience: "STAFF", permitType: "PT-STAFF", note: "Reserved staff parking; active staff permit required." },
  { id: "P15", number: 15, name: "Stabilis", x: 69.1, y: 57.0, capacity: 45, audience: "STAFF", permitType: "PT-STAFF", note: "Reserved staff parking; active staff permit required." },
  { id: "P16", number: 16, name: "Flippie Groenewoud Building", x: 67.0, y: 60.1, capacity: 55, audience: "STAFF", permitType: "PT-STAFF", note: "Reserved staff parking; active staff permit required." },
  { id: "P17", number: 17, name: "Dekaan Street", x: 73.1, y: 44.4, capacity: 30, audience: "EXECUTIVE", permitType: "PT-EXECUTIVE", note: "Executive staff only; approved executive permit required." },
  { id: "P18", number: 18, name: "Main Building (Reserved)", x: 62.7, y: 64.7, capacity: 30, audience: "EXECUTIVE", permitType: "PT-EXECUTIVE", note: "Executive staff only; approved executive permit required." },
];
