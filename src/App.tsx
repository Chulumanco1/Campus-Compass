import { Component, useEffect, useRef, useState } from "react";
import type { ErrorInfo, ReactNode } from "react";
import QRCodeEncoder from "qrcode";
import campusMapImage from "./assets/ufs-bloemfontein-map.png";
import { CAMPUS_PARKING_LOCATIONS } from "./data/parkingLocations";
import type { CampusParkingLocation } from "./data/parkingLocations";
import Icon from "./components/Icons";
import {
  addViolationEvidence,
  approveApplication,
  clearToken,
  createVisitorReservation,
  cancelVisitorReservation,
  getCurrentUser,
  getToken,
  getAdminApplications,
  getAdminPermits,
  getAdminViolations,
  getAdminNotifications,
  getAdminGuestVisits,
  getAdminUsers,
  getAdminConfiguration,
  getAdminPermitAppeals,
  updateAdminConfiguration,
  getActivityLog,
  createAdminZone,
  updateAdminZone,
  deleteAdminZone,
  getParkingZones,
  getZoneBays,
  createAdminBay,
  updateAdminBay,
  deleteAdminBay,
  createAdminRestriction,
  updateAdminRestriction,
  deleteAdminRestriction,
  updateAdminPermitStatus,
  decidePermitAppeal,
  getAdminRestrictions,
  getAdminLocationRestrictions,
  createAdminNotification,
  updateAdminUserStatus,
  getMyFines,
  getMyPermits,
  getMyApplications,
  getMyPermitAppeals,
  getNotifications,
  getParkingAvailability,
  getVisitorPermit,
  getVisitorRegistration,
  getVisitorReservations,
  issueFine,
  login as apiLogin,
  markNotificationRead,
  payFine,
  recordViolation,
  registerUser,
  registerVisitor,
  rejectApplication,
  searchVehicle,
  submitPermitApplication,
  submitPermitAppeal,
  verifyPermit,
  uploadViolationEvidence,
  createStaffGuestVisit,
  getStaffGuestVisits,
  getCampusParkingLocations,
  registerGuestVisit,
  reserveGuestParking,
  cancelGuestParking,
  getGuestVisit,
  getMyParkingSession,
  startMyParkingSession,
  endMyParkingSession,
  checkInGuestVisit,
  checkOutGuestVisit,
  checkInZoneSession,
  checkOutZoneSession,
} from "./lib/api";

type Role = "student" | "staff" | "admin" | "security" | "visitor";
interface User { name: string; role: Role; id: string; email: string; status?: string; }
type SavedGuestPass = { reference_number:string; pass_token:string };
const GUEST_PASSES_KEY="uspms_guest_passes";
const readSavedGuestPasses=():SavedGuestPass[]=>{try{return JSON.parse(localStorage.getItem(GUEST_PASSES_KEY)||"[]");}catch{return [];}};
const saveGuestPass=(pass:SavedGuestPass)=>{try{const passes=readSavedGuestPasses().filter(item=>item.reference_number!==pass.reference_number);localStorage.setItem(GUEST_PASSES_KEY,JSON.stringify([pass,...passes].slice(0,10)));}catch{}}

const QRCode = ({ value, size = 120 }: { value: string; size?: number }) => {
  const [src,setSrc]=useState("");
  useEffect(()=>{let active=true;QRCodeEncoder.toDataURL(value,{width:size,margin:1,errorCorrectionLevel:"M"}).then(url=>active&&setSrc(url)).catch(()=>active&&setSrc(""));return()=>{active=false;};},[value,size]);
  return src ? <img src={src} width={size} height={size} alt="Machine-readable permit QR code"/> : <div role="status" style={{width:size,height:size,display:"grid",placeItems:"center",color:"var(--muted-foreground)",fontSize:11}}>Preparing pass…</div>;
};

