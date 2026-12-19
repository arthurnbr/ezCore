import { formatClock, formatRelativeSec, truncatePubKey, utf8ByteLength } from "@/lib/bridge";
import { EZ_SPRING, EZ_SPRING_SNAPPY, EZ_TRANSITION_FAST } from "@/lib/motion";
import { type ChatMessage, type DeviceSnapshot, MESHCORE_MAX_MSG_BYTES } from "@/lib/types";
import { Avatar, Button, Popover, Separator, Tooltip } from "@heroui/react";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCheck,
  Clock,
  Copy,
  Hash,
  Info,
  Lock,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Reply,
  Search,
  SmilePlus,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export interface MessagesViewProps {
  snapshot: DeviceSnapshot;
  selectedConversationId: string | null;
  onSelectConversation: (conversationId: string) => void;
  contactsCollapsed: boolean;
  onToggleContacts: () => void;
  refreshingNetwork: boolean;
  onRefreshNetwork: () => Promise<void> | void;
  onSendDirect: (
    contactId: string,
    text: string,
    replyTo?: { id: string; preview: string; sender: string },
  ) => Promise<void>;
  onSendChannel: (
    channelIndex: number,
    text: string,
    replyTo?: { id: string; preview: string; sender: string },
  ) => Promise<void>;
  onMarkConversationRead: (conversationId: string) => void;
  onOpenCommandPalette: () => void;
}

interface ReplyTarget {
  id: string;
  preview: string;
  sender: string;
}

const QUICK_REACTIONS = ["👍", "🔥", "✅", "👀", "⚡"] as const;
const GROUP_WINDOW_MS = 4 * 60 * 1000;
const SIDEBAR_SPRING = { type: "spring", stiffness: 420, damping: 38, mass: 0.85 } as const;

function getInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return "?";
  const parts = cleaned.split(/[\s_-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]?.[0] ?? ""}${parts[1]?.[0] ?? ""}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

function formatShortRelativeMs(timestampMs: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 60) return "1m";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  return `${days}j`;
}

