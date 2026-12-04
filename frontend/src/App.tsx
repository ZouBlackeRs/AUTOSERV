
import { Link, Route, Routes } from "react-router-dom";
import Account from "./Account";
import Login from "./Login";
import Register from "./Register";

const services = [
  {
    number: "01",
    title: "Mantenimiento preventivo",
    description:
      "Cuida el rendimiento de tu vehículo mediante revisiones y mantenimiento periódico.",
    icon: "⚙",
  },
  {
    number: "02",
    title: "Diagnóstico automotriz",
    description:
      "Identificamos posibles fallas para ayudarte a tomar mejores decisiones sobre tu vehículo.",
    icon: "⌕",
  },
  {
    number: "03",
    title: "Reparación mecánica",
    description:
      "Atención a problemas mecánicos con seguimiento de los trabajos realizados.",
    icon: "🔧",
  },
];

function HomePage() {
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
            Conoce las opciones de atención disponibles para el
            mantenimiento y reparación de tu vehículo.
          </p>
        </div>

        <div className="services-grid">
          {services.map((service) => (
            <article className="service-card" key={service.number}>
              <div className="service-top">
                <span className="service-icon">{service.icon}</span>
                <span className="service-number">{service.number}</span>
              </div>

              <h3>{service.title}</h3>
              <p>{service.description}</p>
              <a href="#cita" className="service-link">
                MÁS INFORMACIÓN <span>↗</span>
              </a>
            </article>
          ))}
        </div>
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
