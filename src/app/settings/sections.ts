import type { IconName } from "@/lib/icon-data";

/** หัวข้อหน้าตั้งค่า (#esport-profile) — มือถือ = รายการกดเข้าทีละหน้า · คอม = แถบซ้าย */
export const SETTINGS_SECTIONS = [
  { key: "profile", icon: "users", label: "settingsProfile" },
  { key: "assistant", icon: "smile", label: "settingsAssistant" },
  { key: "games", icon: "gamepad-2", label: "settingsGames" },
  { key: "privacy", icon: "shield", label: "settingsPrivacy" },
  { key: "notifications", icon: "message-circle", label: "settingsNotifications" },
  { key: "language", icon: "compass", label: "settingsLanguage" },
  { key: "account", icon: "settings", label: "settingsAccount" },
  { key: "safety", icon: "book-open", label: "settingsSafety" },
  { key: "report", icon: "image-plus", label: "settingsReport" },
] as const satisfies readonly { key: string; icon: IconName; label: string }[];

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]["key"];
export const isSection = (s: string): s is SettingsSection => SETTINGS_SECTIONS.some((x) => x.key === s);
