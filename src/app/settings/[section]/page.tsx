import { RingSettings } from "../RingSettings";
import { AssistantSettings } from "../AssistantSettings";
import { myAssistant } from "@/server/services/assistant";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { InstallRow } from "@/components/Install";
import { LangSwitch } from "@/components/LangSwitch";
import { getDict } from "@/i18n/server";
import { requirePage } from "@/lib/page-ctx";
import { listMyBlocks } from "@/server/services/blocks";
import { myFriendPolicy } from "@/server/services/friends";
import { myAccount, myProfileSettings } from "@/server/services/profile-settings";
import { listZones } from "@/server/services/profiles";
import { listMyReports } from "@/server/services/reports";
import { FriendPolicy } from "../FriendPolicy";
import { PrivacyForm } from "../PrivacyForm";
import { PushSettings } from "../PushSettings";
import { TestCall } from "../TestCall";
import { AutoTranslateDefault } from "../AutoTranslateDefault";
import { ProfileForm } from "../ProfileForm";
import { SafetySettings } from "../SafetySettings";
import { ReportProblem } from "../ReportProblem";
import { SpeechLangSetting } from "@/components/SpeechLang";
import { mySpeechLang } from "@/server/services/speech-lang";
import { SttPairSettings } from "@/components/SttPairConsent";
import { SettingsClient } from "../SettingsClient";
import { SettingsNav } from "../SettingsNav";
import { isSection, SETTINGS_SECTIONS } from "../sections";
import { ts } from "@/lib/text-size";

export const dynamic = "force-dynamic";

/** หน้าตั้งค่าย่อย (#esport-profile) — มือถือ: ← กลับรายการ · คอม: แถบหัวข้อซ้าย */
export default async function SettingsSectionPage({ params }: { params: Promise<{ section: string }> }) {
  const section = (await params).section;
  if (!isSection(section)) notFound();
  const { u, t, locale } = await getDict();
  const { ctx, me } = await requirePage(`/settings/${section}`);
  const title = u[SETTINGS_SECTIONS.find((s) => s.key === section)!.label];
  const meLite = { username: me.username, display_name: me.display_name, country_zone: me.country_zone, allow_stranger_dm: me.allow_stranger_dm, age_group: me.age_group };

  let body: React.ReactNode = null;
  if (section === "profile") {
    body = <ProfileForm u={u} initial={await myProfileSettings(ctx)} displayNameLabel={t.displayName} />;
  } else if (section === "privacy") {
    const [s, policy, blocks] = await Promise.all([myProfileSettings(ctx), myFriendPolicy(ctx), listMyBlocks(ctx)]);
    body = (
      <>
        <PrivacyForm u={u} initial={{ profile_visibility: s.profile_visibility, show_online: s.show_online, read_receipts: s.read_receipts, contact_share: s.contact_share, minor: s.minor }} />
        <SettingsClient u={u} t={t} me={meLite} zones={[]} blocks={blocks} reports={[]} show={["dm"]} />
        <section className="card stack" style={{ marginTop: 12 }}>
          <FriendPolicy u={u} initial={policy} />
        </section>
        <SettingsClient u={u} t={t} me={meLite} zones={[]} blocks={blocks} reports={[]} show={["blocks"]} />
        <SttPairSettings u={u} locale={locale} />
      </>
    );
  } else if (section === "notifications") {
    body = (
      <>
        <PushSettings u={u} />
        <TestCall u={u} />
        <RingSettings u={u} />
      </>
    );
  } else if (section === "language") {
    const [zones, speech] = await Promise.all([listZones(ctx), mySpeechLang(ctx)]);
    body = (
      <>
        <section className="card stack">
          <h2 style={{ margin: 0, fontSize: ts(16) }}>{t.language}</h2>
          <LangSwitch locale={locale} label={t.language} wide />
          {locale !== "th" && locale !== "en" && <p className="help" style={{ margin: 0 }}>{t.langNote}</p>}
          <AutoTranslateDefault u={u} />
        </section>
        <SpeechLangSetting u={u} initial={speech.lang} />
        <div style={{ height: 12 }} />
        <SettingsClient u={u} t={t} me={meLite} zones={zones.map((z) => ({ code: z.code, name: locale === "th" ? z.name_th : z.name_en }))} blocks={[]} reports={[]} show={["zone"]} />
      </>
    );
  } else if (section === "account") {
    const acc = await myAccount(ctx);
    body = (
      <>
        <section className="card stack">
          <div><strong>{u.accountEmail}</strong><div className="help">{acc.email ?? "—"}</div></div>
          <div><strong>{u.linkedLogins}</strong><div className="help">{acc.providers.map((p) => p.provider).join(", ") || "email"}</div></div>
        </section>
        <InstallRow u={u} />
        <SafetySettings u={u} part="data" />
        <SettingsClient u={u} t={t} me={meLite} zones={[]} blocks={[]} reports={[]} show={["logout"]} />
      </>
    );
  } else if (section === "assistant") {
    body = <AssistantSettings u={u} locale={locale} initial={await myAssistant(ctx, locale)} />;
  } else if (section === "safety") {
    const reports = await listMyReports(ctx);
    body = (
      <>
        <SafetySettings u={u} part="feedback" />
        <SettingsClient u={u} t={t} me={meLite} zones={[]} blocks={[]} reports={reports} show={["reports"]} />
      </>
    );
  } else if (section === "report") {
    body = <ReportProblem u={u} />;
  }

  return (
    <AppShell title={title} back="/settings" tab="settings" isAdmin={me.is_app_admin}>
      <div className="settings-layout">
        <SettingsNav u={u} active={section} rail />
        <div className="settings-body">{body}</div>
      </div>
    </AppShell>
  );
}
