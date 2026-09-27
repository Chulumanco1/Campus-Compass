Design a complete, high-fidelity web application UI/UX prototype for a University Parking Management System (USPMS), based strictly on the completed project requirements document provided with this prompt.

The system is a university parking management platform for the University of the Free State (UFS). The interface should feel like a professional university enterprise system: clean, modern, trustworthy, intuitive, and practical. Do not make it look like a generic commercial parking application.

IMPORTANT:
Use the completed requirements document as the source of truth. Preserve the terminology, roles, functionality, workflows, and features defined in the document. Do not invent major functionality that is not supported by the requirements.

Create a complete interconnected prototype, not just isolated screens.

==================================================
1. USER ROLES
==================================================

Design interfaces for the following roles:

1. Student / Staff User
2. Administrator
3. Campus Security
4. Visitor

Each role should have an appropriate dashboard and only see functionality relevant to that role.

==================================================
2. GENERAL DESIGN
==================================================

Create a consistent design system across the entire application.

Design requirements:
- Modern university enterprise UI
- Professional and polished
- Clean spacing and visual hierarchy
- Responsive desktop-first web application
- Accessible typography
- Clear buttons and form controls
- Consistent navigation
- Consistent cards, tables, badges, alerts and modal dialogs
- Clear success, warning and error states
- Use realistic example data
- Use meaningful icons
- Use maps where parking locations/navigation are required
- Use QR-code visual elements where permits require QR codes
- Avoid excessive decorative elements
- Prioritize usability and information clarity

Use a consistent sidebar/dashboard navigation for authenticated users.

Include:
- Header
- Sidebar navigation
- Page titles
- Breadcrumbs where useful
- Notifications
- User/profile menu
- Search and filtering where appropriate
- Status badges
- Confirmation dialogs
- Empty states
- Error states
- Success states

==================================================
3. AUTHENTICATION
==================================================

Create the authentication experience:

- Login
- Username/email field
- Password field
- Show/hide password
- Remember me
- Forgot password
- Login validation
- Incorrect credentials error
- Successful login
- Appropriate dashboard redirection based on user role

Create a clean login page using university-oriented branding.

==================================================
4. STUDENT / STAFF USER EXPERIENCE
==================================================

Create a complete student/staff experience containing the functionality defined in the requirements.

Dashboard:
- Welcome section
- Current permit status
- Current parking information
- Application status
- Parking availability summary
- Notifications
- Quick actions

Create screens for:

A. Apply for Parking Permit

Include:
- Personal information
- Vehicle information
- Vehicle registration number
- Permit type
- Preferred parking zone
- Required supporting documentation
- File upload
- Validation messages
- Application review screen
- Submit application
- Successful submission confirmation
- Application/reference number
- Pending status

Create the complete multi-step application flow rather than putting every field on one screen.

B. View Permit Status & Details

Include:
- Application status
- Permit status
- Permit number
- Permit type
- Registered vehicle
- Parking zone
- Issue date
- Expiry date
- Digital permit
- QR code where applicable
- Status timeline

Create appropriate states for:
- Pending
- Approved
- Active
- Rejected
- Expired
- Cancelled

C. View Parking Availability

Include:
- Interactive campus parking map
- Parking zones
- Available spaces
- Occupied spaces
- Reserved spaces
- Availability indicators
- Filters
- Parking-zone details
- Permit eligibility/restrictions

D. Navigate to Parking

Create a navigation/map screen showing:
- Current location
- Selected parking zone
- Assigned parking bay where applicable
- Route/directions
- Parking destination
- Relevant parking information

E. Receive Notifications

Create:
- Notification centre
- Unread/read states
- Notification categories
- Application updates
- Permit updates
- Expiry reminders
- Parking updates
- Reservation-related notifications

F. Appeal Permit Application Rejection

Create the complete appeal flow:
- Rejected application
- Rejection reason
- Appeal option
- Appeal form
- Explanation/reason for appeal
- Supporting documentation upload
- Review appeal
- Submit appeal
- Confirmation
- Appeal status

