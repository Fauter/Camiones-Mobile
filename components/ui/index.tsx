// ============================================================
// TruckLog Mobile — Reusable UI Components
// Industrial modern design system — v2
// ============================================================

import React, { useEffect, useRef } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  Animated,
  type TextInputProps,
  type ViewStyle,
} from "react-native";
import { useTheme } from "@/contexts/ThemeContext";

// ============================================================
// Input Component — Large, field-friendly inputs
// Supports ref forwarding + returnKeyType for keyboard chaining
// ============================================================

interface InputProps extends TextInputProps {
  label: string;
  error?: string;
  containerStyle?: ViewStyle;
}

export const Input = React.forwardRef<TextInput, InputProps>(
  ({ label, error, containerStyle, style: externalStyle, ...props }, ref) => {
    const { isDark } = useTheme();

    return (
      <View style={[{ marginBottom: 16 }, containerStyle]}>
        {label ? (
          <Text
            style={{
              fontSize: 13,
              fontWeight: "600",
              color: isDark ? "#94A3B8" : "#475569",
              marginBottom: 6,
              textTransform: "uppercase",
              letterSpacing: 0.5,
            }}
          >
            {label}
          </Text>
        ) : null}
        <TextInput
          ref={ref}
          placeholderTextColor={isDark ? "#4A5568" : "#A0AEC0"}
          numberOfLines={props.multiline ? undefined : 1}
          scrollEnabled={props.multiline ? undefined : false}
          multiline={props.multiline || false}
          style={[
            {
              backgroundColor: isDark ? "#1A1F2E" : "#F1F5F9",
              borderWidth: 1,
              borderColor: error
                ? "#EF4444"
                : isDark
                ? "#2D3548"
                : "#E2E8F0",
              borderRadius: 12,
              paddingHorizontal: 16,
              paddingVertical: 16,
              fontSize: 16,
              color: isDark ? "#F1F5F9" : "#0F172A",
              includeFontPadding: false,
              textAlignVertical: props.multiline ? "top" : "center",
            },
            externalStyle,
          ]}
          {...props}
        />
        {error ? (
          <Text
            style={{
              color: "#EF4444",
              fontSize: 12,
              marginTop: 4,
              marginLeft: 4,
            }}
          >
            {error}
          </Text>
        ) : null}
      </View>
    );
  }
);

// ============================================================
// Button Component — Primary action button
// ============================================================

interface ButtonProps {
  title: string;
  onPress: () => void;
  variant?: "primary" | "secondary" | "danger" | "outline" | "ghost";
  loading?: boolean;
  disabled?: boolean;
  icon?: React.ReactNode;
  style?: ViewStyle;
  fullWidth?: boolean;
}

export function Button({
  title,
  onPress,
  variant = "primary",
  loading = false,
  disabled = false,
  icon,
  style,
  fullWidth = true,
}: ButtonProps) {
  const { isDark } = useTheme();

  const getColors = () => {
    switch (variant) {
      case "primary":
        return {
          bg: "#2563EB",
          text: "#FFFFFF",
          border: "#2563EB",
        };
      case "secondary":
        return {
          bg: isDark ? "#232A3B" : "#E2E8F0",
          text: isDark ? "#F1F5F9" : "#0F172A",
          border: isDark ? "#2D3548" : "#CBD5E1",
        };
      case "danger":
        return {
          bg: "#DC2626",
          text: "#FFFFFF",
          border: "#DC2626",
        };
      case "outline":
        return {
          bg: "transparent",
          text: isDark ? "#60A5FA" : "#2563EB",
          border: isDark ? "#60A5FA" : "#2563EB",
        };
      case "ghost":
        return {
          bg: "transparent",
          text: isDark ? "#94A3B8" : "#475569",
          border: "transparent",
        };
      default:
        return {
          bg: "#2563EB",
          text: "#FFFFFF",
          border: "#2563EB",
        };
    }
  };

  const colors = getColors();

  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled || loading}
      activeOpacity={0.7}
      style={[
        {
          backgroundColor: colors.bg,
          borderWidth: variant === "outline" ? 1.5 : 0,
          borderColor: colors.border,
          borderRadius: 12,
          paddingVertical: 15,
          paddingHorizontal: 24,
          alignItems: "center",
          justifyContent: "center",
          flexDirection: "row",
          gap: 8,
          opacity: disabled ? 0.5 : 1,
          width: fullWidth ? "100%" : undefined,
          minHeight: 52,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={colors.text} />
      ) : (
        <>
          {icon}
          <Text
            style={{
              color: colors.text,
              fontSize: 16,
              fontWeight: "700",
              letterSpacing: 0.3,
            }}
          >
            {title}
          </Text>
        </>
      )}
    </TouchableOpacity>
  );
}

