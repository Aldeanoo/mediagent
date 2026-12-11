import type { MediaAnalysis } from "@mos/schemas";

// Visual observations from the timestamped contact sheets of lot 0112.
export const observations: Record<string, { sha256: string; analysis: Omit<MediaAnalysis, "at" | "by"> }> = {
  "IMG_1810.MOV": {
    sha256: "254d3fffe9c06138028da05f995edac1a5243ee818e34ae2e30ed399242fdee7",
    analysis: {
      description: "El pizzaiolo estira dos discos en el banco, prepara las pizzas y pasa al horno de leña.",
      category: "Preparación", tags: ["masa", "banco", "horno"], people: ["El pizzaiolo"], quality: "usable",
      moments: [
        { start: 5.2, end: 23.4, label: "Estira la masa de las dos pizzas" },
        { start: 32.9, end: 47.15, label: "Presenta las dos pizzas mientras estira" },
        { start: 89, end: 115, label: "Dos pizzas con salsa y coberturas en el banco" },
        { start: 216.75, end: 219.35, label: "La pala mete una pizza cruda al horno" },
        { start: 224.2, end: 235.05, label: "Explica la cocción y el giro junto al horno" },
      ],
      suggestedUses: ["reel", "gancho de horno"],
    },
  },
  "IMG_1811.MOV": {
    sha256: "be00e062b8ffb3460adc1f551c3891accab4110e3959e3049fb398cdd33bbb4b",
    analysis: {
      description: "La pala gira y retira pizzas frente a las brasas. Una pizza cocida queda sobre el banco y la cámara vuelve al pizzaiolo.",
      category: "Cocción", tags: ["pala", "brasas", "pizza cocida"], people: ["El pizzaiolo"], quality: "usable",
      moments: [
        { start: 3.6, end: 7.5, label: "Giro de pizza cerca de la boca del horno" },
        { start: 38.85, end: 41.25, label: "Pizza cocida sobre el banco" },
        { start: 60, end: 68.3, label: "El pizzaiolo queda frente a cámara" },
      ],
      suggestedUses: ["apoyo de cocción", "cierre"],
    },
  },
  "IMG_1812.MOV": {
    sha256: "e7ecf8a34e37518957c39b3f6db3fac2d07d0a9016a8a2ebd21e7aa477c1239d",
    analysis: {
      description: "El pizzaiolo trabaja con la pala. Un dedo tapa el objetivo a mitad de toma y el final muestra la focaccia servida en el banco.",
      category: "Focaccia", tags: ["pala", "focaccia", "objetivo tapado"], people: ["El pizzaiolo"], quality: "usable",
      moments: [
        { start: 0.6, end: 3.8, label: "El pizzaiolo de perfil con la pala" },
        { start: 10.6, end: 11.6, label: "Objetivo tapado" },
        { start: 18.5, end: 23.5, label: "Focaccia en plato sobre el banco" },
      ],
      suggestedUses: ["reel de focaccia", "plano de plato"],
    },
  },
  "IMG_1813.MOV": {
    sha256: "1986885a00ce9bfb0f495ca57f0bad66e0518e627fdf1cbf25cde608b79e0dd4",
    analysis: {
      description: "El pizzaiolo corta y termina la focaccia en el banco, la lleva al comedor y la deja junto a otros platos en una mesa roja.",
      category: "Servicio", tags: ["focaccia", "corte", "mesa roja"], people: ["El pizzaiolo"], quality: "usable",
      moments: [
        { start: 1.5, end: 11, label: "Corta la focaccia en el banco" },
        { start: 24.5, end: 27, label: "Termina el plato con un biberón" },
        { start: 32.5, end: 45.7, label: "Del banco a la mesa" },
      ],
      suggestedUses: ["reel de focaccia", "apoyo de servicio"],
    },
  },
  "IMG_1814.MOV": {
    sha256: "27ba223d56832efa5f01e6caff3bde3e426521237ee2d567754537060b8d71e1",
    analysis: {
      description: "Plato blanco con hojas verdes en el centro de una mesa roja. El último fotograma pierde nitidez.",
      category: "Mesa", tags: ["ensalada", "mesa roja"], people: [], quality: "usable",
      moments: [{ start: 0.2, end: 2.4, label: "Encuadre estable de la ensalada" }], suggestedUses: ["apoyo de mesa"],
    },
  },
  "IMG_1815.MOV": {
    sha256: "ff2bb7f30acb301718f6e895bf5931f66f3eabae5dc4621f52c1393f92941297",
    analysis: {
      description: "La cámara mantiene el encuadre sobre la ensalada. Al fondo se ven una copa, otros platos y el borde de un plato de masa horneada.",
      category: "Mesa", tags: ["ensalada", "vajilla", "mesa roja"], people: [], quality: "usable",
      moments: [{ start: 0.2, end: 2.6, label: "Ensalada centrada con platos alrededor" }], suggestedUses: ["apoyo de mesa"],
    },
  },
  "IMG_1816.MOV": {
    sha256: "4fd19a03b543b829d4c0cf38a16dbde5d8fcc202d0959b79a9988d5cb09541f8",
    analysis: {
      description: "Ensalada en primer plano y un vaso alto con bebida oscura y espuma al fondo.",
      category: "Mesa", tags: ["ensalada", "vaso alto", "mesa roja"], people: [], quality: "usable",
      moments: [{ start: 0.2, end: 1.8, label: "Plato y vaso en el mismo encuadre" }], suggestedUses: ["apoyo de mesa"],
    },
  },
  "IMG_1817.MOV": {
    sha256: "a89ea6f6e76ba8e4780dd499da6be6772e910269fc361690cbd5c43acb97fd2b",
    analysis: {
      description: "Plano casi fijo de la ensalada y un vaso espumoso sobre el mantel rojo. Se ve parte de un comensal detrás del vaso.",
      category: "Mesa", tags: ["ensalada", "vaso alto", "mesa roja"], people: ["Comensal fuera de cuadro"], quality: "usable",
      moments: [{ start: 0.1, end: 1.5, label: "Encuadre de mesa con ensalada y vaso" }], suggestedUses: ["apoyo breve de mesa"],
    },
  },
  "IMG_1818.MOV": {
    sha256: "e800cc452b489cfaa71bdd4bc23044a42a357e9a55c4b34de32d0ba81c0b6867",
    analysis: {
      description: "Una superficie oscura cubre casi todo el cuadro. Al final se destapa hacia una zona sobreexpuesta sin un sujeto reconocible.",
      category: "Descarte", tags: ["objetivo tapado", "sobreexposición"], people: [], quality: "unusable",
      moments: [{ start: 0.1, end: 2.1, label: "Objetivo tapado" }], suggestedUses: [],
    },
  },
  "IMG_1819.MOV": {
    sha256: "2da1a9fafdba639644320f2983f1aa29dad01a41b538a0e5c0f141e0f5925d25",
    analysis: {
      description: "Una superficie de tela ocupa el cuadro entero y oscurece el plano. No se distingue la cocina ni el comedor.",
      category: "Descarte", tags: ["objetivo tapado", "tela"], people: [], quality: "unusable",
      moments: [{ start: 0.1, end: 2.3, label: "Tela delante del objetivo" }], suggestedUses: [],
    },
  },
  "IMG_1820.MOV": {
    sha256: "1e572c1faa8db91ad469eef944e97999c2e88bc2cf2ff452e8fe28c778f5e34a",
    analysis: {
      description: "Una lámpara de mesa ilumina el mantel rojo, una pequeña decoración, las copas y los cubiertos. Detrás se ve el comedor.",
      category: "Comedor", tags: ["lámpara", "mesa roja", "comedor"], people: [], quality: "usable",
      moments: [{ start: 0.1, end: 1.53, label: "Mesa preparada y comedor al fondo" }], suggestedUses: ["apoyo de ambiente"],
    },
  },
  "IMG_1821.MOV": {
    sha256: "4bc8186bf3f94cb12171d35820ca40cbaeda71f13e7c8e626580fd77ea01dd51",
    analysis: {
      description: "Desde la cabecera se ve la lámpara encendida en el centro de una mesa preparada, con hileras de mesas al fondo.",
      category: "Comedor", tags: ["lámpara", "mesa roja", "comedor"], people: [], quality: "usable",
      moments: [{ start: 0.05, end: 1.07, label: "Vista frontal de la mesa iluminada" }], suggestedUses: ["apoyo breve de ambiente"],
    },
  },
};