type CampusInventory = Record<string,any>;
function useCampusInventory() {
  const [inventory,setInventory]=useState<CampusInventory>({});
  useEffect(()=>{let active=true;const load=()=>getCampusParkingLocations().then(rows=>{if(active)setInventory(Object.fromEntries(rows.map((row:any)=>{const visitor=row.access_level==="VISITOR";return [row.location_id,{...row,available:row.inventory_complete?(visitor?row.reservation_slots_available:row.map_available):"—",occupied:visitor?row.reservation_slots_occupied:row.member_sessions_active,reserved:visitor?row.reservation_slots_reserved:row.reserved}]})));}).catch(()=>{});load();const refresh=window.setInterval(load,30000);return()=>{active=false;window.clearInterval(refresh);};},[]);
  return inventory;
}
const getLocationStatus=(location:any,inventory:CampusInventory)=>{
  const row=inventory[location.id];
  if(row?.parking_status==="RESTRICTED"||location.audience==="EXECUTIVE")return "RESTRICTED";
  if(!row||Number(row.capacity)===0)return "NOT CONFIGURED";
  if(!row.inventory_complete)return "INVENTORY INCOMPLETE";
  return Number(row.map_available??row.available)===0?"FULL":"OPEN";
};
const canViewMapLocation=(location:CampusParkingLocation,role?:Role|"guest")=>{
  if(!role||role==="admin"||role==="security")return true;
  if(role==="guest"||role==="visitor")return location.audience==="VISITOR";
  if(role==="staff")return location.audience==="STAFF"||location.audience==="EXECUTIVE";
  return location.audience===role.toUpperCase();
};
const locationAudienceLabel=(location:CampusParkingLocation)=>location.audience==="EXECUTIVE"?"Executive staff":location.audience[0]+location.audience.slice(1).toLowerCase();
const googleMapsUrl=(name:string)=>`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${name}, University of the Free State, Bloemfontein`)}`;
const printCampusMap=()=>{document.body.classList.add("print-campus-map");window.addEventListener("afterprint",()=>document.body.classList.remove("print-campus-map"),{once:true});window.print();};
const CampusMap = ({ selected, onSelect, inventory = {}, userRole, highlight: _legacyHighlight }: { selected?: string; onSelect?: (id:string)=>void; inventory?:CampusInventory; userRole?:Role|"guest"; highlight?:string }) => (
  <div className="campus-map-image" style={{position:"relative",width:"100%",minWidth:0,lineHeight:0,overflow:"hidden",borderRadius:8,background:"#EEF3F7"}}>
    <img src={campusMapImage} alt="Official University of the Free State Bloemfontein campus map" style={{display:"block",width:"100%",height:"auto"}}/>
    {CAMPUS_PARKING_LOCATIONS.map(location=>{const status=getLocationStatus(location,inventory);const allowed=canViewMapLocation(location,userRole);const color=!allowed||status==="RESTRICTED"?"#64748B":status==="FULL"?"#DC2626":status==="NOT CONFIGURED"||status==="INVENTORY INCOMPLETE"?"#D97706":"#15803D";return <button key={location.id} type="button" disabled={!onSelect||!allowed} aria-label={`Parking P${location.number}: ${location.name}, ${allowed?status:`restricted to ${locationAudienceLabel(location)}`}`} title={`P${location.number} · ${location.name} · ${allowed?status:`${locationAudienceLabel(location)} only`}`} onClick={()=>onSelect?.(location.id)} style={{position:"absolute",left:`${location.x}%`,top:`${location.y}%`,transform:"translate(-50%,-50%)",width:selected===location.id?30:24,height:selected===location.id?30:24,borderRadius:999,border:selected===location.id?"3px solid white":"2px solid white",boxShadow:"0 1px 5px rgba(15,28,46,.45)",background:selected===location.id?"#C9A227":color,color:"white",fontSize:9,fontWeight:800,lineHeight:1,cursor:onSelect&&allowed?"pointer":"default",padding:0,zIndex:2}}>{location.number}</button>;})}
  </div>
);

const Badge = ({ status }: { status: string }) => {
  const map: Record<string,string> = {active:"badge-active",pending:"badge-pending",approved:"badge-approved",rejected:"badge-rejected",expired:"badge-expired",cancelled:"badge-cancelled",valid:"badge-valid",invalid:"badge-invalid",available:"badge-available",limited:"badge-limited",full:"badge-full",reserved:"badge-reserved",paid:"badge-paid",unpaid:"badge-unpaid","under review":"badge-pending","appeal submitted":"badge-approved",confirmed:"badge-active",delivered:"badge-active"};
  return <span className={`badge ${map[status.toLowerCase()] || "badge-pending"}`}>{status}</span>;
};

const Modal = ({ title, children, onClose, onConfirm, confirmLabel="Confirm", confirmClass="btn btn-primary btn-sm" }: any) => (
  <div className="modal-overlay" onClick={onClose}>
    <div className="card" style={{width:480,maxWidth:"95vw",maxHeight:"90vh",overflow:"auto"}} onClick={e=>e.stopPropagation()}>
      <div style={{padding:"18px 22px",borderBottom:"1px solid var(--border)",display:"flex",justifyContent:"space-between",alignItems:"center"}}>
        <h3 style={{fontFamily:"Outfit",fontSize:17,fontWeight:700}}>{title}</h3>
        <button className="btn btn-ghost btn-sm" onClick={onClose} style={{padding:6}}><Icon.X size={16}/></button>
      </div>
      <div style={{padding:"18px 22px"}}>{children}</div>
      {onConfirm && (
        <div style={{padding:"12px 22px 18px",display:"flex",gap:10,justifyContent:"flex-end",borderTop:"1px solid var(--border)"}}>
          <button className="btn btn-ghost btn-sm" onClick={onClose}>Cancel</button>
          <button className={confirmClass} onClick={onConfirm}>{confirmLabel}</button>
        </div>
      )}
    </div>
  </div>
);

const AlertBox = ({ type, children }: { type:"success"|"error"|"warning"|"info"; children: ReactNode }) => {
  const s = {
    success:{bg:"var(--success-bg)",border:"#BBF7D0",color:"#166534",icon:<Icon.Check size={15}/>},
    error:{bg:"var(--danger-bg)",border:"#FECACA",color:"#991B1B",icon:<Icon.X size={15}/>},
    warning:{bg:"var(--warning-bg)",border:"#FDE68A",color:"#854D0E",icon:<Icon.Alert size={15}/>},
    info:{bg:"var(--info-bg)",border:"#BFDBFE",color:"#1E40AF",icon:<Icon.Info size={15}/>}
  }[type];
  return (
    <div style={{background:s.bg,border:`1px solid ${s.border}`,borderRadius:6,padding:"11px 14px",display:"flex",gap:9,alignItems:"flex-start"}}>
      <span style={{color:s.color,flexShrink:0,marginTop:1}}>{s.icon}</span>
      <span style={{color:s.color,fontSize:13,lineHeight:1.5}}>{children}</span>
    </div>
  );
};

const Steps = ({ steps, current }: { steps: string[]; current: number }) => (
  <div style={{display:"flex",alignItems:"center",marginBottom:28,flexWrap:"wrap",gap:"4px 0"}}>
    {steps.map((label,i) => (
      <div key={i} style={{display:"flex",alignItems:"center"}}>
        <div style={{display:"flex",alignItems:"center",gap:7}}>
          <div style={{width:26,height:26,borderRadius:"50%",display:"flex",alignItems:"center",justifyContent:"center",fontSize:11,fontWeight:700,fontFamily:"Outfit",background:i<current?"#16A34A":i===current?"var(--primary)":"#E5E7EB",color:i<current||i===current?"white":"#9CA3AF"}}>{i<current?<Icon.Check size={12}/>:i+1}</div>
          <span style={{fontSize:12,fontWeight:600,color:i===current?"var(--primary)":i<current?"#16A34A":"var(--muted-foreground)"}}>{label}</span>
        </div>
        {i<steps.length-1 && <div style={{width:40,height:2,background:i<current?"#16A34A":"#E5E7EB",margin:"0 6px"}}/>}
      </div>
    ))}
  </div>
);

const PageTitle = ({ title, subtitle, action }: { title:string; subtitle?:string; action?: ReactNode }) => (
  <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:22}}>
    <div>
      <h1 style={{fontFamily:"Outfit",fontSize:23,fontWeight:700,color:"var(--foreground)",lineHeight:1.2}}>{title}</h1>
      {subtitle && <p style={{fontSize:13,color:"var(--muted-foreground)",marginTop:3}}>{subtitle}</p>}
    </div>
    {action}
  </div>
);

class ScreenErrorBoundary extends Component<{
  children: ReactNode;
  onGoHome: () => void;
}, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("A screen failed to render.", error, info.componentStack);
  }

  private retry = () => this.setState({ error: null });

  private goHome = () => this.setState({ error: null }, this.props.onGoHome);

  render() {
    if (this.state.error) {
      return (
        <main role="alert" style={{minHeight:"100vh",display:"grid",placeItems:"center",padding:24,background:"var(--background)"}}>
          <section className="card" style={{width:"min(100%, 480px)",padding:32,textAlign:"center"}}>
            <div style={{width:48,height:48,display:"grid",placeItems:"center",margin:"0 auto 14px",borderRadius:14,background:"#FEF2F2",color:"#B91C1C"}}><Icon.Alert size={22}/></div>
            <h1 style={{fontFamily:"Outfit",fontSize:21,fontWeight:700,marginBottom:8}}>This screen ran into a problem</h1>
            <p style={{fontSize:13,lineHeight:1.6,color:"var(--muted-foreground)",marginBottom:20}}>Your session is still here. You can retry this page or return to your dashboard.</p>
            <div style={{display:"flex",justifyContent:"center",gap:10,flexWrap:"wrap"}}>
              <button className="btn btn-secondary" onClick={this.retry}>Try again</button>
              <button className="btn btn-primary" onClick={this.goHome}>Go to dashboard</button>
            </div>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}

const NAV: Record<Role, {icon:any;label:string;screen:string}[]> = {
  student: [{icon:Icon.Dashboard,label:"Dashboard",screen:"student-dashboard"},{icon:Icon.Permit,label:"My Permits",screen:"student-permit"},{icon:Icon.ParkingSquare,label:"My Parking Session",screen:"student-parking-session"},{icon:Icon.Plus,label:"Apply for Permit",screen:"student-apply"},{icon:Icon.Map,label:"Parking Map",screen:"student-map"},{icon:Icon.Navigation,label:"Navigate",screen:"student-navigate"},{icon:Icon.Bell,label:"Notifications",screen:"student-notifications"},{icon:Icon.FileText,label:"My Fines",screen:"student-fines"},{icon:Icon.FileText,label:"My Appeals",screen:"student-appeals"}],
  staff: [{icon:Icon.Dashboard,label:"Dashboard",screen:"staff-dashboard"},{icon:Icon.Permit,label:"My Permits",screen:"staff-permit"},{icon:Icon.ParkingSquare,label:"My Parking Session",screen:"staff-parking-session"},{icon:Icon.Plus,label:"Apply for Permit",screen:"staff-apply"},{icon:Icon.Map,label:"Parking Map",screen:"staff-map"},{icon:Icon.Navigation,label:"Navigate",screen:"staff-navigate"},{icon:Icon.Bell,label:"Notifications",screen:"staff-notifications"},{icon:Icon.FileText,label:"My Fines",screen:"staff-fines"},{icon:Icon.FileText,label:"My Appeals",screen:"staff-appeals"}],
  admin: [{icon:Icon.Dashboard,label:"Dashboard",screen:"admin-dashboard"},{icon:Icon.FileText,label:"Applications",screen:"admin-applications"},{icon:Icon.FileText,label:"Permit Appeals",screen:"admin-appeals"},{icon:Icon.Permit,label:"Permits",screen:"admin-permits"},{icon:Icon.ParkingSquare,label:"Parking Zones",screen:"admin-zones"},{icon:Icon.Layers,label:"Parking Bays",screen:"admin-bays"},{icon:Icon.Users,label:"Users",screen:"admin-users"},{icon:Icon.Users,label:"Visitor Reservations",screen:"admin-reservations"},{icon:Icon.Alert,label:"Violations & Fines",screen:"admin-violations"},{icon:Icon.Bell,label:"Notifications",screen:"admin-notifications"},{icon:Icon.BarChart,label:"Parking Monitor",screen:"admin-monitor"},{icon:Icon.Settings,label:"System Config",screen:"admin-config"}],
  security: [{icon:Icon.Dashboard,label:"Dashboard",screen:"security-dashboard"},{icon:Icon.QrCode,label:"Verify Permit",screen:"security-verify"},{icon:Icon.Search,label:"Search Vehicle",screen:"security-search"},{icon:Icon.Alert,label:"Record Violation",screen:"security-violation"},{icon:Icon.Camera,label:"Capture Evidence",screen:"security-evidence"},{icon:Icon.FileText,label:"Issue Fine",screen:"security-fine"}],
  visitor: [{icon:Icon.Dashboard,label:"Dashboard",screen:"visitor-dashboard"},{icon:Icon.User,label:"My Registration",screen:"visitor-register"},{icon:Icon.CalendarDays,label:"Reserve Parking",screen:"visitor-reserve"},{icon:Icon.Permit,label:"My Permit",screen:"visitor-permit"},{icon:Icon.Navigation,label:"Navigate",screen:"visitor-navigate"},{icon:Icon.FileText,label:"My Fines",screen:"visitor-fines"},{icon:Icon.Bell,label:"Notifications",screen:"visitor-notifications"}],
};

NAV.staff.splice(3,0,{icon:Icon.Users,label:"Visitors",screen:"staff-visitors"});
NAV.admin.splice(5,0,{icon:Icon.Settings,label:"Area Restrictions",screen:"admin-location-rules"});

const BG: Record<Role,string> = {student:"#1B3A6B",staff:"#1B3A6B",admin:"#1B3A6B",security:"#1A3A2E",visitor:"#2E1A3A"};
const ROLE_LABEL: Record<Role,string> = {student:"Student / Staff",staff:"Student / Staff",admin:"Administrator",security:"Campus Security",visitor:"Visitor"};

function Shell({ user, screen, setScreen, onLogout, children }: {user:User;screen:string;setScreen:(s:string)=>void;onLogout:()=>void;children:ReactNode}) {
  const [profileOpen, setProfileOpen] = useState(false);
  const nav = NAV[user.role]; const bg = BG[user.role];
  return (
    <div className="app-shell" style={{display:"flex",height:"100vh",overflow:"hidden",background:"var(--background)"}}>
      <div className="app-sidebar" style={{width:228,flexShrink:0,background:bg,display:"flex",flexDirection:"column",height:"100vh"}}>
        <div className="app-brand" style={{padding:"20px 16px 16px",borderBottom:"1px solid rgba(255,255,255,0.1)"}}>
          <div style={{display:"flex",alignItems:"center",gap:10}}>
            <div style={{width:32,height:32,borderRadius:8,background:"#C9A227",display:"flex",alignItems:"center",justifyContent:"center"}}><Icon.ParkingSquare size={17} className="text-white"/></div>
            <div className="app-brand-copy"><div style={{fontFamily:"Outfit",fontWeight:800,fontSize:14,color:"white",letterSpacing:"-0.02em",lineHeight:1.1}}>Campus Compass</div><div style={{fontSize:10,color:"rgba(255,255,255,0.45)"}}>UFS Parking System</div></div>
          </div>
        </div>
        <div className="app-role-label" style={{padding:"10px 16px 6px"}}><div style={{fontSize:10,fontWeight:700,letterSpacing:"0.1em",color:"rgba(255,255,255,0.3)",textTransform:"uppercase",fontFamily:"Outfit"}}>{ROLE_LABEL[user.role]}</div></div>
        <nav className="app-nav" aria-label="Main navigation" style={{flex:1,overflowY:"auto",padding:"2px 8px 8px"}}>
          {nav.map(item => (
            <button type="button" key={item.screen} title={item.label} aria-label={item.label} className={`sidebar-nav-item${screen===item.screen?" active":""}`} aria-current={screen===item.screen?"page":undefined} onClick={()=>setScreen(item.screen)}>
              <item.icon size={15}/><span>{item.label}</span>
            </button>
          ))}
        </nav>
        <div className="app-sidebar-profile" style={{padding:"12px",borderTop:"1px solid rgba(255,255,255,0.1)",display:"flex",alignItems:"center",gap:9}}>
          <div style={{width:30,height:30,borderRadius:"50%",background:"#C9A227",display:"flex",alignItems:"center",justifyContent:"center",fontFamily:"Outfit",fontWeight:700,fontSize:11,color:"#0F1C2E",flexShrink:0}}>{user.name.split(" ").map(n=>n[0]).join("").slice(0,2)}</div>
          <div style={{flex:1,minWidth:0}}><div style={{fontSize:12,fontWeight:600,color:"white",whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{user.name}</div><div style={{fontSize:10,color:"rgba(255,255,255,0.4)",fontFamily:"JetBrains Mono"}}>{user.id}</div></div>
          <button onClick={onLogout} style={{background:"none",border:"none",cursor:"pointer",color:"rgba(255,255,255,0.35)",padding:3}}><Icon.LogOut size={14}/></button>
        </div>
      </div>
      <div className="app-workspace" style={{flex:1,display:"flex",flexDirection:"column",overflow:"hidden"}}>
        <header className="app-header" style={{height:52,background:"white",borderBottom:"1px solid var(--border)",display:"flex",alignItems:"center",padding:"0 20px",gap:14,flexShrink:0}}>
          <div style={{flex:1,fontSize:12,color:"var(--muted-foreground)"}}>UFS &rsaquo; <span style={{color:"var(--foreground)",fontWeight:500}}>{nav.find(n=>n.screen===screen)?.label||"Dashboard"}</span></div>
          
          <button className="btn btn-ghost btn-sm" aria-label="Open notifications" onClick={()=>setScreen(user.role+"-notifications")}><Icon.Bell size={17}/><span style={{fontSize:11,marginLeft:4}}>Notifications</span></button>
          <div style={{position:"relative"}}>
            <button className="btn btn-ghost btn-sm" onClick={()=>setProfileOpen(!profileOpen)} style={{padding:"3px 8px",display:"flex",alignItems:"center",gap:7}}>
              <div style={{width:26,height:26,borderRadius:"50%",background:bg,display:"flex",alignItems:"center",justifyContent:"center",fontSize:10,fontWeight:700,color:"white",fontFamily:"Outfit"}}>{user.name.split(" ").map(n=>n[0]).join("").slice(0,2)}</div>
              <span style={{fontSize:12,fontWeight:500}}>{user.name.split(" ")[0]}</span><Icon.ChevronDown size={13}/>
            </button>
            {profileOpen && (
              <div style={{position:"absolute",right:0,top:"calc(100% + 5px)",width:190,background:"white",border:"1px solid var(--border)",borderRadius:8,boxShadow:"0 8px 24px rgba(0,0,0,0.1)",zIndex:40,overflow:"hidden"}}>
                <div style={{padding:"12px 14px",borderBottom:"1px solid var(--border)"}}><div style={{fontSize:13,fontWeight:600}}>{user.name}</div><div style={{fontSize:11,color:"var(--muted-foreground)"}}>{user.email}</div></div>
                <div style={{padding:"5px"}}><button className="btn btn-ghost btn-sm" style={{width:"100%",justifyContent:"flex-start"}} onClick={onLogout}><Icon.LogOut size={14}/> Sign out</button></div>
              </div>
            )}
          </div>
        </header>
        <main className="app-main" style={{flex:1,overflowY:"auto",padding:"20px 22px"}} onClick={()=>setProfileOpen(false)}>
          {children}
        </main>
      </div>
    </div>
  );
}

function LoginScreen({ onLogin, onGuestVisit, onGuestManage }: { onLogin: (u:User)=>void; onGuestVisit:()=>void; onGuestManage:()=>void }) {
  const [mode,setMode]=useState<"login"|"register">("login");
  const [email,setEmail]=useState(""); const [pw,setPw]=useState(""); const [showPw,setShowPw]=useState(false);
  const [err,setErr]=useState(""); const [loading,setLoading]=useState(false);
  const [forgot,setForgot]=useState(false); const [fpEmail,setFpEmail]=useState(""); const [fpSent,setFpSent]=useState(false);
  const [remember,setRemember]=useState(false);
  const [form,setForm]=useState({firstName:"",lastName:"",phone:"",role:"student",studentNumber:"",staffNumber:"",department:"",visitorId:"",password:"",confirmPassword:""});

  const handleLogin = async () => {
    if (!email || !pw) return;
    setLoading(true); setErr("");
    try { onLogin(await apiLogin(email, pw, remember)); }
    catch (error) { setErr(error instanceof Error ? error.message : "Unable to sign in."); }
    finally { setLoading(false); }
  };

  const upd=(k:string,v:string)=>setForm(f=>({...f,[k]:v}));
  const handleRegister=async()=>{
    setErr("");
    if(!form.firstName.trim()||!form.lastName.trim()||!email.trim()||!form.password){setErr("First name, surname, email and password are required.");return;}
    if(form.password.length<8){setErr("Password must be at least 8 characters.");return;}
    if(form.password!==form.confirmPassword){setErr("Passwords do not match.");return;}
    if(form.role==="student"&&!form.studentNumber.trim()){setErr("Student number is required for student accounts.");return;}
    if(form.role==="staff"&&!form.staffNumber.trim()){setErr("Staff number is required for staff accounts.");return;}
    setLoading(true);
    try{
      const result=await registerUser({firstName:form.firstName.trim(),lastName:form.lastName.trim(),email:email.trim(),phone:form.phone.trim(),role:form.role,studentNumber:form.studentNumber.trim(),staffNumber:form.staffNumber.trim(),department:form.department.trim(),visitorId:form.visitorId.trim(),password:form.password},remember);
      onLogin(result.user);
    }catch(error){setErr(error instanceof Error?error.message:"Unable to create account.");}
    finally{setLoading(false);}
  };

  if (forgot) return (
    <div className="auth-reset-layout" style={{minHeight:"100vh",background:"#F5F6F8",display:"flex",alignItems:"center",justifyContent:"center",padding:24}}>
      <div className="card auth-reset-card" style={{width:400,padding:"36px 32px"}}>
        <button className="btn btn-ghost btn-sm" onClick={()=>setForgot(false)} style={{marginBottom:14}}><Icon.ArrowLeft size={14}/> Back</button>
        {fpSent ? (
          <div style={{textAlign:"center"}}>
            <div style={{width:52,height:52,borderRadius:"50%",background:"#DCFCE7",display:"flex",alignItems:"center",justifyContent:"center",margin:"0 auto 14px"}}><Icon.Check size={22} style={{color:"#16A34A"}}/></div>
            <h2 style={{fontFamily:"Outfit",fontWeight:700,fontSize:19,marginBottom:6}}>Password reset unavailable</h2>
            <p style={{fontSize:13,color:"var(--muted-foreground)",lineHeight:1.6}}>Self-service password reset is not configured. Please contact the UFS parking office for help with your account.</p>
            <button className="btn btn-primary btn-sm" style={{marginTop:18,width:"100%",justifyContent:"center"}} onClick={()=>setForgot(false)}>Return to Login</button>
          </div>
        ) : (
          <>
            <h2 style={{fontFamily:"Outfit",fontWeight:700,fontSize:20,marginBottom:6}}>Reset Password</h2>
            <p style={{fontSize:13,color:"var(--muted-foreground)",marginBottom:20,lineHeight:1.5}}>Password reset is not available in this system yet. Contact the UFS parking office to recover access.</p>
            <label className="form-label">Email Address</label>
            <input className="form-input" type="email" value={fpEmail} onChange={e=>setFpEmail(e.target.value)} placeholder="yourname@ufs.ac.za" style={{marginBottom:14}}/>
            <button className="btn btn-primary" style={{width:"100%",justifyContent:"center"}} onClick={()=>setFpSent(true)}>Show account help</button>
          </>
        )}
      </div>
    </div>
  );

  return (
    <div className="auth-layout" style={{minHeight:"100vh",background:"#F5F6F8",display:"flex"}}>
      <div className="auth-hero" style={{flex:"0 0 460px",background:"#1B3A6B",display:"flex",flexDirection:"column",justifyContent:"space-between",padding:"44px 44px 36px"}}>
        <div style={{display:"flex",alignItems:"center",gap:11}}>
          <div style={{width:38,height:38,borderRadius:9,background:"#C9A227",display:"flex",alignItems:"center",justifyContent:"center"}}><Icon.ParkingSquare size={19} className="text-white"/></div>
          <div><div style={{fontFamily:"Outfit",fontWeight:800,fontSize:15,color:"white",letterSpacing:"-0.02em"}}>Campus Compass</div><div style={{fontSize:10,color:"rgba(255,255,255,0.45)"}}>University Smart Parking System</div></div>
        </div>
        <div>
          <div style={{display:"inline-flex",alignItems:"center",gap:7,background:"rgba(201,162,39,0.2)",border:"1px solid rgba(201,162,39,0.35)",borderRadius:6,padding:"5px 11px",marginBottom:24}}>
            <div style={{width:6,height:6,borderRadius:"50%",background:"#C9A227"}}/><span style={{fontSize:11,color:"#F0D57A",fontWeight:600,fontFamily:"Outfit"}}>University of the Free State</span>
          </div>
          <h1 style={{fontFamily:"Outfit",fontSize:36,fontWeight:800,color:"white",lineHeight:1.15,letterSpacing:"-0.03em",marginBottom:14}}>Where technology<br/>meets direction.</h1>
          <p style={{fontSize:14,color:"rgba(255,255,255,0.6)",lineHeight:1.7,maxWidth:320}}>Manage permits, register campus visits, and find parking areas on the official Bloemfontein campus map.</p>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginTop:32}}>
            {[{n:"P1–P18",l:"Map parking areas"},{n:"No account",l:"For one-time visits"},{n:"Role-based",l:"Permit access"},{n:"QR passes",l:"Server verified"}].map(s=>(
              <div key={s.l} style={{background:"rgba(255,255,255,0.06)",borderRadius:8,padding:"12px 14px"}}><div style={{fontFamily:"Outfit",fontSize:18,fontWeight:700,color:"#C9A227"}}>{s.n}</div><div style={{fontSize:11,color:"rgba(255,255,255,0.5)",marginTop:1}}>{s.l}</div></div>
            ))}
          </div>
        </div>
        <div style={{fontSize:11,color:"rgba(255,255,255,0.25)"}}>© 2026 UFS Campus Compass Solutions</div>
      </div>

      <div className="auth-content" style={{flex:1,display:"flex",alignItems:"center",justifyContent:"center",padding:24,overflowY:"auto"}}>
        <div style={{width:"100%",maxWidth:430}}>
          {mode==="login" ? (
            <>
              <h2 style={{fontFamily:"Outfit",fontSize:24,fontWeight:700,color:"var(--foreground)",marginBottom:5}}>Sign in to your account</h2>
              <p style={{fontSize:13,color:"var(--muted-foreground)",marginBottom:24}}>Use your UFS credentials to access the parking system.</p>
              {err && <div style={{marginBottom:16}}><AlertBox type="error">{err}</AlertBox></div>}
              <div style={{marginBottom:14}}><label className="form-label">Email Address</label><input className="form-input" type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="yourname@ufs.ac.za" onKeyDown={e=>e.key==="Enter"&&handleLogin()}/></div>
              <div style={{marginBottom:8}}>
                <label className="form-label">Password</label>
                <div style={{position:"relative"}}>
                  <input className="form-input" type={showPw?"text":"password"} value={pw} onChange={e=>setPw(e.target.value)} placeholder="Enter your password" style={{paddingRight:42}} onKeyDown={e=>e.key==="Enter"&&handleLogin()}/>
                  <button onClick={()=>setShowPw(!showPw)} style={{position:"absolute",right:10,top:"50%",transform:"translateY(-50%)",background:"none",border:"none",cursor:"pointer",color:"var(--muted-foreground)",padding:2}}>{showPw?<Icon.EyeOff size={15}/>:<Icon.Eye size={15}/>}</button>
                </div>
              </div>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:22}}>
                <label style={{display:"flex",alignItems:"center",gap:7,fontSize:13,cursor:"pointer"}}><input type="checkbox" checked={remember} onChange={e=>setRemember(e.target.checked)} style={{accentColor:"#1B3A6B"}}/>Remember me</label>
                <button className="btn btn-ghost btn-sm" onClick={()=>setForgot(true)} style={{fontSize:13,color:"#1B3A6B",padding:0}}>Forgot password?</button>
              </div>
              <button className="btn btn-primary btn-lg" style={{width:"100%",justifyContent:"center"}} onClick={handleLogin} disabled={loading||!email||!pw}>{loading?"Signing in…":"Sign In"}</button>
              <button className="btn btn-secondary" style={{width:"100%",justifyContent:"center",marginTop:9}} onClick={()=>{setMode("register");setErr("")}}>Create an account</button>
              <button className="btn btn-secondary" style={{width:"100%",justifyContent:"center",marginTop:8}} onClick={onGuestVisit}>Register a one-time campus visit</button>
              <button className="btn btn-ghost btn-sm" style={{width:"100%",justifyContent:"center",marginTop:4}} onClick={onGuestManage}>Manage or cancel an existing visit</button>
              <div style={{marginTop:24,padding:14,background:"#F0F4FA",borderRadius:8,border:"1px solid var(--border)"}}>
                <p style={{fontSize:11,fontWeight:700,color:"var(--muted-foreground)",marginBottom:9,textTransform:"uppercase",letterSpacing:"0.06em"}}>Demo accounts — password: password</p>
                {[{label:"Student/Staff",email:"student@ufs.ac.za",c:"#1B3A6B"},{label:"Administrator",email:"admin@ufs.ac.za",c:"#1B3A6B"},{label:"Security",email:"security@ufs.ac.za",c:"#1A3A2E"}].map(a=>(
                  <button key={a.email} className="btn btn-secondary btn-sm" style={{width:"100%",justifyContent:"flex-start",gap:8,marginBottom:5}} onClick={()=>{setEmail(a.email);setPw("password");}}>
                    <span style={{width:8,height:8,borderRadius:"50%",background:a.c,flexShrink:0}}/><span style={{fontWeight:600,minWidth:78,fontSize:12}}>{a.label}</span><span style={{color:"var(--muted-foreground)",fontFamily:"JetBrains Mono",fontSize:10}}>{a.email}</span>
                  </button>
                ))}
              </div>
            </>
          ) : (
            <>
              <button className="btn btn-ghost btn-sm" onClick={()=>{setMode("login");setErr("")}} style={{marginBottom:12}}><Icon.ArrowLeft size={14}/> Back to login</button>
              <h2 style={{fontFamily:"Outfit",fontSize:24,fontWeight:700,marginBottom:5}}>Create your account</h2>
              <p style={{fontSize:13,color:"var(--muted-foreground)",marginBottom:18}}>Register a student or staff account. Administrator and security accounts are provisioned by the system. One-time visitors do not need an account.</p>
              {err && <div style={{marginBottom:14}}><AlertBox type="error">{err}</AlertBox></div>}
              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12}}>
                <div><label className="form-label">First Name *</label><input className="form-input" value={form.firstName} onChange={e=>upd("firstName",e.target.value)} /></div>
                <div><label className="form-label">Surname *</label><input className="form-input" value={form.lastName} onChange={e=>upd("lastName",e.target.value)} /></div>
              </div>
              <div style={{marginTop:12}}><label className="form-label">Email Address *</label><input className="form-input" type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="name@example.com" /></div>
              <div style={{marginTop:12}}><label className="form-label">Phone Number</label><input className="form-input" value={form.phone} onChange={e=>upd("phone",e.target.value)} placeholder="e.g. 0712345678" /></div>
              <div style={{marginTop:12}}><label className="form-label">Account Type *</label><select className="form-input" value={form.role} onChange={e=>upd("role",e.target.value)}><option value="student">Student</option><option value="staff">Staff</option></select><p style={{fontSize:11,color:"var(--muted-foreground)",marginTop:6}}>One-time visitors can register a visit without making an account.</p></div>
              {form.role==="student"&&<><div style={{marginTop:12}}><label className="form-label">Student Number *</label><input className="form-input" value={form.studentNumber} onChange={e=>upd("studentNumber",e.target.value)} /></div><div style={{marginTop:12}}><label className="form-label">Faculty / Department</label><input className="form-input" value={form.department} onChange={e=>upd("department",e.target.value)} placeholder="Faculty or department" /></div></>}
              {form.role==="staff"&&<><div style={{marginTop:12}}><label className="form-label">Staff Number *</label><input className="form-input" value={form.staffNumber} onChange={e=>upd("staffNumber",e.target.value)} /></div><div style={{marginTop:12}}><label className="form-label">Faculty / Department</label><input className="form-input" value={form.department} onChange={e=>upd("department",e.target.value)} placeholder="Faculty or department" /></div></>}
              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12,marginTop:12}}>
                <div><label className="form-label">Password *</label><input className="form-input" type="password" value={form.password} onChange={e=>upd("password",e.target.value)} placeholder="At least 8 characters" /></div>
                <div><label className="form-label">Confirm Password *</label><input className="form-input" type="password" value={form.confirmPassword} onChange={e=>upd("confirmPassword",e.target.value)} placeholder="Repeat password" /></div>
              </div>
              <button className="btn btn-primary btn-lg" style={{width:"100%",justifyContent:"center",marginTop:18}} onClick={handleRegister} disabled={loading}>{loading?"Creating account…":"Create Account"}</button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function VisitRegistrationForm({ onBack, hostUser, onCreated }: { onBack?:()=>void; hostUser?:User; onCreated?:()=>void }) {
  const tomorrowDate=new Date();tomorrowDate.setDate(tomorrowDate.getDate()+1);
  const tomorrow=[tomorrowDate.getFullYear(),String(tomorrowDate.getMonth()+1).padStart(2,"0"),String(tomorrowDate.getDate()).padStart(2,"0")].join("-"),inventory=useCampusInventory();
  const [form,setForm]=useState({fullName:"",email:"",contactNumber:"",visitDate:tomorrow,arrivalTime:"09:00",departureTime:"13:00",vehicleRegistration:"",purposeOfVisit:"Meeting / Appointment",parkingLocationId:"P01"});
  const [selected,setSelected]=useState("P01"),[pass,setPass]=useState<any|null>(null),[saving,setSaving]=useState(false),[reserving,setReserving]=useState(false),[error,setError]=useState(""),[reservationError,setReservationError]=useState("");
  const upd=(key:string,value:string)=>setForm(f=>({...f,[key]:value}));
  const selectedLocation=CAMPUS_PARKING_LOCATIONS.find(l=>l.id===selected)||CAMPUS_PARKING_LOCATIONS[0],selectedStats=inventory[selected],selectedStatus=getLocationStatus(selectedLocation,inventory);
  const submit=async()=>{setSaving(true);setError("");try{const result=hostUser?await createStaffGuestVisit({...form,parkingLocationId:selected}):await registerGuestVisit({...form,parkingLocationId:selected});if(!hostUser&&result.reference_number&&result.pass_token)saveGuestPass({reference_number:result.reference_number,pass_token:result.pass_token});setPass(result);onCreated?.();}catch(e){setError(e instanceof Error?e.message:"Unable to register this visit.");}finally{setSaving(false);}};
  const reserve=async()=>{if(!pass?.reference_number||!pass?.pass_token)return;setReserving(true);setReservationError("");try{const result=await reserveGuestParking(pass.reference_number,pass.pass_token);setPass((cur:any)=>({...cur,reservation:result}));onCreated?.();}catch(e){setReservationError(e instanceof Error?e.message:"Could not reserve a bay.");}finally{setReserving(false);}};
  const cancel=async()=>{if(!pass?.reference_number||!pass?.pass_token)return;setReserving(true);try{await cancelGuestParking(pass.reference_number,pass.pass_token);setPass((cur:any)=>({...cur,reservation:{...cur.reservation,status:"CANCELLED"}}));onCreated?.();}catch(e){setReservationError(e instanceof Error?e.message:"Could not cancel this reservation.");}finally{setReserving(false);}};
  if(pass)return <div className="card guest-pass-card" style={{maxWidth:620,margin:"0 auto",padding:30,textAlign:"center"}}>
    <div style={{width:52,height:52,borderRadius:50,background:"#DCFCE7",display:"grid",placeItems:"center",margin:"0 auto 12px",color:"#15803D"}}><Icon.Check size={24}/></div>
    <h2 style={{fontFamily:"Outfit",fontSize:21,fontWeight:800}}>Visit registered</h2><p style={{fontSize:13,color:"var(--muted-foreground)",margin:"8px 0 16px"}}>{hostUser?"Share this pass with your visitor.":"Save or print this pass. No account is required."}</p>
    <div style={{display:"inline-grid",placeItems:"center",padding:14,background:"white",border:"1px solid var(--border)",borderRadius:10,marginBottom:12}}><QRCode value={pass.qrValue} size={190}/></div>
    <div style={{fontSize:11,color:"var(--muted-foreground)"}}>Visit reference</div><div style={{fontFamily:"JetBrains Mono",fontWeight:800,fontSize:18,color:"#1B3A6B",margin:"4px 0 12px"}}>{pass.reference_number}</div>
    <div style={{maxWidth:440,margin:"0 auto 14px",padding:12,borderRadius:8,background:"#F8FAFC",border:"1px solid var(--border)",textAlign:"left"}}><div style={{fontSize:11,fontWeight:700,marginBottom:4}}>Private visit pass code</div><code style={{fontSize:10,overflowWrap:"anywhere",userSelect:"all"}}>{pass.pass_token}</code><p style={{fontSize:10,color:"var(--muted-foreground)",marginTop:5}}>{hostUser?"Share this code and the visit reference with your visitor so they can manage the reservation later.":"Saved in this browser. Keep the reference and pass code if you need to manage the visit from another device."}</p></div>
    <div style={{fontSize:12,color:"var(--muted-foreground)",marginBottom:9}}>P{selectedLocation.number} · {selectedLocation.name} · {form.visitDate} · {form.arrivalTime}–{form.departureTime}</div>
    <a className="btn btn-secondary btn-sm" style={{marginBottom:16}} href={googleMapsUrl(selectedLocation.name)} target="_blank" rel="noreferrer"><Icon.Map size={14}/> Open area in Google Maps</a>
    {pass.reservation&&pass.reservation.status!=="CANCELLED"?<div className="guest-reservation-confirmation"><AlertBox type="success">Bay {pass.reservation.bay_number} is reserved for your visit.</AlertBox>{!pass.reservation.physical_location_confirmed&&<div style={{marginTop:8}}><AlertBox type="warning">This is a sequential reservation label. Until an on-site sign matches this number, ask Security to direct you to the assigned space.</AlertBox></div>}{pass.reservation.status==="CONFIRMED"&&<button className="btn btn-ghost btn-sm" style={{marginTop:6}} onClick={cancel} disabled={reserving}>Cancel this bay reservation</button>}</div>:<div className="guest-reserve-action"><p style={{fontSize:12,color:"var(--muted-foreground)",marginBottom:9}}>{pass.reservation?.status==="CANCELLED"?"Reservation cancelled.":"No bay could be assigned; your pass remains valid and Security can direct you."}</p>{pass.reservation?.status==="CANCELLED"&&<button className="btn btn-secondary btn-sm" onClick={reserve} disabled={reserving}>Reserve a bay again</button>}{reservationError&&<AlertBox type="warning">{reservationError}</AlertBox>}</div>}
    <div className="guest-pass-actions"><button className="btn btn-primary" onClick={()=>window.print()}><Icon.Download size={14}/> Print / Save pass</button><button className="btn btn-secondary" onClick={()=>{setPass(null);setForm(f=>({...f,fullName:"",email:"",contactNumber:"",vehicleRegistration:""}));}}>{hostUser?"Register another visitor":"Register another visit"}</button>{onBack&&<button className="btn btn-ghost" onClick={onBack}>Back to sign in</button>}</div>
    <div className="guest-pass-email-note"><AlertBox type="info">Email is not configured. Save or print this pass before leaving.</AlertBox></div>
  </div>;
  return <div className="guest-visit-page"><PageTitle title={hostUser?"Register a visitor":"Register a campus visit"} subtitle={hostUser?"Arrange a visit for your guest. They do not need an account.":"One-time visitors can register without creating an account."}/>{onBack&&<button className="btn btn-ghost btn-sm" onClick={onBack} style={{marginBottom:12}}><Icon.ArrowLeft size={14}/> Back to sign in</button>}{error&&<div style={{marginBottom:14}}><AlertBox type="error">{error}</AlertBox></div>}
    <div className="guest-visit-layout"><div className="card guest-visit-form"><h3 style={{fontFamily:"Outfit",fontWeight:700,fontSize:15,marginBottom:14}}>Visitor and visit details</h3><div className="guest-visit-fields">
      {[{label:"Visitor name *",key:"fullName"},{label:"Email *",key:"email",type:"email"},{label:"Phone *",key:"contactNumber"},{label:"Vehicle registration *",key:"vehicleRegistration"},{label:"Visit date *",key:"visitDate",type:"date"},{label:"Arrival *",key:"arrivalTime",type:"time"},{label:"Departure *",key:"departureTime",type:"time"}].map(field=><div key={field.key} className="guest-visit-field"><label className="form-label">{field.label}</label><input className="form-input" type={field.type||"text"} value={(form as any)[field.key]} onChange={e=>upd(field.key,e.target.value)} required/></div>)}
      <div className="guest-visit-purpose"><label className="form-label">Purpose of visit *</label><select className="form-input" value={form.purposeOfVisit} onChange={e=>upd("purposeOfVisit",e.target.value)}><option>Meeting / Appointment</option><option>Conference</option><option>Interview</option><option>Delivery</option><option>Other</option></select></div></div>
      <div style={{marginTop:14}}><AlertBox type="info">The system automatically assigns a sequential visitor bay for the requested time when one is available. No account is required for a one-time visit.</AlertBox></div><button className="btn btn-primary" style={{marginTop:16,width:"100%",justifyContent:"center"}} onClick={submit} disabled={saving}>{saving?"Registering…":"Register visit and assign bay"}</button></div>
    <div className="card guest-location-picker"><div className="guest-location-heading"><div><h3 style={{fontFamily:"Outfit",fontWeight:700,fontSize:15}}>Choose a parking area</h3><p style={{fontSize:11,color:"var(--muted-foreground)",marginTop:3}}>Tap a marker or select a location.</p></div><select className="form-input guest-location-select" value={selected} onChange={e=>{setSelected(e.target.value);upd("parkingLocationId",e.target.value);}}>{CAMPUS_PARKING_LOCATIONS.filter(l=>l.audience==="VISITOR").map(l=><option key={l.id} value={l.id}>P{l.number} · {l.name}</option>)}</select></div>
      <CampusMap selected={selected} inventory={inventory} userRole={"visitor"} onSelect={id=>{setSelected(id);upd("parkingLocationId",id);}}/>
      <div className="guest-selected-area"><div><strong>P{selectedLocation.number} · {selectedLocation.name}</strong><div className="guest-area-metrics">{selectedStats&&Number(selectedStats.capacity)>0?selectedStats.available+" visitor slots available of "+selectedStats.capacity+" · "+selectedStats.occupied+" checked in · "+selectedStats.reserved+" reserved":"Visitor reservation slots are not configured for this area."}</div></div><Badge status={selectedStatus}/></div>
      <p style={{fontSize:10,color:"var(--muted-foreground)",marginTop:9}}>Availability reflects reservations and Security check-ins. Sequential labels need matching on-site signs before they can direct a driver to a precise space.</p></div></div></div>;
}
function GuestVisitManager({ onBack, onRegister }: { onBack:()=>void; onRegister:()=>void }) {
  const [saved,setSaved]=useState(readSavedGuestPasses),[reference,setReference]=useState(readSavedGuestPasses()[0]?.reference_number||""),[passToken,setPassToken]=useState(readSavedGuestPasses()[0]?.pass_token||""),[visit,setVisit]=useState<any|null>(null),[loading,setLoading]=useState(false),[error,setError]=useState(""),[message,setMessage]=useState("");
  const lookup=async(ref=reference,token=passToken)=>{setLoading(true);setError("");setMessage("");setVisit(null);try{const result=await getGuestVisit(ref.trim(),token.trim());setVisit(result);setReference(result.reference_number);}catch(e){setError(e instanceof Error?e.message:"Could not find this visit.");}finally{setLoading(false);}};
  const cancel=async()=>{if(!visit||!passToken)return;setLoading(true);setError("");setMessage("");try{const result=await cancelGuestParking(visit.reference_number,passToken);setVisit((current:any)=>({...current,reservation_status:result.status,bay_number:null}));setMessage(result.message||"Reservation cancelled. Your visit pass remains valid.");setSaved(readSavedGuestPasses());}catch(e){setError(e instanceof Error?e.message:"Could not cancel this reservation.");}finally{setLoading(false);}};
  const cancellable=visit?.reservation_status==="CONFIRMED"&&new Date(`${String(visit.visit_date).slice(0,10)}T${String(visit.arrival_time).slice(0,5)}:00+02:00`).getTime()>Date.now();
  return <div className="card" style={{maxWidth:620,margin:"0 auto",padding:24}}><button className="btn btn-ghost btn-sm" onClick={onBack} style={{marginBottom:14}}><Icon.ArrowLeft size={14}/> Back to sign in</button><PageTitle title="Manage a one-time visit" subtitle="Look up your visit using its reference and private pass code. No account is needed."/>
    {error&&<div style={{marginBottom:12}}><AlertBox type="error">{error}</AlertBox></div>}{message&&<div style={{marginBottom:12}}><AlertBox type="success">{message}</AlertBox></div>}
    <div style={{display:"grid",gap:12}}><div><label className="form-label">Visit reference</label><input className="form-input" value={reference} onChange={e=>setReference(e.target.value)} placeholder="VISIT-…"/></div><div><label className="form-label">Private pass code</label><input className="form-input" value={passToken} onChange={e=>setPassToken(e.target.value)} placeholder="The code shown below the QR pass"/></div><button className="btn btn-primary" onClick={()=>lookup()} disabled={loading||!reference||!passToken}>{loading?"Loading…":"Find my visit"}</button></div>
    {visit&&<section style={{marginTop:18,padding:16,border:"1px solid var(--border)",borderRadius:8}}><div style={{display:"flex",justifyContent:"space-between",gap:8,alignItems:"center",marginBottom:10}}><h2 style={{fontFamily:"Outfit",fontSize:16,fontWeight:700}}>Visit {visit.reference_number}</h2><Badge status={visit.reservation_status||"NO BAY RESERVED"}/></div><div style={{fontSize:12,lineHeight:1.9,color:"var(--foreground)"}}><div><b>Visitor:</b> {visit.full_name}</div><div><b>Visit:</b> {String(visit.visit_date).slice(0,10)} · {String(visit.arrival_time).slice(0,5)}–{String(visit.departure_time).slice(0,5)}</div><div><b>Vehicle:</b> {visit.vehicle_registration}</div><div><b>Parking:</b> P{visit.map_number} · {visit.location_name}{visit.bay_number?` · Bay ${visit.bay_number}`:""}</div></div>{cancellable?<button className="btn btn-secondary" style={{marginTop:12,color:"#B91C1C"}} onClick={cancel} disabled={loading}>Cancel parking reservation</button>:visit.reservation_status==="CONFIRMED"?<div style={{marginTop:12}}><AlertBox type="warning">The visit window has started; this reservation can no longer be cancelled here.</AlertBox></div>:<p style={{fontSize:12,color:"var(--muted-foreground)",marginTop:12}}>There is no active parking reservation to cancel. Your visit pass is still available.</p>}</section>}
    {saved.length>0&&<div style={{marginTop:18,borderTop:"1px solid var(--border)",paddingTop:14}}><h3 style={{fontSize:12,fontWeight:700,marginBottom:8}}>Passes saved in this browser</h3>{saved.map(item=><button key={item.reference_number} className="btn btn-secondary btn-sm" style={{margin:"0 7px 7px 0"}} onClick={()=>{setReference(item.reference_number);setPassToken(item.pass_token);lookup(item.reference_number,item.pass_token);}}>Visit {item.reference_number}</button>)}</div>}
    <button className="btn btn-ghost btn-sm" style={{display:"flex",margin:"16px auto 0"}} onClick={onRegister}>Register a new one-time visit</button>
  </div>;
}

function StaffVisitors({ user }: { user:User }) {
  const [visits,setVisits]=useState<any[]>([]);
  const [error,setError]=useState("");
  const load=async()=>{try{setVisits(await getStaffGuestVisits());setError("");}catch(e){setError(apiError(e));}};
  useEffect(()=>{load();},[]);
  return <div className="staff-visitors-page"><PageTitle title="Visitor requests" subtitle="Register campus visits for your guests without asking them to create an account." action={<button className="btn btn-secondary btn-sm" onClick={load}><Icon.Navigation size={13}/> Refresh</button>}/>{error&&<div style={{marginBottom:14}}><AlertBox type="error">{error}</AlertBox></div>}<VisitRegistrationForm hostUser={user} onCreated={load}/><div className="card staff-visit-history" style={{marginTop:18,padding:18}}><h3 style={{fontFamily:"Outfit",fontWeight:700,fontSize:15,marginBottom:12}}>Visits you registered</h3>{visits.length===0?<p style={{fontSize:12,color:"var(--muted-foreground)"}}>No visitor requests yet.</p>:<div style={{overflowX:"auto"}}><table style={{width:"100%",borderCollapse:"collapse",fontSize:12}}><thead><tr>{["Visitor","Date","Vehicle","Parking area","Assigned bay","Reference","Status"].map(h=><th key={h} style={{textAlign:"left",padding:"8px",borderBottom:"1px solid var(--border)",color:"var(--muted-foreground)",whiteSpace:"nowrap"}}>{h}</th>)}</tr></thead><tbody>{visits.map(v=><tr key={v.guest_visit_id}>{[v.full_name,new Date(v.visit_date).toLocaleDateString(),v.vehicle_registration,v.location_name,v.assigned_bay||"Not reserved",v.reference_number,v.reservation_status||v.status].map((x:any,i)=><td key={i} style={{padding:"9px 8px",borderBottom:"1px solid var(--border)",whiteSpace:i===5?"nowrap":undefined}}>{x||"—"}</td>)}</tr>)}</tbody></table></div>}</div></div>;
}

function StudentDashboard({ user, setScreen }: { user:User; setScreen:(s:string)=>void }) {
  const [permit,setPermit]=useState<any|null>(null); const [notifications,setNotifications]=useState<any[]>([]); const [applications,setApplications]=useState<any[]>([]); const [loading,setLoading]=useState(true); const [error,setError]=useState("");
  const load=async()=>{setLoading(true);setError("");try{const [p,n,a]=await Promise.all([getMyPermits(),getNotifications(),getMyApplications()]);setPermit(p.find((x:any)=>String(x.status).toUpperCase()==="ACTIVE")||p[0]||null);setNotifications(n);setApplications(a);}catch(e){setError(apiError(e));}finally{setLoading(false);}};
  useEffect(()=>{load();},[]);
  const unread=notifications.filter(n=>!n.is_read).length; const appStatus=applications[0]?.status; const routePrefix=user.role==="staff"?"staff":"student";
  const stats=[{label:"Permit status",value:permit?.status||appStatus||"No application",icon:Icon.Permit,color:permit?.status==="ACTIVE"?"#16A34A":"#D97706",bg:permit?.status==="ACTIVE"?"#DCFCE7":"#FEF9C3"},{label:"Access",value:permit?"Campus-wide*":"Apply to request",icon:Icon.ParkingSquare,color:"#1B3A6B",bg:"#DBEAFE"},{label:"Vehicle on permit",value:permit?.licence_plate||"No active permit",icon:Icon.Car,color:"#1B3A6B",bg:"#DBEAFE"},{label:"Unread notifications",value:unread,icon:Icon.Bell,color:"#DC2626",bg:"#FEE2E2"}];
  return <div><PageTitle title={`Welcome back, ${user.name.split(" ")[0]}`} subtitle="Your permit and campus parking information." action={<button className="btn btn-secondary btn-sm" onClick={load}><Icon.Navigation size={12}/> Refresh</button>}/>{error&&<div style={{marginBottom:14}}><AlertBox type="error">{error}</AlertBox></div>}<div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:14,marginBottom:20}}>{stats.map(s=><div key={s.label} className="stat-card"><div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:7}}><div style={{fontSize:11,color:"var(--muted-foreground)"}}>{s.label}</div><s.icon size={16} style={{color:s.color}}/></div><div style={{fontFamily:"Outfit",fontSize:17,fontWeight:700,color:s.color}}>{loading?"…":s.value}</div></div>)}</div><div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:16}}><div className="card" style={{padding:20}}><div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:12}}><h3 style={{fontFamily:"Outfit",fontWeight:700,fontSize:15}}>Current permit</h3><Badge status={permit?.status||"Not issued"}/></div>{permit?<div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginBottom:14}}>{[{label:"Permit number",value:permit.permit_number},{label:"Type",value:permit.type_name},{label:"Vehicle",value:permit.licence_plate},{label:"Access",value:"Campus-wide; area restrictions apply"},{label:"Issued",value:fmtDate(permit.issue_date)},{label:"Expires",value:fmtDate(permit.expiry_date)}].map(i=><div key={i.label}><div style={{fontSize:10,color:"var(--muted-foreground)"}}>{i.label}</div><div style={{fontSize:12,fontWeight:700,marginTop:2}}>{i.value||"—"}</div></div>)}</div>:<p style={{fontSize:12,color:"var(--muted-foreground)",marginBottom:14}}>{appStatus?`Latest application: ${appStatus}.`:"No parking permit application has been submitted."}</p>}<button className="btn btn-primary btn-sm" style={{width:"100%",justifyContent:"center"}} onClick={()=>setScreen(routePrefix+"-"+(permit?"permit":"apply"))}>{permit?"View permit and QR":"Apply for permit"}</button></div><div className="card" style={{padding:20}}><h3 style={{fontFamily:"Outfit",fontWeight:700,fontSize:15,marginBottom:12}}>Campus parking</h3><p style={{fontSize:12,color:"var(--muted-foreground)",lineHeight:1.6,marginBottom:14}}>Find P1–P18 on the official Bloemfontein map. Visitor slot availability updates from reservations and Security check-ins. Member occupancy updates from their active app parking sessions. Check posted signs and restrictions before parking.</p><div style={{display:"flex",gap:8,flexWrap:"wrap"}}><button className="btn btn-primary btn-sm" onClick={()=>setScreen(routePrefix+"-parking-session")}><Icon.ParkingSquare size={13}/> Check in / out</button><button className="btn btn-secondary btn-sm" onClick={()=>setScreen(routePrefix+"-map")}><Icon.Map size={13}/> Open parking map</button><button className="btn btn-secondary btn-sm" onClick={()=>setScreen(routePrefix+"-fines")}><Icon.FileText size={13}/> View fines</button>{user.role==="staff"&&<button className="btn btn-primary btn-sm" onClick={()=>setScreen("staff-visitors")}><Icon.Users size={13}/> Register visitor</button>}</div></div></div><p style={{fontSize:10,color:"var(--muted-foreground)",marginTop:10}}>* Campus-wide permit eligibility remains subject to each parking area's restrictions and posted signs.</p></div>;
}

function MemberParkingSession({ setScreen, rolePrefix }: { setScreen:(s:string)=>void; rolePrefix:"student"|"staff" }) {
  const [data,setData]=useState<any>({activeSession:null,options:[]}),[locationId,setLocationId]=useState(""),[permitId,setPermitId]=useState(""),[loading,setLoading]=useState(true),[working,setWorking]=useState(false),[error,setError]=useState(""),[notice,setNotice]=useState("");
  const load=async()=>{try{const result=await getMyParkingSession();setData(result);setError("");const first=result.options?.[0];if(first){setLocationId(first.location_id);setPermitId(first.eligiblePermits[0]?.permit_id||"");}}catch(e){setError(apiError(e));}finally{setLoading(false);}};
  useEffect(()=>{load();},[]);
  const chosen=data.options?.find((option:any)=>option.location_id===locationId),permits=chosen?.eligiblePermits||[];
  const start=async()=>{if(!locationId||!permitId)return;setWorking(true);setError("");setNotice("");try{await startMyParkingSession(permitId,locationId);setNotice("Parking session started. Check out when you leave so the available-space count stays current.");await load();}catch(e){setError(apiError(e));}finally{setWorking(false);}};
  const end=async()=>{setWorking(true);setError("");setNotice("");try{await endMyParkingSession();setNotice("Parking session ended and the space has been released.");await load();}catch(e){setError(apiError(e));}finally{setWorking(false);}};
  return <div><PageTitle title="My parking session" subtitle="Check in when you park and check out when you leave. Your session updates the zone’s available-space count." action={<div style={{display:"flex",gap:8}}><button className="btn btn-secondary btn-sm" onClick={load}>Refresh</button><button className="btn btn-secondary btn-sm" onClick={()=>setScreen(`${rolePrefix}-map`)}><Icon.Map size={13}/> Campus map</button></div>}/>{error&&<div style={{marginBottom:14}}><AlertBox type="error">{error}</AlertBox></div>}{notice&&<div style={{marginBottom:14}}><AlertBox type="success">{notice}</AlertBox></div>}
    {loading?<div className="card" style={{padding:24}}>Loading your permits and parking status…</div>:data.activeSession?<div className="card" style={{maxWidth:620,padding:22}}><Badge status="PARKED · SESSION ACTIVE"/><h2 style={{fontFamily:"Outfit",fontSize:20,fontWeight:800,marginTop:10}}>{data.activeSession.zone_name}</h2><p style={{fontSize:13,color:"var(--muted-foreground)",marginTop:4}}>P{data.activeSession.map_number} · {data.activeSession.location_name}</p><div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12,padding:"14px 0",margin:"12px 0",borderTop:"1px solid var(--border)",borderBottom:"1px solid var(--border)"}}><div><small style={{color:"var(--muted-foreground)"}}>Vehicle</small><strong style={{display:"block"}}>{data.activeSession.licence_plate}</strong></div><div><small style={{color:"var(--muted-foreground)"}}>Checked in</small><strong style={{display:"block"}}>{new Date(data.activeSession.entry_at).toLocaleString()}</strong></div></div><button className="btn btn-primary" onClick={end} disabled={working}>{working?"Checking out…":"Check out and release space"}</button><p style={{fontSize:11,color:"var(--muted-foreground)",marginTop:10}}>Please check out before leaving. The app does not detect departure automatically.</p></div>:<div className="card" style={{maxWidth:620,padding:22}}><h2 style={{fontFamily:"Outfit",fontSize:18,fontWeight:700,marginBottom:7}}>Start a parking session</h2><p style={{fontSize:12,color:"var(--muted-foreground)",lineHeight:1.6,marginBottom:16}}>Choose a zone your active permit allows and the vehicle you parked. The system records the time and counts your space until checkout.</p>{data.options?.length?<><div style={{marginBottom:12}}><label className="form-label">Parking zone</label><select className="form-input" value={locationId} onChange={e=>{setLocationId(e.target.value);const option=data.options.find((o:any)=>o.location_id===e.target.value);setPermitId(option?.eligiblePermits?.[0]?.permit_id||"")}}>{data.options.map((option:any)=><option key={option.location_id} value={option.location_id}>P{option.map_number} · {option.location_name} — {option.available} of {option.capacity} spaces available</option>)}</select></div><div style={{marginBottom:14}}><label className="form-label">Vehicle and permit</label><select className="form-input" value={permitId} onChange={e=>setPermitId(e.target.value)}>{permits.map((permit:any)=><option key={permit.permit_id} value={permit.permit_id}>{permit.licence_plate} · {permit.type_name} · {permit.permit_number}</option>)}</select></div><button className="btn btn-primary" onClick={start} disabled={working||!permitId}>{working?"Checking in…":"I have parked here · Check in"}</button></>:<AlertBox type="warning">No active parking permit currently allows access to a configured zone. Apply for a permit or contact Parking Administration.</AlertBox>}</div>}
    <div style={{maxWidth:620,marginTop:14}}><AlertBox type="info">Occupancy is based on active sessions started and ended by permit holders. Check out when you leave; the system cannot detect departure if you forget.</AlertBox></div></div>;
}

function StudentPermit({ setScreen, rolePrefix="student" }: { setScreen:(s:string)=>void; rolePrefix?:"student"|"staff" }) {
  const [permits,setPermits]=useState<any[]>([]);
  const [applications,setApplications]=useState<any[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");

  useEffect(()=>{
    let active=true;
    Promise.all([getMyPermits(),getMyApplications()]).then(([p,a])=>{
      if(!active)return;
      setPermits(p); setApplications(a);
    }).catch(e=>active&&setError(e instanceof Error?e.message:"Unable to load permit information."))
      .finally(()=>active&&setLoading(false));
    return()=>{active=false;};
  },[]);

  const permit=permits.find(p=>p.status==="ACTIVE")||permits[0];
  const latestApp=applications[0];
  const formatDate=(v:any)=>v?new Date(v).toLocaleDateString(undefined,{day:"2-digit",month:"short",year:"numeric"}):"—";
  const status=permit?.status||latestApp?.status||"No application";

  if(loading) return <div><PageTitle title="My Permit" subtitle="Current parking permit details and digital QR code."/><div className="card" style={{padding:26,color:"var(--muted-foreground)"}}>Loading your permit information…</div></div>;

  return (
    <div>
      <PageTitle title="My Permit" subtitle="Current parking permit details and digital QR code."/>
      {error&&<div style={{marginBottom:16}}><AlertBox type="error">{error}</AlertBox></div>}
      {!permit&&<div className="card" style={{padding:"28px",marginBottom:14}}>
        <h3 style={{fontFamily:"Outfit",fontWeight:700,fontSize:17,marginBottom:7}}>No active permit yet</h3>
        <p style={{fontSize:12,color:"var(--muted-foreground)",marginBottom:16}}>{latestApp?`Your latest application is ${latestApp.status.toLowerCase()}.`:"You have not submitted a parking permit application yet."}</p>
        <button className="btn btn-primary" onClick={()=>setScreen(`${rolePrefix}-apply`)}><Icon.Plus size={13}/> Apply for Permit</button>
      </div>}
      {permit&&<div style={{display:"grid",gridTemplateColumns:"1fr 300px",gap:18}}>
        <div>
          <div className="card" style={{padding:"22px",marginBottom:14}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:18}}>
              <div><h3 style={{fontFamily:"Outfit",fontWeight:700,fontSize:17}}>Permit {permit.permit_number}</h3><p style={{fontSize:12,color:"var(--muted-foreground)",marginTop:2}}>{permit.type_name}</p></div>
              <Badge status={String(permit.status).replace("_"," ")}/>
            </div>
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:12,marginBottom:18}}>
              {[{l:"Permit Number",v:permit.permit_number},{l:"Permit Type",v:permit.type_name},{l:"Campus access",v:"Subject to each parking area's restrictions"},{l:"Vehicle Reg.",v:permit.licence_plate},{l:"Issue Date",v:formatDate(permit.issue_date)},{l:"Expiry Date",v:formatDate(permit.expiry_date)},{l:"Applicant",v:permit.owner_name||"Current User"},{l:"Vehicle",v:`${permit.vehicle_make||""} ${permit.vehicle_model||""}`.trim()||"—"},{l:"Status",v:permit.status}].map(i=>(<div key={i.l} style={{padding:"10px 12px",background:"var(--background)",borderRadius:6,border:"1px solid var(--border)"}}><div style={{fontSize:10,color:"var(--muted-foreground)",fontWeight:500,marginBottom:3}}>{i.l}</div><div style={{fontSize:13,fontWeight:600}}>{i.v}</div></div>))}
            </div>
            <div style={{display:"flex",gap:9}}><button className="btn btn-secondary btn-sm" onClick={()=>window.print()}><Icon.Download size={13}/> Print / Save PDF</button><button className="btn btn-ghost btn-sm" onClick={()=>setScreen(`${rolePrefix}-apply`)}>Apply for Renewal</button></div>
          </div>
          <div className="card" style={{padding:"22px"}}>
            <h3 style={{fontFamily:"Outfit",fontWeight:700,fontSize:15,marginBottom:18}}>Application History</h3>
            {applications.length===0&&<p style={{fontSize:12,color:"var(--muted-foreground)"}}>No application history found.</p>}
            {applications.map((a:any,i:number)=><div key={a.application_id} className="timeline-item"><div className="timeline-dot" style={{background:i===0?"#DBEAFE":"#F1F5F9",color:i===0?"#2563EB":"#64748B",border:`2px solid ${i===0?"#2563EB":"#94A3B8"}`}}><Icon.FileText size={9}/></div><div><div style={{fontSize:13,fontWeight:600}}>{a.application_id} · {a.status}</div><div style={{fontSize:11,color:"var(--muted-foreground)",fontFamily:"JetBrains Mono"}}>Submitted {formatDate(a.submission_date||a.application_date)}</div>{a.rejection_reason&&<div style={{fontSize:11,color:"#991B1B",marginTop:3}}>Reason: {a.rejection_reason}</div>}</div></div>)}
          </div>
        </div>
        <div>
          <div className="card" style={{padding:"22px",textAlign:"center",marginBottom:14}}>
            <h3 style={{fontFamily:"Outfit",fontWeight:700,fontSize:14,marginBottom:14}}>Digital Permit</h3>
            <div style={{display:"flex",justifyContent:"center",marginBottom:10}}><QRCode value={permit.qr_code||permit.permit_number} size={130}/></div>
            <div style={{fontSize:11,color:"var(--muted-foreground)",marginBottom:3}}>Permit Reference</div>
            <div style={{fontSize:13,fontWeight:700,fontFamily:"JetBrains Mono",color:"#1B3A6B",marginBottom:12}}>{permit.permit_number}</div>
            <div style={{fontSize:11,color:"var(--muted-foreground)",lineHeight:1.5}}>Present this QR code to Campus Security for verification.</div>
          </div>
          <div className="card" style={{padding:"18px"}}>
            <h3 style={{fontFamily:"Outfit",fontWeight:700,fontSize:14,marginBottom:12}}>Permit Actions</h3>
            <div style={{display:"grid",gap:7}}>
              <button className="btn btn-secondary btn-sm" style={{justifyContent:"center"}} onClick={()=>setScreen(`${rolePrefix}-apply`)}><Icon.Plus size={13}/> Apply for New Permit</button>
              <button className="btn btn-secondary btn-sm" style={{justifyContent:"center"}} onClick={()=>setScreen(`${rolePrefix}-appeals`)}><Icon.FileText size={13}/> Submit Appeal</button>
              <div style={{fontSize:10,color:"var(--muted-foreground)",padding:"4px 3px"}}>Permit status: {status}</div>
            </div>
          </div>
        </div>
      </div>}
    </div>
  );
}

function StudentApply({ user, setScreen }: { user:User; setScreen:(s:string)=>void }) {
  const [step,setStep]=useState(0);
  const [submitted,setSubmitted]=useState(false);
  const [submitting,setSubmitting]=useState(false);
  const [submitError,setSubmitError]=useState("");
  const [applicationRef,setApplicationRef]=useState("");
  const [form,setForm]=useState({
    fname:user.name.split(" ")[0] || "",
    lname:user.name.split(" ").slice(1).join(" "),
    sno:user.id,
    email:user.email,
    phone:"",
    faculty:"",
    vreg:"",
    vmake:"",
    vmodel:"",
    vcolor:"",
    ptype:user.role === "staff" ? "staff-annual" : "student-annual"
  });
  const [agreed,setAgreed]=useState(false);
  const upd=(k:string,v:string)=>setForm(f=>({...f,[k]:v}));
  const steps=["Personal Info","Vehicle Details","Permit Type","Review & Submit"];

  const handleSubmit = async () => {
    if (!agreed) {
      setSubmitError("Please confirm that the information is accurate before submitting.");
      return;
    }
    if (!form.vreg || !form.vmake || !form.vmodel || !form.ptype) {
      setSubmitError("Please complete the required vehicle and permit fields.");
      return;
    }
    const permitMap:Record<string,string>={"student-annual":"PT-STUDENT","staff-annual":"PT-STAFF","executive-annual":"PT-EXECUTIVE",temporary:"PT-TEMP"};
    try {
      setSubmitting(true);
      setSubmitError("");
      const result=await submitPermitApplication({
        licencePlate:form.vreg,
        vehicleMake:form.vmake,
        vehicleModel:form.vmodel,
        vehicleColour:form.vcolor,
        vehicleType:"Passenger Vehicle",
        permitTypeId:permitMap[form.ptype],
        supportingDocuments:[]
      });
      setApplicationRef(result.applicationId);
      setSubmitted(true);
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : "Unable to submit the application.");
    } finally {
      setSubmitting(false);
    }
  };

  if (submitted) return (
    <div><PageTitle title="Apply for Parking Permit"/>
    <div className="card" style={{maxWidth:520,margin:"0 auto",padding:"44px 36px",textAlign:"center"}}>
      <div style={{width:58,height:58,borderRadius:"50%",background:"#DCFCE7",display:"flex",alignItems:"center",justifyContent:"center",margin:"0 auto 18px"}}><Icon.Check size={26} style={{color:"#16A34A"}}/></div>
      <h2 style={{fontFamily:"Outfit",fontWeight:700,fontSize:21,marginBottom:7}}>Application Submitted!</h2>
      <p style={{color:"var(--muted-foreground)",fontSize:13,lineHeight:1.7,marginBottom:22}}>Your application has been received and is now pending administrative review.</p>
      <div style={{background:"var(--background)",borderRadius:8,padding:"14px 18px",marginBottom:22,textAlign:"left"}}><div style={{fontSize:11,color:"var(--muted-foreground)",marginBottom:5}}>Application Reference</div><div style={{fontSize:19,fontWeight:700,fontFamily:"JetBrains Mono",color:"#1B3A6B"}}>{applicationRef}</div><div style={{fontSize:12,marginTop:5}}>Status: <Badge status="Pending"/></div></div>
        <div style={{display:"flex",gap:9,justifyContent:"center"}}><button className="btn btn-primary" onClick={()=>setScreen(`${user.role}-dashboard`)}>Back to Dashboard</button><button className="btn btn-secondary" onClick={()=>setScreen(`${user.role}-permit`)}>View My Permits</button></div>
    </div></div>
  );
  return (
    <div><PageTitle title="Apply for Parking Permit" subtitle="Complete all steps to submit your application."/>
    <div className="card" style={{maxWidth:700,padding:"26px 30px"}}>
      <Steps steps={steps} current={step}/>
      {submitError && <div style={{marginBottom:16}}><AlertBox type="error">{submitError}</AlertBox></div>}
      {step===0&&(<div><h3 style={{fontFamily:"Outfit",fontWeight:700,fontSize:15,marginBottom:16}}>Personal Information</h3><AlertBox type="info">Your registered USPMS profile information is pre-filled. Review and complete any missing fields.</AlertBox><div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:14,marginTop:18}}>{[{l:"First Name",k:"fname"},{l:"Last Name",k:"lname"},{l:"Student / Staff Number",k:"sno"},{l:"Email Address",k:"email"},{l:"Contact Number",k:"phone"},{l:"Faculty / Department",k:"faculty"}].map(f=>(<div key={f.k}><label className="form-label">{f.l}</label><input className="form-input" value={(form as any)[f.k]} onChange={e=>upd(f.k,e.target.value)}/></div>))}</div></div>)}
      {step===1&&(<div><h3 style={{fontFamily:"Outfit",fontWeight:700,fontSize:15,marginBottom:16}}>Vehicle Information</h3><div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:14}}>{[{l:"Vehicle Registration *",k:"vreg",p:"e.g. ABC 123 GP"},{l:"Vehicle Make *",k:"vmake",p:"e.g. Toyota"},{l:"Vehicle Model *",k:"vmodel",p:"e.g. Corolla"},{l:"Vehicle Colour *",k:"vcolor",p:"e.g. White"}].map(f=>(<div key={f.k}><label className="form-label">{f.l}</label><input className="form-input" value={(form as any)[f.k]} onChange={e=>upd(f.k,e.target.value)} placeholder={f.p}/></div>))}</div></div>)}
      {step===2&&(<div><h3 style={{fontFamily:"Outfit",fontWeight:700,fontSize:15,marginBottom:16}}>Permit Type and Access Rules</h3><AlertBox type="info">Permits are reviewed by the Administrator. Parking areas enforce their listed role and permit restrictions. Executive parking applications require staff verification.</AlertBox><div style={{marginTop:16}}><label className="form-label">Permit Type *</label>{[{v:"student-annual",l:"Student Annual Permit",d:"For eligible students during the academic year"},{v:"staff-annual",l:"Staff Annual Permit",d:"For eligible UFS employees during the year"},{v:"executive-annual",l:"Executive Staff Permit",d:"Request P17/P18 access; executive eligibility is checked by the Administrator"},{v:"temporary",l:"Temporary Permit (30 days)",d:"Short-term campus parking eligibility"}].filter(opt=>user.role==="staff" ? opt.v!=="student-annual" : opt.v!=="staff-annual"&&opt.v!=="executive-annual").map(opt=>(<label key={opt.v} style={{display:"flex",alignItems:"center",gap:11,padding:"11px 14px",border:`1.5px solid ${form.ptype===opt.v?"#1B3A6B":"var(--border)"}`,borderRadius:7,cursor:"pointer",background:form.ptype===opt.v?"#EEF3FF":"white",marginBottom:9}}><input type="radio" checked={form.ptype===opt.v} onChange={()=>upd("ptype",opt.v)} style={{accentColor:"#1B3A6B"}}/><div><div style={{fontSize:13,fontWeight:600}}>{opt.l}</div><div style={{fontSize:11,color:"var(--muted-foreground)"}}>{opt.d}</div></div></label>))}</div></div>)}
      {step===3&&(
        <div>
          <h3 style={{fontFamily:"Outfit",fontWeight:700,fontSize:15,marginBottom:16}}>Review Your Application</h3>
          <AlertBox type="info">Please review all information before submitting. The application will be sent to the Administrator for review.</AlertBox>
          <div style={{display:"grid",gap:14,marginTop:18}}>
            {[
              {title:"Personal Information",items:[
                {l:"Full Name",v:`${form.fname} ${form.lname}`},
                {l:"Student / Staff No.",v:form.sno},
                {l:"Email",v:form.email}
              ]},
              {title:"Vehicle Information",items:[
                {l:"Registration",v:form.vreg},
                {l:"Vehicle",v:`${form.vmake} ${form.vmodel}`},
                {l:"Colour",v:form.vcolor}
              ]},
              {title:"Permit Details",items:[
                {l:"Type",v:form.ptype},
                {l:"Access",v:"Campus parking, subject to each area's restrictions"}
              ]}
            ].map(section=>(
              <div key={section.title} style={{border:"1px solid var(--border)",borderRadius:7,overflow:"hidden"}}>
                <div style={{padding:"8px 14px",background:"var(--background)",borderBottom:"1px solid var(--border)",fontSize:12,fontWeight:700}}>{section.title}</div>
                <div style={{padding:"12px 14px",display:"grid",gridTemplateColumns:"1fr 1fr",gap:9}}>
                  {section.items.map(item=>(
                    <div key={item.l}>
                      <div style={{fontSize:10,color:"var(--muted-foreground)"}}>{item.l}</div>
                      <div style={{fontSize:12,fontWeight:600,marginTop:2}}>{item.v}</div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <label style={{display:"flex",alignItems:"flex-start",gap:9,cursor:"pointer",fontSize:12,marginTop:14}}>
            <input type="checkbox" checked={agreed} onChange={e=>setAgreed(e.target.checked)} style={{marginTop:2,accentColor:"#1B3A6B"}}/>
            I confirm all information is accurate and I agree to UFS Parking Policy terms and conditions.
          </label>
        </div>
      )}
      <div style={{display:"flex",justifyContent:"space-between",marginTop:26,paddingTop:18,borderTop:"1px solid var(--border)"}}>
        <button className="btn btn-secondary btn-sm" onClick={()=>step>0?setStep(s=>s-1):setScreen(`${user.role}-dashboard`)} disabled={submitting}><Icon.ArrowLeft size={14}/> {step===0?"Cancel":"Back"}</button>
        {step<3?<button className="btn btn-primary" onClick={()=>setStep(s=>s+1)}>Continue <Icon.ChevronRight size={14}/></button>:<button className="btn btn-accent btn-lg" onClick={handleSubmit} disabled={submitting||!agreed}><Icon.Check size={15}/> {submitting?"Submitting…":"Submit Application"}</button>}
      </div>
    </div></div>
  );
}

function StudentMap({role}:{role?:Role}) {
  const [selected,setSelected]=useState(()=>CAMPUS_PARKING_LOCATIONS.find(l=>canViewMapLocation(l,role))?.id||"P01");
  const [search,setSearch]=useState("");
  const inventory=useCampusInventory();
  const location=CAMPUS_PARKING_LOCATIONS.find(l=>l.id===selected)||CAMPUS_PARKING_LOCATIONS[0];
  const stats=inventory[selected];
  const visible=CAMPUS_PARKING_LOCATIONS.filter(l=>canViewMapLocation(l,role)&&("P"+l.number+" "+l.name).toLowerCase().includes(search.toLowerCase()));
  const status=getLocationStatus(location,inventory);
  return <div className="parking-map-page"><PageTitle title="Bloemfontein Campus Parking Map" subtitle="Browse the first 18 parking locations shown on the UFS campus map, with linked bay inventory and access status."/><section className="map-print-content"><div className="campus-map-layout"><div className="card map-print-card"><div className="map-print-heading"><h2>UFS Bloemfontein · Campus Parking Areas</h2><p>Parking locations, visitor slot availability and member app parking sessions</p></div><CampusMap selected={selected} inventory={inventory} userRole={role} onSelect={setSelected}/><p className="map-caption">Official campus map image with selectable P1–P18 locations. The map is a campus diagram, not a GPS-accurate navigation map.</p><div className="map-legend"><span><i style={{background:"#15803D"}}/>Open</span><span><i style={{background:"#D97706"}}/>Visitor slots incomplete</span><span><i style={{background:"#DC2626"}}/>Full</span><span><i style={{background:"#64748B"}}/>Restricted</span></div></div><aside className="map-sidebar"><div className="card map-area-search"><label className="form-label">Find a parking area</label><input className="form-input" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search P number or nearby building"/><div className="map-area-list">{visible.map(l=>{const itemStatus=getLocationStatus(l,inventory);const itemStats=inventory[l.id];return <button key={l.id} type="button" className="map-area-option" onClick={()=>setSelected(l.id)} aria-current={selected===l.id?"true":undefined}><span className="map-area-number">P{l.number}</span><span className="map-area-name">{l.name}</span><Badge status={itemStatus}/><small>{itemStats&&Number(itemStats.capacity)>0?`${itemStats.available} / ${itemStats.capacity} available`:itemStatus==="RESTRICTED"?"Restricted on source map":"Occupancy is app-reported"}</small></button>;})}</div></div><div className="card map-selected-area"><div className="map-selected-label">Selected area</div><h3>P{location.number} · {location.name}</h3><Badge status={status}/><div className="map-capacity-grid">{[{label:"Capacity",value:Number(stats?.capacity)>0?stats.capacity:"—"},{label:"Available",value:Number(stats?.capacity)>0?stats.available:"—"},{label:"Occupied",value:Number(stats?.capacity)>0?stats.occupied:"—"},{label:"Reserved",value:Number(stats?.capacity)>0?stats.reserved:"—"}].map(x=><div key={x.label}><b>{x.value}</b><small>{x.label}</small></div>)}</div><p>{location.note||"Check campus signs and your permit’s restrictions before parking."}</p><div className="map-action-buttons"><a className="btn btn-secondary btn-sm" href={googleMapsUrl(location.name)} target="_blank" rel="noreferrer">Open Google Maps <Icon.Navigation size={13}/></a><button className="btn btn-primary btn-sm" onClick={printCampusMap}><Icon.Download size={13}/> Print map</button></div></div></aside></div><footer className="map-print-footer">Capacities use the supplied campus figures. Visitor availability reflects reservations and check-ins; member availability reflects active app parking sessions. Google Maps searches the area name because exact entrance coordinates have not been supplied.</footer></section></div>;
}

function StudentNavigate({role}:{role?:Role}) {
  const [selected,setSelected]=useState(()=>CAMPUS_PARKING_LOCATIONS.find(l=>canViewMapLocation(l,role))?.id||"P01");
  const [search,setSearch]=useState("");
  const inventory=useCampusInventory();
  const location=CAMPUS_PARKING_LOCATIONS.find(l=>l.id===selected)||CAMPUS_PARKING_LOCATIONS[0];
  const stats=inventory[selected];
  const visible=CAMPUS_PARKING_LOCATIONS.filter(l=>canViewMapLocation(l,role)&&("P"+l.number+" "+l.name).toLowerCase().includes(search.toLowerCase()));
  return <div className="navigation-page"><PageTitle title="Navigate to campus parking" subtitle="Choose a UFS parking-area landmark and open it as a Google Maps search."/><div className="navigation-layout"><div className="card navigation-area-list"><label className="form-label">Search campus parking areas</label><input className="form-input" value={search} onChange={e=>setSearch(e.target.value)} placeholder="P number or nearby building"/><div className="map-area-list">{visible.map(l=><button key={l.id} className="map-area-option" onClick={()=>setSelected(l.id)} aria-current={selected===l.id?"true":undefined}><span className="map-area-number">P{l.number}</span><span className="map-area-name">{l.name}</span><Badge status={getLocationStatus(l,inventory)}/><small>{inventory[l.id]&&Number(inventory[l.id].capacity)>0?`${inventory[l.id].available} bays available`:"Bay capacity not configured"}</small></button>)}</div></div><div className="card navigation-destination"><div className="navigation-icon"><Icon.Navigation size={25}/></div><span className="map-selected-label">Selected destination</span><h2>P{location.number} · {location.name}</h2><Badge status={getLocationStatus(location,inventory)}/><p>{location.note||"Use the campus map signs to identify the parking entrance once you arrive."}</p><div className="navigation-capacity">{Number(stats?.capacity)>0?`${stats.available} of ${stats.capacity} bays currently available`:"Live bay capacity is not configured for this mapped lot."}</div><a className="btn btn-primary" href={googleMapsUrl(location.name)} target="_blank" rel="noreferrer">Search directions in Google Maps <Icon.ChevronRight size={14}/></a><p className="navigation-note">Google Maps will search for the nearby campus/building landmark. The PDF map pins are not GPS coordinates, so directions may end at the building rather than the parking entrance.</p></div></div></div>;
}
function FinesView() {
  const [fines,setFines]=useState<any[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [paying,setPaying]=useState<string|null>(null);
  const [paid,setPaid]=useState<string|null>(null);

  const load=async()=>{
    try {
      setLoading(true);
      setError("");
      setFines(await getMyFines());
    } catch(e) {
      setError(e instanceof Error ? e.message : "Unable to load fines.");
    } finally { setLoading(false); }
  };
  useEffect(()=>{load();},[]);

  const pay=async(fineId:string)=>{
    try {
      setPaying(fineId);
      await payFine(fineId);
      setPaid(fineId);
      await load();
    } catch(e) {
      setError(e instanceof Error ? e.message : "Payment could not be completed.");
    } finally { setPaying(null); }
  };

  return (
    <div>
      <PageTitle title="My Fines" subtitle="Review fines. The payment button is a sandbox simulation; no money is collected." />
      {error&&<div style={{marginBottom:16}}><AlertBox type="error">{error}</AlertBox></div>}
      <div style={{marginBottom:14}}><AlertBox type="warning">Sandbox payment only: this records a demo result and does not pay a real UFS fine.</AlertBox></div>
      {loading ? <div className="card" style={{padding:30,textAlign:"center",color:"var(--muted-foreground)"}}>Loading fines…</div> : (
        <div className="card" style={{overflow:"hidden"}}>
          <table style={{width:"100%",borderCollapse:"collapse",fontSize:12}}>
            <thead><tr style={{borderBottom:"2px solid var(--border)",background:"var(--background)"}}>{["Reference","Violation","Date","Amount","Status","Action"].map(h=><th key={h} style={{padding:"10px 12px",textAlign:"left",fontSize:10,color:"var(--muted-foreground)",textTransform:"uppercase"}}>{h}</th>)}</tr></thead>
            <tbody>
              {fines.map(f=><tr key={f.fine_id} style={{borderBottom:"1px solid var(--border)"}}>
                <td style={{padding:"11px 12px",fontFamily:"JetBrains Mono",fontWeight:700,color:"#1B3A6B"}}>{f.fine_reference}</td>
                <td style={{padding:"11px 12px"}}>{f.violation_type || f.fine_type}</td>
                <td style={{padding:"11px 12px",color:"var(--muted-foreground)"}}>{f.issue_date ? new Date(f.issue_date).toLocaleDateString() : "—"}</td>
                <td style={{padding:"11px 12px",fontFamily:"JetBrains Mono",fontWeight:800}}>R{Number(f.amount).toFixed(2)}</td>
                <td style={{padding:"11px 12px"}}><Badge status={String(f.status).toUpperCase()==="DEMO_PAID"?"Demo paid":String(f.status||"").toLowerCase()==="paid"?"Paid":"Unpaid"}/></td>
                <td style={{padding:"11px 12px"}}>{["PAID","DEMO_PAID"].includes(String(f.status).toUpperCase()) ? <span style={{fontSize:11,color:String(f.status).toUpperCase()==="DEMO_PAID"?"#92400E":"#166534",fontWeight:700}}>{String(f.status).toUpperCase()==="DEMO_PAID"?"Demo only":"Paid"}</span> : <button className="btn btn-primary btn-sm" onClick={()=>pay(f.fine_id)} disabled={paying===f.fine_id}>{paying===f.fine_id?"Processing…":"Simulate payment"}</button>}</td>
              </tr>)}
            </tbody>
          </table>
          {!fines.length&&<div style={{padding:34,textAlign:"center",color:"var(--muted-foreground)"}}>No fines are currently recorded for your account.</div>}
          {paid&&<div style={{padding:12,margin:14,borderRadius:7,background:"#FEF3C7",border:"1px solid #FDE68A",color:"#92400E",fontSize:12,fontWeight:600}}>Demo payment recorded. No money was collected and this is not a receipt for a real fine payment.</div>}
        </div>
      )}
    </div>
  );
}

function NotificationsView({ role: _role }: { role:Role }) {
  const [notifications,setNotifications]=useState<any[]>([]);
  const [filter,setFilter]=useState("All");
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");

  const load=async()=>{
    try { setLoading(true); setError(""); setNotifications(await getNotifications()); }
    catch(e) { setError(e instanceof Error ? e.message : "Unable to load notifications."); }
    finally { setLoading(false); }
  };
  useEffect(()=>{load();},[]);

  const markRead=async(id:string)=>{
    try {
      await markNotificationRead(id);
      setNotifications(rows=>rows.map(n=>n.notification_id===id?{...n,is_read:true,status:"READ"}:n));
    } catch(e) { setError(e instanceof Error ? e.message : "Unable to update notification."); }
  };

  const cats=["All","Application","Permit","Reservation","Expiry","Fine","Parking"];
  const filtered=filter==="All"?notifications:notifications.filter(n=>String(n.notification_type).toLowerCase().includes(filter.toLowerCase()));

  return (
    <div><PageTitle title="Notifications" subtitle="Updates and alerts related to your parking account."/>
      {error&&<div style={{marginBottom:16}}><AlertBox type="error">{error}</AlertBox></div>}
      <div style={{display:"flex",gap:9,marginBottom:18,flexWrap:"wrap"}}>{cats.map(c=><button key={c} className={`btn btn-sm ${filter===c?"btn-primary":"btn-secondary"}`} onClick={()=>setFilter(c)}>{c}</button>)}</div>
      {loading?<div className="card" style={{padding:30,textAlign:"center",color:"var(--muted-foreground)"}}>Loading notifications…</div>:<div className="card" style={{overflow:"hidden"}}>{filtered.map(n=>(
        <div key={n.notification_id} onClick={()=>!n.is_read&&markRead(n.notification_id)} style={{padding:"15px 17px",borderBottom:"1px solid var(--border)",display:"flex",gap:11,background:n.is_read?"white":"#F8FAFF",cursor:n.is_read?"default":"pointer"}}>
          {!n.is_read?<div className="notification-dot" style={{marginTop:4,flexShrink:0}}/>:<div style={{width:7,flexShrink:0}}/>}
          <div style={{flex:1}}><div style={{display:"flex",justifyContent:"space-between",gap:12}}><div style={{fontSize:13,fontWeight:n.is_read?600:700}}>{n.notification_title}</div><div style={{fontSize:10,color:"var(--muted-foreground)"}}>{n.created_at?new Date(n.created_at).toLocaleString():""}</div></div><div style={{fontSize:12,color:"var(--muted-foreground)",marginTop:4,lineHeight:1.5}}>{n.message}</div><div style={{marginTop:6}}><Badge status={n.status||"Sent"}/></div></div>
        </div>
      ))}{!filtered.length&&<div style={{padding:34,textAlign:"center",color:"var(--muted-foreground)"}}>No notifications found.</div>}</div>}
    </div>
  );
}

function StudentAppeals({ setScreen, rolePrefix="student" }: { setScreen:(s:string)=>void; rolePrefix?:"student"|"staff" }) {
  const [applications,setApplications]=useState<any[]>([]);
  const [appeals,setAppeals]=useState<any[]>([]);
  const [applicationId,setApplicationId]=useState("");
  const [reason,setReason]=useState("");
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const load=async()=>{setLoading(true);setError("");try{const [a,p]=await Promise.all([getMyApplications(),getMyPermitAppeals()]);setApplications(a);setAppeals(p);setApplicationId(current=>current&&a.some((x:any)=>x.application_id===current&&x.status==="REJECTED"&&!p.some((y:any)=>y.application_id===x.application_id))?current:a.find((x:any)=>x.status==="REJECTED"&&!p.some((y:any)=>y.application_id===x.application_id))?.application_id||"");}catch(e){setError(apiError(e));}finally{setLoading(false);}};
  useEffect(()=>{load();},[]);
  const eligible=applications.filter(a=>a.status==="REJECTED"&&!appeals.some(p=>p.application_id===a.application_id));
  const submit=async()=>{if(!applicationId)return;setSaving(true);setError("");setNotice("");try{await submitPermitAppeal(applicationId,reason.trim());setReason("");setNotice("Your appeal was submitted to Parking Administration.");await load();}catch(e){setError(apiError(e));}finally{setSaving(false);}};
  const appealStatus=(status:string)=>status==="PENDING"?"Under review":status==="APPROVED"?"Approved":"Declined";
  return <div><PageTitle title="Permit appeals" subtitle="Submit an appeal against a rejected permit application and track its decision." action={<button className="btn btn-secondary btn-sm" onClick={load}>Refresh</button>}/>{error&&<div style={{marginBottom:14}}><AlertBox type="error">{error}</AlertBox></div>}{notice&&<div style={{marginBottom:14}}><AlertBox type="success">{notice}</AlertBox></div>}
    <div className="card" style={{maxWidth:820,padding:22,marginBottom:18}}><h3 style={{fontFamily:"Outfit",fontSize:16,fontWeight:700,marginBottom:8}}>Submit an appeal</h3><p style={{fontSize:12,color:"var(--muted-foreground)",lineHeight:1.6,marginBottom:16}}>You can appeal a rejected application once. Explain why the decision should be reviewed. Appeals are reviewed by an administrator.</p>{loading?<div style={{color:"var(--muted-foreground)",fontSize:12}}>Loading your applications…</div>:eligible.length?<><label className="form-label">Rejected application</label><select className="form-input" value={applicationId} onChange={e=>setApplicationId(e.target.value)} style={{marginBottom:12}}>{eligible.map(a=><option key={a.application_id} value={a.application_id}>{a.application_id} · {a.type_name} · {fmtDate(a.submission_date||a.application_date)}</option>)}</select><label className="form-label">Reason for appeal *</label><textarea className="form-input" rows={5} maxLength={3000} value={reason} onChange={e=>setReason(e.target.value)} placeholder="Describe the decision you are appealing and the information you would like the reviewer to consider."/><div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12,marginTop:10}}><span style={{fontSize:10,color:"var(--muted-foreground)"}}>20–3,000 characters · {reason.length}/3000</span><button className="btn btn-primary" onClick={submit} disabled={saving||reason.trim().length<20||!applicationId}>{saving?"Submitting…":"Submit appeal"}</button></div></>:<AlertBox type="info">{applications.some(a=>a.status==="REJECTED")?"You have already submitted an appeal for each rejected application.":"You can submit an appeal here after one of your permit applications has been rejected."}</AlertBox>}</div>
    <div className="card" style={{maxWidth:820,padding:22}}><h3 style={{fontFamily:"Outfit",fontSize:16,fontWeight:700,marginBottom:14}}>Your appeal history</h3>{appeals.length?appeals.map(a=><article key={a.appeal_id} style={{padding:"14px 0",borderTop:"1px solid var(--border)"}}><div style={{display:"flex",justifyContent:"space-between",gap:12,alignItems:"center",flexWrap:"wrap"}}><div><strong style={{fontSize:13}}>{a.application_id}</strong><span style={{fontSize:11,color:"var(--muted-foreground)",marginLeft:8}}>{a.type_name}</span></div><Badge status={appealStatus(a.status)}/></div><p style={{fontSize:12,lineHeight:1.6,whiteSpace:"pre-wrap",marginTop:8}}>{a.appeal_reason}</p><div style={{fontSize:10,color:"var(--muted-foreground)",marginTop:6}}>Submitted {fmtDateTime(a.submitted_at)}</div>{a.decision_note&&<div style={{fontSize:12,marginTop:8,padding:10,background:"var(--background)",borderRadius:6}}><b>Reviewer note:</b> {a.decision_note}</div>}</article>):<p style={{fontSize:12,color:"var(--muted-foreground)"}}>No appeals submitted yet.</p>}</div><button className="btn btn-ghost btn-sm" style={{marginTop:14}} onClick={()=>setScreen(rolePrefix+"-permit")}>Return to My Permits</button></div>;
}
const fmtDate = (value: any) => value ? new Date(value).toLocaleDateString("en-ZA", { year:"numeric", month:"short", day:"2-digit" }) : "—";
const fmtDateTime = (value: any) => value ? new Date(value).toLocaleString("en-ZA", { year:"numeric", month:"short", day:"2-digit", hour:"2-digit", minute:"2-digit" }) : "—";
const apiError = (e: unknown) => e instanceof Error ? e.message : "Something went wrong. Please try again.";

function AdminDashboard({ setScreen }: { setScreen:(s:string)=>void }) {
  const [applications,setApplications]=useState<any[]>([]);
  const [permits,setPermits]=useState<any[]>([]);
  const [availability,setAvailability]=useState<any[]>([]);
  const [violations,setViolations]=useState<any[]>([]);
  const [reservations,setReservations]=useState<any[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");

  const load=async()=>{
    setLoading(true); setError("");
    try {
      const [a,p,v,z,r]=await Promise.all([getAdminApplications(),getAdminPermits(),getAdminViolations(),getParkingAvailability(),getVisitorReservations()]);
      setApplications(a); setPermits(p); setViolations(v); setAvailability(z); setReservations(r);
    } catch(e){ setError(apiError(e)); }
    finally{ setLoading(false); }
  };
  useEffect(()=>{ load(); },[]); 
  useEffect(()=>{const refresh=window.setInterval(()=>{getParkingAvailability().then(setAvailability).catch(()=>{});},30000);return()=>window.clearInterval(refresh);},[]);

  const pending=applications.filter(a=>String(a.status).toUpperCase()==="PENDING").length;
  const active=permits.filter(p=>String(p.status).toUpperCase()==="ACTIVE").length;
  const totalBays=availability.reduce((n,z)=>n+Number(z.total||0),0);
  const occupiedBays=availability.reduce((n,z)=>n+Number(z.occupied||0),0);
  const bayInventoryComplete=availability.length>0&&availability.every(z=>Boolean(z.inventory_complete));
  const occupancy=bayInventoryComplete&&totalBays?Math.round(occupiedBays/totalBays*100):null;

  return (
    <div>
      <PageTitle title="Administrator Dashboard" subtitle="Live overview of UFS parking operations." action={<button className="btn btn-primary btn-sm" onClick={()=>setScreen("admin-applications")}><Icon.FileText size={13}/> Manage Applications</button>}/>
      {error&&<div style={{marginBottom:14}}><AlertBox type="error">{error}</AlertBox></div>}
      <div style={{display:"grid",gridTemplateColumns:"repeat(6,1fr)",gap:13,marginBottom:20}}>
        {[{l:"Total Applications",v:applications.length,i:Icon.FileText,c:"#1B3A6B",bg:"#DBEAFE",screen:"admin-applications"},{l:"Pending Review",v:pending,i:Icon.Clock,c:"#D97706",bg:"#FEF9C3",screen:"admin-applications"},{l:"Active Permits",v:active,i:Icon.Permit,c:"#16A34A",bg:"#DCFCE7",screen:"admin-permits"},{l:"Violations",v:violations.length,i:Icon.Alert,c:"#DC2626",bg:"#FEE2E2",screen:"admin-violations"},{l:"Visitor Reservations",v:reservations.length,i:Icon.Users,c:"#7C3AED",bg:"#EDE9FE",screen:"admin-reservations"},{l:"Occupancy",v:occupancy===null?"—":`${occupancy}%`,i:Icon.BarChart,c:"#0891B2",bg:"#CFFAFE",screen:"admin-monitor"}].map(s=>(
          <div key={s.l} className="stat-card" onClick={()=>setScreen(s.screen)} style={{cursor:"pointer"}}><div style={{width:32,height:32,borderRadius:7,background:s.bg,display:"flex",alignItems:"center",justifyContent:"center",color:s.c,marginBottom:3}}><s.i size={15}/></div><div style={{fontFamily:"Outfit",fontSize:22,fontWeight:700,color:s.c,lineHeight:1}}>{loading?"…":s.v}</div><div style={{fontSize:11,color:"var(--muted-foreground)"}}>{s.l}</div></div>
        ))}
      </div>
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:18,marginBottom:18}}>
        <div className="card" style={{padding:"18px"}}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:13}}><h3 style={{fontFamily:"Outfit",fontWeight:700,fontSize:15}}>Pending Applications</h3><button className="btn btn-ghost btn-sm" onClick={()=>setScreen("admin-applications")} style={{fontSize:11,color:"#1B3A6B"}}>View all</button></div>
          <table style={{width:"100%",borderCollapse:"collapse",fontSize:12}}><thead><tr style={{borderBottom:"1px solid var(--border)"}}>{["Applicant","Type","Date","Status"].map(h=><th key={h} style={{padding:"5px 9px",textAlign:"left",fontSize:10,fontWeight:700,color:"var(--muted-foreground)",textTransform:"uppercase"}}>{h}</th>)}</tr></thead>
          <tbody>{applications.filter(a=>String(a.status).toUpperCase()==="PENDING").slice(0,5).map((r)=>(<tr key={r.application_id} className="table-row" style={{borderBottom:"1px solid var(--border)",cursor:"pointer"}} onClick={()=>setScreen("admin-applications")}><td style={{padding:"9px",fontWeight:600}}>{r.user_name} {r.user_surname}</td><td style={{padding:"9px",color:"var(--muted-foreground)",fontSize:11}}>{r.type_name}</td><td style={{padding:"9px",color:"var(--muted-foreground)",fontFamily:"JetBrains Mono",fontSize:11}}>{fmtDate(r.application_date)}</td><td style={{padding:"9px"}}><Badge status={r.status}/></td></tr>))}</tbody></table>
          {!applications.filter(a=>String(a.status).toUpperCase()==="PENDING").length&&<div style={{padding:20,textAlign:"center",fontSize:12,color:"var(--muted-foreground)"}}>No pending applications.</div>}
        </div>
        <div className="card" style={{padding:"18px"}}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:13}}><h3 style={{fontFamily:"Outfit",fontWeight:700,fontSize:15}}>Zone Availability</h3><button className="btn btn-ghost btn-sm" onClick={()=>setScreen("admin-monitor")} style={{fontSize:11,color:"#1B3A6B"}}>Monitor</button></div>
          <div style={{display:"grid",gap:10}}>{availability.map(z=>{const complete=Boolean(z.inventory_complete);const pct=complete&&z.total?Math.round(Number(z.occupied||0)/Number(z.total)*100):z.total?Math.round(Number(z.tracked_bays||0)/Number(z.total)*100):0; return <div key={z.zone_id}><div style={{display:"flex",justifyContent:"space-between",fontSize:11,marginBottom:5}}><span style={{fontWeight:700}}>{z.zone_name}</span><span style={{color:"var(--muted-foreground)"}}>{complete?`${z.available} available / ${z.total}`:`Occupancy untracked · ${z.tracked_bays||0} physical bays / ${z.total} capacity`}</span></div><div style={{height:7,background:"#E5E7EB",borderRadius:4}}><div style={{height:"100%",width:`${pct}%`,background:complete?(pct>=90?"#DC2626":pct>=70?"#D97706":"#16A34A"):"#D97706",borderRadius:4}}/></div></div>})}</div>
        </div>
      </div>
      <div className="card" style={{padding:"18px"}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:13}}><h3 style={{fontFamily:"Outfit",fontWeight:700,fontSize:15}}>Recent Violations</h3><button className="btn btn-ghost btn-sm" onClick={()=>setScreen("admin-violations")} style={{fontSize:11,color:"#1B3A6B"}}>View all</button></div>
        <table style={{width:"100%",borderCollapse:"collapse",fontSize:12}}><thead><tr style={{borderBottom:"1px solid var(--border)"}}>{["Reference","Plate","Type","Location","Date","Fine","Status"].map(h=><th key={h} style={{padding:"5px 9px",textAlign:"left",fontSize:10,fontWeight:700,color:"var(--muted-foreground)",textTransform:"uppercase"}}>{h}</th>)}</tr></thead>
        <tbody>{violations.slice(0,5).map(v=><tr key={v.violation_id} className="table-row" style={{borderBottom:"1px solid var(--border)"}}><td style={{padding:"9px",fontFamily:"JetBrains Mono",fontSize:11,color:"#DC2626",fontWeight:700}}>{v.violation_id}</td><td style={{padding:"9px",fontFamily:"JetBrains Mono",fontWeight:700}}>{v.licence_plate}</td><td style={{padding:"9px"}}>{v.violation_type}</td><td style={{padding:"9px",color:"var(--muted-foreground)"}}>{v.location||"—"}</td><td style={{padding:"9px",color:"var(--muted-foreground)"}}>{fmtDateTime(v.date_time)}</td><td style={{padding:"9px",fontFamily:"JetBrains Mono"}}>{v.fine_amount!=null?`R ${Number(v.fine_amount).toFixed(2)}`:"—"}</td><td style={{padding:"9px"}}><Badge status={v.fine_status||v.status}/></td></tr>)}</tbody></table>
        {!violations.length&&<div style={{padding:20,textAlign:"center",fontSize:12,color:"var(--muted-foreground)"}}>No violations recorded.</div>}
      </div>
    </div>
  );
}

function AdminApplications({ setScreen }: { setScreen:(s:string)=>void }) {
  const [sel,setSel]=useState<number|null>(null);
  const [approveModal,setApproveModal]=useState(false);
  const [rejectModal,setRejectModal]=useState(false);
  const [rejectReason,setRejectReason]=useState("");
  const [sf,setSf]=useState("All");
  const [apps,setApps]=useState<any[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");

  const loadApplications=async()=>{
    try {
      setLoading(true);
      setError("");
      const rows=await getAdminApplications();
      setApps(rows.map((a:any)=>({
        ...a,
        id:a.application_id,
        name:`${a.user_name} ${a.user_surname}`,
        type:a.type_name,
        zone:a.zone_name||"—",
        date:a.submission_date ? new Date(a.submission_date).toLocaleDateString() : new Date(a.application_date).toLocaleDateString(),
        status:a.status === "PENDING" ? "Pending" : a.status === "APPROVED" ? "Approved" : a.status === "REJECTED" ? "Rejected" : "Under Review",
        uid:a.user_id,
        email:a.user_email,
        vehicle:`${a.vehicle_make} ${a.vehicle_model} · ${a.licence_plate}`
      })));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load applications.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(()=>{loadApplications();},[]);

  const filtered=sf==="All"?apps:apps.filter(a=>a.status===sf);
  const s=sel!==null?apps[sel]:null;

  const doApprove=async()=>{
    if (!s) return;
    try {
      await approveApplication(s.id);
      setApproveModal(false);
      setSel(null);
      await loadApplications();
    } catch(e) {
      setError(e instanceof Error ? e.message : "Unable to approve application.");
    }
  };

  const doReject=async()=>{
    if (!s || !rejectReason.trim()) return;
    try {
      await rejectApplication(s.id,rejectReason.trim());
      setRejectModal(false);
      setRejectReason("");
      setSel(null);
      await loadApplications();
    } catch(e) {
      setError(e instanceof Error ? e.message : "Unable to reject application.");
    }
  };

  return (
    <div><PageTitle title="Manage Applications" subtitle="Review and process parking permit applications."/>
    {error&&<div style={{marginBottom:16}}><AlertBox type="error">{error}</AlertBox></div>}
    <div style={{display:"flex",gap:9,marginBottom:18,alignItems:"center",flexWrap:"wrap"}}>
      <div style={{fontSize:12,color:"var(--muted-foreground)"}}>{loading?"Loading applications…":`${apps.length} applications`}</div>
      {['All','Pending','Under Review','Approved','Rejected'].map(f=><button key={f} className={`btn btn-sm ${sf===f?"btn-primary":"btn-secondary"}`} onClick={()=>setSf(f)}>{f}</button>)}
    </div>
    <div style={{display:"grid",gridTemplateColumns:sel!==null?"1fr 360px":"1fr",gap:18}}>
      <div className="card" style={{overflow:"hidden"}}>
        <table style={{width:"100%",borderCollapse:"collapse",fontSize:12}}><thead><tr style={{borderBottom:"2px solid var(--border)",background:"var(--background)"}}>{["Ref No.","Applicant","Permit Type","Zone","Date","Status","Actions"].map(h=><th key={h} style={{padding:"9px 12px",textAlign:"left",fontSize:10,fontWeight:700,color:"var(--muted-foreground)",textTransform:"uppercase",whiteSpace:"nowrap"}}>{h}</th>)}</tr></thead>
        <tbody>{filtered.map((app,index)=>{const originalIndex=apps.findIndex(a=>a.id===app.id); return (
          <tr key={app.id} className="table-row" style={{borderBottom:"1px solid var(--border)",cursor:"pointer",background:sel===originalIndex?"#EEF3FF":"white"}} onClick={()=>setSel(sel===originalIndex?null:originalIndex)}>
            <td style={{padding:"10px 12px",fontFamily:"JetBrains Mono",fontSize:11,color:"#1B3A6B",fontWeight:700}}>{app.id}</td><td style={{padding:"10px 12px",fontWeight:600}}>{app.name}</td><td style={{padding:"10px 12px",color:"var(--muted-foreground)"}}>{app.type}</td><td style={{padding:"10px 12px"}}>{app.zone}</td><td style={{padding:"10px 12px",color:"var(--muted-foreground)",fontFamily:"JetBrains Mono",fontSize:11}}>{app.date}</td><td style={{padding:"10px 12px"}}><Badge status={app.status}/></td>
            <td style={{padding:"10px 12px"}}><div style={{display:"flex",gap:5}}><button className="btn btn-secondary btn-sm" style={{padding:"3px 8px"}} onClick={e=>{e.stopPropagation();setSel(originalIndex);}}><Icon.Eye size={12}/></button>{(app.status==="Pending"||app.status==="Under Review")&&<><button className="btn btn-sm" style={{background:"#DCFCE7",color:"#166534",padding:"3px 8px"}} onClick={e=>{e.stopPropagation();setSel(originalIndex);setApproveModal(true);}}><Icon.Check size={12}/></button><button className="btn btn-sm" style={{background:"#FEE2E2",color:"#991B1B",padding:"3px 8px"}} onClick={e=>{e.stopPropagation();setSel(originalIndex);setRejectModal(true);}}><Icon.X size={12}/></button></>}</div></td>
          </tr>
        )})}</tbody></table>
        {!loading&&!filtered.length&&<div style={{padding:30,textAlign:"center",color:"var(--muted-foreground)",fontSize:13}}>No applications match this filter.</div>}
      </div>
      {s&&(<div className="card" style={{padding:"18px"}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:14}}><h3 style={{fontFamily:"Outfit",fontWeight:700,fontSize:15}}>Application Details</h3><button className="btn btn-ghost btn-sm" onClick={()=>setSel(null)} style={{padding:3}}><Icon.X size={13}/></button></div>
        <Badge status={s.status}/>
        <div style={{marginTop:12,display:"grid",gap:8}}>{[{l:"Reference",v:s.id},{l:"Applicant",v:s.name},{l:"ID / Reg",v:s.uid},{l:"Email",v:s.email},{l:"Permit Type",v:s.type},{l:"Zone",v:s.zone},{l:"Vehicle",v:s.vehicle},{l:"Submitted",v:s.date}].map(item=>(<div key={item.l} style={{display:"flex",justifyContent:"space-between",padding:"5px 0",borderBottom:"1px solid var(--border)",fontSize:12}}><span style={{color:"var(--muted-foreground)",flexShrink:0}}>{item.l}</span><span style={{fontWeight:600,textAlign:"right",maxWidth:185,wordBreak:"break-all"}}>{item.v}</span></div>))}</div>
        <h4 style={{fontSize:12,fontWeight:700,marginTop:14,marginBottom:9}}>Documents</h4>
        {['Student ID Card.pdf','Proof of Registration.pdf','Vehicle Registration (RC1).pdf'].map((doc,i)=>(<div key={i} style={{display:"flex",alignItems:"center",gap:7,padding:"6px 9px",background:"#F0FDF4",borderRadius:5,marginBottom:5,border:"1px solid #BBF7D0"}}><Icon.FileText size={13} style={{color:"#16A34A"}}/><span style={{fontSize:11,fontWeight:500,flex:1}}>{doc}</span><Icon.Eye size={12} style={{color:"#6B7A99"}}/></div>))}
        {(s.status==="Pending"||s.status==="Under Review")&&(<div style={{display:"flex",gap:9,marginTop:16}}><button className="btn btn-sm" style={{flex:1,justifyContent:"center",background:"#DCFCE7",color:"#166534"}} onClick={()=>setApproveModal(true)}><Icon.Check size={13}/> Approve</button><button className="btn btn-sm" style={{flex:1,justifyContent:"center",background:"#FEE2E2",color:"#991B1B"}} onClick={()=>setRejectModal(true)}><Icon.X size={13}/> Reject</button></div>)}
        {s.status==="Approved"&&<button className="btn btn-primary btn-sm" style={{width:"100%",justifyContent:"center",marginTop:14}} onClick={()=>setScreen("admin-permits")}><Icon.Permit size={13}/> View Generated Permit</button>}
      </div>)}
    </div>
    {approveModal&&s&&<Modal title="Approve Application" onClose={()=>setApproveModal(false)} onConfirm={doApprove} confirmLabel="Approve Application" confirmClass="btn btn-sm"><AlertBox type="info">Approve application <strong>{s.id}</strong> for <strong>{s.name}</strong>? A parking permit will be generated and the applicant will be notified.</AlertBox></Modal>}
    {rejectModal&&s&&<Modal title="Reject Application" onClose={()=>setRejectModal(false)} onConfirm={doReject} confirmLabel="Confirm Rejection" confirmClass="btn btn-danger btn-sm"><AlertBox type="warning">Rejecting <strong>{s.id}</strong> for <strong>{s.name}</strong>. Provide the reason that will be sent to the applicant.</AlertBox><div style={{marginTop:14}}><label className="form-label">Reason for Rejection *</label><textarea className="form-input" rows={4} value={rejectReason} onChange={e=>setRejectReason(e.target.value)} placeholder="Provide a clear reason. The applicant will see this."/></div></Modal>}
    </div>
  );
}

function AdminPermitAppeals() {
  const [appeals,setAppeals]=useState<any[]>([]);
  const [selectedId,setSelectedId]=useState("");
  const [note,setNote]=useState("");
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const load=async()=>{setLoading(true);setError("");try{const rows=await getAdminPermitAppeals();setAppeals(rows);setSelectedId(current=>current&&rows.some(a=>a.appeal_id===current)?current:(rows.find(a=>a.status==="PENDING")||rows[0])?.appeal_id||"");}catch(e){setError(apiError(e));}finally{setLoading(false);}};
  useEffect(()=>{load();},[]);
  const selected=appeals.find(a=>a.appeal_id===selectedId);
  const decide=async(decision:"APPROVED"|"REJECTED")=>{if(!selected)return;setSaving(true);setError("");setNotice("");try{await decidePermitAppeal(selected.appeal_id,decision,note.trim());setNote("");setNotice(decision==="APPROVED"?"Appeal approved. The applicant has been notified and a permit was issued.":"Appeal declined. The applicant has been notified.");await load();}catch(e){setError(apiError(e));}finally{setSaving(false);}};
  return <div><PageTitle title="Permit appeals" subtitle="Review appeals submitted against rejected permit applications." action={<button className="btn btn-secondary btn-sm" onClick={load}>Refresh</button>}/>{error&&<div style={{marginBottom:14}}><AlertBox type="error">{error}</AlertBox></div>}{notice&&<div style={{marginBottom:14}}><AlertBox type="success">{notice}</AlertBox></div>}
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,320px),1fr))",gap:16,alignItems:"start"}}><div className="card" style={{padding:16}}><div style={{fontSize:12,color:"var(--muted-foreground)",marginBottom:12}}>{loading?"Loading appeals…":`${appeals.length} appeal${appeals.length===1?"":"s"}`}</div>{appeals.map(a=><button key={a.appeal_id} onClick={()=>{setSelectedId(a.appeal_id);setNote("");}} style={{width:"100%",textAlign:"left",padding:13,border:"1px solid var(--border)",borderRadius:8,background:selectedId===a.appeal_id?"#EEF3FF":"white",marginBottom:8,cursor:"pointer"}}><div style={{display:"flex",justifyContent:"space-between",gap:8,alignItems:"center"}}><strong style={{fontSize:12}}>{a.application_id}</strong><Badge status={a.status}/></div><div style={{fontSize:12,marginTop:5}}>{a.user_name} {a.user_surname}</div><div style={{fontSize:10,color:"var(--muted-foreground)",marginTop:3}}>{a.type_name} · {fmtDate(a.submitted_at)}</div></button>)}{!loading&&!appeals.length&&<AlertBox type="info">No permit appeals have been submitted.</AlertBox>}</div>
      <div className="card" style={{padding:18}}>{selected?<><div style={{display:"flex",justifyContent:"space-between",gap:8,alignItems:"center"}}><h3 style={{fontFamily:"Outfit",fontSize:15,fontWeight:700}}>Appeal details</h3><Badge status={selected.status}/></div><div style={{display:"grid",gap:8,marginTop:14}}>{[{label:"Applicant",value:`${selected.user_name} ${selected.user_surname}`},{label:"Email",value:selected.user_email},{label:"Application",value:selected.application_id},{label:"Permit type",value:selected.type_name},{label:"Vehicle",value:[selected.vehicle_make,selected.vehicle_model,selected.licence_plate].filter(Boolean).join(" · ")},{label:"Submitted",value:fmtDateTime(selected.submitted_at)},{label:"Original rejection",value:selected.rejection_reason||"No rejection reason recorded."}].map(item=><div key={item.label} style={{fontSize:11,borderBottom:"1px solid var(--border)",paddingBottom:6}}><div style={{color:"var(--muted-foreground)",marginBottom:2}}>{item.label}</div><div style={{fontWeight:600,overflowWrap:"anywhere"}}>{item.value}</div></div>)}</div><h4 style={{fontSize:12,fontWeight:700,marginTop:14}}>Applicant’s explanation</h4><p style={{fontSize:12,lineHeight:1.65,whiteSpace:"pre-wrap",marginTop:5}}>{selected.appeal_reason}</p>{selected.status==="PENDING"?<><label className="form-label" style={{marginTop:12}}>Decision note {"(required to decline)"}</label><textarea className="form-input" rows={3} maxLength={2000} value={note} onChange={e=>setNote(e.target.value)} placeholder="Explain the decision for the applicant."/><div style={{display:"flex",gap:8,marginTop:12}}><button className="btn btn-accent btn-sm" style={{flex:1,justifyContent:"center"}} onClick={()=>decide("APPROVED")} disabled={saving}>{saving?"Saving…":"Approve appeal"}</button><button className="btn btn-danger btn-sm" style={{flex:1,justifyContent:"center"}} onClick={()=>decide("REJECTED")} disabled={saving||!note.trim()}>{saving?"Saving…":"Decline appeal"}</button></div></>:selected.decision_note&&<div style={{fontSize:12,marginTop:12,padding:10,background:"var(--background)",borderRadius:6}}><strong>Decision note:</strong> {selected.decision_note}</div>}</>:<p style={{fontSize:12,color:"var(--muted-foreground)"}}>Select an appeal to review.</p>}</div>
    </div></div>;
}

function AdminPermits({ setScreen }: { setScreen:(s:string)=>void }) {
  const [permits,setPermits]=useState<any[]>([]); const [loading,setLoading]=useState(true); const [error,setError]=useState("");
  const load=async()=>{setLoading(true);setError("");try{setPermits(await getAdminPermits());}catch(e){setError(apiError(e));}finally{setLoading(false);}};
  useEffect(()=>{load();},[]);
  const toggleStatus=async(p:any)=>{
    const next=String(p.status).toUpperCase()==="ACTIVE"?"REVOKED":"ACTIVE";
    try{await updateAdminPermitStatus(p.permit_id,next);await load();}catch(e){setError(apiError(e));}
  };
  return <div><PageTitle title="Manage Permits" subtitle="View, activate, deactivate and manage issued parking permits." action={<button className="btn btn-accent btn-sm" onClick={()=>setScreen("admin-applications")}><Icon.FileText size={13}/> Review Applications</button>}/>
    {error&&<div style={{marginBottom:14}}><AlertBox type="error">{error}</AlertBox></div>}
    <div className="card" style={{overflow:"hidden"}}><table style={{width:"100%",borderCollapse:"collapse",fontSize:12}}><thead><tr style={{borderBottom:"2px solid var(--border)",background:"var(--background)"}}>{["Permit No.","Holder","Type","Zone","Vehicle","Issued","Expires","Status",""] .map(h=><th key={h} style={{padding:"9px 12px",textAlign:"left",fontSize:10,fontWeight:700,color:"var(--muted-foreground)",textTransform:"uppercase",whiteSpace:"nowrap"}}>{h}</th>)}</tr></thead>
    <tbody>{permits.map(p=><tr key={p.permit_id} className="table-row" style={{borderBottom:"1px solid var(--border)"}}><td style={{padding:"10px 12px",fontFamily:"JetBrains Mono",fontSize:11,color:"#1B3A6B",fontWeight:700}}>{p.permit_number}</td><td style={{padding:"10px 12px",fontWeight:600}}>{p.owner_name}</td><td style={{padding:"10px 12px",color:"var(--muted-foreground)",fontSize:11}}>{p.type_name}</td><td style={{padding:"10px 12px"}}>{p.zone_name||"Campus-wide*"}</td><td style={{padding:"10px 12px",fontFamily:"JetBrains Mono",fontSize:11}}>{p.licence_plate}</td><td style={{padding:"10px 12px",fontSize:11}}>{fmtDate(p.issue_date)}</td><td style={{padding:"10px 12px",fontSize:11}}>{fmtDate(p.expiry_date)}</td><td style={{padding:"10px 12px"}}><Badge status={p.status}/></td><td style={{padding:"10px 12px"}}><button className="btn btn-secondary btn-sm" style={{padding:"3px 8px"}} onClick={()=>toggleStatus(p)} title={String(p.status).toUpperCase()==="ACTIVE"?"Deactivate permit":"Activate permit"}>{String(p.status).toUpperCase()==="ACTIVE"?<Icon.X size={12}/>:<Icon.Check size={12}/>}</button></td></tr>)}</tbody></table>{loading&&<div style={{padding:20,textAlign:"center",fontSize:12,color:"var(--muted-foreground)"}}>Loading permits…</div>}{!loading&&!permits.length&&<div style={{padding:28,textAlign:"center",fontSize:12,color:"var(--muted-foreground)"}}>No issued permits found.</div>}</div>
  </div>;
}

function AdminZones() {
  const [zones,setZones]=useState<any[]>([]); const [loading,setLoading]=useState(true); const [error,setError]=useState("");
  const [restrictionZone,setRestrictionZone]=useState<any|null>(null); const [rules,setRules]=useState<any[]>([]); const [form,setForm]=useState({restrictionType:"ACCESS",description:"",accessLevel:"GENERAL",requiredPermitType:""});
  const load=async()=>{try{setLoading(true);setError("");setZones(await getParkingZones());}catch(e){setError(apiError(e));}finally{setLoading(false);}};
  useEffect(()=>{load();},[]);
  const openRestrictions=async(zone:any)=>{try{setError("");setRestrictionZone(zone);setRules(await getAdminRestrictions(zone.zone_id));}catch(e){setError(apiError(e));}};
  const addRule=async()=>{if(!form.description.trim()){setError("Add a description for this access restriction.");return;}try{await createAdminRestriction({...form,zoneId:restrictionZone.zone_id});setForm({restrictionType:"ACCESS",description:"",accessLevel:"GENERAL",requiredPermitType:""});setRules(await getAdminRestrictions(restrictionZone.zone_id));}catch(e){setError(apiError(e));}};
  const removeRule=async(id:string)=>{try{await deleteAdminRestriction(id);setRules(current=>current.filter(rule=>rule.restriction_id!==id));}catch(e){setError(apiError(e));}};
  return <div><PageTitle title="Manage Parking Zones" subtitle="The official 18 campus map areas, their supplied capacities, user groups, and tracked bay records."/>{error&&<div style={{marginBottom:14}}><AlertBox type="error">{error}</AlertBox></div>}<AlertBox type="info">Visitor areas use sequential reservation slots up to the supplied capacity; their availability is based on reservations and Security check-ins. These labels need matching on-site signs before they identify precise physical bays. Students and staff check themselves in and out in the app; each active session counts toward its zone capacity.</AlertBox><div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(260px,1fr))",gap:14,marginTop:14}}>{zones.map(zone=>{const capacity=Number(zone.capacity||0),tracked=Number(zone.total_bays||0),visitor=zone.zone_type==="VISITOR",slots=Number(zone.system_slots||0),available=visitor?Number(zone.reservation_slots_available||0):(Math.max(0,capacity-Number(zone.member_sessions_active||0))),occupied=visitor?Number(zone.reservation_slots_occupied||0):(Number(zone.member_sessions_active||0)),reserved=visitor?Number(zone.reservation_slots_reserved||0):Number(zone.reserved_bays||0),complete=visitor?slots>=capacity:(capacity>0),pct=visitor&&slots?Math.round(occupied/slots*100):capacity?Math.round(occupied/capacity*100):0;return <div key={zone.zone_id} className="card" style={{padding:16}}><div style={{display:"flex",justifyContent:"space-between",gap:8,alignItems:"flex-start"}}><div><h3 style={{fontFamily:"Outfit",fontWeight:700,fontSize:15}}>{zone.zone_name}</h3><p style={{fontSize:11,color:"var(--muted-foreground)",marginTop:3}}>{zone.location} · {zone.zone_type}</p></div><Badge status={complete?"CONFIGURED":"INVENTORY INCOMPLETE"}/></div><div style={{display:"grid",gridTemplateColumns:"repeat(2,minmax(0,1fr))",gap:8,margin:"14px 0"}}>{[{label:"Declared capacity",value:capacity},{label:visitor?"Numbered visitor slots":"Occupancy tracking",value:visitor?slots:"App check-in"},{label:"Available",value:complete?available:"—"},{label:visitor?"Visitor checked-in / reserved":"Occupied / reserved",value:visitor||capacity>0?`${occupied} / ${reserved}`:"—"}].map(stat=><div key={stat.label} style={{padding:9,background:"var(--background)",borderRadius:6}}><b style={{fontFamily:"Outfit",fontSize:16}}>{stat.value}</b><small style={{display:"block",fontSize:9,color:"var(--muted-foreground)"}}>{stat.label}</small></div>)}</div>{zone.access_note&&<p style={{fontSize:11,color:"var(--muted-foreground)",lineHeight:1.5,marginBottom:12}}>{zone.access_note}</p>}<div style={{height:6,background:"#E5E7EB",borderRadius:4,marginBottom:6}}><div style={{height:"100%",width:`${pct}%`,background:pct>=90?"#DC2626":pct>=70?"#D97706":"#16A34A",borderRadius:4}}/></div><div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}><small style={{fontSize:10,color:"var(--muted-foreground)"}}>{visitor?`Visitor session occupancy ${pct}%`:`Member app session occupancy ${pct}%`}</small>{!visitor&&<Badge status="APP CHECK-IN"/>}<button className="btn btn-ghost btn-sm" onClick={()=>openRestrictions(zone)} style={{fontSize:11,color:"#1B3A6B"}}>Restrictions</button></div></div>;})}</div>{loading&&<div className="card" style={{padding:24,textAlign:"center",marginTop:14,color:"var(--muted-foreground)",fontSize:12}}>Loading campus zones…</div>}{!loading&&!zones.length&&!error&&<div className="card" style={{padding:24,marginTop:14}}>No campus zones are configured.</div>}{restrictionZone&&<Modal title={`Restrictions · ${restrictionZone.zone_name}`} onClose={()=>setRestrictionZone(null)}><div style={{display:"grid",gap:10,marginBottom:18}}><div><label className="form-label">Restriction Type</label><select className="form-input" value={form.restrictionType} onChange={e=>setForm({...form,restrictionType:e.target.value})}><option>ACCESS</option><option>TIME RESTRICTED</option><option>PERMIT REQUIRED</option></select></div><div><label className="form-label">Description *</label><input className="form-input" value={form.description} onChange={e=>setForm({...form,description:e.target.value})}/></div><div><label className="form-label">Allowed Account Role</label><select className="form-input" value={form.accessLevel} onChange={e=>setForm({...form,accessLevel:e.target.value})}><option value="GENERAL">Any</option><option value="STUDENT">Student</option><option value="STAFF">Staff</option><option value="VISITOR">Visitor</option></select></div><div><label className="form-label">Required Permit</label><select className="form-input" value={form.requiredPermitType} onChange={e=>setForm({...form,requiredPermitType:e.target.value})}><option value="">None</option><option value="PT-STUDENT">Student Annual</option><option value="PT-STAFF">Staff Annual</option><option value="PT-EXECUTIVE">Executive Staff</option><option value="PT-TEMP">Temporary Visitor</option></select></div><button className="btn btn-primary btn-sm" onClick={addRule}><Icon.Plus size={12}/> Add Restriction</button></div><div style={{borderTop:"1px solid var(--border)",paddingTop:14}}>{rules.map(rule=><div key={rule.restriction_id} style={{display:"flex",justifyContent:"space-between",gap:10,padding:"10px 0",borderBottom:"1px solid var(--border)"}}><div><b style={{fontSize:12}}>{rule.restriction_type}</b><p style={{fontSize:11,color:"var(--muted-foreground)"}}>{rule.description}</p><small style={{fontSize:10,color:"var(--muted-foreground)"}}>Access: {rule.access_level||"Any"}{rule.required_permit_type?` · ${rule.required_permit_type}`:""}</small></div>{!String(rule.restriction_id).startsWith("MAP-RULE-")&&<button className="btn btn-secondary btn-sm" onClick={()=>removeRule(rule.restriction_id)}><Icon.Trash size={12}/></button>}</div>)}{!rules.length&&<p style={{fontSize:12,color:"var(--muted-foreground)"}}>No additional restrictions configured.</p>}</div></Modal>}</div>;
}

function AdminBays() {
  const [zones,setZones]=useState<any[]>([]),[zoneId,setZoneId]=useState(""),[data,setData]=useState<any>({bays:[],total:0}),[loading,setLoading]=useState(true),[error,setError]=useState(""),[source,setSource]=useState("ALL"),[search,setSearch]=useState(""),[page,setPage]=useState(0);
  const [modal,setModal]=useState(false),[editing,setEditing]=useState<any|null>(null),[form,setForm]=useState<any>({bayNumber:"",location:"",bayType:"STANDARD",status:"AVAILABLE",physicalLocationConfirmed:false});
  const pageSize=80,selectedZone=zones.find(z=>z.zone_id===zoneId),isVisitor=selectedZone?.zone_type==="VISITOR";
  const loadZones=async()=>{try{const rows=(await getParkingZones()).filter((zone:any)=>String(zone.zone_type).toUpperCase()==="VISITOR");setZones(rows);setZoneId(current=>rows.some((zone:any)=>zone.zone_id===current)?current:rows[0]?.zone_id||"");}catch(e){setError(apiError(e));}};
  const loadBays=async()=>{if(!zoneId)return;setLoading(true);try{setData(await getZoneBays(zoneId,{source,search,limit:pageSize,offset:page*pageSize}));}catch(e){setError(apiError(e));}finally{setLoading(false);}};
  useEffect(()=>{loadZones();},[]);
  useEffect(()=>{loadBays();},[zoneId,source,search,page]);
  useEffect(()=>{if(!zoneId)return;const refresh=window.setInterval(()=>{getZoneBays(zoneId,{source,search,limit:pageSize,offset:page*pageSize}).then(setData).catch(()=>{});},15000);return()=>window.clearInterval(refresh);},[zoneId,source,search,page]);
  const openCreate=()=>{setEditing(null);setForm({bayNumber:"",location:"",bayType:"STANDARD",status:"AVAILABLE",physicalLocationConfirmed:false});setModal(true);};
  const openEdit=(bay:any)=>{setEditing(bay);setForm({bayNumber:bay.bay_number,location:bay.location||"",bayType:bay.bay_type||"STANDARD",status:bay.status||"AVAILABLE",physicalLocationConfirmed:Boolean(bay.physical_location_confirmed)});setModal(true);};
  const save=async()=>{try{if(!form.bayNumber.trim())throw new Error("Bay number is required.");if(editing)await updateAdminBay(editing.bay_id,{...form,zoneId});else await createAdminBay({...form,zoneId});setModal(false);await loadBays();}catch(e){setError(apiError(e));}};
  const remove=async(bay:any)=>{if(!window.confirm("Delete bay "+bay.bay_number+"?"))return;try{await deleteAdminBay(bay.bay_id);await loadBays();}catch(e){setError(apiError(e));}};
  const counts=data||{},pages=Math.max(1,Math.ceil(Number(data.total||0)/pageSize));
  const fill=(status:string)=>String(status).toUpperCase()==="OCCUPIED"?"#FEE2E2":String(status).toUpperCase()==="RESERVED"?"#EDE9FE":String(status).toUpperCase()==="CLOSED"?"#E5E7EB":"#DCFCE7";
  const tc=(status:string)=>String(status).toUpperCase()==="OCCUPIED"?"#991B1B":String(status).toUpperCase()==="RESERVED"?"#5B21B6":String(status).toUpperCase()==="CLOSED"?"#6B7280":"#166534";
  return <div><PageTitle title="Manage Visitor Parking Bays" subtitle="View reservation and occupancy status for visitor parking slots."/>
    {error&&<div style={{marginBottom:14}}><AlertBox type="error">{error}</AlertBox></div>}
    <div className="card" style={{padding:14,marginBottom:14}}><label className="form-label">Campus parking zone</label><select className="form-input" value={zoneId} onChange={e=>{setZoneId(e.target.value);setPage(0);}}>{zones.map(z=><option key={z.zone_id} value={z.zone_id}>{z.zone_name} · capacity {z.capacity}</option>)}</select>{selectedZone&&<p style={{fontSize:11,color:"var(--muted-foreground)",marginTop:7}}>{selectedZone.location} · declared capacity {selectedZone.capacity} · {isVisitor?Number(counts.system_count||selectedZone.system_slots||0)+" sequential reservation slots; "+Number(counts.confirmed_system_count||0)+" locations marked physically confirmed.":" "+Number(counts.physical_count||selectedZone.total_bays||0)+" physical bay records."}</p>}</div>
    <div className="card" style={{padding:16}}><div style={{display:"flex",gap:10,alignItems:"center",flexWrap:"wrap",marginBottom:14}}>
      <h3 style={{fontFamily:"Outfit",fontWeight:700,fontSize:14,marginRight:8}}>Parking bays</h3>
      {(["AVAILABLE","OCCUPIED","RESERVED","CLOSED"] as const).map(status=><div key={status} style={{display:"flex",alignItems:"center",gap:5,fontSize:11,color:"var(--muted-foreground)"}}><span style={{width:9,height:9,borderRadius:2,background:fill(status)}}/>{status} ({status==="AVAILABLE"?(isVisitor?counts.reservation_available:counts.available)||0:status==="OCCUPIED"?(isVisitor?counts.reservation_occupied:counts.occupied)||0:status==="RESERVED"?(isVisitor?counts.reservation_reserved:counts.reserved)||0:counts.closed||0})</div>)}
    </div><div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))",gap:9,marginBottom:14}}><select className="form-input" value={source} onChange={e=>{setSource(e.target.value);setPage(0);}}><option value="ALL">All bay records</option><option value="PHYSICAL">Physical bays</option><option value="SYSTEM">Visitor reservation slots</option></select><input className="form-input" value={search} onChange={e=>{setSearch(e.target.value);setPage(0);}} placeholder="Search bay number or notes"/></div>
    {loading?<div style={{padding:22,textAlign:"center",fontSize:12,color:"var(--muted-foreground)"}}>Loading visitor slots…</div>:data.bays?.length?<div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(96px,1fr))",gap:9}}>{data.bays.map((bay:any)=>{const currentStatus=bay.effective_status||bay.status;return <button key={bay.bay_id} onClick={()=>openEdit(bay)} title={`${bay.bay_number}: ${currentStatus}`} style={{minHeight:82,borderRadius:7,background:fill(currentStatus),display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",cursor:"pointer",border:"1px solid "+tc(currentStatus)+"30",padding:5}}><span style={{fontSize:11,fontWeight:700,fontFamily:"JetBrains Mono",color:tc(currentStatus)}}>{bay.bay_number}</span><span style={{fontSize:9,color:tc(currentStatus),marginTop:3,fontWeight:700}}>{String(currentStatus).toLowerCase()}</span>{bay.slot_source==="SYSTEM"&&<span style={{fontSize:8,color:"var(--muted-foreground)",marginTop:3}}>visitor reservation</span>}</button>;})}</div>:<div style={{padding:28,textAlign:"center",fontSize:12,color:"var(--muted-foreground)"}}>No bays match this filter.</div>}
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginTop:14,fontSize:11,color:"var(--muted-foreground)"}}><span>{data.total||0} records · page {page+1} of {pages}</span><div style={{display:"flex",gap:7}}><button className="btn btn-secondary btn-sm" disabled={page===0||loading} onClick={()=>setPage(n=>Math.max(0,n-1))}>Previous</button><button className="btn btn-secondary btn-sm" disabled={page+1>=pages||loading} onClick={()=>setPage(n=>n+1)}>Next</button></div></div></div>
    {modal&&<Modal title={editing?"Edit bay "+editing.bay_number:"Add physical bay"} onClose={()=>setModal(false)} onConfirm={save} confirmLabel="Save bay"><div style={{display:"grid",gap:12}}><div><label className="form-label">Bay number *</label><input className="form-input" value={form.bayNumber} onChange={e=>setForm({...form,bayNumber:e.target.value})}/></div><AlertBox type="info">{editing?.slot_source==="SYSTEM"?"Visitor reservations use sequential slot labels. Only mark a location confirmed after its on-site sign matches.":"This bay is recorded under "+selectedZone?.zone_name+"."}</AlertBox><div><label className="form-label">Location / bay notes</label><input className="form-input" value={form.location} onChange={e=>setForm({...form,location:e.target.value})}/></div>{editing?.slot_source==="SYSTEM"?<label style={{display:"flex",gap:8,fontSize:12,alignItems:"center"}}><input type="checkbox" checked={form.physicalLocationConfirmed} onChange={e=>setForm({...form,physicalLocationConfirmed:e.target.checked})}/> On-site sign and bay position match this label</label>:<><div><label className="form-label">Bay type</label><select className="form-input" value={form.bayType} onChange={e=>setForm({...form,bayType:e.target.value})}><option>STANDARD</option><option>DISABLED</option><option>VISITOR</option><option>RESERVED</option></select></div><div><label className="form-label">Status</label><select className="form-input" value={form.status} onChange={e=>setForm({...form,status:e.target.value})}><option>AVAILABLE</option><option>OCCUPIED</option><option>RESERVED</option><option>CLOSED</option></select></div></>}{editing&&editing.slot_source!=="SYSTEM"&&<button className="btn btn-secondary btn-sm" onClick={()=>{setModal(false);remove(editing);}}><Icon.Trash size={12}/> Delete bay</button>}{editing?.slot_source==="SYSTEM"&&<AlertBox type="info">Sequential reservation slots cannot be deleted. Security updates occupancy through guest check-in and check-out.</AlertBox>}</div></Modal>}
  </div>;
}
function AdminViolations() {
  const [violations,setViolations]=useState<any[]>([]); const [loading,setLoading]=useState(true); const [error,setError]=useState(""); const [selected,setSelected]=useState<any|null>(null);
  const load=async()=>{setLoading(true);setError("");try{setViolations(await getAdminViolations());}catch(e){setError(apiError(e));}finally{setLoading(false);}};
  useEffect(()=>{load();},[]);
  return <div><PageTitle title="Violations & Fines" subtitle="Review recorded parking violations and associated fines." action={<button className="btn btn-secondary btn-sm" onClick={load}><Icon.Navigation size={12}/> Refresh</button>}/>
    {error&&<div style={{marginBottom:14}}><AlertBox type="error">{error}</AlertBox></div>}
    <div className="card" style={{overflow:"hidden"}}><table style={{width:"100%",borderCollapse:"collapse",fontSize:12}}><thead><tr style={{borderBottom:"2px solid var(--border)",background:"var(--background)"}}>{["Violation","Plate","Type","Location","Date/Time","Officer","Fine","Status",""] .map(h=><th key={h} style={{padding:"9px 12px",textAlign:"left",fontSize:10,fontWeight:700,color:"var(--muted-foreground)",textTransform:"uppercase",whiteSpace:"nowrap"}}>{h}</th>)}</tr></thead><tbody>{violations.map(v=><tr key={v.violation_id} className="table-row" style={{borderBottom:"1px solid var(--border)"}}><td style={{padding:"10px 12px",fontFamily:"JetBrains Mono",fontSize:11,color:"#DC2626",fontWeight:700}}>{v.violation_id}</td><td style={{padding:"10px 12px",fontFamily:"JetBrains Mono",fontWeight:700}}>{v.licence_plate}</td><td style={{padding:"10px 12px",fontWeight:600}}>{v.violation_type}</td><td style={{padding:"10px 12px",color:"var(--muted-foreground)"}}>{v.location||"—"}</td><td style={{padding:"10px 12px",color:"var(--muted-foreground)",fontFamily:"JetBrains Mono",fontSize:10}}>{fmtDateTime(v.date_time)}</td><td style={{padding:"10px 12px",fontSize:11}}>{v.officer_name||"—"}</td><td style={{padding:"10px 12px",fontWeight:800,fontFamily:"JetBrains Mono",color:"#DC2626"}}>{v.fine_amount!=null?`R ${Number(v.fine_amount).toFixed(2)}`:"—"}</td><td style={{padding:"10px 12px"}}><Badge status={v.fine_status||v.status}/></td><td style={{padding:"10px 12px"}}><button className="btn btn-secondary btn-sm" style={{padding:"3px 8px"}} onClick={()=>setSelected(v)}><Icon.Eye size={12}/></button></td></tr>)}</tbody></table>{loading&&<div style={{padding:22,textAlign:"center",fontSize:12,color:"var(--muted-foreground)"}}>Loading violations…</div>}{!loading&&!violations.length&&<div style={{padding:28,textAlign:"center",fontSize:12,color:"var(--muted-foreground)"}}>No violations recorded.</div>}</div>
    {selected&&<Modal title={`Violation ${selected.violation_id}`} onClose={()=>setSelected(null)}><div style={{display:"grid",gap:9}}>{[["Vehicle",selected.licence_plate],["Type",selected.violation_type],["Location",selected.location||"—"],["Recorded",fmtDateTime(selected.date_time)],["Officer",selected.officer_name||"—"],["Fine",selected.fine_amount!=null?`R ${Number(selected.fine_amount).toFixed(2)}`:"Not issued"]].map(([l,v])=><div key={l} style={{display:"flex",justifyContent:"space-between",gap:14,padding:"7px 10px",background:"var(--background)",borderRadius:5,fontSize:12}}><span style={{color:"var(--muted-foreground)"}}>{l}</span><strong>{v}</strong></div>)}</div></Modal>}
  </div>;
}

function AdminReservations() {
  const [visits,setVisits]=useState<any[]>([]); const [loading,setLoading]=useState(true); const [error,setError]=useState("");
  const load=async()=>{try{setLoading(true);setError("");setVisits(await getAdminGuestVisits());}catch(e){setError(apiError(e));}finally{setLoading(false);}};
  useEffect(()=>{load();},[]);
  return <div><PageTitle title="Registered Guest Visits" subtitle="Visitor passes, assigned sequential bays, and reservation/check-in status." action={<button className="btn btn-secondary btn-sm" onClick={load}><Icon.Navigation size={12}/> Refresh</button>}/>{error&&<div style={{marginBottom:14}}><AlertBox type="error">{error}</AlertBox></div>}<div className="card" style={{overflowX:"auto"}}><table style={{width:"100%",borderCollapse:"collapse",fontSize:12}}><thead><tr>{["Reference","Visitor","Vehicle","Date","Time","Parking area","Bay","Bay status","Host","Visit status"].map(h=><th key={h} style={{textAlign:"left",padding:10,borderBottom:"1px solid var(--border)",fontSize:10,color:"var(--muted-foreground)",textTransform:"uppercase",whiteSpace:"nowrap"}}>{h}</th>)}</tr></thead><tbody>{visits.map(v=><tr key={v.guest_visit_id}><td style={{padding:10,fontFamily:"JetBrains Mono",fontSize:11}}>{v.reference_number}</td><td style={{padding:10}}>{v.full_name}</td><td style={{padding:10,fontFamily:"JetBrains Mono"}}>{v.vehicle_registration}</td><td style={{padding:10}}>{fmtDate(v.visit_date)}</td><td style={{padding:10}}>{String(v.arrival_time).slice(0,5)}–{String(v.departure_time).slice(0,5)}</td><td style={{padding:10}}>P{v.map_number} · {v.location_name||"—"}</td><td style={{padding:10,fontFamily:"JetBrains Mono"}}>{v.assigned_bay||"—"}</td><td style={{padding:10}}><Badge status={v.reservation_status||"UNASSIGNED"}/></td><td style={{padding:10}}>{v.host_name||"Self-registered"}</td><td style={{padding:10}}><Badge status={v.status}/></td></tr>)}</tbody></table>{loading&&<div style={{padding:22,textAlign:"center",fontSize:12,color:"var(--muted-foreground)"}}>Loading guest visits…</div>}{!loading&&!visits.length&&<div style={{padding:24,textAlign:"center",fontSize:12,color:"var(--muted-foreground)"}}>No guest visits registered.</div>}</div></div>;
}
function AdminNotifications() {
  const [modal,setModal]=useState(false); const [notifs,setNotifs]=useState<any[]>([]); const [users,setUsers]=useState<any[]>([]); const [loading,setLoading]=useState(true); const [saving,setSaving]=useState(false); const [error,setError]=useState(""); const [form,setForm]=useState({recipientId:"",title:"",message:"",notificationType:"ANNOUNCEMENT"});
  const load=async()=>{try{setLoading(true);setError("");const [n,u]=await Promise.all([getAdminNotifications(),getAdminUsers()]);setNotifs(n);setUsers(u);if(!form.recipientId&&u.length)setForm(f=>({...f,recipientId:u[0].user_id}));}catch(e){setError(apiError(e));}finally{setLoading(false);}};
  useEffect(()=>{load();},[]);
  const send=async()=>{if(!form.recipientId||!form.title.trim()||!form.message.trim()){setError("Choose a recipient and enter a title and message.");return;}try{setSaving(true);setError("");await createAdminNotification(form);setModal(false);setForm(f=>({...f,title:"",message:""}));await load();}catch(e){setError(apiError(e));}finally{setSaving(false);}};
  return <div><PageTitle title="Manage Notifications" subtitle="Send an in-app notification to one registered user. Email and group delivery are not configured." action={<button className="btn btn-primary btn-sm" onClick={()=>setModal(true)} disabled={!users.length}><Icon.Plus size={13}/> Create Notification</button>}/>{error&&<div style={{marginBottom:14}}><AlertBox type="error">{error}</AlertBox></div>}<div className="card" style={{overflowX:"auto"}}><table style={{width:"100%",borderCollapse:"collapse",fontSize:12}}><thead><tr>{["Title","Recipient","Type","Sent","Status"].map(h=><th key={h} style={{textAlign:"left",padding:10,borderBottom:"1px solid var(--border)",fontSize:10,color:"var(--muted-foreground)",textTransform:"uppercase"}}>{h}</th>)}</tr></thead><tbody>{notifs.map(n=><tr key={n.notification_id}><td style={{padding:10,fontWeight:600}}>{n.notification_title}</td><td style={{padding:10}}>{n.recipient_name||n.user_email||"—"}</td><td style={{padding:10}}>{n.notification_type}</td><td style={{padding:10}}>{fmtDateTime(n.sent_at||n.created_at)}</td><td style={{padding:10}}><Badge status={n.status}/></td></tr>)}</tbody></table>{loading&&<div style={{padding:22,textAlign:"center",fontSize:12,color:"var(--muted-foreground)"}}>Loading notifications…</div>}{!loading&&!notifs.length&&<div style={{padding:24,textAlign:"center",fontSize:12,color:"var(--muted-foreground)"}}>No notifications recorded.</div>}</div>{modal&&<Modal title="Send an in-app notification" onClose={()=>setModal(false)} onConfirm={send} confirmLabel={saving?"Sending…":"Send notification"}><div style={{display:"grid",gap:12}}><div><label className="form-label">Recipient *</label><select className="form-input" value={form.recipientId} onChange={e=>setForm(f=>({...f,recipientId:e.target.value}))}>{users.map(u=><option key={u.user_id} value={u.user_id}>{u.user_name} {u.user_surname} · {u.user_email}</option>)}</select></div><div><label className="form-label">Title *</label><input className="form-input" value={form.title} onChange={e=>setForm(f=>({...f,title:e.target.value}))}/></div><div><label className="form-label">Message *</label><textarea className="form-input" rows={4} value={form.message} onChange={e=>setForm(f=>({...f,message:e.target.value}))}/></div></div></Modal>}</div>;
}
function AdminConfig() {
  const [settings,setSettings]=useState<any[]>([]); const [loading,setLoading]=useState(true); const [error,setError]=useState(""); const [saving,setSaving]=useState("");
  const load=async()=>{try{setLoading(true);setError("");setSettings(await getAdminConfiguration());}catch(e){setError(apiError(e));}finally{setLoading(false);}};
  useEffect(()=>{load();},[]);
  const save=async(setting:any)=>{try{setSaving(setting.configuration_id);setError("");await updateAdminConfiguration(setting.configuration_id,setting.setting_value);await load();}catch(e){setError(apiError(e));}finally{setSaving("");}};
  return <div><PageTitle title="System Configuration" subtitle="Update settings stored by the application." action={<button className="btn btn-secondary btn-sm" onClick={load}><Icon.Navigation size={12}/> Refresh</button>}/>{error&&<div style={{marginBottom:14}}><AlertBox type="error">{error}</AlertBox></div>}<div className="card" style={{padding:22}}>{loading?<div style={{fontSize:12,color:"var(--muted-foreground)"}}>Loading settings…</div>:settings.length?settings.map(s=><div key={s.configuration_id} style={{display:"grid",gridTemplateColumns:"minmax(180px,1fr) minmax(180px,2fr) auto",gap:10,alignItems:"end",padding:"11px 0",borderBottom:"1px solid var(--border)"}}><div><label className="form-label">{s.setting_name}</label><div style={{fontSize:10,color:"var(--muted-foreground)"}}>{s.description||"Application setting"}</div></div><input className="form-input" value={s.setting_value||""} onChange={e=>setSettings(rows=>rows.map(row=>row.configuration_id===s.configuration_id?{...row,setting_value:e.target.value}:row))}/><button className="btn btn-primary btn-sm" onClick={()=>save(s)} disabled={saving===s.configuration_id}>{saving===s.configuration_id?"Saving…":"Save"}</button></div>):<div style={{fontSize:12,color:"var(--muted-foreground)"}}>No editable settings are configured.</div>}</div></div>;
}
function AdminUsers() {
  const [users,setUsers]=useState<any[]>([]); const [loading,setLoading]=useState(true); const [error,setError]=useState("");
  const load=async()=>{try{setLoading(true);setError("");setUsers(await getAdminUsers());}catch(e){setError(apiError(e));}finally{setLoading(false);}};
  useEffect(()=>{load();},[]);
  const update=async(userId:string,status:string)=>{try{await updateAdminUserStatus(userId,status);await load();}catch(e){setError(apiError(e));}};
  return <div><PageTitle title="Manage Users" subtitle="Review registered accounts and update account access." action={<button className="btn btn-secondary btn-sm" onClick={load}><Icon.Navigation size={13}/> Refresh</button>}/>{error&&<div style={{marginBottom:14}}><AlertBox type="error">{error}</AlertBox></div>}<div className="card" style={{overflowX:"auto"}}><table style={{width:"100%",borderCollapse:"collapse",fontSize:12}}><thead><tr>{["Name","Email","Role","Joined","Status","Access"].map(h=><th key={h} style={{textAlign:"left",padding:10,borderBottom:"1px solid var(--border)",color:"var(--muted-foreground)",fontSize:10,textTransform:"uppercase"}}>{h}</th>)}</tr></thead><tbody>{users.map(u=><tr key={u.user_id}><td style={{padding:10,fontWeight:600}}>{u.user_name} {u.user_surname}</td><td style={{padding:10}}>{u.user_email}</td><td style={{padding:10,textTransform:"capitalize"}}>{u.role}</td><td style={{padding:10}}>{fmtDate(u.created_at)}</td><td style={{padding:10}}><Badge status={u.status}/></td><td style={{padding:10}}><select className="form-input" value={u.status} onChange={e=>update(u.user_id,e.target.value)} style={{width:140,padding:"5px 8px"}}><option>ACTIVE</option><option>INACTIVE</option><option>SUSPENDED</option></select></td></tr>)}</tbody></table>{loading&&<div style={{padding:22,textAlign:"center",fontSize:12,color:"var(--muted-foreground)"}}>Loading users…</div>}{!loading&&!users.length&&<div style={{padding:24,textAlign:"center",color:"var(--muted-foreground)"}}>No users found.</div>}</div></div>;
}

function AdminLocationRestrictions() {
  const [locationId,setLocationId]=useState("P01");
  const [rules,setRules]=useState<any[]>([]);
  const [loading,setLoading]=useState(false);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  const [form,setForm]=useState({restrictionType:"ACCESS",description:"",accessLevel:"GENERAL",requiredPermitType:"",startTime:"",endTime:""});
  const location=CAMPUS_PARKING_LOCATIONS.find(l=>l.id===locationId)||CAMPUS_PARKING_LOCATIONS[0];
  const load=async()=>{try{setLoading(true);setError("");setRules(await getAdminLocationRestrictions(locationId));}catch(e){setError(apiError(e));}finally{setLoading(false);}};
  useEffect(()=>{load();},[locationId]);
  const create=async()=>{if(!form.description.trim()){setError("Add a clear description of this parking-area rule.");return;}try{setSaving(true);setError("");await createAdminRestriction({...form,campusLocationId:locationId});setForm(f=>({...f,description:"",requiredPermitType:"",startTime:"",endTime:""}));await load();}catch(e){setError(apiError(e));}finally{setSaving(false);}};
  return <div><PageTitle title="Parking area restrictions" subtitle="Set the access rules that security checks when verifying a pass at a selected P1–P18 location."/>{error&&<div style={{marginBottom:14}}><AlertBox type="error">{error}</AlertBox></div>}<div className="map-rules-layout" style={{display:"grid",gridTemplateColumns:"minmax(0,1fr) 340px",gap:16,alignItems:"start"}}><div className="card" style={{padding:16}}><div style={{display:"flex",justifyContent:"space-between",gap:12,alignItems:"center",marginBottom:12}}><div><div style={{fontSize:10,color:"var(--muted-foreground)"}}>Selected area</div><h3 style={{fontFamily:"Outfit",fontSize:16,fontWeight:800,marginTop:3}}>P{location.number} · {location.name}</h3></div><select className="form-input" value={locationId} onChange={e=>setLocationId(e.target.value)} style={{width:230}}>{CAMPUS_PARKING_LOCATIONS.map(l=><option key={l.id} value={l.id}>P{l.number} · {l.name}</option>)}</select></div><CampusMap selected={locationId} onSelect={setLocationId}/>{location.note&&<div style={{marginTop:10}}><AlertBox type="warning">{location.note}. Security will treat it as restricted until the authorized access policy is configured.</AlertBox></div>}<h3 style={{fontFamily:"Outfit",fontWeight:700,fontSize:14,margin:"16px 0 9px"}}>Configured rules</h3>{loading?<p style={{fontSize:12,color:"var(--muted-foreground)"}}>Loading rules…</p>:rules.length?rules.map(r=><div key={r.restriction_id} style={{padding:"10px 12px",border:"1px solid var(--border)",borderRadius:7,marginBottom:7}}><div style={{display:"flex",justifyContent:"space-between",gap:10}}><strong style={{fontSize:12}}>{r.restriction_type}</strong><Badge status={r.status}/></div><div style={{fontSize:12,marginTop:4}}>{r.description}</div><div style={{fontSize:10,color:"var(--muted-foreground)",marginTop:4}}>Access: {r.access_level||"Any"}{r.required_permit_type?` · Permit type: ${r.required_permit_type}`:""}{r.start_time||r.end_time?` · ${r.start_time||"any time"}–${r.end_time||"any time"}`:""}</div></div>):<p style={{fontSize:12,color:"var(--muted-foreground)"}}>No additional access rules configured. Reserved locations remain restricted.</p>}</div><div className="card" style={{padding:18}}><h3 style={{fontFamily:"Outfit",fontWeight:700,fontSize:15,marginBottom:12}}>Add an access rule</h3><label className="form-label">Rule description *</label><textarea className="form-input" rows={3} value={form.description} onChange={e=>setForm(f=>({...f,description:e.target.value}))} placeholder="For example: staff permit required during weekday business hours"/><label className="form-label" style={{marginTop:12}}>Allowed account role</label><select className="form-input" value={form.accessLevel} onChange={e=>setForm(f=>({...f,accessLevel:e.target.value}))}><option value="GENERAL">Any valid permit or visit pass</option><option value="STUDENT">Student</option><option value="STAFF">Staff</option><option value="VISITOR">Visitor</option></select><label className="form-label" style={{marginTop:12}}>Required permit type (optional)</label><select className="form-input" value={form.requiredPermitType} onChange={e=>setForm(f=>({...f,requiredPermitType:e.target.value}))}><option value="">No specific permit type</option><option value="PT-STUDENT">Student Annual Permit</option><option value="PT-STAFF">Staff Annual Permit</option><option value="PT-TEMP">Temporary Permit</option></select><div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:9,marginTop:12}}><div><label className="form-label">Start time (optional)</label><input className="form-input" type="time" value={form.startTime} onChange={e=>setForm(f=>({...f,startTime:e.target.value}))}/></div><div><label className="form-label">End time (optional)</label><input className="form-input" type="time" value={form.endTime} onChange={e=>setForm(f=>({...f,endTime:e.target.value}))}/></div></div><button className="btn btn-primary" style={{marginTop:16,width:"100%",justifyContent:"center"}} onClick={create} disabled={saving}>{saving?"Saving…":"Save access rule"}</button><p style={{fontSize:10,color:"var(--muted-foreground)",marginTop:10}}>Security checks these rules when verifying a QR/reference with this P location selected.</p></div></div></div>;
}

function AdminMonitor() {
  const [zones,setZones]=useState<any[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState("");
  const load=async()=>{try{setError("");setZones(await getParkingAvailability());}catch(e){setError(apiError(e));}finally{setLoading(false);}};
  useEffect(()=>{load();const timer=window.setInterval(load,30000);return()=>window.clearInterval(timer);},[]);
  return <div><PageTitle title="Parking occupancy monitor" subtitle="Visitor reservations and Security sessions, refreshed every 30 seconds."/>
    {error&&<div style={{marginBottom:14}}><AlertBox type="error">{error}</AlertBox></div>}
    <div style={{marginBottom:14}}><AlertBox type="info">Visitor counts come from assigned bay reservations and Security check-in/out. Member counts come from permit gate scans after tracking is enabled. This monitor does not receive sensor or camera feeds.</AlertBox></div>
    <div className="card" style={{overflowX:"auto"}}><table style={{width:"100%",borderCollapse:"collapse",fontSize:12,minWidth:680}}><thead><tr>{["Zone","Capacity","Occupied","Reserved","Available","Tracking"].map(label=><th key={label} style={{textAlign:"left",padding:10,borderBottom:"1px solid var(--border)",fontSize:10,color:"var(--muted-foreground)",textTransform:"uppercase",whiteSpace:"nowrap"}}>{label}</th>)}</tr></thead><tbody>{zones.map(zone=>{const visitor=zone.zone_type==="VISITOR",configured=Boolean(zone.inventory_complete),occupied=visitor?Number(zone.visitor_occupied||0):(zone.occupancy_tracking_enabled?Number(zone.sessions_active||0):Number(zone.occupied||0)),reserved=visitor?Number(zone.visitor_reserved||0):Number(zone.reserved||0),available=configured?zone.available:"—",tracking=visitor?"VISITOR BAY SESSIONS":"MEMBER APP SESSIONS";return <tr key={zone.zone_id}><td style={{padding:10,fontWeight:700}}>{zone.zone_name}</td><td style={{padding:10}}>{zone.capacity}</td><td style={{padding:10}}>{configured?occupied:"—"}</td><td style={{padding:10}}>{configured?reserved:"—"}</td><td style={{padding:10,fontWeight:700,color:configured&&Number(available)===0?"#B91C1C":"#166534"}}>{available}</td><td style={{padding:10}}><Badge status={tracking}/></td></tr>;})}</tbody></table>
      {loading&&<div style={{padding:20,textAlign:"center",color:"var(--muted-foreground)",fontSize:12}}>Loading occupancy…</div>}{!loading&&!zones.length&&!error&&<div style={{padding:20,textAlign:"center",color:"var(--muted-foreground)",fontSize:12}}>No parking zones are configured.</div>}
    </div>
  </div>;
}
function SecurityDashboard({ setScreen }: { setScreen:(s:string)=>void }) {
  return <div><PageTitle title="Security Dashboard" subtitle="Scan QR codes, check permits and visitor passes, or search a vehicle."/><div style={{display:"grid",gridTemplateColumns:"repeat(2,minmax(0,1fr))",gap:14,marginBottom:18}}>{[{label:"Verify permit or visitor pass",icon:Icon.QrCode,screen:"security-verify",desc:"Scan its QR code or enter the printed reference in one screen"},{label:"Search vehicle",icon:Icon.Car,screen:"security-search",desc:"Check a vehicle registration against current records"}].map(a=><button key={a.screen} className="card" style={{padding:18,textAlign:"center",cursor:"pointer"}} onClick={()=>setScreen(a.screen)}><a.icon size={25} style={{color:"#1B3A6B",marginBottom:8}}/><div style={{fontFamily:"Outfit",fontWeight:700,fontSize:14}}>{a.label}</div><p style={{fontSize:11,color:"var(--muted-foreground)",marginTop:5}}>{a.desc}</p></button>)}</div><AlertBox type="info">Verification history and activity totals are not available yet, so this dashboard does not show sample counts or fabricated recent scans.</AlertBox></div>;
}
function SecurityVerify({ setScreen }: { setScreen:(s:string)=>void }) {
  const [scanning,setScanning]=useState(false),[ref,setRef]=useState(""),[result,setResult]=useState<any|null>(null),[error,setError]=useState(""),[selectedLocation,setSelectedLocation]=useState("P01"),[working,setWorking]=useState(false);
  const videoRef=useRef<HTMLVideoElement|null>(null);
  const verify=async(value:string)=>{
    if(!value.trim()){setError("Scan a permit QR code or enter its reference.");return;}
    try{setError("");const found=await verifyPermit(value.trim(),selectedLocation);setResult(found||{status:"NOT_FOUND",valid_now:false});}
    catch(e){setError(e instanceof Error?e.message:"Unable to verify this pass.");setResult({status:"NOT_FOUND",valid_now:false});}
    setScanning(false);
  };
  useEffect(()=>{
    if(!scanning)return;
    if(!window.isSecureContext){setError("QR camera access requires HTTPS. Open the app on a trusted HTTPS address, or enter the pass reference below.");setScanning(false);return;}
    if(!navigator.mediaDevices?.getUserMedia){setError("This browser cannot open a camera. Enter the pass reference below.");setScanning(false);return;}
    const Detector=(window as any).BarcodeDetector;
    if(!Detector){setError("Camera scanning needs a supported browser and secure HTTPS connection. Enter the visit reference below.");setScanning(false);return;}
    let stopped=false,frame=0,stream:MediaStream|null=null;
    const start=async()=>{try{stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:"environment"}},audio:false});const video=videoRef.current;if(!video)throw new Error("Camera preview is unavailable.");video.srcObject=stream;await video.play();const detector=new Detector({formats:["qr_code"]});const scan=async()=>{if(stopped||!videoRef.current)return;try{const codes=await detector.detect(videoRef.current);if(codes.length&&codes[0].rawValue){await verify(codes[0].rawValue);return;}}catch{}frame=requestAnimationFrame(scan);};frame=requestAnimationFrame(scan);}catch(e){setError(e instanceof Error?e.message:"Camera access failed. Enter the pass reference instead.");setScanning(false);}};
    start();return()=>{stopped=true;cancelAnimationFrame(frame);stream?.getTracks().forEach(track=>track.stop());if(videoRef.current)videoRef.current.srcObject=null;};
  },[scanning]);
  const valid=Boolean(result?.valid_now),restricted=result?.location_access==="RESTRICTED",guest=result?.permit_category==="GUEST VISIT",member=result?.permit_category==="PARKING",checkedIn=["CHECKED_IN","OVERDUE"].includes(result?.reservation_status),memberCheckedIn=Boolean(result?.active_session),canGuestCheckIn=guest&&result?.reservation_status==="CONFIRMED"&&valid&&!restricted,canGuestCheckOut=guest&&checkedIn&&!restricted,canMemberCheckIn=member&&valid&&!restricted&&!memberCheckedIn&&result?.occupancy_tracking_enabled,canMemberCheckOut=member&&memberCheckedIn&&result.active_session.campus_location_id===selectedLocation&&!restricted;
  const updateSession=async(action:"in"|"out")=>{
    if(!result?.qr_code)return;
    setWorking(true);setError("");
    try{
      if(guest){if(action==="in")await checkInGuestVisit(result.permit_number,result.qr_code,selectedLocation);else await checkOutGuestVisit(result.permit_number,result.qr_code,selectedLocation);}
      else if(action==="in")await checkInZoneSession(result.qr_code,selectedLocation);
      else await checkOutZoneSession(result.qr_code,selectedLocation);
      await verify(result.permit_number);
    }
    catch(e){setError(e instanceof Error?e.message:"Unable to update the parking session.");}
    finally{setWorking(false);}
  };
  return <div><PageTitle title="Verify a parking pass" subtitle="Scan a QR code or enter a reference. Security can check visitors into and out of assigned bays."/>
    <div style={{maxWidth:560,margin:"0 auto"}}><div className="card" style={{padding:22,textAlign:"center"}}>
      <label className="form-label" style={{textAlign:"left",display:"block"}}>Parking area being checked</label>
      <select className="form-input" value={selectedLocation} onChange={e=>{setSelectedLocation(e.target.value);setResult(null);}} style={{marginBottom:14}}>{CAMPUS_PARKING_LOCATIONS.map(l=><option key={l.id} value={l.id}>P{l.number} · {l.name}</option>)}</select>
      {scanning?<video ref={videoRef} playsInline style={{width:"100%",maxHeight:360,objectFit:"cover",borderRadius:10,background:"#111827",marginBottom:12}}/>:<div style={{height:180,border:"1px dashed #94A3C0",borderRadius:10,display:"grid",placeItems:"center",marginBottom:14,background:"#F8FAFC"}}><Icon.QrCode size={58} style={{color:"#1B3A6B"}}/></div>}
      <button className="btn btn-primary" style={{width:"100%",justifyContent:"center",marginBottom:14}} onClick={()=>{setError("");setScanning(v=>!v);}}><Icon.Camera size={14}/>{scanning?"Stop camera":"Scan with camera"}</button>
      <label className="form-label" style={{textAlign:"left",display:"block"}}>Permit or visit pass reference</label><div style={{display:"flex",gap:8}}><input className="form-input" value={ref} onChange={e=>setRef(e.target.value)} placeholder="Paste QR value or reference" style={{fontFamily:"JetBrains Mono",fontSize:12}} onKeyDown={e=>e.key==="Enter"&&verify(ref)}/><button className="btn btn-secondary" onClick={()=>verify(ref)}><Icon.Search size={14}/> Verify</button></div>
      {error&&<div style={{marginTop:12,textAlign:"left"}}><AlertBox type="warning">{error}</AlertBox></div>}
      {result&&<div style={{marginTop:18,textAlign:"left",padding:16,borderRadius:9,background:valid&&!restricted?"#F0FDF4":"#FEF2F2",border:"1px solid var(--border)"}}>
        <h2 style={{fontFamily:"Outfit",fontSize:18,fontWeight:800,color:valid&&!restricted?"#166534":"#991B1B",marginBottom:10}}>{result.status==="NOT_FOUND"?"PASS NOT FOUND":restricted?"PASS VALID · AREA RESTRICTED":valid?"VALID FOR THIS VISIT WINDOW":checkedIn?"VISIT WINDOW ENDED · BAY STILL OCCUPIED":"NOT VALID RIGHT NOW"}</h2>
        {result.status!=="NOT_FOUND"&&[{l:"Reference",v:result.permit_number},{l:"Visitor / holder",v:result.owner_name},{l:"Vehicle",v:result.licence_plate},{l:"Pass destination",v:result.zone_name||"Campus access subject to restrictions"},{l:"Assigned bay",v:result.bay_number||"No bay reservation"},{l:guest?"Visitor bay status":"Gate session",v:guest?(result.reservation_status||"No reservation"):(result.active_session?"Checked in at "+(result.checked_zone_name||"selected zone"):"Not checked in")},{l:"Checked parking area",v:result.checked_location||"—"},{l:"Area access",v:result.location_access==="ALLOWED"?"Allowed by recorded rules":result.location_access==="RESTRICTED"?"Restricted by recorded rules":"Not checked"},{l:"Valid until",v:result.expiry_date?new Date(result.expiry_date).toLocaleString():"—"}].map(i=><div key={i.l} style={{display:"flex",justifyContent:"space-between",gap:10,padding:"4px 0",fontSize:12}}><span style={{color:"var(--muted-foreground)"}}>{i.l}</span><strong>{i.v||"—"}</strong></div>)}
        {guest&&result.slot_source==="SYSTEM"&&!result.physical_location_confirmed&&<div style={{marginTop:8}}><AlertBox type="warning">This reservation number needs a matching on-site sign. Direct the visitor to the bay until signage is confirmed.</AlertBox></div>}{member&&valid&&!restricted&&!result.occupancy_tracking_enabled&&<div style={{marginTop:8}}><AlertBox type="info">Gate session tracking is not enabled for this zone. An administrator must turn it on after the lot is clear so the session count starts from a known baseline.</AlertBox></div>}{member&&memberCheckedIn&&result.active_session.campus_location_id!==selectedLocation&&<div style={{marginTop:8}}><AlertBox type="warning">This vehicle is checked in at another zone. Select that zone to record its exit.</AlertBox></div>}
        {(canGuestCheckIn||canMemberCheckIn)&&<button className="btn btn-primary" style={{width:"100%",justifyContent:"center",marginTop:12}} disabled={working} onClick={()=>updateSession("in")}>{working?"Recording entry…":guest?"Check visitor in to bay "+result.bay_number:"Record gate entry"}</button>}
        {(canGuestCheckOut||canMemberCheckOut)&&<button className="btn btn-accent" style={{width:"100%",justifyContent:"center",marginTop:12}} disabled={working} onClick={()=>updateSession("out")}>{working?"Recording exit…":guest?"Check visitor out · release bay "+result.bay_number:"Record gate exit and release one space"}</button>}
        <button className="btn btn-secondary btn-sm" style={{marginTop:10}} onClick={()=>{setResult(null);setRef("");}}>Verify another pass</button>
      </div>}
      <button className="btn btn-ghost btn-sm" style={{marginTop:10,width:"100%"}} onClick={()=>setScreen("security-search")}>Search a vehicle instead</button>
    </div></div>
  </div>;
}
function SecuritySearch({ setScreen }: { setScreen:(s:string)=>void }) {
  const [plate,setPlate]=useState("");
  const [searched,setSearched]=useState(false);
  const [result,setResult]=useState<any|null>(null);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState("");

  const doSearch=async()=>{
    if(!plate.trim())return;
    try {
      setLoading(true); setError(""); setSearched(false);
      const found=await searchVehicle(plate.trim());
      setResult(found); setSearched(true);
    } catch(e) { setError(e instanceof Error ? e.message : "Unable to search vehicle."); setSearched(true); }
    finally { setLoading(false); }
  };

  return (
    <div><PageTitle title="Search Vehicle / Licence Plate"/>
    <div style={{maxWidth:540}}>
      <div className="card" style={{padding:"22px",marginBottom:18}}><label className="form-label">Vehicle Registration Number</label><div style={{display:"flex",gap:9}}><input className="form-input" value={plate} onChange={e=>setPlate(e.target.value)} placeholder="e.g. ABC 123 GP" style={{fontFamily:"JetBrains Mono",fontSize:14,letterSpacing:"0.1em",textTransform:"uppercase"}} onKeyDown={e=>e.key==="Enter"&&doSearch()}/><button className="btn btn-primary" onClick={doSearch} disabled={!plate.trim()||loading}><Icon.Search size={15}/>{loading?"Searching…":"Search"}</button></div></div>
      {error&&<div style={{marginBottom:16}}><AlertBox type="error">{error}</AlertBox></div>}
      {searched&&result&&(<div className="card" style={{padding:"22px"}}><div style={{display:"flex",alignItems:"center",gap:10,marginBottom:14}}><div style={{width:38,height:38,borderRadius:9,background:result.permit_valid_now?"#DCFCE7":"#FEF2F2",display:"flex",alignItems:"center",justifyContent:"center"}}><Icon.Car size={18} style={{color:result.permit_valid_now?"#16A34A":"#DC2626"}}/></div><div><div style={{fontFamily:"JetBrains Mono",fontWeight:700,fontSize:16}}>{result.licence_plate}</div><Badge status={!result.permit_number?"NO PERMIT":result.permit_valid_now?"ACTIVE":result.permit_status==="ACTIVE"?"NOT VALID":result.permit_status||"Invalid"}/></div></div><div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginBottom:14}}>{[{l:"Vehicle Owner",v:result.owner_name||"Unregistered"},{l:"Permit No.",v:result.permit_number||"None"},{l:"Vehicle",v:`${result.vehicle_make} ${result.vehicle_model}`},{l:"Access",v:result.permit_number?(result.zone_name||"Campus-wide; area restrictions apply"):"No permit"},{l:"Permit Type",v:result.type_name||"—"},{l:"Expires",v:result.expiry_date?new Date(result.expiry_date).toLocaleDateString():"—"}].map(i=>(<div key={i.l} style={{padding:"9px 11px",background:"var(--background)",borderRadius:5,border:"1px solid var(--border)"}}><div style={{fontSize:10,color:"var(--muted-foreground)",marginBottom:2}}>{i.l}</div><div style={{fontSize:12,fontWeight:700}}>{i.v}</div></div>))}</div><div style={{display:"flex",gap:9}}><button className="btn btn-danger btn-sm" onClick={()=>setScreen("security-violation")}>Record Violation</button></div></div>)}
      {searched&&!result&&<div style={{padding:"20px 22px",background:"#FEF2F2",border:"2px solid #DC2626",borderRadius:9}}><div style={{fontSize:17,fontWeight:800,fontFamily:"Outfit",color:"#991B1B",marginBottom:7,display:"flex",alignItems:"center",gap:7}}><Icon.X size={20} style={{color:"#DC2626"}}/> Vehicle Not Found</div><p style={{fontSize:13,color:"#991B1B",lineHeight:1.6}}>No vehicle record exists for <strong style={{fontFamily:"JetBrains Mono"}}>{plate.toUpperCase()}</strong>.</p><button className="btn btn-danger btn-sm" style={{marginTop:11}} onClick={()=>setScreen("security-violation")}>Record Violation</button></div>}
    </div></div>
  );
}

function SecurityViolation({ setScreen }: { setScreen:(s:string)=>void }) {
  const [plate,setPlate]=useState("");
  const [type,setType]=useState("");
  const [location,setLocation]=useState("");
  const [description,setDescription]=useState("");
  const [submitted,setSubmitted]=useState(false);
  const [violationId,setViolationId]=useState("");
  const [error,setError]=useState("");
  const [saving,setSaving]=useState(false);

  const submit=async()=>{
    if(!plate.trim()||!type||!location){setError("Vehicle registration, violation type and location are required.");return;}
    try {
      setSaving(true); setError("");
      const result=await recordViolation({ licencePlate:plate.trim().toUpperCase(), violationType:type, location, description });
      setViolationId(result.violation_id);
      sessionStorage.setItem("uspms_last_violation_id",result.violation_id);
      setSubmitted(true);
    } catch(e) { setError(e instanceof Error ? e.message : "Unable to record violation."); }
    finally { setSaving(false); }
  };

  if (submitted) return (<div><PageTitle title="Record Violation"/><div className="card" style={{maxWidth:460,margin:"0 auto",padding:"38px",textAlign:"center"}}><div style={{width:56,height:56,borderRadius:"50%",background:"#FEE2E2",display:"flex",alignItems:"center",justifyContent:"center",margin:"0 auto 14px"}}><Icon.Alert size={26} style={{color:"#DC2626"}}/></div><h2 style={{fontFamily:"Outfit",fontWeight:700,fontSize:21,marginBottom:7}}>Violation Recorded</h2><p style={{color:"var(--muted-foreground)",fontSize:13,marginBottom:18}}>Violation <strong>{violationId}</strong> recorded successfully.</p><div style={{display:"flex",gap:9,justifyContent:"center"}}><button className="btn btn-primary" onClick={()=>setScreen("security-fine")}>Issue Fine</button><button className="btn btn-secondary" onClick={()=>setScreen("security-dashboard")}>Dashboard</button></div></div></div>);
  return (
    <div><PageTitle title="Record Parking Violation"/>
    <div className="card" style={{maxWidth:620,padding:"26px 30px"}}>
      {error&&<div style={{marginBottom:16}}><AlertBox type="error">{error}</AlertBox></div>}
      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:14,marginBottom:14}}><div><label className="form-label">Vehicle Registration *</label><input className="form-input" value={plate} onChange={e=>setPlate(e.target.value)} placeholder="e.g. XYZ 789 GP" style={{fontFamily:"JetBrains Mono",textTransform:"uppercase"}}/></div><div><label className="form-label">Violation Type *</label><select className="form-input" value={type} onChange={e=>setType(e.target.value)}><option value="">Select violation…</option><option>No valid parking permit</option><option>Expired parking permit</option><option>Parked in wrong zone</option><option>Disabled bay misuse</option><option>Parked in fire lane</option><option>Double parking</option></select></div><div><label className="form-label">Location *</label><input className="form-input" value={location} onChange={e=>setLocation(e.target.value)} placeholder="e.g. Zone A, Bay A12"/></div><div><label className="form-label">Date & Time</label><input className="form-input" type="datetime-local" defaultValue={new Date().toISOString().slice(0,16)} readOnly/></div></div>
      <div style={{marginBottom:18}}><label className="form-label">Description / Notes</label><textarea className="form-input" rows={3} value={description} onChange={e=>setDescription(e.target.value)} placeholder="Additional details about the violation…"/></div>
      <div style={{display:"flex",gap:9}}><button className="btn btn-ghost btn-sm" onClick={()=>setScreen("security-dashboard")} disabled={saving}>Cancel</button><button className="btn btn-danger" onClick={submit} disabled={saving}><Icon.Alert size={14}/>{saving?"Recording…":"Record Violation"}</button></div>
    </div></div>
  );
}

function SecurityEvidence({ setScreen }: { setScreen:(s:string)=>void }) {
  const violationId=sessionStorage.getItem("uspms_last_violation_id")||"";
  const [files,setFiles]=useState<File[]>([]);
  const [description,setDescription]=useState("");
  const [saving,setSaving]=useState(false);
  const [saved,setSaved]=useState(0);
  const [error,setError]=useState("");

  const attach=async()=>{
    if(!violationId){setError("No recent violation is available. Record a violation first.");return;}
    if(!files.length && !description.trim()){setError("Select at least one evidence file or add a description.");return;}
    try{
      setSaving(true);setError("");
      if(files.length){for(const file of files) await uploadViolationEvidence(violationId,file,description);}
      else await addViolationEvidence(violationId,{evidenceType:"NOTE",description});
      setSaved(files.length||1);
      setFiles([]);
      setScreen("security-fine");
    }catch(e){setError(e instanceof Error?e.message:"Unable to save evidence.");}
    finally{setSaving(false);}
  };

  return <div><PageTitle title="Capture Violation Evidence" subtitle={`Evidence for violation ${violationId||"not selected"}.`}/>
    <div style={{maxWidth:620}}>
      {error&&<div style={{marginBottom:14}}><AlertBox type="error">{error}</AlertBox></div>}
      {saved>0&&<div style={{marginBottom:14}}><AlertBox type="success">{saved} evidence item{saved===1?"":"s"} saved successfully.</AlertBox></div>}
      <div className="card" style={{padding:"22px",marginBottom:14}}>
        <h3 style={{fontFamily:"Outfit",fontWeight:700,fontSize:15,marginBottom:14}}>Evidence Files</h3>
        <input id="evidence-upload" type="file" accept="image/*" multiple style={{display:"none"}} onChange={e=>setFiles(Array.from(e.target.files||[]))}/>
        <label htmlFor="evidence-upload" style={{display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",minHeight:160,border:"2px dashed var(--border)",borderRadius:8,cursor:"pointer",background:"#F9FAFB",marginBottom:14}}><Icon.Camera size={28} style={{color:"var(--muted-foreground)"}}/><div style={{fontSize:12,fontWeight:600,marginTop:8}}>Choose evidence photos</div><div style={{fontSize:10,color:"var(--muted-foreground)",marginTop:3}}>JPG, PNG or other browser-supported image formats</div></label>
        {files.length>0&&<div style={{display:"grid",gap:7,marginBottom:14}}>{files.map((file,i)=><div key={`${file.name}-${i}`} style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"8px 10px",background:"var(--background)",borderRadius:6,border:"1px solid var(--border)"}}><span style={{fontSize:11,fontFamily:"JetBrains Mono"}}>{file.name}</span><button className="btn btn-ghost btn-sm" onClick={()=>setFiles(f=>f.filter((_,idx)=>idx!==i))}><Icon.X size={12}/></button></div>)}</div>}
        <label className="form-label">Evidence Notes</label>
        <textarea className="form-input" rows={3} value={description} onChange={e=>setDescription(e.target.value)} placeholder="Describe what the evidence shows…"/>
      </div>
      <div style={{display:"flex",gap:9}}><button className="btn btn-ghost btn-sm" onClick={()=>setScreen("security-violation")} disabled={saving}>Back</button><button className="btn btn-primary" onClick={attach} disabled={saving||!violationId}><Icon.Check size={14}/>{saving?" Saving…":" Save Evidence & Continue"}</button></div>
    </div>
  </div>;
}

function SecurityFine({ setScreen }: { setScreen:(s:string)=>void }) {
  const [issued,setIssued]=useState(false);
  const [ft,setFt]=useState("standard");
  const [reference,setReference]=useState("");
  const [amount,setAmount]=useState(250);
  const [error,setError]=useState("");
  const [saving,setSaving]=useState(false);
  const amounts:Record<string,number>={standard:250,serious:500,repeated:750};
  const violationId=sessionStorage.getItem("uspms_last_violation_id")||"";

  const submit=async()=>{
    if(!violationId){setError("No recent violation is available. Record a violation first.");return;}
    try {
      setSaving(true); setError("");
      const result=await issueFine(violationId,{ fineType:ft, amount:amounts[ft] });
      setReference(result.fine_reference); setAmount(Number(result.amount)); setIssued(true);
      sessionStorage.removeItem("uspms_last_violation_id");
    } catch(e) { setError(e instanceof Error ? e.message : "Unable to issue fine."); }
    finally { setSaving(false); }
  };

  if (issued) return (<div><PageTitle title="Issue Parking Fine"/><div className="card" style={{maxWidth:460,margin:"0 auto",padding:"38px",textAlign:"center"}}><div style={{width:56,height:56,borderRadius:"50%",background:"#DCFCE7",display:"flex",alignItems:"center",justifyContent:"center",margin:"0 auto 14px"}}><Icon.Check size={26} style={{color:"#16A34A"}}/></div><h2 style={{fontFamily:"Outfit",fontWeight:700,fontSize:21,marginBottom:7}}>Fine Issued</h2><p style={{color:"var(--muted-foreground)",fontSize:13,lineHeight:1.7,marginBottom:18}}>Parking fine <strong>{reference}</strong> has been issued.</p><div style={{background:"var(--background)",borderRadius:7,padding:"13px 16px",marginBottom:18,textAlign:"left"}}>{[{l:"Fine Reference",v:reference},{l:"Amount",v:`R${amount.toFixed(2)}`},{l:"Status",v:"Unpaid"}].map(i=>(<div key={i.l} style={{display:"flex",justifyContent:"space-between",padding:"5px 0",borderBottom:"1px solid var(--border)",fontSize:12}}><span style={{color:"var(--muted-foreground)"}}>{i.l}</span><span style={{fontWeight:700}}>{i.v}</span></div>))}</div><button className="btn btn-primary" onClick={()=>setScreen("security-dashboard")}>Back to Dashboard</button></div></div>);
  return (
    <div><PageTitle title="Generate & Issue Parking Fine"/>
    <div className="card" style={{maxWidth:540,padding:"26px 30px"}}>
      {error&&<div style={{marginBottom:16}}><AlertBox type="error">{error}</AlertBox></div>}
      <div style={{padding:"12px 14px",background:"#FEF2F2",border:"1px solid #FECACA",borderRadius:7,marginBottom:18}}><div style={{fontSize:12,color:"#991B1B"}}>Violation reference</div><div style={{fontFamily:"JetBrains Mono",fontWeight:700,color:"#991B1B",marginTop:3}}>{violationId||"No violation selected"}</div></div>
      <label className="form-label">Fine Category *</label>
      <div style={{display:"grid",gap:9,marginBottom:16}}>{[{v:"standard",l:"Standard Fine",d:"First offence / minor violation",a:"R250"},{v:"serious",l:"Serious Fine",d:"Safety hazard / serious violation",a:"R500"},{v:"repeated",l:"Repeated Offence",d:"Repeated offence",a:"R750"}].map(opt=>(<label key={opt.v} style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"10px 13px",border:`1.5px solid ${ft===opt.v?"#DC2626":"var(--border)"}`,borderRadius:7,cursor:"pointer",background:ft===opt.v?"#FEF2F2":"white"}}><div style={{display:"flex",alignItems:"center",gap:9}}><input type="radio" checked={ft===opt.v} onChange={()=>setFt(opt.v)} style={{accentColor:"#DC2626"}}/><div><div style={{fontSize:12,fontWeight:600}}>{opt.l}</div><div style={{fontSize:10,color:"var(--muted-foreground)"}}>{opt.d}</div></div></div><strong style={{fontFamily:"JetBrains Mono",fontSize:13,color:"#DC2626"}}>{opt.a}</strong></label>))}</div>
      <div style={{display:"flex",gap:9}}><button className="btn btn-ghost btn-sm" onClick={()=>setScreen("security-violation")} disabled={saving}>Back</button><button className="btn btn-danger btn-lg" style={{flex:1,justifyContent:"center"}} onClick={submit} disabled={saving||!violationId}><Icon.FileText size={15}/>{saving?"Issuing…":`Issue Fine — R${amounts[ft]}`}</button></div>
    </div></div>
  );
}

function VisitorDashboard({ user, setScreen }: { user:User; setScreen:(s:string)=>void }) {
  const [registration,setRegistration]=useState<any|null>(null); const [reservations,setReservations]=useState<any[]>([]); const [permit,setPermit]=useState<any|null>(null); const [notifications,setNotifications]=useState<any[]>([]); const [loading,setLoading]=useState(true); const [error,setError]=useState("");
  const load=async()=>{setLoading(true);setError("");try{const [r,rs,p,n]=await Promise.all([getVisitorRegistration(),getVisitorReservations(),getVisitorPermit(),getNotifications()]);setRegistration(r);setReservations(rs);setPermit(p);setNotifications(n);}catch(e){setError(apiError(e));}finally{setLoading(false);}};
  useEffect(()=>{load();},[]);
  const reservation=reservations.find(r=>String(r.status).toUpperCase()==="CONFIRMED")||reservations[0];
  return <div><PageTitle title={`Welcome, ${user.name.split(" ")[0]}`} subtitle="Your visitor parking information and reservation details." action={<button className="btn btn-secondary btn-sm" onClick={load}><Icon.Navigation size={12}/> Refresh</button>}/>{error&&<div style={{marginBottom:14}}><AlertBox type="error">{error}</AlertBox></div>}<div style={{display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:14,marginBottom:20}}>{[{l:"Registration",v:registration?.status||"Not Registered",c:"#16A34A"},{l:"Reservation",v:reservation?.status||"No Reservation",c:"#1B3A6B"},{l:"Permit",v:permit?.status||"Not Issued",c:"#16A34A"},{l:"Unread Notifications",v:notifications.filter(n=>!n.is_read).length,c:"#DC2626"}].map(s=><div key={s.l} className="stat-card"><div style={{fontSize:11,color:"var(--muted-foreground)",fontWeight:500}}>{s.l}</div><div style={{fontFamily:"Outfit",fontSize:18,fontWeight:700,color:s.c,marginTop:3}}>{loading?"…":s.v}</div></div>)}</div>
  <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:18}}><div className="card" style={{padding:"18px"}}><h3 style={{fontFamily:"Outfit",fontWeight:700,fontSize:15,marginBottom:14}}>Upcoming Reservation</h3>{reservation?<div style={{padding:"14px",background:"#EEF3FF",borderRadius:8,marginBottom:14}}><div style={{display:"flex",gap:9,alignItems:"center",marginBottom:11}}><Icon.CalendarDays size={18} style={{color:"#1B3A6B"}}/><div><div style={{fontSize:14,fontWeight:700}}>{fmtDate(reservation.reservation_date)}</div><div style={{fontSize:12,color:"var(--muted-foreground)"}}>{reservation.arrival_time?new Date(reservation.arrival_time).toLocaleTimeString("en-ZA",{hour:"2-digit",minute:"2-digit"}):"—"} — {reservation.departure_time?new Date(reservation.departure_time).toLocaleTimeString("en-ZA",{hour:"2-digit",minute:"2-digit"}):"—"}</div></div></div>{[["Zone",reservation.zone_name],["Assigned Bay",reservation.bay_number],["Vehicle",reservation.licence_plate],["Ref",reservation.reference_number]].map(i=><div key={i[0]} style={{display:"flex",justifyContent:"space-between",fontSize:12,padding:"4px 0"}}><span style={{color:"var(--muted-foreground)"}}>{i[0]}</span><span style={{fontWeight:700,fontFamily:i[0]==="Ref"?"JetBrains Mono":undefined}}>{i[1]||"—"}</span></div>)}</div>:<div style={{padding:"20px 0",fontSize:12,color:"var(--muted-foreground)"}}>No visitor reservation yet.</div>}<div style={{display:"flex",gap:9}}><button className="btn btn-primary btn-sm" style={{flex:1,justifyContent:"center"}} onClick={()=>setScreen("visitor-reserve")}>Make Reservation</button>{reservation&&<button className="btn btn-secondary btn-sm" style={{flex:1,justifyContent:"center"}} onClick={()=>setScreen("visitor-permit")}><Icon.QrCode size={13}/> View Permit</button>}</div></div><div className="card" style={{padding:"18px"}}><h3 style={{fontFamily:"Outfit",fontWeight:700,fontSize:15,marginBottom:14}}>Quick Actions</h3>{[{l:"Register / Update Visit",i:Icon.User,s:"visitor-register",primary:!registration},{l:"Make a Reservation",i:Icon.CalendarDays,s:"visitor-reserve",primary:true},{l:"Navigate to Parking",i:Icon.Navigation,s:"visitor-navigate"},{l:"Notifications",i:Icon.Bell,s:"visitor-notifications"},{l:"My Fines",i:Icon.FileText,s:"visitor-fines"}].map(a=><button key={a.s} className={`btn btn-sm ${a.primary?"btn-primary":"btn-secondary"}`} style={{width:"100%",justifyContent:"flex-start",marginBottom:7}} onClick={()=>setScreen(a.s)}><a.i size={14}/> {a.l}</button>)}</div></div></div>;
}

function VisitorRegister({ user }: { user:User }) {
  const [step,setStep]=useState(0);
  const [done,setDone]=useState(false);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  const [registrationRef,setRegistrationRef]=useState("");
  const steps=["Personal Info","Visit Details","Review & Submit"];
  const tomorrow=new Date(Date.now()+86400000).toISOString().slice(0,10);
  const [form,setForm]=useState({
    fullName:user.name,
    idNumber:"",
    contactNumber:"",
    email:user.email,
    purposeOfVisit:"Meeting / Appointment",
    visitDate:tomorrow,
    arrivalTime:"09:00",
    departureTime:"13:00",
    vehicleRegistration:"",
    vehicleMake:"",
    vehicleModel:"",
    vehicleColour:""
  });
  const upd=(k:string,v:string)=>setForm(f=>({...f,[k]:v}));

  const submit=async()=>{
    if(!form.fullName.trim()||!form.visitDate||!form.vehicleRegistration.trim()){setError("Full name, visit date and vehicle registration are required.");return;}
    try {
      setSaving(true); setError("");
      const result=await registerVisitor(form);
      setRegistrationRef(result.registrationId);
      setDone(true);
    } catch(e){setError(e instanceof Error?e.message:"Unable to register visitor.");}
    finally{setSaving(false);}
  };

  if(done) return <div><PageTitle title="Visitor Registration"/><div className="card" style={{maxWidth:480,margin:"0 auto",padding:"44px 36px",textAlign:"center"}}><div style={{width:56,height:56,borderRadius:"50%",background:"#DCFCE7",display:"flex",alignItems:"center",justifyContent:"center",margin:"0 auto 16px"}}><Icon.Check size={26} style={{color:"#16A34A"}}/></div><h2 style={{fontFamily:"Outfit",fontWeight:700,fontSize:21,marginBottom:6}}>Registration Complete</h2><p style={{fontSize:13,color:"var(--muted-foreground)"}}>Visitor reference: <strong style={{fontFamily:"JetBrains Mono"}}>{registrationRef}</strong></p><button className="btn btn-primary" style={{marginTop:18}} onClick={()=>{setDone(false);setStep(0);setRegistrationRef("");}}>Register Another Visit</button></div></div>;

  return <div><PageTitle title="Visitor Registration" subtitle="Register your visit and vehicle before reserving parking."/>
    <div className="card" style={{maxWidth:660,padding:"26px 30px"}}>
      {error&&<div style={{marginBottom:16}}><AlertBox type="error">{error}</AlertBox></div>}
      <Steps steps={steps} current={step}/>
      {step===0&&<div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:14}}>
        {[{l:"Full Name *",k:"fullName"},{l:"ID / Passport Number",k:"idNumber"},{l:"Contact Number",k:"contactNumber"},{l:"Email Address",k:"email"}].map(f=><div key={f.k}><label className="form-label">{f.l}</label><input className="form-input" value={(form as any)[f.k]} onChange={e=>upd(f.k,e.target.value)}/></div>)}
      </div>}
      {step===1&&<div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:14}}>
        <div style={{gridColumn:"span 2"}}><label className="form-label">Purpose of Visit *</label><select className="form-input" value={form.purposeOfVisit} onChange={e=>upd("purposeOfVisit",e.target.value)}><option>Meeting / Appointment</option><option>Conference</option><option>Interview</option><option>Delivery</option><option>Other</option></select></div>
        <div><label className="form-label">Visit Date *</label><input className="form-input" type="date" value={form.visitDate} onChange={e=>upd("visitDate",e.target.value)}/></div>
        <div><label className="form-label">Arrival Time *</label><input className="form-input" type="time" value={form.arrivalTime} onChange={e=>upd("arrivalTime",e.target.value)}/></div>
        <div><label className="form-label">Departure Time *</label><input className="form-input" type="time" value={form.departureTime} onChange={e=>upd("departureTime",e.target.value)}/></div>
        <div><label className="form-label">Vehicle Registration *</label><input className="form-input" value={form.vehicleRegistration} onChange={e=>upd("vehicleRegistration",e.target.value.toUpperCase())} style={{fontFamily:"JetBrains Mono",textTransform:"uppercase"}}/></div>
        <div><label className="form-label">Vehicle Make</label><input className="form-input" value={form.vehicleMake} onChange={e=>upd("vehicleMake",e.target.value)}/></div>
        <div><label className="form-label">Vehicle Model</label><input className="form-input" value={form.vehicleModel} onChange={e=>upd("vehicleModel",e.target.value)}/></div>
        <div><label className="form-label">Vehicle Colour</label><input className="form-input" value={form.vehicleColour} onChange={e=>upd("vehicleColour",e.target.value)}/></div>
      </div>}
      {step===2&&<div><AlertBox type="info">Review your information before submitting.</AlertBox><div style={{marginTop:14,border:"1px solid var(--border)",borderRadius:7,overflow:"hidden"}}><div style={{padding:"8px 14px",background:"var(--background)",borderBottom:"1px solid var(--border)",fontSize:12,fontWeight:700}}>Registration Summary</div><div style={{padding:"12px 14px",display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}>{[{l:"Name",v:form.fullName},{l:"ID / Passport",v:form.idNumber||"—"},{l:"Contact",v:form.contactNumber||"—"},{l:"Purpose",v:form.purposeOfVisit},{l:"Date",v:form.visitDate},{l:"Time",v:`${form.arrivalTime} — ${form.departureTime}`},{l:"Vehicle",v:form.vehicleRegistration},{l:"Vehicle",v:`${form.vehicleMake} ${form.vehicleModel}`.trim()||"—"}].map((i,j)=><div key={`${i.l}-${j}`}><div style={{fontSize:10,color:"var(--muted-foreground)"}}>{i.l}</div><div style={{fontSize:12,fontWeight:600}}>{i.v}</div></div>)}</div></div></div>}
      <div style={{display:"flex",justifyContent:"space-between",marginTop:24,paddingTop:16,borderTop:"1px solid var(--border)"}}><button className="btn btn-secondary btn-sm" onClick={()=>step>0?setStep(s=>s-1):undefined} disabled={step===0||saving}><Icon.ArrowLeft size={13}/> Back</button>{step<2?<button className="btn btn-primary" onClick={()=>setStep(s=>s+1)}>Continue <Icon.ChevronRight size={13}/></button>:<button className="btn btn-accent" onClick={submit} disabled={saving}><Icon.Check size={14}/>{saving?" Saving…":" Submit Registration"}</button>}</div>
    </div></div>;
}

function VisitorReserve({ user, setScreen }: { user:User; setScreen:(s:string)=>void }) {
  const [step,setStep]=useState(0);
  const [done,setDone]=useState(false);
  const [saving,setSaving]=useState(false);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [registration,setRegistration]=useState<any|null>(null);
  const [zones,setZones]=useState<any[]>([]);
  const [result,setResult]=useState<any|null>(null);
  const [selectedZone,setSelectedZone]=useState("ZONE-C");
  const [form,setForm]=useState({
    visitDate:new Date(Date.now()+86400000).toISOString().slice(0,10),
    arrivalTime:"09:00",
    departureTime:"13:00",
    vehicleRegistration:"",
    vehicleMake:"",
    vehicleModel:""
  });
  const steps=["Date & Time","Zone Selection","Vehicle","Review & Confirm"];
  const upd=(k:string,v:string)=>setForm(f=>({...f,[k]:v}));

  useEffect(()=>{
    let active=true;
    Promise.all([getVisitorRegistration(),getParkingAvailability(),getVisitorReservations()]).then(([r,z,rs])=>{
      if(!active)return;
      setRegistration(r);
      setZones(z.filter((x:any)=>["VISITOR","MIXED"].includes(String(x.zone_type).toUpperCase())));
      const latestVehicle=r?.vehicle_registration;
      if(latestVehicle) setForm(f=>({...f,vehicleRegistration:latestVehicle}));
    }).catch(e=>active&&setError(e instanceof Error?e.message:"Unable to load visitor reservation data.")).finally(()=>active&&setLoading(false));
    return()=>{active=false;};
  },[]);

  const chosenZone=zones.find((z:any)=>z.zone_id===selectedZone) || zones[0];

  const confirm=async()=>{
    if(!registration){setError("Please complete Visitor Registration before making a reservation.");return;}
    if(!form.vehicleRegistration.trim()||!chosenZone){setError("Vehicle registration and a parking zone are required.");return;}
    try{
      setSaving(true);setError("");
      // Keep the visitor's latest registered vehicle in sync with the reservation form.
      const regVehicle = registration.vehicle_id;
      if(!regVehicle){throw new Error("Your visitor registration has no linked vehicle. Please register again.");}
      const arrival=`${form.visitDate}T${form.arrivalTime}:00`;
      const departure=`${form.visitDate}T${form.departureTime}:00`;
      const reservation=await createVisitorReservation({registrationId:registration.registration_id,vehicleId:regVehicle,zoneId:chosenZone.zone_id,arrivalTime:arrival,departureTime:departure});
      setResult({...reservation,zoneName:chosenZone.zone_name,date:form.visitDate,time:`${form.arrivalTime} — ${form.departureTime}`,vehicle:form.vehicleRegistration});
      setDone(true);
    }catch(e){setError(e instanceof Error?e.message:"Unable to create reservation.");}
    finally{setSaving(false);}
  };

  if(loading) return <div><PageTitle title="Reserve Visitor Parking"/><div className="card" style={{padding:26,color:"var(--muted-foreground)"}}>Loading reservation options…</div></div>;
  if(done&&result) return <div><PageTitle title="Reserve Visitor Parking"/><div className="card" style={{maxWidth:480,margin:"0 auto",padding:"44px 36px",textAlign:"center"}}><div style={{width:56,height:56,borderRadius:"50%",background:"#DCFCE7",display:"flex",alignItems:"center",justifyContent:"center",margin:"0 auto 16px"}}><Icon.Check size={26} style={{color:"#16A34A"}}/></div><h2 style={{fontFamily:"Outfit",fontWeight:700,fontSize:21,marginBottom:6}}>Reservation Confirmed!</h2><p style={{color:"var(--muted-foreground)",fontSize:13,marginBottom:18}}>Your parking bay has been reserved and a temporary permit has been generated.</p><div style={{background:"var(--background)",borderRadius:7,padding:"13px 16px",marginBottom:18,textAlign:"left"}}>{[{l:"Reservation Ref",v:result.referenceNumber},{l:"Date",v:result.date},{l:"Time",v:result.time},{l:"Zone",v:result.zoneName},{l:"Assigned Bay",v:result.bayNumber},{l:"Vehicle",v:result.vehicle}].map(i=><div key={i.l} style={{display:"flex",justifyContent:"space-between",padding:"5px 0",borderBottom:"1px solid var(--border)",fontSize:12}}><span style={{color:"var(--muted-foreground)"}}>{i.l}</span><span style={{fontWeight:700}}>{i.v}</span></div>)}</div><div style={{display:"flex",gap:9,justifyContent:"center"}}><button className="btn btn-primary" onClick={()=>setScreen("visitor-permit")}>View My Permit</button><button className="btn btn-secondary" onClick={()=>setScreen("visitor-dashboard")}>Dashboard</button></div></div></div>;

  return <div><PageTitle title="Reserve Visitor Parking" subtitle={registration?`Registration ${registration.registration_id} is ready for reservation.`:"Registration required before reservation."}/>
    {error&&<div style={{marginBottom:16}}><AlertBox type="error">{error}</AlertBox></div>}
    {!registration&&<div style={{marginBottom:16}}><AlertBox type="warning">Complete Visitor Registration first. <button className="btn btn-primary btn-sm" style={{marginLeft:8}} onClick={()=>setScreen("visitor-register")}>Go to Registration</button></AlertBox></div>}
    <div className="card" style={{maxWidth:660,padding:"26px 30px"}}>
      <Steps steps={steps} current={step}/>
      {step===0&&<div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:14}}><div style={{gridColumn:"span 2"}}><label className="form-label">Visit Date *</label><input className="form-input" type="date" value={form.visitDate} onChange={e=>upd("visitDate",e.target.value)}/></div><div><label className="form-label">Arrival Time *</label><input className="form-input" type="time" value={form.arrivalTime} onChange={e=>upd("arrivalTime",e.target.value)}/></div><div><label className="form-label">Departure Time *</label><input className="form-input" type="time" value={form.departureTime} onChange={e=>upd("departureTime",e.target.value)}/></div></div>}
      {step===1&&<div><h3 style={{fontFamily:"Outfit",fontWeight:700,fontSize:14,marginBottom:14}}>Available Visitor Zones</h3>{zones.map((z:any)=>{const selected=selectedZone===z.zone_id;const pct=Math.round(Number(z.occupied)/Math.max(Number(z.total),1)*100);const status=Number(z.available)===0?"Full":Number(z.available)/Math.max(Number(z.total),1)<=0.3?"Limited":"Available";return <div key={z.zone_id} className="card" style={{padding:"14px",marginBottom:10,border:selected?"2px solid #1B3A6B":"1px solid var(--border)",cursor:"pointer",background:selected?"#EEF3FF":"white"}} onClick={()=>setSelectedZone(z.zone_id)}><div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:7}}><div style={{fontFamily:"Outfit",fontWeight:700,fontSize:14}}>{z.zone_name}</div><Badge status={status}/></div><div style={{fontSize:12,color:"var(--muted-foreground)"}}>{z.available} bays available of {z.total}</div><div style={{height:4,background:"#E5E7EB",borderRadius:2,marginTop:7}}><div style={{height:"100%",width:`${pct}%`,background:"#1B3A6B",borderRadius:2}}/></div>{selected&&<div style={{fontSize:11,color:"#1B3A6B",marginTop:7,fontWeight:600}}>✓ Selected</div>}</div>})}</div>}
      {step===2&&<div style={{display:"grid",gap:14}}>
        <div><label className="form-label">Registered Vehicle</label><div className="form-input" style={{background:"var(--background)",cursor:"default",fontFamily:"JetBrains Mono"}}>{registration?.vehicle_registration||form.vehicleRegistration||"—"}</div></div>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:14}}><div><label className="form-label">Make</label><div className="form-input" style={{background:"var(--background)",cursor:"default"}}>{registration?.vehicle_make||"—"}</div></div><div><label className="form-label">Model</label><div className="form-input" style={{background:"var(--background)",cursor:"default"}}>{registration?.vehicle_model||"—"}</div></div></div>
        <AlertBox type="info">This reservation uses the vehicle linked to your approved visitor registration. To change vehicles, update your registration first.</AlertBox>
      </div>}
      {step===3&&<div><AlertBox type="info">Review before confirming. A temporary permit will be issued upon successful reservation.</AlertBox><div style={{marginTop:14,border:"1px solid var(--border)",borderRadius:7,overflow:"hidden"}}>{[{l:"Date",v:form.visitDate},{l:"Time",v:`${form.arrivalTime} — ${form.departureTime}`},{l:"Zone",v:chosenZone?.zone_name||"—"},{l:"Vehicle",v:form.vehicleRegistration},{l:"Registration",v:registration?.registration_id||"—"},{l:"Bay",v:"Automatically assigned"}].map(i=><div key={i.l} style={{display:"flex",justifyContent:"space-between",padding:"9px 14px",borderBottom:"1px solid var(--border)",fontSize:13}}><span style={{color:"var(--muted-foreground)"}}>{i.l}</span><span style={{fontWeight:700}}>{i.v}</span></div>)}</div></div>}
      <div style={{display:"flex",justifyContent:"space-between",marginTop:24,paddingTop:16,borderTop:"1px solid var(--border)"}}><button className="btn btn-secondary btn-sm" onClick={()=>step>0?setStep(s=>s-1):undefined} disabled={step===0||saving}><Icon.ArrowLeft size={13}/> Back</button>{step<3?<button className="btn btn-primary" onClick={()=>setStep(s=>s+1)} disabled={!registration}>Continue <Icon.ChevronRight size={13}/></button>:<button className="btn btn-accent" onClick={confirm} disabled={saving||!registration}><Icon.Check size={14}/>{saving?" Confirming…":" Confirm Reservation"}</button>}</div>
    </div></div>;
}

function VisitorPermit({ setScreen }: { setScreen:(s:string)=>void }) {
  const [permit,setPermit]=useState<any|null>(null);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [cancelling,setCancelling]=useState(false);
  const [cancelModal,setCancelModal]=useState(false);

  const load=async()=>{
    try{setLoading(true);setError("");setPermit(await getVisitorPermit());}
    catch(e){setError(e instanceof Error?e.message:"Unable to load your temporary permit.");}
    finally{setLoading(false);}
  };
  useEffect(()=>{load();},[]);

  const cancel=async()=>{
    if(!permit?.reservation_id)return;
    try{setCancelling(true);await cancelVisitorReservation(permit.reservation_id);setCancelModal(false);await load();}
    catch(e){setError(e instanceof Error?e.message:"Unable to cancel reservation.");}
    finally{setCancelling(false);}
  };

  if(loading) return <div><PageTitle title="Temporary Visitor Permit"/><div className="card" style={{padding:26,color:"var(--muted-foreground)"}}>Loading permit…</div></div>;
  if(!permit) return <div><PageTitle title="Temporary Visitor Permit"/><div className="card" style={{padding:28}}>{error?<AlertBox type="error">{error}</AlertBox>:<><h3 style={{fontFamily:"Outfit",fontWeight:700,fontSize:16,marginBottom:6}}>No temporary permit found</h3><p style={{fontSize:12,color:"var(--muted-foreground)",marginBottom:15}}>Make a confirmed visitor reservation to generate your temporary permit.</p><button className="btn btn-primary" onClick={()=>setScreen("visitor-reserve")}>Reserve Parking</button></>}</div></div>;

  const active=permit.status==="ACTIVE";
  return <div><PageTitle title="Temporary Visitor Permit" subtitle="Present this permit to Campus Security when entering campus."/>
    {error&&<div style={{marginBottom:14}}><AlertBox type="error">{error}</AlertBox></div>}
    <div style={{maxWidth:480,margin:"0 auto"}}>
      <div className="card" style={{padding:"26px 30px",background:"#1B3A6B",color:"white",marginBottom:14}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:18}}><div><div style={{fontSize:10,opacity:0.55,marginBottom:3,letterSpacing:"0.1em",textTransform:"uppercase"}}>Temporary Visitor Permit</div><div style={{fontFamily:"Outfit",fontSize:20,fontWeight:800}}>USPMS / UFS</div></div><div style={{background:active?"#16A34A":"#DC2626",borderRadius:100,padding:"3px 10px",fontSize:10,fontWeight:700}}>{permit.status}</div></div>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12,marginBottom:18}}>{[{l:"Visitor Name",v:`${permit.user_name} ${permit.user_surname}`},{l:"Vehicle Reg.",v:permit.licence_plate},{l:"Reservation Ref",v:permit.reference_number},{l:"Assigned Bay",v:permit.bay_number},{l:"Zone",v:permit.zone_name},{l:"Valid",v:`${new Date(permit.valid_from).toLocaleString()} — ${new Date(permit.valid_until).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})}`}].map(i=><div key={i.l}><div style={{fontSize:9,opacity:0.5,marginBottom:2,textTransform:"uppercase",letterSpacing:"0.08em"}}>{i.l}</div><div style={{fontSize:12,fontWeight:700}}>{i.v}</div></div>)}</div>
        <div style={{background:"rgba(255,255,255,0.08)",borderRadius:8,padding:"14px",display:"flex",justifyContent:"center",marginBottom:10}}>{active?<QRCode value={permit.qr_code||permit.reference_number} size={120}/>:<div style={{textAlign:"center",padding:"18px",opacity:0.4}}><Icon.X size={44} style={{color:"white"}}/><div style={{fontSize:12,marginTop:6}}>Permit {permit.status.toLowerCase()}</div></div>}</div>
        <div style={{textAlign:"center",fontSize:11,opacity:0.45}}>Reference: {permit.qr_code}</div>
      </div>
      {active&&<div style={{display:"flex",gap:9}}><button className="btn btn-primary btn-sm" style={{flex:1,justifyContent:"center"}} onClick={()=>setScreen("visitor-navigate")}><Icon.Navigation size={13}/> Navigate to Bay</button><button className="btn btn-secondary btn-sm" onClick={()=>window.print()}><Icon.Download size={13}/> Print</button><button className="btn btn-ghost btn-sm" style={{color:"#DC2626"}} onClick={()=>setCancelModal(true)} disabled={cancelling}><Icon.X size={13}/> Cancel</button></div>}
    </div>
    {cancelModal&&<Modal title="Cancel Reservation" onClose={()=>setCancelModal(false)} onConfirm={cancel} confirmLabel={cancelling?"Cancelling…":"Yes, Cancel Reservation"} confirmClass="btn btn-danger btn-sm"><AlertBox type="warning">Cancel reservation <strong>{permit.reference_number}</strong>? This will release Bay {permit.bay_number} and invalidate the temporary permit.</AlertBox></Modal>}
  </div>;
}

function VisitorNavigate() {
  return <StudentMap role="visitor"/>;
}
export default function App() {
  const [user,setUser]=useState<User|null>(null);
  const [publicVisit,setPublicVisit]=useState<"register"|"manage"|null>(null);
  const [screen,setScreen]=useState("login");
  const [restoringSession,setRestoringSession]=useState(()=>Boolean(getToken()));
  useEffect(()=>{
    if(!getToken())return;
    let active=true;
    getCurrentUser()
      .then(({user:currentUser})=>{if(active){setUser(currentUser);setScreen(`${currentUser.role}-dashboard`);}})
      .catch(()=>{clearToken();})
      .finally(()=>{if(active)setRestoringSession(false);});
    return()=>{active=false;};
  },[]);
  const handleLogin=(u:User)=>{setUser(u);setScreen(`${u.role}-dashboard`);};
  const handleLogout=()=>{clearToken();setUser(null);setScreen("login");};
  if(restoringSession) return <main style={{minHeight:"100vh",display:"grid",placeItems:"center",padding:24,background:"var(--background)"}}><div className="card" role="status" style={{padding:"24px 32px",textAlign:"center",color:"var(--muted-foreground)"}}>Restoring your session…</div></main>;
  if (!user) return publicVisit?<main style={{minHeight:"100vh",padding:"26px 20px",background:"var(--background)"}}>{publicVisit==="register"?<><VisitRegistrationForm onBack={()=>setPublicVisit(null)}/><button className="btn btn-ghost btn-sm" style={{display:"flex",margin:"14px auto"}} onClick={()=>setPublicVisit("manage")}>Manage or cancel an existing visit</button></>:<GuestVisitManager onBack={()=>setPublicVisit(null)} onRegister={()=>setPublicVisit("register")}/>}</main>:<LoginScreen onLogin={handleLogin} onGuestVisit={()=>setPublicVisit("register")} onGuestManage={()=>setPublicVisit("manage")}/>;
  const renderScreen = () => {
    switch(screen) {
      case "student-dashboard": return <StudentDashboard user={user} setScreen={setScreen}/>;
      case "student-parking-session": return <MemberParkingSession setScreen={setScreen} rolePrefix="student"/>;
      case "student-permit": return <StudentPermit setScreen={setScreen} rolePrefix="student"/>;
      case "student-apply": return <StudentApply user={user} setScreen={setScreen}/>;
      case "student-map": return <StudentMap role={user.role}/>;
      case "student-navigate": return <StudentNavigate role={user.role}/>;
      case "student-notifications": return <NotificationsView role={user.role}/>;
      case "student-fines": return <FinesView/>;
      case "student-appeals": return <StudentAppeals setScreen={setScreen} rolePrefix="student"/>;
      case "staff-dashboard": return <StudentDashboard user={user} setScreen={setScreen}/>;
      case "staff-parking-session": return <MemberParkingSession setScreen={setScreen} rolePrefix="staff"/>;
      case "staff-permit": return <StudentPermit setScreen={setScreen} rolePrefix="staff"/>;
      case "staff-apply": return <StudentApply user={user} setScreen={setScreen}/>;
      case "staff-visitors": return <StaffVisitors user={user}/>;
      case "staff-map": return <StudentMap role={user.role}/>;
      case "staff-navigate": return <StudentNavigate role={user.role}/>;
      case "staff-notifications": return <NotificationsView role={user.role}/>;
      case "staff-fines": return <FinesView/>;
      case "staff-appeals": return <StudentAppeals setScreen={setScreen} rolePrefix="staff"/>;
      case "admin-dashboard": return <AdminDashboard setScreen={setScreen}/>;
      case "admin-applications": return <AdminApplications setScreen={setScreen}/>;
      case "admin-appeals": return <AdminPermitAppeals/>;
      case "admin-permits": return <AdminPermits setScreen={setScreen}/>;
      case "admin-zones": return <AdminZones/>;
      case "admin-bays": return <AdminBays/>;
      case "admin-reservations": return <AdminReservations/>;
      case "admin-violations": return <AdminViolations/>;
      case "admin-notifications": return <AdminNotifications/>;
      case "admin-monitor": return <AdminMonitor/>;
      case "admin-config": return <AdminConfig/>;
      case "admin-users": return <AdminUsers/>;
      case "admin-location-rules": return <AdminLocationRestrictions/>;
      case "security-dashboard": return <SecurityDashboard setScreen={setScreen}/>;
      case "security-verify": return <SecurityVerify setScreen={setScreen}/>;
      case "security-search": return <SecuritySearch setScreen={setScreen}/>;
      case "security-violation": return <SecurityViolation setScreen={setScreen}/>;
      case "security-evidence": return <SecurityEvidence setScreen={setScreen}/>;
      case "security-fine": return <SecurityFine setScreen={setScreen}/>;
      case "visitor-dashboard": return <VisitorDashboard user={user} setScreen={setScreen}/>;
      case "visitor-register": return <VisitorRegister user={user}/>;
      case "visitor-reserve": return <VisitorReserve user={user} setScreen={setScreen}/>;
      case "visitor-permit": return <VisitorPermit setScreen={setScreen}/>;
      case "visitor-navigate": return <VisitorNavigate/>;
      case "visitor-fines": return <FinesView/>;
      case "visitor-notifications": return <NotificationsView role={user.role}/>;
      default: return <div role="alert" className="card" style={{maxWidth:560,margin:"36px auto",padding:28,textAlign:"center"}}><div style={{width:44,height:44,display:"grid",placeItems:"center",margin:"0 auto 12px",borderRadius:12,background:"#FEF9C3",color:"#92400E"}}><Icon.Alert size={20}/></div><h1 style={{fontFamily:"Outfit",fontSize:19,fontWeight:700,marginBottom:6}}>We couldn’t open that page</h1><p style={{fontSize:13,lineHeight:1.6,color:"var(--muted-foreground)",marginBottom:18}}>That page isn’t available in this workspace. Return to your dashboard and choose another section.</p><button className="btn btn-primary" onClick={()=>setScreen(`${user.role}-dashboard`)}>Return to dashboard</button></div>;
    }
  };
  return <ScreenErrorBoundary onGoHome={()=>setScreen(`${user.role}-dashboard`)}><Shell user={user} screen={screen} setScreen={setScreen} onLogout={handleLogout}>{renderScreen()}</Shell></ScreenErrorBoundary>;
}
