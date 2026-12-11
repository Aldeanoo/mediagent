import type { SiteLocale } from "./types.ts";

export interface SiteCopy {
  skipToContent: string;
  navMenu: string;
  navCraft: string;
  navGallery: string;
  navVisit: string;
  exampleBanner: string;
  exampleBadge: string;
  exampleContactNote: string;
  ctaReserve: string;
  ctaOrder: string;
  ctaWhatsapp: string;
  ctaCall: string;
  ctaEmail: string;
  ctaInstagram: string;
  whatsappBooking: string;
  whatsappInquiry: string;
  logoAlt: string;
  seoLocation: string;
  navigationLabel: string;
  mobileNavigationLabel: string;
  menuTitle: string;
  menuSubtitle: string;
  menuPendingAll: string;
  menuPricesPending: string;
  pricePendingTag: string;
  craftTitle: string;
  craftProtagonistsTitle: string;
  craftHighlightsTitle: string;
  galleryTitle: string;
  gallerySubtitle: string;
  galleryPlaceholderNotice: string;
  galleryClosingCardLabel: string;
  galleryContactSheetLabel: string;
  galleryPosterLabel: string;
  galleryReelBadge: string;
  galleryPhotoBadge: string;
  galleryFrameBadge: string;
  galleryEmpty: string;
  visitTitle: string;
  visitLocationLabel: string;
  visitLocationPending: string;
  visitHoursLabel: string;
  visitHoursPending: string;
  visitPhoneLabel: string;
  visitEmailLabel: string;
  visitSocialLabel: string;
  visitCtaTitle: string;
  visitCtaBody: string;
  videoMute: string;
  videoUnmute: string;
  videoPause: string;
  videoPlay: string;
  footerExampleNote: string;
  footerBackToTop: string;
  ogLocale: string;
}

const ES: SiteCopy = {
  skipToContent: "Ir al contenido principal",
  navMenu: "Carta",
  navCraft: "La casa",
  navGallery: "Galería",
  navVisit: "Contacto",
  exampleBanner: "Sitio de ejemplo generado con datos de demostración",
  exampleBadge: "Datos de ejemplo",
  exampleContactNote: "Los datos de contacto mostrados son de ejemplo y se sustituyen al configurar el negocio real.",
  ctaReserve: "Reservar mesa",
  ctaOrder: "Pedir o encargar",
  ctaWhatsapp: "Escribir por WhatsApp",
  ctaCall: "Llamar",
  ctaEmail: "Enviar correo",
  ctaInstagram: "Ver en Instagram",
  whatsappBooking: "Hola {name}, me gustaría reservar o consultar disponibilidad.",
  whatsappInquiry: "Hola {name}, me gustaría pedir información.",
  logoAlt: "Logotipo de {name}",
  seoLocation: "en {city}",
  navigationLabel: "Navegación principal",
  mobileNavigationLabel: "Secciones",
  menuTitle: "Qué ofrecemos",
  menuSubtitle: "Nuestra propuesta actual, tomada directamente del perfil del negocio.",
  menuPendingAll: "La carta detallada, los servicios y los precios están pendientes de completar por el negocio.",
  menuPricesPending: "Carta completa y precios pendientes de confirmar. Consúltanos directamente para conocer disponibilidad y tarifas actuales.",
  pricePendingTag: "Precio pendiente",
  craftTitle: "Quién está detrás",
  craftProtagonistsTitle: "El equipo",
  craftHighlightsTitle: "Para qué nos eligen",
  galleryTitle: "Desde dentro",
  gallerySubtitle: "Material real del negocio listo para compartir.",
  galleryPlaceholderNotice: "Aún no hay fotos ni vídeos aprobados para la web.",
  galleryClosingCardLabel: "Tarjeta de marca (referencia)",
  galleryContactSheetLabel: "Hoja de contacto del lote (referencia)",
  galleryPosterLabel: "Fotograma del inventario (referencia)",
  galleryReelBadge: "Reel aprobado",
  galleryPhotoBadge: "Foto aprobada",
  galleryFrameBadge: "Fotograma del reel",
  galleryEmpty: "Aún no hay fotos ni vídeos aprobados para la web.",
  visitTitle: "Horario, ubicación y contacto",
  visitLocationLabel: "Ubicación",
  visitLocationPending: "Dirección pendiente de confirmar",
  visitHoursLabel: "Horario",
  visitHoursPending: "Horario pendiente de confirmar",
  visitPhoneLabel: "Teléfono",
  visitEmailLabel: "Correo",
  visitSocialLabel: "Redes",
  visitCtaTitle: "Reserva o haz tu encargo",
  visitCtaBody: "Escríbenos o llámanos para consultar disponibilidad, mesas entre semana o encargos especiales.",
  videoMute: "Silenciar vídeo",
  videoUnmute: "Activar sonido",
  videoPause: "Pausar vídeo",
  videoPlay: "Reproducir vídeo",
  footerExampleNote: "Demostración generada automáticamente a partir del workspace de ejemplo.",
  footerBackToTop: "Volver arriba",
  ogLocale: "es_ES",
};

