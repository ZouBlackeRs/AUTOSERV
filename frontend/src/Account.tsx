import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ApiError, apiRequest } from "./api";
import "./Login.css";

type UserRole = "CLIENT" | "MECHANIC" | "ADMIN";

interface AccountUser {
  id: string;
  email: string;
  role: UserRole;
}

const roleLabels: Record<UserRole, string> = {
  CLIENT: "Cliente",
  MECHANIC: "Mecánico",
  ADMIN: "Administrador",
};

function isAccountUser(value: unknown): value is AccountUser {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const record = value as Record<string, unknown>;
  const roles: readonly unknown[] = ["CLIENT", "MECHANIC", "ADMIN"];
  return (
    typeof record.id === "string" &&
    typeof record.email === "string" &&
    typeof record.role === "string" &&
    roles.includes(record.role)
  );
}

function Account() {
  const [user, setUser] = useState<AccountUser | null>(null);
  const [message, setMessage] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;

    async function loadAccount() {
      try {
        const result = await apiRequest("/auth/me");
        if (!isAccountUser(result)) {
          throw new Error("El servidor devolvió datos de cuenta inválidos.");
        }
        if (active) {
          setUser(result);
        }
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          navigate("/login", { replace: true });
        } else if (active) {
          setMessage(
            error instanceof Error
              ? error.message
              : "No se pudo cargar la cuenta.",
          );
        }
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    }

    void loadAccount();
    return () => {
      active = false;
    };
  }, [navigate]);

  async function handleLogout() {
    setIsLoggingOut(true);
    setMessage("");
    try {
      await apiRequest("/auth/logout", { method: "POST" });
      navigate("/login", { replace: true });
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "No se pudo cerrar la sesión.",
      );
      setIsLoggingOut(false);
    }
  }

  return (
    <main className="login-page">
      <section className="login-card" aria-labelledby="account-title">
        <Link to="/" className="login-brand">
          <span className="brand-icon">A</span>
          <span>AUTOSERV<span className="brand-x">.</span></span>
        </Link>
        <span className="eyebrow">
          <span className="blue-line"></span>
          ÁREA PERSONAL
        </span>
        <h1 id="account-title">MI CUENTA</h1>

        {isLoading ? (
          <p className="login-description">Cargando tu cuenta...</p>
        ) : user ? (
          <div className="account-details">
            <p className="login-description">
              Sesión iniciada como <strong>{user.email}</strong>
            </p>
            <p className="account-role">Rol: {roleLabels[user.role]}</p>
            <button
              type="button"
              className="login-submit"
              onClick={handleLogout}
              disabled={isLoggingOut}
            >
              {isLoggingOut ? "CERRANDO..." : "CERRAR SESIÓN"}
            </button>
          </div>
        ) : null}

        <p className="login-message" role="status">{message}</p>
        <Link to="/" className="login-back">
          ← Volver a la página principal
        </Link>
      </section>
    </main>
  );
}

export default Account;
