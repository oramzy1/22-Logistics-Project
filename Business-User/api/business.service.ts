// Business-User/api/business.service.ts
import apiClient from "./api";

export type MemberRole = "ADMIN" | "MANAGER" | "STAFF";
export type BusinessRole = "OWNER" | MemberRole;
export type MemberStatus = "INVITED" | "ACTIVE" | "SUSPENDED" | "REMOVED";

export type BusinessContext = {
  userId: string;
  businessId: string;
  companyName: string;
  logoUrl: string | null;
  role: BusinessRole;
  memberId: string | null;
  department: string | null;
  monthlyLimit: number | null;
  permissions: { manageTeam: boolean; viewCompany: boolean; viewDepartment: boolean };
};

export type Invitation = {
  id: string;
  role: MemberRole;
  department: string | null;
  inviteExpiresAt: string;
  business: { companyName: string; logoUrl: string | null };
  invitedBy: { name: string };
};

export type Member = {
  id: string;
  email: string;
  name: string;
  role: MemberRole;
  department: string | null;
  monthlyLimit: number | null;
  status: MemberStatus;
  inviteExpiresAt: string | null;
  joinedAt: string | null;
  createdAt: string;
  user: { id: string; phone: string | null; avatarUrl: string | null } | null;
};

export type CompanySchedule = {
  id: string;
  trackingId: string | null;
  status: string;
  paymentStatus: string;
  packageType: string | null;
  airportService: string | null;
  multiDayTripType: string | null;
  duration: string | null;
  pickupAddress: string;
  dropoffAddress: string;
  scheduledAt: string;
  acceptedByDriverAt: string | null;
  arrivedAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  expectedDropoffAt: string | null;
  totalAmount: number;
  discountAmount: number | null;
  fuelAddOnAmount: number | null;
  fuelLitres: number | null;
  addOns: string[];
  department: string | null;
  createdAt: string;
  paymentRef: string | null;
  customer: { id: string; name: string; email: string };
  member: { id: string; name: string; role: MemberRole } | null;
  driver: {
    name: string;
    phone: string | null;
    driverProfile: { vehicleType: string | null; plateNumber: string | null; vehicleColor: string | null } | null;
  } | null;
  stops?: { stopOrder: number; address: string; arrivedAt: string }[];
  extensions?: { hours: number; amount: number; createdAt: string }[];
  upgrade?: { airportService: string; upgradeAmount: number; paymentStatus: string } | null;
};

export type UsageSummary = { trips: number; completed: number; spend: number; fuelSpend: number; fuelLitres: number };
export type Usage = {
  month: string;
  totals: UsageSummary;
  departments: (UsageSummary & { department: string })[];
  staff: (UsageSummary & {
    memberId: string; name: string; department: string | null; monthlyLimit: number | null; remaining: number | null;
  })[];
};

export type Company = {
  companyName: string;
  companyEmail: string;
  companyAddress: string;
  companyPhone: string;
  cacNumber: string | null;
  logoUrl: string | null;
};

export type InvitePayload = {
  name: string;
  email: string;
  role: MemberRole;
  department?: string;
  monthlyLimit?: number | null;
};

export const BusinessService = {
  /** business: the company you schedule for; ownsBusiness: you have your own company details on file. */
  me: async () => (await apiClient.get<{ business: BusinessContext | null; ownsBusiness: boolean }>("/business/me")).data,
  invitations: async () => (await apiClient.get<Invitation[]>("/business/invitations")).data,
  acceptInvitation: async (id: string) =>
    (await apiClient.post<{ message: string }>(`/business/invitations/${id}/accept`)).data,
  declineInvitation: async (id: string) =>
    (await apiClient.post<{ message: string }>(`/business/invitations/${id}/decline`)).data,
  join: async (code: string) => (await apiClient.post<{ message: string }>("/business/join", { code })).data,
  leave: async () => (await apiClient.post<{ message: string }>("/business/leave")).data,

  members: async () =>
    (await apiClient.get<{ members: Member[]; departments: string[] }>("/business/members")).data,
  invite: async (p: InvitePayload) =>
    (await apiClient.post<{ message: string; member: Member }>("/business/members", p)).data,
  updateMember: async (id: string, p: Partial<Pick<Member, "role" | "department" | "monthlyLimit">> & { status?: "ACTIVE" | "SUSPENDED" }) =>
    (await apiClient.patch<{ message: string; member: Member }>(`/business/members/${id}`, p)).data,
  removeMember: async (id: string) => (await apiClient.delete<{ message: string }>(`/business/members/${id}`)).data,
  resendInvite: async (id: string) => (await apiClient.post<{ message: string }>(`/business/members/${id}/resend`)).data,

  schedules: async (params: { month: string; status?: string; page?: number }) =>
    (await apiClient.get<{ schedules: CompanySchedule[]; total: number; page: number; pageSize: number }>(
      "/business/schedules", { params },
    )).data,
  schedule: async (id: string) => (await apiClient.get<CompanySchedule>(`/business/schedules/${id}`)).data,
  reports: async (month: string) =>
    (await apiClient.get<{ month: string; companyName: string; rows: CompanySchedule[] }>("/business/reports", { params: { month } })).data,
  usage: async (month: string) => (await apiClient.get<Usage>("/business/usage", { params: { month } })).data,
  invoices: async (month: string) =>
    (await apiClient.get<{ month: string; company: Company; invoices: CompanySchedule[]; scope: "company" | "department" | "own" }>(
      "/business/invoices", { params: { month } },
    )).data,
};
