// "Continue as ..." on the sign-in screen, for accounts that have fingerprint or
// face sign-in on this phone. Shows the last one used; the rest are in a sheet
// that slides up. Shows nothing if there are none.
import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Image, Modal, Platform, Pressable, ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";
import { ChevronRight, Fingerprint, Users, X } from "lucide-react-native";
import { Text } from "../../components/AppText";
import { useSignInFlow } from "@/hooks/useSignInFlow";
import { biometricName, canUseBiometrics, forgetAccount, savedAccounts, takeSignedOutFlag } from "../utils/deviceAuth";
import { initialsOf, SavedAccount } from "../utils/savedAccounts";

export function SavedAccounts() {
  const { signInWithBiometrics } = useSignInFlow();
  const [accounts, setAccounts] = useState<SavedAccount[]>([]);
  const [method, setMethod] = useState("fingerprint");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  const signIn = useCallback(
    async (account: SavedAccount) => {
      setBusyId(account.id);
      try {
        await signInWithBiometrics(account);
        setAccounts(await savedAccounts()); // it may have been taken off the list
      } finally {
        setBusyId(null);
      }
    },
    [signInWithBiometrics],
  );

  useEffect(() => {
    const justSignedOut = takeSignedOutFlag();
    (async () => {
      if (!canUseBiometrics()) return;
      const list = await savedAccounts();
      setAccounts(list);
      setMethod(await biometricName());
      // With several accounts the person chooses first.
      if (list.length === 1 && !justSignedOut) await signIn(list[0]);
    })().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const remove = (account: SavedAccount) =>
    Alert.alert(
      `Remove ${account.name} from this phone?`,
      "The account itself is not deleted. You can still sign in to it with your password, Google or Apple.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: async () => {
            await forgetAccount(account.id);
            setAccounts(await savedAccounts());
          },
        },
      ],
    );

  // iOS can't show the face prompt or the loading box while the sheet is still closing.
  const chooseFromSheet = (account: SavedAccount) => {
    setSheetOpen(false);
    setTimeout(() => signIn(account), 400);
  };

  if (!accounts.length) return null;

  const row = (a: SavedAccount, onPress: (account: SavedAccount) => void) => (
    <View key={a.id} style={s.row}>
      <TouchableOpacity
        style={s.main}
        onPress={() => onPress(a)}
        disabled={!!busyId}
        accessibilityRole="button"
        accessibilityLabel={`Continue as ${a.name}, ${a.email}, with ${method}`}
      >
        {a.photo ? (
          <Image source={{ uri: a.photo }} style={s.photo} />
        ) : (
          <View style={[s.photo, s.initials]}>
            <Text style={s.initialsText}>{initialsOf(a.name)}</Text>
          </View>
        )}
        <View style={{ flex: 1 }}>
          <Text style={s.name} numberOfLines={1}>{`Continue as ${a.name}`}</Text>
          <Text style={s.email} numberOfLines={1}>{`${a.email}${a.business ? " · Business" : ""}`}</Text>
        </View>
        {busyId === a.id ? <ActivityIndicator color="#A76D3A" /> : <Fingerprint size={24} color="#A76D3A" />}
      </TouchableOpacity>
      <TouchableOpacity style={s.remove} onPress={() => remove(a)} disabled={!!busyId} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Remove ${a.name} from this phone`}>
        <X size={16} color="#9CA3AF" />
      </TouchableOpacity>
    </View>
  );

  const [latest, ...others] = accounts;
  return (
    <View style={s.wrap}>
      {row(latest, signIn)}

      {others.length > 0 && (
        <TouchableOpacity style={s.more} onPress={() => setSheetOpen(true)} disabled={!!busyId} accessibilityRole="button">
          <Users size={16} color="#A76D3A" />
          <Text style={s.moreText}>{`Switch account (${others.length} more)`}</Text>
          <ChevronRight size={16} color="#A76D3A" />
        </TouchableOpacity>
      )}

      <Modal transparent animationType="slide" visible={sheetOpen && others.length > 0} onRequestClose={() => setSheetOpen(false)}>
        <View style={s.overlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setSheetOpen(false)} accessibilityLabel="Close" />
          <View style={s.sheet}>
            <View style={s.sheetHeader}>
              <Text style={s.sheetTitle}>Choose an account</Text>
              <TouchableOpacity onPress={() => setSheetOpen(false)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close">
                <X size={20} color="#6B7280" />
              </TouchableOpacity>
            </View>
            <ScrollView showsVerticalScrollIndicator={false}>{others.map((a) => row(a, chooseFromSheet))}</ScrollView>
          </View>
        </View>
      </Modal>

      <View style={s.divider}>
        <View style={s.line} />
        <Text style={s.dividerText}>Or use another account</Text>
        <View style={s.line} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { marginBottom: 20 },
  row: { flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: "#E5E7EB", borderRadius: 14, marginBottom: 10 },
  main: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, paddingLeft: 12 },
  photo: { width: 40, height: 40, borderRadius: 20, backgroundColor: "#F3F4F6" },
  initials: { backgroundColor: "#0B1B2B", alignItems: "center", justifyContent: "center" },
  initialsText: { color: "#E4C77B", fontSize: 14, fontWeight: "700" },
  name: { fontSize: 14, fontWeight: "700", color: "#111827" },
  email: { fontSize: 12, color: "#6B7280", marginTop: 2 },
  remove: { padding: 12 },
  more: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 8 },
  moreText: { fontSize: 13, fontWeight: "600", color: "#A76D3A" },
  overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "flex-end" },
  sheet: {
    backgroundColor: "#FFF", borderTopLeftRadius: 24, borderTopRightRadius: 24,
    padding: 24, paddingBottom: Platform.OS === "ios" ? 44 : 28, maxHeight: "70%",
  },
  sheetHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 20 },
  sheetTitle: { fontSize: 17, fontWeight: "700", color: "#0B1B2B" },
  divider: { flexDirection: "row", alignItems: "center", marginTop: 10 },
  line: { flex: 1, height: 1, backgroundColor: "#E5E7EB" },
  dividerText: { marginHorizontal: 15, color: "#6B7280", fontSize: 12 },
});