==================================================
5. ADMINISTRATOR EXPERIENCE
==================================================

Create a comprehensive Administrator dashboard.

The Administrator should be able to access the administrative functionality defined in the requirements.

Dashboard should include:
- Total applications
- Pending applications
- Approved applications
- Rejected applications
- Active permits
- Parking availability
- Visitor reservations
- Violations/fines
- Notifications
- Useful system statistics

Create screens for:

A. Manage Permit Applications

Include:
- Application table
- Search
- Filters
- Application status
- Application details
- Applicant information
- Vehicle information
- Supporting documents
- Review interface
- Approve action
- Reject action

B. Approve Permit

Create:
- Application review screen
- Approval confirmation
- Approval success state
- Updated application status

C. Reject Permit

Create:
- Application review screen
- Rejection reason
- Confirmation
- Rejection success state
- Updated application status

D. Generate / Activate Permit

Create:
- Approved application information
- Permit generation interface
- Permit number
- Validity dates
- Permit type
- Vehicle
- QR code
- Activate permit action
- Successful activation state

E. Manage Parking Zones

Include:
- Parking zone list
- Add zone
- Edit zone
- Zone details
- Capacity
- Availability
- Restrictions
- Save/update functionality

F. Manage Parking Bays

Include:
- Parking zone selection
- Parking bay list
- Bay number
- Bay status
- Add bay
- Edit bay
- Remove bay
- Reserved/occupied/available states

G. Define Parking Restrictions

Include:
- Parking zone/bay selection
- Restriction types
- Applicable users/permit types
- Restriction details
- Add/edit restriction
- Save changes

H. Monitor Parking Availability

Create:
- Campus parking overview
- Map
- Parking zone cards
- Capacity
- Available spaces
- Occupied spaces
- Reserved spaces
- Real-time-style status indicators
- Filters

I. Manage Visitor Reservations

Include:
- Reservation table
- Visitor details
- Vehicle details
- Reservation date/time
- Parking zone
- Assigned bay
- Reservation status
- View/edit reservation

J. Manage Parking Information

Include:
- Vehicle records
- User records
- Permit records
- Search
- Filters
- Record details
- Edit/update functionality

K. Manage Violations & Fines

Include:
- Violation table
- Vehicle
- Licence plate
- Violation type
- Date/time
- Location
- Fine amount
- Fine status
- Evidence
- Violation details

L. Manage Notifications

Include:
- Notification list
- Create notification
- Edit notification
- Notification type
- Recipient
- Message
- Delivery status

M. Manage System Configuration

Include:
- System settings
- Parking configuration
- Permit configuration
- Notification configuration
- Other configuration settings supported by the requirements
- Save/update settings

==================================================
6. CAMPUS SECURITY EXPERIENCE
==================================================

Create a dedicated Campus Security dashboard focused on fast parking enforcement and verification.

Dashboard should prioritise:
- Permit verification
- QR scanning
- Vehicle/licence plate search
- Parking violations
- Evidence capture
- Parking fines

Create screens for:

A. Verify Parking Permit

Include multiple verification methods:
- Scan QR code
- Enter reference number
- Search vehicle/licence plate

Display:
- Permit holder
- Vehicle
- Permit type
- Permit number
- Parking zone
- Validity
- Current status
- Verification result

Clearly distinguish valid and invalid permits.

B. Scan QR Code

Create:
- Camera/scanning interface
- QR scan state
- Successful scan
- Invalid QR code
- Unreadable QR code
- Manual reference-number fallback

C. Enter Reference Number

Create:
- Reference number input
- Search
- Loading state
- Matching permit result
- No-result/error state

D. Search Vehicle / Licence Plate

Create:
- Licence plate input
- Search
- Vehicle result
- Associated permit
- Permit status
- No matching vehicle state

E. Check Permit Validity

Create a clear verification result:
- VALID
- INVALID
- EXPIRED
- CANCELLED

Show the reason and relevant permit information.

F. Record Parking Violation

Include:
- Vehicle information
- Licence plate
- Violation type
- Date/time
- Location
- Description
- Submit violation

