import React from "react";
import { ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { ShieldCheck } from "lucide-react-native";
import { Text } from "../../components/AppText";
import { SecurityService, TwoFactorMethod } from "@/api/security.service";
import { useSignInFlow } from "@/hooks/useSignInFlow";
import { CodeEntry } from "@/src/ui/CodeEntry";
import { thisDevice } from "@/src/utils/deviceAuth";
import { showToast } from "../utils/toast";

export default function TwoFactorScreen() {
  const router = useRouter();
  const { challenge, methods, email, days } = useLocalSearchParams<{
    challenge: string; methods: string; email: string; days: string;
  }>();
  const { finishSignIn } = useSignInFlow();
  const everyDays = Number(days);

  const startAgain = () => router.replace("/(auth)/sign-in");

  const expiredToSignIn = (err: any) => {
    if (err?.response?.data?.code === "CHALLENGE_EXPIRED") {
      showToast.info("Please sign in again", "That sign-in took too long.");
      startAgain();
    }
    throw err;
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.headerBar} />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <ShieldCheck size={36} color="#E4C77B" />
        <Text style={styles.title}>Two-Step Verification</Text>
        <CodeEntry
          methods={methods.split(",") as TwoFactorMethod[]}
          email={email}
          sendEmailCode={() => SecurityService.sendSignInCode(challenge).catch(expiredToSignIn)}
          onSubmit={async (code) => {
            const data = await SecurityService.verifySignIn(challenge, code, await thisDevice()).catch(expiredToSignIn);
            await finishSignIn(data);
          }}
        />
        <Text style={styles.note}>
          {everyDays > 0
            ? `You will not be asked again on this phone for ${everyDays} day${everyDays === 1 ? "" : "s"}. You can change this under Account > Security.`
            : "You are asked for a code at every sign-in. You can change this under Account > Security."}
        </Text>
        <TouchableOpacity onPress={startAgain} style={{ alignItems: "center", padding: 12 }}>
          <Text style={{ color: "#6B7280", fontSize: 14 }}>Back to Sign In</Text>
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#FFFFFF" },
  headerBar: { height: 70, backgroundColor: "#0B1B2B", borderBottomLeftRadius: 20, borderBottomRightRadius: 20 },
  content: { padding: 24 },
  title: { fontSize: 24, fontWeight: "600", color: "#111827", marginTop: 12, marginBottom: 8 },
  note: { fontSize: 12, lineHeight: 18, color: "#6B7280", textAlign: "center", marginTop: 16 },
});
