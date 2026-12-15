import type {
  HelpdeskCatalogItem,
  HelpdeskContact,
  HelpdeskDepartment,
} from "@lobbycontrol/contracts";
import { Button, Input, Select, UniversalModalLayout } from "@lobbycontrol/ui";
import type { FormEvent } from "react";

/** Estado controlado del formulario de registro o edición de tickets de asistencia. */
export interface EntryFormState {
  /** Identificador del ticket en edición o `null` para alta nueva. */
  readonly id: string | null;
  /** ETag optimista vigente del ticket para control de concurrencia `If-Match`. */
  readonly expectedEtag: string | null;
  readonly occurredAt: string;
  readonly channel: string;
  readonly requesterName: string;
  readonly department: string;
  readonly email: string;
  readonly phone: string;
  readonly category: string;
  /** Folio de audiencia vinculado opcionalmente al ticket. */
  readonly lobbyFolio: string;
  readonly reason: string;
  readonly solution: string;
  readonly status: string;
  readonly represented: string;
  /** Identificador de contacto enlazado o cadena vacía si no se vincula manualmente. */
  readonly contactId: string;
}

/** Estado controlado del formulario de creación o edición de contactos del directorio. */
export interface ContactFormState {
  readonly id: string | null;
  /** ETag optimista requerido al actualizar un contacto existente. */
  readonly expectedEtag: string | null;
  readonly name: string;
  readonly department: string;
  readonly email: string;
  readonly phone: string;
  readonly notes: string;
}

/** Estado controlado del formulario de categorías de asistencia. */
export interface CategoryFormState {
  readonly id: string | null;
  /** ETag optimista requerido al actualizar una categoría existente. */
  readonly expectedEtag: string | null;
  readonly name: string;
  readonly description: string;
}

/** Estado controlado del formulario de direcciones o unidades del catálogo. */
export interface DepartmentFormState {
  readonly id: string | null;
  /** ETag optimista requerido al actualizar una dirección existente. */
  readonly expectedEtag: string | null;
  readonly acronym: string;
  readonly name: string;
}

/** Estado del diálogo de confirmación para eliminaciones destructivas en Mesa de Ayuda. */
export interface HelpdeskConfirmModalState {
  readonly open: boolean;
  readonly title: string;
  readonly description: string;
  readonly confirmLabel: string;
  readonly onConfirm: () => void;
}

interface HelpdeskModalsProps {
  readonly entryModalOpen: boolean;
  readonly onEntryModalChange: (open: boolean) => void;
  readonly entryForm: EntryFormState;
  readonly onEntryFormChange: (next: EntryFormState) => void;
  readonly onSubmitEntry: (event: FormEvent) => void;
  readonly contactModalOpen: boolean;
  readonly onContactModalChange: (open: boolean) => void;
  readonly contactForm: ContactFormState;
  readonly onContactFormChange: (next: ContactFormState) => void;
  readonly onSubmitContact: (event: FormEvent) => void;
  readonly mergeModalOpen: boolean;
  readonly onMergeModalChange: (open: boolean) => void;
  readonly mergeSourceId: string;
  readonly mergeTargetId: string;
  readonly onMergeSourceChange: (id: string) => void;
  readonly onMergeTargetChange: (id: string) => void;
  readonly onSubmitMerge: (event: FormEvent) => void;
  readonly categoryModalOpen: boolean;
  readonly onCategoryModalChange: (open: boolean) => void;
  readonly categoryForm: CategoryFormState;
  readonly onCategoryFormChange: (next: CategoryFormState) => void;
  readonly onSubmitCategory: (event: FormEvent) => void;
  readonly departmentModalOpen: boolean;
  readonly onDepartmentModalChange: (open: boolean) => void;
  readonly departmentForm: DepartmentFormState;
  readonly onDepartmentFormChange: (next: DepartmentFormState) => void;
  readonly onSubmitDepartment: (event: FormEvent) => void;
  readonly contacts: readonly HelpdeskContact[];
  readonly categories: readonly HelpdeskCatalogItem[];
  readonly departments: readonly HelpdeskDepartment[];
  readonly confirmState?: HelpdeskConfirmModalState | null | undefined;
  readonly onCloseConfirm?: (() => void) | undefined;
  readonly mutationErrorText?: string | null | undefined;
  readonly submitting: boolean;
}

function MutationErrorBanner({ message }: { readonly message?: string | null | undefined }) {
  if (!message) return null;
  return (
    <div
      className="rounded border border-danger/40 bg-danger-soft px-3 py-2 text-xs text-danger-strong"
      role="alert"
    >
      {message}
    </div>
  );
}