// ============================================================
// Card Component — Elevated container
// ============================================================

interface CardProps {
  children: React.ReactNode;
  style?: ViewStyle;
}

export function Card({ children, style }: CardProps) {
  const { isDark } = useTheme();

  return (
    <View
      style={[
        {
          backgroundColor: isDark ? "#232A3B" : "#FFFFFF",
          borderRadius: 16,
          padding: 20,
          borderWidth: 1,
          borderColor: isDark ? "#2D3548" : "#E2E8F0",
          shadowColor: "#000",
          shadowOffset: { width: 0, height: 2 },
          shadowOpacity: isDark ? 0.3 : 0.08,
          shadowRadius: 8,
          elevation: 3,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

// ============================================================
// StatusBadge — Animated status indicators
// Supports: pending, sent, pending_send, open, closed
// ============================================================

interface StatusBadgeProps {
  status: "pending" | "sent" | "pending_send" | "open" | "closed";
}

export function StatusBadge({ status }: StatusBadgeProps) {
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const shouldPulse = status === "pending" || status === "pending_send" || status === "open";

  useEffect(() => {
    if (shouldPulse) {
      const pulse = Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, {
            toValue: 0.4,
            duration: 1200,
            useNativeDriver: true,
          }),
          Animated.timing(pulseAnim, {
            toValue: 1,
            duration: 1200,
            useNativeDriver: true,
          }),
        ])
      );
      pulse.start();
      return () => pulse.stop();
    } else {
      pulseAnim.setValue(1);
    }
  }, [shouldPulse]);

  const config = {
    pending: { bg: "rgba(245, 158, 11, 0.15)", color: "#F59E0B", label: "Pendiente" },
    sent: { bg: "rgba(16, 185, 129, 0.15)", color: "#10B981", label: "Enviado" },
    pending_send: { bg: "rgba(249, 115, 22, 0.15)", color: "#F97316", label: "Pend. Envío" },
    open: { bg: "rgba(59, 130, 246, 0.15)", color: "#3B82F6", label: "En curso" },
    closed: { bg: "rgba(16, 185, 129, 0.15)", color: "#10B981", label: "Cerrado" },
  };

  const c = config[status] || config.pending;

  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        backgroundColor: c.bg,
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 20,
        gap: 5,
      }}
    >
      <Animated.View
        style={{
          width: 6,
          height: 6,
          borderRadius: 3,
          backgroundColor: c.color,
          opacity: pulseAnim,
        }}
      />
      <Text
        style={{
          fontSize: 12,
          fontWeight: "600",
          color: c.color,
        }}
      >
        {c.label}
      </Text>
    </View>
  );
}

// ============================================================
// SectionTitle — Section headers
// ============================================================

interface SectionTitleProps {
  title: string;
  subtitle?: string;
}

export function SectionTitle({ title, subtitle }: SectionTitleProps) {
  const { isDark } = useTheme();

  return (
    <View style={{ marginBottom: 10 }}>
      <Text
        style={{
          fontSize: 18,
          fontWeight: "700",
          color: isDark ? "#F1F5F9" : "#0F172A",
          letterSpacing: 0.3,
        }}
      >
        {title}
      </Text>
      {subtitle ? (
        <Text
          style={{
            fontSize: 13,
            color: isDark ? "#64748B" : "#94A3B8",
            marginTop: 2,
          }}
        >
          {subtitle}
        </Text>
      ) : null}
    </View>
  );
}

// ============================================================
// Divider
// ============================================================

export function Divider() {
  const { isDark } = useTheme();

  return (
    <View
      style={{
        height: 1,
        backgroundColor: isDark ? "#2D3548" : "#E2E8F0",
        marginVertical: 12,
      }}
    />
  );
}