function formatShortRelativeSec(seconds: number): string {
  if (seconds < 60) return `${Math.max(1, seconds)}s`;
  const mins = Math.floor(seconds / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  return `${Math.floor(hrs / 24)}j`;
}

function getDayKey(timestampMs: number): string {
  const d = new Date(timestampMs);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function formatDayDivider(timestampMs: number): string {
  const target = new Date(timestampMs);
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const targetStart = new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime();
  const diffDays = Math.round((todayStart - targetStart) / 86_400_000);

  if (diffDays === 0) return "Aujourd'hui";
  if (diffDays === 1) return "Hier";
  return target.toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "long",
    ...(target.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
  });
}

function formatExactTimestamp(timestampMs: number): string {
  return new Date(timestampMs).toLocaleString("fr-FR", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function MessagesView({
  snapshot,
  selectedConversationId,
  onSelectConversation,
  contactsCollapsed,
  onToggleContacts,
  refreshingNetwork,
  onRefreshNetwork,
  onSendDirect,
  onSendChannel,
  onMarkConversationRead,
  onOpenCommandPalette,
}: MessagesViewProps) {
  const [filter, setFilter] = useState("");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [replyTo, setReplyTo] = useState<ReplyTarget | null>(null);
  const [localReactions, setLocalReactions] = useState<Record<string, string[]>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isNearBottom, setIsNearBottom] = useState(true);
  const [showQueueBanner, setShowQueueBanner] = useState(snapshot.offlineQueueSyncedCount > 0);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const prevConversationRef = useRef<string | null>(null);
  const seenConvForAnimRef = useRef<string | null>(null);
  const initialMessageIdsRef = useRef<Set<string>>(new Set());

  const effectiveSelectedId = useMemo(() => {
    if (selectedConversationId) {
      const hasContact = snapshot.contacts.some((c) => c.id === selectedConversationId);
      const hasChannel = snapshot.channels.some(
        (ch) => `channel-${ch.index}` === selectedConversationId,
      );
      if (hasContact || hasChannel) return selectedConversationId;
    }
    const firstCompanion = snapshot.contacts.find((c) => c.nodeType !== "repeater");
    if (firstCompanion) return firstCompanion.id;
    const firstChannel = snapshot.channels[0];
    if (firstChannel) return `channel-${firstChannel.index}`;
    return null;
  }, [selectedConversationId, snapshot.contacts, snapshot.channels]);

  const normalizedFilter = filter.trim().toLowerCase();

  const filteredChannels = useMemo(
    () =>
      snapshot.channels.filter(
        (ch) => normalizedFilter === "" || ch.name.toLowerCase().includes(normalizedFilter),
      ),
    [snapshot.channels, normalizedFilter],
  );

  const filteredContacts = useMemo(
    () =>
      snapshot.contacts.filter(
        (c) =>
          c.nodeType !== "repeater" &&
          (normalizedFilter === "" ||
            c.name.toLowerCase().includes(normalizedFilter) ||
            c.publicKeyHex.toLowerCase().includes(normalizedFilter)),
      ),
    [snapshot.contacts, normalizedFilter],
  );

  const activeContact = useMemo(
    () => snapshot.contacts.find((c) => c.id === effectiveSelectedId) ?? null,
    [snapshot.contacts, effectiveSelectedId],
  );

  const activeChannel = useMemo(
    () => snapshot.channels.find((ch) => `channel-${ch.index}` === effectiveSelectedId) ?? null,
    [snapshot.channels, effectiveSelectedId],
  );

  const lastMessageByConversation = useMemo(() => {
    const map = new Map<string, ChatMessage>();
    for (const msg of snapshot.messages) {
      const existing = map.get(msg.conversationId);
      if (!existing || msg.timestampMs >= existing.timestampMs) {
        map.set(msg.conversationId, msg);
      }
    }
    return map;
  }, [snapshot.messages]);

  const threadMessages = useMemo(
    () =>
      effectiveSelectedId
        ? snapshot.messages
            .filter((m) => m.conversationId === effectiveSelectedId)
            .sort((a, b) => a.timestampMs - b.timestampMs)
        : [],
    [snapshot.messages, effectiveSelectedId],
  );

  // Snapshot existing message IDs on conversation mount/switch so only truly new messages animate in
  if (seenConvForAnimRef.current !== effectiveSelectedId) {
    seenConvForAnimRef.current = effectiveSelectedId;
    initialMessageIdsRef.current = new Set(threadMessages.map((m) => m.id));
  }

  const draftBytes = useMemo(() => utf8ByteLength(draft), [draft]);
  const bytesRemaining = MESHCORE_MAX_MSG_BYTES - draftBytes;
  const canSend =
    Boolean(activeContact || activeChannel) &&
    draft.trim().length > 0 &&
    bytesRemaining >= 0 &&
    !sending;

  // Mark selected conversation read and clear reply target on switch
  useEffect(() => {
    if (effectiveSelectedId) {
      onMarkConversationRead(effectiveSelectedId);
    }
    if (prevConversationRef.current !== effectiveSelectedId) {
      prevConversationRef.current = effectiveSelectedId;
      setReplyTo(null);
      setIsNearBottom(true);
      requestAnimationFrame(() => {
        scrollEndRef.current?.scrollIntoView({ behavior: "auto" });
      });
    }
  }, [effectiveSelectedId, onMarkConversationRead]);

  // Smooth auto-scroll when new messages arrive if near bottom or outgoing
  useEffect(() => {
    if (threadMessages.length === 0) return;
    const lastMsg = threadMessages[threadMessages.length - 1];
    if (isNearBottom || lastMsg?.outgoing) {
      scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [threadMessages, isNearBottom]);

  const resizeTextarea = useCallback((el: HTMLTextAreaElement | null) => {
    if (!el) return;
    el.style.height = "auto";
    const maxHeight = 116; // ~5 rows
    el.style.height = `${Math.min(el.scrollHeight, maxHeight)}px`;
  }, []);

  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setIsNearBottom(distanceFromBottom < 110);
  }, []);

  const scrollToBottom = useCallback(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
    setIsNearBottom(true);
  }, []);

  const handleSelect = useCallback(
    (id: string) => {
      onSelectConversation(id);
      onMarkConversationRead(id);
    },
    [onSelectConversation, onMarkConversationRead],
  );

  const handleReply = useCallback((msg: ChatMessage) => {
    const cleanPreview = msg.text.replace(/\s+/g, " ").trim().slice(0, 110);
    setReplyTo({
      id: msg.id,
      preview: cleanPreview,
      sender: msg.outgoing ? "Toi" : msg.senderName,
    });
    textareaRef.current?.focus();
  }, []);

  const handleCopy = useCallback(async (msg: ChatMessage) => {
    try {
      await navigator.clipboard.writeText(msg.text);
      setCopiedId(msg.id);
      window.setTimeout(() => {
        setCopiedId((current) => (current === msg.id ? null : current));
      }, 1600);
    } catch {
      // Clipboard unavailable in restricted context
    }
  }, []);

  const handleToggleReaction = useCallback((messageId: string, emoji: string) => {
    setLocalReactions((prev) => {
      const existing = prev[messageId] ?? [];
      const next = existing.includes(emoji)
        ? existing.filter((e) => e !== emoji)
        : [...existing, emoji];
      return { ...prev, [messageId]: next };
    });
  }, []);

  const handleSend = useCallback(async () => {
    const trimmed = draft.trim();
    if (!trimmed || bytesRemaining < 0 || sending) return;
    if (!activeChannel && !activeContact) return;

    const currentReply = replyTo ?? undefined;
    setSending(true);
    try {
      if (activeChannel) {
        await onSendChannel(activeChannel.index, trimmed, currentReply);
      } else if (activeContact) {
        await onSendDirect(activeContact.id, trimmed, currentReply);
      }
      setDraft("");
      setReplyTo(null);
      if (textareaRef.current) {
        textareaRef.current.style.height = "auto";
      }
    } finally {
      setSending(false);
    }
  }, [
    draft,
    bytesRemaining,
    sending,
    activeChannel,
    activeContact,
    replyTo,
    onSendChannel,
    onSendDirect,
  ]);

  const targetName = activeContact
    ? activeContact.name
    : activeChannel
      ? activeChannel.name
      : "une conversation";

  return (
    <div className="flex h-full w-full overflow-hidden bg-carbone">
      {/* Collapsible Contacts & Channels Sidebar */}
      <motion.aside
        initial={false}
        animate={{
          width: contactsCollapsed ? 0 : 272,
          opacity: contactsCollapsed ? 0 : 1,
        }}
        transition={SIDEBAR_SPRING}
        aria-hidden={contactsCollapsed}
        className="shrink-0 overflow-hidden bg-graphite/35"
      >
        <div className="flex h-full w-[272px] flex-col border-r border-ardoise/80">
          {/* Sidebar Header */}
          <div className="flex h-14 shrink-0 items-center justify-between px-4">
            <h1 className="text-[14px] font-medium tracking-[-0.01em] text-givre">Messages</h1>
            <div className="flex items-center gap-0.5">
              <Tooltip delay={280} closeDelay={0}>
                <Button
                  isIconOnly
                  size="sm"
                  variant="ghost"
                  aria-label="Actualiser le réseau & annoncer ma présence"
                  isDisabled={refreshingNetwork}
                  onPress={() => void onRefreshNetwork()}
                  className="h-7 w-7 min-w-7 rounded-lg text-cendre hover:bg-graphite hover:text-givre"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${refreshingNetwork ? "animate-spin text-pogo" : ""}`}
                  />
                </Button>
                <Tooltip.Content
                  placement="bottom"
                  className="rounded-lg border border-ardoise bg-graphite px-2.5 py-1 text-[11px] text-givre shadow-lg"
                >
                  Actualiser le réseau &amp; annoncer ma présence
                </Tooltip.Content>
              </Tooltip>

              <Tooltip delay={280} closeDelay={0}>
                <Button
                  isIconOnly
                  size="sm"
                  variant="ghost"
                  aria-label="Masquer les conversations"
                  onPress={onToggleContacts}
                  className="h-7 w-7 min-w-7 rounded-lg text-cendre hover:bg-graphite hover:text-givre"
                >
                  <PanelLeftClose className="h-3.5 w-3.5" />
                </Button>
                <Tooltip.Content
                  placement="bottom"
                  className="rounded-lg border border-ardoise bg-graphite px-2.5 py-1 text-[11px] text-givre shadow-lg"
                >
                  Masquer les conversations (])
                </Tooltip.Content>
              </Tooltip>
            </div>
          </div>

          {/* Subtle Inline Filter */}
          <div className="px-3 pb-2.5">
            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-cendre/70" />
              <input
                type="text"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filtrer…"
                aria-label="Filtrer les conversations"
                className="w-full rounded-lg border border-ardoise/75 bg-carbone/80 py-1.5 pl-8 pr-11 text-[12.5px] text-givre placeholder:text-cendre/65 transition-colors focus:border-givre/30 focus:outline-none"
              />
              {filter ? (
                <button
                  type="button"
                  onClick={() => setFilter("")}
                  aria-label="Effacer le filtre"
                  className="absolute right-2 rounded p-0.5 text-cendre hover:text-givre"
                >
                  <X className="h-3 w-3" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onOpenCommandPalette}
                  aria-label="Ouvrir la recherche rapide"
                  className="absolute right-2 rounded border border-ardoise/80 bg-graphite/90 px-1.5 py-0.5 font-mono text-[10px] leading-none text-cendre/80 transition-colors hover:border-givre/30 hover:text-givre"
                >
                  ⌘K
                </button>
              )}
            </div>
          </div>

          {/* Channels & Contacts Lists */}
          <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
            {/* Canaux */}
            {filteredChannels.length > 0 && (
              <div className="mb-3">
                <p className="px-2.5 pb-1.5 pt-2 text-[10px] font-medium uppercase tracking-[0.08em] text-cendre/75">
                  Canaux
                </p>
                <div className="flex flex-col gap-0.5">
                  {filteredChannels.map((ch) => {
                    const id = `channel-${ch.index}`;
                    const isSelected = effectiveSelectedId === id;
                    const last = lastMessageByConversation.get(id);
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => handleSelect(id)}
                        className={`group flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${
                          isSelected
                            ? "bg-graphite text-givre"
                            : "text-givre/90 hover:bg-graphite/55"
                        }`}
                      >
                        <div
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border text-cendre transition-colors ${
                            isSelected
                              ? "border-givre/20 bg-carbone text-givre"
                              : "border-ardoise/70 bg-carbone/70 group-hover:border-ardoise"
                          }`}
                        >
                          {ch.encrypted ? (
                            <Lock className="h-3.5 w-3.5" />
                          ) : (
                            <Hash className="h-3.5 w-3.5" />
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-[13px] font-medium leading-tight text-givre">
                              {ch.name.replace(/^#/, "")}
                            </span>
                            {last && (
                              <span className="shrink-0 font-mono text-[10px] text-cendre/75">
                                {formatShortRelativeMs(last.timestampMs)}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 flex items-center justify-between gap-2">
                            <p className="truncate text-[12px] text-cendre">
                              {last ? `${last.senderName} : ${last.text}` : "Aucun message"}
                            </p>
                            {ch.unreadCount > 0 && (
                              <span className="flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-givre px-1 font-mono text-[10px] font-medium text-carbone">
                                {ch.unreadCount}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Contacts */}
            <div>
              <p className="px-2.5 pb-1.5 pt-2 text-[10px] font-medium uppercase tracking-[0.08em] text-cendre/75">
                Contacts
              </p>
              {filteredContacts.length === 0 ? (
                <p className="px-2.5 py-3 text-[12px] text-cendre/75">Aucun contact trouvé.</p>
              ) : (
                <div className="flex flex-col gap-0.5">
                  {filteredContacts.map((contact) => {
                    const isSelected = effectiveSelectedId === contact.id;
                    const last = lastMessageByConversation.get(contact.id);
                    const timeLabel = last
                      ? formatShortRelativeMs(last.timestampMs)
                      : formatShortRelativeSec(contact.lastSeenSec);
                    return (
                      <button
                        key={contact.id}
                        type="button"
                        onClick={() => handleSelect(contact.id)}
                        className={`group flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${
                          isSelected
                            ? "bg-graphite text-givre"
                            : "text-givre/90 hover:bg-graphite/55"
                        }`}
                      >
                        <Avatar
                          size="sm"
                          className={`h-8 w-8 shrink-0 rounded-lg border ${
                            isSelected
                              ? "border-givre/20 bg-carbone"
                              : "border-ardoise/70 bg-carbone/70"
                          }`}
                        >
                          <Avatar.Fallback className="rounded-lg bg-transparent text-[11px] font-medium text-givre/85">
                            {getInitials(contact.name)}
                          </Avatar.Fallback>
                        </Avatar>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-[13px] font-medium leading-tight text-givre">
                              {contact.name}
                            </span>
                            <span className="shrink-0 font-mono text-[10px] text-cendre/75">
                              {timeLabel}
                            </span>
                          </div>
                          <div className="mt-0.5 flex items-center justify-between gap-2">
                            <p className="truncate text-[12px] text-cendre">
                              {last
                                ? `${last.outgoing ? "Toi : " : ""}${last.text}`
                                : "Aucun message"}
                            </p>
                            {contact.unreadCount > 0 && (
                              <span className="flex h-4 min-w-4 shrink-0 items-center justify-center rounded-full bg-givre px-1 font-mono text-[10px] font-medium text-carbone">
                                {contact.unreadCount}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </motion.aside>

      {/* Main Conversation Pane */}
      <section className="relative flex min-w-0 flex-1 flex-col bg-carbone">
        {/* Ultra-clean Conversation Header */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-ardoise/80 px-5">
          <div className="flex min-w-0 items-center gap-2.5">
            {contactsCollapsed && (
              <Tooltip delay={280} closeDelay={0}>
                <Button
                  isIconOnly
                  size="sm"
                  variant="ghost"
                  aria-label="Afficher les conversations"
                  onPress={onToggleContacts}
                  className="h-7 w-7 min-w-7 rounded-lg text-cendre hover:bg-graphite hover:text-givre"
                >
                  <PanelLeftOpen className="h-3.5 w-3.5" />
                </Button>
                <Tooltip.Content
                  placement="bottom"
                  className="rounded-lg border border-ardoise bg-graphite px-2.5 py-1 text-[11px] text-givre shadow-lg"
                >
                  Afficher les conversations (])
                </Tooltip.Content>
              </Tooltip>
            )}

            {activeContact ? (
              <div className="flex min-w-0 items-center gap-2.5">
                <Avatar
                  size="sm"
                  className="h-7 w-7 shrink-0 rounded-lg border border-ardoise/80 bg-graphite"
                >
                  <Avatar.Fallback className="rounded-lg bg-transparent text-[10.5px] font-medium text-givre/85">
                    {getInitials(activeContact.name)}
                  </Avatar.Fallback>
                </Avatar>
                <div className="flex min-w-0 items-baseline gap-2.5">
                  <h2 className="truncate text-[14px] font-medium text-givre">
                    {activeContact.name}
                  </h2>
                  <span className="hidden truncate text-[12px] text-cendre sm:inline">
                    Direct · Vu {formatRelativeSec(activeContact.lastSeenSec)}
                  </span>
                </div>
              </div>
            ) : activeChannel ? (
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-ardoise/80 bg-graphite text-cendre">
                  {activeChannel.encrypted ? (
                    <Lock className="h-3.5 w-3.5" />
                  ) : (
                    <Hash className="h-3.5 w-3.5" />
                  )}
                </div>
                <div className="flex min-w-0 items-baseline gap-2.5">
                  <h2 className="truncate text-[14px] font-medium text-givre">
                    {activeChannel.name}
                  </h2>
                  <span className="hidden truncate text-[12px] text-cendre sm:inline">
                    {activeChannel.encrypted ? "Canal chiffré" : "Canal public"}
                    {activeChannel.memberCount ? ` · ${activeChannel.memberCount} membres` : ""}
                  </span>
                </div>
              </div>
            ) : (
              <h2 className="text-[14px] text-cendre">Sélectionne une conversation</h2>
            )}
          </div>

          <Button
            size="sm"
            variant="ghost"
            aria-label="Rechercher (⌘K)"
            onPress={onOpenCommandPalette}
            className="h-7 gap-1.5 rounded-lg border border-ardoise/75 bg-graphite/50 px-2.5 text-[11.5px] text-cendre hover:border-givre/25 hover:bg-graphite hover:text-givre"
          >
            <Search className="h-3 w-3" />
            <span className="font-mono text-[10.5px]">⌘K</span>
          </Button>
        </header>

        {/* Message Stream */}
        <div className="relative min-h-0 flex-1">
          <div
            ref={scrollContainerRef}
            onScroll={handleScroll}
            className="h-full overflow-y-auto px-6 pb-36 pt-5"
          >
            {/* Discreet Offline Queue Sync Pill */}
            <AnimatePresence>
              {showQueueBanner && snapshot.offlineQueueSyncedCount > 0 && (
                <motion.div
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.18 }}
                  className="mx-auto mb-5 flex max-w-fit items-center gap-2 rounded-full border border-ardoise/80 bg-graphite/70 px-3 py-1 text-[11.5px] text-cendre"
                >
                  <span>
                    {snapshot.offlineQueueSyncedCount} message
                    {snapshot.offlineQueueSyncedCount > 1 ? "s" : ""} synchronisé
                    {snapshot.offlineQueueSyncedCount > 1 ? "s" : ""} depuis la mémoire du tag
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowQueueBanner(false)}
                    aria-label="Fermer l'avis de synchronisation"
                    className="rounded-full p-0.5 text-cendre/75 hover:text-givre"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            {threadMessages.length === 0 ? (
              <div className="flex h-full min-h-[260px] flex-col items-center justify-center text-center">
                <p className="text-[14px] font-medium text-givre">Envoie un message sans réseau.</p>
                <p className="mt-1.5 font-mono text-[11px] text-cendre">
                  LoRa mesh · jusqu&apos;à {MESHCORE_MAX_MSG_BYTES} octets par trame
                </p>
              </div>
            ) : (
              <div className="mx-auto flex max-w-3xl flex-col">
                {threadMessages.map((msg, idx) => {
                  const prev = idx > 0 ? threadMessages[idx - 1] : null;
                  const next = idx < threadMessages.length - 1 ? threadMessages[idx + 1] : null;

                  const dayChanged =
                    !prev || getDayKey(prev.timestampMs) !== getDayKey(msg.timestampMs);
                  const isSameSenderAsPrev =
                    Boolean(prev) &&
                    !dayChanged &&
                    prev?.outgoing === msg.outgoing &&
                    prev?.senderName === msg.senderName &&
                    msg.timestampMs - (prev?.timestampMs ?? 0) <= GROUP_WINDOW_MS;

                  const isSameSenderAsNext =
                    Boolean(next) &&
                    getDayKey(next?.timestampMs ?? 0) === getDayKey(msg.timestampMs) &&
                    next?.outgoing === msg.outgoing &&
                    next?.senderName === msg.senderName &&
                    (next?.timestampMs ?? 0) - msg.timestampMs <= GROUP_WINDOW_MS;

                  const isFirstInGroup = !isSameSenderAsPrev;
                  const isLastInGroup = !isSameSenderAsNext;

                  const mergedReactions = mergeReactions(msg.reactions, localReactions[msg.id]);

                  return (
                    <div key={msg.id}>
                      {dayChanged && (
                        <div className="my-6 flex items-center gap-3">
                          <Separator isDecorative className="flex-1 bg-ardoise/60" />
                          <span className="text-[11px] font-medium text-cendre/80">
                            {formatDayDivider(msg.timestampMs)}
                          </span>
                          <Separator isDecorative className="flex-1 bg-ardoise/60" />
                        </div>
                      )}

                      <MessageRow
                        msg={msg}
                        animateEntrance={!initialMessageIdsRef.current.has(msg.id)}
                        isFirstInGroup={isFirstInGroup}
                        isLastInGroup={isLastInGroup}
                        reactions={mergedReactions}
                        copied={copiedId === msg.id}
                        onReply={handleReply}
                        onCopy={handleCopy}
                        onToggleReaction={handleToggleReaction}
                      />
                    </div>
                  );
                })}
                <div ref={scrollEndRef} />
              </div>
            )}
          </div>

          {/* Floating "Revenir en bas" Button */}
          <div className="pointer-events-none absolute inset-x-0 bottom-28 z-20 flex justify-center">
            <AnimatePresence>
              {!isNearBottom && threadMessages.length > 0 && (
                <motion.div
                  initial={{ opacity: 0, y: 10, scale: 0.95 }}
                  animate={{ opacity: 1, y: 0, scale: 1, transition: EZ_SPRING_SNAPPY }}
                  exit={{ opacity: 0, y: 8, scale: 0.96, transition: EZ_TRANSITION_FAST }}
                  className="pointer-events-auto"
                >
                  <Button
                    size="sm"
                    variant="secondary"
                    onPress={scrollToBottom}
                    className="h-8 gap-1.5 rounded-full border border-ardoise/90 bg-graphite/95 px-3.5 text-[12px] font-medium text-givre shadow-[0_8px_24px_rgba(0,0,0,0.45)] backdrop-blur-md hover:border-givre/30"
                  >
                    <ArrowDown className="h-3.5 w-3.5 text-cendre" />
                    <span>Revenir en bas</span>
                  </Button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Floating Composer ("composer volant") */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-carbone via-carbone/88 to-transparent px-6 pb-5 pt-8">
            <div className="pointer-events-auto mx-auto max-w-3xl rounded-2xl border border-ardoise/90 bg-graphite/90 shadow-[0_12px_40px_rgba(0,0,0,0.45)] backdrop-blur-xl transition-colors focus-within:border-givre/30">
              {/* Reply Preview Bar */}
              <AnimatePresence initial={false}>
                {replyTo && (
                  <motion.div
                    key={replyTo.id}
                    initial={{ opacity: 0, y: 6, scale: 0.985 }}
                    animate={{ opacity: 1, y: 0, scale: 1, transition: EZ_SPRING_SNAPPY }}
                    exit={{ opacity: 0, y: 4, scale: 0.985, transition: EZ_TRANSITION_FAST }}
                    className="overflow-hidden"
                  >
                    <div className="flex items-center justify-between gap-3 border-b border-ardoise/75 px-4 py-2.5">
                      <div className="min-w-0 border-l-2 border-pogo/70 pl-2.5">
                        <p className="text-[11px] font-medium text-givre/85">
                          Réponse à {replyTo.sender}
                        </p>
                        <p className="truncate text-[12px] text-cendre">{replyTo.preview}</p>
                      </div>
                      <Button
                        isIconOnly
                        size="sm"
                        variant="ghost"
                        aria-label="Annuler la réponse"
                        onPress={() => setReplyTo(null)}
                        className="h-6 w-6 min-w-6 shrink-0 rounded-lg text-cendre hover:bg-carbone/60 hover:text-givre"
                      >
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Multiline Auto-Resizing Input */}
              <div className="px-4 pt-3">
                <textarea
                  ref={textareaRef}
                  rows={1}
                  value={draft}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    resizeTextarea(e.currentTarget);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Escape" && replyTo) {
                      e.preventDefault();
                      setReplyTo(null);
                      return;
                    }
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void handleSend();
                    }
                  }}
                  placeholder={`Écrire à ${targetName}…`}
                  disabled={!activeContact && !activeChannel}
                  className="max-h-[116px] min-h-[24px] w-full resize-none bg-transparent text-[13.5px] leading-[1.55] text-givre placeholder:text-cendre/65 focus:outline-none disabled:opacity-50"
                />
              </div>

              {/* Bottom Action Row */}
              <div className="flex items-center justify-between gap-3 px-3 pb-2.5 pt-1.5">
                <div className="flex items-center gap-3 pl-1">
                  <span className="text-[11px] text-cendre/60">Entrée pour envoyer</span>
                  {draftBytes > 100 && (
                    <span
                      className={`font-mono text-[11px] ${
                        draftBytes > MESHCORE_MAX_MSG_BYTES
                          ? "text-led-red"
                          : draftBytes >= 140
                            ? "text-pogo"
                            : "text-cendre"
                      }`}
                    >
                      {draftBytes} / {MESHCORE_MAX_MSG_BYTES} o
                    </span>
                  )}
                </div>

                <Button
                  isIconOnly
                  size="sm"
                  isDisabled={!canSend}
                  onPress={() => void handleSend()}
                  aria-label="Envoyer le message"
                  className="h-8 w-8 min-w-8 rounded-xl bg-givre text-carbone transition-opacity hover:opacity-90 data-[disabled=true]:bg-ardoise/60 data-[disabled=true]:text-cendre data-[disabled=true]:opacity-60"
                >
                  <ArrowUp className="h-4 w-4 stroke-[2.25]" />
                </Button>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

function mergeReactions(
  base: string[] | undefined,
  local: string[] | undefined,
): Array<{ emoji: string; count: number; mine: boolean }> {
  const counts = new Map<string, { count: number; mine: boolean }>();
  if (base) {
    for (const emoji of base) {
      const current = counts.get(emoji) ?? { count: 0, mine: false };
      counts.set(emoji, { count: current.count + 1, mine: current.mine });
    }
  }
  if (local) {
    for (const emoji of local) {
      const current = counts.get(emoji) ?? { count: 0, mine: false };
      counts.set(emoji, { count: current.count + 1, mine: true });
    }
  }
  return Array.from(counts.entries()).map(([emoji, info]) => ({
    emoji,
    count: info.count,
    mine: info.mine,
  }));
}

interface MessageRowProps {
  msg: ChatMessage;
  animateEntrance: boolean;
  isFirstInGroup: boolean;
  isLastInGroup: boolean;
  reactions: Array<{ emoji: string; count: number; mine: boolean }>;
  copied: boolean;
  onReply: (msg: ChatMessage) => void;
  onCopy: (msg: ChatMessage) => Promise<void>;
  onToggleReaction: (messageId: string, emoji: string) => void;
}

function MessageRow({
  msg,
  animateEntrance,
  isFirstInGroup,
  isLastInGroup,
  reactions,
  copied,
  onReply,
  onCopy,
  onToggleReaction,
}: MessageRowProps) {
  const [reactionMenuOpen, setReactionMenuOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);

  const actionBarPinned = reactionMenuOpen || infoOpen;

  return (
    <motion.article
      initial={animateEntrance ? { opacity: 0, y: 8, scale: 0.99 } : false}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={EZ_SPRING}
      className={`group/msg relative flex flex-col ${msg.outgoing ? "items-end" : "items-start"} ${
        isFirstInGroup ? "mt-4" : "mt-1"
      }`}
    >
      {/* Sender & Time Header on First Message of Group */}
      {isFirstInGroup && (
        <div
          className={`mb-1 flex items-center gap-2 px-1 text-[11px] text-cendre ${
            msg.outgoing ? "flex-row-reverse" : "flex-row"
          }`}
        >
          {!msg.outgoing && <span className="font-medium text-givre/80">{msg.senderName}</span>}
          <span className="font-mono text-[10.5px] text-cendre/75">
            {formatClock(msg.timestampMs)}
          </span>
        </div>
      )}

      {/* Bubble + Floating Hover Action Bar */}
      <div
        className={`relative flex max-w-[78%] items-center gap-2 ${
          msg.outgoing ? "flex-row-reverse" : "flex-row"
        }`}
      >
        {/* Message Bubble */}
        <div
          className={`rounded-2xl border px-3.5 py-2.5 ${
            msg.outgoing
              ? "border-givre/15 bg-[#222226] text-givre"
              : "border-ardoise/60 bg-graphite/70 text-givre"
          }`}
        >
          {/* Quoted Reply Inside Bubble */}
          {msg.replyToPreview && (
            <div className="mb-2 border-l-2 border-pogo/70 pl-2.5 text-[12px] text-cendre">
              {msg.replyToSender && (
                <span className="block text-[11px] font-medium text-givre/80">
                  {msg.replyToSender}
                </span>
              )}
              <span className="line-clamp-2">{msg.replyToPreview}</span>
            </div>
          )}

          <div className="flex items-end gap-2">
            <p className="whitespace-pre-wrap break-words text-[13.5px] leading-[1.5] text-givre">
              {msg.text}
            </p>

            {/* Subtle Delivery Check on Outgoing Messages */}
            {msg.outgoing && (
              <span className="mb-0.5 shrink-0" aria-label={deliveryLabel(msg)}>
                <DeliveryIcon msg={msg} />
              </span>
            )}
          </div>
        </div>

        {/* Floating Hover Action Bar */}
        <div
          className={`flex shrink-0 items-center gap-0.5 rounded-xl border border-ardoise/90 bg-graphite/95 p-0.5 shadow-[0_6px_20px_rgba(0,0,0,0.4)] backdrop-blur-md transition-[opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
            actionBarPinned
              ? "pointer-events-auto translate-y-0 scale-100 opacity-100"
              : "pointer-events-none translate-y-0.5 scale-[0.96] opacity-0 group-hover/msg:pointer-events-auto group-hover/msg:translate-y-0 group-hover/msg:scale-100 group-hover/msg:opacity-100 group-focus-within/msg:pointer-events-auto group-focus-within/msg:translate-y-0 group-focus-within/msg:scale-100 group-focus-within/msg:opacity-100"
          }`}
        >
          <Tooltip delay={300} closeDelay={0}>
            <Button
              isIconOnly
              size="sm"
              variant="ghost"
              aria-label="Répondre"
              onPress={() => onReply(msg)}
              className="h-6 w-6 min-w-6 rounded-lg text-cendre hover:bg-carbone/70 hover:text-givre"
            >
              <Reply className="h-3.5 w-3.5" />
            </Button>
            <Tooltip.Content
              placement="top"
              className="rounded-lg border border-ardoise bg-graphite px-2 py-1 text-[11px] text-givre shadow-lg"
            >
              Répondre
            </Tooltip.Content>
          </Tooltip>

          <Tooltip delay={300} closeDelay={0}>
            <Button
              isIconOnly
              size="sm"
              variant="ghost"
              aria-label={copied ? "Copié" : "Copier"}
              onPress={() => void onCopy(msg)}
              className="h-6 w-6 min-w-6 rounded-lg text-cendre hover:bg-carbone/70 hover:text-givre"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-pogo" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
            </Button>
            <Tooltip.Content
              placement="top"
              className="rounded-lg border border-ardoise bg-graphite px-2 py-1 text-[11px] text-givre shadow-lg"
            >
              {copied ? "Copié" : "Copier"}
            </Tooltip.Content>
          </Tooltip>

          <Popover isOpen={reactionMenuOpen} onOpenChange={setReactionMenuOpen}>
            <Button
              isIconOnly
              size="sm"
              variant="ghost"
              aria-label="Réagir"
              className="h-6 w-6 min-w-6 rounded-lg text-cendre hover:bg-carbone/70 hover:text-givre"
            >
              <SmilePlus className="h-3.5 w-3.5" />
            </Button>
            <Popover.Content
              placement="top"
              offset={6}
              className="rounded-xl border border-ardoise bg-graphite/95 p-1 shadow-[0_8px_24px_rgba(0,0,0,0.5)] backdrop-blur-md"
            >
              <Popover.Dialog className="flex items-center gap-0.5 p-0 outline-none">
                {QUICK_REACTIONS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => {
                      onToggleReaction(msg.id, emoji);
                      setReactionMenuOpen(false);
                    }}
                    className="flex h-7 w-7 items-center justify-center rounded-lg text-[14px] transition-transform hover:scale-110 hover:bg-carbone/70"
                  >
                    {emoji}
                  </button>
                ))}
              </Popover.Dialog>
            </Popover.Content>
          </Popover>

          <Popover isOpen={infoOpen} onOpenChange={setInfoOpen}>
            <Button
              isIconOnly
              size="sm"
              variant="ghost"
              aria-label="Infos RF"
              className="h-6 w-6 min-w-6 rounded-lg text-cendre hover:bg-carbone/70 hover:text-givre"
            >
              <Info className="h-3.5 w-3.5" />
            </Button>
            <Popover.Content
              placement="top"
              offset={6}
              className="w-60 rounded-xl border border-ardoise bg-graphite/95 p-3 shadow-[0_10px_30px_rgba(0,0,0,0.55)] backdrop-blur-md"
            >
              <Popover.Dialog className="p-0 outline-none">
                <p className="mb-2 text-[11px] font-medium text-givre">Détails radio</p>
                <dl className="flex flex-col gap-1.5 font-mono text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-cendre">Heure</dt>
                    <dd className="text-givre">{formatExactTimestamp(msg.timestampMs)}</dd>
                  </div>
                  {msg.outgoing && msg.delivery && (
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-cendre">Statut</dt>
                      <dd className="text-givre">{deliveryLabel(msg)}</dd>
                    </div>
                  )}
                  {msg.ackRttMs !== undefined && (
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-cendre">RTT</dt>
                      <dd className="text-givre">{msg.ackRttMs} ms</dd>
                    </div>
                  )}
                  {msg.snr !== undefined && (
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-cendre">SNR</dt>
                      <dd className="text-givre">
                        {msg.snr > 0 ? "+" : ""}
                        {msg.snr.toFixed(1)} dB
                      </dd>
                    </div>
                  )}
                  {msg.hops !== undefined && (
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-cendre">Sauts</dt>
                      <dd className="text-givre">
                        {msg.hops === 0
                          ? "Direct (0)"
                          : `${msg.hops} saut${msg.hops > 1 ? "s" : ""}`}
                      </dd>
                    </div>
                  )}
                  {msg.senderPubKeyPrefix && (
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-cendre">Clé</dt>
                      <dd className="text-givre">{truncatePubKey(msg.senderPubKeyPrefix)}</dd>
                    </div>
                  )}
                  {msg.syncedFromOfflineQueue && (
                    <div className="mt-1 border-t border-ardoise/70 pt-1.5 text-[10.5px] text-cendre">
                      Récupéré depuis la file hors-ligne du tag
                    </div>
                  )}
                </dl>
              </Popover.Dialog>
            </Popover.Content>
          </Popover>
        </div>
      </div>

      {/* Minimal Reaction Pills Below Bubble */}
      {reactions.length > 0 && (
        <div
          className={`mt-1 flex flex-wrap items-center gap-1 ${
            msg.outgoing ? "justify-end" : "justify-start"
          }`}
        >
          {reactions.map(({ emoji, count, mine }) => (
            <button
              key={emoji}
              type="button"
              onClick={() => onToggleReaction(msg.id, emoji)}
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] transition-colors ${
                mine
                  ? "border-pogo/45 bg-pogo/10 text-givre"
                  : "border-ardoise/80 bg-graphite/80 text-cendre hover:border-givre/30 hover:text-givre"
              }`}
            >
              <span>{emoji}</span>
              {count > 1 && <span className="font-mono text-[10px]">{count}</span>}
            </button>
          ))}
        </div>
      )}

      {/* Subtle spacing for end of group */}
      {isLastInGroup && <div className="h-0.5" />}
    </motion.article>
  );
}

function deliveryLabel(msg: ChatMessage): string {
  switch (msg.delivery) {
    case "sending":
      return "Envoi en cours";
    case "sent":
      return "Envoyé";
    case "confirmed":
      return "Confirmé";
    case "failed":
      return "Non remis";
    default:
      return "Envoyé";
  }
}

function DeliveryIcon({ msg }: { msg: ChatMessage }) {
  switch (msg.delivery) {
    case "sending":
      return <Clock className="h-3 w-3 text-cendre/70" />;
    case "sent":
      return <Check className="h-3 w-3 text-cendre/80" />;
    case "confirmed":
      return <CheckCheck className="h-3.5 w-3.5 text-pogo" />;
    case "failed":
      return <AlertCircle className="h-3 w-3 text-led-red" />;
    default:
      return null;
  }
}
