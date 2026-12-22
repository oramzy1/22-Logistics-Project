// Admin team: who can use the dashboard, what each can open, and invitations.
// Backend: controllers/adminTeam.controller.ts.
import { useState } from "react";
import { Copy, Loader2, MoreHorizontal, ShieldCheck, ShieldAlert, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import {
  AccessInput, useInviteAdmin, useResendInvite, useResetAdmin2fa, useRevokeInvite, useSetAdminActive, useTeam, useUpdateAdminAccess,
} from "@/hooks/useAdminData";
import { initialsOf } from "@/lib/auth";
import { PERMISSION_LABELS, ROLE_LABELS } from "@/lib/nav";
import type { AdminRole, Permission, TeamAdmin } from "@/types/api";

const inputCls = "w-full h-9 px-3 rounded-md border border-border bg-background text-sm";
const ROLE_ORDER: AdminRole[] = ["SUPER_ADMIN", "OPERATIONS", "FINANCE", "SUPPORT", "CUSTOM"];
const fail = (e: Error) => toast.error(e?.message || "Something went wrong");
const copy = (text: string) => navigator.clipboard.writeText(text).then(() => toast.success("Copied"), () => toast.error("Could not copy"));

/** Role picker, area checkboxes (custom role) and the two-step rule. */
function AccessFields({ value, onChange, roles, permissions }: {
  value: AccessInput;
  onChange: (v: AccessInput) => void;
  roles: Record<AdminRole, Permission[]>;
  permissions: Permission[];
}) {
  const shown = value.adminRole === "CUSTOM" ? value.permissions : roles[value.adminRole];
  const toggle = (p: Permission, on: boolean) =>
    onChange({ ...value, permissions: on ? [...value.permissions, p] : value.permissions.filter((x) => x !== p) });

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <p className="text-sm font-medium">Role</p>
        {ROLE_ORDER.map((r) => (
          <label key={r} className="flex gap-3 rounded-lg border border-border p-3 cursor-pointer has-[:checked]:border-accent">
            <input
              type="radio"
              name="admin-role"
              className="mt-1"
              checked={value.adminRole === r}
              onChange={() => onChange({ ...value, adminRole: r, permissions: r === "CUSTOM" ? [...roles[value.adminRole]] : [] })}
            />
            <span>
              <span className="block text-sm font-medium">{ROLE_LABELS[r].label}</span>
              <span className="block text-xs text-muted-foreground mt-0.5">{ROLE_LABELS[r].desc}</span>
            </span>
          </label>
        ))}
      </div>

      <div>
        <p className="text-sm font-medium mb-2">{value.adminRole === "CUSTOM" ? "Areas they can open" : "This role can open"}</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {permissions.map((p) => (
            <label key={p} className="flex items-start gap-2 text-sm">
              <Checkbox
                className="mt-0.5"
                checked={shown.includes(p)}
                disabled={value.adminRole !== "CUSTOM"}
                onCheckedChange={(v) => toggle(p, v === true)}
              />
              <span>
                {PERMISSION_LABELS[p].label}
                <span className="block text-xs text-muted-foreground">{PERMISSION_LABELS[p].desc}</span>
              </span>
            </label>
          ))}
        </div>
      </div>

      <div className="flex items-start justify-between gap-3 rounded-lg border border-border p-3">
        <div>
          <p className="text-sm font-medium">Require two-step verification</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            They must set up an authenticator app or email codes before they can use the dashboard, and can't turn it off.
          </p>
        </div>
        <Switch checked={value.require2fa} onCheckedChange={(v) => onChange({ ...value, require2fa: v })} />
      </div>
    </div>
  );
}

