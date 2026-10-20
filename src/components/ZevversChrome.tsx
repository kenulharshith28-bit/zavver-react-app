import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { usePathname, useRouter } from "expo-router";
import type { ComponentProps, PropsWithChildren, ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  type StyleProp,
  Text,
  View,
  type ViewStyle,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import { styles } from "../styles/ZevversChrome.styles";
import { colors } from "../styles/zavverTheme";
import { ZevversLogo } from "./ZevversLogo";

type IconName = ComponentProps<typeof Ionicons>["name"];

type HeaderProps = {
  title: string;
  subtitle?: string;
  showBack?: boolean;
  right?: ReactNode;
  titleInsetRight?: number;
  headingRight?: ReactNode;
  subtitlePill?: boolean;
  onBack?: () => void;
};

type ScreenProps = PropsWithChildren<
  HeaderProps & {
    scroll?: boolean;
    bottomNav?: boolean;
  }
>;

type NavItem = {
  label: string;
  route: "/home" | "/jobs" | "/availability" | "/history";
  icon: IconName;
};

const navItems: NavItem[] = [
  {
    label: "Home",
    route: "/home",
    icon: "home-outline",
  },
  {
    label: "Jobs",
    route: "/jobs",
    icon: "briefcase-outline",
  },
  {
    label: "Availability",
    route: "/availability",
    icon: "calendar-outline",
  },
  {
    label: "History",
    route: "/history",
    icon: "time-outline",
  },
];

export function AppHeader({
  title,
  subtitle,
  showBack,
  right,
  titleInsetRight,
  headingRight,
  subtitlePill = false,
  onBack,
}: HeaderProps) {
  const router = useRouter();

  return (
    <LinearGradient
      colors={[
        "#ffffff",
        "#ffffff",
        "#eaf8fb",
      ]}
      locations={[
        0,
        0.6,
        1,
      ]}
      style={styles.header}
    >
      <View style={styles.headerDecoration} />
      <View style={styles.topbar}>
        <Pressable
          accessibilityRole="button"
          onPress={showBack ? onBack ?? (() => router.back()) : undefined}
          style={styles.backButton}
        >
          {showBack ? (
            <>
              <Ionicons
                color={colors.navy}
                name="chevron-back"
                size={19}
              />
              <Text style={styles.backText}>Back</Text>
            </>
          ) : null}
        </Pressable>

        <View style={styles.logoWrap}>
          <ZevversLogo size="medium" />
        </View>

        <View style={styles.headerRight}>
          {right ?? (
            <Pressable
              accessibilityRole="button"
              style={styles.circleButton}
            >
              <Ionicons
                color={colors.navy}
                name="ellipsis-horizontal"
                size={22}
              />
            </Pressable>
          )}
        </View>
      </View>

      <View
        style={[
          styles.heading,
          titleInsetRight ? { paddingRight: titleInsetRight } : null,
        ]}
      >
        {headingRight || subtitlePill ? (
          <View style={styles.headingRow}>
            <View style={styles.headingMain}>
              <Text
                ellipsizeMode="tail"
                numberOfLines={2}
                style={[styles.headingTitle, styles.headingTitleCompact]}
              >
                {title}
              </Text>
              {subtitle ? (
                <Text style={subtitlePill ? styles.headingSubtitlePill : styles.headingSubtitle}>
                  {subtitle}
                </Text>
              ) : null}
            </View>
            {headingRight ? <View style={styles.headingStatus}>{headingRight}</View> : null}
          </View>
        ) : (
          <>
            <Text ellipsizeMode="tail" numberOfLines={1} style={styles.headingTitle}>
              {title}
            </Text>
            {subtitle ? <Text style={styles.headingSubtitle}>{subtitle}</Text> : null}
          </>
        )}
      </View>
    </LinearGradient>
  );
}

export function BottomNavigation() {
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();

  return (
    <View
      style={[
        styles.bottomNav,
        {
          paddingBottom: Math.max(insets.bottom, 10),
        },
      ]}
    >
      {navItems.map((item) => {
        const active = pathname === item.route || pathname.startsWith(`${item.route}/`);

        return (
          <Pressable
            accessibilityRole="button"
            key={item.route}
            onPress={() => {
              if (!active) {
                router.replace(item.route);
              }
            }}
            style={[
              styles.navItem,
              active && styles.navItemActive,
            ]}
          >
            <Ionicons
              color={active ? colors.surface : colors.navy}
              name={item.icon}
              size={18}
            />
            <Text
              style={[
                styles.navText,
                active && styles.navTextActive,
              ]}
            >
              {item.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function ZevversScreen({
  title,
  subtitle,
  showBack,
  right,
  headingRight,
  subtitlePill,
  onBack,
  scroll = true,
  bottomNav = false,
  children,
}: ScreenProps) {
  const content = (
    <>
      <AppHeader
        onBack={onBack}
        right={right}
        showBack={showBack}
        subtitle={subtitle}
        title={title}
        headingRight={headingRight}
        subtitlePill={subtitlePill}
      />
      {scroll ? (
        <ScrollView
          contentContainerStyle={[
            styles.screenContent,
            bottomNav && styles.screenContentWithNav,
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {children}
        </ScrollView>
      ) : (
        <View
          style={[
            styles.screenContent,
            bottomNav && styles.screenContentWithNav,
          ]}
        >
          {children}
        </View>
      )}
      {bottomNav ? <BottomNavigation /> : null}
    </>
  );

  return (
    <SafeAreaView
      edges={[
        "top",
      ]}
      style={styles.safeArea}
    >
      {content}
    </SafeAreaView>
  );
}

export function Card({ children, style }: PropsWithChildren<{ style?: StyleProp<ViewStyle> }>) {
  return (
    <View
      style={[
        styles.card,
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function GradientButton({
  label,
  icon,
  onPress,
  disabled,
  danger,
}: {
  label: string;
  icon?: IconName;
  onPress: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.gradientButtonWrap,
        disabled && styles.disabled,
      ]}
    >
      <LinearGradient
        colors={
          danger
            ? [
                "#d7654f",
                "#b84034",
              ]
            : [
                colors.navy,
                colors.blue,
              ]
        }
        style={styles.gradientButton}
      >
        {icon ? (
          <Ionicons
            color={colors.surface}
            name={icon}
            size={17}
          />
        ) : null}
        <Text style={styles.gradientButtonText}>{label}</Text>
      </LinearGradient>
    </Pressable>
  );
}

export function StatusPill({
  label,
  tone = "teal",
}: {
  label: string;
  tone?: "teal" | "purple" | "warning" | "danger" | "navy";
}) {
  return (
    <View
      style={[
        styles.pill,
        tone === "purple" && styles.pillPurple,
        tone === "warning" && styles.pillWarning,
        tone === "danger" && styles.pillDanger,
        tone === "navy" && styles.pillNavy,
      ]}
    >
      <View
        style={[
          styles.pillDot,
          tone === "purple" && styles.pillDotPurple,
          tone === "warning" && styles.pillDotWarning,
          tone === "danger" && styles.pillDotDanger,
          tone === "navy" && styles.pillDotNavy,
        ]}
      />
      <Text
        style={[
          styles.pillText,
          tone === "purple" && styles.pillTextPurple,
          tone === "warning" && styles.pillTextWarning,
          tone === "danger" && styles.pillTextDanger,
          tone === "navy" && styles.pillTextNavy,
        ]}
      >
        {label}
      </Text>
    </View>
  );
}

export function LoadingState({ label }: { label: string }) {
  return (
    <Card>
      <View style={styles.stateBox}>
        <ActivityIndicator color={colors.navy} />
        <Text style={styles.stateText}>{label}</Text>
      </View>
    </Card>
  );
}

export function EmptyState({
  title,
  subtitle,
  icon = "information-circle-outline",
}: {
  title: string;
  subtitle?: string;
  icon?: IconName;
}) {
  return (
    <Card>
      <View style={styles.stateBox}>
        <Ionicons
          color={colors.muted}
          name={icon}
          size={28}
        />
        <Text style={styles.emptyTitle}>{title}</Text>
        {subtitle ? <Text style={styles.stateText}>{subtitle}</Text> : null}
      </View>
    </Card>
  );
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <Card style={styles.errorCard}>
      <Text style={styles.errorText}>{message}</Text>
      {onRetry ? (
        <Pressable
          accessibilityRole="button"
          onPress={onRetry}
          style={styles.retryButton}
        >
          <Text style={styles.retryText}>Retry</Text>
        </Pressable>
      ) : null}
    </Card>
  );
}
