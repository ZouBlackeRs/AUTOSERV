import { useEffect, useRef, useState } from "react";
import { turnstileSiteKey } from "./turnstile-config";

interface TurnstileOptions {
  sitekey: string;
  callback: (token: string) => void;
  "expired-callback": () => void;
  "error-callback": () => void;
}

interface TurnstileApi {
  render: (container: HTMLElement, options: TurnstileOptions) => string;
  remove: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let scriptPromise: Promise<void> | null = null;

function loadTurnstile(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  if (scriptPromise) return scriptPromise;

  scriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src =
      "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error("No se pudo cargar la verificación antiabuso."));
    };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

export function TurnstileField({
  onTokenChange,
  resetKey = 0,
}: {
  onTokenChange: (token: string) => void;
  resetKey?: number;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);
  const callbackRef = useRef(onTokenChange);
  const [loadError, setLoadError] = useState("");
  const siteKey = turnstileSiteKey();

  useEffect(() => {
    callbackRef.current = onTokenChange;
  }, [onTokenChange]);

  useEffect(() => {
    if (!siteKey) {
      callbackRef.current("");
      return;
    }

    let active = true;
    void loadTurnstile()
      .then(() => {
        if (!active || !containerRef.current) return;
        if (!window.turnstile) {
          throw new Error("Cloudflare no inicializó la verificación.");
        }
        setLoadError("");
        widgetIdRef.current = window.turnstile.render(containerRef.current, {
          sitekey: siteKey,
          callback: (token) => callbackRef.current(token),
          "expired-callback": () => callbackRef.current(""),
          "error-callback": () => {
            callbackRef.current("");
            setLoadError("La verificación expiró o falló. Inténtalo otra vez.");
          },
        });
      })
      .catch((error: unknown) => {
        if (!active) return;
        callbackRef.current("");
        setLoadError(
          error instanceof Error
            ? error.message
            : "No se pudo cargar la verificación antiabuso.",
        );
      });

    return () => {
      active = false;
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }
    };
  }, [resetKey, siteKey]);

  if (!siteKey) {
    return import.meta.env.PROD ? (
      <p className="security-notice" role="alert">
        Falta configurar la verificación antiabuso de Cloudflare.
      </p>
    ) : null;
  }

  return (
    <>
      <div className="turnstile-widget" ref={containerRef} />
      {loadError && (
        <p className="security-notice" role="alert">{loadError}</p>
      )}
    </>
  );
}
