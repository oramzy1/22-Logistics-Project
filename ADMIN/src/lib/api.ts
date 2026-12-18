const BASE =
  import.meta.env.VITE_API_URL ?? "https://two2-logistics.onrender.com/api";

export const TOKEN_KEY = "admin_token";

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(t: string) {
  localStorage.setItem(TOKEN_KEY, t);
}

export function clearToken() {
  localStorage.removeItem(TOKEN_KEY);
}

// async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
//   const token = getToken();
//   const res = await fetch(`${BASE}${path}`, {
//     ...init,
//     headers: {
//       'Content-Type': 'application/json',
//       ...(token ? { Authorization: `Bearer ${token}` } : {}),
//       ...init.headers,
//     },
//   });
//   if (res.status === 401) {
//     clearToken();
//     window.location.href = '/login';
//   }
//   const data = await res.json();
//   if (!res.ok) throw new Error(data.message ?? 'Request failed');
//   return data;
// }

/** A failed request. `data` is the server's whole answer, e.g. data.code. */
export class ApiError extends Error {
  constructor(message: string, public status: number, public data: Record<string, unknown>) {
    super(message);
  }
}

async function request<T>(
  path: string,
  init: RequestInit = {},
  params?: Record<string, string>,
): Promise<T> {
  const token = getToken();
  const deviceToken = localStorage.getItem("admin_device_token");
  const url = params
    ? `${BASE}${path}?${new URLSearchParams(params).toString()}`
    : `${BASE}${path}`;
  const res = await fetch(url, {
    ...init,
    headers: {
      // For uploads the browser sets its own content type.
      ...(init.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(deviceToken && path === "/security" ? { "x-device-token": deviceToken } : {}),
      ...init.headers,
    },
  });
  // Signed out elsewhere or expired. Without a token this is just a failed sign-in.
  if (res.status === 401 && token) {
    clearToken();
    window.location.href = "/login";
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.message ?? "Request failed", res.status, data);
  return data;
}

export const api = {
  get: <T>(path: string, params?: Record<string, string>) =>
    request<T>(path, {}, params),
  post: <T>(path: string, body: unknown) =>
    request<T>(path, { method: "POST", body: JSON.stringify(body) }),
  patch: <T>(path: string, body: unknown) =>
    request<T>(path, { method: "PATCH", body: JSON.stringify(body) }),
  upload: <T>(path: string, form: FormData) =>
    request<T>(path, { method: "POST", body: form }),
  put: <T>(path: string, body: unknown) =>
    request<T>(path, { method: "PUT", body: JSON.stringify(body) }),
  delete: <T>(path: string) => request<T>(path, { method: "DELETE" }),
};