G. Capture Violation Evidence

Include:
- Camera/photo capture
- Upload evidence
- Preview evidence
- Retake/remove image
- Attach evidence to violation

H. Generate / Issue Parking Fine

Include:
- Violation details
- Fine type
- Fine amount
- Vehicle
- Evidence
- Confirmation
- Issued/unpaid status

==================================================
7. VISITOR EXPERIENCE
==================================================

Create a separate visitor experience with a simple, streamlined interface.

Visitor dashboard should show:
- Registration status
- Upcoming reservation
- Temporary digital permit
- Assigned parking bay
- Notifications

Create screens for:

A. Register Visitor

Include:
- Full name
- ID/passport
- Contact number
- Email
- Purpose of visit
- Visit date/time
- Organisation/company where applicable
- Supporting documents where required
- Validation
- Review
- Submit registration
- Confirmation

B. Reserve Visitor Parking

Create a multi-step flow:
- Select date
- Arrival time
- Departure time
- Select available parking zone
- Vehicle registration
- Vehicle information
- Check availability
- Assigned parking bay
- Review reservation
- Confirm reservation
- Reservation confirmation

C. Receive / View Temporary Digital Permit

Create:
- Temporary permit
- Visitor name
- Vehicle registration
- Reservation reference
- Parking zone
- Assigned bay
- Validity
- QR code
- Permit status

D. Navigate to Assigned Parking

Create:
- Campus map
- Visitor current location
- Assigned zone
- Assigned parking bay
- Route
- Directions

E. Cancel Reservation

Create:
- Reservation details
- Cancel button
- Cancellation confirmation modal
- Cancelled state
- Parking bay released state
- Temporary permit invalidated state

F. Receive Visitor Notifications

Create:
- Notification centre
- Reservation confirmation
- Permit information
- Expiry reminders
- Cancellation notifications
- Parking updates

==================================================
8. INTERACTION AND PROTOTYPING
==================================================

Make the screens interconnected as a realistic clickable prototype.

Important flows to connect:

LOGIN
→ role-based dashboard

STUDENT/STAFF:
Login
→ Dashboard
→ Apply for Permit
→ Complete Application
→ Review
→ Submit
→ Pending
→ Approval/Rejection
→ View Permit
→ Parking Availability
→ Navigate to Parking

REJECTION:
View Rejected Application
→ Appeal
→ Complete Appeal
→ Review
→ Submit
→ Appeal Status

ADMIN:
Login
→ Admin Dashboard
→ Manage Applications
→ Review Application
→ Approve/Reject
→ Generate/Activate Permit

SECURITY:
Login
→ Security Dashboard
→ Verify Permit
→ QR Scan / Reference Number / Licence Plate
→ Validity Result
→ Record Violation
→ Capture Evidence
→ Issue Fine

VISITOR:
Register
→ Visitor Dashboard
→ Reserve Parking
→ Check Availability
→ Assign Bay
→ Temporary Digital Permit
→ Navigate to Parking
→ Cancel Reservation if required

==================================================
9. STATES AND EDGE CASES
==================================================

For important functionality, create realistic states including:

- Loading
- Empty
- Success
- Error
- Validation error
- No results
- Pending
- Approved
- Rejected
- Active
- Expired
- Cancelled
- Available
- Limited availability
- Full
- Reserved
- Occupied

Use confirmation modals for destructive or important actions such as:
- Reject application
- Cancel reservation
- Remove parking bay
- Issue fine

==================================================
10. FINAL OUTPUT
==================================================

Create a complete, polished high-fidelity prototype with all major screens required by the requirements document.

Organise the Figma file clearly into sections:

01 Authentication
02 Student / Staff
03 Administrator
04 Campus Security
05 Visitor
06 Components / Design System

Use consistent components and reusable styles throughout the entire prototype.

The final result should look like a realistic university system that could actually be presented as the proposed USPMS interface for a software engineering project.

Do not simplify the application into only a few screens. Build the individual functionality flows and supporting states required by the documented use cases.