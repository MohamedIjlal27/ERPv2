// generated from replica/design/tokens.json - do not edit
export const color = {
  "light": {
    "bg": "#FAF8F4",
    "surface": "#FFFFFF",
    "surface-2": "#F2EFE8",
    "surface-inverse": "#1F1C18",
    "border": "#E3DED4",
    "border-input": "#857E72",
    "text": "#1F1C18",
    "text-muted": "#5C564D",
    "text-inverse": "#FAF8F4",
    "accent": "#0E6655",
    "accent-hover": "#0B5446",
    "accent-soft": "#E1F1EC",
    "on-accent": "#FFFFFF",
    "on-accent-soft": "#0A4D40",
    "highlight": "#F2B544",
    "on-highlight": "#2B1F05",
    "focus": "#1D5FD6",
    "danger": "#B42318",
    "danger-soft": "#FDECEA",
    "on-danger": "#FFFFFF",
    "success": "#1C7339",
    "success-soft": "#E5F4EA",
    "warning": "#8A5300",
    "warning-soft": "#FFF3D6",
    "info": "#1D5FD6",
    "info-soft": "#E7EEFC",
    "overlay": "rgba(20,18,15,0.48)",
    "skeleton": "#ECE8E0"
  },
  "dark": {
    "bg": "#0F1312",
    "surface": "#171C1B",
    "surface-2": "#1F2524",
    "surface-inverse": "#F1EFEA",
    "border": "#2D3533",
    "border-input": "#77827F",
    "text": "#F1EFEA",
    "text-muted": "#A8B0AD",
    "text-inverse": "#171C1B",
    "accent": "#3DB89F",
    "accent-hover": "#5CC9B3",
    "accent-soft": "#13332C",
    "on-accent": "#04241D",
    "on-accent-soft": "#8FE0CE",
    "highlight": "#F2B544",
    "on-highlight": "#2B1F05",
    "focus": "#7AA7FF",
    "danger": "#F97066",
    "danger-soft": "#3A1714",
    "on-danger": "#2A0603",
    "success": "#4CC77A",
    "success-soft": "#12301D",
    "warning": "#F2B544",
    "warning-soft": "#33260A",
    "info": "#7AA7FF",
    "info-soft": "#142440",
    "overlay": "rgba(0,0,0,0.6)",
    "skeleton": "#252C2A"
  }
} as const;
export type ColorRole = keyof typeof color.light;
export type ColorMode = keyof typeof color;
export const space = {"0":0,"1":4,"2":8,"3":12,"4":16,"5":20,"6":24,"8":32,"10":40,"12":48,"16":64} as const;
export const radius = {"sm":6,"md":10,"lg":16,"xl":24,"pill":999} as const;
export const font = {
  "family": {
    "sans": "IBM Plex Sans, system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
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
    "xl": 22,
    "2xl": 28,
    "3xl": 36,
    "display": 48
  },
  "lineHeight": {
    "latin": {
      "xs": 16,
      "sm": 20,
      "md": 24,
      "lg": 26,
      "xl": 30,
      "2xl": 36,
      "3xl": 44,
      "display": 56
    },
    "arabic": {
      "xs": 20,
      "sm": 24,
      "md": 28,
      "lg": 30,
      "xl": 36,
      "2xl": 44,
      "3xl": 52,
      "display": 64
    }
  },
  "numeric": "tabular-nums"
} as const;
export const shadow = {"sm":{"elevation":1,"shadowOpacity":0.06,"shadowRadius":2,"shadowOffset":{"width":0,"height":1}},"md":{"elevation":4,"shadowOpacity":0.08,"shadowRadius":12,"shadowOffset":{"width":0,"height":4}},"lg":{"elevation":12,"shadowOpacity":0.14,"shadowRadius":32,"shadowOffset":{"width":0,"height":12}}} as const;
export const motion = {"duration":{"fast":120,"base":200,"slow":320},"easing":{"standard":"cubic-bezier(0.2, 0, 0, 1)","exit":"cubic-bezier(0.3, 0, 1, 1)"},"reduce":"respect prefers-reduced-motion / AccessibilityInfo.isReduceMotionEnabled: durations -> 0, no slide"} as const;
export const size = {"touch-min":44,"control":{"sm":36,"md":44,"lg":52},"icon":{"sm":16,"md":20,"lg":24}} as const;
export const layout = {"guest-max":480,"content-max":1200,"sidebar":248,"header":56,"breakpoints":{"sm":0,"md":768,"lg":1024,"xl":1280}} as const;
export const z = {"base":0,"sticky":10,"header":20,"sheet":40,"toast":50} as const;
