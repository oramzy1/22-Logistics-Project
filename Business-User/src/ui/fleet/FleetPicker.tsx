// Car choice on the schedule screen. Shows only when the admin turns on
// "Customers choose their car" (Admin → Fleet). Without that, but with the
// availability check on, it shows a short notice when no car is free.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { CarFront, Clock } from "lucide-react-native";
import { Text } from "@/components/AppText";
import { useAppTheme } from "@/src/ui/useAppTheme";
import { radius, spacing } from "@/src/ui/theme";
import {
  FleetAvailability, FleetService, FleetSlot, FleetSpec, FleetUnit, TYPE_LABEL, formatSlot,
} from "@/api/fleet.service";

export type FleetChoice = { vehicleId?: string; spec?: FleetSpec };

type Props = {
  /** Null until the customer has picked a date and time. */
  slot: FleetSlot | null;
  value: FleetChoice;
  onChange: (c: FleetChoice) => void;
  /** Moves the pick-up to the suggested time. */
  onUseTime: (iso: string) => void;
};

const modelKey = (u: Pick<FleetUnit, "brand" | "model">) => `${u.brand} ${u.model}`;

export function FleetPicker({ slot, value, onChange, onUseTime }: Props) {
  const { colors } = useAppTheme();
  const s = styles(colors);
  const [cfg, setCfg] = useState<{ enforce: boolean; selection: boolean } | null>(null);
  const [data, setData] = useState<FleetAvailability | null>(null);
  const [loading, setLoading] = useState(false);
  const [type, setType] = useState<string | null>(null);
  const [model, setModel] = useState<string | null>(null);
  const slotKey = slot ? JSON.stringify(slot) : "";
  const seq = useRef(0);

  useEffect(() => {
    FleetService.config().then(setCfg).catch(() => setCfg({ enforce: false, selection: false }));
  }, []);

  useEffect(() => {
    if (!cfg?.enforce || !slot) return setData(null);
    const n = ++seq.current;
    setLoading(true);
    const t = setTimeout(() => {
      FleetService.availability(slot)
        .then((d) => n === seq.current && setData(d))
        .catch(() => n === seq.current && setData(null))
        .finally(() => n === seq.current && setLoading(false));
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg?.enforce, slotKey]);

  const units = data?.units ?? [];
  const types = useMemo(() => [...new Set(units.map((u) => u.type))], [units]);
  const ofType = units.filter((u) => u.type === type);
  const models = useMemo(() => [...new Set(ofType.map(modelKey))], [ofType]);
  const shown = ofType.filter((u) => modelKey(u) === model);

  // A chosen car that is no longer free at the new time is let go.
  useEffect(() => {
    if (value.vehicleId && data?.units && !data.units.find((u) => u.id === value.vehicleId)?.free) onChange({ spec: value.spec });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);

  if (!cfg?.enforce) return null;

  // Availability check only: a notice when nothing is free.
  if (!cfg.selection) {
    if (!data || data.available) return null;
    return <BusyNotice data={data} onUseTime={onUseTime} s={s} />;
  }

  const pickType = (t: string | null) => { setType(t); setModel(null); onChange(t ? { spec: { type: t } } : {}); };
  const pickModel = (m: string) => {
    const u = ofType.find((x) => modelKey(x) === m)!;
    setModel(m);
    onChange({ spec: { type: u.type, brand: u.brand, model: u.model } });
  };
  const pickUnit = (u: FleetUnit) => {
    if (!u.free) return;
    const spec = { type: u.type, brand: u.brand, model: u.model };
    onChange(value.vehicleId === u.id ? { spec } : { vehicleId: u.id, spec: { ...spec, color: u.color } });
  };
  const freeOf = (list: FleetUnit[]) => list.filter((u) => u.free).length;

  return (
    <View style={s.root}>
      <Text style={s.title}>Choose your car</Text>
      {!slot ? (
        <Text style={s.hint}>Pick a date and time first to see which cars are free.</Text>
      ) : loading && !data ? (
        <ActivityIndicator style={{ marginVertical: spacing.md }} />
      ) : units.length === 0 ? (
        <Text style={s.hint}>No cars to choose from right now. We'll assign one for you.</Text>
      ) : (
        <>
          <Text style={s.label}>Type</Text>
          <View style={s.chips}>
            <Chip label="Any car" active={!type} onPress={() => pickType(null)} s={s} />
            {types.map((t) => (
              <Chip key={t} label={`${TYPE_LABEL[t] ?? t} (${freeOf(units.filter((u) => u.type === t))} free)`}
                active={type === t} onPress={() => pickType(t)} s={s} />
            ))}
          </View>

          {type && (
            <>
              <Text style={s.label}>Model</Text>
              <View style={s.chips}>
                {models.map((m) => (
                  <Chip key={m} label={`${m} (${freeOf(ofType.filter((u) => modelKey(u) === m))} free)`}
                    active={model === m} onPress={() => pickModel(m)} s={s} />
                ))}
              </View>
            </>
          )}

          {model && (
            <>
              <Text style={s.label}>Car (optional)</Text>
              <Text style={s.hint}>Leave unselected and we'll give you any free {model}.</Text>
              <View style={s.grid}>
                {shown.map((u) => {
                  const picked = value.vehicleId === u.id;
                  return (
                    <Pressable key={u.id} onPress={() => pickUnit(u)} disabled={!u.free}
                      style={[s.unit, picked && s.unitPicked, !u.free && s.unitBusy]}>
                      <CarFront size={20} color={u.free ? colors.text : colors.muted} />
                      <Text style={[s.unitTitle, !u.free && s.dim]}>{u.color} {u.model}</Text>
                      <Text style={[s.unitSub, !u.free && s.dim]}>
                        {u.code}{u.year ? ` · ${u.year}` : ""}{u.seats ? ` · ${u.seats} seats` : ""}
                      </Text>
                      {u.free ? (
                        <Text style={s.free}>{picked ? "Selected" : "Free"}</Text>
                      ) : (
                        <View style={s.row}>
                          <Clock size={12} color={colors.muted} />
                          <Text style={s.busyText}>
                            {u.availableFrom ? `Available from ${formatSlot(u.availableFrom)}` : "Not available this day"}
                          </Text>
                        </View>
                      )}
                    </Pressable>
                  );
                })}
              </View>
            </>
          )}

          {data && !loading && (() => {
            const pool = model ? shown : type ? ofType : units;
            return freeOf(pool) === 0 ? <BusyNotice data={data} onUseTime={onUseTime} s={s} /> : null;
          })()}
        </>
      )}
    </View>
  );
}

function BusyNotice({ data, onUseTime, s }: { data: FleetAvailability; onUseTime: (iso: string) => void; s: ReturnType<typeof styles> }) {
  return (
    <View style={s.notice}>
      <Text style={s.noticeTitle}>No cars free at this time</Text>
      <Text style={s.noticeText}>
        Every car is booked or on a trip around this time (including a{" "}
        {data.bufferMinutes ?? 60}-minute gap before and after each trip).
        {data.suggestedAt ? ` The earliest free time is ${formatSlot(data.suggestedAt)}.` : ""}
      </Text>
      {data.suggestedAt && (
        <Pressable onPress={() => onUseTime(data.suggestedAt!)} style={s.noticeBtn}>
          <Text style={s.noticeBtnText}>Use {formatSlot(data.suggestedAt)}</Text>
        </Pressable>
      )}
    </View>
  );
}

const Chip = ({ label, active, onPress, s }: { label: string; active: boolean; onPress: () => void; s: ReturnType<typeof styles> }) => (
  <Pressable onPress={onPress} style={[s.chip, active && s.chipActive]}>
    <Text style={[s.chipText, active && s.chipTextActive]}>{label}</Text>
  </Pressable>
);

const styles = (c: any) =>
  StyleSheet.create({
    root: { marginTop: spacing.lg },
    title: { fontSize: 16, fontWeight: "600", color: c.text, marginBottom: spacing.xs },
    label: { fontSize: 13, fontWeight: "700", color: c.text, marginTop: spacing.md, marginBottom: spacing.xs },
    hint: { fontSize: 12, color: c.muted, marginBottom: spacing.xs },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: c.border, backgroundColor: c.inputBg },
    chipActive: { backgroundColor: c.gold, borderColor: c.gold },
    chipText: { fontSize: 13, color: c.text },
    chipTextActive: { color: "#111827", fontWeight: "600" },
    grid: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: spacing.xs },
    unit: { width: "47%", padding: spacing.sm, borderRadius: radius.md, borderWidth: 1, borderColor: c.border, backgroundColor: c.card, gap: 3 },
    unitPicked: { borderColor: c.gold, borderWidth: 2 },
    unitBusy: { opacity: 0.45, backgroundColor: c.sectionBg },
    unitTitle: { fontSize: 14, fontWeight: "600", color: c.text, marginTop: 4 },
    unitSub: { fontSize: 11, color: c.muted },
    dim: { color: c.muted },
    free: { fontSize: 12, fontWeight: "600", color: c.success, marginTop: 2 },
    row: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 2 },
    busyText: { fontSize: 11, color: c.muted, flexShrink: 1 },
    notice: { marginTop: spacing.md, padding: spacing.md, borderRadius: radius.lg, borderWidth: 1, borderColor: "#FED7AA", backgroundColor: "#FFF7ED" },
    noticeTitle: { fontSize: 14, fontWeight: "700", color: "#9A3412" },
    noticeText: { fontSize: 13, color: "#7C2D12", marginTop: 4 },
    noticeBtn: { marginTop: spacing.sm, alignSelf: "flex-start", paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.md, backgroundColor: "#9A3412" },
    noticeBtnText: { color: "#FFFFFF", fontWeight: "600", fontSize: 13 },
  });
