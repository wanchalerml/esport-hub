// สร้างด้วย scripts/data-inventory.mjs (pnpm data:inventory) — ห้ามแก้มือ · test/data-inventory.test.ts ตรวจว่าตรงกับ migrations
import type { InventoryTable } from "./data-inventory";

export const DATA_INVENTORY: InventoryTable[] = [
  {
    "name": "admin_audit",
    "file": "0006_safety.sql",
    "columns": [
      "id",
      "actor_id",
      "action",
      "detail",
      "created_at"
    ],
    "userCols": [
      "actor_id"
    ],
    "timeCols": [
      "created_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "ai_admin_usage_model_daily",
    "file": "0047_voice_barge_model_pref.sql",
    "columns": [
      "day",
      "model",
      "requests",
      "input_tokens",
      "output_tokens",
      "cache_write",
      "cache_read",
      "cost_micro",
      "fallbacks",
      "aborted",
      "truncated"
    ],
    "userCols": [],
    "timeCols": [],
    "time": null,
    "legacy": false
  },
  {
    "name": "ai_admin_usage_monthly",
    "file": "0019_ai_admin.sql",
    "columns": [
      "month",
      "requests",
      "input_tokens",
      "output_tokens",
      "cache_write",
      "cache_read",
      "cost_micro",
      "search_requests",
      "search_micro",
      "images",
      "image_micro",
      "frames",
      "frame_micro",
      "pdf_pages",
      "pdf_micro",
      "text_files",
      "text_micro",
      "call_seconds"
    ],
    "userCols": [],
    "timeCols": [],
    "time": null,
    "legacy": false
  },
  {
    "name": "ai_admin_user_daily",
    "file": "0019_ai_admin.sql",
    "columns": [
      "day",
      "user_id",
      "count",
      "searches",
      "images",
      "pdfs",
      "texts",
      "frames",
      "call_seconds"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [],
    "time": null,
    "legacy": false
  },
  {
    "name": "ai_assistant_prefs",
    "file": "0021_ai_assistant.sql",
    "columns": [
      "user_id",
      "name",
      "memory_on",
      "memory_consent_at",
      "updated_at",
      "voice_speak",
      "voice_input",
      "voice_caption"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [
      "memory_consent_at",
      "updated_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "ai_media",
    "file": "0022_ai_media.sql",
    "columns": [
      "id",
      "user_id",
      "kind",
      "mime",
      "name",
      "bytes",
      "pages",
      "used_at",
      "created_at"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [
      "used_at",
      "created_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "ai_media_chunks",
    "file": "0022_ai_media.sql",
    "columns": [
      "media_id",
      "seq",
      "data"
    ],
    "userCols": [],
    "timeCols": [],
    "time": null,
    "legacy": false
  },
  {
    "name": "ai_memory",
    "file": "0021_ai_assistant.sql",
    "columns": [
      "id",
      "user_id",
      "note",
      "created_at"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [
      "created_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "ai_usage_daily",
    "file": "0015_translate.sql",
    "columns": [
      "day",
      "neurons",
      "requests",
      "stt_neurons"
    ],
    "userCols": [],
    "timeCols": [],
    "time": null,
    "legacy": false
  },
  {
    "name": "app_admins",
    "file": "0001_init.sql",
    "columns": [
      "user_id",
      "created_at",
      "is_super"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [
      "created_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "auth_accounts",
    "file": "0001_init.sql",
    "columns": [
      "provider",
      "provider_account_id",
      "user_id",
      "created_at"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [
      "created_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "avatars",
    "file": "0013_profile.sql",
    "columns": [
      "user_id",
      "token",
      "mime",
      "data",
      "bytes",
      "updated_at"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [
      "updated_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "beta_codes",
    "file": "0006_safety.sql",
    "columns": [
      "code",
      "max_uses",
      "uses",
      "expires_at",
      "note",
      "created_by",
      "created_at"
    ],
    "userCols": [],
    "timeCols": [
      "expires_at",
      "created_at"
    ],
    "time": null,
    "legacy": false
  },
  {
    "name": "blocked_domains",
    "file": "0006_safety.sql",
    "columns": [
      "domain",
      "reason",
      "added_by",
      "created_at"
    ],
    "userCols": [],
    "timeCols": [
      "created_at"
    ],
    "time": null,
    "legacy": false
  },
  {
    "name": "blocks",
    "file": "0001_init.sql",
    "columns": [
      "blocker_id",
      "blocked_id",
      "created_at"
    ],
    "userCols": [],
    "timeCols": [
      "created_at"
    ],
    "time": null,
    "legacy": false
  },
  {
    "name": "call_health_issues",
    "file": "0045_call_health.sql",
    "columns": [
      "model",
      "issue_number",
      "state",
      "opened_at",
      "updated_at",
      "closed_at"
    ],
    "userCols": [],
    "timeCols": [
      "opened_at",
      "updated_at",
      "closed_at"
    ],
    "time": null,
    "legacy": false
  },
  {
    "name": "call_health_runs",
    "file": "0045_call_health.sql",
    "columns": [
      "kind",
      "value",
      "at"
    ],
    "userCols": [],
    "timeCols": [],
    "time": null,
    "legacy": false
  },
  {
    "name": "call_invites",
    "file": "0017_call_ring.sql",
    "columns": [
      "callee_id",
      "room",
      "caller_id",
      "call_id",
      "video",
      "expires_at"
    ],
    "userCols": [],
    "timeCols": [
      "expires_at"
    ],
    "time": null,
    "legacy": false
  },
  {
    "name": "call_mb_stats",
    "file": "0050_call_mb_stats.sql",
    "columns": [
      "id",
      "call_key",
      "side",
      "day",
      "dur_s",
      "mb_min",
      "mode",
      "net",
      "route",
      "video",
      "created_at"
    ],
    "userCols": [],
    "timeCols": [
      "created_at"
    ],
    "time": null,
    "legacy": false
  },
  {
    "name": "call_push_last",
    "file": "0054_call_push_last.sql",
    "columns": [
      "user_id",
      "call_id",
      "result",
      "here",
      "hubs",
      "devices_ok",
      "rang_at"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [
      "rang_at"
    ],
    "time": {
      "mode": "exact",
      "why": "เทียบกับเวลาที่ผู้ใช้โทรทดสอบ (ระดับนาที) · มีแถวเดียวต่อบัญชี เขียนทับทุกสาย ลบตามบัญชี",
      "file": "0054_call_push_last.sql"
    },
    "legacy": false
  },
  {
    "name": "channels",
    "file": "0001_init.sql",
    "columns": [
      "id",
      "server_id",
      "name",
      "kind",
      "topic",
      "position",
      "last_message_at",
      "created_at",
      "post_policy",
      "nsfw",
      "last_preview",
      "last_author",
      "allow_files"
    ],
    "userCols": [],
    "timeCols": [
      "last_message_at",
      "created_at"
    ],
    "time": null,
    "legacy": false
  },
  {
    "name": "chat_mutes",
    "file": "0014_push.sql",
    "columns": [
      "user_id",
      "room",
      "until",
      "created_at"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [
      "created_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "chat_pins",
    "file": "0028_chat_pins.sql",
    "columns": [
      "user_id",
      "room",
      "pinned_at"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [
      "pinned_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "client_error_alerts",
    "file": "0031_client_error_alerts.sql",
    "columns": [
      "day",
      "area",
      "code",
      "created_at",
      "notified_at",
      "issue_number"
    ],
    "userCols": [],
    "timeCols": [
      "created_at",
      "notified_at"
    ],
    "time": null,
    "legacy": false
  },
  {
    "name": "client_errors",
    "file": "0030_client_errors.sql",
    "columns": [
      "id",
      "at",
      "day",
      "area",
      "code",
      "page",
      "app_version",
      "browser",
      "os",
      "device",
      "mime",
      "size",
      "status",
      "src",
      "user_hash"
    ],
    "userCols": [],
    "timeCols": [],
    "time": null,
    "legacy": false
  },
  {
    "name": "composer_usage",
    "file": "0029_composer_usage.sql",
    "columns": [
      "user_id",
      "action",
      "n",
      "last_at"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [
      "last_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "country_zones",
    "file": "0001_init.sql",
    "columns": [
      "code",
      "name_th",
      "name_en",
      "sort"
    ],
    "userCols": [],
    "timeCols": [],
    "time": null,
    "legacy": false
  },
  {
    "name": "data_requests",
    "file": "0006_safety.sql",
    "columns": [
      "id",
      "user_id",
      "kind",
      "created_at",
      "completed_at"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [
      "created_at",
      "completed_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "dm_members",
    "file": "0001_init.sql",
    "columns": [
      "thread_id",
      "user_id",
      "joined_at"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [
      "joined_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "dm_threads",
    "file": "0001_init.sql",
    "columns": [
      "id",
      "is_group",
      "name",
      "created_by",
      "pair_key",
      "last_message_at",
      "created_at",
      "last_preview",
      "last_author"
    ],
    "userCols": [],
    "timeCols": [
      "last_message_at",
      "created_at"
    ],
    "time": null,
    "legacy": false
  },
  {
    "name": "email_tokens",
    "file": "0001_init.sql",
    "columns": [
      "token_hash",
      "email",
      "next_path",
      "created_at",
      "expires_at",
      "used_at"
    ],
    "userCols": [],
    "timeCols": [
      "created_at",
      "expires_at",
      "used_at"
    ],
    "time": null,
    "legacy": false
  },
  {
    "name": "error_daily",
    "file": "0006_safety.sql",
    "columns": [
      "day",
      "key",
      "count",
      "last_message",
      "last_at"
    ],
    "userCols": [],
    "timeCols": [
      "last_at"
    ],
    "time": null,
    "legacy": false
  },
  {
    "name": "favorite_games",
    "file": "0005_games_lfg_guilds.sql",
    "columns": [
      "user_id",
      "game_id",
      "created_at"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [
      "created_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "fcm_tokens",
    "file": "0043_fcm_tokens.sql",
    "columns": [
      "id",
      "user_id",
      "token",
      "app",
      "ver",
      "created_at",
      "updated_at",
      "last_ok_at",
      "perm_notif",
      "perm_full_screen",
      "perm_battery",
      "perm_sound",
      "perms_at",
      "android_sdk",
      "model",
      "apk_project"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [
      "created_at",
      "updated_at",
      "last_ok_at",
      "perms_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "feedback",
    "file": "0006_safety.sql",
    "columns": [
      "id",
      "user_id",
      "kind",
      "message",
      "page",
      "user_agent",
      "status",
      "created_at",
      "app_version",
      "browser",
      "os",
      "recent_errors",
      "state",
      "state_at",
      "state_by",
      "replied_at",
      "fixed_notice_at",
      "outcome",
      "outcome_at",
      "reopened_at",
      "fixed_deploy",
      "group_id",
      "group_manual"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [
      "created_at",
      "state_at",
      "replied_at",
      "fixed_notice_at",
      "outcome_at",
      "reopened_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "feedback_followup_images",
    "file": "0036_report_reply.sql",
    "columns": [
      "followup_id",
      "n",
      "mime",
      "size",
      "r2_key",
      "data",
      "created_at"
    ],
    "userCols": [],
    "timeCols": [
      "created_at"
    ],
    "time": null,
    "legacy": false
  },
  {
    "name": "feedback_followups",
    "file": "0036_report_reply.sql",
    "columns": [
      "id",
      "feedback_id",
      "user_id",
      "note",
      "created_at"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [
      "created_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "feedback_images",
    "file": "0032_report_problem.sql",
    "columns": [
      "feedback_id",
      "n",
      "mime",
      "size",
      "r2_key",
      "data",
      "created_at"
    ],
    "userCols": [],
    "timeCols": [
      "created_at"
    ],
    "time": null,
    "legacy": false
  },
  {
    "name": "file_storage",
    "file": "0016_files.sql",
    "columns": [
      "id",
      "bytes",
      "files"
    ],
    "userCols": [],
    "timeCols": [],
    "time": null,
    "legacy": false
  },
  {
    "name": "file_usage_daily",
    "file": "0016_files.sql",
    "columns": [
      "day",
      "user_id",
      "bytes",
      "files"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [],
    "time": null,
    "legacy": false
  },
  {
    "name": "friend_links",
    "file": "0009_friends.sql",
    "columns": [
      "user_id",
      "token",
      "enabled",
      "created_at"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [
      "created_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "friend_requests",
    "file": "0009_friends.sql",
    "columns": [
      "id",
      "from_id",
      "to_id",
      "via",
      "status",
      "created_at",
      "decided_at"
    ],
    "userCols": [],
    "timeCols": [
      "created_at",
      "decided_at"
    ],
    "time": null,
    "legacy": false
  },
  {
    "name": "friendships",
    "file": "0009_friends.sql",
    "columns": [
      "user_a",
      "user_b",
      "created_at"
    ],
    "userCols": [],
    "timeCols": [
      "created_at"
    ],
    "time": null,
    "legacy": false
  },
  {
    "name": "game_activity_daily",
    "file": "0005_games_lfg_guilds.sql",
    "columns": [
      "day",
      "zone",
      "game_id",
      "messages",
      "joins",
      "lfg"
    ],
    "userCols": [],
    "timeCols": [],
    "time": null,
    "legacy": false
  },
  {
    "name": "game_external",
    "file": "0005_games_lfg_guilds.sql",
    "columns": [
      "game_id",
      "twitch_rank",
      "twitch_viewers",
      "twitch_at",
      "steam_players",
      "steam_at"
    ],
    "userCols": [],
    "timeCols": [
      "twitch_at",
      "steam_at"
    ],
    "time": null,
    "legacy": false
  },
  {
    "name": "game_handles",
    "file": "0013_profile.sql",
    "columns": [
      "user_id",
      "game_id",
      "handle",
      "visibility",
      "updated_at"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [
      "updated_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "games",
    "file": "0005_games_lfg_guilds.sql",
    "columns": [
      "id",
      "slug",
      "name",
      "name_key",
      "cover_url",
      "genres",
      "platforms",
      "twitch_id",
      "igdb_id",
      "steam_appid",
      "is_affiliate",
      "affiliate_url",
      "meta_fetched_at",
      "created_at",
      "aliases"
    ],
    "userCols": [],
    "timeCols": [
      "meta_fetched_at",
      "created_at"
    ],
    "time": null,
    "legacy": false
  },
  {
    "name": "guild_link_nonces",
    "file": "0006_safety.sql",
    "columns": [
      "nonce",
      "used_at",
      "exp"
    ],
    "userCols": [],
    "timeCols": [
      "used_at"
    ],
    "time": null,
    "legacy": false
  },
  {
    "name": "guild_links",
    "file": "0005_games_lfg_guilds.sql",
    "columns": [
      "provider",
      "guild_id",
      "server_id",
      "created_by",
      "created_at"
    ],
    "userCols": [],
    "timeCols": [
      "created_at"
    ],
    "time": null,
    "legacy": false
  },
  {
    "name": "ingest_state",
    "file": "0005_games_lfg_guilds.sql",
    "columns": [
      "key",
      "value"
    ],
    "userCols": [],
    "timeCols": [],
    "time": null,
    "legacy": false
  },
  {
    "name": "invites",
    "file": "0001_init.sql",
    "columns": [
      "code",
      "server_id",
      "created_by",
      "max_uses",
      "uses",
      "expires_at",
      "revoked_at",
      "created_at"
    ],
    "userCols": [],
    "timeCols": [
      "expires_at",
      "revoked_at",
      "created_at"
    ],
    "time": null,
    "legacy": false
  },
  {
    "name": "legal_acceptances",
    "file": "0006_safety.sql",
    "columns": [
      "user_id",
      "doc",
      "version",
      "accepted_at"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [
      "accepted_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "lfg_joins",
    "file": "0005_games_lfg_guilds.sql",
    "columns": [
      "post_id",
      "user_id",
      "dm_thread",
      "created_at"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [
      "created_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "lfg_posts",
    "file": "0005_games_lfg_guilds.sql",
    "columns": [
      "id",
      "author_id",
      "game_id",
      "zone",
      "rank",
      "language",
      "play_time",
      "note",
      "slots",
      "created_at",
      "expires_at",
      "closed_at"
    ],
    "userCols": [
      "author_id"
    ],
    "timeCols": [
      "created_at",
      "expires_at",
      "closed_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "media_alerts",
    "file": "0004_calls_media.sql",
    "columns": [
      "day",
      "level",
      "bytes",
      "created_at"
    ],
    "userCols": [],
    "timeCols": [
      "created_at"
    ],
    "time": null,
    "legacy": false
  },
  {
    "name": "media_tokens",
    "file": "0006_safety.sql",
    "columns": [
      "token",
      "r2_key",
      "room",
      "author_id",
      "created_at"
    ],
    "userCols": [
      "author_id"
    ],
    "timeCols": [
      "created_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "media_usage_daily",
    "file": "0004_calls_media.sql",
    "columns": [
      "day",
      "source",
      "bytes"
    ],
    "userCols": [],
    "timeCols": [],
    "time": null,
    "legacy": false
  },
  {
    "name": "members",
    "file": "0001_init.sql",
    "columns": [
      "server_id",
      "user_id",
      "role",
      "nickname",
      "joined_at",
      "timeout_until"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [
      "joined_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "mod_log",
    "file": "0006_safety.sql",
    "columns": [
      "id",
      "server_id",
      "actor_id",
      "action",
      "target_user",
      "target_ref",
      "reason",
      "created_at"
    ],
    "userCols": [
      "actor_id"
    ],
    "timeCols": [
      "created_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "oauth_states",
    "file": "0001_init.sql",
    "columns": [
      "state",
      "provider",
      "code_verifier",
      "next_path",
      "expires_at"
    ],
    "userCols": [],
    "timeCols": [
      "expires_at"
    ],
    "time": null,
    "legacy": false
  },
  {
    "name": "parental_consents",
    "file": "0002_parental_consent.sql",
    "columns": [
      "user_id",
      "status",
      "parent_email",
      "request_token_hash",
      "withdraw_token_hash",
      "consent_version",
      "consent_locale",
      "deadline_at",
      "requested_at",
      "send_count",
      "granted_at",
      "withdrawn_at",
      "created_at"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [
      "deadline_at",
      "requested_at",
      "granted_at",
      "withdrawn_at",
      "created_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "post_parties",
    "file": "0058_post_parties.sql",
    "columns": [
      "post_id",
      "kind",
      "topic",
      "starts_at",
      "slots",
      "thread_id",
      "closed_at"
    ],
    "userCols": [],
    "timeCols": [
      "starts_at",
      "closed_at"
    ],
    "time": {
      "mode": "exact",
      "why": "แสดงเวลาเริ่มที่คนชวนตั้งเอง + ปิดรับเอง 24 ชม. หลังเวลาเริ่ม (คิดตอนอ่าน)",
      "file": "0058_post_parties.sql"
    },
    "legacy": false
  },
  {
    "name": "post_people",
    "file": "0057_posts.sql",
    "columns": [
      "post_id",
      "user_id"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [],
    "time": null,
    "legacy": false
  },
  {
    "name": "posts",
    "file": "0057_posts.sql",
    "columns": [
      "id",
      "author_id",
      "body",
      "audience",
      "created_at",
      "deleted_at"
    ],
    "userCols": [
      "author_id"
    ],
    "timeCols": [
      "created_at",
      "deleted_at"
    ],
    "time": {
      "mode": "exact",
      "why": "เรียงฟีดตามเวลา + แสดง \"20 นาทีที่แล้ว\" · ลบจริง 7 วันหลังผู้ใช้กดลบ",
      "file": "0057_posts.sql"
    },
    "legacy": false
  },
  {
    "name": "profiles",
    "file": "0001_init.sql",
    "columns": [
      "id",
      "username",
      "display_name",
      "avatar_url",
      "country_zone",
      "birth_date",
      "age_group",
      "allow_stranger_dm",
      "parental_consent",
      "onboarded_at",
      "created_at",
      "updated_at",
      "suspended_at",
      "playing_game_id",
      "playing_since",
      "beta_code",
      "locale",
      "friend_requests_from",
      "bio",
      "status_emoji",
      "status_text",
      "status_expires_at",
      "banner",
      "avatar_mode",
      "username_changed_at",
      "profile_visibility",
      "show_online",
      "show_playing",
      "last_seen_at",
      "ui_locale",
      "read_receipts",
      "contact_share",
      "speech_lang"
    ],
    "userCols": [],
    "timeCols": [
      "onboarded_at",
      "created_at",
      "updated_at",
      "suspended_at",
      "status_expires_at",
      "username_changed_at",
      "last_seen_at"
    ],
    "time": null,
    "legacy": false
  },
  {
    "name": "push_prefs",
    "file": "0014_push.sql",
    "columns": [
      "user_id",
      "hide_content",
      "updated_at",
      "calls",
      "msgs"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [
      "updated_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "push_subscriptions",
    "file": "0014_push.sql",
    "columns": [
      "id",
      "user_id",
      "endpoint",
      "p256dh",
      "auth",
      "created_at",
      "last_ok_at",
      "origin",
      "last_test_at"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [
      "created_at",
      "last_ok_at",
      "last_test_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "read_states",
    "file": "0001_init.sql",
    "columns": [
      "user_id",
      "room",
      "last_read_at"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [
      "last_read_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "reports",
    "file": "0001_init.sql",
    "columns": [
      "id",
      "reporter_id",
      "target_type",
      "target_id",
      "room",
      "reason",
      "details",
      "snapshot",
      "status",
      "reviewed_by",
      "reviewed_at",
      "review_note",
      "created_at"
    ],
    "userCols": [
      "reporter_id",
      "target_id"
    ],
    "timeCols": [
      "reviewed_at",
      "created_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "roles",
    "file": "0001_init.sql",
    "columns": [
      "id",
      "server_id",
      "key",
      "name",
      "color",
      "position",
      "created_at"
    ],
    "userCols": [],
    "timeCols": [
      "created_at"
    ],
    "time": null,
    "legacy": false
  },
  {
    "name": "room_follows",
    "file": "0009_friends.sql",
    "columns": [
      "user_id",
      "room",
      "created_at"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [
      "created_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "room_history",
    "file": "0007_safety_fix.sql",
    "columns": [
      "user_id",
      "room",
      "left_at"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [
      "left_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "safety_words",
    "file": "0008_i18n.sql",
    "columns": [
      "word",
      "lang",
      "added_by",
      "created_at"
    ],
    "userCols": [],
    "timeCols": [
      "created_at"
    ],
    "time": null,
    "legacy": false
  },
  {
    "name": "server_bans",
    "file": "0006_safety.sql",
    "columns": [
      "server_id",
      "user_id",
      "banned_by",
      "reason",
      "created_at"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [
      "created_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "server_events",
    "file": "0005_games_lfg_guilds.sql",
    "columns": [
      "id",
      "server_id",
      "title",
      "kind",
      "starts_at",
      "ends_at",
      "created_by",
      "created_at"
    ],
    "userCols": [],
    "timeCols": [
      "starts_at",
      "ends_at",
      "created_at"
    ],
    "time": null,
    "legacy": false
  },
  {
    "name": "servers",
    "file": "0001_init.sql",
    "columns": [
      "id",
      "owner_id",
      "name",
      "description",
      "icon_url",
      "country_zone",
      "is_discoverable",
      "member_count",
      "created_at",
      "game_id",
      "template",
      "profanity_filter"
    ],
    "userCols": [
      "owner_id"
    ],
    "timeCols": [
      "created_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "sessions",
    "file": "0001_init.sql",
    "columns": [
      "id_hash",
      "user_id",
      "csrf",
      "created_at",
      "expires_at",
      "last_seen_at"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [
      "created_at",
      "expires_at",
      "last_seen_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "signup_alerts",
    "file": "0034_signup_source.sql",
    "columns": [
      "ip_hash",
      "hour",
      "count",
      "created_at"
    ],
    "userCols": [],
    "timeCols": [
      "created_at"
    ],
    "time": null,
    "legacy": false
  },
  {
    "name": "signup_ips",
    "file": "0010_signup_cap.sql",
    "columns": [
      "ip_hash",
      "created_at"
    ],
    "userCols": [],
    "timeCols": [
      "created_at"
    ],
    "time": null,
    "legacy": false
  },
  {
    "name": "sticker_packs",
    "file": "0001_init.sql",
    "columns": [
      "id",
      "slug",
      "name",
      "is_free",
      "is_published",
      "created_at",
      "source"
    ],
    "userCols": [],
    "timeCols": [
      "created_at"
    ],
    "time": null,
    "legacy": false
  },
  {
    "name": "stickers",
    "file": "0001_init.sql",
    "columns": [
      "id",
      "pack_id",
      "name",
      "r2_key",
      "position",
      "created_at",
      "animated"
    ],
    "userCols": [],
    "timeCols": [
      "created_at"
    ],
    "time": null,
    "legacy": false
  },
  {
    "name": "stt_alerts",
    "file": "0042_stt_alerts.sql",
    "columns": [
      "week",
      "lang",
      "rate",
      "sample",
      "created_at",
      "issue_number",
      "eval_json",
      "eval_at"
    ],
    "userCols": [],
    "timeCols": [
      "created_at",
      "eval_at"
    ],
    "time": null,
    "legacy": false
  },
  {
    "name": "stt_lab_drafts",
    "file": "0041_stt_lab.sql",
    "columns": [
      "id",
      "user_id",
      "invite_id",
      "script_id",
      "r2_key",
      "mime",
      "bytes",
      "dur_ms",
      "orig",
      "created_at"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [
      "created_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "stt_lab_invites",
    "file": "0041_stt_lab.sql",
    "columns": [
      "id",
      "token_hash",
      "label",
      "created_by",
      "created_at",
      "expires_at",
      "revoked_at",
      "uses",
      "lang"
    ],
    "userCols": [],
    "timeCols": [
      "created_at",
      "expires_at",
      "revoked_at"
    ],
    "time": null,
    "legacy": false
  },
  {
    "name": "stt_pair_consent",
    "file": "0039_stt_corrections.sql",
    "columns": [
      "user_id",
      "consent_version",
      "consented_at"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [
      "consented_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "stt_pairs",
    "file": "0039_stt_corrections.sql",
    "columns": [
      "id",
      "user_id",
      "src_hash",
      "lang",
      "r2_key",
      "mime",
      "bytes",
      "dur_ms",
      "orig",
      "fixed",
      "consent_version",
      "review",
      "reviewed_by",
      "reviewed_at",
      "created_at",
      "updated_at",
      "delete_after",
      "source",
      "script_id",
      "spot"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [
      "reviewed_at",
      "created_at",
      "updated_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "stt_user_daily",
    "file": "0018_voice.sql",
    "columns": [
      "day",
      "user_id",
      "seconds"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [],
    "time": null,
    "legacy": false
  },
  {
    "name": "stt_vocab",
    "file": "0039_stt_corrections.sql",
    "columns": [
      "lang",
      "word",
      "n",
      "updated_at"
    ],
    "userCols": [],
    "timeCols": [
      "updated_at"
    ],
    "time": null,
    "legacy": false
  },
  {
    "name": "stt_weekly",
    "file": "0040_stt_rate.sql",
    "columns": [
      "week",
      "lang",
      "voice_n",
      "transcribed_n",
      "corrected_n",
      "hyp_chars",
      "fix_hyp_chars",
      "fix_ref_chars",
      "edit_chars"
    ],
    "userCols": [],
    "timeCols": [],
    "time": null,
    "legacy": false
  },
  {
    "name": "support_downvotes",
    "file": "0033_ai_downvotes.sql",
    "columns": [
      "id",
      "message_id",
      "question",
      "answer",
      "lang",
      "created_at"
    ],
    "userCols": [],
    "timeCols": [
      "created_at"
    ],
    "time": null,
    "legacy": false
  },
  {
    "name": "support_kb",
    "file": "0019_ai_admin.sql",
    "columns": [
      "id",
      "lang",
      "question",
      "answer",
      "link",
      "created_by",
      "updated_at",
      "created_at"
    ],
    "userCols": [],
    "timeCols": [
      "updated_at",
      "created_at"
    ],
    "time": null,
    "legacy": false
  },
  {
    "name": "support_messages",
    "file": "0019_ai_admin.sql",
    "columns": [
      "id",
      "thread_id",
      "role",
      "author_id",
      "content",
      "emotion",
      "source",
      "kb_id",
      "attachment",
      "rating",
      "created_at",
      "report_id",
      "report_kind",
      "interrupted",
      "spoken"
    ],
    "userCols": [
      "author_id"
    ],
    "timeCols": [
      "created_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "support_settings",
    "file": "0019_ai_admin.sql",
    "columns": [
      "key",
      "value",
      "updated_at"
    ],
    "userCols": [],
    "timeCols": [
      "updated_at"
    ],
    "time": null,
    "legacy": false
  },
  {
    "name": "support_threads",
    "file": "0019_ai_admin.sql",
    "columns": [
      "id",
      "user_id",
      "status",
      "handoff",
      "assigned_to",
      "notice_at",
      "last_at",
      "user_read_at",
      "created_at",
      "media_notice_at"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [
      "notice_at",
      "last_at",
      "user_read_at",
      "created_at",
      "media_notice_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "support_unanswered",
    "file": "0019_ai_admin.sql",
    "columns": [
      "id",
      "question",
      "lang",
      "count",
      "last_at"
    ],
    "userCols": [],
    "timeCols": [
      "last_at"
    ],
    "time": null,
    "legacy": false
  },
  {
    "name": "test_call_results",
    "file": "0044_test_call_results.sql",
    "columns": [
      "id",
      "user_id",
      "call_id",
      "model",
      "android",
      "app_ver",
      "perm_notify",
      "perm_fullscreen",
      "perm_battery",
      "perm_ringtone",
      "ring_at",
      "delivered_at",
      "latency_ms",
      "rang",
      "first_run",
      "created_at",
      "updated_at"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [
      "ring_at",
      "delivered_at",
      "created_at",
      "updated_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "traffic_sessions",
    "file": "0006_safety.sql",
    "columns": [
      "id",
      "user_id",
      "session_ref",
      "ip",
      "user_agent",
      "started_at",
      "last_seen_at",
      "ended_at",
      "src_port"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [
      "started_at",
      "last_seen_at",
      "ended_at"
    ],
    "time": null,
    "legacy": true
  },
  {
    "name": "translate_user_daily",
    "file": "0015_translate.sql",
    "columns": [
      "day",
      "user_id",
      "n"
    ],
    "userCols": [
      "user_id"
    ],
    "timeCols": [],
    "time": null,
    "legacy": false
  },
  {
    "name": "usage_daily",
    "file": "0003_stickers_static_usage.sql",
    "columns": [
      "day",
      "worker",
      "requests"
    ],
    "userCols": [],
    "timeCols": [],
    "time": null,
    "legacy": false
  },
  {
    "name": "users",
    "file": "0001_init.sql",
    "columns": [
      "id",
      "email",
      "email_verified",
      "created_at",
      "signup_source",
      "signup_inviter",
      "signup_ref",
      "signup_ip8"
    ],
    "userCols": [],
    "timeCols": [
      "created_at"
    ],
    "time": null,
    "legacy": false
  },
  {
    "name": "waitlist",
    "file": "0006_safety.sql",
    "columns": [
      "email",
      "zone",
      "consent_version",
      "consent_at",
      "created_at"
    ],
    "userCols": [],
    "timeCols": [
      "consent_at",
      "created_at"
    ],
    "time": null,
    "legacy": false
  }
];
