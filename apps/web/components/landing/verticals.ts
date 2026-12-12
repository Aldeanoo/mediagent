import { verticalIds, verticalSlugs, type Locale, type VerticalId } from "@/lib/i18n";

export interface VerticalCopy {
  name: string;
  plural: string;
  title: string;
  accent: string;
  intro: string;
  problems: readonly [string, string];
  reels: readonly [string, string];
  shots: readonly [string, string, string];
  rules: readonly [string, string];
  chat: string;
}

export interface LocalizedVertical extends VerticalCopy {
  id: VerticalId;
  slug: string;
  isReal: boolean;
  locale: Locale;
}

const verticalRecords: Record<VerticalId, { isReal: boolean; es: VerticalCopy; en: VerticalCopy }> = {
  pizzerias: {
    isReal: true,
    es: {
      name: "Pizzería",
      plural: "Pizzerías",
      title: "Del banco al horno,",
      accent: "y del horno a tus reels.",
      intro: "Edita las tomas de tu pizzería, revisa el montaje y guarda las reglas que respetan la voz de tu cocina.",
      problems: [
        "Las tomas de masa, horno y servicio se acumulan en distintos móviles.",
        "Un corte a mitad de frase cambia cómo suena el pizzaiolo.",
      ],
      reels: ["Dal banco al forno", "Masa en el banco"],
      shots: ["Pizza entrando al horno", "Masa estirada en el banco", "Cierre de Fuoco Lento"],
      rules: [
        "Abre con la pizza entrando al horno en los primeros tres segundos si existe ese plano.",
        "Mantén completas las frases del pizzaiolo.",
      ],
      chat: "Empieza con la pizza entrando al horno.",
    },
    en: {
      name: "Pizzeria",
      plural: "Pizzerias",
      title: "From bench to oven,",
      accent: "and straight to your reels.",
      intro: "Turn kitchen footage from your pizzeria into reviewable cuts and keep the rules that protect your kitchen's voice.",
      problems: [
        "Clips of dough, oven, and dinner service stay scattered across different phones.",
        "Cutting mid-sentence breaks the natural rhythm of the pizzaiolo.",
      ],
      reels: ["Dal banco al forno", "Dough on the bench"],
      shots: ["Pizza sliding into the oven", "Dough stretched on the bench", "Fuoco Lento closing shot"],
      rules: [
        "Open with the pizza sliding into the oven within the first three seconds whenever that shot is in the batch.",
        "Keep every spoken phrase from the pizzaiolo whole.",
      ],
      chat: "Start with the pizza sliding into the oven.",
    },
  },
  restaurantes: {
    isReal: false,
    es: {
      name: "Restaurante",
      plural: "Restaurantes",
      title: "El plato del día",
      accent: "también entra por los ojos.",
      intro: "Convierte las tomas de cocina y emplatado en reels que puedas revisar antes del siguiente servicio.",
      problems: [
        "El mejor emplatado se graba en mitad del servicio y acaba enterrado en el carrete.",
        "La carta cambia y un texto antiguo puede anunciar un plato que ya no sirves.",
      ],
      reels: ["Del pase a la mesa", "El plato de temporada"],
      shots: ["Salsa al pase", "Emplatado", "Plato terminado"],
      rules: [
        "Abre con el plato terminado cuando esté grabado.",
        "Confirma platos, alérgenos y disponibilidad antes de publicar.",
      ],
      chat: "Abre con el plato terminado y deja el pase para el segundo plano.",
    },
    en: {
      name: "Restaurant",
      plural: "Restaurants",
      title: "Tonight's special",
      accent: "deserves to be seen.",
      intro: "Turn kitchen and plating clips into clean reels you can check before the next dinner service.",
      problems: [
        "The best plating moments happen mid-rush and stay buried in your camera roll.",
        "Menus rotate fast, and recycled copy can promote a dish you stopped serving.",
      ],
      reels: ["From the pass to the table", "Seasonal special"],
      shots: ["Sauce at the pass", "Plating detail", "Finished dish"],
      rules: [
        "Open with the finished dish whenever that clip is available.",
        "Confirm dishes, allergens, and availability before publishing.",
      ],
      chat: "Open on the finished plate and move the pass shot to second place.",
    },
  },
  cafeterias: {
    isReal: false,
    es: {
      name: "Cafetería",
      plural: "Cafeterías",
      title: "De la primera extracción",
      accent: "al próximo reel.",
      intro: "Reúne tomas de espresso, texturizado y barra para preparar reels con el ritmo de tu cafetería.",
      problems: [
        "Grabas el café cuando hay un hueco, pero los planos quedan dispersos.",
        "La música tapa el sonido de la extracción que querías conservar.",
      ],
      reels: ["Del molino a la taza", "Una mañana en barra"],
      shots: ["Molino", "Extracción", "Taza servida"],
      rules: [
        "Conserva el sonido de la extracción cuando se oiga limpio.",
        "Revisa que el origen del café coincida con el lote servido.",
      ],
      chat: "Baja la música mientras cae el espresso.",
    },
    en: {
      name: "Coffee shop",
      plural: "Coffee shops",
      title: "From the first pull",
      accent: "to your next reel.",
      intro: "Gather espresso pulls, milk steaming, and bar moments into reels paced like your morning rush.",
      problems: [
        "You film pours between orders, leaving short clips scattered across the week.",
        "Background music buries the espresso extraction sound you wanted to keep.",
      ],
      reels: ["From grinder to cup", "Morning at the bar"],
      shots: ["Grinder dose", "Espresso extraction", "Finished pour"],
      rules: [
        "Keep the natural extraction sound whenever the audio is clean.",
        "Verify that the bean origin matches the batch currently on bar.",
      ],
      chat: "Lower the music while the espresso pulls.",
    },
  },
  talleres: {
    isReal: false,
    es: {
      name: "Taller mecánico",
      plural: "Talleres mecánicos",
      title: "Enseña la reparación",
      accent: "paso a paso.",
      intro: "Monta reels con el diagnóstico, la intervención y la comprobación final de tu taller.",
      problems: [
        "El antes y el después quedan en conversaciones y móviles diferentes.",
        "En los planos del coche pueden aparecer matrículas o datos del cliente.",
      ],
      reels: ["Así detectamos el desgaste", "Antes y después de la reparación"],
      shots: ["Inspección", "Pieza desmontada", "Prueba final"],
      rules: [
        "Descarta tomas donde se lean matrículas o datos del cliente.",
        "Mantén el orden diagnóstico, reparación y comprobación.",
      ],
      chat: "Cambia el primer plano por el detalle de la pieza sin matrícula.",
    },
    en: {
      name: "Auto shop",
      plural: "Auto shops",
      title: "Show the repair",
      accent: "step by step.",
      intro: "Build reels that follow diagnosis, repair work, and final inspection from the bay floor.",
      problems: [
        "Before-and-after clips end up split across technicians' phones and chat threads.",
        "License plates or customer details can sneak into wide garage shots.",
      ],
      reels: ["How we spotted the wear", "Before and after the repair"],
      shots: ["Bay inspection", "Removed part", "Final road check"],
      rules: [
        "Drop any clip showing a readable license plate or customer information.",
        "Keep the sequence clear: diagnosis, repair, and verification.",
      ],
      chat: "Swap the opening shot for the close-up of the part with no plate visible.",
    },
  },
  "peluquerias-barberias": {
    isReal: false,
    es: {
      name: "Peluquería/Barbería",
      plural: "Peluquerías y barberías",
      title: "Cada corte tiene",
      accent: "su antes y su después.",
      intro: "Ordena tus tomas de silla y revisa cómo se ve cada corte antes de compartirlo.",
      problems: [
        "El antes y el después se graban con encuadres que cuesta comparar.",
        "En el espejo pueden verse personas que no autorizaron aparecer.",
      ],
      reels: ["Degradado en tres planos", "Así cambia el perfil"],
      shots: ["Perfil inicial", "Detalle del corte", "Acabado"],
      rules: [
        "Usa un ángulo comparable para el antes y el después.",
        "Revisa las autorizaciones y comprueba los reflejos antes de usar una versión.",
      ],
      chat: "Pon juntos los dos planos del perfil izquierdo.",
    },
    en: {
      name: "Salon & Barbershop",
      plural: "Salons and barbershops",
      title: "Every cut has",
      accent: "its before and after.",
      intro: "Organize chair clips and review each transformation clearly before posting it.",
      problems: [
        "Before and after takes are filmed at mismatched angles that hide the change.",
        "Mirror reflections can include clients who never agreed to be on camera.",
      ],
      reels: ["Fade in three shots", "Profile transformation"],
      shots: ["Starting profile", "Clipper detail", "Finished look"],
      rules: [
        "Match camera angles between the before and after shots.",
        "Check client permissions and mirror reflections before using a version.",
      ],
      chat: "Place both left-profile shots side by side.",
    },
  },
  panaderias: {
    isReal: false,
    es: {
      name: "Panadería",
      plural: "Panaderías",
      title: "Lo que sale del horno,",
      accent: "listo para compartir.",
      intro: "Monta reels con la masa, el formado y las primeras hornadas que ya grabas en el obrador.",
      problems: [
        "El proceso dura horas y los planos se mezclan entre hornadas.",
        "La corteza se ve bien, pero el montaje no deja ver la miga.",
      ],
      reels: ["La primera hornada", "Cómo queda la miga"],
      shots: ["Formado", "Salida del horno", "Corte de la miga"],
      rules: [
        "Agrupa las tomas por hornada para mantener la continuidad.",
        "Deja tiempo para ver la miga después del corte.",
      ],
      chat: "Mantén el plano de la miga hasta que termine el corte.",
    },
    en: {
      name: "Bakery",
      plural: "Bakeries",
      title: "Fresh from the deck,",
      accent: "ready to share.",
      intro: "Turn shaping, scoring, and early-morning bakes you already film into reels with real kitchen rhythm.",
      problems: [
        "Fermentation spans hours, so clips from different batches get mixed together.",
        "Fast cuts show the crust but skip past the open crumb.",
      ],
      reels: ["First morning bake", "Inside the crumb"],
      shots: ["Bench shaping", "Out of the oven", "Crumb slice"],
      rules: [
        "Group clips by bake batch so continuity holds from dough to loaf.",
        "Hold the shot long enough to show the crumb after slicing.",
      ],
      chat: "Hold on the crumb shot until the slice finishes.",
    },
  },
  gimnasios: {
    isReal: false,
    es: {
      name: "Gimnasio",
      plural: "Gimnasios",
      title: "Que se vea el ejercicio",
      accent: "de principio a fin.",
      intro: "Edita demostraciones y recorridos del gimnasio con tus propias grabaciones y el criterio de tu equipo.",
      problems: [
        "Un corte rápido puede ocultar la postura inicial o el final del movimiento.",
        "En las clases aparecen participantes que quizá no autorizaron el uso de su imagen.",
      ],
      reels: ["Una repetición a cámara lateral", "Cómo preparar la estación"],
      shots: ["Posición inicial", "Repetición", "Vuelta al inicio"],
      rules: [
        "Mantén al menos una repetición completa en el montaje.",
        "Publica solo tomas de participantes con autorización.",
      ],
      chat: "Deja la primera repetición entera y conserva la explicación.",
    },
    en: {
      name: "Gym & Studio",
      plural: "Gyms and studios",
      title: "Show the movement",
      accent: "from start to finish.",
      intro: "Edit technique demos and studio walkthroughs using your coaches' own clips and training standards.",
      problems: [
        "Quick cuts clip off the starting posture or the lockout at the top.",
        "Group classes can capture members who have not consented to appear on video.",
      ],
      reels: ["Side-angle full rep", "Setting up the station"],
      shots: ["Starting stance", "Full repetition", "Controlled reset"],
      rules: [
        "Keep at least one complete repetition uncut in every demo.",
        "Only publish clips where everyone on camera has given consent.",
      ],
      chat: "Keep the first repetition intact along with the coach's cue.",
    },
  },
  tiendas: {
    isReal: false,
    es: {
      name: "Tienda",
      plural: "Tiendas",
      title: "Del escaparate",
      accent: "al próximo lanzamiento.",
      intro: "Prepara reels de novedades, detalles y demostraciones con los clips que grabas en tienda.",
      problems: [
        "Las tomas de novedades pierden fecha entre fotos de escaparate.",
        "Un precio o una variante puede cambiar entre la grabación y la publicación.",
      ],
      reels: ["La novedad, vista de cerca", "Así se usa en tres pasos"],
      shots: ["Vista general", "Detalle del acabado", "Demostración"],
      rules: [
        "Muestra el detalle que diferencia cada variante.",
        "Confirma precio y disponibilidad durante la revisión final.",
      ],
      chat: "Cambia el cierre por el detalle del acabado y quita el precio.",
    },
    en: {
      name: "Retail shop",
      plural: "Retail shops",
      title: "From the shop floor",
      accent: "to your next drop.",
      intro: "Turn new arrivals, close-up craft details, and product demos filmed in-store into clear reels.",
      problems: [
        "New-arrival clips get buried among everyday window photos.",
        "Prices or stock options can shift between filming day and posting day.",
      ],
      reels: ["New arrival up close", "Three-step product demo"],
      shots: ["Full display", "Finish close-up", "Hands-on demo"],
      rules: [
        "Highlight the detail that sets each variant apart.",
        "Confirm pricing and stock status during the final review.",
      ],
      chat: "Swap the ending for the finish close-up and remove the price overlay.",
    },
  },
};

export function getVertical(id: VerticalId, locale: Locale): LocalizedVertical {
  const record = verticalRecords[id];
  return {
    id,
    slug: verticalSlugs[id][locale],
    isReal: record.isReal,
    locale,
    ...record[locale],
  };
}

export function getVerticals(locale: Locale): LocalizedVertical[] {
  return verticalIds.map((id) => getVertical(id, locale));
}

export const pizzaEs = getVertical("pizzerias", "es");
export const pizzaEn = getVertical("pizzerias", "en");
