import {
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
} from "@lobbycontrol/ui";
import {
  BarChart3,
  Calendar,
  Gift,
  Headphones,
  LayoutGrid,
  LogOut,
  Mail,
  Plane,
  Settings,
  UserRoundCog,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import lobbyV4Icon from "../assets/lobby-v4-icon.svg";
import { useDashboard } from "../dashboard/DashboardContext";
import { useSession } from "../session/SessionContext";

interface RailNavItem {
  readonly id: string;
  readonly path: string;
  readonly matchPaths?: readonly string[] | undefined;
  readonly label: string;
  readonly shortLabel: string;
  readonly icon: LucideIcon;
  readonly section: "primary" | "system";
  readonly adminOnly?: boolean;
  readonly end?: boolean;
}

const RAIL_ITEMS: ReadonlyArray<RailNavItem> = [
  {
    id: "escritorio",
    path: "/",
    label: "Escritorio",
    shortLabel: "Inicio",
    icon: LayoutGrid,
    section: "primary",
    end: true,
  },
  {
    id: "solicitudes",
    path: "/solicitudes",
    matchPaths: ["/publicadas"],
    label: "Solicitudes",
    shortLabel: "Solicitudes",
    icon: Mail,
    section: "primary",
  },
  {
    id: "agenda",
    path: "/calendario",
    label: "Agenda (L–V)",
    shortLabel: "Agenda",
    icon: Calendar,
    section: "primary",
  },
  {
    id: "viajes",
    path: "/viajes",
    label: "Registro de Viajes",
    shortLabel: "Viajes",
    icon: Plane,
    section: "primary",
  },
  {
    id: "donativos",
    path: "/donativos",
    label: "Registro de Donativos",
    shortLabel: "Donativos",
    icon: Gift,
    section: "primary",
  },
  {
    id: "sujetos",
    path: "/sujetos-pasivos",
    label: "Sujetos Pasivos",
    shortLabel: "Sujetos",
    icon: Users,
    section: "primary",
    adminOnly: true,
  },
  {
    id: "reportes",
    path: "/reportes",
    label: "Centro de Reportes",
    shortLabel: "Reportes",
    icon: BarChart3,
    section: "system",
  },
  {
    id: "helpdesk",
    path: "/helpdesk",
    label: "Asistencia Técnica",
    shortLabel: "Helpdesk",
    icon: Headphones,
    section: "system",
    adminOnly: true,
  },
  {
    id: "administracion",
    path: "/administracion",
    label: "Administración",
    shortLabel: "Admin",
    icon: Settings,
    section: "system",
    adminOnly: true,
  },
];

function computeInitials(displayName?: string | null): string {
  if (!displayName) return "LC";
  const parts = displayName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "LC";
  if (parts.length === 1) return (parts[0]?.slice(0, 2) ?? "LC").toUpperCase();
  return `${parts[0]?.[0] ?? ""}${parts[parts.length - 1]?.[0] ?? ""}`.toUpperCase();
}

/**
 * Barra lateral de navegación principal agrupada por secciones y filtrada según el rol activo.
 *
 * @param props - Propiedades de la barra lateral.
 * @param props.onOpenProfileModal - Callback que abre el selector de perfil y representación activa.
 */
export function AppRail({ onOpenProfileModal }: { readonly onOpenProfileModal: () => void }) {
  const { logout, session } = useSession();
  const { summary } = useDashboard();
  const { pathname } = useLocation();
  const [accountOpen, setAccountOpen] = useState(false);
  // Oculta las rutas administrativas mientras el administrador opera bajo una representación delegada.
  const isAdmin = session?.role === "Administrador" && !session.representation;

  const visibleItems = RAIL_ITEMS.filter((item) => !item.adminOnly || isAdmin);
  const primaryItems = visibleItems.filter((item) => item.section === "primary");
  const systemItems = visibleItems.filter((item) => item.section === "system");

  const getBadgeCount = (itemId: string): number | null => {
    if (!summary) return null;
    if (itemId === "agenda" && summary.todayHearings > 0) return summary.todayHearings;
    return null;
  };

  const renderItem = (item: RailNavItem) => {
    const Icon = item.icon;
    const badge = getBadgeCount(item.id);
    const candidates = [item.path, ...(item.matchPaths ?? [])];
    // La ruta raíz usa coincidencia exacta (end) para no quedar marcada en subrutas.
    const isActive = item.end
      ? candidates.some((candidate) => pathname === candidate)
      : candidates.some(
          (candidate) => pathname === candidate || pathname.startsWith(`${candidate}/`),
        );
    return (
      <Tooltip key={item.id}>
        <TooltipTrigger asChild>
          <NavLink
            aria-current={isActive ? "page" : undefined}
            aria-label={item.label}
            className={cn(
              "relative flex w-20 flex-col items-center justify-center gap-1 rounded-lg px-1.5 py-1.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus xl:gap-1.5 xl:py-2.5",
              isActive
                ? "bg-foreground font-bold text-background shadow-xs"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
            end={Boolean(item.end)}
            to={item.path}
          >
            {badge !== null ? (
              <span className="absolute right-1 top-1 rounded-full bg-primary px-1.5 py-0.5 font-mono text-xs leading-none font-bold text-primary-foreground">
                {badge > 99 ? "99+" : badge}
              </span>
            ) : null}
            <Icon aria-hidden="true" className="size-4 shrink-0" />
            <span className="max-w-full px-0.5 text-center text-xs leading-tight">
              {item.shortLabel}
            </span>
          </NavLink>
        </TooltipTrigger>
        <TooltipContent side="right">
          <span>{item.label}</span>
        </TooltipContent>
      </Tooltip>
    );
  };

  return (
    <aside
      aria-label="Barra de módulos"
      className="rail-scroll flex w-24 shrink-0 select-none flex-col items-center justify-between overflow-y-auto overflow-x-hidden border-r border-border bg-surface py-2.5 xl:py-3"
    >
      <div className="flex w-full flex-col items-center gap-1.5 xl:gap-2">
        <img
          alt=""
          aria-hidden="true"
          className="mb-0.5 size-8 shrink-0 xl:mb-1"
          src={lobbyV4Icon}
        />
        <nav
          aria-label="Navegación principal"
          className="flex w-full flex-col items-center gap-1 xl:gap-2"
        >
          {primaryItems.map(renderItem)}
          <div aria-hidden="true" className="my-0.5 h-px w-14 bg-border xl:my-1" />
          {systemItems.map(renderItem)}
        </nav>
      </div>

      <div className="mt-2 flex w-full shrink-0 flex-col items-center border-t border-border pt-2.5">
        <Popover onOpenChange={setAccountOpen} open={accountOpen}>
          <PopoverTrigger asChild>
            <button
              aria-label="Perfil y cuenta"
              className="flex size-8 items-center justify-center rounded-full border border-border bg-background font-mono text-xs font-bold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
              title={`${session?.displayName ?? "Cuenta"} · Perfil y cuenta`}
              type="button"
            >
              {computeInitials(session?.displayName)}
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-64 space-y-3 p-3 text-xs" side="right">
            <div className="space-y-0.5 border-b border-border pb-2.5">
              <div className="truncate font-semibold text-foreground">
                {session?.displayName ?? "Usuario"}
              </div>
              {session?.email ? (
                <div className="truncate font-mono text-xs text-muted-foreground">
                  {session.email}
                </div>
              ) : null}
              <div className="truncate text-xs text-primary">
                {session?.representation
                  ? `Representando a ${session.representation.name}`
                  : isAdmin
                    ? "Vista Institucional Global"
                    : (session?.role ?? "Sesión activa")}
              </div>
            </div>

            <button
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
              onClick={() => {
                setAccountOpen(false);
                onOpenProfileModal();
              }}
              type="button"
            >
              <UserRoundCog
                aria-hidden="true"
                className="size-3.5 shrink-0 text-muted-foreground"
              />
              <span>Cambiar perfil</span>
            </button>

            <div className="border-t border-border pt-2">
              <button
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left font-medium text-danger transition-colors hover:bg-danger-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                onClick={() => {
                  setAccountOpen(false);
                  void logout();
                }}
                type="button"
              >
                <LogOut aria-hidden="true" className="size-3.5 shrink-0" />
                <span>Cerrar sesión</span>
              </button>
            </div>
          </PopoverContent>
        </Popover>
      </div>
    </aside>
  );
}
