// Fleet: the cars, who drives them, and the fleet switches.
// Backend: controllers/fleet.controller.ts and lib/fleet.ts.
import { useMemo, useState } from "react";
import { AlertTriangle, Car, Loader2, MoreHorizontal, Plus, Users as UsersIcon } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import {
  CarInput, useAddVehicles, useDeleteVehicle, useFleet, useSaveFleetConfig, useSetVehicleDrivers, useUpdateVehicle, useUpdateVehicleGroup,
} from "@/hooks/useAdminData";
import { cn } from "@/lib/utils";
import type { FleetData, FleetVehicle, VehicleType } from "@/types/api";

const inputCls = "w-full h-9 px-3 rounded-md border border-border bg-background text-sm";
const TYPE_LABEL: Record<VehicleType, string> = {
  SEDAN: "Sedan", SUV: "SUV", HATCHBACK: "Hatchback", MINIVAN: "Minivan", VAN: "Van", BUS: "Bus", PICKUP: "Pickup", LUXURY: "Luxury",
};
const fail = (e: Error) => toast.error(e?.message || "Something went wrong");
const when = (iso: string) => new Date(iso).toLocaleString("en-NG", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const kindKey = (v: Pick<FleetVehicle, "brand" | "model" | "type" | "color">) =>
  [v.brand, v.model, v.type, v.color].map((x) => x.trim().toLowerCase()).join("|");

const Field = ({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) => (
  <label className="block space-y-1.5">
    <span className="text-sm font-medium">{label}</span>
    {children}
    {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
  </label>
);

// ── Settings ───────────────────────────────────────────────────
function FleetSettings({ data }: { data: FleetData }) {
  const save = useSaveFleetConfig();
  const [buffer, setBuffer] = useState<string | null>(null);
  const { config } = data;
  const set = (b: Parameters<typeof save.mutate>[0], done: string) =>
    save.mutate(b, { onSuccess: () => toast.success(done), onError: fail });

  return (
    <div className="bg-surface rounded-xl border border-border p-5 mb-4 space-y-4">
      <h3 className="font-semibold">Fleet settings</h3>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium">Fleet availability check</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            A booking needs a free car for the whole trip, plus the gap below. When none is free, the customer sees the earliest free time
            and can save the trip to be told when a car opens up. Turn this on only once all your cars are added.
          </p>
        </div>
        <Switch checked={config.enforce} disabled={save.isPending || config.selection}
          onCheckedChange={(v) => set({ enforce: v }, v ? "Availability check on" : "Availability check off")} />
      </div>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-medium">Customers choose their car</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            Customers pick the type, then the model, then a car. Cars that are busy show greyed out with when they're free. This also keeps
            the availability check on.
          </p>
        </div>
        <Switch checked={config.selection} disabled={save.isPending}
          onCheckedChange={(v) => set({ selection: v }, v ? "Car choice on" : "Car choice off")} />
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Gap between trips (minutes)" hint="Kept free before and after every trip on a car, for cleaning, traffic and late finishes.">
          <input type="number" min={0} max={240} className={cn(inputCls, "w-32")} value={buffer ?? String(config.bufferMinutes)}
            onChange={(e) => setBuffer(e.target.value)} />
        </Field>
        <Button variant="outline" size="sm" disabled={buffer === null || save.isPending}
          onClick={() => set({ bufferMinutes: Number(buffer) }, "Gap saved")}>Save</Button>
      </div>
    </div>
  );
}

// ── Dialogs ────────────────────────────────────────────────────
function AddCarsDialog({ open, preset, types, onClose }: { open: boolean; preset: Partial<CarInput> | null; types: VehicleType[]; onClose: () => void }) {
  const add = useAddVehicles();
  const empty = { brand: "", model: "", type: "SEDAN", color: "", year: "", seats: "", quantity: "1", plates: "" };
  const [f, setF] = useState(empty);
  const [shownFor, setShownFor] = useState<unknown>(null);
  if (open && shownFor !== preset) {
    setShownFor(preset);
    setF({ ...empty, ...(preset ? { brand: preset.brand ?? "", model: preset.model ?? "", type: preset.type ?? "SEDAN", color: preset.color ?? "" } : {}) });
  }
  const up = (k: keyof typeof empty) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    add.mutate({
      brand: f.brand, model: f.model, type: f.type, color: f.color,
      year: f.year ? Number(f.year) : null, seats: f.seats ? Number(f.seats) : null,
      quantity: Number(f.quantity),
      plateNumbers: f.plates.split(/[\n,]+/).map((p) => p.trim()).filter(Boolean),
    }, { onSuccess: (r) => { toast.success(r.message); setShownFor(null); onClose(); }, onError: fail });
  };
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{preset ? "Add more of this car" : "Add cars"}</DialogTitle>
            <DialogDescription>Each car gets its own fleet code (e.g. 22L-0007), so the system knows exactly which one is on a trip.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Brand"><input className={inputCls} required placeholder="Honda" value={f.brand} onChange={up("brand")} /></Field>
            <Field label="Model"><input className={inputCls} required placeholder="Accord" value={f.model} onChange={up("model")} /></Field>
            <Field label="Type">
              <select className={inputCls} value={f.type} onChange={up("type")}>
                {types.map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
              </select>
            </Field>
            <Field label="Colour"><input className={inputCls} required placeholder="Black" value={f.color} onChange={up("color")} /></Field>
            <Field label="Year (optional)"><input className={inputCls} type="number" min={1980} max={2100} value={f.year} onChange={up("year")} /></Field>
            <Field label="Seats (optional)"><input className={inputCls} type="number" min={1} max={60} value={f.seats} onChange={up("seats")} /></Field>
          </div>
          <Field label="Quantity" hint="How many identical cars to add (1 to 50).">
            <input className={cn(inputCls, "w-28")} type="number" min={1} max={50} required value={f.quantity} onChange={up("quantity")} />
          </Field>
          <Field label="Plate numbers (optional)" hint="One per line, in order. You can also add them later per car.">
            <textarea className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm" rows={3} value={f.plates} onChange={up("plates")} />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={add.isPending}>{add.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Add</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EditCarDialog({ car, onClose }: { car: FleetVehicle | null; onClose: () => void }) {
  const update = useUpdateVehicle();
  const [f, setF] = useState<{ plateNumber: string; year: string; seats: string; notes: string } | null>(null);
  const v = f ?? (car ? { plateNumber: car.plateNumber ?? "", year: car.year ? String(car.year) : "", seats: car.seats ? String(car.seats) : "", notes: car.notes ?? "" } : null);
  const close = () => { setF(null); onClose(); };
  return (
    <Dialog open={!!car} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{car?.code}: {car?.brand} {car?.model}</DialogTitle>
          <DialogDescription>To change the brand, model, type or colour of all cars in this fleet, use Edit fleet.</DialogDescription>
        </DialogHeader>
        {v && (
          <div className="space-y-3">
            <Field label="Plate number"><input className={inputCls} value={v.plateNumber} onChange={(e) => setF({ ...v, plateNumber: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Year"><input className={inputCls} type="number" value={v.year} onChange={(e) => setF({ ...v, year: e.target.value })} /></Field>
              <Field label="Seats"><input className={inputCls} type="number" value={v.seats} onChange={(e) => setF({ ...v, seats: e.target.value })} /></Field>
            </div>
            <Field label="Notes (admins only)"><textarea className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm" rows={2} value={v.notes} onChange={(e) => setF({ ...v, notes: e.target.value })} /></Field>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={close}>Cancel</Button>
          <Button disabled={update.isPending || !v} onClick={() => car && v && update.mutate(
            { id: car.id, plateNumber: v.plateNumber || null, year: v.year ? Number(v.year) : null, seats: v.seats ? Number(v.seats) : null, notes: v.notes || null },
            { onSuccess: (r) => { toast.success(r.message); close(); }, onError: fail },
          )}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EditGroupDialog({ group, types, onClose }: { group: FleetVehicle | null; types: VehicleType[]; onClose: () => void }) {
  const update = useUpdateVehicleGroup();
  const [f, setF] = useState<CarInput | null>(null);
  const v = f ?? (group ? { brand: group.brand, model: group.model, type: group.type, color: group.color } : null);
  const close = () => { setF(null); onClose(); };
  return (
    <Dialog open={!!group} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Edit fleet</DialogTitle>
          <DialogDescription>Changes every car in this fleet. Upcoming bookings keep their cars.</DialogDescription>
        </DialogHeader>
        {v && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Brand"><input className={inputCls} value={v.brand} onChange={(e) => setF({ ...v, brand: e.target.value })} /></Field>
            <Field label="Model"><input className={inputCls} value={v.model} onChange={(e) => setF({ ...v, model: e.target.value })} /></Field>
            <Field label="Type">
              <select className={inputCls} value={v.type} onChange={(e) => setF({ ...v, type: e.target.value })}>
                {types.map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
              </select>
            </Field>
            <Field label="Colour"><input className={inputCls} value={v.color} onChange={(e) => setF({ ...v, color: e.target.value })} /></Field>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={close}>Cancel</Button>
          <Button disabled={update.isPending || !v} onClick={() => group && v && update.mutate(
            { from: { brand: group.brand, model: group.model, type: group.type, color: group.color }, changes: v },
            { onSuccess: (r) => { toast.success(r.message); close(); }, onError: fail },
          )}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DriversDialog({ car, drivers, onClose }: { car: FleetVehicle | null; drivers: FleetData["drivers"]; onClose: () => void }) {
  const setDrivers = useSetVehicleDrivers();
  const [picked, setPicked] = useState<string[] | null>(null);
  const [q, setQ] = useState("");
  const chosen = picked ?? car?.drivers.map((d) => d.id) ?? [];
  const close = () => { setPicked(null); setQ(""); onClose(); };
  const shown = drivers.filter((d) => d.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <Dialog open={!!car} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Drivers for {car?.code}</DialogTitle>
          <DialogDescription>
            Ride requests for this car go to these drivers first (only those not already on a trip). Several drivers can share a car, and a driver can have several cars.
          </DialogDescription>
        </DialogHeader>
        <input className={inputCls} placeholder="Search approved drivers" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="max-h-72 overflow-y-auto space-y-1">
          {shown.length === 0 && <p className="text-sm text-muted-foreground py-4 text-center">No approved drivers found.</p>}
          {shown.map((d) => (
            <label key={d.id} className="flex items-center gap-3 rounded-md px-2 py-2 hover:bg-muted/50 cursor-pointer">
              <Checkbox checked={chosen.includes(d.id)}
                onCheckedChange={(v) => setPicked(v === true ? [...chosen, d.id] : chosen.filter((x) => x !== d.id))} />
              <span className="text-sm">{d.name}<span className="block text-xs text-muted-foreground">{d.phone ?? ""}</span></span>
            </label>
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={close}>Cancel</Button>
          <Button disabled={setDrivers.isPending} onClick={() => car && setDrivers.mutate({ id: car.id, driverIds: chosen }, {
            onSuccess: (r) => { toast.success(r.message); close(); }, onError: fail,
          })}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Page ───────────────────────────────────────────────────────
const StatusPill = ({ car }: { car: FleetVehicle }) => {
  if (car.status === "MAINTENANCE") return <span className="text-xs text-warning">In maintenance</span>;
  if (car.status === "RETIRED") return <span className="text-xs text-muted-foreground">Retired</span>;
  if (car.busyUntil) return <span className="text-xs text-accent">On a trip until {when(car.busyUntil)}</span>;
  return <span className="text-xs text-success">Free now</span>;
};

const Fleet = () => {
  const { data, isLoading } = useFleet();
  const update = useUpdateVehicle();
  const remove = useDeleteVehicle();
  const [adding, setAdding] = useState<Partial<CarInput> | null | false>(false);
  const [editing, setEditing] = useState<FleetVehicle | null>(null);
  const [editingGroup, setEditingGroup] = useState<FleetVehicle | null>(null);
  const [assigning, setAssigning] = useState<FleetVehicle | null>(null);
  const [showRetired, setShowRetired] = useState(false);

  const groups = useMemo(() => {
    const map = new Map<string, FleetVehicle[]>();
    for (const v of data?.vehicles ?? []) {
      if (v.status === "RETIRED" && !showRetired) continue;
      map.set(kindKey(v), [...(map.get(kindKey(v)) ?? []), v]);
    }
    return [...map.values()];
  }, [data, showRetired]);

  if (isLoading || !data) return <Loader2 className="h-6 w-6 animate-spin text-muted-foreground mx-auto mt-24" />;
  const { level } = data;
  const active = data.vehicles.filter((v) => v.status === "ACTIVE");
  const stats = [
    { label: "Active cars", value: level.active },
    { label: "Free now", value: level.freeNow, warn: data.config.enforce && level.freeNow < level.threshold },
    { label: "On a trip", value: active.filter((v) => v.busyUntil).length },
    { label: "In maintenance", value: data.vehicles.filter((v) => v.status === "MAINTENANCE").length },
    { label: "Cars with no driver", value: active.filter((v) => !v.drivers.length).length, warn: active.some((v) => !v.drivers.length) },
  ];
  const setStatus = (car: FleetVehicle, status: FleetVehicle["status"]) =>
    update.mutate({ id: car.id, status }, { onSuccess: (r) => toast.success(r.message, { duration: 8000 }), onError: fail });

  return (
    <div>
      <PageHeader
        title="Fleet"
        subtitle="Your cars, who drives them, and whether bookings depend on a free car"
        actions={<Button className="gap-2" onClick={() => setAdding(null)}><Plus className="h-4 w-4" />Add cars</Button>}
      />

      <FleetSettings data={data} />

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-4">
        {stats.map((s) => (
          <div key={s.label} className={cn("bg-surface rounded-xl border p-4", s.warn ? "border-warning/60" : "border-border")}>
            <p className={cn("text-2xl font-bold", s.warn && "text-warning")}>{s.value}</p>
            <p className="text-xs text-muted-foreground mt-1">{s.label}</p>
          </div>
        ))}
      </div>
      {data.config.enforce && level.freeNow < level.threshold && (
        <div className="mb-4 flex gap-2 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
          <AlertTriangle className="h-4 w-4 text-warning shrink-0 mt-0.5" />
          Fewer than {level.threshold} cars are free right now. Admins are alerted by notification and email when this happens.
        </div>
      )}

      {groups.length === 0 ? (
        <div className="bg-surface rounded-xl border border-border p-10 text-center">
          <Car className="h-10 w-10 mx-auto text-muted-foreground mb-3" />
          <p className="font-medium">No cars yet</p>
          <p className="text-sm text-muted-foreground mt-1">Add your cars, assign drivers to them, then turn on the availability check.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {groups.map((cars) => {
            const g = cars[0];
            return (
              <div key={kindKey(g)} className="bg-surface rounded-xl border border-border p-5">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                  <div>
                    <h3 className="font-semibold">{g.brand} {g.model}</h3>
                    <p className="text-xs text-muted-foreground">
                      {TYPE_LABEL[g.type]} · {g.color} · {cars.length} car{cars.length === 1 ? "" : "s"} ({cars.filter((c) => c.status === "ACTIVE").length} active)
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" onClick={() => setEditingGroup(g)}>Edit fleet</Button>
                    <Button size="sm" variant="outline" onClick={() => setAdding({ brand: g.brand, model: g.model, type: g.type, color: g.color })}>Add more</Button>
                  </div>
                </div>
                <div className="overflow-x-auto -mx-5 px-5">
                  <table className="w-full text-sm min-w-[820px]">
                    <thead>
                      <tr className="text-left text-xs text-muted-foreground border-b border-border">
                        <th className="py-2 font-medium">Car</th>
                        <th className="py-2 font-medium">Plate</th>
                        <th className="py-2 font-medium">Now</th>
                        <th className="py-2 font-medium">Next trip</th>
                        <th className="py-2 font-medium">Drivers</th>
                        <th className="py-2" />
                      </tr>
                    </thead>
                    <tbody>
                      {cars.map((c) => (
                        <tr key={c.id} className={cn("border-b border-border/60 last:border-0 align-top", c.status !== "ACTIVE" && "opacity-60")}>
                          <td className="py-3 font-mono text-xs">{c.code}{c.year ? <span className="block font-sans text-muted-foreground">{c.year}</span> : null}</td>
                          <td className="py-3">{c.plateNumber ?? <span className="text-muted-foreground">-</span>}</td>
                          <td className="py-3"><StatusPill car={c} /></td>
                          <td className="py-3 text-xs">
                            {c.next ? <>{c.next.trackingId} · {when(c.next.scheduledAt)}<span className="block text-muted-foreground">{c.next.driver?.name ?? "No driver yet"}{c.upcomingTrips > 1 ? ` · ${c.upcomingTrips} trips booked` : ""}</span></> : <span className="text-muted-foreground">None</span>}
                          </td>
                          <td className="py-3 text-xs">
                            {c.drivers.length ? c.drivers.map((d) => d.name).join(", ") : <span className="text-warning">None assigned</span>}
                          </td>
                          <td className="py-3 text-right whitespace-nowrap">
                            <Button size="sm" variant="ghost" className="gap-1" onClick={() => setAssigning(c)}><UsersIcon className="h-3.5 w-3.5" />Drivers</Button>
                            <DropdownMenu>
                              <DropdownMenuTrigger className="p-1 rounded hover:bg-muted" aria-label={`Actions for ${c.code}`}><MoreHorizontal className="h-4 w-4" /></DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem onClick={() => setEditing(c)}>Edit plate and details</DropdownMenuItem>
                                {c.status !== "ACTIVE" && <DropdownMenuItem onClick={() => setStatus(c, "ACTIVE")}>Put back in service</DropdownMenuItem>}
                                {c.status === "ACTIVE" && <DropdownMenuItem onClick={() => setStatus(c, "MAINTENANCE")}>Send to maintenance</DropdownMenuItem>}
                                {c.status !== "RETIRED" && <DropdownMenuItem onClick={() => setStatus(c, "RETIRED")}>Retire</DropdownMenuItem>}
                                <DropdownMenuSeparator />
                                <DropdownMenuItem className="text-destructive" onClick={() =>
                                  confirm(`Remove ${c.code}? A car with trip history is retired instead, and its upcoming trips move to other free cars.`) &&
                                  remove.mutate(c.id, { onSuccess: (r) => toast.success(r.message, { duration: 8000 }), onError: fail })}>
                                  Remove
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {data.vehicles.some((v) => v.status === "RETIRED") && (
        <button type="button" className="mt-3 text-sm text-muted-foreground underline" onClick={() => setShowRetired(!showRetired)}>
          {showRetired ? "Hide retired cars" : "Show retired cars"}
        </button>
      )}
      <p className="text-xs text-muted-foreground mt-4">
        Sending a car to maintenance or retiring it moves its upcoming trips to an identical free car (or any free car if the customer didn't
        choose the model). Trips that can't be moved are listed in an alert to admins.
      </p>

      <AddCarsDialog open={adding !== false} preset={adding || null} types={data.types} onClose={() => setAdding(false)} />
      <EditCarDialog car={editing} onClose={() => setEditing(null)} />
      <EditGroupDialog group={editingGroup} types={data.types} onClose={() => setEditingGroup(null)} />
      <DriversDialog car={assigning} drivers={data.drivers} onClose={() => setAssigning(null)} />
    </div>
  );
};

export default Fleet;
