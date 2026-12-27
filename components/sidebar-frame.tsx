"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import styles from "./direction-sidebar.module.css";

export function SidebarFrame({
  aside,
  main,
  mobileNav,
  style,
  transparentMain = false,
  forceCollapsed = false,
  hideDesktopSidebar = false,
  directionSidebar = false,
}: {
  aside: React.ReactNode;
  main: React.ReactNode;
  mobileNav?: React.ReactNode;
  style: React.CSSProperties;
  transparentMain?: boolean;
  forceCollapsed?: boolean;
  hideDesktopSidebar?: boolean;
  directionSidebar?: boolean;
}) {
  const [animateSidebar, setAnimateSidebar] = useState(false);
  const [collapsed, setCollapsed] = useState(!directionSidebar);
  const [isTablet, setIsTablet] = useState(false);
  const pathname = usePathname();
  const isCollapsed = forceCollapsed || collapsed;
  const preferenceKey = directionSidebar ? "paradise-direction-sidebar-collapsed" : "paradise-sidebar-collapsed";

  useLayoutEffect(() => {
    if (forceCollapsed) return;
    const preference = window.localStorage.getItem(preferenceKey);
    setCollapsed(directionSidebar ? preference === "1" : preference !== "0");
  }, [directionSidebar, forceCollapsed, preferenceKey]);

  useEffect(() => {
    if (forceCollapsed) return;

    const expandSidebar = () => {
      setAnimateSidebar(true);
      setCollapsed(false);
      window.localStorage.setItem(preferenceKey, "0");
    };

    window.addEventListener("paradise-sidebar-expand", expandSidebar);
    return () => window.removeEventListener("paradise-sidebar-expand", expandSidebar);
  }, [forceCollapsed, preferenceKey]);

  const toggleCollapsed = () => {
    setAnimateSidebar(true);
    setCollapsed((value) => {
      const nextValue = !value;
      window.localStorage.setItem(preferenceKey, nextValue ? "1" : "0");
      return nextValue;
    });
  };

  useEffect(() => {
    const tabletRoute = pathname?.startsWith("/tablet-clock") ?? false;
    setIsTablet(tabletRoute);
    if (!tabletRoute) return;

    let timeoutId: number;

    const resetTimer = () => {
      window.clearTimeout(timeoutId);
      timeoutId = window.setTimeout(async () => {
        const { signOut } = await import("next-auth/react");
        await signOut({ redirect: false });
        window.location.replace("/tablet-clock");
      }, 90000); // 90 secondi di inattività
    };

    const events = ["mousedown", "mousemove", "keypress", "scroll", "touchstart"];
    events.forEach((name) => document.addEventListener(name, resetTimer, true));

    resetTimer();

    return () => {
      window.clearTimeout(timeoutId);
      events.forEach((name) => document.removeEventListener(name, resetTimer, true));
    };
  }, [pathname]);

  return (
    <div
      className={cn(
        "paradise-theme-root min-h-screen bg-[color:var(--user-background-color,var(--background))] xl:h-screen xl:overflow-hidden",
        isCollapsed && "sidebar-collapsed",
        isTablet && "tablet-mode"
      )}
      style={style}
    >
      <div
        className={cn(
          "app-liquid-sidebar relative transition-[width,background-color] duration-300 xl:fixed xl:bottom-0 xl:left-0 xl:top-0 xl:z-40 xl:h-screen xl:overflow-visible",
          directionSidebar && styles.frame,
          !animateSidebar && "!transition-none",
          directionSidebar && forceCollapsed && styles.fixedRail,
          hideDesktopSidebar && "xl:hidden",
          isCollapsed
            ? "xl:w-[88px] border-r border-black/[0.07] bg-[color:var(--user-sidebar-color,var(--light-sidebar,#fff))]"
            : "xl:w-[264px] border-r border-black/[0.07] bg-[color:var(--user-sidebar-color,var(--light-sidebar,#fff))]"
        )}
      >
        {!forceCollapsed ? (
          <button
            type="button"
            onClick={toggleCollapsed}
            className={cn(
              "absolute right-2 top-3 z-50 hidden size-7 place-items-center rounded-md border border-black/10 bg-white text-black/55 transition hover:border-black/20 hover:text-black xl:grid",
              directionSidebar && styles.toggle,
            )}
            aria-label={isCollapsed ? "Apri menu" : "Chiudi menu"}
            aria-expanded={!isCollapsed}
            title={isCollapsed ? "Apri menu" : "Chiudi menu"}
          >
            {isCollapsed ? <ChevronRight size={18} strokeWidth={2.4} /> : <ChevronLeft size={18} strokeWidth={2.4} />}
          </button>
        ) : null}
        {aside}
      </div>
      <div className={cn("min-w-0 transition-[margin-left] duration-300 xl:h-screen xl:overflow-hidden", directionSidebar && styles.content, !animateSidebar && "!transition-none", hideDesktopSidebar ? "xl:ml-0" : isCollapsed ? "xl:ml-[88px]" : "xl:ml-[264px]")}>
        <div className="xl:flex xl:h-screen xl:flex-col">
          <div className={cn(
            "app-content-surface flex-1 overflow-hidden border-0 shadow-none xl:flex xl:flex-col",
            transparentMain ? "bg-transparent" : "bg-[color:var(--card)]",
          )}>
            <div className="flex-1 overflow-y-auto luxury-scroll min-w-0">
              {main}
            </div>
          </div>
        </div>
      </div>
      {mobileNav}
    </div>
  );
}
