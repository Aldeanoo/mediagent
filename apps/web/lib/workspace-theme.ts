export type WorkspaceTheme = {
  mode: "light" | "dark" | "system";
  custom: boolean;
  primary: string;
  accent: string;
  radius: number;
  density: "compact" | "comfortable";
};

export const THEME_KEY = "mos.workspace-theme.v1";
export const THEME_PRESETS = [
  { name: "Fuoco", primary: "#B83823", accent: "#AD6B3D" },
  { name: "Oliva", primary: "#506736", accent: "#A38D4F" },
  { name: "Océano", primary: "#17657A", accent: "#48A0B2" },
  { name: "Grafito", primary: "#515762", accent: "#697F98" },
  { name: "Lavanda", primary: "#724897", accent: "#A589C3" },
] as const;

export const DEFAULT_THEME: WorkspaceTheme = {
  mode: "system",
  custom: false,
  primary: THEME_PRESETS[0].primary,
  accent: THEME_PRESETS[0].accent,
  radius: 10,
  density: "comfortable",
};

export function normalizeTheme(value: unknown): WorkspaceTheme {
  const theme = value && typeof value === "object" ? value as Partial<WorkspaceTheme> : {};
  const hex = (color: unknown): color is string => typeof color === "string" && /^#[\da-f]{6}$/i.test(color);
  return {
    mode: theme.mode === "light" || theme.mode === "dark" ? theme.mode : "system",
    custom: theme.custom === true,
    primary: hex(theme.primary) ? theme.primary : "#B83823",
    accent: hex(theme.accent) ? theme.accent : "#AD6B3D",
    radius: typeof theme.radius === "number" && Number.isFinite(theme.radius)
      ? Math.min(20, Math.max(4, Math.round(theme.radius))) : 10,
    density: theme.density === "compact" ? "compact" : "comfortable",
  };
}

// Self-contained so the exact same calculation can run before first paint.
export function themePalette(color: string, dark: boolean) {
  function luminance(channels: number[]) {
    const linear = channels.map((channel) => {
      const value = channel / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return linear.reduce((sum, channel, index) => sum + channel * ([0.2126, 0.7152, 0.0722][index] ?? 0), 0);
  }
  const channels = [1, 3, 5].map((index) => parseInt(color.slice(index, index + 2), 16));
  const surfaces = dark ? [[31, 30, 29], [28, 27, 26], [22, 21, 20]] : [[245, 245, 244], [250, 250, 249], [255, 255, 255]];
  const ink = dark ? 0 : 255;
  const target = dark ? 255 : 0;
  let result = channels;
  for (let step = 0; step <= 100; step++) {
    result = channels.map((channel) => Math.round(channel + (target - channel) * step / 100));
    const level = luminance(result);
    const contrast = (other: number) => (Math.max(level, other) + 0.05) / (Math.min(level, other) + 0.05);
    if (surfaces.every((surface) => contrast(luminance(surface)) >= 5.5) && contrast(dark ? 0 : 1) >= 5.5) break;
  }
  return { primary: "rgb(" + result.join(" ") + ")", foreground: "rgb(" + [ink, ink, ink].join(" ") + ")" };
}

function applyTheme(theme: WorkspaceTheme, palette: typeof themePalette) {
  const root = document.documentElement;
  const dark = theme.mode === "dark" ||
    (theme.mode === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  root.dataset.workspaceScheme = dark ? "dark" : "light";
  root.dataset.workspaceDensity = theme.custom ? theme.density : "comfortable";
  const colors = palette(theme.primary, dark);
  const values = {
    "--workspace-primary": colors.primary,
    "--workspace-primary-ink": colors.foreground,
    "--workspace-accent": theme.accent,
    "--workspace-radius": theme.radius + "px",
  };
  Object.entries(values).forEach(([key, value]) => {
    if (theme.custom) root.style.setProperty(key, value);
    else root.style.removeProperty(key);
  });
}

export function paintWorkspaceTheme(theme: WorkspaceTheme) {
  applyTheme(theme, themePalette);
}

export function readWorkspaceTheme(): WorkspaceTheme {
  try {
    return normalizeTheme(JSON.parse(localStorage.getItem(THEME_KEY) ?? "null"));
  } catch {
    return DEFAULT_THEME;
  }
}

export const themeBootstrap = `try {
  (${applyTheme.toString()})(
    (${normalizeTheme.toString()})(JSON.parse(localStorage.getItem(${JSON.stringify(THEME_KEY)}) || "null")),
    (${themePalette.toString()})
  )
} catch {}`;

