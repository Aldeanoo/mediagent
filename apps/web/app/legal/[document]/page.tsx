import { notFound } from "next/navigation";
import Link from "next/link";
import { publicMetadata } from "@/components/landing/public-metadata";
import { SiteFooter, SiteHeader } from "@/components/landing/site-chrome";
import { legalConfig } from "../config";
import { legalPages } from "../content";
import "@/components/landing/landing.css";

type Props = { params: Promise<{ document: string }> };
type Document = keyof typeof legalPages;

export const dynamicParams = false;

export function generateStaticParams() {
  return Object.keys(legalPages).map((document) => ({ document }));
}

async function getDocument(params: Props["params"]) {
  const { document } = await params;
  if (!Object.hasOwn(legalPages, document)) notFound();
  return { document, page: legalPages[document as Document] };
}

export async function generateMetadata({ params }: Props) {
  const { document, page } = await getDocument(params);
  return publicMetadata(`/legal/${document}`, `${page.title} | Marketing OS`, page.intro);
}

export default async function Page({ params }: Props) {
  const { page } = await getDocument(params);
  return (
    <div className="lp-root">
      <SiteHeader />
      <main id="main-content" tabIndex={-1} className="lp-wrap lp-legal">
        <h1>{page.title}</h1>
        <p className="lp-legal-date">Última actualización · <time dateTime={legalConfig.updated}>{legalConfig.updatedLabel}</time></p>
        <p className="lp-legal-lead">{page.intro}</p>
        {page.sections.map(([title, body]) => (
          <section key={title}>
            <h2>{title}</h2><p>{body}</p>
          </section>
        ))}
        <section>
          <h2>Responsable y contacto</h2>
          <dl>
            <dt>Responsable</dt><dd>{legalConfig.controller}</dd>
            <dt>Domicilio</dt><dd>{legalConfig.address}</dd>
            <dt>Correo electrónico</dt>
            <dd>{legalConfig.contact.href ? <a href={legalConfig.contact.href}>{legalConfig.contact.label}</a> : legalConfig.contact.label}</dd>
          </dl>
          <p>Consulta también la <Link href="/legal/privacidad" prefetch={false}>política de privacidad</Link> y la <Link href="/legal/cookies" prefetch={false}>política de cookies</Link>.</p>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
