import { Stack } from 'expo-router';

export default function ScreensLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="confirmation" />
      <Stack.Screen name="account-type" />
      <Stack.Screen name="sign-in" />
      <Stack.Screen name="register-individual" />
      <Stack.Screen name="register-business" />
      <Stack.Screen name="verify" />
      <Stack.Screen name="congratulations" />
      <Stack.Screen name="payment" />
      <Stack.Screen name="payment-success" />
      <Stack.Screen name="payment-failed" />
      <Stack.Screen name="payment-details" />
      <Stack.Screen name="support-tickets" />
      <Stack.Screen name="support-chat" />
      <Stack.Screen name="legal" />
      <Stack.Screen name="security" />
      <Stack.Screen name="business-join" />
      <Stack.Screen name="business-team" />
      <Stack.Screen name="business-schedules" />
      <Stack.Screen name="business-schedule-report" />
      <Stack.Screen name="business-usage" />
      <Stack.Screen name="business-reports" />
      <Stack.Screen name="business-invoices" />
    </Stack>
  );
}
