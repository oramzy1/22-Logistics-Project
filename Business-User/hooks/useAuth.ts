// // src/hooks/useOAuth.ts
// import * as Google from 'expo-auth-session/providers/google';
// import * as AppleAuthentication from 'expo-apple-authentication';
// import * as WebBrowser from 'expo-web-browser';
// import { AuthService } from '@/api/auth.service';
// import { useAuth } from '@/context/AuthContext';
// import { useRouter } from 'expo-router';
// import { showToast } from '@/app/utils/toast';
// import { Platform } from 'react-native';
// import * as AuthSession from "expo-auth-session";

// WebBrowser.maybeCompleteAuthSession();

// const iosId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID
// const androidId = process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID || '986510137107-fj6gotsvndl794i6rj3aqu4achgspmhk.apps.googleusercontent.com'
// const clientId = process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID

// console.log('ios:', iosId, 'android:', androidId, 'web:', clientId)

// export function useOAuth(appType: 'user-app' | 'driver-app') {
//   const { setAuthData, refreshUser } = useAuth();
//   const router = useRouter();

//     const redirectUri = AuthSession.makeRedirectUri({
//     native: Platform.select({
//       ios: "com.vendoramarketplace.logistics:/oauthredirect",
//       android: "com.vendoramarketplace.logistics:/oauthredirect",
//     }),
//     // useProxy: false,
//   });

//   const [_, googleResponse, googlePromptAsync] = Google.useAuthRequest({
//     clientId: clientId,
//     iosClientId: iosId,
//     androidClientId: androidId,
//     redirectUri: redirectUri,
//     scopes: ['profile', 'email'],
//   });

//  const handleOAuthSuccess = async (
//   token: string,
//   user: any,
//   flags: { needsLicenseUpload: boolean; needsBusinessProfile: boolean }
// ) => {
//   await setAuthData(token, user);
//   await refreshUser();

//   if (flags.needsBusinessProfile && appType === 'user-app') {
//     router.replace('/(auth)/complete-business-profile')
//   } else {
//     router.replace('/(tabs)');
//   }
// };

//   const signInWithGoogle = async () => {
//     try {
//       const result = await googlePromptAsync();
//       if (result.type !== 'success') return;

//       const { id_token } = result.params;
//       const data = await AuthService.googleAuth({ idToken: id_token, appType });
//       showToast.success('Signed in with Google!');
//       await handleOAuthSuccess(data.token, data.user, data.needsProfileCompletion);
//     } catch (err: any) {
//       showToast.error(err?.response?.data?.message || 'Google sign-in failed');
//     }
//   };

//   const signInWithApple = async () => {
//     if (Platform.OS !== 'ios') return;
//     try {
//       const credential = await AppleAuthentication.signInAsync({
//         requestedScopes: [
//           AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
//           AppleAuthentication.AppleAuthenticationScope.EMAIL,
//         ],
//       });
//       const data = await AuthService.appleAuth({
//         identityToken: credential.identityToken!,
//         fullName: credential.fullName,
//         appType,
//       });
//       showToast.success('Signed in with Apple!');
//       await handleOAuthSuccess(data.token, data.user, data.needsProfileCompletion);
//     } catch (err: any) {
//       if (err.code !== 'ERR_CANCELED') {
//         showToast.error(err?.response?.data?.message || 'Apple sign-in failed');
//       }
//     }
//   };

//   return { signInWithGoogle, signInWithApple };
// }

// src/hooks/useOAuth.ts// src/hooks/useOAuth.ts
import {
  GoogleSignin,
  statusCodes,
} from "@react-native-google-signin/google-signin";
import * as AppleAuthentication from "expo-apple-authentication";
import { AuthService } from "@/api/auth.service";
import { useAuth } from "@/context/AuthContext";
import { useRouter } from "expo-router";
import { offerBiometrics, useSignInFlow } from "@/hooks/useSignInFlow";
import { showToast } from "@/app/utils/toast";
import { Alert, Platform } from "react-native";
import { useLoading } from "@/context/LoadingContext";

const iosId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
const androidId =
  process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID ||
  "986510137107-fj6gotsvndl794i6rj3aqu4achgspmhk.apps.googleusercontent.com";
const clientId = process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID;

GoogleSignin.configure({
  iosClientId: iosId,
  webClientId: clientId,
  offlineAccess: false,
  scopes: ["profile", "email"],
});