const IT: SiteCopy = {
  skipToContent: "Vai al contenuto principale",
  navMenu: "Menu e servizi",
  navCraft: "La casa",
  navGallery: "Galleria",
  navVisit: "Orari e contatti",
  exampleBanner: "Sito dimostrativo generato con dati di esempio",
  exampleBadge: "Dati di esempio",
  exampleContactNote: "I contatti mostrati sono di esempio e vanno sostituiti con quelli reali dell'attività.",
  ctaReserve: "Prenota un tavolo",
  ctaOrder: "Ordina o richiedi",
  ctaWhatsapp: "Scrivi su WhatsApp",
  ctaCall: "Chiama",
  ctaEmail: "Invia email",
  ctaInstagram: "Apri Instagram",
  whatsappBooking: "Ciao {name}, vorrei prenotare o chiedere informazioni sulla disponibilità.",
  whatsappInquiry: "Ciao {name}, vorrei chiedere informazioni.",
  logoAlt: "Logo di {name}",
  seoLocation: "a {city}",
  navigationLabel: "Navigazione principale",
  mobileNavigationLabel: "Sezioni",
  menuTitle: "Cosa offriamo",
  menuSubtitle: "La nostra proposta attuale dal profilo dell'attività.",
  menuPendingAll: "Menu completo, servizi e prezzi sono in attesa di conferma.",
  menuPricesPending: "Menu completo e prezzi in attesa di conferma. Contattaci direttamente per disponibilità e listino aggiornato.",
  pricePendingTag: "Prezzo da confermare",
  craftTitle: "Chi c'è dietro",
  craftProtagonistsTitle: "Le persone",
  craftHighlightsTitle: "Perché sceglierci",
  galleryTitle: "Dal vivo",
  gallerySubtitle: "Contenuti reali approvati dell'attività.",
  galleryPlaceholderNotice: "Non ci sono ancora foto o video approvati per il sito.",
  galleryClosingCardLabel: "Chiusura di marca (anteprima)",
  galleryContactSheetLabel: "Provini del materiale (anteprima)",
  galleryPosterLabel: "Fotogramma dell'inventario (anteprima)",
  galleryReelBadge: "Reel approvato",
  galleryPhotoBadge: "Foto approvata",
  galleryFrameBadge: "Fotogramma del reel",
  galleryEmpty: "Non ci sono ancora foto o video approvati per il sito.",
  visitTitle: "Orari, dove siamo e contatti",
  visitLocationLabel: "Indirizzo",
  visitLocationPending: "Indirizzo da confermare",
  visitHoursLabel: "Orari",
  visitHoursPending: "Orari da confermare",
  visitPhoneLabel: "Telefono",
  visitEmailLabel: "Email",
  visitSocialLabel: "Social",
  visitCtaTitle: "Prenota o fai un ordine",
  visitCtaBody: "Scrivici o chiamaci per prenotare un tavolo o organizzare un ordine per eventi.",
  videoMute: "Disattiva audio",
  videoUnmute: "Attiva audio",
  videoPause: "Metti in pausa",
  videoPlay: "Riproduci video",
  footerExampleNote: "Dimostrazione generata automaticamente dal workspace di esempio.",
  footerBackToTop: "Torna su",
  ogLocale: "it_IT",
};