/**
 * Agrupa los cinco modales de edición de mesa de ayuda: asistencia, contacto, fusión de duplicados,
 * categoría y dirección.
 *
 * @param props - Estados controlados, catálogos vigentes y manejadores de envío/cierre.
 */
export function HelpdeskModals({
  categories,
  categoryForm,
  categoryModalOpen,
  confirmState,
  contactForm,
  contactModalOpen,
  contacts,
  departmentForm,
  departmentModalOpen,
  departments,
  entryForm,
  entryModalOpen,
  mergeModalOpen,
  mergeSourceId,
  mergeTargetId,
  mutationErrorText,
  onCategoryFormChange,
  onCategoryModalChange,
  onCloseConfirm,
  onContactFormChange,
  onContactModalChange,
  onDepartmentFormChange,
  onDepartmentModalChange,
  onEntryFormChange,
  onEntryModalChange,
  onMergeModalChange,
  onMergeSourceChange,
  onMergeTargetChange,
  onSubmitCategory,
  onSubmitContact,
  onSubmitDepartment,
  onSubmitEntry,
  onSubmitMerge,
  submitting,
}: HelpdeskModalsProps) {
  return (
    <>
      <UniversalModalLayout
        open={entryModalOpen}
        onOpenChange={onEntryModalChange}
        size="lg"
        subtitle="Registro y actualización con control de concurrencia If-Match."
        title={entryForm.id ? "Editar asistencia" : "Registrar nueva asistencia"}
      >
        <form className="space-y-4" onSubmit={onSubmitEntry}>
          <MutationErrorBanner message={mutationErrorText} />
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs font-medium">
              <span>Fecha y hora</span>
              <Input
                onChange={(event) =>
                  onEntryFormChange({ ...entryForm, occurredAt: event.target.value })
                }
                required
                value={entryForm.occurredAt}
              />
            </label>
            <label className="space-y-1 text-xs font-medium">
              <span>Canal</span>
              <Select
                onChange={(event) =>
                  onEntryFormChange({ ...entryForm, channel: event.target.value })
                }
                value={entryForm.channel}
              >
                {entryForm.channel &&
                !["correo", "telefono", "presencial", "teams"].includes(entryForm.channel) ? (
                  <option value={entryForm.channel}>{entryForm.channel}</option>
                ) : null}
                <option value="correo">Correo</option>
                <option value="telefono">Teléfono</option>
                <option value="presencial">Presencial</option>
                <option value="teams">Teams</option>
              </Select>
            </label>
            <label className="space-y-1 text-xs font-medium">
              <span>Nombre solicitante</span>
              <Input
                onChange={(event) =>
                  onEntryFormChange({ ...entryForm, requesterName: event.target.value })
                }
                required
                value={entryForm.requesterName}
              />
            </label>
            <label className="space-y-1 text-xs font-medium">
              <span>Dirección</span>
              <Select
                onChange={(event) =>
                  onEntryFormChange({ ...entryForm, department: event.target.value })
                }
                value={entryForm.department}
              >
                <option value="">Sin especificar</option>
                {/* Conserva visible un valor histórico existente aunque ya no forme parte del catálogo activo. */}
                {entryForm.department &&
                !departments.some((dept) => dept.acronym === entryForm.department) ? (
                  <option value={entryForm.department}>{entryForm.department}</option>
                ) : null}
                {departments.map((dept) => (
                  <option key={dept.id} value={dept.acronym}>
                    {dept.acronym} — {dept.name}
                  </option>
                ))}
              </Select>
            </label>
            <label className="space-y-1 text-xs font-medium">
              <span>Correo</span>
              <Input
                onChange={(event) => onEntryFormChange({ ...entryForm, email: event.target.value })}
                type="email"
                value={entryForm.email}
              />
            </label>
            <label className="space-y-1 text-xs font-medium">
              <span>Teléfono</span>
              <Input
                onChange={(event) => onEntryFormChange({ ...entryForm, phone: event.target.value })}
                value={entryForm.phone}
              />
            </label>
            <label className="space-y-1 text-xs font-medium">
              <span>Categoría</span>
              <Select
                onChange={(event) =>
                  onEntryFormChange({ ...entryForm, category: event.target.value })
                }
                value={entryForm.category}
              >
                {entryForm.category &&
                !categories.some((cat) => cat.name === entryForm.category) ? (
                  <option value={entryForm.category}>{entryForm.category}</option>
                ) : null}
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.name}>
                    {cat.name}
                  </option>
                ))}
              </Select>
            </label>
            <label className="space-y-1 text-xs font-medium">
              <span>Estado</span>
              <Select
                onChange={(event) =>
                  onEntryFormChange({ ...entryForm, status: event.target.value })
                }
                value={entryForm.status}
              >
                {entryForm.status &&
                !["resuelta", "pendiente", "seguimiento"].includes(entryForm.status) ? (
                  <option value={entryForm.status}>{entryForm.status}</option>
                ) : null}
                <option value="resuelta">Resuelta</option>
                <option value="pendiente">Pendiente</option>
                <option value="seguimiento">En seguimiento</option>
              </Select>
            </label>
            <label className="space-y-1 text-xs font-medium">
              <span>Folio Lobby asociado</span>
              <Input
                onChange={(event) =>
                  onEntryFormChange({ ...entryForm, lobbyFolio: event.target.value })
                }
                value={entryForm.lobbyFolio}
              />
            </label>
            <label className="space-y-1 text-xs font-medium">
              <span>Representado</span>
              <Input
                onChange={(event) =>
                  onEntryFormChange({ ...entryForm, represented: event.target.value })
                }
                value={entryForm.represented}
              />
            </label>
            <label className="space-y-1 text-xs font-medium sm:col-span-2">
              <span>Motivo de consulta</span>
              <Input
                onChange={(event) =>
                  onEntryFormChange({ ...entryForm, reason: event.target.value })
                }
                required
                value={entryForm.reason}
              />
            </label>
            <label className="space-y-1 text-xs font-medium sm:col-span-2">
              <span>Solución entregada</span>
              <Input
                onChange={(event) =>
                  onEntryFormChange({ ...entryForm, solution: event.target.value })
                }
                value={entryForm.solution}
              />
            </label>
          </div>
          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <Button
              onClick={() => onEntryModalChange(false)}
              size="sm"
              type="button"
              variant="secondary"
            >
              Cancelar
            </Button>
            <Button disabled={submitting} size="sm" type="submit">
              Guardar asistencia
            </Button>
          </div>
        </form>
      </UniversalModalLayout>

      <UniversalModalLayout
        open={contactModalOpen}
        onOpenChange={onContactModalChange}
        size="md"
        title={contactForm.id ? "Editar contacto" : "Nuevo contacto"}
      >
        <form className="space-y-3" onSubmit={onSubmitContact}>
          <MutationErrorBanner message={mutationErrorText} />
          <label className="block space-y-1 text-xs font-medium">
            <span>Nombre completo</span>
            <Input
              onChange={(event) =>
                onContactFormChange({ ...contactForm, name: event.target.value })
              }
              required
              value={contactForm.name}
            />
          </label>
          <label className="block space-y-1 text-xs font-medium">
            <span>Dirección</span>
            <Select
              onChange={(event) =>
                onContactFormChange({ ...contactForm, department: event.target.value })
              }
              value={contactForm.department}
            >
              <option value="">Sin especificar</option>
              {departments.map((dept) => (
                <option key={dept.id} value={dept.acronym}>
                  {dept.acronym} — {dept.name}
                </option>
              ))}
            </Select>
          </label>
          <label className="block space-y-1 text-xs font-medium">
            <span>Correo electrónico</span>
            <Input
              onChange={(event) =>
                onContactFormChange({ ...contactForm, email: event.target.value })
              }
              type="email"
              value={contactForm.email}
            />
          </label>
          <label className="block space-y-1 text-xs font-medium">
            <span>Teléfono</span>
            <Input
              onChange={(event) =>
                onContactFormChange({ ...contactForm, phone: event.target.value })
              }
              value={contactForm.phone}
            />
          </label>
          <label className="block space-y-1 text-xs font-medium">
            <span>Notas</span>
            <Input
              onChange={(event) =>
                onContactFormChange({ ...contactForm, notes: event.target.value })
              }
              value={contactForm.notes}
            />
          </label>
          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <Button
              onClick={() => onContactModalChange(false)}
              size="sm"
              type="button"
              variant="secondary"
            >
              Cancelar
            </Button>
            <Button disabled={submitting} size="sm" type="submit">
              Guardar contacto
            </Button>
          </div>
        </form>
      </UniversalModalLayout>

      <UniversalModalLayout
        open={mergeModalOpen}
        onOpenChange={onMergeModalChange}
        size="md"
        subtitle="Transfiere las atenciones del contacto duplicado al contacto principal."
        title="Fusionar contactos duplicados"
      >
        <form className="space-y-3" onSubmit={onSubmitMerge}>
          <MutationErrorBanner message={mutationErrorText} />
          <label className="block space-y-1 text-xs font-medium">
            <span>Contacto duplicado (a eliminar)</span>
            <Select
              onChange={(event) => onMergeSourceChange(event.target.value)}
              value={mergeSourceId}
            >
              {contacts.map((contact) => (
                <option key={contact.id} value={contact.id}>
                  {contact.name} ({contact.department ?? "Sin dirección"})
                </option>
              ))}
            </Select>
          </label>
          <label className="block space-y-1 text-xs font-medium">
            <span>Contacto destino (principal)</span>
            <Select
              onChange={(event) => onMergeTargetChange(event.target.value)}
              value={mergeTargetId}
            >
              {contacts.map((contact) => (
                <option key={contact.id} value={contact.id}>
                  {contact.name} ({contact.department ?? "Sin dirección"})
                </option>
              ))}
            </Select>
          </label>
          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <Button
              onClick={() => onMergeModalChange(false)}
              size="sm"
              type="button"
              variant="secondary"
            >
              Cancelar
            </Button>
            <Button
              // Impide fusionar un contacto consigo mismo cuando origen y destino coinciden.
              disabled={submitting || mergeSourceId === mergeTargetId}
              size="sm"
              type="submit"
            >
              Confirmar fusión
            </Button>
          </div>
        </form>
      </UniversalModalLayout>

      <UniversalModalLayout
        open={categoryModalOpen}
        onOpenChange={onCategoryModalChange}
        size="md"
        title={categoryForm.id ? "Editar categoría" : "Nueva categoría"}
      >
        <form className="space-y-3" onSubmit={onSubmitCategory}>
          <MutationErrorBanner message={mutationErrorText} />
          <label className="block space-y-1 text-xs font-medium">
            <span>Nombre</span>
            <Input
              onChange={(event) =>
                onCategoryFormChange({ ...categoryForm, name: event.target.value })
              }
              required
              value={categoryForm.name}
            />
          </label>
          <label className="block space-y-1 text-xs font-medium">
            <span>Descripción</span>
            <Input
              onChange={(event) =>
                onCategoryFormChange({ ...categoryForm, description: event.target.value })
              }
              value={categoryForm.description}
            />
          </label>
          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <Button
              onClick={() => onCategoryModalChange(false)}
              size="sm"
              type="button"
              variant="secondary"
            >
              Cancelar
            </Button>
            <Button disabled={submitting} size="sm" type="submit">
              Guardar categoría
            </Button>
          </div>
        </form>
      </UniversalModalLayout>

      <UniversalModalLayout
        open={departmentModalOpen}
        onOpenChange={onDepartmentModalChange}
        size="md"
        title={departmentForm.id ? "Editar dirección" : "Nueva dirección"}
      >
        <form className="space-y-3" onSubmit={onSubmitDepartment}>
          <MutationErrorBanner message={mutationErrorText} />
          <label className="block space-y-1 text-xs font-medium">
            <span>Sigla</span>
            <Input
              onChange={(event) =>
                onDepartmentFormChange({ ...departmentForm, acronym: event.target.value })
              }
              required
              value={departmentForm.acronym}
            />
          </label>
          <label className="block space-y-1 text-xs font-medium">
            <span>Nombre oficial</span>
            <Input
              onChange={(event) =>
                onDepartmentFormChange({ ...departmentForm, name: event.target.value })
              }
              required
              value={departmentForm.name}
            />
          </label>
          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <Button
              onClick={() => onDepartmentModalChange(false)}
              size="sm"
              type="button"
              variant="secondary"
            >
              Cancelar
            </Button>
            <Button disabled={submitting} size="sm" type="submit">
              Guardar dirección
            </Button>
          </div>
        </form>
      </UniversalModalLayout>

      <UniversalModalLayout
        footer={
          <>
            <Button
              disabled={submitting}
              onClick={() => onCloseConfirm?.()}
              size="sm"
              type="button"
              variant="secondary"
            >
              Cancelar
            </Button>
            <Button
              disabled={submitting}
              onClick={() => confirmState?.onConfirm()}
              size="sm"
              type="button"
              variant="destructive"
            >
              {confirmState?.confirmLabel ?? "Eliminar"}
            </Button>
          </>
        }
        onOpenChange={(open) => {
          if (!open && !submitting) onCloseConfirm?.();
        }}
        open={Boolean(confirmState?.open)}
        size="md"
        title={confirmState?.title ?? "Confirmar eliminación"}
      >
        <p className="text-xs leading-relaxed text-muted-foreground">
          {confirmState?.description ?? "¿Confirmas esta eliminación?"}
        </p>
      </UniversalModalLayout>
    </>
  );
}
