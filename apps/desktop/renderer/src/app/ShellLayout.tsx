import { Badge, ThemeToggle } from "@lobbycontrol/ui";
import { Clock, Eye, Headphones } from "lucide-react";
import { useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { QuickHelpdeskDrawer } from "../helpdesk/QuickHelpdeskDrawer";
import { RepresentationModal } from "../session/RepresentationModal";
import { useSession } from "../session/SessionContext";
import { AppRail } from "./AppRail";
import { SyncStatusPopover } from "./SyncStatusPopover";

function formatCompactClock(date: Date): string {
  const datePart = new Intl.DateTimeFormat("es-CL", {
    day: "2-digit",
    month: "2-digit",
  }).format(date);
  const timePart = new Intl.DateTimeFormat("es-CL", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(date);
  return `${datePart} · ${timePart}`;
}

function formatLiveClock(date: Date): string {
  const datePart = new Intl.DateTimeFormat("es-CL", {
    weekday: "long",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
  const timePart = new Intl.DateTimeFormat("es-CL", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(date);
  const capitalized = datePart.charAt(0).toUpperCase() + datePart.slice(1);
  return `${capitalized} · ${timePart}`;
}

/**
 * Contenedor principal autenticado: barra lateral, cabecera con reloj y estado de sincronización,
 * área de rutas (`Outlet`), cajón rápido de asistencia y modal de representación.
 */
export function ShellLayout() {
  const { pathname } = useLocation();
  const { logout, session } = useSession();
  const [helpdeskOpen, setHelpdeskOpen] = useState(false);
  const [hasHelpdeskDraft, setHasHelpdeskDraft] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());

  const isAdmin = session?.role === "Administrador" && !session.representation;
  const isAdminSimulatingSubject =
    session?.role === "Administrador" && Boolean(session.representation);

  // Habilita el atajo global Ctrl+Shift+A únicamente cuando el usuario opera como administrador sin delegación.
  useEffect(() => {
    const interval = window.setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => window.clearInterval(interval);
  }, []);

  // Habilita el atajo global Ctrl+Shift+A únicamente cuando el usuario opera como administrador sin delegación.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.ctrlKey || !event.shiftKey) return;
      const key = event.key.toLowerCase();
      if (key === "a" && isAdmin) {
        event.preventDefault();
        setHelpdeskOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isAdmin]);

  const scopeLabel = session?.representation
    ? `Perfil Activo: ${session.representation.name}`
    : isAdmin
      ? `Vista Institucional Global (${session?.displayName ?? "Administrador"})`
      : `Perfil Activo: ${session?.displayName ?? "Usuario"} (${session?.role ?? ""})`;

  return (
    <div className="flex h-full w-full overflow-hidden bg-background text-foreground">
      <AppRail onOpenProfileModal={() => setProfileOpen(true)} />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="relative z-[var(--layer-header)] flex h-11 shrink-0 items-center justify-between gap-3 border-b border-border bg-background px-4 text-xs sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-2">
            <SyncStatusPopover />
            <span aria-hidden="true" className="shrink-0 text-muted-foreground">
              ·
            </span>
            <span className="min-w-0 truncate text-muted-foreground">{scopeLabel}</span>
            {isAdminSimulatingSubject ? (
              <Badge
                className="shrink-0 gap-1.5 whitespace-nowrap"
                role="status"
                title="Estás visualizando la aplicación desde la cuenta de este Sujeto Pasivo."
                variant="warning"
              >
                <Eye aria-hidden="true" className="size-3 shrink-0" />
                <span>Modo asistencia · Viendo como Sujeto Pasivo</span>
              </Badge>
            ) : null}
            <button
              className="shrink-0 whitespace-nowrap font-mono text-xs text-primary underline hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
              onClick={() => setProfileOpen(true)}
              type="button"
            >
              Cambiar perfil
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-2.5 font-mono text-xs text-muted-foreground sm:gap-3.5">
            <div
              aria-label="Fecha y hora actual"
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-foreground"
            >
              <Clock aria-hidden="true" className="size-3.5 shrink-0 text-primary" />
              <time dateTime={now.toISOString()}>
                <span className="xl:hidden">{formatCompactClock(now)}</span>
                <span className="hidden xl:inline">{formatLiveClock(now)}</span>
              </time>
            </div>

            {isAdmin ? (
              <button
                aria-label="Asistencia técnica rápida (Ctrl+Shift+A)"
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-sm px-2 py-1 hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                onClick={() => setHelpdeskOpen((prev) => !prev)}
                title={
                  hasHelpdeskDraft && !helpdeskOpen
                    ? "Retomar borrador de asistencia técnica (Ctrl+Shift+A)"
                    : "Asistencia técnica rápida (Ctrl+Shift+A)"
                }
                type="button"
              >
                <Headphones aria-hidden="true" className="size-3.5 shrink-0" />
                <span className="hidden sm:inline">Asistencia</span>
                {hasHelpdeskDraft && !helpdeskOpen ? (
                  <Badge className="px-1.5 py-0 font-mono" variant="warning">
                    Borrador
                  </Badge>
                ) : null}
                <kbd className="hidden rounded border border-border px-1 text-xs lg:inline">^A</kbd>
              </button>
            ) : null}

            <button
              className="shrink-0 whitespace-nowrap rounded-sm px-2 py-1 hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
              onClick={() => void logout()}
              type="button"
            >
              Cerrar sesión
            </button>

            <ThemeToggle />
          </div>
        </header>

        <main className="stable-scroll-gutter min-w-0 flex-1 overflow-y-auto overflow-x-hidden">
          {/* Usa pathname como key para reiniciar la transición visual al navegar entre módulos. */}
          <div className="lc-route-enter min-w-0" key={pathname}>
            <Outlet />
          </div>
        </main>
      </div>

      {isAdmin ? (
        <QuickHelpdeskDrawer
          onDraftStateChange={setHasHelpdeskDraft}
          onOpenChange={setHelpdeskOpen}
          open={helpdeskOpen}
        />
      ) : null}
      <RepresentationModal onOpenChange={setProfileOpen} open={profileOpen} />
    </div>
  );
}
