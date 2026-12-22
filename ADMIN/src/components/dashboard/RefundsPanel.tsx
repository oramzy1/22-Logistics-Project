// Refund queue: paid bookings that were cancelled with a refund request
// (by the customer, or by an admin). Backend: POST /admin/bookings/:id/refund.
import { useState } from "react";
import { Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useBookings, useResolveRefund } from "@/hooks/useAdminData";
import { serviceSummary } from "@/lib/tripLabels";
import type { AdminBooking, RefundAction } from "@/types/api";

const naira = (n: number) => `₦${n.toLocaleString("en-NG")}`;

const ACTIONS: { value: RefundAction; label: string; desc: string }[] = [
  { value: "paystack", label: "Refund through Paystack now", desc: "Sends the full payment back to the customer's card or account. Paystack usually takes 3 to 10 working days." },
  { value: "manual", label: "Already refunded", desc: "You refunded it in the Paystack dashboard or by bank transfer. This only records it." },
  { value: "decline", label: "Decline the request", desc: "No refund is due. The customer is told your reason." },
];

export function RefundsPanel() {
  const { data, isLoading } = useBookings({ refund: "pending", limit: "50" });
  const resolve = useResolveRefund();
  const [open, setOpen] = useState<AdminBooking | null>(null);
  const [action, setAction] = useState<RefundAction>("paystack");
  const [note, setNote] = useState("");
  const pending = data?.bookings ?? [];

  const start = (b: AdminBooking) => {
    setOpen(b);
    setAction("paystack");
    setNote("");
  };

  const submit = () => {
    if (!open) return;
    if (action === "decline" && !note.trim()) return toast.error("Please give the customer a reason");
    resolve.mutate(
      { id: open.id, action, note: note.trim() || undefined },
      {
        onSuccess: (r) => {
          toast.success(r.paystackStatus ? `${r.message} (Paystack: ${r.paystackStatus})` : r.message);
          setOpen(null);
        },
        onError: (e: Error) => toast.error(e.message || "Could not resolve the refund"),
      },
    );
  };

  return (
    <div className="bg-surface rounded-xl border border-border p-5 mb-4">
      <div className="flex items-center gap-2 mb-3">
        <RotateCcw className="h-4 w-4 text-accent" />
        <h3 className="font-semibold">Refund requests</h3>
        {pending.length > 0 && (
          <span className="ml-1 rounded-full bg-warning/15 text-warning text-xs font-semibold px-2 py-0.5">{pending.length}</span>
        )}
      </div>

      {isLoading ? (
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      ) : pending.length === 0 ? (
        <p className="text-sm text-muted-foreground">No refunds waiting. Paid bookings cancelled with a refund request appear here.</p>
      ) : (
        <div className="overflow-x-auto -mx-5 px-5">
          <table className="w-full text-sm min-w-[720px]">
            <thead>
              <tr className="text-left text-xs text-muted-foreground border-b border-border">
                <th className="py-2 font-medium">Booking</th>
                <th className="py-2 font-medium">Customer</th>
                <th className="py-2 font-medium">Trip</th>
                <th className="py-2 font-medium">Amount</th>
                <th className="py-2 font-medium">Reason given</th>
                <th className="py-2 font-medium" />
              </tr>
            </thead>
            <tbody>
              {pending.map((b) => (
                <tr key={b.id} className="border-b border-border/60 last:border-0 align-top">
                  <td className="py-3 font-mono text-xs">{b.trackingId ?? b.id.slice(0, 8)}</td>
                  <td className="py-3">
                    {b.customer?.name ?? "-"}
                    <div className="text-xs text-muted-foreground">{b.customer?.email}</div>
                  </td>
                  <td className="py-3">{serviceSummary(b)}</td>
                  <td className="py-3 font-medium">
                    {naira(b.totalAmount)}
                    {!!b.extensions?.some((e) => e.paymentStatus === "PAID") && (
                      <div className="text-xs text-muted-foreground">+ paid extensions (separate)</div>
                    )}
                  </td>
                  <td className="py-3 text-muted-foreground max-w-[240px]">{b.cancellationReason ?? "-"}</td>
                  <td className="py-3 text-right">
                    <Button size="sm" onClick={() => start(b)}>Resolve</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Dialog open={!!open} onOpenChange={(v) => !v && !resolve.isPending && setOpen(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Refund {open ? naira(open.totalAmount) : ""}</DialogTitle>
            <DialogDescription>
              Booking {open?.trackingId} for {open?.customer?.name}. Extension and upgrade payments are separate Paystack
              transactions: refund those in Paystack if they're owed too.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {ACTIONS.map((a) => (
              <label key={a.value} className="flex gap-3 rounded-lg border border-border p-3 cursor-pointer has-[:checked]:border-accent">
                <input type="radio" name="refund-action" className="mt-1" checked={action === a.value} onChange={() => setAction(a.value)} />
                <span>
                  <span className="block text-sm font-medium">{a.label}</span>
                  <span className="block text-xs text-muted-foreground mt-0.5">{a.desc}</span>
                </span>
              </label>
            ))}
          </div>
          <label className="block space-y-1.5">
            <span className="text-sm font-medium">{action === "decline" ? "Reason for the customer" : "Note (optional)"}</span>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={500}
              rows={3}
              className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
              placeholder={action === "decline" ? "e.g. Cancelled after the driver arrived" : "Saved in the audit log"}
            />
          </label>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(null)} disabled={resolve.isPending}>Cancel</Button>
            <Button onClick={submit} disabled={resolve.isPending} variant={action === "decline" ? "destructive" : "default"}>
              {resolve.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {action === "paystack" ? "Refund now" : action === "manual" ? "Record refund" : "Decline"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
