export type Role = "student" | "staff" | "admin" | "security" | "visitor";

export interface ApiUser {
  id: string;
  name: string;
  role: Role;
  email: string;
  status?: string;
}

export interface ApiError {
  message?: string;
}

// Use the frontend origin by default so LAN/mobile clients reach the API through
// the Vite proxy instead of trying to contact localhost on their own device.
const API_BASE = (import.meta.env.VITE_API_URL || "/api").replace(/\/$/, "");
const TOKEN_KEY = "uspms_token";

export const getToken = () => localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY);
export const setToken = (token: string, remember = false) => {
  localStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(TOKEN_KEY);
  (remember ? localStorage : sessionStorage).setItem(TOKEN_KEY, token);
};
export const clearToken = () => {
  localStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(TOKEN_KEY);
};

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Content-Type", "application/json");
  const token = getToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);

  const response = await fetch(`${API_BASE}${path}`, { ...init, headers });
  const data = (await response.json().catch(() => ({}))) as T & ApiError;

  if (!response.ok) {
    throw new Error(data.message || `Request failed with status ${response.status}`);
  }

  return data as T;
}

export async function login(email: string, password: string, remember = false) {
  const result = await request<{ token: string; user: ApiUser }>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  setToken(result.token, remember);
  return result.user;
}

