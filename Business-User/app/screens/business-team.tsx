// Owner / administrators invite staff, set roles, departments and monthly limits.
import React, { useCallback, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect } from "expo-router";
import { Mail, Pencil, RefreshCw, Trash2, UserPlus, Users, PauseCircle, PlayCircle } from "lucide-react-native";
import { Text } from "../../components/AppText";
import { AppHeader } from "@/src/ui/AppHeader";
import { FormInput } from "@/src/ui/FormInput";
import { PrimaryButton } from "@/src/ui/PrimaryButton";
import { BusinessService, Member, MemberRole } from "@/api/business.service";
import { useBusiness } from "@/hooks/useBusiness";
import { showToast } from "@/app/utils/toast";
import {
  Badge, ROLE_DESCRIPTION, ROLE_LABEL, apiError, fmtDate, naira, useBusinessStyles,
} from "@/src/ui/business/BusinessUI";

type Draft = { name: string; email: string; role: MemberRole; department: string; limit: string };
const EMPTY: Draft = { name: "", email: "", role: "STAFF", department: "", limit: "" };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function BusinessTeamScreen() {
  const { styles, colors } = useBusinessStyles();
  const { business } = useBusiness();
  const isOwner = business?.role === "OWNER";
  const [members, setMembers] = useState<Member[]>([]);
  const [departments, setDepartments] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [showInvite, setShowInvite] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await BusinessService.members();
      setMembers(res.members);
      setDepartments(res.departments);
    } catch (e) {
      showToast.error("Failed to load team", apiError(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const roles: MemberRole[] = isOwner ? ["ADMIN", "MANAGER", "STAFF"] : ["MANAGER", "STAFF"];
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  const parseLimit = (): number | null | undefined => {
    const raw = draft.limit.replace(/[,\s₦]/g, "");
    if (!raw) return null;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : undefined;
  };

  const openInvite = () => {
    setEditingId(null);
    setDraft(EMPTY);
    setShowInvite(true);
  };

  const openEdit = (m: Member) => {
    setShowInvite(false);
    setEditingId(m.id);
    setDraft({
      name: m.name,
      email: m.email,
      role: m.role,
      department: m.department ?? "",
      limit: m.monthlyLimit ? String(m.monthlyLimit) : "",
    });
  };

  const submitInvite = async () => {
    if (draft.name.trim().length < 2) return showToast.error("Enter the staff member's name");
    if (!EMAIL_RE.test(draft.email.trim())) return showToast.error("Enter a valid email address");
    const monthlyLimit = parseLimit();
    if (monthlyLimit === undefined) return showToast.error("Monthly limit must be a positive amount");
    setSaving(true);
    try {
      const res = await BusinessService.invite({
        name: draft.name.trim(),
        email: draft.email.trim(),
        role: draft.role,
        department: draft.department.trim() || undefined,
        monthlyLimit,
      });
      showToast.success("Invitation sent", res.message);
      setShowInvite(false);
      setDraft(EMPTY);
      load();
    } catch (e) {
      showToast.error("Could not invite", apiError(e));
    } finally {
      setSaving(false);
    }
  };

  const submitEdit = async (m: Member) => {
    const monthlyLimit = parseLimit();
    if (monthlyLimit === undefined) return showToast.error("Monthly limit must be a positive amount");
    setSaving(true);
    try {
      await BusinessService.updateMember(m.id, {
        role: draft.role,
        department: draft.department.trim() || null,
        monthlyLimit,
      });
      showToast.success("Saved");
      setEditingId(null);
      load();
    } catch (e) {
      showToast.error("Could not save", apiError(e));
    } finally {
      setSaving(false);
    }
  };

  const run = async (id: string, fn: () => Promise<{ message: string }>) => {
    setBusyId(id);
    try {
      const res = await fn();
      showToast.success(res.message);
      load();
    } catch (e) {
      showToast.error("Action failed", apiError(e));
    } finally {
      setBusyId(null);
    }
  };

  const toggleSuspend = (m: Member) => {
    const suspend = m.status === "ACTIVE";
    Alert.alert(
      suspend ? "Suspend access?" : "Restore access?",
      suspend
        ? `${m.name} won't be able to schedule company rides until restored.`
        : `${m.name} will be able to schedule company rides again.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: suspend ? "Suspend" : "Restore",
          style: suspend ? "destructive" : "default",
          onPress: () => run(m.id, () => BusinessService.updateMember(m.id, { status: suspend ? "SUSPENDED" : "ACTIVE" })),
        },
      ],
    );
  };

  const remove = (m: Member) =>
    Alert.alert(
      m.status === "INVITED" ? "Cancel invitation?" : "Remove from company?",
      m.status === "INVITED"
        ? `The code sent to ${m.email} will stop working.`
        : `${m.name} will lose access. Their past company schedules stay in your records.`,
      [
        { text: "Keep", style: "cancel" },
        { text: "Remove", style: "destructive", onPress: () => run(m.id, () => BusinessService.removeMember(m.id)) },
      ],
    );

  const canManage = (m: Member) =>
    !!business?.permissions.manageTeam && m.id !== business.memberId && (isOwner || m.role !== "ADMIN");

  const form = (mode: "invite" | "edit", m?: Member) => (
    <View style={[styles.card, { borderColor: colors.gold }]}>
      <Text style={[styles.cardTitle, { marginBottom: 12 }]}>
        {mode === "invite" ? "Invite a staff member" : `Edit ${m?.name}`}
      </Text>
      {mode === "invite" && (
        <>
          <FormInput label="Full name" placeholder="e.g. Ada Okafor" value={draft.name} onChangeText={(v) => set({ name: v })} />
          <FormInput
            label="Work email"
            placeholder="name@company.com"
            value={draft.email}
            onChangeText={(v) => set({ email: v })}
            autoCapitalize="none"
            keyboardType="email-address"
            autoCorrect={false}
          />
        </>
      )}
      <Text style={[styles.statLabel, { marginTop: 4 }]}>Role</Text>
      <View style={styles.chipRow}>
        {roles.map((r) => (
          <TouchableOpacity key={r} style={[styles.chip, draft.role === r && styles.chipActive]} onPress={() => set({ role: r })}>
            <Text style={[styles.chipText, draft.role === r && styles.chipTextActive]}>{ROLE_LABEL[r]}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <Text style={[styles.meta, { marginTop: -6, marginBottom: 12 }]}>{ROLE_DESCRIPTION[draft.role]}</Text>
      <FormInput
        label={draft.role === "MANAGER" ? "Department (required for managers)" : "Department (optional)"}
        placeholder="e.g. Finance"
        value={draft.department}
        onChangeText={(v) => set({ department: v })}
      />
      {departments.length > 0 && (
        <View style={[styles.chipRow, { marginTop: -4 }]}>
          {departments.map((d) => (
            <TouchableOpacity key={d} style={[styles.chip, draft.department === d && styles.chipActive]} onPress={() => set({ department: d })}>
              <Text style={[styles.chipText, draft.department === d && styles.chipTextActive]}>{d}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
      <FormInput
        label="Monthly spending limit (optional)"
        placeholder="No limit"
        value={draft.limit}
        onChangeText={(v) => set({ limit: v.replace(/[^\d]/g, "") })}
        keyboardType="number-pad"
      />
      <View style={styles.actionRow}>
        <PrimaryButton
          title="Cancel"
          variant="outline"
          style={{ flex: 1 }}
          onPress={() => (mode === "invite" ? setShowInvite(false) : setEditingId(null))}
        />
        <PrimaryButton
          title={mode === "invite" ? "Send Invite" : "Save"}
          style={{ flex: 1 }}
          loading={saving}
          disabled={draft.role === "MANAGER" && !draft.department.trim()}
          onPress={() => (mode === "invite" ? submitInvite() : m && submitEdit(m))}
        />
      </View>
    </View>
  );

  const active = members.filter((m) => m.status !== "INVITED");
  const invited = members.filter((m) => m.status === "INVITED");

  const memberCard = (m: Member) => {
    if (editingId === m.id) return <View key={m.id}>{form("edit", m)}</View>;
    const expired = m.status === "INVITED" && m.inviteExpiresAt && new Date(m.inviteExpiresAt) < new Date();
    return (
      <View key={m.id} style={styles.card}>
        <View style={styles.cardTop}>
          <Text style={[styles.cardTitle, { flexShrink: 1 }]} numberOfLines={1}>{m.name}</Text>
          <Badge value={expired ? "CANCELLED" : m.status} label={expired ? "EXPIRED" : undefined} />
        </View>
        <Text style={styles.cardSub}>{m.email}</Text>
        <Text style={styles.cardSub}>
          {ROLE_LABEL[m.role]}
          {m.department ? ` · ${m.department}` : ""}
          {m.monthlyLimit ? ` · Limit ${naira(m.monthlyLimit)}/month` : ""}
        </Text>
        <Text style={[styles.meta, { marginTop: 4 }]}>
          {m.status === "INVITED"
            ? `Invited ${fmtDate(m.createdAt)} · expires ${fmtDate(m.inviteExpiresAt)}`
            : `Joined ${fmtDate(m.joinedAt)}`}
        </Text>
        {canManage(m) && (
          <View style={[styles.actionRow, { flexWrap: "wrap" }]}>
            {busyId === m.id ? (
              <ActivityIndicator color={colors.text} />
            ) : (
              <>
                <TouchableOpacity style={styles.linkBtn} onPress={() => openEdit(m)}>
                  <Pencil size={14} color={colors.text} />
                  <Text style={styles.linkBtnText}>Edit</Text>
                </TouchableOpacity>
                {m.status === "INVITED" ? (
                  <TouchableOpacity style={styles.linkBtn} onPress={() => run(m.id, () => BusinessService.resendInvite(m.id))}>
                    <RefreshCw size={14} color={colors.text} />
                    <Text style={styles.linkBtnText}>Resend code</Text>
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity style={styles.linkBtn} onPress={() => toggleSuspend(m)}>
                    {m.status === "ACTIVE" ? <PauseCircle size={14} color={colors.text} /> : <PlayCircle size={14} color={colors.text} />}
                    <Text style={styles.linkBtnText}>{m.status === "ACTIVE" ? "Suspend" : "Restore"}</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity style={styles.linkBtn} onPress={() => remove(m)}>
                  <Trash2 size={14} color="#B91C1C" />
                  <Text style={[styles.linkBtnText, { color: "#B91C1C" }]}>{m.status === "INVITED" ? "Cancel" : "Remove"}</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        )}
      </View>
    );
  };

  return (
    <SafeAreaView edges={["top"]} style={styles.root}>
      <AppHeader title="Team & Delegates" showBack />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {business?.permissions.manageTeam ? (
          <>
            {showInvite ? (
              form("invite")
            ) : (
              <PrimaryButton title="Invite Staff" onPress={openInvite} />
            )}
            <Text style={[styles.meta, { marginTop: 8, textAlign: "center" }]}>
              Staff receive an email with app download links and an 8-character code. Codes expire after 7 days.
            </Text>
          </>
        ) : null}

        {loading ? (
          <ActivityIndicator style={{ marginTop: 40 }} color={colors.text} />
        ) : members.length === 0 ? (
          <View style={styles.empty}>
            <Users size={48} color="#D1D5DB" />
            <Text style={styles.emptyText}>No staff yet</Text>
            <Text style={styles.emptySub}>Invite colleagues so they can schedule rides billed to your company.</Text>
          </View>
        ) : (
          <>
            {active.length > 0 && (
              <>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Users size={16} color={colors.text} />
                  <Text style={styles.sectionTitle}>Members ({active.length})</Text>
                </View>
                {active.map(memberCard)}
              </>
            )}
            {invited.length > 0 && (
              <>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Mail size={16} color={colors.text} />
                  <Text style={styles.sectionTitle}>Pending invitations ({invited.length})</Text>
                </View>
                {invited.map(memberCard)}
              </>
            )}
          </>
        )}
        {!showInvite && business?.permissions.manageTeam && members.length > 3 && (
          <TouchableOpacity style={[styles.linkBtn, { alignSelf: "center", marginTop: 8 }]} onPress={openInvite}>
            <UserPlus size={14} color={colors.text} />
            <Text style={styles.linkBtnText}>Invite another</Text>
          </TouchableOpacity>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
