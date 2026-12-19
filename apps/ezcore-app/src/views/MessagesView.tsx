import { formatClock, formatRelativeSec, truncatePubKey, utf8ByteLength } from "@/lib/bridge";
import {
  type AdvertMode,
  type ChatMessage,
  type DeviceSnapshot,
  MESHCORE_MAX_MSG_BYTES,
} from "@/lib/types";
import * as Tabs from "@radix-ui/react-tabs";
import {
  Check,
  CheckCheck,
  Clock,
  Hash,
  Lock,
  Radio,
  RefreshCw,
  Search,
  Send,
  Signal,
  User,
} from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";

export interface MessagesViewProps {
  snapshot: DeviceSnapshot;
  onSendDirect: (contactId: string, text: string) => Promise<void>;
  onSendChannel: (channelIndex: number, text: string) => Promise<void>;
  onSendAdvert: (mode: AdvertMode) => Promise<void>;
  onSync: () => Promise<void>;
  onMarkConversationRead: (conversationId: string) => void;
}

type LeftTab = "direct" | "channels" | "contacts";

export function MessagesView({
  snapshot,
  onSendDirect,
  onSendChannel,
  onSendAdvert,
  onSync,
  onMarkConversationRead,
}: MessagesViewProps) {
  const [tab, setTab] = useState<LeftTab>(() =>
    snapshot.contacts.length > 0 ? "direct" : "channels",
  );
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string>(() => {
    return snapshot.contacts[0]?.id ?? "channel-0";
  });
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [advertBusy, setAdvertBusy] = useState(false);
  const [showQueueBanner, setShowQueueBanner] = useState(snapshot.offlineQueueSyncedCount > 0);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  const normalizedSearch = search.trim().toLowerCase();

  const companionContacts = useMemo(
    () =>
      snapshot.contacts.filter(
        (c) =>
          c.nodeType === "companion" &&
          (normalizedSearch === "" ||
            c.name.toLowerCase().includes(normalizedSearch) ||
            c.publicKeyHex.toLowerCase().includes(normalizedSearch)),
      ),
    [snapshot.contacts, normalizedSearch],
  );

  const allContacts = useMemo(
    () =>
      snapshot.contacts.filter(
        (c) =>
          normalizedSearch === "" ||
          c.name.toLowerCase().includes(normalizedSearch) ||
          c.publicKeyHex.toLowerCase().includes(normalizedSearch),
      ),
    [snapshot.contacts, normalizedSearch],
  );

  const filteredChannels = useMemo(
    () =>
      snapshot.channels.filter(
        (ch) => normalizedSearch === "" || ch.name.toLowerCase().includes(normalizedSearch),
      ),
    [snapshot.channels, normalizedSearch],
  );

  const activeContact = snapshot.contacts.find((c) => c.id === selectedId) ?? null;
  const activeChannel =
    snapshot.channels.find((ch) => `channel-${ch.index}` === selectedId) ?? null;

  const threadMessages = useMemo(
    () =>
      snapshot.messages
        .filter((m) => m.conversationId === selectedId)
        .sort((a, b) => a.timestampMs - b.timestampMs),
    [snapshot.messages, selectedId],
  );

  const draftBytes = utf8ByteLength(draft);
  const bytesRemaining = MESHCORE_MAX_MSG_BYTES - draftBytes;
  const canSend = draft.trim().length > 0 && bytesRemaining >= 0 && !sending;

  useEffect(() => {
    onMarkConversationRead(selectedId);
  }, [selectedId, onMarkConversationRead]);

  useEffect(() => {
    if (threadMessages.length > 0) {
      scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [threadMessages.length]);

  const handleSelectConversation = (id: string) => {
    setSelectedId(id);
    onMarkConversationRead(id);
  };

  const handleSend = async () => {
    const trimmed = draft.trim();
    if (!trimmed || bytesRemaining < 0 || sending) return;
    setSending(true);
    try {
      if (activeChannel) {
        await onSendChannel(activeChannel.index, trimmed);
      } else if (activeContact) {
        await onSendDirect(activeContact.id, trimmed);
      }
      setDraft("");
    } finally {
      setSending(false);
    }
  };

  const handleAdvert = async () => {
    setAdvertBusy(true);
    try {
      await onSendAdvert("flood");
    } finally {
      setAdvertBusy(false);
    }
  };

  const lastMessageFor = (conversationId: string): ChatMessage | undefined => {
    for (let i = snapshot.messages.length - 1; i >= 0; i -= 1) {
      const m = snapshot.messages[i];
      if (m && m.conversationId === conversationId) return m;
    }
    return undefined;
  };

  return (
    <div className="flex h-full w-full overflow-hidden bg-carbone">
      {/* Colonne gauche : Direct / Canaux / Contacts */}
      <section className="flex w-[300px] shrink-0 flex-col border-r border-ardoise bg-graphite/35">
        <div className="border-b border-ardoise p-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-cendre" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filtrer un contact ou canal…"
              aria-label="Filtrer les conversations"
              className="w-full rounded-lg border border-ardoise bg-carbone py-1.5 pl-8 pr-3 text-[13px] text-givre placeholder:text-cendre/70 focus:border-givre/50 focus:outline-none"
            />
          </div>

          <div className="mt-2.5 flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleAdvert}
              disabled={advertBusy}
              className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-ardoise bg-carbone px-2.5 py-1.5 font-mono text-[11px] text-cendre transition-colors hover:border-givre/40 hover:text-givre disabled:opacity-50"
            >
              <Radio className="h-3 w-3" />
              <span>{advertBusy ? "Diffusion…" : "Advert"}</span>
            </button>
            <button
              type="button"
              onClick={() => void onSync()}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-ardoise bg-carbone px-2.5 py-1.5 font-mono text-[11px] text-cendre transition-colors hover:border-givre/40 hover:text-givre"
              title="Rafraîchir la file et les contacts"
            >
              <RefreshCw className="h-3 w-3" />
              <span>Contacts</span>
            </button>
          </div>
        </div>

        <Tabs.Root
          value={tab}
          onValueChange={(v) => setTab(v as LeftTab)}
          className="flex min-h-0 flex-1 flex-col"
        >
          <Tabs.List className="grid grid-cols-3 border-b border-ardoise px-2 pt-2">
            {(
              [
                ["direct", "Direct"],
                ["channels", "Canaux"],
                ["contacts", "Contacts"],
              ] as const
            ).map(([value, label]) => (
              <Tabs.Trigger
                key={value}
                value={value}
                className="relative pb-2.5 text-[12px] font-medium text-cendre transition-colors data-[state=active]:text-givre"
              >
                {label}
                {tab === value && (
                  <motion.span
                    layoutId="messages-tab-underline"
                    transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                    className="absolute inset-x-2 bottom-0 h-[1.5px] bg-givre"
                  />
                )}
              </Tabs.Trigger>
            ))}
          </Tabs.List>

          {/* Onglet Direct */}
          <Tabs.Content
            value="direct"
            className="min-h-0 flex-1 overflow-y-auto divide-y divide-ardoise/60"
          >
            {companionContacts.length === 0 ? (
              <p className="p-4 text-center text-[12px] text-cendre">Aucun contact direct.</p>
            ) : (
              companionContacts.map((contact) => {
                const isSelected = selectedId === contact.id;
                const last = lastMessageFor(contact.id);
                return (
                  <button
                    key={contact.id}
                    type="button"
                    onClick={() => handleSelectConversation(contact.id)}
                    className={`flex w-full flex-col gap-1 px-3.5 py-3 text-left transition-colors ${
                      isSelected ? "bg-graphite" : "hover:bg-graphite/50"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[13px] font-medium text-givre">
                        {contact.name}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {contact.unreadCount > 0 && (
                          <span className="rounded-full border border-givre/40 bg-carbone px-1.5 py-0.5 font-mono text-[10px] text-givre">
                            {contact.unreadCount}
                          </span>
                        )}
                        <span className="font-mono text-[10px] text-cendre">
                          {contact.hops === 0
                            ? "direct"
                            : `${contact.hops} saut${contact.hops > 1 ? "s" : ""}`}
                        </span>
                      </div>
                    </div>

                    {last ? (
                      <p className="truncate text-[12px] text-cendre">
                        {last.outgoing ? "Toi : " : ""}
                        {last.text}
                      </p>
                    ) : (
                      <p className="font-mono text-[11px] text-cendre/70">
                        {truncatePubKey(contact.publicKeyHex)}
                      </p>
                    )}

                    <div className="flex items-center justify-between font-mono text-[10px] text-cendre/80">
                      <span>{contact.rssi !== undefined ? `${contact.rssi} dBm` : "—"}</span>
                      <span>{formatRelativeSec(contact.lastSeenSec)}</span>
                    </div>
                  </button>
                );
              })
            )}
          </Tabs.Content>

          {/* Onglet Canaux */}
          <Tabs.Content
            value="channels"
            className="min-h-0 flex-1 overflow-y-auto divide-y divide-ardoise/60"
          >
            {filteredChannels.map((ch) => {
              const id = `channel-${ch.index}`;
              const isSelected = selectedId === id;
              const last = lastMessageFor(id);
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleSelectConversation(id)}
                  className={`flex w-full flex-col gap-1 px-3.5 py-3 text-left transition-colors ${
                    isSelected ? "bg-graphite" : "hover:bg-graphite/50"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 truncate text-[13px] font-medium text-givre">
                      {ch.encrypted ? (
                        <Lock className="h-3 w-3 shrink-0 text-cendre" />
                      ) : (
                        <Hash className="h-3 w-3 shrink-0 text-cendre" />
                      )}
                      {ch.name.replace(/^#/, "")}
                    </span>
                    <span className="font-mono text-[10px] text-cendre">ch {ch.index}</span>
                  </div>
                  <p className="truncate text-[12px] text-cendre">
                    {last ? `${last.senderName} : ${last.text}` : "Aucun message sur ce canal"}
                  </p>
                </button>
              );
            })}
          </Tabs.Content>

          {/* Onglet Contacts (annuaire mesh complet incluant relais) */}
          <Tabs.Content
            value="contacts"
            className="min-h-0 flex-1 overflow-y-auto divide-y divide-ardoise/60"
          >
            {allContacts.map((contact) => (
              <div key={contact.id} className="flex items-center justify-between gap-2 px-3.5 py-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-[13px] font-medium text-givre">
                      {contact.name}
                    </span>
                    <span className="rounded border border-ardoise bg-carbone px-1.5 py-0.5 font-mono text-[9px] uppercase text-cendre">
                      {contact.nodeType === "repeater" ? "Relais" : "Tag"}
                    </span>
                  </div>
                  <p className="mt-0.5 font-mono text-[10px] text-cendre">
                    {truncatePubKey(contact.publicKeyHex)} ·{" "}
                    {formatRelativeSec(contact.lastSeenSec)}
                  </p>
                </div>

                {contact.nodeType === "companion" && (
                  <button
                    type="button"
                    onClick={() => {
                      handleSelectConversation(contact.id);
                      setTab("direct");
                    }}
                    className="shrink-0 rounded-md border border-ardoise bg-carbone px-2 py-1 font-mono text-[10px] text-cendre transition-colors hover:border-givre/40 hover:text-givre"
                  >
                    Écrire
                  </button>
                )}
              </div>
            ))}
          </Tabs.Content>
        </Tabs.Root>
      </section>

      {/* Colonne droite : Fil de discussion */}
      <section className="flex min-w-0 flex-1 flex-col bg-carbone">
        {/* En-tête de conversation */}
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-ardoise px-5">
          {activeContact ? (
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-ardoise bg-graphite text-cendre">
                <User className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <h2 className="truncate text-[14px] font-medium text-givre">
                  {activeContact.name}
                </h2>
                <p className="font-mono text-[11px] text-cendre">
                  {truncatePubKey(activeContact.publicKeyHex)}
                </p>
              </div>
            </div>
          ) : activeChannel ? (
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-ardoise bg-graphite text-cendre">
                {activeChannel.encrypted ? (
                  <Lock className="h-4 w-4" />
                ) : (
                  <Hash className="h-4 w-4" />
                )}
              </div>
              <div className="min-w-0">
                <h2 className="truncate text-[14px] font-medium text-givre">
                  {activeChannel.name}
                </h2>
                <p className="font-mono text-[11px] text-cendre">
                  {activeChannel.encrypted ? "Canal privé chiffré" : "Canal public mesh"} · index{" "}
                  {activeChannel.index}
                </p>
              </div>
            </div>
          ) : (
            <h2 className="text-[14px] text-cendre">Sélectionne une conversation</h2>
          )}

          {activeContact && (
            <div className="flex items-center gap-3 font-mono text-[11px] text-cendre">
              <span className="inline-flex items-center gap-1">
                <Signal className="h-3 w-3" />
                {activeContact.snr !== undefined
                  ? `SNR ${activeContact.snr > 0 ? "+" : ""}${activeContact.snr.toFixed(1)} dB`
                  : "SNR —"}
              </span>
              <span>
                {activeContact.hops === 0
                  ? "0 saut"
                  : `${activeContact.hops} saut${activeContact.hops > 1 ? "s" : ""}`}
              </span>
            </div>
          )}
        </div>

        {/* Bandeau file hors-ligne synchronisée (Store-and-Forward tag) */}
        {showQueueBanner && snapshot.offlineQueueSyncedCount > 0 && (
          <div className="flex items-center justify-between border-b border-ardoise bg-graphite px-5 py-2">
            <p className="font-mono text-[11px] text-cendre">
              File hors-ligne synchronisée ·{" "}
              <span className="text-givre">
                {snapshot.offlineQueueSyncedCount} message
                {snapshot.offlineQueueSyncedCount > 1 ? "s" : ""}
              </span>{" "}
              récupéré{snapshot.offlineQueueSyncedCount > 1 ? "s" : ""} depuis la mémoire du tag.
            </p>
            <button
              type="button"
              onClick={() => setShowQueueBanner(false)}
              className="font-mono text-[10px] text-cendre hover:text-givre"
            >
              Masquer
            </button>
          </div>
        )}

        {/* Messages */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
          {threadMessages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <p className="text-[14px] text-givre">Envoie un message sans réseau.</p>
              <p className="mt-1 font-mono text-[11px] text-cendre">
                Relai LoRa 868 MHz · jusqu'à {MESHCORE_MAX_MSG_BYTES} octets par trame
              </p>
            </div>
          ) : (
            <div className="mx-auto flex max-w-[680px] flex-col gap-3">
              {threadMessages.map((msg) => (
                <motion.article
                  key={msg.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                  className={`flex flex-col ${msg.outgoing ? "items-end" : "items-start"}`}
                >
                  <div
                    className={`max-w-[78%] rounded-2xl border px-4 py-2.5 ${
                      msg.outgoing
                        ? "border-givre/25 bg-carbone text-givre"
                        : "border-ardoise bg-graphite text-givre"
                    }`}
                  >
                    {!msg.outgoing && msg.conversationKind === "channel" && (
                      <p className="mb-1 font-mono text-[10px] text-cendre">
                        {msg.senderName}
                        {msg.senderPubKeyPrefix ? ` · #${msg.senderPubKeyPrefix}` : ""}
                      </p>
                    )}

                    <p className="whitespace-pre-wrap break-words text-[13.5px] leading-relaxed">
                      {msg.text}
                    </p>

                    <div className="mt-2 flex flex-wrap items-center justify-end gap-2 font-mono text-[10px] text-cendre">
                      {msg.syncedFromOfflineQueue && (
                        <span className="rounded border border-ardoise px-1.5 py-0.5 text-[9px]">
                          file hors-ligne
                        </span>
                      )}

                      {!msg.outgoing && msg.snr !== undefined && (
                        <span>
                          SNR {msg.snr > 0 ? "+" : ""}
                          {msg.snr.toFixed(1)} dB
                        </span>
                      )}

                      <span>{formatClock(msg.timestampMs)}</span>

                      {msg.outgoing && <DeliveryBadge msg={msg} />}
                    </div>
                  </div>
                </motion.article>
              ))}
              <div ref={scrollEndRef} />
            </div>
          )}
        </div>

        {/* Zone de saisie + compteur d'octets UTF-8 (limite MeshCore 160 o) */}
        <div className="shrink-0 border-t border-ardoise bg-graphite/40 px-5 py-3.5">
          <div className="mx-auto max-w-[680px]">
            <div className="flex items-end gap-2.5 rounded-xl border border-ardoise bg-carbone px-3 py-2 focus-within:border-givre/45">
              <textarea
                rows={1}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void handleSend();
                  }
                }}
                placeholder={
                  activeContact
                    ? `Écrire à ${activeContact.name}…`
                    : activeChannel
                      ? `Écrire sur ${activeChannel.name}…`
                      : "Envoie un message sans réseau…"
                }
                disabled={!activeContact && !activeChannel}
                className="max-h-28 min-h-[24px] flex-1 resize-none bg-transparent py-1 text-[13.5px] text-givre placeholder:text-cendre/70 focus:outline-none"
              />

              <button
                type="button"
                onClick={() => void handleSend()}
                disabled={!canSend}
                aria-label="Envoyer le message"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-givre/80 bg-givre text-carbone transition-opacity hover:opacity-90 disabled:border-ardoise disabled:bg-graphite disabled:text-cendre disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="mt-1.5 flex items-center justify-between px-1 font-mono text-[10px]">
              <span className="text-cendre">Entrée pour envoyer · Maj+Entrée nouvelle ligne</span>
              <span
                className={
                  bytesRemaining < 0
                    ? "text-led-red"
                    : bytesRemaining <= 20
                      ? "text-givre"
                      : "text-cendre"
                }
              >
                {draftBytes} / {MESHCORE_MAX_MSG_BYTES} o
              </span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

function DeliveryBadge({ msg }: { msg: ChatMessage }) {
  switch (msg.delivery) {
    case "sending":
      return (
        <span className="inline-flex items-center gap-1 text-cendre">
          <Clock className="h-2.5 w-2.5" />
          Envoi…
        </span>
      );
    case "sent":
      return (
        <span className="inline-flex items-center gap-1 text-cendre">
          <Check className="h-2.5 w-2.5" />
          Envoyé
        </span>
      );
    case "confirmed":
      return (
        <span className="inline-flex items-center gap-1 text-givre">
          <CheckCheck className="h-3 w-3" />
          Confirmé{msg.ackRttMs !== undefined ? ` · ${msg.ackRttMs} ms` : ""}
        </span>
      );
    case "failed":
      return <span className="text-led-red">Non remis</span>;
    default:
      return null;
  }
}
