import { Button, UniversalModalLayout } from "@lobbycontrol/ui";
import { Check, LogOut, Search, Shield, UserCheck, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useSession } from "./SessionContext";

const ADMIN_ONLY_PREFIXES = ["/sujetos-pasivos", "/helpdesk", "/administracion"];
const INITIAL_VISIBLE_LIMIT = 50;
const SEARCH_VISIBLE_LIMIT = 100;

function normalizeSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function normalizeRutDigits(value: string): string {
  return value.toLowerCase().replace(/[^0-9k]/g, "");
}

/**
 * Modal de perfil de usuario para consultar rol, cerrar sesión o alternar representación activa.
 *
 * @param props - Control de visibilidad del modal.
 * @param props.open - Indica si el modal está visible.
 * @param props.onOpenChange - Callback para abrir o cerrar el modal.
 */
export function RepresentationModal({
  onOpenChange,
  open,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const { error, logout, representations, session, switchRepresentation } = useSession();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [search, setSearch] = useState("");
  const [switching, setSwitching] = useState(false);
  const [showError, setShowError] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const currentValue = session?.representation?.rut ?? "";
  const isAdmin = session?.role === "Administrador";
  const selfLabel = isAdmin ? "Vista Global (Administrador)" : "Identidad propia";

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      setSearch("");
      setSwitching(false);
      setShowError(false);
      searchInputRef.current?.focus();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  const sortedRepresentations = useMemo(
    () =>
      [...representations].sort(
        (a, b) =>
          a.name
            .replace(/\s+/g, " ")
            .trim()
            .localeCompare(b.name.replace(/\s+/g, " ").trim(), "es", { sensitivity: "base" }) ||
          a.rut.localeCompare(b.rut),
      ),
    [representations],
  );

  const normalizedTerms = useMemo(
    () => normalizeSearch(search).split(/\s+/).filter(Boolean),
    [search],
  );

  const filteredRepresentations = useMemo(() => {
    if (normalizedTerms.length === 0) return sortedRepresentations;
    return sortedRepresentations.filter((item) => {
      const normalizedName = normalizeSearch(item.name);
      const normalizedRut = normalizeSearch(item.rut);
      const compactRut = normalizeRutDigits(item.rut);
      return normalizedTerms.every((term) => {
        const compactTerm = normalizeRutDigits(term);
        return (
          normalizedName.includes(term) ||
          normalizedRut.includes(term) ||
          (compactTerm.length > 0 && compactRut.includes(compactTerm))
        );
      });
    });
  }, [normalizedTerms, sortedRepresentations]);

  // Acota los nodos DOM visibles inicialmente para mantener fluido el render con directorios extensos.
  const visibleLimit = normalizedTerms.length === 0 ? INITIAL_VISIBLE_LIMIT : SEARCH_VISIBLE_LIMIT;
  const visibleItems = useMemo(
    () => filteredRepresentations.slice(0, visibleLimit),
    [filteredRepresentations, visibleLimit],
  );

  const handleSelectRut = (nextRut: string) => {
    if (switching) return;
    const target = representations.find((item) => item.rut === nextRut) ?? null;
    setSwitching(true);
    setShowError(false);
    void switchRepresentation(target).then((switched) => {
      setSwitching(false);
      if (!switched) {
        setShowError(true);
        return;
      }
      // Abandona rutas globales antes de quedar bloqueado por permisos al asumir una representación específica.
      if (target && ADMIN_ONLY_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
        void navigate("/");
      }
      onOpenChange(false);
    });
  };

  return (
    <UniversalModalLayout
      footer={
        <>
          <Button
            onClick={() => {
              onOpenChange(false);
              void logout();
            }}
            size="sm"
            variant="destructive"
          >
            <LogOut aria-hidden="true" className="size-3.5" />
            <span>Cerrar sesión</span>
          </Button>
          <Button onClick={() => onOpenChange(false)} size="sm" variant="secondary">
            Cerrar
          </Button>
        </>
      }
      headerBadge={
        <span className="font-mono text-xs text-muted-foreground">{session?.role ?? "—"}</span>
      }
      onOpenChange={onOpenChange}
      open={open}
      size="md"
      subtitle={
        isAdmin
          ? "Elige tu vista global o busca un sujeto pasivo para visualizar su cuenta."
          : "Selecciona el sujeto pasivo bajo el cual deseas consultar la información."
      }
      title="Perfil y Representación"
    >
      <div className="grid grid-cols-2 gap-4 border-b border-border pb-3">
        <div>
          <div className="font-mono text-xs uppercase text-muted-foreground">Usuario</div>
          <div className="mt-0.5 font-semibold text-foreground">{session?.displayName ?? "—"}</div>
          <div className="font-mono text-xs text-muted-foreground">{session?.email ?? "—"}</div>
        </div>
        <div>
          <div className="font-mono text-xs uppercase text-muted-foreground">Rol / Publicación</div>
          <div className="mt-0.5 flex items-center gap-1.5 font-semibold text-foreground">
            <Shield aria-hidden="true" className="size-3.5 text-primary" />
            <span>{session?.role ?? "—"}</span>
          </div>
          <div className="text-xs text-muted-foreground">
            {session?.canPublish ? "Publicador autorizado" : "Solo consulta / gestión local"}
          </div>
        </div>
      </div>

      <div className="space-y-3">
        {showError && error ? (
          <div
            className="rounded border border-danger/40 bg-danger-soft px-3 py-2 text-xs text-danger-strong"
            role="alert"
          >
            {error.message}
          </div>
        ) : null}
        <div className="flex items-center justify-between gap-2">
          <label
            className="text-sm font-semibold text-foreground"
            htmlFor="representation-search-input"
          >
            {isAdmin ? "Visualizar como Sujeto Pasivo" : "Sujeto pasivo representado"}
          </label>
          {representations.length > 0 ? (
            <span className="font-mono text-xs text-muted-foreground">
              {representations.length} disponibles
            </span>
          ) : null}
        </div>

        {currentValue ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-warning/30 bg-warning-soft px-3 py-2 text-xs">
            <div className="min-w-0">
              <span className="text-muted-foreground">Viendo como: </span>
              <strong className="font-semibold text-warning-strong">
                {session?.representation?.name}
              </strong>
              <span className="ml-1 font-mono text-warning-strong">({currentValue})</span>
            </div>
            <Button
              className="shrink-0 whitespace-nowrap"
              disabled={switching}
              onClick={() => handleSelectRut("")}
              size="sm"
              variant="secondary"
            >
              {isAdmin ? "Volver a vista global" : "Volver a identidad propia"}
            </Button>
          </div>
        ) : null}

        {representations.length === 0 ? (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <UserCheck aria-hidden="true" className="size-3.5" />
            <span>Tu cuenta opera directamente con tu alcance asignado ({selfLabel}).</span>
          </p>
        ) : (
          <div className="space-y-2">
            <div className="relative">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
              />
              <input
                aria-label="Buscar sujeto pasivo por nombre o RUT"
                className="flex h-9 w-full rounded-lg border border-input bg-surface py-2 pl-8 pr-8 text-xs text-foreground shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-focus focus-visible:ring-2 focus-visible:ring-focus/30"
                id="representation-search-input"
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Buscar por nombre o RUT..."
                ref={searchInputRef}
                type="text"
                value={search}
              />
              {search ? (
                <button
                  aria-label="Limpiar búsqueda"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-sm p-0.5 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                  onClick={() => {
                    setSearch("");
                    searchInputRef.current?.focus();
                  }}
                  type="button"
                >
                  <X aria-hidden="true" className="size-3.5" />
                </button>
              ) : null}
            </div>

            <div className="h-60 divide-y divide-border overflow-y-auto rounded-md border border-border">
              {normalizedTerms.length === 0 ? (
                <button
                  aria-pressed={!currentValue}
                  className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none disabled:opacity-50"
                  disabled={switching}
                  onClick={() => handleSelectRut("")}
                  type="button"
                >
                  <span
                    className={
                      !currentValue ? "font-bold text-foreground" : "text-muted-foreground"
                    }
                  >
                    {selfLabel}
                  </span>
                  {!currentValue ? (
                    <Check aria-hidden="true" className="size-3.5 shrink-0 text-primary" />
                  ) : null}
                </button>
              ) : null}

              {visibleItems.length === 0 ? (
                <div className="flex h-full items-center justify-center px-4 text-center text-xs text-muted-foreground">
                  No se encontraron sujetos pasivos para &ldquo;{search.trim()}&rdquo;.
                </div>
              ) : (
                visibleItems.map((item) => {
                  const selected = currentValue === item.rut;
                  return (
                    <button
                      aria-pressed={selected}
                      className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:outline-none disabled:opacity-50"
                      disabled={switching}
                      key={item.rut}
                      onClick={() => handleSelectRut(item.rut)}
                      type="button"
                    >
                      <div className="min-w-0">
                        <div
                          className={
                            selected
                              ? "truncate font-bold text-foreground"
                              : "truncate font-medium text-foreground"
                          }
                        >
                          {item.name}
                        </div>
                        <div className="font-mono text-xs text-muted-foreground">{item.rut}</div>
                      </div>
                      {selected ? (
                        <Check aria-hidden="true" className="size-3.5 shrink-0 text-primary" />
                      ) : null}
                    </button>
                  );
                })
              )}
            </div>

            <p className="h-4 truncate text-xs text-muted-foreground">
              {filteredRepresentations.length > visibleItems.length
                ? `Mostrando ${visibleItems.length} de ${filteredRepresentations.length} sujetos pasivos — escribe para filtrar.`
                : normalizedTerms.length > 0
                  ? `${filteredRepresentations.length} ${filteredRepresentations.length === 1 ? "coincidencia" : "coincidencias"}`
                  : `${representations.length} ${representations.length === 1 ? "sujeto pasivo disponible" : "sujetos pasivos disponibles"}`}
            </p>
          </div>
        )}
      </div>
    </UniversalModalLayout>
  );
}
