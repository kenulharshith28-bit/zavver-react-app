import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  Text,
  TextInput,
  type TextInputInstance,
  View,
} from "react-native";

import { mobileLogin } from "../src/services/authService";
import { styles } from "../src/styles/LoginScreen.styles";

type FocusedField =
  | "username"
  | "password"
  | null;

export default function LoginScreen() {
  const router = useRouter();
  const passwordInputRef = useRef<TextInputInstance>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [focusedField, setFocusedField] = useState<FocusedField>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleLogin() {
    if (loading) {
      return;
    }

    setError("");

    const cleanUsername = username.trim();

    if (!cleanUsername) {
      setError("Please enter your username.");
      return;
    }

    if (!password) {
      setError("Please enter your password.");
      return;
    }

    try {
      setLoading(true);

      await mobileLogin(
        cleanUsername,
        password,
      );

      router.replace("/home");
    } catch (loginError) {
      console.error(
        "Login error:",
        loginError,
      );

      setError(
        loginError instanceof Error
          ? loginError.message
          : "Unable to sign in.",
      );
    } finally {
      setLoading(false);
    }
  }

  const usernameHasError =
    Boolean(error) &&
    !username.trim();

  const passwordHasError =
    Boolean(error) &&
    !password;

  return (
    <LinearGradient
      colors={[
        "#f7fbff",
        "#edf7fc",
        "#f2f0ff",
      ]}
      locations={[
        0,
        0.45,
        1,
      ]}
      style={styles.page}
    >
      <View
        style={styles.decorationLayer}
      >
        <LinearGradient
          colors={[
            "rgba(0,208,196,0.16)",
            "rgba(77,137,216,0.05)",
          ]}
          style={[
            styles.decoration,
            styles.decorationOne,
          ]}
        />

        <LinearGradient
          colors={[
            "rgba(72,72,170,0.12)",
            "rgba(49,145,216,0.05)",
          ]}
          style={[
            styles.decoration,
            styles.decorationTwo,
          ]}
        />

        <View
          style={[
            styles.decoration,
            styles.decorationThree,
          ]}
        />
      </View>

      <SafeAreaView style={styles.safeArea}>
        <KeyboardAvoidingView
          behavior={
            Platform.OS === "ios"
              ? "padding"
              : undefined
          }
          style={styles.flex}
        >
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            keyboardDismissMode="none"
            keyboardShouldPersistTaps="handled"
            removeClippedSubviews={false}
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.container}>
              <View style={styles.brandSection}>
                <View style={styles.logoWrapper}>
                  <Image
                    accessibilityLabel="Zavvers Cleaning Services"
                    resizeMode="contain"
                    source={require("../assets/images/zavvers-logo.jpeg")}
                    style={styles.logo}
                  />
                </View>

                <Text style={styles.brandMessage}>
                  CLEANER SPACES - BRIGHTER TOMORROW
                </Text>
              </View>

              <View style={styles.card}>
                <View style={styles.heading}>
                  <Text style={styles.title}>
                    Welcome Back
                  </Text>

                  <Text style={styles.subtitle}>
                    Sign in to access your assigned jobs and manage your
                    workday.
                  </Text>
                </View>

                <View style={styles.form}>
                  {error ? (
                    <View
                      accessibilityRole="alert"
                      style={styles.errorBox}
                    >
                      <View style={styles.errorIcon}>
                        <Ionicons
                          color="#d83f4b"
                          name="alert-circle-outline"
                          size={15}
                        />
                      </View>

                      <Text style={styles.errorText}>
                        {error}
                      </Text>
                    </View>
                  ) : null}

                  <View style={styles.fieldGroup}>
                    <Text style={styles.label}>
                      Username
                    </Text>

                    <View
                      collapsable={false}
                      style={[
                        styles.inputWrapper,
                        focusedField === "username" &&
                          styles.inputWrapperFocused,
                        usernameHasError &&
                          styles.inputWrapperError,
                      ]}
                    >
                      <Ionicons
                        color="#61708d"
                        name="person-outline"
                        size={17}
                      />

                      <TextInput
                        accessibilityLabel="Username"
                        autoCapitalize="none"
                        autoComplete="username"
                        autoCorrect={false}
                        editable={!loading}
                        onBlur={() => setFocusedField(null)}
                        onChangeText={(value) => {
                          setUsername(value);

                          if (error) {
                            setError("");
                          }
                        }}
                        onFocus={() => setFocusedField("username")}
                        onSubmitEditing={() => passwordInputRef.current?.focus()}
                        placeholder="Enter your username"
                        placeholderTextColor="#9aa6b8"
                        returnKeyType="next"
                        style={styles.input}
                        submitBehavior="submit"
                        testID="login-username"
                        value={username}
                      />
                    </View>
                  </View>

                  <View style={styles.fieldGroup}>
                    <Text style={styles.label}>
                      Password
                    </Text>

                    <View
                      collapsable={false}
                      style={[
                        styles.inputWrapper,
                        focusedField === "password" &&
                          styles.inputWrapperFocused,
                        passwordHasError &&
                          styles.inputWrapperError,
                      ]}
                    >
                      <Ionicons
                        color="#61708d"
                        name="lock-closed-outline"
                        size={17}
                      />

                      <TextInput
                        accessibilityLabel="Password"
                        autoCapitalize="none"
                        autoComplete="current-password"
                        autoCorrect={false}
                        editable={!loading}
                        onBlur={() => setFocusedField(null)}
                        onChangeText={(value) => {
                          setPassword(value);

                          if (error) {
                            setError("");
                          }
                        }}
                        onFocus={() => setFocusedField("password")}
                        onSubmitEditing={() => void handleLogin()}
                        placeholder="Enter your password"
                        placeholderTextColor="#9aa6b8"
                        ref={passwordInputRef}
                        returnKeyType="done"
                        secureTextEntry={!showPassword}
                        spellCheck={false}
                        style={styles.input}
                        testID="login-password"
                        value={password}
                      />

                      <Pressable
                        accessibilityLabel={
                          showPassword
                            ? "Hide password"
                            : "Show password"
                        }
                        accessibilityRole="button"
                        disabled={loading}
                        onPress={() =>
                          setShowPassword((current) => !current)
                        }
                        style={({ pressed }) => [
                          styles.passwordToggle,
                          pressed &&
                            styles.passwordTogglePressed,
                          loading &&
                            styles.passwordToggleDisabled,
                        ]}
                      >
                        <Ionicons
                          color="#65738f"
                          name={
                            showPassword
                              ? "eye-off-outline"
                              : "eye-outline"
                          }
                          size={17}
                        />
                      </Pressable>
                    </View>
                  </View>

                  <Pressable
                    accessibilityRole="button"
                    disabled={loading}
                    onPress={() => void handleLogin()}
                    style={({ pressed }) => [
                      styles.submitWrapper,
                      pressed &&
                        !loading &&
                        styles.submitPressed,
                      loading &&
                        styles.submitDisabled,
                    ]}
                  >
                    <LinearGradient
                      colors={[
                        "#253468",
                        "#315eb1",
                      ]}
                      end={{
                        x: 1,
                        y: 1,
                      }}
                      start={{
                        x: 0,
                        y: 0,
                      }}
                      style={styles.submit}
                    >
                      {loading ? (
                        <ActivityIndicator
                          color="#ffffff"
                          size="small"
                        />
                      ) : (
                        <Ionicons
                          color="#ffffff"
                          name="log-in-outline"
                          size={17}
                        />
                      )}

                      <Text style={styles.submitText}>
                        {loading
                          ? "SIGNING IN..."
                          : "SIGN IN"}
                      </Text>
                    </LinearGradient>
                  </Pressable>
                </View>
              </View>

              <View style={styles.footer}>
                <Text style={styles.footerTitle}>
                  Zavvers Mobile Workforce
                </Text>

                <Text style={styles.footerText}>
                  Cleaner & Supervisor Access
                </Text>
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </LinearGradient>
  );
}
