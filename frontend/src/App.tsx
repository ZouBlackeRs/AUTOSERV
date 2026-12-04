import { useEffect, useState } from "react";
import { Link, Route, Routes } from "react-router-dom";
import Account from "./Account";
import Login from "./Login";
import Register from "./Register";
import { apiRequest } from "./api";
import { formatPrice } from "./format";

interface CatalogService {
  id: string;
  name: string;
  description: string;
  basePrice: string | number;
  durationMinutes: number;
  active: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isCatalogService(value: unknown): value is CatalogService {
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

function parseCatalog(value: unknown): CatalogService[] {
  if (!Array.isArray(value) || !value.every(isCatalogService)) {
    throw new Error("El servidor devolvió datos inválidos para el catálogo.");
  }
  return value;
}

function HomePage() {
  const [services, setServices] = useState<CatalogService[]>([]);
  const [catalogError, setCatalogError] = useState("");
  const [isLoadingCatalog, setIsLoadingCatalog] = useState(true);

  useEffect(() => {
    let active = true;

    async function loadCatalog() {
      try {
        const result = parseCatalog(await apiRequest("/services"));
        if (active) setServices(result);
      } catch (error) {
        if (active) {
          setCatalogError(
            error instanceof Error
              ? error.message
              : "No se pudo cargar el catálogo de servicios.",
          );
        }
      } finally {
        if (active) setIsLoadingCatalog(false);
      }
    }

    void loadCatalog();
    return () => {
      active = false;
    };
  }, []);

  return (
    <main>
      <header className="header">
        <a href="#" className="brand">
          <span className="brand-icon">A</span>
          <span>AUTOSERV<span className="brand-x">.</span></span>
        </a>

        <nav className="navigation">
          <a href="#inicio">INICIO</a>
          <a href="#nosotros">NOSOTROS</a>
          <a href="#servicios">SERVICIOS</a>
          <a href="#zona">ZONA</a>
          <a href="#contacto">CONTACTO</a>
        </nav>

        <Link to="/login" className="header-button">
          INICIAR SESIÓN <span>↗</span>
        </Link>

        <a href="#servicios" className="mobile-menu" aria-label="Ver servicios">
          ☰
        </a>
      </header>

      <section className="hero" id="inicio">
        <div className="hero-overlay"></div>

        <div className="hero-content">
          <span className="eyebrow">
            <span className="blue-line"></span>
            SERVICIO AUTOMOTRIZ
          </span>

          <h1>
            MANTENIMIENTO,
            <br />
            SERVICIO Y <span>REPARACIÓN</span>
          </h1>

          <p className="hero-description">
            El cuidado de tu vehículo comienza aquí. Conoce nuestros
            servicios, administra tus citas y mantente informado sobre
            cada etapa de atención.
          </p>

          <div className="hero-actions">
            <Link to="/register" className="primary-button">
              SOLICITAR COTIZACIÓN <span>→</span>
            </Link>

            <a href="#servicios" className="secondary-button">
              EXPLORAR SERVICIOS
            </a>
          </div>

          <div className="hero-caption">
            <span className="caption-dot"></span>
            TU VEHÍCULO, EN BUENAS MANOS
          </div>
        </div>

        <div className="hero-bottom">
          <span>AUTOSERV / SERVICIO AUTOMOTRIZ</span>
          <span>01 — BIENVENIDO</span>
        </div>
      </section>

      <section className="highlights" id="nosotros">
        <div className="highlight">
          <span className="highlight-number">01<span> / 03</span></span>
          <div>
            <h3>AGENDA</h3>
            <p>Solicita tus citas fácilmente.</p>
          </div>
        </div>

        <div className="highlight">
          <span className="highlight-number">02<span> / 03</span></span>
          <div>
            <h3>CONSULTA</h3>
            <p>Revisa el estado de tus servicios.</p>
          </div>
        </div>

        <div className="highlight">
          <span className="highlight-number">03<span> / 03</span></span>
          <div>
            <h3>CONTROLA</h3>
            <p>Administra tus vehículos.</p>
          </div>
        </div>
      </section>

      <section className="services-section" id="servicios">
        <div className="section-heading">
          <div>
            <span className="eyebrow">
              <span className="blue-line"></span>
              LO QUE HACEMOS
            </span>
            <h2>NUESTROS <span>SERVICIOS</span></h2>
          </div>

          <p>
            Consulta servicios y precios iniciales. El importe final se confirma
            mediante una cotización para tu vehículo.
          </p>
        </div>

        <div className="services-grid">
          {isLoadingCatalog ? (
            <p className="catalog-message" role="status">Cargando servicios...</p>
          ) : catalogError ? (
            <p className="catalog-message" role="alert">{catalogError}</p>
          ) : services.length === 0 ? (
            <p className="catalog-message">No hay servicios publicados por el momento.</p>
          ) : (
            services.map((service, index) => (
              <article className="service-card" key={service.id}>
                <div className="service-top">
                  <span className="service-icon">⚙</span>
                  <span className="service-number">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                </div>

                <h3>{service.name}</h3>
                <p>{service.description}</p>
                <strong className="service-price">Desde {formatPrice(service.basePrice)}</strong>
                <small className="service-duration">
                  {service.durationMinutes} min estimados
                </small>
                <Link to="/register" className="service-link">
                  SOLICITAR COTIZACIÓN <span>↗</span>
                </Link>
              </article>
            ))
          )}
        </div>
        <p className="catalog-pricing-note">
          Precios iniciales de referencia en MXN. Pueden variar según el
          vehículo, diagnóstico y refacciones; el precio final se confirma en
          una cotización.
        </p>
      </section>

      <section className="service-area-section" id="zona">
        <div className="service-area-copy">
          <span className="eyebrow">
            <span className="blue-line"></span>
            ÁREA DE ATENCIÓN
          </span>
          <h2>LÁZARO CÁRDENAS, MICHOACÁN</h2>
          <p>
            Atendemos la zona de Lázaro Cárdenas. El punto del mapa es solo una
            referencia ficticia en el centro de la ciudad, no es una dirección
            de taller. No solicitamos la ubicación de tu dispositivo.
          </p>
          <a
            href="https://www.openstreetmap.org/?mlat=17.9595&mlon=-102.1987#map=12/17.9595/-102.1987"
            target="_blank"
            rel="noreferrer"
            className="service-link"
          >
            EXPLORAR MAPA <span>↗</span>
          </a>
          <small>
            Mapa ©{" "}
            <a
              href="https://www.openstreetmap.org/copyright"
              target="_blank"
              rel="noreferrer"
            >
              OpenStreetMap contributors
            </a>
          </small>
        </div>
        <iframe
          className="service-area-map"
          title="Mapa aproximado del área de servicio en Lázaro Cárdenas"
          src="https://www.openstreetmap.org/export/embed.html?bbox=-102.30%2C17.84%2C-102.09%2C18.08&layer=mapnik&marker=17.9595%2C-102.1987"
          loading="lazy"
          referrerPolicy="no-referrer-when-downgrade"
        />
      </section>

      <section className="appointment-section" id="cita">
        <div>
          <span className="eyebrow">
            <span className="blue-line"></span>
            COMIENZA AQUÍ
          </span>
          <h2>¿NECESITAS ATENCIÓN PARA TU VEHÍCULO?</h2>
          <p>
            Crea tu cuenta, registra tu vehículo y solicita una cotización
            desde tu área de cliente.
          </p>
        </div>

        <Link to="/register" className="primary-button">
          CREAR CUENTA <span>→</span>
        </Link>
      </section>

      <footer className="footer" id="contacto">
        <a href="#inicio" className="brand">
          <span className="brand-icon">A</span>
          <span>AUTOSERV<span className="brand-x">.</span></span>
        </a>

        <p>PLATAFORMA DE GESTIÓN DE SERVICIOS AUTOMOTRICES</p>

        <a href="#inicio" className="back-top">
          VOLVER ARRIBA ↑
        </a>

        <div className="footer-bottom">
          © {new Date().getFullYear()} AUTOSERV. TODOS LOS DERECHOS RESERVADOS.
        </div>
      </footer>
    </main>
  );
}

function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/account" element={<Account />} />
    </Routes>
  );
}

export default App;
