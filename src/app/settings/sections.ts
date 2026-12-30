import type { Tone } from "@/components/IconTile";
import type { IconName } from "@/lib/icon-data";

/** หัวข้อหน้าตั้งค่า (#esport-profile) — มือถือ = รายการกดเข้าทีละหน้า · คอม = แถบซ้าย */
export const SETTINGS_SECTIONS = [
  { key: "profile", icon: "users", tone: "blue", label: "settingsProfile" },
  { key: "assistant", icon: "smile", tone: "teal", label: "settingsAssistant" },
  { key: "games", icon: "gamepad-2", tone: "pink", label: "settingsGames" },
  { key: "privacy", icon: "lock", tone: "blue", label: "settingsPrivacy" },
  { key: "notifications", icon: "bell", tone: "yellow", label: "settingsNotifications" },
  { key: "language", icon: "compass", tone: "green", label: "settingsLanguage" },
  { key: "account", icon: "settings", tone: "violet", label: "settingsAccount" },
  { key: "safety", icon: "shield", tone: "teal", label: "settingsSafety" },
  { key: "report", icon: "circle-alert", tone: "orange", label: "settingsReport" },
] as const satisfies readonly { key: string; icon: IconName; tone: Tone; label: string }[];

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]["key"];
export const isSection = (s: string): s is SettingsSection => SETTINGS_SECTIONS.some((x) => x.key === s);
