// Staff join their company with the 8-character code from the invite email.
import React, { useCallback, useState } from "react";
import { ActivityIndicator, ScrollView, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useFocusEffect } from "expo-router";
import { Building2, KeyRound } from "lucide-react-native";
import { Text } from "../../components/AppText";
import { AppHeader } from "@/src/ui/AppHeader";
import { FormInput } from "@/src/ui/FormInput";
import { PrimaryButton } from "@/src/ui/PrimaryButton";
import { InfoBanner } from "@/src/ui/InfoBanner";
import { BusinessService, Invitation } from "@/api/business.service";
import { useBusiness } from "@/hooks/useBusiness";
import { showToast } from "@/app/utils/toast";
import { ROLE_DESCRIPTION, ROLE_LABEL, apiError, fmtDate, useBusinessStyles } from "@/src/ui/business/BusinessUI";

const CODE_ALPHABET = /[^ABCDEFGHJKMNPQRSTUVWXYZ23456789]/g;

export default function BusinessJoinScreen() {
  const { styles, colors } = useBusinessStyles();
  const { refresh } = useBusiness();
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [invites, setInvites] = useState<Invitation[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const respond = async (inv: Invitation, accept: boolean) => {
    setBusyId(inv.id);
    try {
      if (accept) {
        const res = await BusinessService.acceptInvitation(inv.id);
        await refresh();
        showToast.success("Welcome aboard", res.message);
        router.back();
      } else {
        await BusinessService.declineInvitation(inv.id);
        setInvites((list) => list.filter((i) => i.id !== inv.id));
        showToast.info("Invitation declined");
      }
    } catch (e) {
      showToast.error(accept ? "Could not join" : "Could not decline", apiError(e));
    } finally {
      setBusyId(null);
    }
  };

  useFocusEffect(
    useCallback(() => {
      BusinessService.invitations()
        .then(setInvites)
        .catch(() => setInvites([]))
        .finally(() => setLoading(false));
    }, []),
  );

  const onChange = (v: string) => setCode(v.toUpperCase().replace(CODE_ALPHABET, "").slice(0, 8));

  const join = async () => {
    if (code.length !== 8) {
      showToast.error("Invalid code", "Invitation codes are 8 characters long.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await BusinessService.join(code);
      await refresh();
      showToast.success("Welcome aboard", res.message);
      router.back();
    } catch (e) {
      showToast.error("Could not join", apiError(e, "Check the code and try again."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView edges={["top"]} style={styles.root}>
      <AppHeader title="Join a Company" showBack />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {invites.length > 0 && (
          <Text style={[styles.cardSub, { marginBottom: 8 }]}>
            You have {invites.length === 1 ? "an invitation" : "invitations"} below — accept with one tap, or enter a code.
          </Text>
        )}
        <Text style={styles.sectionTitle}>Enter your invitation code</Text>
        <Text style={styles.cardSub}>
          Your company administrator sent the code to your email. Sign in with that same email address to use it.
        </Text>
        <View style={{ height: 16 }} />
        <FormInput
          label="Invitation code"
          placeholder="e.g. K7M2QX9P"
          value={code}
          onChangeText={onChange}
          autoCapitalize="characters"
          autoCorrect={false}
          maxLength={8}
          leftIcon={<KeyRound size={18} color={colors.textSecondary} />}
        />
        <PrimaryButton title="Join Company" onPress={join} loading={submitting} disabled={code.length !== 8} marginTop />

        <Text style={[styles.sectionTitle, { marginTop: 28 }]}>Pending invitations</Text>
        {loading ? (
          <ActivityIndicator color={colors.text} />
        ) : invites.length === 0 ? (
          <Text style={styles.cardSub}>No invitations for your email address yet.</Text>
        ) : (
          invites.map((inv) => (
            <View key={inv.id} style={styles.card}>
              <View style={styles.cardTop}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 1 }}>
                  <Building2 size={18} color={colors.text} />
                  <Text style={styles.cardTitle} numberOfLines={1}>{inv.business.companyName}</Text>
                </View>
                <Text style={styles.meta}>Expires {fmtDate(inv.inviteExpiresAt)}</Text>
              </View>
              <Text style={styles.cardSub}>
                {ROLE_LABEL[inv.role]}{inv.department ? ` · ${inv.department}` : ""} · invited by {inv.invitedBy.name}
              </Text>
              <Text style={[styles.meta, { marginTop: 6 }]}>{ROLE_DESCRIPTION[inv.role]}</Text>
              <View style={styles.actionRow}>
                <PrimaryButton
                  title="Decline"
                  variant="outline"
                  style={{ flex: 1, height: 44 }}
                  disabled={!!busyId}
                  onPress={() => respond(inv, false)}
                />
                <PrimaryButton
                  title="Accept"
                  style={{ flex: 1, height: 44 }}
                  loading={busyId === inv.id}
                  disabled={!!busyId}
                  onPress={() => respond(inv, true)}
                />
              </View>
            </View>
          ))
        )}

        <InfoBanner
          variant="info"
          text="Once you join, rides you schedule are recorded as company trips. Your administrator can see them, along with your department and any monthly limit."
        />
        <TouchableOpacity style={{ marginTop: 16, alignSelf: "center" }} onPress={() => router.back()}>
          <Text style={styles.cardSub}>Not now</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}
