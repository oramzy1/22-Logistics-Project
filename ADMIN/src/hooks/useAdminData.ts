import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type {
  AddOn,
  AdminBooking,
  AdminDriver,
  AdminUser,
  AppSetting,
  InterstateRate,
  ServiceAreas,
  ChartData,
  DashboardStats,
  Paginated,
  Promo,
  RefundAction,
  TeamData,
  FleetData,
  FleetConfig,
  AdminRole,
  Permission,
} from "@/types/api";
 
// ── Dashboard ───────────────────────────────────────────────────
export const useDashboard = () =>
  useQuery({
    queryKey: ["dashboard"],
    queryFn: () => api.get<DashboardStats>("/admin/dashboard"),
    refetchInterval: 30000,
  });

export const useChartData = (period: string, rideType: string) =>
  useQuery({
    queryKey: ["charts", period, rideType],
    queryFn: () =>
      api.get<ChartData>(`/admin/charts?period=${period}&rideType=${rideType}`),
    refetchInterval: 60000,
  });

// ── Bookings ────────────────────────────────────────────────────
export const useBookings = (params: Record<string, string> = {}) => {
  const cleaned = Object.fromEntries(
    Object.entries(params).filter(([_, v]) => v !== "" && v !== undefined),
  );
  const qs = new URLSearchParams(cleaned).toString();
  return useQuery({
    queryKey: ["bookings", params],
    queryFn: () => api.get<Paginated<"bookings", AdminBooking>>(`/admin/bookings?${qs}`),
  });
};

export const useCancelBooking = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      api.patch(`/admin/bookings/${id}/cancel`, { reason }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["bookings"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
};

// ── Drivers ─────────────────────────────────────────────────────
export const useDrivers = (params: Record<string, string> = {}) => {
  const cleaned = Object.fromEntries(
    Object.entries(params).filter(([_, v]) => v !== "" && v !== undefined),
  );
  const qs = new URLSearchParams(cleaned).toString();
  return useQuery({
    queryKey: ["drivers", params],
    queryFn: () => api.get<Paginated<"drivers", AdminDriver>>(`/admin/drivers?${qs}`),
  });
};

export const useVerifyLicense = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: {
      driverProfileId: string;
      status: "APPROVED" | "REJECTED";
      rejectionReason?: string;
    }) => api.post("/admin/drivers/verify-license", body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["drivers"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] }); // pendingLicenses count changes
    },
  });
};

export const useAssignDriver = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { bookingId: string; driverProfileId: string }) =>
      api.post("/admin/drivers/assign", body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["bookings"] });
      qc.invalidateQueries({ queryKey: ["drivers"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
};

export const useAvailableDrivers = () =>
  useQuery({
    queryKey: ["available-drivers"],
    queryFn: () => api.get<AdminDriver[]>("/admin/drivers/available"),
  });

// ── Users ────────────────────────────────────────────────────────
export const useUsers = (params: Record<string, string> = {}) => {
  const cleaned = Object.fromEntries(
    Object.entries(params).filter(([_, v]) => v !== "" && v !== undefined),
  );
  const qs = new URLSearchParams(cleaned).toString();
  return useQuery({
    queryKey: ["users", params],
    queryFn: () => api.get<Paginated<"users", AdminUser>>(`/admin/users?${qs}`),
  });
};

export const useSetUserStatus = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      api.patch(`/admin/users/${id}/status`, { isActive }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["users"] });
      qc.invalidateQueries({ queryKey: ["drivers"] }); // driver deactivation affects drivers page too
    },
  });
};

export const useUpdateUserRole = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, role }: { id: string; role: string }) =>
      api.patch(`/admin/users/${id}/role`, { role }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["users"] }),
  });
};

export const useDeleteUser = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/admin/users/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["users"] });
      qc.invalidateQueries({ queryKey: ["drivers"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
};

// ── Settings ─────────────────────────────────────────────────────
export const useSettings = () =>
  useQuery({
    queryKey: ["settings"],
    queryFn: () => api.get<AppSetting[]>("/admin/settings"),
  });

export const useUpdateSettings = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (settings: { key: string; value: string }[]) =>
      api.patch("/admin/settings", { settings }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["settings"] }),
  });
};

// ── Promos ────────────────────────────────────────────────────────
export const usePromos = () =>
  useQuery({
    queryKey: ["promos"],
    queryFn: () => api.get<Promo[]>("/admin/promos"),
  });
 

export const useTogglePromo = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.patch(`/admin/promos/${id}/toggle`, {}),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["promos"] }),
  });
};

export const useAddOns = () =>
  useQuery({ queryKey: ["admin-addons"], queryFn: () => api.get<AddOn[]>("/admin/addons") });

