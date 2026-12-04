import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { apiRequest } from "./api";
import { TurnstileField } from "./TurnstileField";
import { isTurnstileConfigured } from "./turnstile-config";
import "./Login.css";

function Login() {
  const [message, setMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [challengeResetKey, setChallengeResetKey] = useState(0);
  const navigate = useNavigate();

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setIsSubmitting(true);

    const formData = new FormData(event.currentTarget);
    try {
      await apiRequest("/auth/login", {
        method: "POST",
        body: JSON.stringify({
          email: formData.get("email"),
          password: formData.get("password"),
          turnstileToken,
        }),
      });
      navigate("/account");
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "No se pudo iniciar sesión. Inténtalo de nuevo.",
      );
    } finally {
      setIsSubmitting(false);
      setTurnstileToken("");
      setChallengeResetKey((current) => current + 1);
    }
  }

  return (
    <main className="login-page">
      <section className="login-card" aria-labelledby="login-title">
        <Link to="/" className="login-brand">
          <span className="brand-icon">A</span>
          <span>AUTOSERV<span className="brand-x">.</span></span>
        </Link>

        <span className="eyebrow">
          <span className="blue-line"></span>
          ACCESO A TU CUENTA
        </span>
        <h1 id="login-title">INICIAR SESIÓN</h1>
        <p className="login-description">
          Ingresa tus datos para continuar a AutoServ.
        </p>

        <form className="login-form" onSubmit={handleSubmit}>
          <label htmlFor="email">Correo electrónico</label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="nombre@correo.com"
            required
          />

          <label htmlFor="password">Contraseña</label>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            minLength={8}
            maxLength={72}
            placeholder="Ingresa tu contraseña"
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
            {isSubmitting ? "VALIDANDO..." : "ACCEDER"} <span>→</span>
          </button>
        </form>

        <p className="login-message" role="status">{message}</p>
        <p className="login-account-link">
          ¿No tienes cuenta? <Link to="/register">Crear cuenta</Link>
        </p>
        <Link to="/" className="login-back">← Volver a la página principal</Link>
      </section>
    </main>
  );
}

export default Login;
