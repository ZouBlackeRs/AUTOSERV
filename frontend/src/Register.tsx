import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { apiRequest } from "./api";
import { TurnstileField } from "./TurnstileField";
import { isTurnstileConfigured } from "./turnstile-config";
import "./Login.css";

function Register() {
  const [message, setMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [challengeResetKey, setChallengeResetKey] = useState(0);
  const navigate = useNavigate();

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setIsSubmitting(true);

    const form = event.currentTarget;
    const formData = new FormData(form);
    const password = String(formData.get("password") ?? "");
    const passwordConfirmation = String(
      formData.get("passwordConfirmation") ?? "",
    );

    if (password !== passwordConfirmation) {
      setMessage("Las contraseñas no coinciden.");
      setIsSubmitting(false);
      setTurnstileToken("");
      setChallengeResetKey((current) => current + 1);
      return;
    }

    try {
      await apiRequest("/auth/register", {
        method: "POST",
        body: JSON.stringify({
          email: formData.get("email"),
          password,
          turnstileToken,
        }),
      });
      navigate("/account");
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "No se pudo crear la cuenta. Inténtalo de nuevo.",
      );
    } finally {
      setIsSubmitting(false);
      setTurnstileToken("");
      setChallengeResetKey((current) => current + 1);
    }
  }

  return (
    <main className="login-page">
      <section className="login-card" aria-labelledby="register-title">
        <Link to="/" className="login-brand">
          <span className="brand-icon">A</span>
          <span>AUTOSERV<span className="brand-x">.</span></span>
        </Link>

        <span className="eyebrow">
          <span className="blue-line"></span>
          NUEVA CUENTA DE CLIENTE
        </span>
        <h1 id="register-title">CREAR CUENTA</h1>
        <p className="login-description">
          Regístrate para comenzar a gestionar tus servicios.
        </p>

        <form className="login-form" onSubmit={handleSubmit}>
          <label htmlFor="register-email">Correo electrónico</label>
          <input
            id="register-email"
            name="email"
            type="email"
            autoComplete="email"
            maxLength={191}
            placeholder="nombre@correo.com"
            required
          />

          <label htmlFor="register-password">Contraseña</label>
          <input
            id="register-password"
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={8}
            maxLength={72}
            placeholder="Al menos 8 caracteres"
            required
          />

          <label htmlFor="password-confirmation">Confirmar contraseña</label>
          <input
            id="password-confirmation"
            name="passwordConfirmation"
            type="password"
            autoComplete="new-password"
            minLength={8}
            maxLength={72}
            placeholder="Repite tu contraseña"
            required
          />

          <TurnstileField
            onTokenChange={setTurnstileToken}
            resetKey={challengeResetKey}
          />
          <button
            type="submit"
            className="login-submit"
            disabled={
              isSubmitting ||
              (import.meta.env.PROD &&
                (!isTurnstileConfigured() || !turnstileToken))
            }
          >
            {isSubmitting ? "CREANDO CUENTA..." : "REGISTRARME"} <span>→</span>
          </button>
        </form>

        <p className="login-message" role="status">{message}</p>
        <p className="login-account-link">
          ¿Ya tienes cuenta? <Link to="/login">Iniciar sesión</Link>
        </p>
        <Link to="/" className="login-back">← Volver a la página principal</Link>
      </section>
    </main>
  );
}

export default Register;
