"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { Bell, ArrowRight, CheckCheck, ChevronRight, X, ChevronLeft } from "lucide-react";
import { parseNotificationMetadata } from "@/lib/notification-metadata";
import { isAttendanceNotification, resolveNotificationActionUrl } from "@/lib/notification-action-url";
import { DashboardSilk } from "@/components/dashboard-silk";
import { useRouter } from "next/navigation";
import styles from "@/components/notifications-popover.module.css";
import { loadLatestNotifications } from "@/lib/latest-notifications-client";

type NotificationItem = {
  id: string;
  title: string;
  message: string;
  actionUrl: string | null;
  createdAt: string;
  read: boolean;
  type: string;
};

export function NotificationsPopover({ userId, initialUnread = 0 }: { userId: string; initialUnread?: number }) {
  const [isOpen, setIsOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(initialUnread);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const containerRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const router = useRouter();
  const trigger = useRef<HTMLButtonElement>(null);
  const [detail, setDetail] = useState<NotificationItem|null>(null);
  const [confirm, setConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [readError, setReadError] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const fetching = useRef(false);
  const [fetchError, setFetchError] = useState(false);

  async function fetchNotifications() {
    if (fetching.current) return;
    fetching.current = true;
    try {
      const data = await loadLatestNotifications(userId);
      setFetchError(false);
      setUnreadCount(data.count ?? 0);
      if (Array.isArray(data.items)) setItems(data.items);
    } catch {
      setFetchError(true);
    } finally {
      fetching.current = false;
      setLoaded(true);
    }
  }

  useEffect(() => {
    fetchNotifications();
    const interval = setInterval(fetchNotifications, 25000);
    return () => clearInterval(interval);
  }, [userId]);

  useEffect(() => {
    if (!isOpen) return;
    function handleKey(event: KeyboardEvent) {
      if (event.key === "Escape") closePanel();
    }
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [isOpen]);

  function closePanel() {
    setIsOpen(false);
    trigger.current?.focus();
  }

  async function recordRead(item?: NotificationItem) {
    setSaving(true);
    setReadError(false);
    try {
      const response = await fetch("/api/notifications/read", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(item ? { id: item.id } : {}),
        keepalive: true,
      });
      if (!response.ok) throw new Error();
      setUnreadCount(count => item ? Math.max(0, count - 1) : 0);
      setItems(current => current.map(n => item && n.id !== item.id ? n : { ...n, read: true }));
      router.refresh();
    } catch {
      setReadError(true);
    } finally {
      setSaving(false);
      setConfirm(false);
    }
  }

  function openItem(item: NotificationItem) {
    if (!item.read) void recordRead(item);
    if (isAttendanceNotification(item)) {
      setDetail(item);
      return;
    }
    const meta = parseNotificationMetadata(item);
    setIsOpen(false);
    window.location.assign(resolveNotificationActionUrl(item, { isOrder: meta.category.isOrder }));
  }

  return (
    <div className={styles.root} ref={containerRef}
      onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setIsOpen(false); }}>
      <button ref={trigger} type="button" className={styles.bell} aria-label="Notifiche"
        aria-expanded={isOpen} aria-controls={isOpen ? id : undefined}
        onClick={() => {
          if (!isOpen) {
            setConfirm(false);
            setDetail(null);
            setReadError(false);
            void fetchNotifications();
          }
          setIsOpen(!isOpen);
        }}>
        <Bell size={19}/>
        {unreadCount > 0 && <span>{unreadCount > 99 ? "99+" : unreadCount}</span>}
      </button>
      {isOpen && (
        <section className={styles.panel} id={id} aria-label="Notifiche recenti">
          <header className={styles.cover}>
            <DashboardSilk/>
            <div><h2>Notifiche</h2><span aria-live="polite">{unreadCount ? unreadCount+" da leggere" : loaded && !fetchError ? "Tutte lette" : "Avvisi recenti"}</span></div>
            <button type="button" aria-label="Chiudi notifiche" onClick={closePanel}><X size={18}/></button>
          </header>
          {fetchError && <div role="status" className={styles.feedback}>Aggiornamento non riuscito.
            <button type="button" onClick={()=>void fetchNotifications()}>Riprova</button></div>}
          {readError && <p role="alert" className={styles.feedback}>Lettura non registrata. Riprova.</p>}
          {detail ? (
            <div className={styles.detail}>
              <button type="button" onClick={()=>setDetail(null)}><ChevronLeft size={16}/>Indietro</button>
              <h3>{detail.title}</h3>
              <time dateTime={detail.createdAt}>{stamp.format(new Date(detail.createdAt))}</time>
              <p>{detail.message}</p>
            </div>
          ) : <>
            <div className={styles.actions}>
              {confirm ? <>
                <strong>Segnare tutte come lette?</strong>
                <button type="button" disabled={saving} onClick={()=>setConfirm(false)}>Annulla</button>
                <button type="button" disabled={saving} onClick={()=>void recordRead()}>Conferma</button>
              </> : <>
                <strong>Recenti</strong>
                {unreadCount > 0 && <button type="button" disabled={saving} onClick={()=>setConfirm(true)}>
                  <CheckCheck size={16}/>Segna tutte come lette
                </button>}
              </>}
            </div>
            <div className={styles.stream}>
              {items.map(item => {
                const meta = parseNotificationMetadata(item);
                const Icon = meta.category.Icon;
                return <button type="button" key={item.id} className={styles.row} data-unread={!item.read}
                    disabled={saving} onClick={()=>openItem(item)}>
                  <span className={styles.icon}><Icon size={18}/>{!item.read && <i aria-label="Da leggere"/>}</span>
                  <span className={styles.copy}>
                    <span className={styles.line}><span>{meta.category.label}</span>
                      <time dateTime={item.createdAt}>{stamp.format(new Date(item.createdAt))}</time>
                    </span>
                    <strong>{item.title}</strong>
                    <span className={styles.excerpt}>{item.message}</span>
                    {(meta.salonName || meta.personName) && <small>{[meta.salonName,meta.personName].filter(Boolean).join(" · ")}</small>}
                  </span>
                  <ChevronRight className={styles.chevron} size={16}/>
                </button>;
              })}
              {!items.length && !fetchError && <p className={styles.empty}>{loaded ? "Nessuna notifica recente" : "Caricamento…"}</p>}
            </div>
          </>}
          <footer className={styles.footer}><Link href="/notifications" onClick={()=>setIsOpen(false)}>Vedi tutte le notifiche<ArrowRight size={17}/></Link></footer>
        </section>
      )}
    </div>
  );
}

const stamp = new Intl.DateTimeFormat("it-IT", {
  day:"numeric", month:"short", hour:"2-digit", minute:"2-digit", timeZone:"Europe/Rome",
});