interface OAuthOptions {
  appType: "user-app" | "driver-app";
  // Only set on registration screens - omit on sign-in screen
  role?: "INDIVIDUAL" | "BUSINESS" | "DRIVER";
  // Derived automatically: if role is provided → 'register', else → 'signin'
}

export function useOAuth({ appType, role }: OAuthOptions) {
  const { showLoading, hideLoading } = useLoading();
  const { setAuthData, refreshUser } = useAuth();
  const router = useRouter();
  const { openTwoFactor } = useSignInFlow();

  // If a role was explicitly passed, we're on a registration screen
  const mode: "signin" | "register" = role ? "register" : "signin";

  const handleOAuthSuccess = async (
    token: string,
    user: any,
    flags: { needsLicenseUpload: boolean; needsBusinessProfile: boolean },
  ) => {
    await setAuthData(token, user);
    await refreshUser();
    if (mode === "signin") setTimeout(() => offerBiometrics(user).catch(() => {}), 1200);

    if (flags.needsLicenseUpload && appType === "driver-app") {
      return null;
    } else if (flags.needsBusinessProfile && appType === "user-app") {
      router.replace("/(auth)/complete-business-profile");
    } else {
      router.replace("/(tabs)");
    }
  };

  const signInWithGoogle = async () => {
    showLoading("Please Wait...");
    try {
      if (Platform.OS === "android") {
        await GoogleSignin.hasPlayServices({
          showPlayServicesUpdateDialog: true,
        });

        // Force the account picker ONLY on Android to avoid breaking the iOS sheet!
        await GoogleSignin.signOut();
      }
      const userInfo = await GoogleSignin.signIn();
      console.log("Full userInfo:", JSON.stringify(userInfo, null, 2));
      if (userInfo.type !== "success") return;
      const idToken = userInfo.data?.idToken;
      if (!idToken) {
        showToast.error("No token received from Google");
        return;
      }

      const data = await AuthService.googleAuth({
        idToken,
        appType,
        role,
        mode,
      });
      showToast.success(
        mode === "register" ? "Account created" : "Login successful",
        mode === "register" ? "Welcome to 22 Logistics." : "Welcome back.",
      );
      await handleOAuthSuccess(data.token, data.user, {
        needsLicenseUpload: data.needsLicenseUpload ?? false,
        needsBusinessProfile: data.needsBusinessProfile ?? false,
      });
    } catch (err: any) {
      if (openTwoFactor(err)) return;
      if (err.code === statusCodes.SIGN_IN_CANCELLED) return;
      if (err.code === statusCodes.IN_PROGRESS) return;
      if (err.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
        Alert.alert("Google Sign-In", "Google Play Services not available.");
        return;
      }
      console.error(
        "Google sign-in full error:",
        JSON.stringify(
          {
            code: err.code,
            message: err.message,
            response: err?.response?.data,
            status: err?.response?.status,
          },
          null,
          2,
        ),
      );
      const message = err?.response?.data?.message || "Google sign-in failed";
      showToast.error(message);
      if (err?.response?.status === 404) {
        await GoogleSignin.signOut(); // Ensure we sign out from Google if user not found in our system
        router.replace("/(auth)/register-individual");
      }
    } finally {
      hideLoading();
    }
  };

  const signInWithApple = async () => {
    showLoading("Please Wait...");
    if (Platform.OS !== "ios") return;
    try {
      const credential = await AppleAuthentication.signInAsync({
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
        ],
      });
      if (!credential.identityToken) {
        showToast.error("No token received from Apple");
        return;
      }

      const data = await AuthService.appleAuth({
        identityToken: credential.identityToken,
        fullName: credential.fullName,
        appType,
        role,
        mode,
      });
      showToast.success(
        mode === "register" ? "Account created" : "Login successful",
        mode === "register" ? "Welcome to 22 Logistics." : "Welcome back.",
      );
      await handleOAuthSuccess(data.token, data.user, {
        needsLicenseUpload: data.needsLicenseUpload ?? false,
        needsBusinessProfile: data.needsBusinessProfile ?? false,
      });
    } catch (err: any) {
      if (openTwoFactor(err)) return;
      if (err.code === "ERR_CANCELED") return;
      const message = err?.response?.data?.message || "Apple sign-in failed";
      showToast.error(message);
      if (err?.response?.status === 404) {
        router.replace("/(auth)/register-individual");
      }
    } finally {
      hideLoading();
    }
  };

  return { signInWithGoogle, signInWithApple };
}