const EN: SiteCopy = {
  skipToContent: "Skip to main content",
  navMenu: "Menu & services",
  navCraft: "About",
  navGallery: "Gallery",
  navVisit: "Hours & contact",
  exampleBanner: "Demo site generated from example business data",
  exampleBadge: "Example data",
  exampleContactNote: "The contact details shown here are example placeholders until replaced with real business data.",
  ctaReserve: "Book a table",
  ctaOrder: "Place an order",
  ctaWhatsapp: "Message on WhatsApp",
  ctaCall: "Call now",
  ctaEmail: "Send email",
  ctaInstagram: "View on Instagram",
  whatsappBooking: "Hi {name}, I'd like to book or check availability.",
  whatsappInquiry: "Hi {name}, I'd like some information.",
  logoAlt: "{name} logo",
  seoLocation: "in {city}",
  navigationLabel: "Main navigation",
  mobileNavigationLabel: "Sections",
  menuTitle: "What we offer",
  menuSubtitle: "Our current offerings straight from the business profile.",
  menuPendingAll: "Detailed menu, services, and pricing are pending confirmation.",
  menuPricesPending: "Full menu and pricing are pending confirmation. Contact us directly for current availability and rates.",
  pricePendingTag: "Price pending",
  craftTitle: "The people behind it",
  craftProtagonistsTitle: "Team",
  craftHighlightsTitle: "What we focus on",
  galleryTitle: "Inside the craft",
  gallerySubtitle: "Approved footage and photography from the business.",
  galleryPlaceholderNotice: "There are no approved photos or videos for the site yet.",
  galleryClosingCardLabel: "Brand closing card (placeholder)",
  galleryContactSheetLabel: "Footage contact sheet (placeholder)",
  galleryPosterLabel: "Inventory still (placeholder)",
  galleryReelBadge: "Approved reel",
  galleryPhotoBadge: "Approved photo",
  galleryFrameBadge: "Reel frame",
  galleryEmpty: "There are no approved photos or videos for the site yet.",
  visitTitle: "Hours, location & contact",
  visitLocationLabel: "Location",
  visitLocationPending: "Address pending confirmation",
  visitHoursLabel: "Hours",
  visitHoursPending: "Opening hours pending confirmation",
  visitPhoneLabel: "Phone",
  visitEmailLabel: "Email",
  visitSocialLabel: "Social",
  visitCtaTitle: "Reserve or order",
  visitCtaBody: "Reach out by phone or message to check availability or arrange a group order.",
  videoMute: "Mute video",
  videoUnmute: "Unmute video",
  videoPause: "Pause video",
  videoPlay: "Play video",
  footerExampleNote: "Demo site generated automatically from an example workspace.",
  footerBackToTop: "Back to top",
  ogLocale: "en_US",
};

export const SITE_COPY: Record<SiteLocale, SiteCopy> = { es: ES, it: IT, en: EN };

export function resolveSiteLocale(
  languages: { ui?: string; content?: string } | undefined,
  override?: SiteLocale,
): SiteLocale {
  if (override) return override;
  for (const language of [languages?.content, languages?.ui]) {
    const candidate = language?.trim().toLowerCase().split(/[-_]/)[0];
    if (candidate === "it" || candidate === "en" || candidate === "es") return candidate;
  }
  return "es";
}
