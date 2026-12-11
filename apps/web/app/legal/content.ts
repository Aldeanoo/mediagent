import { legalConfig } from "./config";

export const legalPages = {
  terminos: {
    title: "Términos de uso",
    intro: "Condiciones para usar la aplicación y sus funciones de edición, revisión y exportación.",
    sections: [
      ["Qué ofrece el servicio", "Marketing OS es un prototipo presentado en el Deskathon 2026. A partir de grabaciones que aportas, permite preparar vistas previas, pedir correcciones, guardar reglas y exportar contenido. Las funciones disponibles dependen del despliegue y de los servicios conectados."],
      ["Cuenta y uso autorizado", "Mantén privadas tus credenciales y avisa al responsable si sospechas que alguien accedió a tu cuenta. Si actúas en nombre de un negocio, debes contar con autorización. No intentes acceder a datos de otros negocios, interferir con el servicio ni usarlo para distribuir contenido ilícito."],
      ["Tu material", "Conservas tus derechos sobre los archivos que aportas. Al incorporarlos autorizas su tratamiento técnico para las funciones que solicites, como crear vistas previas, guardar una revisión o exportar. Obtén los permisos necesarios para grabar, tratar y publicar imágenes, voces, música y otros materiales de terceros."],
      ["Revisión, exportación y publicación", "Revisa las sugerencias del asistente, los subtítulos y los datos comerciales antes de aprobar el resultado. Una aprobación se refiere a la revisión concreta que has visto. Cuando publicas o compartes una exportación, comprueba los derechos, la información y los permisos aplicables al canal de destino."],
      ["Disponibilidad y cierre", "El prototipo puede cambiar o dejar de estar disponible al terminar la demostración. Conserva una copia de los originales y descarga las exportaciones que necesites. Puedes dejar de usar el servicio y solicitar el cierre de tu cuenta a través del contacto de esta página."],
      ["Cambios y derechos", "Publicaremos las condiciones actualizadas con su fecha de revisión. Cualquier límite de responsabilidad queda sujeto a la ley aplicable. Se mantienen los derechos irrenunciables y las vías de reclamación que esa ley reconozca."],
    ],
  },
  privacidad: {
    title: "Política de privacidad",
    intro: "Qué datos se usan al crear una cuenta, trabajar con vídeos de tu negocio o utilizar el asistente.",
    sections: [
      ["Quién trata los datos", "Los datos del responsable y el contacto para solicitudes figuran al final de esta página. Si un negocio carga imágenes o voces de terceros, el negocio determina la finalidad de ese material y debe informar a las personas afectadas y contar con la base jurídica correspondiente."],
      ["Datos y finalidades", "Usamos el correo, el identificador de cuenta y los datos de sesión para autenticarte. Los datos del negocio, los vídeos o fotos sincronizados, las transcripciones, las revisiones, las reglas y las conversaciones que compartes permiten prestar las funciones que solicitas. La aplicación puede tratar datos técnicos para seguridad y diagnóstico. Sin los datos imprescindibles para una función, esa función puede quedar indisponible."],
      ["Bases del tratamiento", "Cuando se aplica el RGPD, el alta y la prestación solicitada se basan en la ejecución del servicio. La seguridad y prevención de abusos pueden basarse en el interés legítimo tras valorar los derechos de las personas. Aplicamos las obligaciones legales y pedimos consentimiento cuando corresponde. Puedes retirar tu consentimiento sin afectar al tratamiento anterior basado en él."],
      ["Proveedores y ubicación", `Supabase presta autenticación, base de datos y almacenamiento en ${legalConfig.storageRegion}. Los archivos que permanecen solo en tu equipo no se sincronizan automáticamente. Si conectas el asistente, MiniMax procesa los mensajes y el contexto que se le envían para responder. Si activas un acceso social, el proveedor interviene en la autenticación. Umami puede proporcionar métricas de navegación sin cookies cuando está habilitado.`],
      ["Transferencias y destinatarios", "El acceso de los proveedores se limita a su función. También podemos comunicar datos si existe una obligación legal. Una región de almacenamiento dentro de la UE no implica que toda la operación técnica se realice allí. Cuando corresponda, las transferencias internacionales requieren un mecanismo legal aplicable, como una decisión de adecuación o cláusulas contractuales tipo. Puedes pedir detalles o una copia de las garantías al contacto indicado."],
      ["Conservación", "Los datos de cuenta y trabajo se conservan mientras sean necesarios para prestar el servicio y gestionar el cierre. Los registros de seguridad y las copias de respaldo pueden conservarse durante el periodo necesario para investigar incidentes, recuperar datos o cumplir una obligación legal. Las copias locales y las exportaciones que descargues se gestionan desde tu equipo."],
      ["Derechos ARCO y RGPD", "Puedes solicitar acceso, rectificación, cancelación u oposición (ARCO) cuando corresponda. Si se aplica el RGPD, también puedes solicitar supresión, limitación o portabilidad, oponerte al tratamiento, retirar tu consentimiento y reclamar ante la autoridad de control competente. El asistente propone contenido sujeto a revisión humana y no toma decisiones con efectos jurídicos sobre ti."],
      ["Cómo presentar una solicitud", "Escribe al contacto indicado con tu nombre, una vía de respuesta, el derecho que deseas ejercer y la descripción de los datos. Si es necesario, pediremos información proporcionada para verificar tu identidad o representación. Responderemos en los plazos aplicables. Usa el mismo contacto para limitar el uso o divulgación de datos o revocar tu autorización cuando proceda."],
      ["Cambios en el aviso", "Publicamos los cambios aquí e indicamos la fecha de la nueva versión. Si un cambio requiere un aviso directo o un nuevo consentimiento, se comunicará por el canal que corresponda."],
    ],
  },
  cookies: {
    title: "Política de cookies",
    intro: "Cómo se conserva tu sesión y cómo funciona la medición de visitas cuando está habilitada.",
    sections: [
      ["Autenticación", "Supabase Auth usa cookies propias del sitio para conservar y renovar la sesión. Durante el inicio de sesión por enlace o proveedor externo se guarda temporalmente un verificador para completar el intercambio seguro del código. La cookie de sesión puede persistir entre visitas hasta cerrar sesión o hasta que caduque según el despliegue."],
      ["Analítica sin cookies", "Cuando está habilitado, Umami mide páginas y eventos del sitio sin guardar cookies analíticas en el navegador. Puede recibir datos técnicos como la página visitada, el origen de la visita y las características del navegador. La activación y la conservación de las métricas dependen del despliegue."],
      ["Accesos externos", "Si eliges iniciar sesión con un proveedor externo, accederás a su dominio. Allí se aplican su política de privacidad y sus reglas de cookies."],
      ["Cómo gestionarlas", "Puedes cerrar sesión o borrar las cookies del sitio desde tu navegador. Si bloqueas las cookies de autenticación, seguirás pudiendo consultar las páginas públicas, pero el inicio de sesión y las funciones privadas pueden dejar de funcionar."],
    ],
  },
  "aviso-legal": {
    title: "Aviso legal",
    intro: "Información sobre Marketing OS, su demostración y el responsable del sitio.",
    sections: [
      ["Identificación del proyecto", "Marketing OS es un proyecto patrocinado por Deska y realizado para el Deskathon 2026 en Guadalajara. Los datos de identificación y contacto del responsable se indican al final de esta página."],
      ["Contenido de la demostración", "Pizzeria Fuoco Lento es un negocio ficticio de ejemplo y utiliza metraje real de cocina. Las composiciones de los otros sectores se identifican como ejemplos ilustrativos. Las capturas muestran el flujo de revisión."],
      ["Propiedad intelectual", "El código se rige por los términos que acompañan al repositorio. Los nombres, logotipos y recursos de terceros conservan sus propios derechos. La posibilidad de ver un recurso en el sitio no otorga por sí misma permiso para redistribuirlo."],
      ["Enlaces y contacto", "Los servicios enlazados se rigen por las condiciones de sus operadores. Puedes comunicar un problema con el contenido o con un enlace mediante los datos de contacto de esta página. Las condiciones de uso y el aviso de privacidad se pueden consultar desde el pie."],
    ],
  },
} as const;
