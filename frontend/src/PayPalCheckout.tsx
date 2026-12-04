import { useEffect, useRef, useState } from "react";

interface PayPalButtons {
  render: (container: HTMLElement) => Promise<void>;
  close: () => Promise<void>;
}

interface PayPalSdk {
  Buttons: (options: {
    createOrder: () => Promise<string>;
    onApprove: () => Promise<void>;
    onError: (error: unknown) => void;
    style: { layout: "vertical"; shape: "rect"; label: "paypal" };
  }) => PayPalButtons;
}

declare global {
  interface Window {
    paypal?: PayPalSdk;
  }
}

let loadedClientId = "";
let scriptPromise: Promise<void> | null = null;

function loadPayPal(clientId: string): Promise<void> {
  if (window.paypal && loadedClientId === clientId) return Promise.resolve();
  if (scriptPromise && loadedClientId === clientId) return scriptPromise;

  loadedClientId = clientId;
  scriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    const query = new URLSearchParams({
      "client-id": clientId,
      currency: "MXN",
      intent: "capture",
      components: "buttons",
    });
    script.src = `https://www.sandbox.paypal.com/sdk/js?${query}`;
    script.async = true;
    script.dataset.autoservPaypal = "true";
    script.onload = () => resolve();
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error("No se pudo cargar PayPal Sandbox."));
    };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

export function PayPalCheckout({
  clientId,
  orderId,
  onCapture,
  onError,
}: {
  clientId: string | null;
  orderId: string;
  onCapture: () => Promise<void>;
  onError: (message: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const captureRef = useRef(onCapture);
  const errorRef = useRef(onError);
  const [isLoaded, setIsLoaded] = useState(false);
  const isLoading = clientId !== null && !isLoaded;

  useEffect(() => {
    captureRef.current = onCapture;
  }, [onCapture]);

  useEffect(() => {
    errorRef.current = onError;
  }, [onError]);

  useEffect(() => {
    if (!clientId) {
      errorRef.current(
        "PayPal Sandbox no está configurado. No se realizó ningún cobro.",
      );
      return;
    }

    let active = true;
    let buttons: PayPalButtons | null = null;
    void loadPayPal(clientId)
      .then(async () => {
        if (!active || !containerRef.current) return;
        if (!window.paypal) {
          throw new Error("PayPal no inicializó su botón de pago.");
        }
        buttons = window.paypal.Buttons({
          createOrder: () => Promise.resolve(orderId),
          onApprove: async () => {
            try {
              await captureRef.current();
            } catch (error) {
              errorRef.current(
                error instanceof Error
                  ? error.message
                  : "No se pudo confirmar el apartado.",
              );
            }
          },
          onError: () => {
            errorRef.current(
              "PayPal Sandbox no pudo completar el apartado. Puedes intentar nuevamente mientras el horario siga retenido.",
            );
          },
          style: { layout: "vertical", shape: "rect", label: "paypal" },
        });
        await buttons.render(containerRef.current);
        if (active) setIsLoaded(true);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setIsLoaded(true);
        errorRef.current(
          error instanceof Error
            ? error.message
            : "No se pudo inicializar PayPal Sandbox.",
        );
      });

    return () => {
      active = false;
      if (buttons) {
        void buttons.close().catch((error: unknown) => {
          console.error("No se pudo cerrar el botón de PayPal.", error);
        });
      }
    };
  }, [clientId, orderId]);

  return (
    <div className="paypal-checkout">
      {isLoading && <p className="dashboard-muted">Cargando PayPal Sandbox…</p>}
      <div ref={containerRef} />
    </div>
  );
}
