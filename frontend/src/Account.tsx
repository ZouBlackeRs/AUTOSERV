import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ApiError, apiRequest } from "./api";
import { AppointmentBookingPanel } from "./AppointmentBookingPanel";
import { formatPrice } from "./format";
import { TurnstileField } from "./TurnstileField";
import { isTurnstileConfigured } from "./turnstile-config";
import "./Dashboard.css";

type UserRole = "CLIENT" | "MECHANIC" | "ADMIN";
type QuoteStatus = "PENDING" | "QUOTED" | "ACCEPTED" | "DECLINED";

interface AccountUser {
  id: string;
  email: string;
  role: UserRole;
}

interface ServiceRecord {
  id: string;
  name: string;
  description: string;
  basePrice: string | number;
  durationMinutes: number;
  active: boolean;
}

interface VehicleRecord {
  id: string;
  make: string;
  model: string;
  year: number | null;
  licensePlate: string | null;
}

interface QuoteRecord {
  id: string;
  description: string;
  status: QuoteStatus;
  quotedPrice: string | number | null;
  adminNotes: string | null;
  validUntil: string | null;
  client?: { email: string };
  vehicle: VehicleRecord;
  services: {
    basePriceAtRequest: string | number;
    durationMinutesAtRequest: number;
    service: ServiceRecord;
  }[];
}

const roleLabels: Record<UserRole, string> = {
  CLIENT: "Cliente",
  MECHANIC: "Mecánico",
  ADMIN: "Administrador",
};

const quoteStatusLabels: Record<QuoteStatus, string> = {
  PENDING: "Pendiente",
  QUOTED: "Cotizada",
  ACCEPTED: "Aceptada",
  DECLINED: "Rechazada",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isAccountUser(value: unknown): value is AccountUser {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.email === "string" &&
    ["CLIENT", "MECHANIC", "ADMIN"].includes(String(value.role))
  );
}

function isService(value: unknown): value is ServiceRecord {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.name === "string" &&
    typeof value.description === "string" &&
    (typeof value.basePrice === "string" ||
      typeof value.basePrice === "number") &&
    typeof value.durationMinutes === "number" &&
    typeof value.active === "boolean"
  );
}

function isVehicle(value: unknown): value is VehicleRecord {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === "string" &&
    typeof value.make === "string" &&
    typeof value.model === "string" &&
    (typeof value.year === "number" || value.year === null) &&
    (typeof value.licensePlate === "string" || value.licensePlate === null)
  );
}

function isQuote(value: unknown): value is QuoteRecord {
  if (!isRecord(value) || !isVehicle(value.vehicle)) return false;
  const statuses: readonly unknown[] = [
    "PENDING",
    "QUOTED",
    "ACCEPTED",
    "DECLINED",
  ];
  return (
    typeof value.id === "string" &&
    typeof value.description === "string" &&
    typeof value.status === "string" &&
    statuses.includes(value.status) &&
    (typeof value.quotedPrice === "string" ||
      typeof value.quotedPrice === "number" ||
      value.quotedPrice === null) &&
    (typeof value.adminNotes === "string" || value.adminNotes === null) &&
    (typeof value.validUntil === "string" || value.validUntil === null) &&
    Array.isArray(value.services) &&
    value.services.every(
      (item) =>
        isRecord(item) &&
        isService(item.service) &&
        (typeof item.basePriceAtRequest === "string" ||
          typeof item.basePriceAtRequest === "number") &&
        typeof item.durationMinutesAtRequest === "number",
    ) &&
    (value.client === undefined ||
      (isRecord(value.client) && typeof value.client.email === "string"))
  );
}

function parseList<T>(
  value: unknown,
  guard: (entry: unknown) => entry is T,
  label: string,
): T[] {
  if (!Array.isArray(value) || !value.every(guard)) {
    throw new Error(`El servidor devolvió datos inválidos para ${label}.`);
  }
  return value;
}

