import { useCallback, useEffect, useState, type FormEvent } from "react";
import { apiRequest } from "./api";
import { formatPrice } from "./format";
import { PayPalCheckout } from "./PayPalCheckout";
import { TurnstileField } from "./TurnstileField";
import { isTurnstileConfigured } from "./turnstile-config";

type AppointmentStatus =
  | "REQUESTED"
  | "PENDING_PAYMENT"
  | "CONFIRMED"
  | "CANCELLED"
  | "COMPLETED";

const appointmentStatusLabels: Record<AppointmentStatus, string> = {
  REQUESTED: "Solicitada",
  PENDING_PAYMENT: "Pendiente de pago",
  CONFIRMED: "Confirmada",
  CANCELLED: "Cancelada",
  COMPLETED: "Completada",
};

interface Vehicle {
  id: string;
  make: string;
  model: string;
  year: number | null;
  licensePlate: string | null;
}

interface BookableQuote {
  id: string;
  status: string;
  quotedPrice: string | number | null;
  vehicle: Vehicle;
}

interface AppointmentPayment {
  amount: string | number;
  currency: string;
  status: string;
  capturedAt: string | null;
  refundedAt: string | null;
}

interface AppointmentRecord {
  id: string;
  quoteRequestId: string | null;
  mechanicId: string | null;
  startsAt: string;
  endsAt: string;
  holdExpiresAt: string | null;
  status: AppointmentStatus;
  vehicle: Vehicle;
  payments: AppointmentPayment[];
  workOrder: { status: string; startedAt: string | null } | null;
}

interface Availability {
  date: string | null;
  durationMinutes: number;
  slots: {
    startsAt: string;
    endsAt: string;
    label: string;
    sandboxUnassigned: boolean;
  }[];
}

interface BookingCheckout {
  appointmentId: string;
  paypalOrderId: string;
  clientId: string | null;
  amount: string;
  currency: string;
  holdExpiresAt: string;
  startsAt: string;
  sandboxUnassigned: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isVehicle(value: unknown): value is Vehicle {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.make === "string" &&
    typeof value.model === "string" &&
    (typeof value.year === "number" || value.year === null) &&
    (typeof value.licensePlate === "string" || value.licensePlate === null)
  );
}

function isAppointment(value: unknown): value is AppointmentRecord {
  if (!isRecord(value) || !isVehicle(value.vehicle)) return false;
  return (
    typeof value.id === "string" &&
    (typeof value.quoteRequestId === "string" ||
      value.quoteRequestId === null) &&
    (typeof value.mechanicId === "string" || value.mechanicId === null) &&
    typeof value.startsAt === "string" &&
    typeof value.endsAt === "string" &&
    (typeof value.holdExpiresAt === "string" ||
      value.holdExpiresAt === null) &&
    ["REQUESTED", "PENDING_PAYMENT", "CONFIRMED", "CANCELLED", "COMPLETED"].includes(
      String(value.status),
    ) &&
    Array.isArray(value.payments) &&
    value.payments.every(
      (payment) =>
        isRecord(payment) &&
        (typeof payment.amount === "string" ||
          typeof payment.amount === "number") &&
        typeof payment.currency === "string" &&
        typeof payment.status === "string" &&
        (typeof payment.capturedAt === "string" ||
          payment.capturedAt === null) &&
        (typeof payment.refundedAt === "string" ||
          payment.refundedAt === null),
    ) &&
    (value.workOrder === null ||
      (isRecord(value.workOrder) &&
        typeof value.workOrder.status === "string" &&
        (typeof value.workOrder.startedAt === "string" ||
          value.workOrder.startedAt === null)))
  );
}

function isAvailability(value: unknown): value is Availability {
  return (
    isRecord(value) &&
    (typeof value.date === "string" || value.date === null) &&
    typeof value.durationMinutes === "number" &&
    Array.isArray(value.slots) &&
    value.slots.every(
      (slot) =>
        isRecord(slot) &&
        typeof slot.startsAt === "string" &&
        typeof slot.endsAt === "string" &&
        typeof slot.label === "string" &&
        typeof slot.sandboxUnassigned === "boolean",
    )
  );
}

