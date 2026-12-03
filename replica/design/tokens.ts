// generated from replica/design/tokens.json - do not edit
export const color = {
  "light": {
    "bg": "#F6F7F9",
    "surface": "#FFFFFF",
    "surface-2": "#F0F2F5",
    "surface-inverse": "#0F172A",
    "border": "#E4E7EC",
    "border-input": "#848D9D",
    "text": "#0F172A",
    "text-muted": "#4B5565",
    "text-inverse": "#F8FAFC",
    "accent": "#047857",
    "accent-hover": "#065F46",
    "accent-soft": "#E6F4EE",
    "on-accent": "#FFFFFF",
    "on-accent-soft": "#065F46",
    "highlight": "#F5B841",
    "on-highlight": "#3A2A06",
    "focus": "#2563EB",
    "danger": "#B42318",
    "danger-soft": "#FEF0EE",
    "on-danger": "#FFFFFF",
    "success": "#137333",
    "success-soft": "#E8F6EC",
    "warning": "#92400E",
    "warning-soft": "#FEF5E1",
    "info": "#1D4ED8",
    "info-soft": "#EEF3FF",
    "overlay": "rgba(15,23,42,0.5)",
    "skeleton": "#ECEEF2"
  },
  "dark": {
    "bg": "#0B1120",
    "surface": "#111827",
    "surface-2": "#1A2333",
    "surface-inverse": "#F1F5F9",
    "border": "#253046",
    "border-input": "#748199",
    "text": "#F1F5F9",
    "text-muted": "#A5AFBF",
    "text-inverse": "#0F172A",
    "accent": "#34D399",
    "accent-hover": "#6EE7B7",
    "accent-soft": "#0E2C24",
    "on-accent": "#052E1F",
    "on-accent-soft": "#A7F3D0",
    "highlight": "#F5B841",
    "on-highlight": "#3A2A06",
    "focus": "#7AA7FF",
    "danger": "#F97066",
    "danger-soft": "#3A1714",
    "on-danger": "#2A0603",
    "success": "#4ADE80",
    "success-soft": "#102B1B",
    "warning": "#FBBF24",
    "warning-soft": "#33260A",
    "info": "#93B4FF",
    "info-soft": "#15213D",
    "overlay": "rgba(2,6,23,0.65)",
    "skeleton": "#1E293B"
  }
} as const;
export type ColorRole = keyof typeof color.light;
export type ColorMode = keyof typeof color;
export const space = {"0":0,"1":4,"2":8,"3":12,"4":16,"5":20,"6":24,"8":32,"10":40,"12":48,"16":64} as const;
export const radius = {"sm":6,"md":10,"lg":14,"xl":20,"pill":999} as const;
export const font = {
  "family": {
    "sans": "Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
    "arabic": "IBM Plex Sans Arabic, Geeza Pro, Noto Sans Arabic, Tahoma, sans-serif",
    "mono": "IBM Plex Mono, ui-monospace, Menlo, monospace"
  },
  "native": {
    "sans": {
      "400": "IBMPlexSans-Regular",
      "500": "IBMPlexSans-Medium",
      "600": "IBMPlexSans-SemiBold",
      "700": "IBMPlexSans-Bold"
    },
    "arabic": {
      "400": "IBMPlexSansArabic-Regular",
      "500": "IBMPlexSansArabic-Medium",
      "600": "IBMPlexSansArabic-SemiBold",
      "700": "IBMPlexSansArabic-Bold"
    }
  },
  "weight": {
    "regular": 400,
    "medium": 500,
    "semibold": 600,
    "bold": 700
  },
  "size": {
    "xs": 12,
    "sm": 14,
    "md": 16,
    "lg": 18,
    "xl": 20,
    "2xl": 24,
    "3xl": 30,
    "display": 44
  },
  "lineHeight": {
    "latin": {
      "xs": 16,
      "sm": 20,
      "md": 24,
      "lg": 26,
      "xl": 28,
      "2xl": 32,
      "3xl": 38,
      "display": 52
    },
    "arabic": {
      "xs": 20,
      "sm": 24,
      "md": 28,
      "lg": 30,
      "xl": 34,
      "2xl": 40,
      "3xl": 46,
      "display": 60
    }
  },
  "numeric": "tabular-nums"
} as const;
export const shadow = {"sm":{"elevation":1,"shadowOpacity":0.06,"shadowRadius":2,"shadowOffset":{"width":0,"height":1}},"md":{"elevation":4,"shadowOpacity":0.08,"shadowRadius":12,"shadowOffset":{"width":0,"height":4}},"lg":{"elevation":12,"shadowOpacity":0.14,"shadowRadius":32,"shadowOffset":{"width":0,"height":12}}} as const;
export const motion = {"duration":{"fast":120,"base":200,"slow":320},"easing":{"standard":"cubic-bezier(0.2, 0, 0, 1)","exit":"cubic-bezier(0.3, 0, 1, 1)"},"reduce":"respect prefers-reduced-motion / AccessibilityInfo.isReduceMotionEnabled: durations -> 0, no slide"} as const;
export const size = {"touch-min":44,"control":{"sm":36,"md":44,"lg":52},"icon":{"sm":16,"md":20,"lg":24}} as const;
export const layout = {"guest-max":480,"content-max":1200,"sidebar":248,"header":56,"breakpoints":{"sm":0,"md":768,"lg":1024,"xl":1280}} as const;
export const z = {"base":0,"sticky":10,"header":20,"sheet":40,"toast":50} as const;
