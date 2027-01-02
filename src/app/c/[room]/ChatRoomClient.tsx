"use client";
import { callDur } from "@/lib/call-dur";
import { iconUrl } from "@/lib/icon-version";
import { useWaMode } from "@/lib/use-wa-mode";
import { hideArenaNav } from "@/lib/arena-nav-hide";
import { TWO_PANE } from "@/lib/layout";
import { Logo } from "@/components/Logo";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Avatar, nameOf } from "@/components/Avatar";
import { L } from "@/components/L";
import { ReportButton } from "@/components/ReportButton";
import type { UI } from "@/i18n/ui";
import { api, csrfToken } from "@/lib/api";
import { shareCard } from "@/lib/share";
import { loadQueue, loadRoom, saveQueue, saveRoom } from "@/lib/local-store";
import { replyPreview } from "@/lib/reply-preview";
import type { Message, ReplyPreview, ServerMsg } from "@/realtime/protocol";
import type { RoomInfo } from "@/server/services/directory";
import type { StickerPack } from "@/server/services/stickers";
import { PhotoThumb, type PhotoItem } from "@/components/PhotoViewer";
import { pushLayer } from "@/lib/back-layers";
import { canReply, ForwardSheet, MsgSheet, useLongPress } from "./MsgSheet";
import { PhotoGrid, PhotoSheet } from "./PhotoSheet";
import { ChatSearch, Marked } from "./ChatSearch";
import { Quote, ReactPill, ReactSheet, ReplyBar, type QuoteRules } from "./ReplyReact";
import { PinBar } from "./PinBar";
import { ToGroupBar, type ToGroup } from "./ToGroupBar";
import { DirectCall } from "./DirectCall";
import { CallSlot } from "@/components/CallSlot";
import { VideoP2P, type VideoP2PHandle } from "./VideoP2P";
import { callBusy, feed, heldIn, isCallError, keep, onRoomSocket, queueCall, seatIn, seatOut, seatUpdate, startCall, subscribeLine, takeLeave, type Seat } from "@/lib/call-line";
import { chatReload } from "@/lib/chat-go";
import { StickerImg } from "./Stickers";
import { readRoomAuto, TranslatableText, writeRoomAuto } from "./Translate";
import dynamic from "next/dynamic";
import { clock, TRANSCRIPT_EVENT, uploadVoice, VoiceBubble, VoiceRecorder, type VoiceClip } from "./Voice";
import { FILE_ACCEPT, FileCard, uploadFile, UploadBar, type Upload } from "./Files";
import { LocationCard } from "./Location";
import { ContactCard, ContactPicker } from "./ContactCard";
import type { ComposerAction } from "@/server/services/composer";
// ห้องเสียง (WebRTC/SFU) โหลดเมื่อเปิดใช้เท่านั้น (#esport-speed) — DM/แชทปกติไม่ต้องโหลดโค้ดนี้
const VoiceRoom = dynamic(() => import("./VoiceRoom").then((m) => m.VoiceRoom), { ssr: false });
// #tuneup-chat-bundle: ส่วนที่เปิดเมื่อกดเท่านั้น (ตัวเลือกสติกเกอร์ · แผ่นแชร์ตำแหน่ง · เมนูกลุ่ม) โหลดแยก ไม่อยู่ใน JS แรกของห้องแชท
const StickerPicker = dynamic(() => import("./StickerPicker").then((m) => m.StickerPicker), { ssr: false });
const LocationSheet = dynamic(() => import("./LocationSheet").then((m) => m.LocationSheet), { ssr: false });
const RoomMedia = dynamic(() => import("./RoomMedia").then((m) => m.RoomMedia), { ssr: false });
const LiveMessage = dynamic(() => import("./LiveCard").then((m) => m.LiveMessage));
const GroupMenu = dynamic(() => import("./GroupMenu").then((m) => m.GroupMenu), { ssr: false });
import { Icon, IconButton, iconButtonProps, type IconName } from "@/components/Icon";
import { ComposerBar, useComposerCan, type PlusRow } from "@/components/ComposerBar";
import { ExtLink, LinkAsk } from "@/components/ExtLink";
import { youtubeId } from "@/lib/youtube";
import { setCallTicket, takeCallTicket } from "@/lib/call-ticket";
import { ClipCard } from "./ClipCard";
import { extLink } from "@/lib/ext-link";
import { setLiveSender } from "@/lib/live-share";
import { dropPoint, putPoint, resetPoints } from "@/lib/live-points";
import { useOutsideClose } from "@/lib/use-outside-close";
import { BackLink } from "@/components/BackLink";
import { ATTACH_ICON, PHONE_ICON, STICKER_ICON, VIDEO_ICON } from "@/lib/icon-style";
import { relTime } from "@/lib/rel-time";
import { errorCode, reportClientError } from "@/lib/client-errors";
import { useRouter, useSearchParams } from "next/navigation";
import { anchorKey } from "@/lib/room-from";
import { stickAfter, type ScrollAt } from "@/lib/chat-stick";

const PAGE = 50;
const scrollAt = (el: HTMLElement): ScrollAt => ({ top: el.scrollTop, full: el.scrollHeight, view: el.clientHeight });
/** ต้นฉบับ/ผลค้นหาอยู่ใกล้กว่านี้ = โหลดต่อเนื่องจากที่มี · ไกลกว่า = เปิดเฉพาะช่วงรอบ ๆ (#chat-search) */
const JUMP_NEAR = 180;
const PIN_ERRORS = /^(room_pin_limit|pin_forbidden|not_pinnable)$/;
const TYPING_EVERY_MS = 3000; // ลดข้อความ WebSocket
const READ_EVERY_MS = 5000;
const PING_EVERY_MS = 25_000;
/** แอปพักหลังเกินนี้ = ปิด socket (server ตัดเองหลัง 75 วิ ถ้า JS ถูกแช่แข็ง) */
const BACKGROUND_CLOSE_MS = 60_000;

interface Props {
  u: UI;
  placeholder: string;
  placeholderShort?: string;
  deletedText: string;
  sendText: string;
  me: string;
  info: RoomInfo;
  back: string;
  /** #server-to-group: ห้องเซิร์ฟเวอร์เดิม → กลุ่มแชท (null = ไม่มีแถบ) */
  toGroup?: ToGroup | null;
  packs: StickerPack[];
  /** DM 1:1 (#esport-friends): คู่สนทนา + เป็นเพื่อนไหม + เวลาที่อีกฝ่ายอ่านล่าสุด (ติ๊กอ่านแล้ว) */
  peer?: { id: string; isFriend: boolean; readAt: number | null; deliveredAt?: number | null; iBlocked: boolean; lastSeen?: number | null } | null;
  /** ห้องเซิร์ฟเวอร์ที่ปักไว้ในรายการแชท */
  following?: boolean;
  /** ปิดแจ้งเตือนแชทนี้ (#esport-discordlike PR-A) */
  muted?: boolean;
  /** #chat-pin: ห้องนี้ปักหมุดไว้บนสุดของรายการแชท */
  pinned?: boolean;
  /** ภาษา UI ของผู้อ่าน (ปลายทางของการแปล · #esport-translate) */
  locale?: string;
  /** #chat-composer-plus: 2 ปุ่มใช้บ่อยข้าง + (คำนวณตอนเปิดห้อง · ไม่สลับระหว่างใช้) */
  quick?: ComposerAction[];
  /** #photo-swipe: คนที่ฉันบล็อก — รูปของคนเหล่านี้ไม่โผล่จากการปัดดูรูป */
  blockedIds?: string[];
  /** #live-location: สวิตช์เปิด + DM 1:1 (แชร์ได้จริงไหม = เซิร์ฟเวอร์ตัดสินตอนกดเริ่ม) */
  liveOn?: boolean;
}

const LINK_RE = /(https?:\/\/[^\s<>"']+)/g;
const mediaSrc = (key: string, capability: boolean) => (capability ? `/chat/m/${key.split("/").pop()}` : `/chat/api/media/${key}`);

/** ข้อความ + ลิงก์ (เปิดหน้าใหม่ · onAsk = ถามก่อนเปิด) · วัยรุ่น: ลิงก์จากคนนอก trusted ถูกซ่อน */
function Linkified({ u, room, text, hide, hiddenText, mark = null, safe, ask }: { u: UI; room: string; text: string; hide: boolean; hiddenText: string; mark?: string | null; safe: boolean; ask: (raw: string) => void }) {
  const parts = text.split(LINK_RE);
  // #arena-share-target: การ์ดตัวอย่างสำหรับลิงก์แรกที่มาจากเว็บในเครือ (SHARE_SITES) เท่านั้น
  const first = parts.find((p, i) => i % 2 === 1 && shareCard(p));
  const card = first ? { href: first, ...shareCard(first)! } : null;
  // #link-preview-yt: การ์ดคลิปใบเดียวต่อข้อความ (ลิงก์ YouTube อันแรก) · ลิงก์ถัดไป = ลิงก์ธรรมดา
  const clipAt = parts.findIndex((p, i) => i % 2 === 1 && youtubeId(p));
  return (
    <div className="text">
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          hide ? (
            <em key={i} className="help">{hiddenText}</em>
          ) : i === clipAt ? (
            <ClipCard key={i} u={u} room={room} id={youtubeId(p)!} raw={p} cover={safe} onAsk={safe ? undefined : ask} />
          ) : (
            <ExtLink key={i} raw={p} onAsk={safe && !extLink(p)?.tricky ? undefined : ask} />
          )
        ) : (
          // ชิดการ์ดคลิป (เป็นบล็อก) = ตัดช่องว่างฝั่งที่ติดกัน ไม่ให้เหลือบรรทัดว่าง
          <span key={i}><Marked text={clipAt < 0 || hide ? p : i === clipAt - 1 ? p.trimEnd() : i === clipAt + 1 ? p.trimStart() : p} q={mark} /></span>
        ),
      )}
      {!hide && card && (
        <ExtLink className="link-card" raw={card.href} onAsk={safe ? undefined : ask} data-testid="link-card">
          <img src={iconUrl("/chat/icons/icon-48.png")} alt="" width={36} height={36} />
          <span className="link-card-body">
            <strong>{card.site}</strong>
            <span className="help">{card.label}</span>
          </span>
        </ExtLink>
      )}
    </div>
  );
}

const isPhoto = (f: File) => /^image\/(jpeg|png|webp|gif)$/.test(f.type);

