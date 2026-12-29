// Flight section of the booking sheet: status from the background checker
// (Backend lib/flights/flightMonitor.ts), "Check now", and changing the flight.
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plane } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import type { AdminBooking } from "@/types/api";

const STATE: Record<string, { label: string; cls: string }> = {
  SCHEDULED: { label: "On schedule", cls: "bg-emerald-500/15 text-emerald-600" },
  DELAYED: { label: "Delayed", cls: "bg-amber-500/15 text-amber-600" },
  DEPARTED: { label: "In the air", cls: "bg-blue-500/15 text-blue-600" },
  LANDED: { label: "Landed", cls: "bg-blue-500/15 text-blue-600" },
  CANCELLED: { label: "Cancelled", cls: "bg-red-500/15 text-red-600" },
  DIVERTED: { label: "Diverted", cls: "bg-red-500/15 text-red-600" },
  UNKNOWN: { label: "Status unknown", cls: "bg-muted text-muted-foreground" },
};

const when = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString("en-NG", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "-";

export function FlightPanel({ booking: b, canEdit }: { booking: AdminBooking; canEdit: boolean }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [number, setNumber] = useState(b.flightNumber ?? "");
  const [date, setDate] = useState(b.flightDate ?? b.scheduledAt.slice(0, 10));
  const done = () => qc.invalidateQueries({ queryKey: ["bookings"] });

  const check = useMutation({
    mutationFn: () => api.post<{ message: string }>(`/admin/bookings/${b.id}/flight/check`, {}),
    onSuccess: (r) => { toast.success(r.message); done(); },
    onError: (e: Error) => toast.error(e.message),
  });
  const save = useMutation({
    mutationFn: (body: { flightNumber: string | null; flightDate: string | null }) =>
      api.patch<{ message: string }>(`/admin/bookings/${b.id}/flight`, body),
    onSuccess: (r) => { toast.success(r.message); setEditing(false); done(); },
    onError: (e: Error) => toast.error(e.message),
  });

  if (b.packageType !== "Airport Schedule") return null;
  const st = STATE[b.flightState ?? "UNKNOWN"] ?? STATE.UNKNOWN;
  const verb = b.flightDirection === "DEPARTURE" ? "Departs" : "Lands";
  const open = !["COMPLETED", "CANCELLED"].includes(b.status);

  return (
    <div className="bg-muted/40 rounded-lg p-3 space-y-2">
      <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide flex items-center gap-1.5">
        <Plane className="h-3.5 w-3.5" /> Flight
      </p>

      {b.flightNumber ? (
        <>
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm">
              <span className="font-mono font-medium">{b.flightNumber}</span>
              {b.flightAirline ? <span className="text-muted-foreground"> · {b.flightAirline}</span> : null}
              {b.flightRoute ? <span className="block text-xs text-muted-foreground">{b.flightRoute}</span> : null}
            </p>
            <span className={`text-xs font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${st.cls}`}>
              {b.flightVerified ? st.label : "Not found yet"}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
            <span className="text-muted-foreground">Scheduled</span><span>{when(b.flightScheduledAt)}</span>
            {b.flightEstimatedAt && b.flightEstimatedAt !== b.flightScheduledAt ? (
              <><span className="text-muted-foreground">{verb} (latest)</span><span className="font-medium">{when(b.flightEstimatedAt)}</span></>
            ) : null}
            {b.flightTerminal ? (<><span className="text-muted-foreground">Terminal</span><span>{b.flightTerminal}</span></>) : null}
            <span className="text-muted-foreground">Last checked</span><span>{when(b.flightCheckedAt)}</span>
            <span className="text-muted-foreground">Next check</span><span>{b.flightNextCheckAt ? when(b.flightNextCheckAt) : "Stopped"}</span>
          </div>
          {b.flightNote ? <p className="text-xs bg-background/60 rounded p-2">{b.flightNote}</p> : null}
        </>
      ) : (
        <p className="text-xs text-muted-foreground">No flight number on this booking.</p>
      )}

      {canEdit && open && (
        editing ? (
          <div className="flex flex-wrap gap-2 pt-1">
            <Input className="h-8 w-28" placeholder="P4 7191" value={number} onChange={(e) => setNumber(e.target.value)} />
            <Input className="h-8 w-36" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            <Button size="sm" disabled={save.isPending || !number.trim()} onClick={() => save.mutate({ flightNumber: number.trim(), flightDate: date })}>Save</Button>
            {b.flightNumber && (
              <Button size="sm" variant="ghost" disabled={save.isPending}
                onClick={() => confirm("Remove the flight from this booking? It will no longer be tracked.") && save.mutate({ flightNumber: null, flightDate: null })}>
                Remove
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2 pt-1">
            {b.flightNumber && (
              <Button size="sm" variant="outline" disabled={check.isPending} onClick={() => check.mutate()}>
                {check.isPending ? "Checking…" : "Check now"}
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
              {b.flightNumber ? "Change flight" : "Add flight"}
            </Button>
          </div>
        )
      )}
    </div>
  );
}