const useAddOnMutation = <T,>(fn: (v: T) => Promise<unknown>) => {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: ["admin-addons"] }) });
};
export const useCreateAddOn = () => useAddOnMutation((b: { label: string; price: number }) => api.post("/admin/addons", b));
export const useUpdateAddOn = () =>
  useAddOnMutation(({ id, ...b }: { id: string; label?: string; price?: number; isActive?: boolean }) => api.patch(`/admin/addons/${id}`, b));
export const useDeleteAddOn = () => useAddOnMutation((id: string) => api.delete(`/admin/addons/${id}`));

export const useInterstateRates = () =>
  useQuery({ queryKey: ["admin-interstate-rates"], queryFn: () => api.get<InterstateRate[]>("/admin/interstate-rates") });

const useInterstateMutation = <T,>(fn: (v: T) => Promise<unknown>) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["admin-interstate-rates"] });
      qc.invalidateQueries({ queryKey: ["admin-service-areas"] });
    },
  });
};
export const useSaveInterstateRate = () =>
  useInterstateMutation((b: InterstateRate) => api.put("/admin/interstate-rates", b));
export const useDeleteInterstateRate = () =>
  useInterstateMutation((state: string) => api.delete(`/admin/interstate-rates/${encodeURIComponent(state)}`));

// Timestamp query: the admin always gets a fresh list, whatever any browser/CDN cached.
export const useServiceAreas = () =>
  useQuery({
    queryKey: ["admin-service-areas"],
    queryFn: () => api.get<ServiceAreas>(`/admin/public/service-areas?t=${Date.now()}`),
  });

type AreaChange = { state: string; lga?: string; blocked: boolean; reason?: string };

/** Applies a block / unblock to the cached list (shown instantly, before the server answers). */
const applyAreaChange = (data: ServiceAreas, b: AreaChange): ServiceAreas => {
  const reason = b.blocked ? b.reason?.trim() || "We don't currently operate in this area." : null;
  return {
    states: data.states.map((st) =>
      st.name !== b.state
        ? st
        : b.lga
          ? { ...st, lgas: st.lgas.map((l) => (l.name === b.lga ? { ...l, blockedReason: reason } : l)) }
          : { ...st, blockedReason: reason },
    ),
  };
};

export const useSetServiceArea = () => {
  const qc = useQueryClient();
  const key = ["admin-service-areas"];
  return useMutation({
    mutationFn: (b: AreaChange) => api.put("/admin/service-areas", b),
    onMutate: async (b) => {
      await qc.cancelQueries({ queryKey: key });
      const previous = qc.getQueryData<ServiceAreas>(key);
      if (previous) qc.setQueryData(key, applyAreaChange(previous, b));
      return { previous };
    },
    onError: (_e, _b, ctx) => {
      if (ctx?.previous) qc.setQueryData(key, ctx.previous);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
  });
};

export const useBookingStats = () =>
  useQuery({
    queryKey: ["booking-stats"],
    queryFn: () => api.get<DashboardStats>("/admin/dashboard"),
  });

export function useCreatePromo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: {
      code: string;
      description?: string;
      discountType: "PERCENTAGE" | "FIXED";
      discountValue: number;
      minBookingAmount?: number;
      maxDiscount?: number;
      usageLimit?: number;
      expiresAt?: string;
      targetType: "ALL" | "INDIVIDUAL" | "BUSINESS" | "USER_SPECIFIC";
      targetUserIds?: string[];
    }) => api.post("/admin/promos", body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["promos"] }),
  });
}

/** Fields left out keep their saved value; null clears an optional one. */
export function useUpdatePromo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: {
      id: string;
      description: string | null;
      discountType: "PERCENTAGE" | "FIXED";
      discountValue: number;
      minBookingAmount: number | null;
      maxDiscount: number | null;
      usageLimit: number | null;
      expiresAt?: string | null;
      targetType: "ALL" | "INDIVIDUAL" | "BUSINESS" | "USER_SPECIFIC";
      targetUserIds?: string[];
    }) => api.patch(`/admin/promos/${id}`, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["promos"] }),
  });
}

export const useDeletePromo = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/admin/promos/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["promos"] }),
  });
};

export function useAssignPromo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: {
      userIds: string[];
      // Either promoId (existing) OR code+discountValue+discountType (new)
      promoId?: string;
      code?: string;
      description?: string;
      discountValue?: number;
      discountType?: "PERCENTAGE" | "FIXED";
      expiresInDays?: number;
      sendPush?: boolean;
      sendEmail?: boolean;
    }) => api.post("/admin/promos/assign", body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["promos"] }),
  });
}

// useSettings and useUpdateSettings already exist - no changes needed.
// useUsers already exists - no changes needed.

