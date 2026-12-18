import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminWalkthrough } from "@/components/AdminWalkthrough";
import { AuthProvider } from "@/lib/auth";
import Login from "@/pages/Login";

type Reply = { status?: number; body: unknown };
let replies: Record<string, (body: Record<string, unknown>) => Reply>;
let calls: { key: string; body: Record<string, unknown> }[];

const b64 = (o: object) => btoa(JSON.stringify(o));
const now = Math.floor(Date.now() / 1000);
const token = `x.${b64({ id: "a1", role: "ADMIN", iat: now, exp: now + 3600 })}.x`;
const admin = { id: "a1", name: "Ada Okafor", email: "ada@mail.com", role: "ADMIN" };
const called = (key: string) => calls.filter((c) => c.key === key);

beforeEach(() => {
  localStorage.clear();
  calls = [];
  replies = { "GET /users/me": () => ({ body: admin }) };
  window.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  document.elementFromPoint ??= () => null;
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const key = `${init.method ?? "GET"} ${String(url).split("/api")[1]}`;
    const body = typeof init.body === "string" ? JSON.parse(init.body) : {};
    calls.push({ key, body });
    const r = replies[key]?.(body) ?? { status: 404, body: { message: `no reply for ${key}` } };
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200 });
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("dashboard tour", () => {
  const title = "Welcome to 22-Logistics";
  const open = async () => {
    localStorage.setItem("admin_token", token);
    const view = render(<AuthProvider><AdminWalkthrough /></AuthProvider>);
    await act(() => new Promise((r) => setTimeout(r, 1000)));
    return view;
  };

  it("opens for a new admin, then never again by itself, even on another browser", async () => {
    let seen = false;
    replies["GET /admin/tour"] = () => ({ body: { seen } });
    replies["POST /admin/tour"] = () => { seen = true; return { body: { seen } }; };

    const first = await open();
    expect(screen.getByText(title)).toBeInTheDocument();
    first.unmount(); // closed halfway, without finishing

    const again = await open();
    expect(screen.queryByText(title)).toBeNull();
    again.unmount();

    localStorage.clear(); // another browser
    await open();
    expect(screen.queryByText(title)).toBeNull();
  });

  it("stays closed for admins who finished it before this change, and tells the server", async () => {
    localStorage.setItem("22logistics_walkthrough_done", "true");
    replies["POST /admin/tour"] = () => ({ body: { seen: true } });
    await open();
    expect(screen.queryByText(title)).toBeNull();
    expect(called("POST /admin/tour")).toHaveLength(1);
  });

  it("stays closed when the server can't be reached", async () => {
    await open();
    expect(screen.queryByText(title)).toBeNull();
  });
});

describe("sign in", () => {
  const show = () =>
    render(
      <MemoryRouter initialEntries={["/login"]}>
        <AuthProvider>
          <Routes><Route path="/login" element={<Login />} /><Route path="/" element={<p>Dashboard home</p>} /></Routes>
        </AuthProvider>
      </MemoryRouter>,
    );
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

  it("asks for the second step, then remembers this browser", async () => {
    replies["POST /admin/auth/login"] = () => ({
      status: 403,
      body: { code: "TWO_FACTOR_REQUIRED", message: "x", challengeToken: "c1", methods: ["totp"], email: "ad•••@mail.com", verifyEveryDays: 30 },
    });
    replies["POST /auth/2fa/verify"] = (b) =>
      b.code === "123456" ? { body: { token, trustToken: "trusted", user: admin } } : { status: 400, body: { message: "That code is incorrect or has expired." } };
    show();
    type("Email", "ada@mail.com");
    type("Password", "Secret@123");
    click("Sign in");

    await screen.findByText("Two-step verification");
    expect(localStorage.getItem("admin_token")).toBeNull();
    type("6-digit code", "000000");
    await screen.findByText("That code is incorrect or has expired.");
    type("6-digit code", "123456");
    await screen.findByText("Dashboard home");
    expect(called("POST /auth/2fa/verify").at(-1)?.body).toMatchObject({ challengeToken: "c1", appType: "admin-dashboard" });
    expect(localStorage.getItem("admin_device_token")).toBe("trusted");
  });

  it("resets a forgotten password, and checks the new one first", async () => {
    replies["POST /auth/forgot-password"] = () => ({ body: {} });
    replies["POST /auth/reset-password"] = () => ({ body: {} });
    show();
    click("Forgot password?");
    type("Email", "ada@mail.com");
    click("Send code");
    await screen.findByText("Set a new password");

    type("6-digit code", "654321");
    type("New password", "weak");
    type("Confirm new password", "weak");
    click("Change password");
    await waitFor(() => expect(screen.getByRole("button", { name: "Change password" })).toBeEnabled());
    expect(called("POST /auth/reset-password")).toHaveLength(0);

    type("New password", "Better@Pass1");
    type("Confirm new password", "Better@Pass1");
    click("Change password");
    await screen.findByText("Admin sign in");
    expect(called("POST /auth/reset-password")[0].body).toEqual({ email: "ada@mail.com", code: "654321", newPassword: "Better@Pass1" });
  });
});