export function ChatRoomClient({ u, placeholder, placeholderShort, deletedText, sendText, me, info, back, toGroup, packs, peer, following, muted: mutedInit, pinned: chatPinnedInit, locale = "th", quick: quickInit, liveOn = false, blockedIds }: Props) {
  const [autoTr, setAutoTr] = useState(false);
  useEffect(() => setAutoTr(readRoomAuto(info.room)), [info.room]);
  const [muted, setMuted] = useState(!!mutedInit);
  // #chat-pin: ปักหมุดห้องไว้บนสุดของรายการแชท (สูงสุด 5 · เกิน = แจ้ง ไม่เด้งตัวเก่าออก)
  const [chatPinned, setChatPinned] = useState(!!chatPinnedInit);
  const togglePin = async () => {
    const next = !chatPinned;
    const r = await fetch("/chat/api/chats/pins", { method: "PUT", headers: { "Content-Type": "application/json", "x-csrf-token": csrfToken() }, body: JSON.stringify({ room: info.room, pinned: next }) });
    if (r.ok) setChatPinned(next);
    else alert(((await r.json().catch(() => null)) as { error?: string } | null)?.error === "pin_limit" ? u.pinLimit : u.error);
  };
  const [peerRead, setPeerRead] = useState(peer?.readAt ?? 0);
  // ถึงแล้ว (ติ๊กสองอันสีเทา) — แสดงเฉพาะโหมด Super Apps (#arena-wa-mode ข้อ 2) · เว็บเดิม = ✓ / ✓✓ อ่านแล้ว เหมือนเดิม
  const [peerDelivered, setPeerDelivered] = useState(peer?.deliveredAt ?? 0);
  const wa = useWaMode();
  const [menu, setMenu] = useState(false);
  const [pinned, setPinned] = useState(!!following);
  const oneToOne = info.kind === "dm" && !info.isGroup;
  const trusted = useMemo(() => new Set(info.trusted), [info.trusted]);
  // #links-tap-outside: ลิงก์จากเพื่อน/คนเซิร์ฟเวอร์เดียวกัน/ของตัวเอง = เปิดทันที · คนอื่น = ถามก่อน
  const friends = useMemo(() => new Set(info.friends), [info.friends]);
  const linkSafe = (id: string) => id === me || trusted.has(id) || friends.has(id);
  const [askLink, setAskLink] = useState<string | null>(null);
  const closeAskLink = useCallback(() => setAskLink(null), []);
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const blocked = useMemo(() => new Set([...(blockedIds ?? []), ...(peer?.iBlocked ? [peer.id] : [])]), [blockedIds, peer?.iBlocked, peer?.id]);
  const [nsfwOk, setNsfwOk] = useState(() => {
    if (!info.nsfw || typeof window === "undefined") return true;
    try {
      return localStorage.getItem(`nsfw-ok:${info.room}`) === "1";
    } catch {
      return false;
    }
  });
  const [msgs, setMsgs] = useState<Message[]>([]);
  const [pending, setPending] = useState<{ nonce: string; content: string; failed: boolean; at: number; queued?: boolean; reply?: ReplyPreview }[]>([]);
  // ข้อมูลในเครื่อง (#esport-instant): เปิดห้องเห็นข้อความล่าสุดทันที (แม้ออฟไลน์) → hello จาก server แทนที่ทั้งชุด (ไม่ซ้ำ/ข้อความที่ถูกลบหายด้วย)
  const [fromCache, setFromCache] = useState(false);
  const [live, setLive] = useState(false);
  const synced = useRef(false);
  const [online, setOnline] = useState<string[]>([]);
  const [typing, setTyping] = useState<{ user: string; kind?: "voice" } | null>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const recordingTimer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const [text, setText] = useState("");
  const [status, setStatus] = useState("…");
  const [more, setMore] = useState(true);
  const [picker, setPicker] = useState(false);
  // #msg-forward: แผ่นล่างของข้อความ (กดค้าง/คลิกขวา/Enter) แทนแถวปุ่ม .acts เดิม · fwd = แผ่นเลือกห้องส่งต่อ
  const [selected, setSelected] = useState<string | null>(null);
  const [fwd, setFwd] = useState<string | null>(null);
  const [contactOpen, setContactOpen] = useState(false);
  const [fwdDone, setFwdDone] = useState<string[] | null>(null);
  const fwdT = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // #msg-reply: กำลังตอบกลับข้อความไหน (แถบเหนือช่องพิมพ์) · whoFor = แผ่น "ใครกดอีโมจิ" (#msg-react)
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [whoFor, setWhoFor] = useState<string | null>(null);
  const jump = useRef<{ id: string; seq: number; step: "near" | "around"; answered: boolean } | null>(null);
  // #chat-search: แถบค้นหา + คำที่ไฮไลต์ · windowed = กำลังดูช่วงเก่าที่ไม่ต่อกับข้อความล่าสุด (ข้อความใหม่ไม่ต่อท้าย · ไม่เก็บลงเครื่อง)
  const [searching, setSearching] = useState(false);
  const [mediaOpen, setMediaOpen] = useState(false); // #room-media
  const [mark, setMark] = useState<string | null>(null);
  const [removed, setRemoved] = useState<string | null>(null);
  const [windowed, setWindowedState] = useState(false);
  const windowedRef = useRef(false);
  const setWindowed = (v: boolean) => {
    windowedRef.current = v;
    setWindowedState(v);
  };
  const [flash, setFlash] = useState<string | null>(null);
  // #msg-pin-star: หมุดของห้อง (ทุกคนเห็น) · ดาวของฉัน (เห็นคนเดียว) · ดาวเปิดห้องจากหน้ารวม = ?at=<seq>&m=<id>
  const [pins, setPins] = useState<ReplyPreview[]>([]);
  const [stars, setStars] = useState<ReadonlySet<string>>(new Set());
  const goAt = useRef<{ id: string; seq: number } | null>(null);
  const replyTurn = useRef(0); // เริ่มตอบครั้งที่เท่าไร (อัปโหลดล้ม = คืนแถบเฉพาะเมื่อยังไม่ได้เริ่มตอบข้อความอื่น)
  const startReply = (id: string) => {
    const m = msgs.find((x) => x.id === id);
    if (!m || !info.canPost || !canReply(m)) return;
    replyTurn.current++;
    setReplyTo(m);
    requestAnimationFrame(() => input.current?.focus());
  };
  const longPress = useLongPress((id) => setSelected(id), startReply);
  const ws = useRef<WebSocket | null>(null);
  const list = useRef<HTMLDivElement | null>(null);
  const lastTyping = useRef(0);
  const lastRead = useRef(0);
  // #chat-bottom-stick: ยังอยู่ท้ายแชทไหม (กติกาใน lib/chat-stick) · lastAt = ตำแหน่งล่าสุดที่รู้ → แยกผู้ใช้เลื่อนออกจากรูปขยาย
  const stick = useRef(true);
  const lastAt = useRef<ScrollAt>({ top: 0, full: 0, view: 0 });
  const toEnd = useCallback(() => {
    if (!list.current) return;
    list.current.scrollTop = list.current.scrollHeight;
    lastAt.current = scrollAt(list.current);
  }, []);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const docInput = useRef<HTMLInputElement | null>(null);
  const audioInput = useRef<HTMLInputElement | null>(null);
  // #chat-buttons-check ④ (แผนตัดสิน · Kelvin เลือกไอคอนกล้อง 2 ธ.ค.): กดกล้อง → เมนู ถ่ายรูป / เลือกจากคลัง
  const cameraInput = useRef<HTMLInputElement | null>(null);
  const [attachMenu, setAttachMenu] = useState(false);
  // #chat-composer-plus: ปุ่ม + รวมทุกอย่าง (แผ่นล่าง) + 2 ปุ่มใช้บ่อย (ลำดับคงที่ตลอดที่เปิดห้อง)
  const can = useComposerCan();
  const [locOpen, setLocOpen] = useState(false);
  const [quick] = useState<ComposerAction[]>(() => (quickInit?.length ? quickInit.slice(0, 2) : ["camera", "sticker"]));
  const [upload, setUpload] = useState<Upload | null>(null);
  const [dragging, setDragging] = useState(false);
  const hiddenFiles = useMemo(() => new Set(info.filesHiddenFrom), [info.filesHiddenFrom]);
  /** ส่งต่อข้อความ WebSocket ของการโทร/ห้องเสียงให้ component โทร (ใช้ socket เดียวกัน ไม่เปิดเพิ่ม) */
  const bus = useMemo(() => new EventTarget(), []);
  const oneToOneRef = useRef(false);
  oneToOneRef.current = info.kind === "dm" && !info.isGroup;
  // โทรกลับจากแจ้งเตือนพลาดสาย (?callback=voice|video · #call-ring-max): ไม่โทรเองจากลิงก์ — ขึ้นปุ่ม "โทรกลับ <ชื่อ>" ให้แตะยืนยันก่อน
  // (กันคนส่งลิงก์นี้ในแชทหลอกให้เปิดไมค์/กล้อง · #chat-pr-sweep-review)
  const [callbackAsk, setCallbackAsk] = useState<"voice" | "video" | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const cb = q.get("callback");
    if (cb === null) return;
    q.delete("callback");
    history.replaceState(history.state, "", location.pathname + (q.size ? `?${q}` : "") + location.hash);
    if (peer && (cb === "voice" || cb === "video")) setCallbackAsk(cb);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // #photo-swipe: รูปที่ปัดดูได้ในห้องนี้ เรียงตามเวลา — เฉพาะข้อความที่โหลดมาแล้ว (ไม่ยิงคำขอเพิ่ม)
  // ไม่รวม: ข้อความที่ถูกลบ · รูปจากคนที่บล็อก · รูปที่ยังเบลอสำหรับผู้เยาว์ (จนกว่าจะกดเปิดในห้อง)
  const gallery = useMemo<PhotoItem[]>(() => {
    const out: PhotoItem[] = [];
    for (const m of msgs) {
      if (m.deleted_at || blocked.has(m.author_id)) continue;
      for (const k of m.attachments) {
        if (k.startsWith("file/")) continue;
        if (info.viewerTeen && !trusted.has(m.author_id) && !revealed.has(k)) continue;
        out.push({ key: `${m.id}:${k}`, media: k, src: mediaSrc(k, info.capabilityMedia) });
      }
    }
    return out;
  }, [msgs, blocked, info.viewerTeen, info.capabilityMedia, trusted, revealed]);
  /** ข้อความที่ลบแล้ว: ถ้ากำลังดูรูปของมันอยู่ = ไปรูปข้างเคียง ไม่แสดงค้าง */
  const goneIds = useMemo(() => new Set(msgs.filter((m) => m.deleted_at).map((m) => m.id)), [msgs]);
  // #call-bg-keep: กำลังโทร (กดโทร/สายเข้า → วาง) หรืออยู่ในห้องเสียง = ห้ามปิด socket เพราะอยู่พื้นหลัง
  const voiceBusy = useRef(false);
  // #call-bg-keep-fix1: กดวาง/ปฏิเสธตอน socket หลุด = เก็บไว้ ส่งทันทีที่ต่อใหม่ได้ (อีกฝั่งไม่ต้องรอ 30 วิ) ·
  // ออกจากหน้าไปแล้ว = หายไปกับหน้า → server จบเองเมื่อครบช่วงรอ
  const endQueue = useRef<unknown[]>([]);
  const inCall = () => onRoomSocket(info.room) || voiceBusy.current || endQueue.current.length > 0;
  const busyChanged = useRef<() => void>(() => {});
  const vid = useRef<VideoP2PHandle>(null); // #chat-video-p2p
  // #call-bg-keep-fix2: คำสั่งวางของสายที่ใช้ socket นี้ → ส่งก่อนปิด socket ตอนปิดหน้า
  const sendLeave = (s: WebSocket | null) => {
    const m = takeLeave(info.room);
    if (m && s?.readyState === WebSocket.OPEN) s.send(JSON.stringify(m));
  };
  useEffect(() => subscribeLine(() => busyChanged.current()), []);
  const setVoiceBusy = useCallback((v: boolean) => {
    voiceBusy.current = v;
    busyChanged.current();
  }, []);
  const shotSrc = useCallback((key: string) => mediaSrc(key, info.capabilityMedia), [info.capabilityMedia]);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const canCall = info.kind === "dm" && !info.isGroup && info.canPost;
  // โทรกลุ่มในแชทกลุ่ม (#esport-ring-groupcall) ผ่านห้องเสียง SFU เดียวกับห้องเซิร์ฟเวอร์
  const canGroupCall = info.kind === "dm" && info.isGroup && info.canPost;
  const hasVoice = info.kind === "channel" || canGroupCall;
  const [autoJoin, setAutoJoin] = useState(false);
  const [voiceCount, setVoiceCount] = useState(0);
  // #arena-nav-chat: ในห้องแชทมือถือ (หน้าเดียว) ซ่อนแถบล่าง+หัวของ Super Apps (ช่องพิมพ์อยู่ล่างสุด) · ออกจากห้อง = แถบกลับมา
  // #arena-responsive-chat: สองช่อง (แท็บเล็ตแนวนอน/คอม) = คงหัว + แถบ/rail ของ shell ไว้ แบบ WhatsApp Web
  useEffect(() => {
    const mq = window.matchMedia(TWO_PANE);
    let undo: (() => void) | null = null;
    const apply = () => {
      if (mq.matches) {
        undo?.();
        undo = null;
      } else if (!undo) undo = hideArenaNav();
    };
    apply();
    mq.addEventListener("change", apply);
    return () => {
      mq.removeEventListener("change", apply);
      undo?.();
    };
  }, []);
  useEffect(() => {
    const h = (e: Event) => {
      const m = (e as CustomEvent<ServerMsg>).detail;
      if (m.t === "voice") setVoiceCount(m.state.participants.length);
    };
    bus.addEventListener("msg", h);
    return () => bus.removeEventListener("msg", h);
  }, [bus]);
  // กดรับสายกลุ่มจากจอสายเข้า (?join=voice) = เข้าห้องเสียงเลย
  useEffect(() => {
    if (!hasVoice || new URLSearchParams(location.search).get("join") !== "voice") return;
    history.replaceState(null, "", location.pathname);
    if (callBusy()) return setStatus(u.callStay.busy);
    setAutoJoin(true);
    setVoiceOpen(true);
  }, [hasVoice]); // eslint-disable-line react-hooks/exhaustive-deps
  // #name-tap-dm: เมนูชื่อ → โทร = เปิด DM พร้อม ?call=voice → เริ่มโทรเมื่อเชื่อมต่อแล้ว
  // #chat-pr-sweep-fix173: โทรเองเฉพาะเมื่อมาจากเมนูในแอป (ตั๋วใช้ครั้งเดียวใน sessionStorage ที่ goPeer ตั้ง) ·
  // มาจากลิงก์ (คนอื่นส่ง ?call= มา) = ขึ้นปุ่ม "โทรหา <ชื่อ>" ให้แตะยืนยันก่อน — กันหลอกเปิดไมค์/กล้อง
  const autoCall = useRef<"voice" | "video" | null>(null);
  const [callAsk, setCallAsk] = useState<"voice" | "video" | null>(null);
  const callParam = useSearchParams().get("call"); // #tap-callback: ห้องที่เปิดอยู่แล้วก็ได้ ?call= ใหม่จากรายการแชทข้าง ๆ
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const c = q.get("call");
    if (c === null) return;
    q.delete("call");
    history.replaceState(history.state, "", `${location.pathname}${q.size ? `?${q}` : ""}`);
    const ticket = takeCallTicket();
    if (!canCall || (c !== "voice" && c !== "video")) return;
    if (!ticket || ticket.media !== c || (ticket.to !== peer?.id && ticket.to !== info.room)) setCallAsk(c);
    else if (live) startCallHere(c === "video");
    else autoCall.current = c;
  }, [canCall, callParam]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!live || !autoCall.current) return;
    const video = autoCall.current === "video";
    autoCall.current = null;
    startCallHere(video);
  }, [live]); // eslint-disable-line react-hooks/exhaustive-deps
  const startCallHere = (video: boolean) => {
    if (!startCall(info.room, video)) setStatus(u.callStay.busy);
  };
  const startGroupCall = () => {
    if (callBusy()) return setStatus(u.callStay.busy);
    setAutoJoin(true);
    setVoiceOpen(true);
  };

  // สถานะคู่สนทนา (#esport-call-offline): "ออนไลน์" / "เห็นล่าสุด 10 นาทีที่แล้ว" (คนที่ปิดแสดงออนไลน์ = ไม่แสดง) · ไม่นับตัวเอง
  const othersOnline = online.filter((x) => x !== me).length;
  const peerOn = !!peer && online.includes(peer.id);
  const [peerSeen, setPeerSeen] = useState<number | null>(peer?.lastSeen ?? null);
  const wasOn = useRef(false);
  // นาฬิกาเริ่มหลัง mount: render แรก (server + hydrate) ไม่มี "เห็นล่าสุด" → ข้อความไม่ต่างกันข้ามขอบนาที (React #418)
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    if (wasOn.current && !peerOn) setPeerSeen(Date.now());
    wasOn.current = peerOn;
  }, [peerOn]);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  const seenAt = peerSeen && now !== null ? peerSeen : null;
  const peerStatus = peerOn ? u.onlineNow : seenAt ? u.lastSeenAgo.replace("{t}", relTime(seenAt, now!, locale)) : null;
  // #chat-room-fit: สถานะสั้น (เวลาแบบย่อ ไม่มีคำนำหน้า) ใช้เมื่อบรรทัดสถานะวางไม่พอ · ข้อความเต็มอยู่ใน title
  // ขั้น 1 = คำนำหน้า + เวลาแบบย่อ · ขั้น 2 = เวลาแบบย่ออย่างเดียว
  const peerStatusMid = peerOn ? u.onlineNow : seenAt ? u.lastSeenAgo.replace("{t}", relTime(seenAt, now!, locale, "narrow")) : null;
  const peerStatusShort = peerOn ? u.onlineNow : seenAt ? relTime(seenAt, now!, locale, "narrow") : null;
  const [header, setHeader] = useState<HTMLElement | null>(null);
  const [hdrFit, setHdrFit] = useState<{ video: boolean; shortStatus: 0 | 1 | 2; tight: boolean }>({ video: true, shortStatus: 0, tight: false });
  const tightAt = useRef(0);
  const hasMenu = oneToOne && !!peer;
  const toggleFollow = async () => {
    const next = !pinned;
    setPinned(next);
    await fetch("/chat/api/follows", { method: "PUT", headers: { "Content-Type": "application/json", "x-csrf-token": csrfToken() }, body: JSON.stringify({ room: info.room, follow: next }) });
  };
  /**
   * #chat-room-fit: หัวห้องจอแคบ — ชื่อมาก่อน · สถานะไม่พอ = แบบสั้น · ชื่อยังไม่พอ = ปุ่มวิดีโอเข้าเมนู …
   * วัดจากฟอนต์จริง (ขนาดตัวหนังสือของแอป/ภาษา) · คิดจากความกว้างเมื่อมีปุ่มวิดีโอเสมอ → ไม่สลับไปมา
   */
  useEffect(() => {
    const h = header;
    if (!h || typeof ResizeObserver === "undefined") return;
    const canvas = document.createElement("canvas").getContext("2d");
    const width = (el: Element | null, text: string | null) => {
      if (!el || !text || !canvas) return 0;
      const cs = getComputedStyle(el);
      canvas.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      return canvas.measureText(text).width;
    };
    const decide = () => {
      const title = h.querySelector<HTMLElement>(".app-title");
      if (!title || !h.clientWidth) return;
      const hs = getComputedStyle(h);
      const gap = parseFloat(hs.columnGap) || 0;
      const videoBtn = h.querySelector<HTMLElement>("[data-testid=hdr-video]");
      const videoSpace = canCall && hasMenu ? (videoBtn?.getBoundingClientRect().width || 44) + gap : 0;
      // ที่ว่างของชื่อ = หัวห้อง − ปุ่ม/โลโก้อื่นที่แสดงอยู่ (ไม่ใช้ความกว้าง h1 ที่ยืด/หดตามเนื้อหา)
      const others = [...h.children].filter((c) => c !== title && c.getBoundingClientRect().width > 0);
      const used = others.reduce((n, c) => n + c.getBoundingClientRect().width + gap, 0);
      const withVideo = h.clientWidth - parseFloat(hs.paddingLeft) - parseFloat(hs.paddingRight) - used - (videoBtn ? 0 : videoSpace);
      const name = width(title.querySelector(".room-name"), info.title);
      const video = !videoSpace || name <= withVideo + 1;
      const room = video ? withVideo : withVideo + videoSpace;
      const stEl = title.querySelector(".peer-status") ?? title;
      const shortStatus: 0 | 1 | 2 = !peerStatus || width(stEl, peerStatus) <= room + 1 ? 0 : width(stEl, peerStatusMid) <= room + 1 ? 1 : 2;
      // ยังไม่พอ (ชื่อเห็นไม่ถึง ~6 ตัวอักษร) = หัวห้องแบบแน่น (ช่องว่างแคบ ซ่อนป้ายจำนวนออนไลน์ ดูได้ในแผงสมาชิก) · ค้างไว้จนจอกว้างขึ้นชัดเจน
      const nameEl = title.querySelector(".room-name");
      const needName = Math.min(name, 6 * (nameEl ? parseFloat(getComputedStyle(nameEl).fontSize) : 17));
      setHdrFit((x) => {
        let tight = x.tight;
        if (!tight && room < needName - 1) {
          tight = true;
          tightAt.current = h.clientWidth;
        } else if (tight && h.clientWidth > tightAt.current + 80) tight = false;
        return x.video === video && x.shortStatus === shortStatus && x.tight === tight ? x : { video, shortStatus, tight };
      });
    };
    const ro = new ResizeObserver(decide);
    // border-box: 344→360 ช่องว่างข้างเปลี่ยนพร้อมกัน (content-box เท่าเดิม = ไม่แจ้ง)
    ro.observe(h, { box: "border-box" });
    decide();
    void document.fonts?.ready.then(decide);
    return () => ro.disconnect();
  }, [header, canCall, hasMenu, info.title, peerStatus, peerStatusMid]);

  const people = useMemo(() => new Map(info.people.map((p) => [p.id, p])), [info.people]);
  // #call-stay: DirectCall อยู่ใน CallHost (layout) — ห้องแค่บอกว่าเปิดอยู่ + ส่งข้อมูลคู่สาย
  const seat = useRef<Seat | null>(null);
  const callProps = { u, peerName: info.title, peerAvatar: peer ? people.get(peer.id)?.avatar_url ?? null : null, peerId: peer?.id, shotSrc };
  useLayoutEffect(() => {
    if (info.kind !== "dm" || info.isGroup) return;
    const s: Seat = { room: info.room, Comp: DirectCall, props: callProps, send: (m) => sendWsRef.current(m) };
    seat.current = s;
    seatIn(s);
    return () => {
      seat.current = null;
      seatOut(s);
    };
  }, [info.room, info.kind, info.isGroup]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (seat.current) seatUpdate(seat.current, callProps);
  }, [callProps.u, callProps.peerName, callProps.peerAvatar, callProps.peerId, shotSrc]); // eslint-disable-line react-hooks/exhaustive-deps
  const stickers = useMemo(() => new Map(packs.flatMap((p) => p.stickers.map((s) => [s.id, s] as const))), [packs]);
  const who = (id: string) => (id === me ? u.you : nameOf(people.get(id), id.slice(0, 6)));
  // #typing-status: หัวห้อง — 1:1 = "กำลังพิมพ์…" · กลุ่ม/ห้อง = "<ชื่อ> กำลังพิมพ์…"
  const typingWord = typing?.kind === "voice" ? u.recordingVoice : u.typing;
  const typingLine = typing ? (oneToOne ? typingWord : `${who(typing.user)} ${typingWord}`) : null;
  useEffect(() => () => clearInterval(recordingTimer.current), []);

  useEffect(() => {
    synced.current = false;
    setFromCache(false);
    let alive = true;
    void loadRoom<Message>(me, info.room).then((cached) => {
      if (!alive || synced.current || !cached?.length) return;
      setMsgs(cached);
      setMore(cached.length > 0 && cached[0].seq > 1); // ครบทั้งห้องแล้ว = ไม่โชว์ปุ่ม "โหลดข้อความก่อนหน้า" แวบเดียว (ข้อความกระโดด → แตะไม่โดน)
      setFromCache(true);
    });
    void loadQueue(me, info.room).then((q) => {
      if (!alive || !q.length) return;
      setPending((p) => [...p, ...q.filter((x) => !p.some((y) => y.nonce === x.nonce)).map((x) => ({ ...x, failed: false, queued: true }))]);
      if (synced.current && ws.current?.readyState === WebSocket.OPEN) for (const x of q) ws.current.send(wire(x));
    });
    return () => {
      alive = false;
    };
  }, [me, info.room]);
  // เก็บข้อความล่าสุดลงเครื่อง (หลัง sync กับ server แล้วเท่านั้น)
  useEffect(() => {
    if (!synced.current || windowedRef.current) return;
    const t = setTimeout(() => void saveRoom(me, info.room, msgs), 400);
    return () => clearTimeout(t);
  }, [msgs, me, info.room]);
  // คิวส่งตอนออฟไลน์: เก็บไว้ในเครื่อง → เปิดแอปใหม่ก็ยังส่งต่อ (nonce เดิม = server ไม่ลงซ้ำ)
  useEffect(() => {
    void saveQueue(me, info.room, pending.filter((p) => p.queued && !p.failed).map(({ nonce, content, at, reply }) => ({ nonce, content, at, ...(reply ? { reply } : {}) })));
  }, [pending, me, info.room]);

  const sendWs = (m: unknown): boolean => {
    if (ws.current?.readyState === WebSocket.OPEN) {
      ws.current.send(JSON.stringify(m));
      return true;
    }
    queueCall(endQueue.current, m);
    return false;
  };
  const sendWsRef = useRef(sendWs);
  sendWsRef.current = sendWs;
  // #live-location: จุดใหม่ของฉันในห้องนี้ไปทาง socket ห้อง · ออกจากห้อง = ทิ้งจุดของคนอื่นจากหน่วยความจำ
  useEffect(() => {
    if (!liveOn) return;
    setLiveSender({
      room: info.room,
      send: (m) => {
        const s = ws.current;
        if (s?.readyState !== WebSocket.OPEN) return false;
        s.send(JSON.stringify(m));
        return true;
      },
    });
    return () => {
      setLiveSender(null);
      resetPoints();
    };
  }, [info.room, liveOn]);
  const markRead = useCallback(() => {
    if (document.visibilityState !== "visible" || Date.now() - lastRead.current < READ_EVERY_MS) return;
    lastRead.current = Date.now();
    if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify({ t: "read" }));
  }, []);

  useEffect(() => {
    let stop = false;
    let retry: ReturnType<typeof setTimeout>;
    let delay = 1000;
    let callDelay = 300;
    // heartbeat + แอปพักหลัง (#esport-call-offline): ping ทุก 25 วิ (server ตอบเองไม่ปลุก DO) ·
    // ซ่อนแอปเกิน 60 วิ = ปิด socket (ไม่นับออนไลน์ สายเข้าไปทาง push) · กลับมา = ต่อใหม่ทันที
    let pinger: ReturnType<typeof setInterval> | undefined;
    let sleepTimer: ReturnType<typeof setTimeout> | undefined;
    let asleep = false;
    const open = () => {
      clearTimeout(retry);
      // หน้าซ่อนอยู่ตอนต่อ (#arena-call-push) = บอก server ว่า "ไม่ได้ดูห้อง" → สาย/ข้อความไป push
      const q = new URLSearchParams({ hold: heldIn(info.room) ?? "-", v: voiceBusy.current ? "1" : "0", cl: "1" });
      if (document.visibilityState === "hidden") q.set("away", "1");
      const s = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/chat/api/rt/${encodeURIComponent(info.room)}?${q}`);
      ws.current = s;
      s.onopen = () => {
        // ต่อติด = ลบเฉพาะข้อความสถานะการเชื่อมต่อ · เหตุผลที่เพิ่งบอกผู้ใช้ (เช่น "กำลังโทรอยู่ …") ต้องยังอยู่
        setStatus((x) => (x === "…" || x === "reconnecting…" ? "" : x));
        delay = 1000;
        callDelay = 300;
        // คำสั่งวางที่ค้างตอนหลุด → ส่งก่อนอย่างอื่น แล้วนับเวลาปิดตอนอยู่พื้นหลังใหม่
        if (endQueue.current.length) {
          for (const m of endQueue.current.splice(0)) s.send(JSON.stringify(m));
          busyChanged.current();
        }
        clearInterval(pinger);
        pinger = setInterval(() => {
          if (s.readyState === WebSocket.OPEN) s.send(JSON.stringify({ t: "ping" }));
        }, PING_EVERY_MS);
      };
      s.onclose = (e) => {
        if (ws.current === s) {
          clearInterval(pinger);
          setLive(false);
        }
        if (stop || asleep || ws.current !== s) return;
        if (e.code === 4003) return setStatus("access revoked");
        setStatus("reconnecting…");
        // #call-bg-keep: หลุดระหว่างสาย (หรือมีคำสั่งวางค้าง) = ต่อใหม่เร็วแม้อยู่พื้นหลัง (server รอ 30 วิ) 300 ms → ถอยถึง 2 วิ ·
        // นอกสาย = ถอยเวลาเหมือนเดิม
        if (inCall()) {
          retry = setTimeout(open, callDelay);
          callDelay = Math.min(callDelay * 2, 2000);
          return;
        }
        retry = setTimeout(open, delay);
        delay = Math.min(delay * 2, 30_000); // ไม่ reconnect รัว
      };
      s.onmessage = (e) => {
        const m = JSON.parse(e.data) as ServerMsg;
        if (m.t === "pong") return;
        if (m.t === "vid") return vid.current?.onMsg(m);
        // #android-share-fallback: ภาพจากคู่สายระหว่างโทร → DirectCall ขึ้นเต็มพื้นที่วิดีโอ (ข้อความยังเข้าแชทตามปกติ)
        if (oneToOneRef.current && m.t === "message") feed(info.room, m);
        if (m.t === "call" || m.t === "voice" || isCallError(m)) {
          if (oneToOneRef.current && m.t !== "voice") feed(info.room, m);
          bus.dispatchEvent(new CustomEvent("msg", { detail: m }));
          if (m.t !== "error") return;
        }
        if (m.t === "hello") {
          synced.current = true;
          setFromCache(false);
          setLive(true);
          if (!windowedRef.current) {
            setMsgs(m.history);
            setMore(m.history.length >= PAGE);
          }
          // ส่งข้อความที่ค้างในคิว (ออฟไลน์/ต่อใหม่) — nonce เดิม server ไม่ลงซ้ำ
          setPending((p) => {
            for (const x of p) if (x.queued && !x.failed) s.send(wire(x));
            return p;
          });
          setOnline(m.online);
          resetPoints(m.live);
          setPins(m.pins ?? []);
          lastRead.current = 0;
          markRead();
          vid.current?.flush();
        } else if (m.t === "message") {
          if (!windowedRef.current) setMsgs((x) => (x.some((y) => y.id === m.message.id) ? x : [...x, m.message]));
          else if (m.message.author_id === me) s.send(JSON.stringify({ t: "window" })); // ส่งเองระหว่างดูช่วงเก่า = กลับไปล่าสุด
          setTyping((t) => (t?.user === m.message.author_id ? null : t)); // ส่งแล้ว = เลิกแสดงกำลังพิมพ์
          if (!windowedRef.current) markRead();
        } else if (m.t === "update") {
          // reactions ไม่มากับ update (ยอดของแต่ละคนไม่เท่ากัน) → คงของเดิม · ลบแล้ว = ไม่มี
          setMsgs((x) => x.map((y) => (y.id === m.message.id ? { ...m.message, reactions: m.message.deleted_at ? undefined : y.reactions } : y)));
          if (m.message.live !== undefined && !(m.message.live && "until" in m.message.live && !m.message.live.end)) dropPoint(m.message.id);
          if (m.message.deleted_at) setRemoved(m.message.id);
          if (m.message.deleted_at) setWhoFor((w) => (w === m.message.id ? null : w));
        } else if (m.t === "reply_src") {
          setMsgs((x) => x.map((y) => (y.reply_to === m.reply.id && !y.deleted_at ? { ...y, reply: m.reply } : y)));
          setPending((p) => p.map((y) => (y.reply?.id === m.reply.id ? { ...y, reply: m.reply } : y)));
        } else if (m.t === "react") setMsgs((x) => x.map((y) => (y.id === m.id ? { ...y, reactions: m.reactions } : y)));
        else if (m.t === "transcript") window.dispatchEvent(new CustomEvent(TRANSCRIPT_EVENT, { detail: m.key }));
        else if (m.t === "live") putPoint(m.live);
        else if (m.t === "pins") setPins(m.pins);
        else if (m.t === "stars") setStars(new Set(m.ids));
        else if (m.t === "history") {
          if (jump.current) jump.current.answered = true;
          setMsgs((x) => [...m.messages.filter((y) => !x.some((z) => z.id === y.id)), ...x]);
          setMore(m.messages.length >= PAGE);
        } else if (m.t === "window") {
          if (jump.current) jump.current.answered = true;
          if (m.append) {
            // ต่อท้ายเฉพาะตอนยังดูช่วงเก่าอยู่ (กดล่าสุดไปแล้ว = คำตอบเก่า ทิ้ง)
            if (!windowedRef.current) return;
            setMsgs((x) => [...x, ...m.messages.filter((y) => !x.some((z) => z.id === y.id))]);
          } else {
            setMsgs(m.messages);
            setMore(m.messages.length > 0 && m.messages[0].seq > 1);
          }
          const latest = m.latest;
          setWindowed(!latest);
          if (latest) {
            if (!m.append && !jump.current) stick.current = true;
            markRead();
          }
        } else if (m.t === "presence") setOnline(m.online);
        else if (m.t === "read") {
          if (m.user_id !== me) setPeerRead((x) => Math.max(x, m.at));
        } else if (m.t === "delivered") {
          if (m.user_id !== me) setPeerDelivered((x) => Math.max(x, m.at));
        }
        else if (m.t === "typing") {
          if (m.user_id === me) return;
          setTyping({ user: m.user_id, kind: m.kind });
          clearTimeout(typingTimer.current);
          typingTimer.current = setTimeout(() => setTyping((t) => (t?.user === m.user_id ? null : t)), 4000);
        } else if (m.t === "ack") setPending((p) => p.filter((x) => x.nonce !== m.nonce));
        else if (m.t === "error") {
          // #msg-reply: ต้นฉบับไม่อยู่แล้ว → แตะส่งใหม่ = ส่งเป็นข้อความธรรมดา
          if (m.nonce) setPending((p) => p.map((x) => (x.nonce === m.nonce ? { ...x, failed: true, queued: false, ...(m.code === "invalid_reply" ? { reply: undefined } : {}) } : x)));
          if (PIN_ERRORS.test(m.code)) return setStatus(m.code === "room_pin_limit" ? u.msgPin.limit : u.msgPin.denied);
          reportClientError({ area: "message", code: errorCode(m.code, "send_error") });
          setStatus(m.code === "invalid_reply" ? u.msgReply.gone : /^(not_reactable|invalid_emoji|announcements_only)$/.test(m.code) ? u.react.denied : u.safetyErrors[m.code] ?? u.callErrors[m.code] ?? m.code);
        }
      };
    };
    open();
    // อยู่พื้นหลังครบเวลา = ปิด socket · กำลังโทร/อยู่ห้องเสียง = ไม่ปิด (#call-bg-keep) · สายจบขณะยังอยู่พื้นหลัง = เริ่มนับใหม่
    const armSleep = () => {
      clearTimeout(sleepTimer);
      if (document.visibilityState !== "hidden" || inCall()) return;
      // #chat-video-p2p: กำลังขอ/ส่งวิดีโออยู่ = ยังไม่ปิด ดูใหม่รอบหน้า
      if (vid.current?.busy()) return void (sleepTimer = setTimeout(armSleep, 30_000));
      sleepTimer = setTimeout(() => {
        if (inCall()) return;
        asleep = true;
        clearInterval(pinger);
        ws.current?.close(1000, "background");
      }, (globalThis as { __bgCloseMs?: number }).__bgCloseMs ?? BACKGROUND_CLOSE_MS); // E2E ย่นเวลาได้
    };
    busyChanged.current = armSleep;
    const vis = () => {
      clearTimeout(sleepTimer);
      const hidden = document.visibilityState === "hidden";
      // จอดับ/สลับแอป → บอก server ทันที (ไม่ต้องรอ socket ปิด 60–75 วิ) · กลับมา = นับว่าดูห้องอีกครั้ง
      if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify({ t: "vis", hidden }));
      if (hidden) return armSleep();
      const cur = ws.current;
      if (asleep || !cur || cur.readyState === WebSocket.CLOSED || cur.readyState === WebSocket.CLOSING) {
        asleep = false;
        delay = 1000;
        open();
      } else if (cur.readyState === WebSocket.OPEN) cur.send(JSON.stringify({ t: "ping" }));
      markRead();
    };
    const back = () => vis();
    // ปิดหน้า/ออกจากเว็บ (ไม่ใช่เก็บเข้า bfcache) = วางสายก่อน socket ปิด
    const hide = (e: PageTransitionEvent) => {
      if (!e.persisted) sendLeave(ws.current);
    };
    window.addEventListener("pagehide", hide);
    document.addEventListener("visibilitychange", vis);
    window.addEventListener("online", back);
    window.addEventListener("pageshow", back);
    return () => {
      stop = true;
      busyChanged.current = () => {};
      clearTimeout(retry);
      clearTimeout(sleepTimer);
      clearInterval(pinger);
      document.removeEventListener("visibilitychange", vis);
      window.removeEventListener("online", back);
      window.removeEventListener("pageshow", back);
      window.removeEventListener("pagehide", hide);
      // #call-stay: กำลังโทรอยู่ = สายรับ socket เส้นนี้ไปถือต่อ (ไม่วาง ไม่ปิด)
      // eslint-disable-next-line react-hooks/exhaustive-deps -- ต้องการค่าล่าสุดตอนออกจากห้อง
      if (keep(info.room, ws.current, endQueue.current)) return;
      sendLeave(ws.current);
      ws.current?.close();
    };
  }, [info.room, markRead, bus]); // eslint-disable-line react-hooks/exhaustive-deps

  // ข้อความใหม่ + อยู่ท้ายแชท = เลื่อนลงก่อนวาดจอ (useLayoutEffect) — เดิม useEffect วาดข้อความใหม่ที่ตำแหน่งเก่า 1 เฟรมแล้วค่อยกระโดด
  // (ผู้ใช้เห็นกระตุก · ถ้าเลื่อนขึ้นในเฟรมนั้นจะโดนดึงกลับลงล่าง — ต้นเหตุ composer-plus flaky: ปุ่มเปิดแผนที่ "ถูกบัง")
  useLayoutEffect(() => {
    if (stick.current) toEnd();
  }, [msgs, toEnd]);
  // #msg-reply: ช่องข้อความเตี้ยลง (แถบตอบกลับ/อัปโหลด/คีย์บอร์ด) → อยู่ท้ายแชท = ยังเห็นข้อความล่าสุด
  useEffect(() => {
    const el = list.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      if (stick.current) toEnd();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [toEnd]);
  // #name-tap-dm: กลับจาก DM → เลื่อนไปตำแหน่งเดิม (ข้อความที่แตะชื่อ อยู่ระยะเดิมจากขอบบน) · ไม่เจอในที่โหลดมา = ล่างสุดตามปกติ
  useEffect(() => {
    if (!msgs.length || !list.current) return;
    let saved: { id: string; top: number } | null = null;
    try {
      saved = JSON.parse(sessionStorage.getItem(anchorKey(info.room)) ?? "null");
    } catch {}
    if (!saved) return;
    const el = list.current.querySelector<HTMLElement>(`[data-mid="${CSS.escape(saved.id)}"]`);
    if (!el) return;
    stick.current = false;
    list.current.scrollTop = el.offsetTop - saved.top;
    try {
      sessionStorage.removeItem(anchorKey(info.room));
    } catch {}
  }, [msgs, info.room]);

  /** #msg-reply/#chat-search: ไปที่ข้อความ + ไฮไลต์ · ยังไม่โหลด = ใกล้ → ขอต่อเนื่อง · ไกล → เปิดช่วงรอบ ๆ */
  const showOriginal = (id: string) => {
    const el = list.current?.querySelector<HTMLElement>(`[data-mid="${CSS.escape(id)}"]`);
    if (!el) return false;
    stick.current = false;
    el.scrollIntoView({ block: "center" });
    el.focus({ preventScroll: true });
    setFlash(id);
    return true;
  };
  const askAround = (id: string, seq: number) => {
    jump.current = { id, seq, step: "around", answered: false };
    sendWs({ t: "window", around: seq });
  };
  const jumpTo = (p: { id: string; seq?: number }) => {
    if (showOriginal(p.id)) {
      jump.current = null;
      return;
    }
    if (!p.seq) return setStatus(u.msgReply.tooFar);
    if (ws.current?.readyState !== WebSocket.OPEN) return setStatus(u.roomSearch.failed);
    stick.current = false;
    setStatus(u.msgReply.finding);
    const first = msgs[0]?.seq ?? 0;
    if (first > p.seq && first - p.seq <= JUMP_NEAR) {
      jump.current = { id: p.id, seq: p.seq, step: "near", answered: false };
      sendWs({ t: "history", before: first, to: p.seq });
    } else askAround(p.id, p.seq);
  };
  useEffect(() => {
    const j = jump.current;
    if (!j) return;
    if (showOriginal(j.id)) {
      jump.current = null;
      setStatus("");
    } else if (j.answered) {
      if (j.step === "near") return askAround(j.id, j.seq);
      jump.current = null;
      setStatus(u.msgReply.tooFar);
    }
  }, [msgs]); // eslint-disable-line react-hooks/exhaustive-deps
  // #msg-pin-star: เปิดจากหน้า "ข้อความติดดาว" → ไปที่ข้อความเมื่อเชื่อมต่อแล้ว (อ่านพารามิเตอร์ครั้งเดียว)
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const [seq, id] = [Number(q.get("at")), q.get("m")];
    if (!q.has("at")) return;
    q.delete("at");
    q.delete("m");
    history.replaceState(history.state, "", `${location.pathname}${q.size ? `?${q}` : ""}`);
    if (id && Number.isSafeInteger(seq) && seq > 0) goAt.current = { id, seq };
  }, []);
  useEffect(() => {
    if (!live || !goAt.current) return;
    const to = goAt.current;
    goAt.current = null;
    jumpTo(to);
  }, [live]); // eslint-disable-line react-hooks/exhaustive-deps
  const goLatest = () => {
    jump.current = null;
    sendWs({ t: "window" });
  };
  // หลุดกลางทาง = เลิกหา (กดใหม่ได้)
  useEffect(() => {
    if (live || !jump.current) return;
    jump.current = null;
  }, [live]);
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 2000);
    return () => clearTimeout(t);
  }, [flash]);

  // Esc ปิดเมนูข้อความ (#esport-responsive) · เมนูอื่น = useOutsideClose
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setSelected(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // #photo-viewer ข้อ 3: รูป/สติกเกอร์โหลดเสร็จหลังเลื่อนลงล่างแล้ว = ความสูงเพิ่ม → ค้างห่างจากล่าง
  // เลื่อนตามเฉพาะตอนอยู่ท้ายแชท (stick) · คนที่เลื่อนอ่านของเก่าอยู่ไม่กระโดด · load ไม่ bubble → ฟังแบบ capture
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const onLoad = (e: Event) => {
      if (stick.current && e.target instanceof HTMLImageElement) toEnd();
    };
    el.addEventListener("load", onLoad, true);
    return () => el.removeEventListener("load", onLoad, true);
  }, [toEnd]);

  // คีย์บอร์ดมือถือ (iOS ไม่ย่อ dvh): ใช้ความสูง visualViewport จริง ช่องพิมพ์ไม่ถูกบัง
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const root = document.documentElement;
    const fit = () => {
      root.style.setProperty("--vvh", `${Math.round(vv.height)}px`);
      if (stick.current) toEnd();
    };
    fit();
    vv.addEventListener("resize", fit);
    return () => {
      vv.removeEventListener("resize", fit);
      root.style.removeProperty("--vvh");
    };
  }, [toEnd]);

  const input = useRef<HTMLTextAreaElement | null>(null);

  // #name-tap-dm: แตะชื่อ/รูปผู้ส่ง (ห้องกลุ่ม/ช่อง) = แชทส่วนตัวกับคนนั้น · กดค้าง/คลิกขวา = เมนู ดูโปรไฟล์/โทร/@กล่าวถึง
  const router = useRouter();
  const [nameMenu, setNameMenu] = useState<{ user: string; msg: string } | null>(null);
  // #photo-viewer ข้อ 2: ปุ่มย้อนกลับของแอป (window.__arenaBack) ปิดแผ่น/เมนูที่เปิดอยู่ก่อน ไม่ออกจากห้อง
  const sheets = useRef({ open: false, close: () => {} });
  sheets.current.open = locOpen || !!callAsk || !!callbackAsk;
  sheets.current.close = () => {
    setLocOpen(false);
    setCallAsk(null);
    setCallbackAsk(null);
  };
  useEffect(() => pushLayer(() => (sheets.current.open ? (sheets.current.close(), true) : false)), []);
  const press = useRef<{ timer: ReturnType<typeof setTimeout> | null; long: boolean }>({ timer: null, long: false });
  const keepPlace = (msgId: string) => {
    const el = list.current?.querySelector<HTMLElement>(`[data-mid="${CSS.escape(msgId)}"]`);
    if (!el || !list.current) return;
    try {
      sessionStorage.setItem(anchorKey(info.room), JSON.stringify({ id: msgId, top: el.offsetTop - list.current.scrollTop }));
    } catch {}
  };
  const goPeer = (userId: string, msgId: string, extra = "") => {
    keepPlace(msgId);
    setNameMenu(null);
    const media = extra.match(/[?&]call=(voice|video)/)?.[1];
    if (media === "voice" || media === "video") setCallTicket(userId, media);
    router.push(`/dm/${userId}?from=${encodeURIComponent(info.room)}${extra}`);
  };
  const nameTapProps = (userId: string, msgId: string) => ({
    type: "button" as const,
    "data-testid": "msg-author",
    "aria-haspopup": "menu" as const,
    "aria-label": u.nameTap.openDm.replace("{name}", who(userId)),
    onClick: (e: React.MouseEvent) => {
      e.stopPropagation();
      if (press.current.long) {
        press.current.long = false;
        return;
      }
      goPeer(userId, msgId);
    },
    onPointerDown: (e: React.PointerEvent) => {
      if (e.pointerType === "mouse") return;
      press.current.long = false;
      press.current.timer = setTimeout(() => {
        press.current.long = true;
        setNameMenu({ user: userId, msg: msgId });
      }, 500);
    },
    onPointerUp: () => press.current.timer && clearTimeout(press.current.timer),
    onPointerLeave: () => press.current.timer && clearTimeout(press.current.timer),
    onPointerCancel: () => press.current.timer && clearTimeout(press.current.timer),
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setNameMenu({ user: userId, msg: msgId });
    },
  });
  // #links-tap-outside: แตะที่ว่าง/Esc/ย้อนกลับ = ปิด · เปิดได้ครั้งละ 1 เมนู
  const menuBox = useRef<HTMLSpanElement | null>(null);
  const nameBox = useRef<HTMLDivElement | null>(null);
  const attachBox = useRef<HTMLDivElement | null>(null);
  const pickerBox = useRef<HTMLDivElement | null>(null);
  useOutsideClose(menu, () => setMenu(false), [menuBox]);
  useOutsideClose(!!nameMenu, () => setNameMenu(null), [nameBox]);
  useOutsideClose(attachMenu, () => setAttachMenu(false), [attachBox, "[data-testid=attach-btn]"]);
  useOutsideClose(picker, () => setPicker(false), [pickerBox, "[data-testid=quick-sticker]"]);
  const mention = (userId: string) => {
    const name = people.get(userId)?.username;
    setNameMenu(null);
    if (!name) return;
    setText((t) => `${t}${t && !/\s$/.test(t) ? " " : ""}@${name} `);
    requestAnimationFrame(() => input.current?.focus());
  };

  /** คอม (เมาส์/คีย์บอร์ด): Enter ส่ง · Shift+Enter ขึ้นบรรทัด · จอสัมผัส: Enter ขึ้นบรรทัด กดปุ่มส่ง · ไม่ส่งระหว่างพิมพ์ IME */
  /** ส่งแบบ optimistic (#esport-realtime): ขึ้นทันที → ยืนยันเมื่อ server ตอบ · ไม่ได้คำตอบ 10 วิ/ถูกปฏิเสธ = ส่งไม่สำเร็จ แตะเพื่อส่งใหม่ */
  function sendOptimistic(content: string, nonce = crypto.randomUUID(), reply?: ReplyPreview) {
    const ok = ws.current?.readyState === WebSocket.OPEN && synced.current;
    // ออฟไลน์ = เข้าคิว ส่งเองเมื่อเน็ตกลับ (ไม่ขึ้น "ส่งไม่สำเร็จ") · ออนไลน์แต่ server ไม่ตอบ 10 วิ = ส่งไม่สำเร็จ แตะส่งใหม่
    setPending((p) => [...p.filter((x) => x.nonce !== nonce), { nonce, content, failed: false, at: Date.now(), queued: true, reply }]);
    if (ok) {
      ws.current!.send(wire({ nonce, content, reply }));
      setTimeout(
        () =>
          setPending((p) =>
            p.map((x) => {
              if (x.nonce !== nonce || x.failed || !navigator.onLine) return x;
              reportClientError({ area: "message", code: "ack_timeout" }); // ซ้ำใน 10 วิ = ส่งครั้งเดียว (กัน StrictMode เรียกซ้ำ)
              return { ...x, failed: true };
            }),
          ),
        10_000,
      );
    }
    stick.current = true;
  }
  /** #msg-reply: ใช้การตอบกลับที่ค้างอยู่กับข้อความที่กำลังส่ง (ทุกชนิด) แล้วปิดแถบ */
  function takeReply(): { reply_to?: string } {
    if (!replyTo) return {};
    setReplyTo(null);
    return { reply_to: replyTo.id };
  }
  /** รูป/ไฟล์: อัปโหลดล้มหรือยกเลิก = คืนแถบตอบกลับเดิม (ไม่ทับการตอบที่เริ่มใหม่ระหว่างรอ) */
  function holdReply() {
    const [was, turn] = [replyTo, replyTurn.current];
    return { re: takeReply(), giveBack: () => void (was && replyTurn.current === turn && setReplyTo(was)) };
  }
  const replyNow = replyTo ? (msgs.find((x) => x.id === replyTo.id) ?? replyTo) : null; // แก้/ลบระหว่างพิมพ์ = แถบเปลี่ยนตาม
  const rulesFor = (author: string | undefined): QuoteRules => ({
    guard: info.viewerTeen && !!author && !trusted.has(author),
    hideFile: !!author && hiddenFiles.has(author),
    src: (k) => mediaSrc(k, info.capabilityMedia),
    sticker: (id) => {
      const st = stickers.get(id);
      return st ? (st.animated ? st.still : st.url) ?? undefined : undefined;
    },
    deletedText,
  });
  const reactTo = (id: string, emoji: string | null) => {
    if (ws.current?.readyState !== WebSocket.OPEN) return setStatus(u.react.offline);
    sendWs({ t: "react", id, emoji });
  };
  const pinMsg = (id: string, on: boolean) => {
    if (ws.current?.readyState !== WebSocket.OPEN) return setStatus(u.react.offline);
    sendWs({ t: "pin", id, on });
  };
  const starMsg = async (id: string, on: boolean) => {
    try {
      await api(`/chat/api/rooms/${encodeURIComponent(info.room)}/messages/${encodeURIComponent(id)}/star`, { method: "PUT", body: JSON.stringify({ starred: on }) });
      setStars((x) => {
        const next = new Set(x);
        if (on) next.add(id);
        else next.delete(id);
        return next;
      });
      setStatus(on ? u.msgStar.added : u.msgStar.removed);
    } catch (e) {
      setStatus(e instanceof Error && e.message === "star_limit" ? u.msgStar.limit : u.msgStar.failed);
    }
  };
  function send(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    sendOptimistic(text, undefined, replyNow ? replyPreview(replyNow) : undefined);
    setReplyTo(null);
    setText("");
  }
  function onType(v: string) {
    setText(v);
    if (Date.now() - lastTyping.current > TYPING_EVERY_MS) {
      lastTyping.current = Date.now();
      sendWs({ t: "typing" });
    }
  }
  /** #typing-status: อัดเสียงอยู่ = ส่ง "กำลังอัดเสียง" ทุก 3 วิ จนปล่อย */
  function onRecording(on: boolean) {
    clearInterval(recordingTimer.current);
    if (!on) return;
    sendWs({ t: "typing", kind: "voice" });
    recordingTimer.current = setInterval(() => sendWs({ t: "typing", kind: "voice" }), TYPING_EVERY_MS);
  }
  /** #photo-multi: เลือก/ถ่าย/วาง/ลากวาง → หน้าดูก่อนส่ง (เปิดอยู่แล้ว = เพิ่มเข้าไป) */
  const [photoOpen, setPhotoOpen] = useState(false);
  const [photoAdd, setPhotoAdd] = useState<File[]>([]);
  const addPhotos = (files: File[]) => {
    if (!files.length || !info.canPost) return;
    setPhotoAdd(files);
    setPhotoOpen(true);
  };

  /** ข้อความเสียง (#esport-voice-msg): อัปโหลดผ่านระบบไฟล์ → ส่งเป็นข้อความ · ล้มเหลว = เก็บคลิปไว้ในเครื่องให้กดส่งซ้ำ */
  const [voiceSending, setVoiceSending] = useState(false);
  const [voiceFailed, setVoiceFailed] = useState<VoiceClip[]>([]);
  const voiceReply = useRef(new WeakMap<VoiceClip, { reply_to?: string }>()); // ส่งซ้ำ = ยังตอบกลับข้อความเดิม
  async function sendVoice(c: VoiceClip) {
    const re = voiceReply.current.get(c) ?? takeReply();
    voiceReply.current.set(c, re);
    setVoiceSending(true);
    try {
      const key = await uploadVoice(info.room, c.blob, c.dur, c.wave);
      sendWs({ t: "send", nonce: crypto.randomUUID(), attachments: [key], ...re });
      stick.current = true;
      setStatus("");
    } catch (e) {
      setVoiceFailed((x) => [...x, c]);
      const code = e instanceof Error ? e.message : "";
      reportClientError({ area: "voice", code: errorCode(e, "upload_failed"), mime: c.blob.type, size: c.blob.size, status: (e as { status?: number }).status ?? null });
      setStatus(u.safetyErrors[code] ?? u.voiceFailedRetry);
    }
    setVoiceSending(false);
  }

  /** #chat-composer-plus: ทำงานของปุ่ม (จากแผ่น + หรือปุ่มใช้บ่อย) + นับว่าใช้ (ต่อบัญชี · ไม่รอผล) */
  function doAction(a: ComposerAction | "library" | "audio") {
    const counted: ComposerAction = a === "library" ? "camera" : a === "audio" ? "file" : a;
    void fetch("/chat/api/composer/usage", { method: "POST", headers: { "Content-Type": "application/json", "x-csrf-token": csrfToken() }, body: JSON.stringify({ action: counted }) }).catch(() => {});
    if (a === "camera") cameraInput.current?.click();
    else if (a === "library") fileInput.current?.click();
    else if (a === "file") docInput.current?.click();
    else if (a === "audio") audioInput.current?.click();
    else if (a === "sticker") setPicker((x) => !x);
    else if (a === "location") setLocOpen(true);
  }
  const fileOk = info.files.allowed && !upload;
  const QUICK: Record<ComposerAction, { icon: IconName; label: string; testid: string; disabled?: boolean; onClick: () => void; expanded?: boolean }> = {
    // กล้อง = เมนู ถ่ายรูป / เลือกจากคลัง ตาม #79 (นับตอนเลือกในเมนู)
    camera: { icon: ATTACH_ICON, label: u.attach, testid: "attach-btn", expanded: attachMenu, onClick: () => setAttachMenu((x) => !x) },
    file: { icon: "paperclip", label: info.files.allowed ? u.attachFile : u.filesDisabledHere, testid: "quick-file", disabled: !fileOk, onClick: () => doAction("file") },
    sticker: { icon: STICKER_ICON, label: u.stickers, testid: "quick-sticker", expanded: picker, onClick: () => doAction("sticker") },
    location: { icon: "map-pin", label: u.shareLocation, testid: "quick-location", onClick: () => doAction("location") },
  };

  /** #84-plus-menu: แถวเมนู + (เฉพาะที่มีจริง · เครื่องไม่รองรับ = ซ่อน) */
  const PLUS_ROWS: PlusRow[] = [
    { key: "file", icon: "file-text", label: u.plusRows.file, disabled: !fileOk },
    { key: "library", icon: "image-plus", label: u.plusRows.photos },
    { key: "video", icon: VIDEO_ICON, label: u.vid.row, hidden: !info.video || !peer || peer.iBlocked },
    { key: "camera", icon: ATTACH_ICON, label: u.plusRows.camera, hidden: !can.camera },
    { key: "audio", icon: "file-audio", label: u.plusRows.audio, disabled: !fileOk },
    { key: "location", icon: "map-pin", label: u.plusRows.location, hidden: !can.location },
    { key: "sticker", icon: STICKER_ICON, label: u.plusRows.sticker },
    { key: "contact", icon: "users", label: u.contact.plus, disabled: !info.canPost },
  ];

  /** ไฟล์ทั่วไป (#esport-files): ตรวจขนาดก่อน · อัปโหลดมี progress/ยกเลิก · server ตรวจชนิดจริงอีกชั้น */
  async function attachDoc(file: File) {
    if (upload) return;
    if (file.size > info.files.maxBytes) {
      setStatus(`${u.error}: ${u.safetyErrors.file_too_large}`);
      return;
    }
    const { re, giveBack } = holdReply();
    try {
      const key = await uploadFile(
        info.room,
        file,
        (loaded, total) => setUpload((x) => (x ? { ...x, loaded, total } : x)),
        (xhr) => setUpload({ name: file.name, loaded: 0, total: file.size, xhr }),
      );
      sendWs({ t: "send", nonce: crypto.randomUUID(), attachments: [key], ...re });
      setStatus("");
      stick.current = true;
    } catch (e) {
      const code = e instanceof Error ? e.message : "";
      if (code !== "aborted") reportClientError({ area: "file", code: errorCode(e, "upload_failed"), mime: file.type || null, size: file.size });
      setStatus(code === "aborted" ? u.fileCancelled : `${u.error}: ${u.safetyErrors[code] ?? code}`);
      giveBack();
    }
    setUpload(null);
  }
  function pickDropped(files: File[]) {
    const photos = files.filter(isPhoto);
    if (photos.length) addPhotos(photos);
    else if (photoOpen || !files[0]) return;
    else if (info.files.allowed) void attachDoc(files[0]);
    else setStatus(u.filesDisabledHere);
  }

  // ห้อง 18+: ผู้ใหญ่ต้องกดยืนยันก่อนเข้า (วัยรุ่นเข้าไม่ได้ตั้งแต่ฝั่ง server)
  if (!nsfwOk) {
    return (
      <div className="chat">
        <header className="app-top">
          <BackLink href={back} label={u.back} />
          <L href="/home" className="brand-sm wa-logo" data-arena-logo data-testid="arena-logo"><Logo size={32} /></L>
          <h1 className="app-title">{info.title} <span className="badge">18+</span></h1>
        </header>
        <section className="card stack" style={{ margin: 16 }}>
          <h2 style={{ margin: 0 }}>{u.nsfwConfirmTitle}</h2>
          <p style={{ margin: 0 }}>{u.nsfwConfirmBody}</p>
          <button
            className="btn btn-primary"
            onClick={() => {
              try {
                localStorage.setItem(`nsfw-ok:${info.room}`, "1");
              } catch {
                // ไม่มี storage ก็เข้าได้รอบนี้
              }
              setNsfwOk(true);
            }}
          >
            {u.enter}
          </button>
        </section>
      </div>
    );
  }

  return (
    <div className="chat-wrap">
    <div
      className={dragging ? "chat dragging" : "chat"}
      onDragOver={(e) => {
        if (!info.canPost || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={(e) => {
        if (!info.canPost) return;
        e.preventDefault();
        setDragging(false);
        pickDropped([...(e.dataTransfer.files ?? [])]);
      }}
      onPaste={(e) => {
        // วางรูปจากคลิปบอร์ด · มีข้อความมาด้วย (คัดลอกจาก Word/Excel) = วางเป็นข้อความตามเดิม
        const photos = [...e.clipboardData.files].filter(isPhoto);
        if (!info.canPost || !photos.length || e.clipboardData.getData("text/plain")) return;
        e.preventDefault();
        addPhotos(photos);
      }}
    >
      {photoOpen && (
        <PhotoSheet
          u={u}
          room={info.room}
          add={photoAdd}
          replyTo={replyTo?.id}
          onAdded={() => setPhotoAdd([])}
          onPick={() => fileInput.current?.click()}
          onSent={() => {
            setPhotoOpen(false);
            setReplyTo(null);
            stick.current = true;
          }}
          onClose={() => setPhotoOpen(false)}
        />
      )}
      {dragging && (
        <div className="drop-hint" aria-hidden>
          <Icon name="paperclip" size={32} />
          <strong>{u.fileDropHere}</strong>
          <span>{u.fileTypesHelp.replace("{mb}", String(Math.round(info.files.maxBytes / 1024 / 1024))).replace("{days}", String(info.files.ttlDays))}</span>
        </div>
      )}
      <header className={hdrFit.tight ? "app-top hdr-tight" : "app-top"} ref={setHeader}>
        <BackLink href={back} label={u.back} />
        <L href="/home" className="brand-sm wa-logo" data-arena-logo data-testid="arena-logo"><Logo size={32} /></L>
        <h1 className="app-title">
          {oneToOne && peer ? (
            <L href={`/u/${peer.id}`} className="room-name" style={{ color: "inherit", textDecoration: "none" }}>
              {info.title}
            </L>
          ) : (
            <span className="room-name">{info.title}</span>
          )}
          {info.serverName && <span className="help"> · {info.serverName}</span>}
          {typingLine ? (
            <span className="peer-status typing-now" data-testid="room-typing">{typingLine}</span>
          ) : (
            oneToOne && peer && peerStatus && (
              <span className="peer-status" title={hdrFit.shortStatus ? peerStatus : undefined} data-testid="peer-status">
                {(hdrFit.shortStatus === 2 ? peerStatusShort : hdrFit.shortStatus === 1 ? peerStatusMid : peerStatus) ?? peerStatus}
              </span>
            )
          )}
        </h1>
        {canGroupCall && <IconButton name={PHONE_ICON} label={u.groupCall} variant="accent" onClick={startGroupCall} />}
        {canCall && (
          <>
            <IconButton name={PHONE_ICON} label={u.callAudio} variant="accent" onClick={() => startCallHere(false)} />
            {(hdrFit.video || !hasMenu) && <IconButton name={VIDEO_ICON} label={u.callVideo} variant="accent" data-testid="hdr-video" onClick={() => startCallHere(true)} />}
          </>
        )}
        {info.kind === "channel" && (
          <button type="button" aria-pressed={pinned} {...iconButtonProps(pinned ? u.unfollow : u.follow, "glass", "hdr-wide")} onClick={toggleFollow}>
            <Icon name="bookmark" />
          </button>
        )}
        {info.kind === "channel" && (
          <IconButton name={chatPinned ? "pin-off" : "pin"} label={chatPinned ? u.unpinChat : u.pinChat} aria-pressed={chatPinned} data-testid="room-pin" className="hdr-pin" onClick={togglePin} />
        )}
        {info.kind === "channel" && (
          <IconButton name="search" label={u.roomSearch.open} aria-pressed={searching} className="hdr-wide" onClick={() => setSearching((x) => !x)} />
        )}
        {info.kind === "channel" && <IconButton name="images" label={u.roomMedia.title} className="hdr-wide" onClick={() => setMediaOpen(true)} data-testid="media-open" />}
        {/* #chat-search: หัวห้องเซิร์ฟเวอร์จอแคบไม่มีที่พอ → ติดตาม + ค้นหา อยู่ในเมนู ⋯ */}
        {info.kind === "channel" && (
          <span className="menu hdr-more" ref={menuBox}>
            <IconButton name="ellipsis" label={u.moreActions} aria-expanded={menu} onClick={() => setMenu((x) => !x)} />
            {menu && (
              <span className="menu-pop" role="menu">
                <button role="menuitem" data-testid="menu-search" onClick={() => (setMenu(false), setSearching(true))}>
                  {u.roomSearch.open}
                </button>
                <button role="menuitem" data-testid="menu-media" onClick={() => (setMenu(false), setMediaOpen(true))}>
                  {u.roomMedia.title}
                </button>
                <button role="menuitemcheckbox" aria-checked={pinned} onClick={() => (setMenu(false), void toggleFollow())}>
                  {pinned ? u.unfollow : u.follow}
                </button>
              </span>
            )}
          </span>
        )}
        {info.kind === "channel" && (
          <IconButton name="volume-2" label={u.voiceRoom} aria-pressed={voiceOpen} onClick={() => setVoiceOpen((x) => !x)} />
        )}
        <IconButton
          name={muted ? "bell-off" : "bell"}
          label={muted ? u.unmuteChat : u.muteChat}
          aria-pressed={muted}
          className={oneToOne ? "hdr-mute" : undefined}
          onClick={async () => {
            const next = !muted;
            setMuted(next);
            await fetch(`/chat/api/push/mutes/${encodeURIComponent(info.room)}`, { method: "PUT", headers: { "Content-Type": "application/json", "x-csrf-token": csrfToken() }, body: JSON.stringify({ muted: next }) });
          }}
        />
        {!oneToOne && (
          <span className="badge">
            {othersOnline} {u.online}
          </span>
        )}
        {info.kind === "dm" && info.isGroup && <GroupMenu u={u} threadId={info.room.slice(3)} me={me} pinned={chatPinned} onTogglePin={togglePin} onSearch={() => setSearching(true)} onMedia={() => setMediaOpen(true)} />}
        {oneToOne && peer && (
          <span className="menu" ref={menuBox}>
            <IconButton name="ellipsis" label={u.moreActions} aria-expanded={menu} onClick={() => setMenu((x) => !x)} />
            {menu && (
              <span className="menu-pop" role="menu">
                {canCall && !hdrFit.video && (
                  <button role="menuitem" data-testid="menu-video" onClick={() => (setMenu(false), startCallHere(true))}>
                    {u.callVideo}
                  </button>
                )}
                <button role="menuitem" data-testid="menu-search" onClick={() => (setMenu(false), setSearching(true))}>
                  {u.roomSearch.open}
                </button>
                <button role="menuitem" data-testid="menu-media" onClick={() => (setMenu(false), setMediaOpen(true))}>
                  {u.roomMedia.title}
                </button>
                <L href={`/u/${peer.id}`} role="menuitem">{u.viewProfile}</L>
                <button
                  role="menuitem"
                  data-testid="room-pin"
                  onClick={async () => {
                    setMenu(false);
                    await togglePin();
                  }}
                >
                  {chatPinned ? u.unpinChat : u.pinChat}
                </button>
                <button
                  role="menuitem"
                  className="menu-mute"
                  onClick={async () => {
                    const next = !muted;
                    setMuted(next);
                    setMenu(false);
                    await fetch(`/chat/api/push/mutes/${encodeURIComponent(info.room)}`, { method: "PUT", headers: { "Content-Type": "application/json", "x-csrf-token": csrfToken() }, body: JSON.stringify({ muted: next }) });
                  }}
                >
                  {muted ? u.unmuteChat : u.muteChat}
                </button>
                {peer.isFriend && (
                  <button
                    role="menuitem"
                    onClick={async () => {
                      if (!confirm(`${u.unfriend}?`)) return;
                      await fetch(`/chat/api/friends/${peer.id}`, { method: "DELETE", headers: { "x-csrf-token": csrfToken() } });
                      chatReload();
                    }}
                  >
                    {u.unfriend}
                  </button>
                )}
                <button
                  role="menuitem"
                  onClick={async () => {
                    await fetch(`/chat/api/blocks/${peer.id}`, { method: peer.iBlocked ? "DELETE" : "PUT", headers: { "x-csrf-token": csrfToken() } });
                    chatReload();
                  }}
                >
                  {peer.iBlocked ? u.unblock : u.block}
                </button>
                <ReportButton u={u} small targetType="user" targetId={peer.id} />
              </span>
            )}
          </span>
        )}
      </header>
      {searching && (
        <ChatSearch
          u={u}
          room={info.room}
          locale={locale}
          who={who}
          guard={(a) => info.viewerTeen && !trusted.has(a)}
          removed={removed}
          onQuery={setMark}
          onGo={jumpTo}
          onClose={() => setSearching(false)}
        />
      )}
      {mediaOpen && (
        <RoomMedia
          u={u}
          room={info.room}
          locale={locale}
          who={who}
          linkSafe={linkSafe}
          onAskLink={setAskLink}
          src={(k) => mediaSrc(k, info.capabilityMedia)}
          revealed={revealed}
          removed={removed}
          onGo={(m) => (setMediaOpen(false), setSearching(false), jumpTo(m))}
          onClose={() => setMediaOpen(false)}
        />
      )}
      {!searching && toGroup && info.serverId && <ToGroupBar u={u} serverId={info.serverId} offer={toGroup} />}
      {!searching && <PinBar u={u} pins={pins} canPin={info.canPin} who={who} rulesFor={rulesFor} onGo={jumpTo} onUnpin={(id) => pinMsg(id, false)} />}
      {callbackAsk && info.kind === "dm" && !info.isGroup && (
        <div className="callback-ask" role="dialog" aria-label={u.callBackTo.replace("{name}", info.title)} data-testid="callback-ask">
          <button
            type="button"
            className="btn btn-primary"
            data-testid="callback-confirm"
            onClick={() => {
              const v = callbackAsk === "video";
              setCallbackAsk(null);
              startCallHere(v);
            }}
          >
            {u.callBackTo.replace("{name}", info.title)}
          </button>
          <button type="button" className="btn" onClick={() => setCallbackAsk(null)}>{u.cancel}</button>
        </div>
      )}
      {/* ปุ่มยืนยันโทรแสดงครั้งละอันเดียว: โทรกลับจากแจ้งเตือน (#172) มาก่อน · โทรจากลิงก์ ?call= (#173) */}
      {callAsk && canCall && !callbackAsk && (
        <div className="call-ask" role="dialog" aria-label={u.nameTap.callTo.replace("{name}", info.title)} data-testid="call-ask">
          <button
            type="button"
            className="btn btn-primary"
            data-testid="call-confirm"
            onClick={() => {
              const v = callAsk === "video";
              setCallAsk(null);
              startCallHere(v);
            }}
          >
            {u.nameTap.callTo.replace("{name}", info.title)}
          </button>
          <button type="button" className="btn" onClick={() => setCallAsk(null)}>{u.cancel}</button>
        </div>
      )}
      <CallSlot />
      {hasVoice && !voiceOpen && voiceCount > 0 && (
        <button type="button" className="voice-live-bar" onClick={startGroupCall}>
          <Icon name="volume-2" size={18} /> {(canGroupCall ? u.groupCallLive : u.voiceLive).replace("{n}", String(voiceCount))}
        </button>
      )}
      {hasVoice && voiceOpen && <VoiceRoom u={u} me={me} room={info.room} people={people} sendWs={sendWs} bus={bus} autoJoin={autoJoin} onBusy={setVoiceBusy} />}
      <div
        className="msgs"
        ref={list}
        onScroll={(e) => {
          const now = scrollAt(e.currentTarget);
          stick.current = stickAfter(stick.current, lastAt.current, now);
          lastAt.current = now;
        }}
      >
        {more && msgs.length > 0 && (
          <button className="btn-sm" style={{ alignSelf: "center" }} onClick={() => sendWs({ t: "history", before: msgs[0].seq })}>
            {u.loadOlder}
          </button>
        )}
        {msgs.map((m) => {
          const mine = m.author_id === me;
          const photos = m.attachments.filter((k) => !k.startsWith("file/"));
          // #photo-multi: คำบรรยายอยู่ใต้รูป · ข้อความอย่างเดียวอยู่ที่เดิม
          const caption = m.content && !m.contact && (
                      <TranslatableText
                        u={u}
                        room={info.room}
                        messageId={m.id}
                        text={m.content}
                        mine={mine}
                        locale={locale}
                        auto={autoTr}
                        render={(t) => <Linkified u={u} room={info.room} text={t} hide={info.viewerTeen && !trusted.has(m.author_id)} hiddenText={u.linkHidden} mark={mark} ask={setAskLink} safe={linkSafe(m.author_id)} />}
                      />
                    );
          return (
            <div
              key={m.id}
              data-mid={m.id}
              className={`${mine ? "msg mine" : "msg"}${flash === m.id ? " flash" : ""}`}
              style={{ opacity: m.deleted_at ? 0.55 : 1 }}
              tabIndex={0}
              aria-haspopup="dialog"
              aria-label={m.forwarded ? u.fwd.label : undefined}
              {...longPress(m.id, info.canPost && canReply(m))}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget || (e.key !== "Enter" && e.key !== " ")) return;
                e.preventDefault();
                setSelected(m.id);
              }}
            >
              {!mine && !oneToOne && (
                <button {...nameTapProps(m.author_id, m.id)} data-testid="msg-avatar" className="msg-avatar-btn">
                  <Avatar name={who(m.author_id)} src={people.get(m.author_id)?.avatar_url} />
                </button>
              )}
              <div className="body">
                {!mine && !oneToOne && (
                  <div className="meta">
                    <button {...nameTapProps(m.author_id, m.id)} className="msg-author">
                      <strong>{who(m.author_id)}</strong>
                    </button>
                    {nameMenu?.msg === m.id && (
                      <div ref={nameBox} className="name-menu" role="menu" aria-label={u.nameTap.menu.replace("{name}", who(m.author_id))} data-testid="name-menu" onClick={(e) => e.stopPropagation()}>
                        <button type="button" role="menuitem" onClick={() => (keepPlace(m.id), setNameMenu(null), router.push(`/u/${m.author_id}?from=${encodeURIComponent(info.room)}`))}>
                          {u.nameTap.profile}
                        </button>
                        <button type="button" role="menuitem" onClick={() => goPeer(m.author_id, m.id, "&call=voice")}>
                          <Icon name={PHONE_ICON} size={18} /> {u.nameTap.call}
                        </button>
                        {info.canPost && people.get(m.author_id)?.username && (
                          <button type="button" role="menuitem" onClick={() => mention(m.author_id)}>
                            {u.nameTap.mention}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
                <div className="bubble">
                {m.forwarded && !m.deleted_at && (
                  <div className="fwd-tag" data-testid="fwd-tag">
                    <Icon name="share" size={14} /> {u.fwd.label}
                  </div>
                )}
                {m.reply && !m.deleted_at &&
                  (m.reply.deleted ? (
                    <div className="quote" data-testid="quote">
                      <Quote u={u} p={m.reply} name={m.reply.author_id ? who(m.reply.author_id) : ""} rules={rulesFor(m.reply.author_id)} />
                    </div>
                  ) : (
                    <button type="button" className="quote" data-testid="quote" title={u.msgReply.jump} onClick={(e) => (e.stopPropagation(), jumpTo(m.reply!))}>
                      <Quote u={u} p={m.reply} name={m.reply.author_id ? who(m.reply.author_id) : ""} rules={rulesFor(m.reply.author_id)} />
                    </button>
                  ))}
                {m.deleted_at ? (
                  <em className="help">{deletedText}</em>
                ) : (
                  <>
                    {/* #contact-card: การ์ดแทนข้อความสำรอง (content = "👤 …" ให้หน้าเก่า/รายการแชท) */}
                    {m.contact && <ContactCard u={u} room={info.room} id={m.id} />}
                    {photos.length === 0 && caption}
                    {m.call && (
                      <div className="call-card">
                        <Icon name={m.call.video ? VIDEO_ICON : "phone-off"} size={22} />
                        <span className="grow">
                          {mine
                            ? m.call.status === "declined" ? u.callDeclinedOut : u.callNoAnswerOut
                            : m.call.status === "declined" ? u.callDeclinedIn : m.call.video ? u.missedVideoCall : u.missedCall}
                        </span>
                        {canCall && (
                          <button type="button" className="btn-sm" onClick={(e) => (e.stopPropagation(), startCallHere(m.call!.video))}>
                            <Icon name={m.call.video ? VIDEO_ICON : PHONE_ICON} size={16} /> {u.callBack}
                          </button>
                        )}
                      </div>
                    )}
                    {m.callLog && (
                      <div className="call-card log" data-testid="call-log">
                        <Icon name={m.callLog.video ? VIDEO_ICON : PHONE_ICON} size={22} />
                        <span className="grow">
                          {m.callLog.group ? u.callLog.group : m.callLog.video ? (mine ? u.callLog.videoOut : u.callLog.videoIn) : mine ? u.callLog.out : u.callLog.in}
                          <span className="help" aria-label={`${u.callLog.dur} ${callDur(m.callLog.dur)}`}> · {callDur(m.callLog.dur)}</span>
                        </span>
                        {canCall && !m.callLog.group && (
                          <button type="button" className="btn-sm" onClick={(e) => (e.stopPropagation(), startCallHere(m.callLog!.video))}>
                            <Icon name={m.callLog.video ? VIDEO_ICON : PHONE_ICON} size={16} /> {u.callBack}
                          </button>
                        )}
                      </div>
                    )}
                    {m.vid && (
                      <div className={m.vid.ok ? "call-card log" : "call-card"} data-testid="vid-line" data-ok={m.vid.ok ? "1" : "0"}>
                        <Icon name={m.vid.ok ? "video" : "video-off"} size={22} />
                        <span className="grow">{m.vid.ok ? u.vid.lineOk : u.vid.lineFail}</span>
                      </div>
                    )}
                    {m.location && <LocationCard u={u} p={m.location} />}
                    {m.live && <LiveMessage u={u} id={m.id} live={m.live} mine={mine} name={nameOf(people.get(m.author_id), who(m.author_id))} avatar={people.get(m.author_id)?.avatar_url ?? null} locale={locale} />}
                    {m.sticker_id && stickers.get(m.sticker_id) && <StickerImg s={stickers.get(m.sticker_id)!} label={u.stickerReplay} />}
                    {(m.files ?? []).map((f) =>
                      f.voice ? (
                        <VoiceBubble key={f.key} u={u} f={f} mine={mine} hidden={hiddenFiles.has(m.author_id)} room={info.room} />
                      ) : (
                        <FileCard key={f.key} u={u} f={f} mine={mine} hidden={hiddenFiles.has(m.author_id)} authorName={who(m.author_id)} />
                      ),
                    )}
                    <PhotoGrid u={u} keys={photos} render={(k) => {
                      const src = mediaSrc(k, info.capabilityMedia);
                      // วัยรุ่นเห็นรูปจากคนไม่รู้จักแบบเบลอ (แตะเพื่อดู)
                      const blur = info.viewerTeen && !trusted.has(m.author_id) && !revealed.has(k);
                      return blur ? (
                        <button key={k} type="button" className="blurbox" onClick={(e) => (e.stopPropagation(), setRevealed((x) => new Set(x).add(k)))}>
                          <img className="att" src={src} alt="" loading="lazy" style={{ filter: "blur(24px)" }} />
                          <span>{u.tapToView}</span>
                        </button>
                      ) : (
                        <PhotoThumb key={k} src={src} labels={u.photoView} gallery={gallery} galleryKey={`${m.id}:${k}`} gone={goneIds}>
                          <img className="att" src={src} alt="" loading="lazy" />
                        </PhotoThumb>
                      );
                    }} />
                    {photos.length > 0 && caption}
                  </>
                )}
                </div>
                {m.reactions && !m.deleted_at && <ReactPill u={u} r={m.reactions} onOpen={() => setWhoFor(m.id)} />}
                <div className="stamp">
                  {stars.has(m.id) && !m.deleted_at && (
                    <span role="img" aria-label={u.msgStar.on} data-testid="msg-star">
                      <Icon name="star" size={14} className="star-on icon-inline" />{" "}
                    </span>
                  )}
                  {new Date(m.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  {m.edited_at && !m.deleted_at && ` · ${u.edited}`}
                  {mine && oneToOne && !m.deleted_at && (
                    <Tick u={u} state={m.created_at <= peerRead ? "read" : wa && m.created_at <= peerDelivered ? "delivered" : "sent"} />
                  )}
                </div>
              </div>
            </div>
          );
        })}
        {windowed && (
          <div className="window-nav" data-testid="window-nav">
            <button type="button" className="btn-sm" onClick={() => sendWs({ t: "window", after: msgs.at(-1)?.seq ?? 0 })}>{u.roomSearch.nextMsgs}</button>
            <button type="button" className="btn-sm" data-testid="go-latest" onClick={goLatest}>{u.roomSearch.latest}</button>
          </div>
        )}
        {pending.map((p) => (
          <div key={p.nonce} className="msg mine pending" data-state={p.failed ? "failed" : p.queued && !live ? "queued" : "sending"}>
            <div className="body">
              <div className="bubble">
                {p.reply && (
                  <div className="quote">
                    <Quote u={u} p={p.reply} name={p.reply.author_id ? who(p.reply.author_id) : ""} rules={rulesFor(p.reply.author_id)} />
                  </div>
                )}
                <div className="text">{p.content}</div>
              </div>
              <div className="stamp">
                {p.failed ? (
                  <button type="button" className="tr-link" onClick={() => sendOptimistic(p.content, p.nonce, p.reply)}>
                    {u.sendFailedRetry}
                  </button>
                ) : p.queued && !live ? (
                  u.queuedOffline
                ) : (
                  u.sending
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
      {selected && msgs.find((x) => x.id === selected && !x.deleted_at) && (() => {
        const m = msgs.find((x) => x.id === selected)!;
        return (
          <MsgSheet
            u={u}
            m={m}
            me={me}
            room={info.room}
            canDelete={!m.deleted_at && (m.author_id === me || info.canModerate)}
            canRespond={info.canPost}
            pinned={pins.some((p) => p.id === m.id)}
            onPin={info.canPin ? () => (setSelected(null), pinMsg(m.id, !pins.some((p) => p.id === m.id))) : undefined}
            starred={stars.has(m.id)}
            onStar={() => (setSelected(null), void starMsg(m.id, !stars.has(m.id)))}
            onReply={() => (setSelected(null), startReply(m.id))}
            onReact={(e) => (setSelected(null), reactTo(m.id, e))}
            onClose={() => setSelected(null)}
            onForward={() => (setSelected(null), setFwd(m.id))}
            onEdit={() => {
              setSelected(null);
              const c = prompt(u.edit, m.content ?? "");
              if (c !== null && c.trim()) sendWs({ t: "edit", id: m.id, content: c });
            }}
            onDelete={() => {
              setSelected(null);
              if (confirm(`${u.delete}?`)) sendWs({ t: "delete", id: m.id });
            }}
            onNote={(t) => setStatus(t)}
          />
        );
      })()}
      {askLink && <LinkAsk u={u} raw={askLink} onClose={closeAskLink} />}
      {whoFor && (
        <ReactSheet
          u={u}
          room={info.room}
          id={whoFor}
          me={me}
          version={JSON.stringify(msgs.find((x) => x.id === whoFor)?.reactions ?? null)}
          onRemove={() => (setWhoFor(null), reactTo(whoFor, null))}
          onClose={() => setWhoFor(null)}
        />
      )}
      {contactOpen && (
        <ContactPicker
          u={u}
          room={info.room}
          onClose={() => setContactOpen(false)}
          onSent={() => {
            setContactOpen(false);
            setStatus(u.contact.sent);
            stick.current = true;
          }}
        />
      )}
      {fwd && (
        <ForwardSheet
          u={u}
          from={info.room}
          id={fwd}
          onClose={() => setFwd(null)}
          onDone={(rooms) => {
            setFwd(null);
            setFwdDone(rooms);
            clearTimeout(fwdT.current);
            fwdT.current = setTimeout(() => setFwdDone(null), 6000);
          }}
        />
      )}
      {fwdDone && (
        <div className="fwd-done" role="status" data-testid="fwd-done">
          <span className="grow">{u.fwd.sent}</span>
          {fwdDone.length === 1 && fwdDone[0] !== info.room && (
            <button type="button" className="btn-sm" onClick={() => router.push(`/c/${encodeURIComponent(fwdDone[0])}`)}>
              {u.fwd.openRoom}
            </button>
          )}
        </div>
      )}
      <div className="composer">
        <div className="composer-top">
          <p className="help" style={{ margin: 0, minHeight: 16 }}>
            {fromCache && status ? u.offlineSaved : status}
          </p>
          <label className="tr-auto">
            <input
              type="checkbox"
              checked={autoTr}
              onChange={(e) => {
                setAutoTr(e.target.checked);
                writeRoomAuto(info.room, e.target.checked);
              }}
            />
            {u.autoTranslate}
          </label>
        </div>
        {oneToOne && peer && info.video && (
          <VideoP2P
            ref={vid}
            u={u}
            room={info.room}
            peer={{ id: peer.id, name: who(peer.id) }}
            lastLine={msgs.findLast((x) => x.vid?.ok && x.author_id === peer.id && !x.deleted_at)?.id}
            send={sendWs}
            onBlock={async () => {
              await fetch(`/chat/api/blocks/${peer.id}`, { method: "PUT", headers: { "x-csrf-token": csrfToken() } });
              chatReload();
            }}
          />
        )}
        {!info.canPost ? (
          <p className="help">{u.cannotPost}</p>
        ) : (
          <>
            {replyNow && <ReplyBar u={u} p={replyPreview(replyNow)} name={who(replyNow.author_id)} rules={rulesFor(replyNow.author_id)} onCancel={() => setReplyTo(null)} />}
            {upload && <UploadBar u={u} up={upload} />}
            {voiceFailed.map((c, i) => (
              <button key={i} type="button" className="voice-retry" onClick={() => (setVoiceFailed((x) => x.filter((y) => y !== c)), void sendVoice(c))}>
                <Icon name="mic" size={16} /> {u.voiceFailedRetry} ({clock(c.dur)})
              </button>
            ))}
            {picker && (
              <div ref={pickerBox}>
                <StickerPicker
                  u={u}
                  packs={packs}
                  onPick={(s) => {
                    sendWs({ t: "send", nonce: crypto.randomUUID(), sticker_id: s.id, ...takeReply() });
                    setPicker(false);
                    stick.current = true;
                  }}
                />
              </div>
            )}
            {attachMenu && (
              <div ref={attachBox} className="attach-menu" role="menu" aria-label={u.attach} data-testid="attach-menu">
                <button type="button" role="menuitem" onClick={() => { setAttachMenu(false); doAction("camera"); }}>
                  <Icon name="camera-phone" size={20} /> {u.takePhoto}
                </button>
                <button type="button" role="menuitem" onClick={() => { setAttachMenu(false); doAction("library"); }}>
                  <Icon name="image-plus" size={20} /> {u.chooseFromLibrary}
                </button>
              </div>
            )}
            {locOpen && (
              <LocationSheet
                u={u}
                live={liveOn ? { room: info.room, name: info.title } : null}
                onClose={() => setLocOpen(false)}
                onSend={(p) => {
                  setLocOpen(false);
                  sendWs({ t: "send", nonce: crypto.randomUUID(), location: p, ...takeReply() });
                  stick.current = true;
                }}
              />
            )}
            <input
              ref={docInput}
              type="file"
              accept={FILE_ACCEPT}
              hidden
              data-testid="file-input"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void attachDoc(f);
              }}
            />
            <input
              ref={audioInput}
              type="file"
              accept=".mp3,.m4a,audio/mpeg,audio/mp4,audio/x-m4a"
              hidden
              data-testid="audio-input"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void attachDoc(f);
              }}
            />
            <input
              ref={fileInput}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              multiple
              hidden
              data-testid="image-input"
              onChange={(e) => {
                const files = [...(e.target.files ?? [])];
                e.target.value = "";
                addPhotos(files);
              }}
            />
            <input
              ref={cameraInput}
              type="file"
              accept="image/*"
              capture="environment"
              hidden
              data-testid="camera-input"
              onChange={(e) => {
                const files = [...(e.target.files ?? [])];
                e.target.value = "";
                addPhotos(files);
              }}
            />
            <ComposerBar
              plusLabel={u.plusMenu}
              plusTitle={u.plusTitle}
              rows={PLUS_ROWS}
              onRow={(k) => (k === "contact" ? setContactOpen(true) : k === "video" ? vid.current?.pick() : k !== "screenshot" && doAction(k))}
              rowTitle={(r) => ((r.key === "file" || r.key === "audio") && !info.files.allowed ? u.filesDisabledHere : undefined)}
              onPlusToggle={() => setAttachMenu(false)}
              quick={quick.map((a) => ({ key: a, ...QUICK[a], haspopup: a === "camera" }))}
              text={text}
              onText={onType}
              placeholder={placeholder}
              placeholderShort={placeholderShort}
              maxLength={4000}
              sendLabel={sendText}
              canSend={!!text.trim()}
              inputRef={input}
              onSubmit={send}
              mic={<VoiceRecorder u={u} disabled={!!voiceSending} onClip={(c) => void sendVoice(c)} onError={setStatus} onRecording={onRecording} />}
            />
          </>
        )}
      </div>
    </div>
      {/* คอม ≥1440: แผงรายละเอียด/สมาชิกด้านขวา (ซ่อนบนจอเล็กด้วย CSS) */}
      <aside className="room-details" aria-label={u.members}>
        <div className="stack">
          <div style={{ display: "flex", gap: 10, alignItems: "center", minWidth: 0 }}>
            <Avatar name={info.title} src={oneToOne && peer ? people.get(peer.id)?.avatar_url : null} />
            <strong style={{ minWidth: 0, overflowWrap: "anywhere" }}>{info.title}</strong>
          </div>
          {info.serverName && <p className="help" style={{ margin: 0 }}>{info.serverName}</p>}
          {oneToOne && peer && (
            <L href={`/u/${peer.id}`} className="btn">
              {u.viewProfile}
            </L>
          )}
          <h2 className="section-title" style={{ margin: "8px 0 0" }}>
            {u.members} · {online.length} {u.online}
          </h2>
          <ul className="member-list">
            {info.people.slice(0, 100).map((p) => (
              <li key={p.id} className={online.includes(p.id) ? "on" : undefined}>
                <Avatar name={nameOf(p, p.id.slice(0, 6))} src={p.avatar_url} />
                <span className="grow">{p.id === me ? u.you : nameOf(p, p.id.slice(0, 6))}</span>
              </li>
            ))}
          </ul>
        </div>
      </aside>
    </div>
  );
}

/** ข้อความในคิว → สิ่งที่ส่งจริง (ตอบกลับ = id ต้นฉบับเท่านั้น · ตัวอย่างในฟองจริงมาจาก server) */
const wire = (x: { nonce: string; content: string; reply?: ReplyPreview }) => JSON.stringify({ t: "send", nonce: x.nonce, content: x.content, ...(x.reply ? { reply_to: x.reply.id } : {}) });

/** ติ๊กแบบ WhatsApp: ✓ ส่งแล้ว · ✓✓ ถึงแล้ว (เทา) · ✓✓ อ่านแล้ว (สี) */
function Tick({ u, state }: { u: UI; state: "sent" | "delivered" | "read" }) {
  const label = state === "read" ? u.msgRead : state === "delivered" ? u.msgDelivered : u.msgSent;
  return (
    <span className={state === "sent" ? "tick" : `tick ${state}`} data-tick={state} aria-label={label} title={label}>
      {" "}
      {state === "sent" ? "✓" : "✓✓"}
    </span>
  );
}
