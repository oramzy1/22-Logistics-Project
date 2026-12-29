import apiClient from "./api";

export const APP_TYPE = "driver-app" as const;

export type TwoFactorMethod = "email" | "totp";
export type DeviceInfo = { trustToken?: string | string[]; name: string; platform: string };
export type SecuritySettings = {
  email: boolean;
  totp: boolean;
  verifyEveryDays: number;
  verifyEveryOptions: number[];
  recoveryCodesLeft: number;
  /** "Stay signed in" (days; 0 = every time the app opens). */
  sessionDays: number;
  sessionOptions: number[];
  devices: { id: string; name: string; platform: string; biometric: boolean; lastUsedAt: string; current: boolean }[];
};

const post = async (path: string, body: object = {}) => (await apiClient.post(path, body)).data;

export const SecurityService = {
  // Signing in
  sendSignInCode: (challengeToken: string) => post("/auth/2fa/send-code", { challengeToken }),
  verifySignIn: (challengeToken: string, code: string, device: DeviceInfo) =>
    post("/auth/2fa/verify", { challengeToken, code, device, appType: APP_TYPE }),
  biometricSignIn: (biometricToken: string, trustToken?: string) =>
    post("/auth/biometric", { biometricToken, trustToken, appType: APP_TYPE }),

  // Settings
  get: async (trustToken?: string): Promise<SecuritySettings> =>
    (await apiClient.get("/security", { headers: trustToken ? { "x-device-token": trustToken } : {} })).data,
  sendCode: () => post("/security/code"),
  enableEmail: (code: string, device: DeviceInfo): Promise<{ trustToken: string }> =>
    post("/security/email/enable", { code, device }),
  startTotp: (code: string): Promise<{ secret: string; otpauthUrl: string; qr: string }> =>
    post("/security/totp/start", { code }),
  confirmTotp: (code: string, device: DeviceInfo): Promise<{ trustToken: string; recoveryCodes: string[] }> =>
    post("/security/totp/confirm", { code, device }),
  disable: (method: TwoFactorMethod, code: string) => post("/security/disable", { method, code }),
  newRecoveryCodes: (code: string): Promise<{ recoveryCodes: string[] }> => post("/security/recovery-codes", { code }),
  setVerifyEvery: async (days: number) => (await apiClient.patch("/security/verify-every", { days })).data,
  setSessionLength: async (days: number): Promise<{ sessionDays: number; token: string }> =>
    (await apiClient.patch("/security/session", { days })).data,
  enableBiometric: (device: DeviceInfo, code?: string): Promise<{ trustToken: string; biometricToken: string }> =>
    post("/security/biometric/enable", { device, code }),
  disableBiometric: (trustToken?: string) => post("/security/biometric/disable", { trustToken }),
  removeDevice: async (id: string) => (await apiClient.delete(`/security/devices/${id}`)).data,
};