export async function registerUser(payload: Record<string, unknown>, remember = false) {
  const result = await request<{ token: string; user: ApiUser }>("/auth/register", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  setToken(result.token, remember);
  return result;
}

export async function getCurrentUser() {
  return request<{ user: ApiUser }>("/auth/me");
}

export async function getMyVehicles() {
  return request<any[]>("/vehicles");
}

export async function createVehicle(payload: Record<string, unknown>) {
  return request<any>("/vehicles", { method: "POST", body: JSON.stringify(payload) });
}

export async function getParkingAvailability() {
  return request<any[]>("/parking/availability");
}

export async function getParkingZones() {
  return request<any[]>("/parking/zones");
}

export async function getCampusParkingLocations() {
  return request<any[]>("/campus/parking-locations");
}

export async function registerGuestVisit(payload: Record<string, unknown>) {
  return request<any>("/guest-visits", { method: "POST", body: JSON.stringify(payload) });
}

export async function reserveGuestParking(reference: string, passToken: string) {
  return request<any>(`/guest-visits/${encodeURIComponent(reference)}/reservation`, {
    method: "POST",
    body: JSON.stringify({ passToken }),
  });
}

export async function cancelGuestParking(reference: string, passToken: string) {
  return request<any>(`/guest-visits/${encodeURIComponent(reference)}/reservation/cancel`, {
    method: "POST",
    body: JSON.stringify({ passToken }),
  });
}

export async function getGuestVisit(reference: string, passToken: string) {
  return request<any>(`/guest-visits/${encodeURIComponent(reference)}`, {
    method: "POST",
    body: JSON.stringify({ passToken }),
  });
}

export async function getMyParkingSession() {
  return request<any>("/parking/sessions/my");
}

export async function startMyParkingSession(permitId: string, locationId: string) {
  return request<any>("/parking/sessions/my/check-in", {
    method: "POST",
    body: JSON.stringify({ permitId, locationId }),
  });
}

export async function endMyParkingSession() {
  return request<any>("/parking/sessions/my/check-out", { method: "POST" });
}

export async function checkInGuestVisit(reference: string, passToken: string, locationId: string) {
  return request<any>(`/security/guest-visits/${encodeURIComponent(reference)}/check-in`, {
    method: "POST",
    body: JSON.stringify({ passToken, locationId }),
  });
}

export async function checkOutGuestVisit(reference: string, passToken: string, locationId: string) {
  return request<any>(`/security/guest-visits/${encodeURIComponent(reference)}/check-out`, {
    method: "POST",
    body: JSON.stringify({ passToken, locationId }),
  });
}

export async function checkInZoneSession(reference: string, locationId: string) {
  return request<any>("/security/zone-sessions/check-in", { method: "POST", body: JSON.stringify({ reference, locationId }) });
}

export async function checkOutZoneSession(reference: string, locationId: string) {
  return request<any>("/security/zone-sessions/check-out", { method: "POST", body: JSON.stringify({ reference, locationId }) });
}

export async function getStaffGuestVisits() {
  return request<any[]>("/staff/guest-visits");
}

export async function getAdminGuestVisits() {
  return request<any[]>("/admin/guest-visits");
}

export async function createStaffGuestVisit(payload: Record<string, unknown>) {
  return request<any>("/staff/guest-visits", { method: "POST", body: JSON.stringify(payload) });
}

export async function getMyPermits() {
  return request<any[]>("/permits/my");
}

export async function getMyApplications() {
  return request<any[]>("/permit-applications/my");
}

export async function getMyPermitAppeals() {
  return request<any[]>("/permit-appeals/my");
}

export async function submitPermitAppeal(applicationId: string, reason: string) {
  return request<any>(`/permit-applications/${encodeURIComponent(applicationId)}/appeal`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

export async function getAdminPermitAppeals() {
  return request<any[]>("/admin/permit-appeals");
}

export async function decidePermitAppeal(appealId: string, decision: "APPROVED" | "REJECTED", note: string) {
  return request<any>(`/admin/permit-appeals/${encodeURIComponent(appealId)}/decision`, {
    method: "PATCH",
    body: JSON.stringify({ decision, note }),
  });
}

export async function submitPermitApplication(payload: Record<string, unknown>) {
  return request<{ applicationId: string; status: string }>("/permit-applications", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function getAdminApplications() {
  return request<any[]>("/admin/applications");
}

export async function approveApplication(applicationId: string) {
  return request<any>(`/admin/applications/${encodeURIComponent(applicationId)}/approve`, { method: "PATCH" });
}

export async function rejectApplication(applicationId: string, reason: string) {
  return request<any>(`/admin/applications/${encodeURIComponent(applicationId)}/reject`, {
    method: "PATCH",
    body: JSON.stringify({ reason }),
  });
}

export async function getVisitorReservations() {
  return request<any[]>("/visitor/reservations");
}

export async function getVisitorRegistration() {
  return request<any>("/visitor/registration");
}

export async function registerVisitor(payload: Record<string, unknown>) {
  return request<{ registrationId: string; vehicleId: string }>("/visitor/registrations", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function createVisitorReservation(payload: Record<string, unknown>) {
  return request<{ reservationId: string; referenceNumber: string; bayId: string; bayNumber: string }>("/visitor/reservations", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function cancelVisitorReservation(reservationId: string) {
  return request<any>(`/visitor/reservations/${encodeURIComponent(reservationId)}/cancel`, { method: "POST" });
}

export async function getVisitorPermit() {
  return request<any>("/visitor/permit");
}

export async function verifyPermit(reference: string, locationId?: string) {
  const query=locationId?`?locationId=${encodeURIComponent(locationId)}`:"";
  return request<any>(`/security/permit/${encodeURIComponent(reference)}${query}`);
}

export async function searchVehicle(plate: string) {
  return request<any>(`/security/search?plate=${encodeURIComponent(plate)}`);
}

export async function recordViolation(payload: Record<string, unknown>) {
  return request<any>("/security/violations", { method: "POST", body: JSON.stringify(payload) });
}

export async function addViolationEvidence(violationId: string, payload: Record<string, unknown>) {
  return request<any>(`/security/violations/${encodeURIComponent(violationId)}/evidence`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function issueFine(violationId: string, payload: Record<string, unknown>) {
  return request<any>(`/security/violations/${encodeURIComponent(violationId)}/fine`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function uploadViolationEvidence(violationId: string, file: File, description = "") {
  const form = new FormData();
  form.append("file", file);
  form.append("description", description);
  const token = getToken();
  const response = await fetch(`${API_BASE}/security/violations/${encodeURIComponent(violationId)}/evidence`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || `Request failed with status ${response.status}`);
  return data;
}

export async function getMyFines() {
  return request<any[]>("/fines/my");
}

export async function payFine(fineId: string, paymentMethod = "SANDBOX_CARD") {
  return request<any>(`/fines/${encodeURIComponent(fineId)}/pay`, {
    method: "POST",
    body: JSON.stringify({ paymentMethod }),
  });
}

export async function getNotifications() {
  return request<any[]>("/notifications");
}

export async function markNotificationRead(notificationId: string) {
  return request<any>(`/notifications/${encodeURIComponent(notificationId)}/read`, { method: "PATCH" });
}

export async function getAdminConfiguration() {
  return request<any[]>("/admin/config");
}

export async function updateAdminConfiguration(configurationId: string, settingValue: string) {
  return request<any>(`/admin/config/${encodeURIComponent(configurationId)}`, {
    method: "PATCH",
    body: JSON.stringify({ settingValue }),
  });
}

export async function getActivityLog() {
  return request<any[]>("/admin/activity");
}

export async function getMyVisitorReservations() {
  return getVisitorReservations();
}

export async function getAdminPermits() {
  return request<any[]>("/admin/permits");
}

export async function createAdminZone(payload: Record<string, unknown>) {
  return request<any>("/admin/zones", { method: "POST", body: JSON.stringify(payload) });
}

export async function updateAdminZone(zoneId: string, payload: Record<string, unknown>) {
  return request<any>(`/admin/zones/${encodeURIComponent(zoneId)}`, { method: "PATCH", body: JSON.stringify(payload) });
}

export async function enableGateTracking(zoneId: string) {
  return request<any>(`/admin/zones/${encodeURIComponent(zoneId)}/occupancy-tracking`, { method: "POST" });
}

export async function deleteAdminZone(zoneId: string) {
  return request<any>(`/admin/zones/${encodeURIComponent(zoneId)}`, { method: "DELETE" });
}

export async function getZoneBays(zoneId: string, options: { source?: string; search?: string; limit?: number; offset?: number } = {}) {
  const params=new URLSearchParams();
  Object.entries(options).forEach(([key,value])=>value!==undefined&&params.set(key,String(value)));
  return request<any>(`/parking/zones/${encodeURIComponent(zoneId)}/bays${params.size?`?${params}`:""}`);
}

export async function createAdminBay(payload: Record<string, unknown>) {
  return request<any>("/admin/bays", { method: "POST", body: JSON.stringify(payload) });
}

export async function updateAdminBay(bayId: string, payload: Record<string, unknown>) {
  return request<any>(`/admin/bays/${encodeURIComponent(bayId)}`, { method: "PATCH", body: JSON.stringify(payload) });
}

export async function deleteAdminBay(bayId: string) {
  return request<any>(`/admin/bays/${encodeURIComponent(bayId)}`, { method: "DELETE" });
}

export async function getAdminRestrictions(zoneId: string) {
  return request<any[]>(`/admin/zones/${encodeURIComponent(zoneId)}/restrictions`);
}

export async function getAdminLocationRestrictions(locationId: string) {
  return request<any[]>(`/admin/campus-locations/${encodeURIComponent(locationId)}/restrictions`);
}

export async function createAdminRestriction(payload: Record<string, unknown>) {
  return request<any>("/admin/restrictions", { method: "POST", body: JSON.stringify(payload) });
}

export async function updateAdminRestriction(restrictionId: string, payload: Record<string, unknown>) {
  return request<any>(`/admin/restrictions/${encodeURIComponent(restrictionId)}`, { method: "PATCH", body: JSON.stringify(payload) });
}

export async function deleteAdminRestriction(restrictionId: string) {
  return request<any>(`/admin/restrictions/${encodeURIComponent(restrictionId)}`, { method: "DELETE" });
}

export async function updateAdminPermitStatus(permitId: string, status: string) {
  return request<any>(`/admin/permits/${encodeURIComponent(permitId)}/status`, { method: "PATCH", body: JSON.stringify({ status }) });
}

export async function getAdminViolations() {
  return request<any[]>("/admin/violations");
}

export async function getAdminNotifications() {
  return request<any[]>("/admin/notifications");
}

export async function createAdminNotification(payload: Record<string, unknown>) {
  return request<any>("/admin/notifications", { method: "POST", body: JSON.stringify(payload) });
}

export async function getAdminUsers() {
  return request<any[]>("/admin/users");
}

export async function updateAdminUserStatus(userId: string, status: string) {
  return request<any>(`/admin/users/${encodeURIComponent(userId)}`, { method: "PATCH", body: JSON.stringify({ status }) });
}