function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat("es-MX", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function Account() {
  const [user, setUser] = useState<AccountUser | null>(null);
  const [services, setServices] = useState<ServiceRecord[]>([]);
  const [vehicles, setVehicles] = useState<VehicleRecord[]>([]);
  const [quotes, setQuotes] = useState<QuoteRecord[]>([]);
  const [selectedServices, setSelectedServices] = useState<string[]>([]);
  const [quoteTurnstileToken, setQuoteTurnstileToken] = useState("");
  const [quoteChallengeResetKey, setQuoteChallengeResetKey] = useState(0);
  const [editingServiceId, setEditingServiceId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const navigate = useNavigate();
  const userRole = user?.role;
  const hasPendingQuotes = quotes.some((quote) => quote.status === "PENDING");

  const loadRoleData = useCallback(async (role: UserRole) => {
    if (role === "ADMIN") {
      const [serviceData, quoteData] = await Promise.all([
        apiRequest("/services/manage"),
        apiRequest("/quotes/manage"),
      ]);
      setServices(parseList(serviceData, isService, "el catálogo"));
      setQuotes(parseList(quoteData, isQuote, "las cotizaciones"));
    } else if (role === "CLIENT") {
      const [serviceData, vehicleData, quoteData] = await Promise.all([
        apiRequest("/services"),
        apiRequest("/vehicles"),
        apiRequest("/quotes/mine"),
      ]);
      setServices(parseList(serviceData, isService, "el catálogo"));
      setVehicles(parseList(vehicleData, isVehicle, "tus vehículos"));
      setQuotes(parseList(quoteData, isQuote, "tus solicitudes"));
    }
  }, []);

  useEffect(() => {
    let active = true;

    async function loadAccount() {
      try {
        const result = await apiRequest("/auth/me");
        if (!isAccountUser(result)) {
          throw new Error("El servidor devolvió datos de cuenta inválidos.");
        }
        if (active) setUser(result);
        await loadRoleData(result.role);
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          navigate("/login", { replace: true });
        } else if (active) {
          setMessage(
            error instanceof Error
              ? error.message
              : "No se pudo cargar el área de cuenta.",
          );
        }
      } finally {
        if (active) setIsLoading(false);
      }
    }

    void loadAccount();
    return () => {
      active = false;
    };
  }, [loadRoleData, navigate]);

  useEffect(() => {
    if (
      (userRole !== "CLIENT" && userRole !== "ADMIN") ||
      !hasPendingQuotes
    ) {
      return;
    }

    let active = true;
    let requestInFlight = false;
    const quotesPath =
      userRole === "ADMIN" ? "/quotes/manage" : "/quotes/mine";
    const timer = window.setInterval(() => {
      if (requestInFlight) return;
      requestInFlight = true;
      void apiRequest(quotesPath)
        .then((result) => {
          if (active) {
            const refreshedQuotes = parseList(
              result,
              isQuote,
              "las cotizaciones",
            );
            setQuotes(refreshedQuotes);
            if (
              userRole === "CLIENT" &&
              refreshedQuotes.every((quote) => quote.status !== "PENDING")
            ) {
              setMessage(
                "Tu cotización automática ya está lista. Revisa el importe y decide si la aceptas o rechazas.",
              );
            }
          }
        })
        .catch((error: unknown) => {
          if (active) {
            setMessage(
              error instanceof Error
                ? error.message
                : "No se pudo actualizar el estado de tus cotizaciones.",
            );
          }
        })
        .finally(() => {
          requestInFlight = false;
        });
    }, 5_000);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [hasPendingQuotes, userRole]);

  async function refreshData() {
    if (user) await loadRoleData(user.role);
  }

  async function handleLogout() {
    setIsLoggingOut(true);
    setMessage("");
    try {
      await apiRequest("/auth/logout", { method: "POST" });
      navigate("/login", { replace: true });
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "No se pudo cerrar la sesión.",
      );
      setIsLoggingOut(false);
    }
  }

  async function handleCreateVehicle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmitting(true);
    setMessage("");
    const form = event.currentTarget;
    const formData = new FormData(form);
    try {
      await apiRequest("/vehicles", {
        method: "POST",
        body: JSON.stringify({
          make: formData.get("make"),
          model: formData.get("model"),
          year: formData.get("year")
            ? Number(formData.get("year"))
            : undefined,
          licensePlate: formData.get("licensePlate") || undefined,
        }),
      });
      form.reset();
      await refreshData();
      setMessage("Vehículo registrado correctamente.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "No se guardó el vehículo.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleCreateQuote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmitting(true);
    setMessage("Enviando tu solicitud de cotización...");
    const form = event.currentTarget;
    const formData = new FormData(form);
    try {
      const result = await apiRequest("/quotes", {
        method: "POST",
        body: JSON.stringify({
          vehicleId: formData.get("vehicleId"),
          serviceIds: selectedServices,
          description: formData.get("description"),
          turnstileToken: quoteTurnstileToken,
        }),
      });
      if (!isQuote(result)) {
        throw new Error("El servidor devolvió una cotización inválida.");
      }
      setQuotes((current) => [
        result,
        ...current.filter((quote) => quote.id !== result.id),
      ]);
      form.reset();
      setSelectedServices([]);
      setMessage(
        "Solicitud enviada. Al cumplirse 30 segundos se generará automáticamente una cotización con la suma de los precios de referencia de los servicios elegidos; el estado puede tardar hasta 5 segundos adicionales en actualizarse. No se cobra por cotizar: el apartado del 20 % se paga solo si aceptas y reservas una cita con PayPal Sandbox.",
      );
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "No se envió la solicitud.",
      );
    } finally {
      setIsSubmitting(false);
      setQuoteTurnstileToken("");
      setQuoteChallengeResetKey((current) => current + 1);
    }
  }

  async function handleCreateService(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSubmitting(true);
    setMessage("");
    const form = event.currentTarget;
    const formData = new FormData(form);
    try {
      await apiRequest("/services/manage", {
        method: "POST",
        body: JSON.stringify({
          name: formData.get("name"),
          description: formData.get("description"),
          basePrice: Number(formData.get("basePrice")),
          durationMinutes: Number(formData.get("durationMinutes")),
        }),
      });
      form.reset();
      await refreshData();
      setMessage("Servicio agregado al catálogo.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "No se guardó el servicio.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleUpdateService(
    event: FormEvent<HTMLFormElement>,
    serviceId: string,
  ) {
    event.preventDefault();
    setIsSubmitting(true);
    setMessage("");
    const formData = new FormData(event.currentTarget);
    try {
      await apiRequest(`/services/manage/${serviceId}`, {
        method: "PATCH",
        body: JSON.stringify({
          name: formData.get("name"),
          description: formData.get("description"),
          basePrice: Number(formData.get("basePrice")),
          durationMinutes: Number(formData.get("durationMinutes")),
        }),
      });
      setEditingServiceId(null);
      await refreshData();
      setMessage("Servicio actualizado.");
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "No se pudo actualizar el servicio.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleOfferQuote(
    event: FormEvent<HTMLFormElement>,
    quoteId: string,
  ) {
    event.preventDefault();
    setIsSubmitting(true);
    setMessage("");
    const formData = new FormData(event.currentTarget);
    const validUntilValue = formData.get("validUntil");
    try {
      await apiRequest(`/quotes/${quoteId}/offer`, {
        method: "PATCH",
        body: JSON.stringify({
          quotedPrice: Number(formData.get("quotedPrice")),
          adminNotes: formData.get("adminNotes"),
          validUntil:
            typeof validUntilValue === "string" && validUntilValue
              ? new Date(validUntilValue).toISOString()
              : undefined,
        }),
      });
      await refreshData();
      setMessage("Cotización enviada al cliente.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "No se pudo cotizar.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleQuoteDecision(
    quoteId: string,
    decision: "ACCEPTED" | "DECLINED",
  ) {
    setIsSubmitting(true);
    setMessage("");
    try {
      await apiRequest(`/quotes/${quoteId}/decision`, {
        method: "PATCH",
        body: JSON.stringify({ decision }),
      });
      await refreshData();
      setMessage(
        decision === "ACCEPTED"
          ? "Cotización aceptada."
          : "Cotización rechazada.",
      );
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "No se pudo responder.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  async function toggleService(service: ServiceRecord) {
    setIsSubmitting(true);
    setMessage("");
    try {
      await apiRequest(`/services/manage/${service.id}`, {
        method: "PATCH",
        body: JSON.stringify({ active: !service.active }),
      });
      await refreshData();
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "No se pudo actualizar el servicio.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="dashboard-page">
      <header className="dashboard-header">
        <Link to="/" className="login-brand">
          <span className="brand-icon">A</span>
          <span>AUTOSERV<span className="brand-x">.</span></span>
        </Link>
        {user && (
          <div className="dashboard-user">
            <span>{user.email} · {roleLabels[user.role]}</span>
            <button
              type="button"
              className="dashboard-logout"
              onClick={handleLogout}
              disabled={isLoggingOut}
            >
              {isLoggingOut ? "CERRANDO..." : "CERRAR SESIÓN"}
            </button>
          </div>
        )}
      </header>

      <section className="dashboard-shell">
        {isLoading ? (
          <p className="dashboard-notice">Cargando tu área de AutoServ...</p>
        ) : user ? (
          <>
            <div className="dashboard-heading">
              <span className="eyebrow">
                <span className="blue-line"></span>
                {roleLabels[user.role].toUpperCase()}
              </span>
              <h1>{user.role === "ADMIN" ? "PANEL DE ADMINISTRACIÓN" : "MI CUENTA"}</h1>
              <p>
                {user.role === "ADMIN"
                  ? "Administra el catálogo y responde las solicitudes de los clientes."
                  : user.role === "CLIENT"
                    ? "Registra tus vehículos, solicita cotizaciones y consulta sus respuestas."
                    : "El seguimiento de órdenes para mecánicos estará disponible próximamente."}
              </p>
            </div>

            {user.role === "CLIENT" && (
              <>
                <section className="dashboard-panel">
                  <h2>MIS VEHÍCULOS</h2>
                  {vehicles.length > 0 ? (
                    <div className="dashboard-list">
                      {vehicles.map((vehicle) => (
                        <article className="dashboard-item" key={vehicle.id}>
                          <strong>{vehicle.year ? `${vehicle.year} ` : ""}{vehicle.make} {vehicle.model}</strong>
                          <span>{vehicle.licensePlate || "Sin placa registrada"}</span>
                        </article>
                      ))}
                    </div>
                  ) : (
                    <p className="dashboard-muted">Aún no has registrado vehículos.</p>
                  )}
                  <form className="dashboard-form dashboard-form-grid" onSubmit={handleCreateVehicle}>
                    <label>Marca<input name="make" maxLength={80} required placeholder="Toyota" /></label>
                    <label>Modelo<input name="model" maxLength={80} required placeholder="Corolla" /></label>
                    <label>Año<input name="year" type="number" min="1900" max={new Date().getFullYear() + 1} /></label>
                    <label>Placa<input name="licensePlate" maxLength={32} placeholder="Opcional" /></label>
                    <button className="dashboard-button" disabled={isSubmitting}>AGREGAR VEHÍCULO</button>
                  </form>
                </section>

                <section className="dashboard-panel">
                  <h2>CATÁLOGO Y SOLICITUD DE COTIZACIÓN</h2>
                  <p className="dashboard-pricing-note">
                    Los precios mostrados son iniciales de referencia en MXN.
                    El importe final se confirma después de revisar el vehículo;
                    las refacciones pueden tener costo adicional.
                  </p>
                  {services.length === 0 ? (
                    <p className="dashboard-muted">Todavía no hay servicios publicados. Vuelve más tarde.</p>
                  ) : (
                    <form className="dashboard-form" onSubmit={handleCreateQuote}>
                      {vehicles.length === 0 ? (
                        <p className="dashboard-muted">Primero registra un vehículo para solicitar un servicio.</p>
                      ) : (
                        <>
                          <label>Vehículo
                            <select name="vehicleId" required defaultValue="">
                              <option value="" disabled>Selecciona tu vehículo</option>
                              {vehicles.map((vehicle) => (
                                <option key={vehicle.id} value={vehicle.id}>
                                  {vehicle.make} {vehicle.model}{vehicle.year ? ` ${vehicle.year}` : ""}
                                </option>
                              ))}
                            </select>
                          </label>
                          <div className="dashboard-service-grid">
                            {services.map((service) => (
                              <label className="dashboard-service-option" key={service.id}>
                                <input
                                  type="checkbox"
                                  checked={selectedServices.includes(service.id)}
                                  onChange={(event) => {
                                    setSelectedServices((current) =>
                                      event.target.checked
                                        ? [...current, service.id]
                                        : current.filter((id) => id !== service.id),
                                    );
                                  }}
                                />
                                <span>
                                  <strong>{service.name}</strong>
                                  <small>{service.description}</small>
                                  <small>Desde {formatPrice(service.basePrice)} · {service.durationMinutes} min estimados</small>
                                </span>
                              </label>
                            ))}
                          </div>
                          <label>Describe lo que necesita tu vehículo
                            <textarea name="description" rows={3} maxLength={5000} required />
                          </label>
                          <TurnstileField
                            onTokenChange={setQuoteTurnstileToken}
                            resetKey={quoteChallengeResetKey}
                          />
                          <button
                            className="dashboard-button"
                            disabled={
                              isSubmitting ||
                              vehicles.length === 0 ||
                              selectedServices.length === 0 ||
                              (import.meta.env.PROD &&
                                (!isTurnstileConfigured() ||
                                  !quoteTurnstileToken))
                            }
                          >
                            {isSubmitting
                              ? "ENVIANDO SOLICITUD..."
                              : "SOLICITAR COTIZACIÓN"}
                          </button>
                        </>
                      )}
                    </form>
                  )}
                </section>

                <section className="dashboard-panel">
                  <h2>MIS COTIZACIONES</h2>
                  <QuoteList
                    quotes={quotes}
                    isSubmitting={isSubmitting}
                    onDecision={handleQuoteDecision}
                  />
                </section>
                <AppointmentBookingPanel quotes={quotes} />
              </>
            )}

            {user.role === "ADMIN" && (
              <>
                <section className="dashboard-panel">
                  <h2>CATÁLOGO DE SERVICIOS</h2>
                  <p className="dashboard-pricing-note">
                    Las tarifas son precios iniciales en MXN. Ajusta cada
                    servicio según los costos y condiciones reales del taller.
                  </p>
                  <form className="dashboard-form dashboard-form-grid" onSubmit={handleCreateService}>
                    <label>Nombre<input name="name" maxLength={120} required /></label>
                    <label>Precio inicial (MXN)<input name="basePrice" type="number" min="0.01" step="0.01" required /></label>
                    <label>Duración (minutos)<input name="durationMinutes" type="number" min="15" max="1440" step="1" defaultValue="60" required /></label>
                    <label className="dashboard-wide">Descripción<textarea name="description" rows={2} maxLength={5000} required /></label>
                    <button className="dashboard-button" disabled={isSubmitting}>AGREGAR SERVICIO</button>
                  </form>
                  <div className="dashboard-list">
                    {services.map((service) => (
                      <article className="dashboard-item dashboard-service-item" key={service.id}>
                        <div className="dashboard-service-summary">
                          <strong>{service.name}</strong>
                          <span>Desde {formatPrice(service.basePrice)} · {service.durationMinutes} min · {service.active ? "Publicado" : "Oculto"}</span>
                        </div>
                        <div className="dashboard-service-actions">
                          <button
                            type="button"
                            className="dashboard-secondary-button"
                            onClick={() =>
                              setEditingServiceId((current) =>
                                current === service.id ? null : service.id,
                              )
                            }
                            disabled={isSubmitting}
                          >
                            {editingServiceId === service.id ? "CANCELAR" : "EDITAR"}
                          </button>
                          <button
                            type="button"
                            className="dashboard-secondary-button"
                            onClick={() => void toggleService(service)}
                            disabled={isSubmitting}
                          >
                            {service.active ? "OCULTAR" : "PUBLICAR"}
                          </button>
                        </div>
                        {editingServiceId === service.id && (
                          <form
                            className="dashboard-form dashboard-form-grid dashboard-service-editor"
                            onSubmit={(event) =>
                              void handleUpdateService(event, service.id)
                            }
                          >
                            <label>Nombre<input name="name" defaultValue={service.name} maxLength={120} required /></label>
                            <label>Precio inicial (MXN)<input name="basePrice" type="number" min="0.01" step="0.01" defaultValue={service.basePrice} required /></label>
                            <label>Duración (minutos)<input name="durationMinutes" type="number" min="15" max="1440" step="1" defaultValue={service.durationMinutes} required /></label>
                            <label className="dashboard-wide">Descripción<textarea name="description" rows={2} defaultValue={service.description} maxLength={5000} required /></label>
                            <button className="dashboard-button dashboard-wide" disabled={isSubmitting}>GUARDAR CAMBIOS</button>
                          </form>
                        )}
                      </article>
                    ))}
                  </div>
                </section>
                <section className="dashboard-panel">
                  <h2>SOLICITUDES DE COTIZACIÓN</h2>
                  <QuoteList
                    quotes={quotes}
                    admin
                    isSubmitting={isSubmitting}
                    onOffer={handleOfferQuote}
                  />
                </section>
              </>
            )}

            {user.role === "MECHANIC" && (
              <section className="dashboard-panel">
                <p className="dashboard-muted">Tu cuenta está activa como mecánico. El panel de órdenes se habilitará en la siguiente etapa.</p>
              </section>
            )}
          </>
        ) : (
          <p className="dashboard-notice">No se pudo cargar tu cuenta.</p>
        )}
        {message && <p className="dashboard-message" role="status">{message}</p>}
        <Link to="/" className="login-back">← Volver a la página principal</Link>
      </section>
    </main>
  );
}

function QuoteList({
  quotes,
  admin = false,
  isSubmitting,
  onOffer,
  onDecision,
}: {
  quotes: QuoteRecord[];
  admin?: boolean;
  isSubmitting: boolean;
  onOffer?: (event: FormEvent<HTMLFormElement>, quoteId: string) => void;
  onDecision?: (quoteId: string, decision: "ACCEPTED" | "DECLINED") => void;
}) {
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    const updateTime = () => setNow(Date.now());
    updateTime();
    const timer = window.setInterval(updateTime, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  if (quotes.length === 0) {
    return <p className="dashboard-muted">No hay solicitudes por mostrar.</p>;
  }

  return (
    <div className="dashboard-list">
      {quotes.map((quote) => {
        const isExpired =
          quote.status === "QUOTED" &&
          quote.validUntil !== null &&
          now !== null &&
          new Date(quote.validUntil).getTime() < now;
        const suggestedPrice = quote.services.reduce(
          (total, item) => total + Number(item.basePriceAtRequest),
          0,
        );

        return (
          <article className="dashboard-quote" key={quote.id}>
            <div className="dashboard-quote-heading">
              <div>
                <strong>
                  {quote.vehicle.make} {quote.vehicle.model}
                  {quote.vehicle.year ? ` ${quote.vehicle.year}` : ""}
                </strong>
                {admin && quote.client && <span>{quote.client.email}</span>}
              </div>
              <span
                className={`quote-status quote-status-${isExpired ? "expired" : quote.status.toLowerCase()}`}
              >
                {isExpired ? "Vencida" : quoteStatusLabels[quote.status]}
              </span>
            </div>
            <p>{quote.description}</p>
            <ul>
              {quote.services.map(
                ({ service, basePriceAtRequest, durationMinutesAtRequest }) => (
                <li key={service.id}>
                  {service.name} · Desde {formatPrice(basePriceAtRequest)} ·{" "}
                  {durationMinutesAtRequest} min estimados
                </li>
                ),
              )}
            </ul>
            {quote.quotedPrice !== null && (
              <p className="dashboard-quoted-price">
                Cotización: <strong>{formatPrice(quote.quotedPrice)}</strong>
              </p>
            )}
            {quote.validUntil && (
              <p className="dashboard-muted">
                Vigencia: {formatDateTime(quote.validUntil)}
              </p>
            )}
            {isExpired && (
              <p className="dashboard-muted">
                Esta cotización venció. Solicita una nueva si aún te interesa.
              </p>
            )}
            {quote.adminNotes && (
              <p className="dashboard-muted">Nota: {quote.adminNotes}</p>
            )}
            {admin && quote.status === "PENDING" && onOffer && (
              <form
                className="dashboard-form dashboard-offer-form"
                onSubmit={(event) => onOffer(event, quote.id)}
              >
                <label>
                  Importe final cotizado (MXN)
                  <input
                    name="quotedPrice"
                    type="number"
                    min="0.01"
                    step="0.01"
                    defaultValue={suggestedPrice.toFixed(2)}
                    required
                  />
                </label>
                <small className="dashboard-muted">
                  La sugerencia suma los precios iniciales del catálogo; revísala
                  antes de enviar el importe final.
                </small>
                <label>
                  Válida hasta (opcional)
                  <input name="validUntil" type="datetime-local" />
                </label>
                <label>
                  Nota para el cliente
                  <textarea name="adminNotes" rows={2} maxLength={5000} />
                </label>
                <button className="dashboard-button" disabled={isSubmitting}>
                  ENVIAR COTIZACIÓN
                </button>
              </form>
            )}
            {!admin && quote.status === "QUOTED" && onDecision && (
              <div className="dashboard-actions">
                <button
                  type="button"
                  className="dashboard-button"
                  disabled={isSubmitting || isExpired}
                  onClick={() => onDecision(quote.id, "ACCEPTED")}
                >
                  ACEPTAR
                </button>
                <button
                  type="button"
                  className="dashboard-secondary-button"
                  disabled={isSubmitting || isExpired}
                  onClick={() => onDecision(quote.id, "DECLINED")}
                >
                  RECHAZAR
                </button>
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}

export default Account;
