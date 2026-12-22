import { useState, useEffect } from "react";
import { Settings as SettingsIcon, createLucideIcon, Building2, Bell, Shield, Loader2, Plane, PackagePlus, Trash2, Plus, MapPin, Fuel, Route } from "lucide-react";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { Link } from "react-router-dom";
import { WalkthroughTrigger } from "@/components/AdminWalkthrough";
import type { LucideIcon } from "lucide-react";
import { useAddOns, useCreateAddOn, useDeleteAddOn, useDeleteInterstateRate, useInterstateRates, useSaveInterstateRate, useServiceAreas, useSetServiceArea, useSettings, useUpdateAddOn, useUpdateSettings } from "@/hooks/useAdminData";

const NairaSign = createLucideIcon("NairaSign", [
  ["path", { d: "M7 20V4l10 16V4", key: "n" }],
  ["path", { d: "M4 10h16", key: "bar1" }],
  ["path", { d: "M4 14h16", key: "bar2" }],
]);

const Section = ({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: React.ReactNode }) => (
  <div className="bg-surface rounded-xl border border-border p-5">
    <div className="flex items-center gap-2 mb-4 pb-3 border-b border-border">
      <Icon className="h-4 w-4 text-accent" />
      <h3 className="font-semibold">{title}</h3>
    </div>
    <div className="space-y-4">{children}</div>
  </div>
);

const Field = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:items-center">
    <label className="text-sm">{label}</label>
    <div>{children}</div>
  </div>
);

/** An on/off setting saved straight away (Backend lib/appSwitches.ts). */
const SettingSwitch = ({ settingKey, label, desc, offNote, defaultOn = true }: {
  settingKey: string; label: string; desc: string; offNote: string; defaultOn?: boolean;
}) => {
  const { data: settings } = useSettings();
  const update = useUpdateSettings();
  const row = settings?.find((s) => s.key === settingKey);
  const on = row ? row.value === "true" : defaultOn;
  return (
    <div className="flex items-start justify-between gap-3 py-2">
      <div>
        <p className="text-sm font-medium">{label}</p>
        <p className="text-xs text-muted-foreground mt-0.5">{desc}</p>
        {!on && <p className="text-xs text-warning mt-1">{offNote}</p>}
      </div>
      <Switch
        checked={on}
        disabled={!settings || update.isPending}
        onCheckedChange={(v) =>
          update.mutate([{ key: settingKey, value: String(v) }], {
            onSuccess: () => toast.success(`${label}: ${v ? "on" : "off"}`),
            onError: (e: Error) => toast.error(e?.message || "Could not save"),
          })
        }
      />
    </div>
  );
};

const AddOnsManager = () => {
  const { data: addOns = [], isLoading } = useAddOns();
  const create = useCreateAddOn(), patch = useUpdateAddOn(), remove = useDeleteAddOn();
  const [draft, setDraft] = useState({ label: '', price: '' });
  const [edits, setEdits] = useState<Record<string, { label?: string; price?: string }>>({});

  const ok = (msg: string) => ({
    onSuccess: () => toast.success(msg),
    onError: (e: Error) => toast.error(e?.message || 'Failed'),
  });

  if (isLoading) return <Loader2 className="h-4 w-4 animate-spin" />;
  return (
    <>
      {addOns.map((a) => {
        const e = edits[a.id] ?? {};
        const dirty = e.label !== undefined || e.price !== undefined;
        return (
          <div key={a.id} className="flex flex-wrap items-center gap-2">
            <input className={`${inputCls} flex-1 min-w-[140px]`} value={e.label ?? a.label}
              onChange={(ev) => setEdits((s) => ({ ...s, [a.id]: { ...s[a.id], label: ev.target.value } }))} />
            <div className="relative w-32">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">₦</span>
              <input className={`${inputCls} pl-7`} value={e.price ?? String(a.price)}
                onChange={(ev) => setEdits((s) => ({ ...s, [a.id]: { ...s[a.id], price: ev.target.value } }))} />
            </div>
            <Switch checked={a.isActive} onCheckedChange={(v) => patch.mutate({ id: a.id, isActive: v }, ok(v ? 'Add-on enabled' : 'Add-on hidden'))} />
            <Button size="sm" disabled={!dirty || patch.isPending}
              onClick={() => patch.mutate({ id: a.id, label: e.label, price: e.price !== undefined ? Number(e.price) : undefined },
                { ...ok('Add-on saved'), onSuccess: () => { toast.success('Add-on saved'); setEdits((s) => { const { [a.id]: _, ...rest } = s; return rest; }); } })}>
              Save
            </Button>
            <Button size="sm" variant="ghost" onClick={() => confirm(`Delete "${a.label}"?`) && remove.mutate(a.id, ok('Add-on deleted'))}>
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        );
      })}
            <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-border">
        <div className="flex-1 min-w-[100px]">
          <input className={inputCls} placeholder="New add-on name" value={draft.label} onChange={(e) => setDraft((d) => ({ ...d, label: e.target.value }))} />
        </div>
        <div className="w-52">
          <input className={inputCls} placeholder="Price (₦)" inputMode="numeric" value={draft.price} onChange={(e) => setDraft((d) => ({ ...d, price: e.target.value }))} />
        </div>
        <Button size="sm" disabled={!draft.label.trim() || !draft.price || create.isPending}
          onClick={() => create.mutate({ label: draft.label, price: Number(draft.price) }, { ...ok('Add-on created'), onSuccess: () => { toast.success('Add-on created'); setDraft({ label: '', price: '' }); } })}>
          <Plus className="mr-1 h-4 w-4" /> Add
        </Button>
      </div>
    </>
  );
};