function isBookingCheckout(value: unknown): value is BookingCheckout {
  return (
    isRecord(value) &&
    typeof value.appointmentId === "string" &&
    typeof value.paypalOrderId === "string" &&
    (typeof value.clientId === "string" || value.clientId === null) &&
    typeof value.amount === "string" &&
    value.currency === "MXN" &&
    typeof value.holdExpiresAt === "string" &&
    typeof value.startsAt === "string" &&
    typeof value.sandboxUnassigned === "boolean"
  );
}

function formatAppointmentDate(value: string): string {
  return new Intl.DateTimeFormat("es-MX", {
    timeZone: "America/Mexico_City",
    dateStyle: "full",
    timeStyle: "short",
  }).format(new Date(value));
}

function formatAvailabilityDate(value: string): string {
  return new Intl.DateTimeFormat("es-MX", {
    timeZone: "UTC",
    dateStyle: "full",
  }).format(new Date(`${value}T12:00:00Z`));
}

function latestPayment(appointment: AppointmentRecord) {
  return appointment.payments[0];
}

function retryingRefundFor(appointment: AppointmentRecord): boolean {
  return (
    appointment.status === "CANCELLED" &&
    latestPayment(appointment)?.status === "REFUNDING"
  );
}

export function AppointmentBookingPanel({
  quotes,
}: {
  quotes: BookableQuote[];
}) {
  const [appointments, setAppointments] = useState<AppointmentRecord[]>([]);
  const [isLoadingAppointments, setIsLoadingAppointments] = useState(true);
  const [selectedQuoteId, setSelectedQuoteId] = useState("");
  const [availability, setAvailability] = useState<Availability | null>(null);
  const [isSearchingAvailability, setIsSearchingAvailability] = useState(false);
  const [selectedStart, setSelectedStart] = useState("");
  const [checkout, setCheckout] = useState<BookingCheckout | null>(null);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [challengeResetKey, setChallengeResetKey] = useState(0);
  const [message, setMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [now, setNow] = useState(0);

  const loadAppointments = useCallback(async () => {
    try {
      const result = await apiRequest("/appointments/mine");
      if (!Array.isArray(result) || !result.every(isAppointment)) {
        throw new Error("El servidor devolvió datos de citas inválidos.");
      }
      setAppointments(result);
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "No se pudieron cargar las citas.",
      );
    } finally {
      setIsLoadingAppointments(false);
    }
  }, []);

  useEffect(() => {
    void loadAppointments();
  }, [loadAppointments]);

  useEffect(() => {
    let cancelled = false;
    if (!selectedQuoteId) {
      return () => {
        cancelled = true;
      };
    }

    const query = new URLSearchParams({ quoteRequestId: selectedQuoteId });
    void apiRequest(`/appointments/availability?${query.toString()}`)
      .then((result) => {
        if (cancelled) return;
        if (!isAvailability(result)) {
          throw new Error("El servidor devolvió horarios inválidos.");
        }
        setAvailability(result);
        setSelectedStart(result.slots[0]?.startsAt ?? "");
        if (result.slots.length === 0) {
          setMessage(
            "No hay horarios disponibles en los próximos 90 días. Inténtalo más tarde o contacta al taller.",
          );
        } else if (result.slots[0]?.sandboxUnassigned) {
          setMessage(
            "Prueba PayPal Sandbox: el primer horario se reservará sin asignar un mecánico.",
          );
        }
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setMessage(
          error instanceof Error
            ? error.message
            : "No se pudo consultar la disponibilidad.",
        );
      })
      .finally(() => {
        if (!cancelled) setIsSearchingAvailability(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedQuoteId]);

  useEffect(() => {
    if (!checkout) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [checkout]);

  const blockedQuoteIds = new Set(
    appointments
      .filter(
        (appointment) =>
          appointment.status === "CONFIRMED" ||
          (appointment.status === "PENDING_PAYMENT" &&
            appointment.holdExpiresAt !== null &&
            new Date(appointment.holdExpiresAt).getTime() > now) ||
          latestPayment(appointment)?.status === "CAPTURED" ||
          latestPayment(appointment)?.status === "CAPTURING" ||
          latestPayment(appointment)?.status === "REFUNDING",
      )
      .map((appointment) => appointment.quoteRequestId),
  );
  const bookableQuotes = quotes.filter(
    (quote): quote is BookableQuote & { quotedPrice: string | number } =>
      quote.status === "ACCEPTED" &&
      quote.quotedPrice !== null &&
      !blockedQuoteIds.has(quote.id),
  );
  const holdExpired =
    checkout !== null &&
    new Date(checkout.holdExpiresAt).getTime() <= now;
  const selectedSlot = availability?.slots.find(
    (slot) => slot.startsAt === selectedStart,
  );

  async function handleCreateAppointment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedQuoteId || !selectedStart) {
      setMessage("Selecciona una cotización aceptada y un horario.");
      return;
    }
    setIsSubmitting(true);
    setMessage("");
    try {
      const result = await apiRequest("/appointments", {
        method: "POST",
        body: JSON.stringify({
          quoteRequestId: selectedQuoteId,
          startsAt: selectedStart,
          turnstileToken,
        }),
      });
      if (!isBookingCheckout(result)) {
        throw new Error("El servidor devolvió una reserva inválida.");
      }
      setCheckout(result);
      setNow(Date.now());
      setAvailability(null);
      setSelectedStart("");
      await loadAppointments();
      setMessage(
        "Horario retenido por 1 minuto. Completa el apartado en PayPal Sandbox para confirmar la cita.",
      );
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "No se pudo reservar el horario.",
      );
    } finally {
      setIsSubmitting(false);
      setTurnstileToken("");
      setChallengeResetKey((current) => current + 1);
    }
  }

  async function handleCapture() {
    if (!checkout) return;
    setIsSubmitting(true);
    setMessage("");
    try {
      await apiRequest(`/appointments/${checkout.appointmentId}/capture`, {
        method: "POST",
      });
      setCheckout(null);
      await loadAppointments();
      setMessage("Pago Sandbox confirmado y cita agendada.");
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "PayPal no pudo confirmar el apartado.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleCancel(appointment: AppointmentRecord) {
    const retryingRefund =
      appointment.status === "CANCELLED" &&
      latestPayment(appointment)?.status === "REFUNDING";
    if (
      !window.confirm(
        retryingRefund
          ? "¿Reintentar el reembolso pendiente del apartado?"
          : "¿Cancelar esta cita? El reembolso del apartado depende de la anticipación.",
      )
    ) {
      return;
    }
    setIsSubmitting(true);
    setMessage("");
    try {
      const result = await apiRequest(
        `/appointments/${appointment.id}/cancel`,
        { method: "POST" },
      );
      await loadAppointments();
      if (isRecord(result) && result.refundIssued === true) {
        setMessage("Cita cancelada. PayPal confirmó el reembolso del apartado.");
      } else if (isRecord(result) && result.refundPending === true) {
        setMessage("Cita cancelada. El reembolso sigue pendiente en PayPal.");
      } else {
        setMessage(
          "Cita cancelada. Si faltaban menos de 24 horas, el apartado no es reembolsable.",
        );
      }
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "No se pudo cancelar la cita.",
      );
      await loadAppointments();
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <section className="dashboard-panel">
      <h2>AGENDAR CITA Y PAGAR APARTADO</h2>
      <p className="dashboard-pricing-note">
        Horario local: lunes a viernes de 09:00 a 18:00; sábado de 09:00 a
        14:00; domingo cerrado. La duración suma los servicios cotizados más
        15 minutos. El sistema asigna un mecánico y vuelve a comprobar el
        horario al reservar.
      </p>

      <div className="dashboard-form dashboard-form-grid">
        <label>
          Cotización aceptada
          <select
            value={selectedQuoteId}
            onChange={(event) => {
              const quoteId = event.target.value;
              setSelectedQuoteId(quoteId);
              setAvailability(null);
              setSelectedStart("");
              setIsSearchingAvailability(quoteId !== "");
              setMessage("");
            }}
            required
          >
            <option value="" disabled>
              Selecciona una cotización
            </option>
            {bookableQuotes.map((quote) => (
              <option key={quote.id} value={quote.id}>
                {quote.vehicle.make} {quote.vehicle.model} ·{" "}
                {formatPrice(quote.quotedPrice)}
              </option>
            ))}
          </select>
        </label>
      </div>

      {bookableQuotes.length === 0 && !isLoadingAppointments && (
        <p className="dashboard-muted">
          Para agendar, primero necesitas una cotización aceptada sin una cita
          activa.
        </p>
      )}
      {isLoadingAppointments && (
        <p className="dashboard-muted">Cargando tus citas...</p>
      )}
      {isSearchingAvailability && (
        <p className="dashboard-muted">
          Buscando automáticamente la primera fecha disponible...
        </p>
      )}
      {availability && availability.slots.length > 0 && (
        <>
          <p className="dashboard-muted">
            Primera fecha disponible:{" "}
            {availability.date
              ? formatAvailabilityDate(availability.date)
              : "No disponible"}
            . La primera hora ya está seleccionada; puedes cambiarla antes de
            continuar.
          </p>
          <form
            className="dashboard-form dashboard-booking-form"
            onSubmit={handleCreateAppointment}
          >
            <label>
              Horario disponible · {availability.durationMinutes} minutos
              <select
                value={selectedStart}
                onChange={(event) => setSelectedStart(event.target.value)}
                required
              >
                <option value="" disabled>
                  Elige una hora
                </option>
                {availability.slots.map((slot) => (
                  <option key={slot.startsAt} value={slot.startsAt}>
                    {slot.sandboxUnassigned
                      ? `${slot.label} · PRUEBA SIN MECÁNICO`
                      : slot.label}
                  </option>
                ))}
              </select>
            </label>
            <TurnstileField
              onTokenChange={setTurnstileToken}
              resetKey={challengeResetKey}
            />
            <button
              className="dashboard-button"
              disabled={
                isSubmitting ||
                (import.meta.env.PROD &&
                  (!isTurnstileConfigured() || !turnstileToken))
              }
            >
              {selectedSlot?.sandboxUnassigned
                ? "CREAR CITA DE PRUEBA Y ABRIR PAYPAL"
                : "RETENER HORARIO Y CREAR APARTADO"}
            </button>
          </form>
        </>
      )}

      {checkout && (
        <article className="dashboard-item dashboard-checkout">
          <strong>Completa el apartado de {formatPrice(checkout.amount)}</strong>
          <span>
            Cita: {formatAppointmentDate(checkout.startsAt)} · MXN · PayPal
            Sandbox
          </span>
          {checkout.sandboxUnassigned && (
            <p className="dashboard-muted">
              Prueba de pago Sandbox sin mecánico asignado; no representa una
              cita lista para servicio.
            </p>
          )}
          {holdExpired ? (
            <p className="dashboard-muted">
              El minuto de retención terminó. Consulta otra vez los horarios
              para volver a intentar.
            </p>
          ) : (
            <PayPalCheckout
              clientId={checkout.clientId}
              orderId={checkout.paypalOrderId}
              onCapture={handleCapture}
              onError={setMessage}
            />
          )}
        </article>
      )}

      {appointments.length > 0 && (
        <div className="dashboard-list">
          {appointments.map((appointment) => {
            const payment = latestPayment(appointment);
            return (
              <article className="dashboard-item dashboard-appointment" key={appointment.id}>
                <div>
                  <strong>
                    {appointment.vehicle.make} {appointment.vehicle.model}
                  </strong>
                  <span>{formatAppointmentDate(appointment.startsAt)}</span>
                  <span>
                    Estado: {appointmentStatusLabels[appointment.status]}
                  </span>
                  {appointment.mechanicId === null && (
                    <span>Prueba Sandbox · Sin mecánico asignado</span>
                  )}
                  {payment && (
                    <span>
                      Apartado {formatPrice(payment.amount)} · {payment.status}
                    </span>
                  )}
                  {appointment.status === "PENDING_PAYMENT" &&
                    appointment.holdExpiresAt && (
                      <span>
                        Retención hasta {formatAppointmentDate(appointment.holdExpiresAt)}
                      </span>
                    )}
                </div>
                {(appointment.status === "CONFIRMED" ||
                  appointment.status === "PENDING_PAYMENT") &&
                  !appointment.workOrder?.startedAt &&
                  latestPayment(appointment)?.status !== "CAPTURING" &&
                  appointment.workOrder?.status !== "IN_PROGRESS" && (
                    <button
                      type="button"
                      className="dashboard-secondary-button"
                      disabled={isSubmitting}
                      onClick={() => void handleCancel(appointment)}
                    >
                      CANCELAR CITA
                    </button>
                  )}
                {retryingRefundFor(appointment) && (
                  <button
                    type="button"
                    className="dashboard-secondary-button"
                    disabled={isSubmitting}
                    onClick={() => void handleCancel(appointment)}
                  >
                    REINTENTAR REEMBOLSO
                  </button>
                )}
              </article>
            );
          })}
        </div>
      )}
      {message && <p className="dashboard-message" role="status">{message}</p>}
    </section>
  );
}
