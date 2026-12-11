import { ArrowUpRight, ChevronDown, Globe2 } from "lucide-react";
import Link from "next/link";
import { verticals, type Vertical } from "./verticals";

export const legalLinks = [
  ["terminos", "Términos de uso"],
  ["privacidad", "Privacidad"],
  ["cookies", "Cookies"],
  ["aviso-legal", "Aviso legal"],
] as const;

export const repository = "https://github.com/Aldeanoo/Deskathon-Marketing";

export function Brand() {
  return (
    <Link className="lp-brand" href="/" prefetch={false} translate="no">
      <svg viewBox="0 0 32 32" width="32" height="32" aria-hidden="true">
        <rect width="32" height="32" rx="8" fill="currentColor" />
        <path d="M8 21.5V10.5l8 6.5 8-6.5v11M12 21.5V18m8 3.5V18" fill="none" stroke="#fff9f0" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span>Marketing OS</span>
    </Link>
  );
}

export function SiteHeader({ vertical }: { vertical?: Vertical }) {
  const home = vertical ? "" : "/";
  return (
    <>
      <a className="lp-skip" href="#main-content">Saltar al contenido principal</a>
      <header className="lp-header lp-wrap">
        <Brand />
        <nav className="lp-nav" aria-label="Navegación principal">
          <a className="lp-nav-flow" href={`${home}#flujo`}>Cómo funciona</a>
          <details className="lp-business-menu">
            <summary>
              {vertical?.name ?? "¿Cuál es tu negocio?"}
              <ChevronDown size={16} aria-hidden="true" />
            </summary>
            <ul>
              {verticals.map((item) => (
                <li key={item.slug}>
                  <a href={`/para/${item.slug}`} aria-current={vertical?.slug === item.slug ? "page" : undefined}>{item.name}</a>
                </li>
              ))}
            </ul>
          </details>
          <a className="lp-nav-example" href={`${home}#revision`}>El ejemplo</a>
        </nav>
        <a className="lp-button lp-button-dark lp-header-action" href="/auth/login">
          Entrar <ArrowUpRight size={15} aria-hidden="true" />
        </a>
      </header>
    </>
  );
}

export function SiteFooter({ vertical }: { vertical?: Vertical }) {
  const columns = [
    { title: "Producto", links: [["/#flujo", "Cómo funciona"], ["/#revision", "Ejemplo Fuoco Lento"], ["/auth/register", "Crear cuenta"], ["/auth/login", "Iniciar sesión"]] },
    { title: "Para negocios", links: verticals.map((item) => [`/para/${item.slug}`, item.plural]) },
    { title: "Recursos", links: [["/documentacion", "Documentación"], [repository, "GitHub"]] },
    { title: "Legal", links: legalLinks.map(([slug, title]) => [`/legal/${slug}`, title]) },
  ];
  return (
    <footer className="lp-site-footer">
      <div className="lp-wrap">
        <div className="lp-footer-grid">
          <div className="lp-footer-identity">
            <Brand />
            <p>Un estudio para el material que ya grabas.</p>
            <span><Globe2 size={16} aria-hidden="true" /> Español</span>
          </div>
          {columns.map(({ title, links }) => (
            <nav key={title} aria-label={title}>
              <h2>{title}</h2>
              <ul>
                {links.map(([href, label]) => (
                  <li key={href}><a href={href} aria-current={vertical && href === `/para/${vertical.slug}` ? "page" : undefined}>{label}</a></li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
        <p className="lp-footer-credit">Proyecto patrocinado por Deska y realizado para el Deskathon 2026 en Guadalajara.</p>
      </div>
    </footer>
  );
}