function InviteDialog({ open, onClose, roles, permissions }: {
  open: boolean; onClose: () => void; roles: Record<AdminRole, Permission[]>; permissions: Permission[];
}) {
  const invite = useInviteAdmin();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [access, setAccess] = useState<AccessInput>({ adminRole: "OPERATIONS", permissions: [], require2fa: true });
  const [sent, setSent] = useState<{ code: string; email: string } | null>(null);

  const close = () => {
    onClose();
    setTimeout(() => {
      setSent(null);
      setEmail("");
      setName("");
      setAccess({ adminRole: "OPERATIONS", permissions: [], require2fa: true });
    }, 200);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    invite.mutate({ email: email.trim(), name: name.trim(), ...access }, {
      onSuccess: (r) => setSent({ code: r.code, email: email.trim() }),
      onError: fail,
    });
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && close()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        {sent ? (
          <>
            <DialogHeader>
              <DialogTitle>Invitation sent</DialogTitle>
              <DialogDescription>
                We emailed {sent.email} their code. If it doesn't arrive, share this code with them directly (by phone or in person). It works once and expires in 7 days.
              </DialogDescription>
            </DialogHeader>
            <button type="button" onClick={() => copy(sent.code)} className="flex items-center justify-center gap-2 text-2xl font-mono font-bold tracking-widest hover:underline">
              {sent.code} <Copy className="h-4 w-4" />
            </button>
            <p className="text-xs text-muted-foreground">
              They open the dashboard sign-in page, choose <strong>I have an invitation</strong>, and enter their email and this code.
            </p>
            <DialogFooter><Button onClick={close}>Done</Button></DialogFooter>
          </>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <DialogHeader>
              <DialogTitle>Invite an admin</DialogTitle>
              <DialogDescription>Use an email that isn't already a customer or driver account.</DialogDescription>
            </DialogHeader>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium">Name</span>
              <input className={inputCls} required value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium">Email</span>
              <input className={inputCls} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <AccessFields value={access} onChange={setAccess} roles={roles} permissions={permissions} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={close}>Cancel</Button>
              <Button type="submit" disabled={invite.isPending}>
                {invite.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Send invitation
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function EditDialog({ admin, onClose, roles, permissions }: {
  admin: TeamAdmin | null; onClose: () => void; roles: Record<AdminRole, Permission[]>; permissions: Permission[];
}) {
  const update = useUpdateAdminAccess();
  const [access, setAccess] = useState<AccessInput | null>(null);
  const value = access ?? (admin ? { adminRole: admin.adminRole, permissions: admin.adminRole === "CUSTOM" ? admin.permissions : [], require2fa: admin.require2fa } : null);
  const close = () => {
    setAccess(null);
    onClose();
  };
  return (
    <Dialog open={!!admin} onOpenChange={(v) => !v && close()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Change {admin?.name}'s access</DialogTitle>
          <DialogDescription>Changes apply within a few seconds, without them signing out.</DialogDescription>
        </DialogHeader>
        {value && <AccessFields value={value} onChange={setAccess} roles={roles} permissions={permissions} />}
        <DialogFooter>
          <Button variant="outline" onClick={close}>Cancel</Button>
          <Button
            disabled={update.isPending || !value}
            onClick={() => admin && value && update.mutate({ userId: admin.id, ...value }, {
              onSuccess: () => {
                toast.success("Access updated");
                close();
              },
              onError: fail,
            })}
          >
            {update.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const TwoStepBadge = ({ a }: { a: TeamAdmin }) =>
  a.twoFactor.length ? (
    <span className="inline-flex items-center gap-1 text-xs text-success"><ShieldCheck className="h-3.5 w-3.5" />{a.twoFactor.includes("totp") ? "Authenticator" : "Email codes"}</span>
  ) : a.require2fa ? (
    <span className="inline-flex items-center gap-1 text-xs text-warning"><ShieldAlert className="h-3.5 w-3.5" />Set up at next sign-in</span>
  ) : (
    <span className="text-xs text-muted-foreground">Off</span>
  );

const AdminTeam = () => {
  const { data, isLoading } = useTeam();
  const [inviting, setInviting] = useState(false);
  const [editing, setEditing] = useState<TeamAdmin | null>(null);
  const setActive = useSetAdminActive();
  const reset2fa = useResetAdmin2fa();
  const resend = useResendInvite();
  const revoke = useRevokeInvite();

  if (isLoading || !data) return <Loader2 className="h-6 w-6 animate-spin text-muted-foreground mx-auto mt-24" />;
  const { admins, invites, roles, permissions } = data;

  return (
    <div>
      <PageHeader
        title="Admin Team"
        subtitle="Who can use this dashboard and what each person can open"
        actions={<Button className="gap-2" onClick={() => setInviting(true)}><UserPlus className="h-4 w-4" />Invite admin</Button>}
      />

      <div className="bg-surface rounded-xl border border-border p-5 mb-4">
        <h3 className="font-semibold mb-3">Admins ({admins.length})</h3>
        <div className="overflow-x-auto -mx-5 px-5">
          <table className="w-full text-sm min-w-[760px]">
            <thead>
              <tr className="text-left text-xs text-muted-foreground border-b border-border">
                <th className="py-2 font-medium">Name</th>
                <th className="py-2 font-medium">Role</th>
                <th className="py-2 font-medium">Can open</th>
                <th className="py-2 font-medium">Two-step</th>
                <th className="py-2 font-medium">Status</th>
                <th className="py-2" />
              </tr>
            </thead>
            <tbody>
              {admins.map((a) => (
                <tr key={a.id} className="border-b border-border/60 last:border-0 align-top">
                  <td className="py-3">
                    <div className="flex items-center gap-2">
                      <Avatar className="h-8 w-8">
                        <AvatarImage src={a.avatarUrl ?? undefined} />
                        <AvatarFallback>{initialsOf(a.name)}</AvatarFallback>
                      </Avatar>
                      <div>
                        <div className="font-medium">{a.name}{a.isYou && <span className="ml-1 text-xs text-muted-foreground">(you)</span>}</div>
                        <div className="text-xs text-muted-foreground">{a.email}</div>
                      </div>
                    </div>
                  </td>
                  <td className="py-3">{ROLE_LABELS[a.adminRole].label}</td>
                  <td className="py-3 text-xs text-muted-foreground max-w-[260px]">
                    {a.permissions.length === permissions.length ? "Everything" : a.permissions.map((p) => PERMISSION_LABELS[p].label).join(", ")}
                  </td>
                  <td className="py-3"><TwoStepBadge a={a} /></td>
                  <td className="py-3">
                    <span className={a.isActive ? "text-xs text-success" : "text-xs text-destructive"}>{a.isActive ? "Active" : "No access"}</span>
                  </td>
                  <td className="py-3 text-right">
                    {!a.isYou && (
                      <DropdownMenu>
                        <DropdownMenuTrigger className="p-1 rounded hover:bg-muted" aria-label={`Actions for ${a.name}`}>
                          <MoreHorizontal className="h-4 w-4" />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => setEditing(a)}>Change role and access</DropdownMenuItem>
                          {a.twoFactor.length > 0 && (
                            <DropdownMenuItem
                              onClick={() => confirm(`Reset ${a.name}'s two-step verification? Use this if they lost their phone. They'll set it up again at their next sign-in.`) &&
                                reset2fa.mutate(a.id, { onSuccess: (r) => toast.success(r.message), onError: fail })}
                            >
                              Reset two-step verification
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuSeparator />
                          {a.isActive ? (
                            <DropdownMenuItem
                              className="text-destructive"
                              onClick={() => confirm(`Remove ${a.name}'s access? They'll be signed out within seconds. You can give it back later.`) &&
                                setActive.mutate({ userId: a.id, isActive: false }, { onSuccess: () => toast.success("Access removed"), onError: fail })}
                            >
                              Remove access
                            </DropdownMenuItem>
                          ) : (
                            <DropdownMenuItem
                              onClick={() => setActive.mutate({ userId: a.id, isActive: true }, { onSuccess: () => toast.success("Access restored"), onError: fail })}
                            >
                              Restore access
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground mt-3">
          You can't change your own role or access; another admin who manages the team has to. At least one active admin must always be able to manage admins.
        </p>
      </div>

      <div className="bg-surface rounded-xl border border-border p-5">
        <h3 className="font-semibold mb-3">Open invitations ({invites.length})</h3>
        {invites.length === 0 ? (
          <p className="text-sm text-muted-foreground">No open invitations.</p>
        ) : (
          <div className="space-y-2">
            {invites.map((i) => (
              <div key={i.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3">
                <div>
                  <div className="text-sm font-medium">{i.name} <span className="text-muted-foreground font-normal">· {i.email}</span></div>
                  <div className="text-xs text-muted-foreground">
                    {ROLE_LABELS[i.adminRole].label}
                    {i.require2fa ? " · two-step required" : ""}
                    {" · "}
                    {i.expired ? <span className="text-destructive">expired</span> : `expires ${new Date(i.expiresAt).toLocaleDateString()}`}
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" disabled={resend.isPending}
                    onClick={() => resend.mutate(i.id, {
                      onSuccess: (r) => toast.success(`${r.message}. New code: ${r.code}`, { duration: 15000 }),
                      onError: fail,
                    })}>
                    Send new code
                  </Button>
                  <Button size="sm" variant="ghost" className="text-destructive" disabled={revoke.isPending}
                    onClick={() => revoke.mutate(i.id, { onSuccess: () => toast.success("Invitation cancelled"), onError: fail })}>
                    Cancel
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <InviteDialog open={inviting} onClose={() => setInviting(false)} roles={roles} permissions={permissions} />
      <EditDialog admin={editing} onClose={() => setEditing(null)} roles={roles} permissions={permissions} />
    </div>
  );
};

export default AdminTeam;