const InterstateRatesManager = () => {
  const { data: rates = [], isLoading } = useInterstateRates();
  const save = useSaveInterstateRate(), remove = useDeleteInterstateRate();
  const [draft, setDraft] = useState({ state: '', price: '' });
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState('');

  const fail = { onError: (e: Error) => toast.error(e?.message || 'Failed') };
  const shown = rates.filter((r) => r.state.toLowerCase().includes(filter.trim().toLowerCase()));

  if (isLoading) return <Loader2 className="h-4 w-4 animate-spin" />;
  return (
    <>
      <p className="text-xs text-muted-foreground">
        Daily rate for <span className="font-medium">Inter-State</span> multi-day trips, used{" "}
        <span className="font-medium">instead of</span> the Multi-day Base Rate (which applies to Intra-State trips
        within Rivers). E.g. Lagos ₦85,000/day × 3 days = ₦255,000. Customers see the per-day price and the full
        calculation before paying. Changes apply to new schedules immediately.
      </p>
      <input className={inputCls} placeholder={`Search ${rates.length} states…`} value={filter} onChange={(e) => setFilter(e.target.value)} />
      <div className="max-h-[420px] overflow-y-auto space-y-2 pr-1">
        {shown.map((r) => {
          const edit = edits[r.state];
          const dirty = edit !== undefined && edit !== String(r.pricePerDay);
          return (
            <div key={r.state} className="flex flex-wrap items-center gap-2">
              <span className="flex-1 min-w-[140px] text-sm">{r.state}</span>
              <div className="relative w-40">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">₦</span>
                <input className={`${inputCls} pl-7 pr-12`} inputMode="numeric" value={edit ?? String(r.pricePerDay)}
                  onChange={(ev) => setEdits((s) => ({ ...s, [r.state]: ev.target.value }))} />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">/day</span>
              </div>
              <Button size="sm" disabled={!dirty || save.isPending}
                onClick={() => save.mutate({ state: r.state, pricePerDay: Number(edit) }, {
                  ...fail,
                  onSuccess: () => { toast.success(`${r.state} saved`); setEdits((s) => { const { [r.state]: _, ...rest } = s; return rest; }); },
                })}>
                Save
              </Button>
              <Button size="sm" variant="ghost" aria-label={`Remove ${r.state}`}
                onClick={() => confirm(`Remove "${r.state}"? Customers will no longer be able to choose it.`) &&
                  remove.mutate(r.state, { ...fail, onSuccess: () => toast.success(`${r.state} removed`) })}>
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          );
        })}
        {!shown.length && <p className="text-sm text-muted-foreground">No states match.</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-border">
        <div className="flex-1 min-w-[100px]">
          <input className={inputCls} placeholder="State name" value={draft.state} onChange={(e) => setDraft((d) => ({ ...d, state: e.target.value }))} />
        </div>
        <div className="w-52">
          <input className={inputCls} placeholder="Price per day (₦)" inputMode="numeric" value={draft.price} onChange={(e) => setDraft((d) => ({ ...d, price: e.target.value }))} />
        </div>
        <Button size="sm" disabled={!draft.state.trim() || !draft.price || save.isPending}
          onClick={() => {
            const exists = rates.some((r) => r.state.toLowerCase() === draft.state.trim().toLowerCase());
            if (exists && !confirm(`"${draft.state.trim()}" already exists. Update its price?`)) return;
            save.mutate({ state: draft.state.trim(), pricePerDay: Number(draft.price) }, {
              ...fail,
              onSuccess: () => { toast.success('State saved'); setDraft({ state: '', price: '' }); },
            });
          }}>
          <Plus className="mr-1 h-4 w-4" /> Add
        </Button>
      </div>
    </>
  );
};

type PendingBlock = { state: string; lga?: string; reason: string };

const ServiceAreasManager = () => {
  const { data, isLoading } = useServiceAreas();
  const setArea = useSetServiceArea();
  const [filter, setFilter] = useState('');
  const [pending, setPending] = useState<PendingBlock | null>(null);

  if (isLoading || !data) return <Loader2 className="h-4 w-4 animate-spin" />;

  // The list updates instantly; it rolls back with an error if the server refuses.
  const save = (b: { state: string; lga?: string; blocked: boolean; reason?: string }) => {
    setPending(null);
    setArea.mutate(b, {
      onSuccess: () => toast.success(`${b.lga ? `${b.lga}, ` : ''}${b.state} ${b.blocked ? 'blocked' : 're-opened'}`),
      onError: (e: Error) => toast.error(`Couldn't update ${b.lga ?? b.state}: ${e?.message || 'failed'}`),
    });
  };

  const q = filter.trim().toLowerCase();
  const states = data.states.filter((st) =>
    !q || st.name.toLowerCase().includes(q) || st.lgas.some((l) => l.name.toLowerCase().includes(q)));

  const isPending = (state: string, lga?: string) => pending?.state === state && pending?.lga === lga;
  const confirmBlock = () => pending && save({ state: pending.state, lga: pending.lga, blocked: true, reason: pending.reason });

  return (
    <>
      <p className="text-xs text-muted-foreground">
        Block a whole state, or only some of its LGAs (e.g. areas that are temporarily unsafe or routes you don't run yet).
        Customers see blocked places greyed out and get your reason when they tap them; new schedules there are refused.
        Prices and fuel litres are kept, so you can re-open a place at any time. Changes apply immediately.
      </p>
      <input className={inputCls} placeholder="Search states or LGAs…" value={filter} onChange={(e) => setFilter(e.target.value)} />
      <div className="space-y-2">
        {states.map((st) => {
          const blockedLgas = st.lgas.filter((l) => l.blockedReason).length;
          const isHome = st.name === 'Rivers';
          return (
            <details key={st.name} className="rounded-md border border-border" open={!!q && q.length > 2}>
              <summary className="flex flex-wrap items-center gap-2 px-3 py-2 cursor-pointer">
                <span className={`text-sm font-medium ${st.blockedReason ? 'line-through text-muted-foreground' : ''}`}>{st.name}</span>
                {st.blockedReason ? (
                  <span className="text-xs rounded-full bg-destructive/15 text-destructive px-2 py-0.5">Whole state blocked</span>
                ) : blockedLgas ? (
                  <span className="text-xs rounded-full bg-amber-500/15 text-amber-600 px-2 py-0.5">{blockedLgas} of {st.lgas.length} LGAs blocked</span>
                ) : (
                  <span className="text-xs text-muted-foreground">{st.lgas.length ? `${st.lgas.length} LGAs open` : 'Open'}</span>
                )}
                {!isHome && (
                  <span className="ml-auto flex items-center gap-2" onClick={(e) => e.preventDefault()}>
                    <span className="text-xs text-muted-foreground">Whole state</span>
                    <Switch
                      checked={!st.blockedReason && !isPending(st.name)}
                      aria-label={`${st.name} available`}
                      onCheckedChange={(on) => (on ? save({ state: st.name, blocked: false }) : setPending({ state: st.name, reason: '' }))}
                    />
                  </span>
                )}
              </summary>
              <div className="px-3 pb-3">
                {st.blockedReason && <p className="text-xs text-destructive mb-2">Reason: {st.blockedReason}</p>}
                {st.lgas.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No LGA list for this destination; it can only be blocked as a whole.</p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6">
                    {st.lgas
                      .filter((l) => !q || st.name.toLowerCase().includes(q) || l.name.toLowerCase().includes(q))
                      .map((l) => (
                        <div key={l.name} className="py-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className={`text-sm truncate ${l.blockedReason ? 'line-through text-muted-foreground' : ''}`} title={l.blockedReason ?? undefined}>{l.name}</span>
                            {l.locked ? (
                              <span className="text-xs text-muted-foreground">Always on</span>
                            ) : (
                              <Switch
                                checked={!l.blockedReason && !isPending(st.name, l.name)}
                                disabled={!!st.blockedReason}
                                aria-label={`${l.name} available`}
                                onCheckedChange={(on) => (on ? save({ state: st.name, lga: l.name, blocked: false }) : setPending({ state: st.name, lga: l.name, reason: '' }))}
                              />
                            )}
                          </div>
                          {l.blockedReason && <p className="text-[11px] text-muted-foreground truncate" title={l.blockedReason}>{l.blockedReason}</p>}
                        </div>
                      ))}
                  </div>
                )}
              </div>
            </details>
          );
        })}
      </div>

      <Dialog open={!!pending} onOpenChange={(open) => !open && setPending(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Block {pending?.lga ? `${pending.lga}, ${pending.state}` : `all of ${pending?.state}`}?</DialogTitle>
            <DialogDescription>
              Customers will see it greyed out and new schedules there will be refused. This reason is shown when they tap it.
            </DialogDescription>
          </DialogHeader>
          <input
            autoFocus
            className={inputCls}
            maxLength={200}
            placeholder="e.g. Temporarily suspended for safety reasons"
            value={pending?.reason ?? ''}
            onChange={(e) => pending && setPending({ ...pending, reason: e.target.value })}
            onKeyDown={(e) => e.key === 'Enter' && confirmBlock()}
          />
          <p className="text-xs text-muted-foreground">Leave empty to use: "We don't currently operate in this area."</p>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPending(null)}>Cancel</Button>
            <Button variant="destructive" onClick={confirmBlock}>Block</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};

const inputCls = "h-9 w-full px-3 rounded-md border border-border bg-background text-sm";
const PRICE_FIELDS = [
  { key: 'price_3_hours',     label: '3 Hours Rate' },
  { key: 'price_6_hours',     label: '6 Hours Rate' },
  { key: 'price_10_hours',    label: '10 Hours Rate' },
  // { key: 'price_airport',     label: 'Airport Schedule' },
  { key: 'price_multiday',    label: 'Multi-day Rate, Intra-State (per day)' },
  { key: 'ext_price_1_hour',  label: 'Extension - 1 Hour' },
  { key: 'ext_price_2_hours', label: 'Extension - 2 Hours' },
  { key: 'ext_price_3_hours', label: 'Extension - 3 Hours' },
  { key: 'price_airport_upgrade_discount', label: 'Airport Upgrade Discount (%)' },
  // { key: 'price_fuel_airport',  label: 'Fueling Add-on - Airport Schedule' },
  {key: 'price_custom_extra', label: "Custom Extra ('Other')" },
];

const AIRPORT_SERVICES = [
  { slug: 'pickup', label: 'Airport Pickup' },
  { slug: 'dropoff', label: 'Airport Drop-off' },
  { slug: 'roundtrip', label: 'Airport Round Trip' },
];
const UPGRADE_HOURS = [
  { slug: '3_hours', label: '3-Hour' }, { slug: '6_hours', label: '6-Hour' }, { slug: '10_hours', label: '10-Hour' },
];
const AIRPORT_PRICE_FIELDS = AIRPORT_SERVICES.map((s) => ({ key: `price_airport_${s.slug}`, label: `${s.label} Rate` }));
// Fuel = litres allocated to the trip type × prevailing price per litre.
const FUEL_TRIPS = [
  { slug: '3_hours', label: '3 Hours (add-on)' },
  { slug: '6_hours', label: '6 Hours (add-on)' },
  { slug: '10_hours', label: '10 Hours (add-on)' },
  ...AIRPORT_SERVICES.map((s) => ({ slug: `airport_${s.slug}`, label: `${s.label} (included)` })),
];
// Same list and order as the customer app / server (Backend/src/lib/locationFees.ts).
const RIVERS_LGAS = [
  'Port Harcourt', 'Obio/Akpor',
  'Abua/Odual', 'Ahoada East', 'Ahoada West', 'Akuku-Toru',
  'Andoni', 'Asari-Toru', 'Bonny', 'Degema', 'Eleme', 'Emohua',
  'Etche', 'Gokana', 'Ikwerre', 'Khana',
  'Ogba/Egbema/Ndoni', 'Ogu/Bolo', 'Okrika', 'Omuma',
  'Opobo/Nkoro', 'Oyigbo', 'Tai',
];

// Older fixed amounts, used only for trip types without a litre allocation.
const LEGACY_FUEL_FIELDS = [
  { key: 'price_fuel_3_hours', label: 'Fixed fuel - 3 Hours' },
  { key: 'price_fuel_6_hours', label: 'Fixed fuel - 6 Hours' },
  { key: 'price_fuel_10_hours', label: 'Fixed fuel - 10 Hours' },
  ...AIRPORT_SERVICES.map((s) => ({ key: `price_fuel_airport_${s.slug}`, label: `Fixed fuel - ${s.label}` })),
];
const UPGRADE_PRICE_FIELDS = AIRPORT_SERVICES.flatMap((s) =>
  UPGRADE_HOURS.map((h) => ({ key: `price_upgrade_${s.slug}_${h.slug}`, label: `Upgrade to ${s.label} (from ${h.label} ride)` })),
);


const Settings = () => {
  const { data: settings, isLoading } = useSettings();
  const { data: interstateStates = [] } = useInterstateRates();
  const update = useUpdateSettings();
  const [values, setValues] = useState<Record<string, string>>({});
const [notifSettings, setNotifSettings] = useState(() => {
  const saved = localStorage.getItem('admin_notif_prefs');
  return saved ? JSON.parse(saved) : {
    newBookingAlerts: true,
    paymentAlerts: true,
    supportAlerts: true,
    driverVerificationAlerts: true,
  };
});

const [sessionTimeout, setSessionTimeout] = useState(() => localStorage.getItem("admin_session_timeout_minutes") ?? "480");

  useEffect(() => {
    if (settings) {
      const map: Record<string, string> = {};
      settings.forEach((s) => { map[s.key] = s.value; });
      setValues(map);
    }
  }, [settings]);

  const updateNotif = (key: string, value: boolean) => {
  const updated = { ...notifSettings, [key]: value };
  setNotifSettings(updated);
  localStorage.setItem('admin_notif_prefs', JSON.stringify(updated));
};

  const set = (key: string, value: string) => setValues(v => ({ ...v, [key]: value }));

  const handleSave = () => {
       const original = Object.fromEntries((settings ?? []).map((s) => [s.key, s.value]));
    const payload = Object.entries(values)
      .map(([key, raw]) => ({ key, value: raw.trim() }))
      .filter(({ key, value }) => value !== original[key])
      .map(({ key, value }) =>
        value === '' && key.startsWith('price_upgrade_') ? { key, value: '0' } : { key, value },
      )
      .filter(({ value }) => value !== '');
    if (!payload.length) return toast.info('No changes to save');
    update.mutate(payload, {
      onSuccess: () => toast.success('Settings saved'),
      onError: (e: Error) => toast.error(e?.message || 'Failed to save settings'),
    });
  };

  if (isLoading) return (
    <div className="flex items-center justify-center h-64">
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
    </div>
  );

    const renderPrice = ({ key, label }: { key: string; label: string }) => (
    <Field key={key} label={label}>
      <div className="relative">
        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">₦</span>
        <input className={`${inputCls} pl-7`} value={values[key] ?? ''} onChange={(e) => set(key, e.target.value)} placeholder="0" />
      </div>
    </Field>
  );
  
    return (
    <div>
      <PageHeader
        title="Settings"
        subtitle="Manage platform configuration and preferences."
        actions={
          <Button onClick={handleSave} size="sm" disabled={update.isPending}>
            {update.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Save Changes
          </Button>
        }
      />
      <div className="space-y-4">
        <Section icon={SettingsIcon} title="General Settings">
          <Field label="Platform Name"><input disabled className={inputCls} defaultValue="22-Logistics" /></Field>
          <Field label="Default Currency"><input disabled className={inputCls} defaultValue="NGN/₦" /></Field>
          <Field label="Time Zone">
            <select disabled className={inputCls}><option>West Africa Time (WAT)</option></select>
          </Field>
        </Section>

        <Section icon={NairaSign} title="Trip & Pricing Settings">
          {/* {PRICE_FIELDS.map(({ key, label }) => (
            <Field key={key} label={label}>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">₦</span>
                <input
                  className={`${inputCls} pl-7`}
                  value={values[key] ?? ''}
                  onChange={(e) => set(key, e.target.value)}
                  placeholder="0"
                />
              </div>
            </Field>
          ))} */}
           {PRICE_FIELDS.map(renderPrice)}
         </Section>

        <Section icon={Plane} title="Airport Service Pricing">
          {AIRPORT_PRICE_FIELDS.map(renderPrice)}
        </Section>

        <Section icon={Fuel} title="Fuel Allocation">
          <p className="text-xs text-muted-foreground">
            Customers are charged <span className="font-medium">litres × price per litre</span> and see both figures in a
            disclaimer when scheduling. Update the pump price as it changes; the litre allocation per trip type stays fixed.
          </p>
          {renderPrice({ key: 'fuel_price_per_litre', label: 'Prevailing fuel price (per litre)' })}
          {FUEL_TRIPS.map(({ slug, label }) => {
            const key = `fuel_litres_${slug}`;
            const litres = parseFloat(values[key] ?? '');
            const ppl = parseFloat(values.fuel_price_per_litre ?? '');
            const legacy = parseFloat(values[`price_fuel_${slug}`] ?? '');
            const preview = litres > 0 && ppl > 0
              ? `= ₦${Math.round(litres * ppl).toLocaleString()}`
              : Number.isFinite(legacy) ? `Not set: fixed ₦${legacy.toLocaleString()} applies` : 'Not set';
            return (
              <Field key={key} label={`Litres - ${label}`}>
                <div className="flex items-center gap-3">
                  <div className="relative flex-1">
                    <input className={`${inputCls} pr-8`} inputMode="decimal" value={values[key] ?? ''} onChange={(e) => set(key, e.target.value)} placeholder="0" />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">L</span>
                  </div>
                  <span className="text-xs text-muted-foreground w-44 shrink-0">{preview}</span>
                </div>
              </Field>
            );
          })}
          <div className="pt-3 border-t border-border space-y-3">
            <p className="text-sm font-medium">Multi-day fuel</p>
            <div className="text-xs text-muted-foreground space-y-1">
              <p>
                Enter <span className="font-medium">one-way litres only</span> (base → destination) below. The system adds the
                return trip and the days of hire automatically:
              </p>
              <p className="font-mono">fuel = one-way litres × 2 + daily allowance × days</p>
              <p>
                {(() => {
                  const ppl = parseFloat(values.fuel_price_per_litre ?? '') || 0;
                  const daily = parseFloat(values.fuel_litres_per_day ?? '') || 0;
                  const litres = 30 * 2 + daily * 3;
                  return `Example: a state set to 30 L, hired for 3 days = 30 × 2 + ${daily} × 3 = ${litres} L` +
                    (ppl ? ` × ₦${ppl.toLocaleString()} = ₦${Math.round(litres * ppl).toLocaleString()}.` : '.');
                })()}{' '}
                One-way drop-offs (1-day intra-state, fuel required) pay the journey only: the drive there and the car's return.
              </p>
            </div>
            <Field label="Daily driving allowance (litres per day of hire)">
              <div className="relative">
                <input className={`${inputCls} pr-8`} inputMode="decimal" value={values.fuel_litres_per_day ?? ''} onChange={(e) => set('fuel_litres_per_day', e.target.value)} placeholder="0" />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">L</span>
              </div>
            </Field>
            <p className="text-sm font-medium pt-2">Intra-State: one-way litres from Port Harcourt to each LGA</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-2">
              {RIVERS_LGAS.map((lga) => {
                const key = `fuel_litres_lga:${lga}`;
                return (
                  <div key={key} className="flex items-center justify-between gap-2">
                    <label className="text-sm truncate" htmlFor={key}>{lga}</label>
                    <div className="relative w-24 shrink-0">
                      <input id={key} className={`${inputCls} pr-7`} inputMode="decimal" value={values[key] ?? ''} onChange={(e) => set(key, e.target.value)} placeholder="0" />
                      <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">L</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          <details className="pt-3 border-t border-border">
            <summary className="text-sm font-medium cursor-pointer">Inter-State: one-way litres from Port Harcourt to each state</summary>
            <p className="text-xs text-muted-foreground mt-2">
              One-way only; the system doubles it for the return and adds the daily allowance. Leave blank to hide the fueling
              option for that state.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-2 mt-3">
              {interstateStates.map(({ state }) => {
                const key = `fuel_litres_state:${state}`;
                return (
                  <div key={key} className="flex items-center justify-between gap-2">
                    <label className="text-sm truncate" htmlFor={key}>{state}</label>
                    <div className="relative w-24 shrink-0">
                      <input id={key} className={`${inputCls} pr-7`} inputMode="decimal" value={values[key] ?? ''} onChange={(e) => set(key, e.target.value)} placeholder="0" />
                      <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">L</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </details>
          <details className="pt-2 border-t border-border">
            <summary className="text-xs text-muted-foreground cursor-pointer">Fixed fuel amounts (fallback when litres are not set)</summary>
            <div className="space-y-4 mt-3">{LEGACY_FUEL_FIELDS.map(renderPrice)}</div>
          </details>
        </Section>

        <Section icon={Plane} title="Airport Upgrade Pricing">
          <p className="text-xs text-muted-foreground">
            Amount the customer pays on top of their original ride. Leave blank or 0 to auto-calculate (airport rate − ride base price).
          </p>
          {UPGRADE_PRICE_FIELDS.map(renderPrice)}
        </Section>

        <Section icon={Route} title="Service Areas">
          <ServiceAreasManager />
        </Section>

        <Section icon={MapPin} title="Multi-day Interstate Rates (per day)">
          <InterstateRatesManager />
        </Section>

        <Section icon={PackagePlus} title="Ride Add-ons">
          <AddOnsManager />
        </Section>

        <Section icon={Building2} title="Individual & Business Controls">
          <SettingSwitch
            settingKey="allow_business_registration"
            label="New Business Registrations"
            desc="Allow new business accounts to be created, at sign-up or by adding business details to an existing account"
            offNote="Off: new business sign-ups are refused. Existing business accounts and their staff keep working."
          />
          <SettingSwitch
            settingKey="require_email_verification"
            label="Require Email Verification"
            desc="Customers who sign up with a password must confirm their email before they can sign in and book"
            offNote="Off: customers can sign in and book before confirming their email. Drivers must still verify."
          />
        </Section>

<Section icon={Bell} title="Notifications">
  {[
    { key: "newBookingAlerts", label: "New Booking Alerts", desc: "Email and in-app notifications" },
    { key: "paymentAlerts", label: "Payment Alerts", desc: "Notify on successful or failed payments" },
    { key: "supportAlerts", label: "Support Ticket Alerts", desc: "Get notified on new support requests" },
    { key: "driverVerificationAlerts", label: "Driver Verification Alerts", desc: "On successful onboarding of new drivers" },
  ].map(({ key, label, desc }) => (
    <div key={key} className="flex items-start justify-between gap-3 py-2">
      <div>
        <p className="text-sm font-medium">{label}</p>
        <p className="text-xs text-muted-foreground mt-0.5">{desc}</p>
      </div>
      <Switch
        checked={notifSettings[key as keyof typeof notifSettings]}
        onCheckedChange={(v) => updateNotif(key, v)}
      />
    </div>
  ))}
</Section>

        <Section icon={Shield} title="Security">
          <div className="flex items-center justify-between gap-3 py-2">
            <div>
              <p className="text-sm font-medium">Profile, password and two-step verification</p>
              <p className="text-xs text-muted-foreground mt-0.5">Set up Google Authenticator or email codes for your own account</p>
            </div>
            <Button variant="outline" size="sm" asChild><Link to="/account">Open</Link></Button>
          </div>
          <div className="flex items-center justify-between gap-3 py-2">
            <p className="text-sm font-medium">Dashboard tour</p>
            <WalkthroughTrigger />
          </div>
          <Field label="Session Timeout">
  <select
    className={inputCls}
    value={sessionTimeout}
    onChange={e => {
      setSessionTimeout(e.target.value);
      // Store in localStorage so auth can read it
      localStorage.setItem('admin_session_timeout_minutes', e.target.value);
    }}
  >
    <option value="30">30 minutes</option>
    <option value="60">1 hour</option>
    <option value="480">8 hours</option>
  </select>
</Field>
        </Section>
      </div>
    </div>
  );
};

export default Settings;