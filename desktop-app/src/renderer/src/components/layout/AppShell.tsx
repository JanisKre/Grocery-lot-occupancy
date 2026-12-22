import { useEffect, useLayoutEffect, useRef } from "react";
import { MessageSquare, Search, WifiOff } from "lucide-react";
import { useTranslation } from "react-i18next";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { APP_NAME } from "@shared/constants";
import { AppLogo } from "@renderer/components/common/AppLogo";
import { PageErrorBoundary } from "@renderer/components/common/PageErrorBoundary";
import { AppDialogs } from "@renderer/components/layout/AppDialogs";
import { JobNotifier } from "@renderer/components/layout/JobNotifier";
import {
  isActive,
  NAV_ITEMS,
  SETTINGS_ITEM,
  type NavItem,
} from "@renderer/components/layout/navigation";
import {
  ExampleBar,
  FailedBar,
  JobBars,
} from "@renderer/components/layout/StatusBars";
import { WatchlistSwitcher } from "@renderer/components/layout/WatchlistSwitcher";
import { ThemeToggle } from "@renderer/components/theme/ThemeToggle";
import { Badge } from "@renderer/components/ui/badge";
import { Button } from "@renderer/components/ui/button";
import { Separator } from "@renderer/components/ui/separator";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
} from "@renderer/components/ui/sidebar";
import { Toggle } from "@renderer/components/ui/toggle";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@renderer/components/ui/tooltip";
import { useOnline } from "@renderer/hooks/use-online";
import { useViewStore } from "@renderer/store/viewStore";

const IS_MAC =
  typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);

/** Below this width the sidebar starts folded to its icons. */
const WIDE_WINDOW_PX = 1180;

function NavEntry({ item }: Readonly<{ item: NavItem }>): React.JSX.Element {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        asChild
        isActive={isActive(pathname, item)}
        tooltip={t(item.labelKey)}
      >
        <NavLink to={item.to} end={item.to === "/"}>
          <item.icon />
          <span>{t(item.labelKey)}</span>
        </NavLink>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

/** The frame of every page: navigation, header, status lines and dialogs. */
export function AppShell(): React.JSX.Element {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const online = useOnline();
  const chatOpen = useViewStore((s) => s.chatOpen);
  const setView = useViewStore((s) => s.set);
  const page =
    [...NAV_ITEMS, SETTINGS_ITEM].find((item) => isActive(pathname, item)) ??
    NAV_ITEMS[0];
  const shortcut = IS_MAC ? "⌘K" : t("shell.ctrlK");

  // ⌘K / Ctrl+K opens the command palette everywhere.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== "k" || !(event.metaKey || event.ctrlKey)) return;
      event.preventDefault();
      setView({ paletteOpen: !useViewStore.getState().paletteOpen });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setView]);

  // Every page starts at its top, wherever the last one was scrolled to.
  const main = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    main.current?.scrollTo?.({ top: 0 });
  }, [pathname]);

  return (
    <SidebarProvider
      className="h-svh"
      style={{ "--sidebar-width": "14rem" } as React.CSSProperties}
      defaultOpen={window.innerWidth >= WIDE_WINDOW_PX}
    >
      <JobNotifier />
      <Sidebar collapsible="icon">
        <SidebarHeader>
          <div className="flex items-center gap-2 px-1 py-1.5">
            <AppLogo />
            <span className="text-sm leading-tight font-semibold group-data-[collapsible=icon]:hidden">
              {APP_NAME}
            </span>
          </div>
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
                {NAV_ITEMS.map((item) => (
                  <NavEntry key={item.to} item={item} />
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
        <SidebarFooter>
          <SidebarMenu>
            <NavEntry item={SETTINGS_ITEM} />
          </SidebarMenu>
          <p className="px-2 pb-1 text-xs text-muted-foreground group-data-[collapsible=icon]:hidden">
            {t("shell.version", { version: __APP_VERSION__ })}
          </p>
        </SidebarFooter>
        {/* For the mouse only: the button in the header does the same for
            keyboard and screen readers. */}
        <SidebarRail aria-hidden />
      </Sidebar>
      <SidebarInset className="h-svh min-w-0 overflow-hidden">
        <header className="flex min-h-13 shrink-0 items-center gap-2 border-b px-4 py-2">
          <SidebarTrigger className="-ml-1" />
          <Separator
            orientation="vertical"
            className="mr-1 data-[orientation=vertical]:h-4"
          />
          <h1 className="truncate text-sm font-semibold">{t(page.labelKey)}</h1>
          {page !== SETTINGS_ITEM && <WatchlistSwitcher />}
          <div className="ml-auto flex shrink-0 items-center gap-1">
            {!online && (
              <Badge variant="warning" role="status" className="gap-1">
                <WifiOff className="size-3.5" />
                {t("shell.offline")}
              </Badge>
            )}
            <Button
              variant="ghost"
              size="sm"
              className="text-muted-foreground"
              onClick={() => setView({ paletteOpen: true })}
            >
              <Search />
              <span className="sr-only lg:not-sr-only">
                {t("shell.search")}
              </span>
              <kbd className="hidden rounded border bg-muted px-1 font-sans text-xs lg:inline">
                {shortcut}
              </kbd>
            </Button>
            <ThemeToggle />
            <Tooltip delayDuration={150}>
              <TooltipTrigger asChild>
                <Toggle
                  size="sm"
                  pressed={chatOpen}
                  onPressedChange={(next) => setView({ chatOpen: next })}
                  aria-label={t("shell.assistant")}
                >
                  <MessageSquare />
                </Toggle>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                {t("shell.assistant")}
              </TooltipContent>
            </Tooltip>
          </div>
        </header>
        <ExampleBar />
        <JobBars />
        <FailedBar />
        <div className="flex min-h-0 flex-1">
          <main
            ref={main}
            className="min-w-0 flex-1 overflow-y-auto"
            tabIndex={-1}
          >
            {/* A render error stays inside the page; another page clears it. */}
            <PageErrorBoundary
              area={`Page ${pathname}`}
              resetKey={pathname}
              title={t("common.pageErrorTitle")}
              description={t("common.pageErrorDescription")}
              retry={t("common.retry")}
            >
              <Outlet />
            </PageErrorBoundary>
          </main>
          <AppDialogs />
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}
