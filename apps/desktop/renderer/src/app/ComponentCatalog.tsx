import {
  Badge,
  Button,
  Calendar,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  EmptyState,
  ErrorState,
  Field,
  Input,
  LoadingState,
  Pagination,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  notify,
  useForm,
  z,
  zodResolver,
} from "@lobbycontrol/ui";
import { lazy, Suspense, useState } from "react";

// Carga diferida del gráfico para evitar incluir Recharts en el chunk inicial si no se abre el catálogo.
const LazyBarChart = lazy(async () => {
  const { AccessibleBarChart } = await import("@lobbycontrol/ui/chart");
  return { default: AccessibleBarChart };
});

const formSchema = z.object({ email: z.string().email("Ingresa un correo válido.") });
type FormValues = z.infer<typeof formSchema>;

function ExampleForm() {
  const form = useForm<FormValues>({
    defaultValues: { email: "" },
    resolver: zodResolver(formSchema),
  });
  const error = form.formState.errors.email?.message;
  return (
    <form
      className="grid gap-4"
      onSubmit={form.handleSubmit(() => notify.success("Formulario válido"))}
    >
      <Field
        error={error}
        htmlFor="catalog-email"
        label="Correo"
        description="Validado con React Hook Form y Zod."
      >
        <Input
          aria-describedby={error ? "catalog-email-error" : undefined}
          aria-invalid={Boolean(error)}
          id="catalog-email"
          placeholder="nombre@ejemplo.cl"
          {...form.register("email")}
        />
      </Field>
      <Button type="submit">Validar formulario</Button>
    </form>
  );
}

/** Vista de catálogo interno que exhibe las primitivas de `@lobbycontrol/ui` y sus estados accesibles. */
export function ComponentCatalog() {
  const [date, setDate] = useState<Date>();
  const [page, setPage] = useState(1);
  return (
    <main className="mx-auto grid max-w-6xl gap-10 px-6 py-10" id="contenido-principal">
      <header className="grid gap-2">
        <Badge variant="info">Catálogo interno</Badge>
        <h1 className="text-3xl font-semibold tracking-tight">Componentes del sistema visual</h1>
        <p className="max-w-3xl text-muted-foreground">
          Estados accesibles y reutilizables para los cortes verticales de LobbyControl.
        </p>
      </header>

      <section aria-labelledby="controls-title" className="grid gap-4">
        <h2 className="text-xl font-semibold" id="controls-title">
          Controles y estados
        </h2>
        <div className="flex flex-wrap gap-3">
          <Button>Primario</Button>
          <Button variant="secondary">Secundario</Button>
          <Button variant="destructive">Eliminar</Button>
          <Button disabled>Deshabilitado</Button>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge variant="success">Completado</Badge>
          <Badge variant="warning">Pendiente</Badge>
          <Badge variant="danger">Error</Badge>
          <Badge>Neutral</Badge>
        </div>
      </section>

      <section aria-label="Formulario y diálogo" className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Formulario</CardTitle>
            <CardDescription>Errores anunciados y foco visible.</CardDescription>
          </CardHeader>
          <CardContent>
            <ExampleForm />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Diálogo</CardTitle>
            <CardDescription>Foco contenido y cierre por teclado.</CardDescription>
          </CardHeader>
          <CardContent>
            <Dialog>
              <DialogTrigger asChild>
                <Button variant="secondary">Abrir diálogo</Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Confirmación</DialogTitle>
                  <DialogDescription>
                    Este diálogo usa primitivas Radix accesibles.
                  </DialogDescription>
                </DialogHeader>
                <Button onClick={() => notify.info("Acción confirmada")}>Confirmar</Button>
              </DialogContent>
            </Dialog>
          </CardContent>
        </Card>
      </section>

      <section aria-labelledby="table-title" className="grid gap-4">
        <h2 className="text-xl font-semibold" id="table-title">
          Tabla y paginación
        </h2>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Estado</TableHead>
              <TableHead>Responsable</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell>
                <Badge variant="success">Activo</Badge>
              </TableCell>
              <TableCell>Secretaría Municipal</TableCell>
            </TableRow>
            <TableRow>
              <TableCell>
                <Badge variant="warning">En revisión</Badge>
              </TableCell>
              <TableCell>Administración</TableCell>
            </TableRow>
          </TableBody>
        </Table>
        <Pagination onPageChange={setPage} page={page} pageCount={3} />
      </section>

      <section aria-label="Calendario y gráfico" className="grid items-start gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Calendario</CardTitle>
            <CardDescription>React DayPicker integrado con tokens.</CardDescription>
          </CardHeader>
          <CardContent>
            <Calendar mode="single" onSelect={setDate} selected={date} />
          </CardContent>
        </Card>
        <Suspense
          fallback={
            <LoadingState description="Preparando visualización." title="Cargando gráfico" />
          }
        >
          <LazyBarChart
            data={[
              { label: "Ingresadas", value: 18 },
              { label: "En plazo", value: 12 },
              { label: "Cerradas", value: 9 },
            ]}
            summary="18 ingresadas, 12 en plazo y 9 cerradas."
            title="Solicitudes por estado"
          />
        </Suspense>
      </section>

      <section aria-label="Estados de contenido" className="grid gap-4 lg:grid-cols-3">
        <LoadingState description="Recuperando información." />
        <EmptyState
          description="No existen registros para los filtros actuales."
          title="Sin resultados"
        />
        <ErrorState
          action={<Button variant="secondary">Reintentar</Button>}
          description="La operación no pudo completarse."
          title="Ocurrió un error"
        />
      </section>
    </main>
  );
}
