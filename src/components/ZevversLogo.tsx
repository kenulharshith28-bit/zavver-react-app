import { Image } from "react-native";

type LogoSize =
  | "small"
  | "medium"
  | "large";

const sizes: Record<LogoSize, { width: number; height: number }> = {
  small: {
    width: 96,
    height: 31,
  },
  medium: {
    width: 124,
    height: 40,
  },
  large: {
    width: 158,
    height: 51,
  },
};

export function ZevversLogo({
  size = "medium",
}: {
  size?: LogoSize;
}) {
  return (
    <Image
      accessibilityLabel="Zavvers Cleaning Services"
      resizeMode="contain"
      source={require("../../assets/images/zavvers-logo.jpeg")}
      style={sizes[size]}
    />
  );
}