// Optional: dedicated milestone tracker query that enriches users with booking counts.
// Your existing useUsers already returns _count.bookingsAsCustomer so this is just an alias.
export function useUserMilestones(params?: Record<string, string>) {
  const cleaned = Object.fromEntries(
    Object.entries({ limit: "50", ...params }).filter(([_, v]) => v !== ""),
  );
  const qs = new URLSearchParams(cleaned).toString();
  return useQuery({
    queryKey: ["user-milestones", params],
    queryFn: () =>
      api.get<Paginated<"users", AdminUser>>(`/admin/users?${qs}`),
    staleTime: 30_000,
  });
}

//   export const useBookingStats = useDashboard;

// ── Refunds ─────────────────────────────────────────────────────
export const useResolveRefund = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, action, note }: { id: string; action: RefundAction; note?: string }) =>
      api.post<{ message: string; paystackStatus?: string }>(`/admin/bookings/${id}/refund`, { action, note }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["bookings"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
  });
};

// ── Admin team ──────────────────────────────────────────────────
export type AccessInput = { adminRole: AdminRole; permissions: Permission[]; require2fa: boolean };

export const useTeam = () =>
  useQuery({ queryKey: ["team"], queryFn: () => api.get<TeamData>("/admin/team") });

const useTeamMutation = <V, R = unknown>(fn: (v: V) => Promise<R>) => {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: ["team"] }) });
};

export const useInviteAdmin = () =>
  useTeamMutation((b: AccessInput & { email: string; name: string }) =>
    api.post<{ message: string; code: string; expiresAt: string }>("/admin/team/invites", b));
export const useResendInvite = () =>
  useTeamMutation((id: string) => api.post<{ message: string; code: string }>(`/admin/team/invites/${id}/resend`, {}));
export const useRevokeInvite = () => useTeamMutation((id: string) => api.delete(`/admin/team/invites/${id}`));
export const useUpdateAdminAccess = () =>
  useTeamMutation(({ userId, ...b }: AccessInput & { userId: string }) => api.patch(`/admin/team/${userId}`, b));
export const useSetAdminActive = () =>
  useTeamMutation(({ userId, isActive }: { userId: string; isActive: boolean }) =>
    api.patch(`/admin/team/${userId}/status`, { isActive }));
export const useResetAdmin2fa = () =>
  useTeamMutation((userId: string) => api.post<{ message: string }>(`/admin/team/${userId}/reset-2fa`, {}));

// ── Fleet ───────────────────────────────────────────────────────
export const useFleet = (enabled = true) =>
  useQuery({ queryKey: ["fleet"], queryFn: () => api.get<FleetData>("/admin/fleet"), refetchInterval: 60000, enabled });

const useFleetMutation = <V, R = { message: string }>(fn: (v: V) => Promise<R>) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["fleet"] });
      qc.invalidateQueries({ queryKey: ["bookings"] });
    },
  });
};

export type CarInput = { brand: string; model: string; type: string; color: string; year?: number | null; seats?: number | null };
export const useSaveFleetConfig = () =>
  useFleetMutation((b: Partial<FleetConfig>) => api.put<{ message: string; config: FleetConfig }>("/admin/fleet/config", b));
export const useAddVehicles = () =>
  useFleetMutation((b: CarInput & { quantity: number; plateNumbers?: string[] }) => api.post<{ message: string }>("/admin/fleet/vehicles", b));
export const useUpdateVehicle = () =>
  useFleetMutation(({ id, ...b }: Partial<CarInput> & { id: string; plateNumber?: string | null; status?: string; notes?: string | null }) =>
    api.patch<{ message: string }>(`/admin/fleet/vehicles/${id}`, b));
export const useUpdateVehicleGroup = () =>
  useFleetMutation((b: { from: CarInput; changes: Partial<CarInput> }) => api.patch<{ message: string }>("/admin/fleet/groups", b));
export const useDeleteVehicle = () => useFleetMutation((id: string) => api.delete<{ message: string }>(`/admin/fleet/vehicles/${id}`));
export const useSetVehicleDrivers = () =>
  useFleetMutation(({ id, driverIds }: { id: string; driverIds: string[] }) => api.put<{ message: string }>(`/admin/fleet/vehicles/${id}/drivers`, { driverIds }));
export const useMoveBookingVehicle = () =>
  useFleetMutation(({ bookingId, vehicleId }: { bookingId: string; vehicleId: string }) =>
    api.patch<{ message: string }>(`/admin/bookings/${bookingId}/vehicle`, { vehicleId }));
export const useReleaseDriver = () =>
  useFleetMutation((bookingId: string) => api.post<{ message: string }>(`/admin/bookings/${bookingId}/release-driver`, {}));
