// Complete the operator details and verify the configured region before deployment.
const contactEmail = process.env.LEGAL_CONTACT_EMAIL?.trim();

export const legalConfig = {
  updated: "2026-12-11",
  updatedLabel: "11 de diciembre de 2026",
  controller: process.env.LEGAL_CONTROLLER_NAME || "[Nombre o razón social pendiente]",
  address: process.env.LEGAL_CONTROLLER_ADDRESS || "[Domicilio pendiente]",
  contact: {
    label: contactEmail || "[Correo de contacto pendiente]",
    href: contactEmail ? `mailto:${contactEmail}` : undefined,
  },
  storageRegion: process.env.LEGAL_STORAGE_REGION || "la región configurada para el proyecto",
};
