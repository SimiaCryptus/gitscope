export default {
  project: 'GitScope',

  output: {
    css: 'tokens.css',
    prefix: 'color-',
    format: 'oklch',
    scope: ':root',
    switchMode: ['media', 'attribute'],
    defaultTheme: 'dark',
    fallback: false,
  },

  pcad: `# GitScope — one OKLab colour model, 13 themes (dark observed; 12 proposed)
space oklab
units none deg
gamut srgb

# ---- variables (locked design parameters overridden per theme) ----------
var stepL       =  0.044  locked      # surface lightness step (+ in dark, - in light)
var sunkenL     = -0.024  locked      # sunken code/input surface offset from canvas
var surfaceDC   =  0.008  locked      # subtle chroma lift on elevated surfaces
var hoverStep   =  0.030  locked      # brand hover lightness delta
var tintStepL   =  0.095  locked      # tinted badge/pill surface lightness delta from canvas
var tintBorderL =  0.140  locked      # tinted badge/pill border lightness delta from tinted surface
var subtleStepL =  0.030  locked      # subtle divider offset from surface2
var textC       =  7.0    locked      # AAA body text contrast floor
var strongC     = 10.0    locked      # heading / strong text contrast floor
var mutedC      =  4.5    locked      # AA secondary text contrast floor
var borderC     =  3.0    locked      # WCAG UI component border contrast floor
var accentC     =  0.105  locked      # complementary accent chroma (overridable per theme)
var accentDH    =  164    locked      # brand-to-accent hue offset in degrees
var tintC       =  0.042  locked      # tinted badge/pill surface chroma
var tintBorderC =  0.075  locked      # tinted badge/pill border chroma
var brandSecondaryDH  =  44     locked  # hue offset from brand for primary gradients
var brandSecondaryDL  = -0.025  locked  # subtle lightness offset from brand
var brandSecondaryC   =  0.145  locked  # brandSecondary chroma (gamut-safe per theme)
var accentSecondaryDH = -42     locked  # hue offset from accent for accent gradients
var canvasSecondaryDH =  24     locked  # hue offset from warmth for ambient surface/canvas gradients
var canvasSecondaryDL =  0.035  locked  # lightness offset from canvas for secondary canvas/surface
var canvasSecondaryDC =  0.014  locked  # chroma lift on secondary canvas/surface

# ---- inputs -------------------------------------------------------------
point canvas      at #101319                 anchor       label "canvas"        # observed body background
point brand       at #b5f477                 anchor       label "brand"         # observed signature lime (--green)
point warmth      at oklch(28% 0.025 261)    orientation  label "warmth"        # surface hue orientation
point readingGray at oklch(70% 0.018 258)    orientation  label "reading-gray"  # neutral text/border hue & chroma

# ---- outputs (seeds = observed dark values) -----------------------------
point surface0      at oklch(16.2% 0.014 261)  derived label "surface-0"
point surface1      at oklch(23.0% 0.022 261)  derived label "surface-1"
point surface2      at oklch(27.4% 0.022 261)  derived label "surface-2"
point surface3      at oklch(31.8% 0.022 261)  derived label "surface-3"
point text          at oklch(90.8% 0.018 258)  derived label "text"
point textStrong    at oklch(95.5% 0.018 258)  derived label "text-strong"
point textMuted     at oklch(68.0% 0.018 258)  derived label "text-muted"
point border        at oklch(50.0% 0.018 258)  derived label "border"
point borderSubtle  at oklch(30.4% 0.018 258)  derived label "border-subtle"
point brandHover    at oklch(92.8% 0.160 131)  derived label "brand-hover"
point brandSurface  at oklch(28.1% 0.042 131)  derived label "brand-surface"
point brandBorder   at oklch(42.1% 0.075 131)  derived label "brand-border"
point onBrand       at oklch(20.0% 0.020 131)  derived label "on-brand"
point brandSecondary  at oklch(87.3% 0.145 175) derived label "brand-secondary"
point accent        at oklch(75.3% 0.105 295)  derived label "accent"
point accentSecondary at oklch(75.3% 0.105 253) derived label "accent-secondary"
point accentSurface at oklch(28.1% 0.042 295)  derived label "accent-surface"
point accentBorder  at oklch(42.1% 0.075 295)  derived label "accent-border"
point canvasSecondary at oklch(22.1% 0.027 285) derived label "canvas-secondary"
point info          at oklch(79.0% 0.110 246)  derived label "info"
point warning       at oklch(82.0% 0.105 77)   derived label "warning"
point danger        at oklch(73.5% 0.135 25)   derived label "danger"
point rose          at oklch(78.5% 0.115 355)  derived label "rose"

# ---- surface ramp -------------------------------------------------------
dL canvas surface0 = sunkenL
lock H warmth surface0 weight 0.3
lock C canvas surface0

dL canvas surface1 = stepL
dL surface1 surface2 = stepL
dL surface2 surface3 = stepL
lock H warmth surface1 surface2 surface3 weight 0.3
lock C surface1 surface2 surface3
dC canvas surface3 = surfaceDC

# ---- text & border family -----------------------------------------------
lock H readingGray text textStrong textMuted border borderSubtle
lock C readingGray text textStrong textMuted border borderSubtle
contrast text canvas       >= textC          note "AAA body text"
contrast textStrong canvas >= strongC        note "headings and emphasis"
contrast textMuted canvas  = mutedC          note "AA secondary text pinned to floor"
contrast border canvas     = borderC         note "WCAG UI border floor (original #292e38 was 1.36:1)"
dL surface2 borderSubtle   = subtleStepL     note "subtle panel divider hairline"

# ---- brand family -------------------------------------------------------
lock H brand brandHover brandSurface brandBorder onBrand
dL brand brandHover = hoverStep
C brandHover <= 0.25
C brandSurface = tintC
dL canvas brandSurface = tintStepL
C brandBorder = tintBorderC
dL brandSurface brandBorder = tintBorderL
C onBrand = 0.020
contrast onBrand brand >= 4.5                note "primary button label on brand fill"
dH brand brandSecondary = brandSecondaryDH   note "theme-defined secondary brand hue for gradients"
dL brand brandSecondary = brandSecondaryDL
C brandSecondary = brandSecondaryC
contrast onBrand brandSecondary >= 4.5       note "primary button label contrast across brand gradient"

# ---- accent (complementary) family --------------------------------------
dH brand accent = accentDH                   note "hue offset from brand (default 164 deg: #b5f477 -> #b69bff)"
C accent = accentC
contrast accent canvas >= 4.5                note "AA complementary accent legibility"
dH accent accentSecondary = accentSecondaryDH note "theme-defined secondary accent hue for gradients"
C accentSecondary = accentC
contrast accentSecondary canvas >= 4.5       note "AA secondary accent legibility"
lock H accent accentSurface accentBorder
C accentSurface = tintC
dL canvas accentSurface = tintStepL
C accentBorder = tintBorderC
dL accentSurface accentBorder = tintBorderL

# ---- ambient secondary canvas/surface gradient stop ---------------------
dH warmth canvasSecondary = canvasSecondaryDH note "theme-defined secondary canvas hue for ambient gradients"
dL canvas canvasSecondary = canvasSecondaryDL
dC canvas canvasSecondary = canvasSecondaryDC

# ---- semantic & graph lane colours --------------------------------------
H info = 246
C info = 0.110
contrast info canvas >= 4.5                  note "links, info badges, graph lane 3"

H warning = 77
C warning = 0.105
contrast warning canvas >= 4.5               note "warnings, uncommitted blame, graph lane 4"

H danger = 25
C danger = 0.135
contrast danger canvas >= 4.5                note "errors, deletions, conflict states"

H rose = 355
C rose = 0.115
contrast rose canvas >= 4.5                  note "graph lane 5"

# ---- themes -------------------------------------------------------------
theme dark {
  # Observed default GitScope dark theme (Midnight)
  canvas      at #101319
  brand       at #b5f477
  warmth      at oklch(28% 0.025 261)
  readingGray at oklch(70% 0.018 258)
}

theme synthwave {
  # Proposed: luminous royal ultraviolet-plum canvas with neon magenta & electric cyan
  canvas      at oklch(26.5% 0.115 292)
  brand       at oklch(72.0% 0.255 348)
  warmth      at oklch(34% 0.125 288)
  readingGray at oklch(80% 0.035 295)
  var stepL       =  0.048
  var sunkenL     = -0.042
  var surfaceDC   =  0.014
  var hoverStep   =  0.045
  var tintStepL   =  0.095
  var tintBorderL =  0.140
  var subtleStepL =  0.034
  var accentC     =  0.115
  var accentDH    =  168
  var tintC       =  0.058
  var tintBorderC =  0.090
  var brandSecondaryDH  = -54
  var brandSecondaryDL  = -0.020
  var brandSecondaryC   =  0.220
  var accentSecondaryDH =  46
  var canvasSecondaryDH =  36
  var canvasSecondaryDL =  0.042
  var canvasSecondaryDC =  0.016
  # seeds only
  surface0      at oklch(22.3% 0.115 288)
  surface1      at oklch(31.3% 0.129 288)
  surface2      at oklch(36.1% 0.129 288)
  surface3      at oklch(40.9% 0.129 288)
  text          at oklch(94.0% 0.035 295)
  textStrong    at oklch(98.0% 0.035 295)
  textMuted     at oklch(70.0% 0.035 295)
  border        at oklch(58.0% 0.035 295)
  borderSubtle  at oklch(39.5% 0.035 295)
  brandHover    at oklch(76.5% 0.210 348)
  brandSurface  at oklch(36.0% 0.058 348)
  brandBorder   at oklch(50.0% 0.090 348)
  onBrand       at oklch(16.0% 0.020 348)
  brandSecondary  at oklch(70.0% 0.220 294)
  accent        at oklch(84.0% 0.115 156)
  accentSecondary at oklch(84.0% 0.115 202)
  accentSurface at oklch(36.0% 0.058 156)
  accentBorder  at oklch(50.0% 0.090 156)
  canvasSecondary at oklch(30.7% 0.131 324)
  info          at oklch(83.0% 0.110 246)
  warning       at oklch(86.0% 0.105 77)
  danger        at oklch(77.0% 0.135 25)
  rose          at oklch(82.0% 0.115 355)
}

theme cyberAmber {
  # Proposed: rich roasted umber-bronze canvas with molten amber gold & cobalt
  canvas      at oklch(27.5% 0.072 48)
  brand       at oklch(82.5% 0.175 84)
  warmth      at oklch(35% 0.082 54)
  readingGray at oklch(80% 0.032 68)
  var stepL       =  0.048
  var sunkenL     = -0.040
  var surfaceDC   =  0.012
  var hoverStep   =  0.038
  var tintStepL   =  0.095
  var tintBorderL =  0.140
  var subtleStepL =  0.034
  var accentC     =  0.125
  var accentDH    =  160
  var tintC       =  0.070
  var tintBorderC =  0.110
  var brandSecondaryDH  = -38
  var brandSecondaryDL  = -0.055
  var brandSecondaryC   =  0.185
  var accentSecondaryDH = -40
  var canvasSecondaryDH = -22
  var canvasSecondaryDL =  0.038
  var canvasSecondaryDC =  0.016
  # seeds only
  surface0      at oklch(21.5% 0.068 52)
  surface1      at oklch(30.3% 0.080 52)
  surface2      at oklch(35.1% 0.080 52)
  surface3      at oklch(39.9% 0.080 52)
  text          at oklch(94.0% 0.032 68)
  textStrong    at oklch(98.0% 0.032 68)
  textMuted     at oklch(69.0% 0.032 68)
  border        at oklch(57.0% 0.032 68)
  borderSubtle  at oklch(38.5% 0.032 68)
  brandHover    at oklch(86.3% 0.160 84)
  brandSurface  at oklch(35.0% 0.070 84)
  brandBorder   at oklch(49.0% 0.110 84)
  onBrand       at oklch(16.0% 0.020 84)
  brandSecondary  at oklch(77.0% 0.185 46)
  accent        at oklch(78.0% 0.125 244)
  accentSecondary at oklch(78.0% 0.125 204)
  accentSurface at oklch(35.0% 0.070 244)
  accentBorder  at oklch(49.0% 0.110 244)
  canvasSecondary at oklch(31.3% 0.088 32)
  info          at oklch(82.0% 0.110 246)
  warning       at oklch(86.0% 0.105 77)
  danger        at oklch(76.0% 0.135 25)
  rose          at oklch(81.0% 0.115 355)
}

theme nordic {
  # Proposed: deep twilight fjord blue canvas with glacial cyan & aurora coral
  canvas      at oklch(31.5% 0.085 244)
  brand       at oklch(84.0% 0.135 198)
  warmth      at oklch(39% 0.090 238)
  readingGray at oklch(82% 0.028 232)
  var stepL       =  0.048
  var sunkenL     = -0.044
  var surfaceDC   =  0.010
  var hoverStep   =  0.038
  var tintStepL   =  0.090
  var tintBorderL =  0.140
  var subtleStepL =  0.034
  var accentC     =  0.125
  var accentDH    =  178
  var tintC       =  0.068
  var tintBorderC =  0.105
  var brandSecondaryDH  =  42
  var brandSecondaryDL  = -0.045
  var brandSecondaryC   =  0.135
  var accentSecondaryDH =  34
  var canvasSecondaryDH = -24
  var canvasSecondaryDL =  0.040
  var canvasSecondaryDC =  0.014
  # seeds only
  surface0      at oklch(27.1% 0.085 238)
  surface1      at oklch(36.3% 0.095 238)
  surface2      at oklch(41.1% 0.095 238)
  surface3      at oklch(45.9% 0.095 238)
  text          at oklch(95.0% 0.028 232)
  textStrong    at oklch(98.5% 0.028 232)
  textMuted     at oklch(74.0% 0.028 232)
  border        at oklch(63.0% 0.028 232)
  borderSubtle  at oklch(44.5% 0.028 232)
  brandHover    at oklch(87.8% 0.120 198)
  brandSurface  at oklch(40.5% 0.068 198)
  brandBorder   at oklch(54.5% 0.105 198)
  onBrand       at oklch(16.0% 0.020 198)
  brandSecondary  at oklch(79.5% 0.135 240)
  accent        at oklch(82.0% 0.125 16)
  accentSecondary at oklch(82.0% 0.125 50)
  accentSurface at oklch(40.5% 0.068 16)
  accentBorder  at oklch(54.5% 0.105 16)
  canvasSecondary at oklch(35.5% 0.099 214)
  info          at oklch(84.0% 0.110 246)
  warning       at oklch(87.0% 0.105 77)
  danger        at oklch(79.0% 0.135 25)
  rose          at oklch(84.0% 0.115 355)
}

theme emerald {
  # Proposed: lush botanical pine-malachite canvas with sunlit jade & wild orchid
  canvas      at oklch(28.5% 0.078 164)
  brand       at oklch(85.0% 0.170 142)
  warmth      at oklch(36% 0.085 160)
  readingGray at oklch(80% 0.028 158)
  var stepL       =  0.048
  var sunkenL     = -0.042
  var surfaceDC   =  0.010
  var hoverStep   =  0.036
  var tintStepL   =  0.095
  var tintBorderL =  0.140
  var subtleStepL =  0.034
  var accentC     =  0.125
  var accentDH    =  175
  var tintC       =  0.068
  var tintBorderC =  0.105
  var brandSecondaryDH  =  46
  var brandSecondaryDL  = -0.025
  var brandSecondaryC   =  0.135
  var accentSecondaryDH =  36
  var canvasSecondaryDH =  28
  var canvasSecondaryDL =  0.040
  var canvasSecondaryDC =  0.014
  # seeds only
  surface0      at oklch(24.3% 0.078 160)
  surface1      at oklch(33.3% 0.088 160)
  surface2      at oklch(38.1% 0.088 160)
  surface3      at oklch(42.9% 0.088 160)
  text          at oklch(94.0% 0.028 158)
  textStrong    at oklch(98.0% 0.028 158)
  textMuted     at oklch(71.0% 0.028 158)
  border        at oklch(60.0% 0.028 158)
  borderSubtle  at oklch(41.5% 0.028 158)
  brandHover    at oklch(88.6% 0.150 142)
  brandSurface  at oklch(38.0% 0.068 142)
  brandBorder   at oklch(52.0% 0.105 142)
  onBrand       at oklch(16.0% 0.020 142)
  brandSecondary  at oklch(82.5% 0.135 188)
  accent        at oklch(81.0% 0.125 317)
  accentSecondary at oklch(81.0% 0.125 353)
  accentSurface at oklch(38.0% 0.068 317)
  accentBorder  at oklch(52.0% 0.105 317)
  canvasSecondary at oklch(32.5% 0.092 188)
  info          at oklch(83.0% 0.110 246)
  warning       at oklch(86.0% 0.105 77)
  danger        at oklch(77.0% 0.135 25)
  rose          at oklch(82.0% 0.115 355)
}

theme crimson {
  # Proposed: deep burgundy-garnet velvet canvas with molten tangerine & electric aqua
  canvas      at oklch(26.5% 0.095 16)
  brand       at oklch(76.0% 0.195 42)
  warmth      at oklch(34% 0.102 20)
  readingGray at oklch(80% 0.028 24)
  var stepL       =  0.048
  var sunkenL     = -0.042
  var surfaceDC   =  0.012
  var hoverStep   =  0.042
  var tintStepL   =  0.095
  var tintBorderL =  0.140
  var subtleStepL =  0.034
  var accentC     =  0.120
  var accentDH    =  158
  var tintC       =  0.075
  var tintBorderC =  0.115
  var brandSecondaryDH  = -30
  var brandSecondaryDL  = -0.040
  var brandSecondaryC   =  0.185
  var accentSecondaryDH =  40
  var canvasSecondaryDH = -28
  var canvasSecondaryDL =  0.040
  var canvasSecondaryDC =  0.016
  # seeds only
  surface0      at oklch(22.3% 0.095 20)
  surface1      at oklch(31.3% 0.107 20)
  surface2      at oklch(36.1% 0.107 20)
  surface3      at oklch(40.9% 0.107 20)
  text          at oklch(94.0% 0.028 24)
  textStrong    at oklch(98.0% 0.028 24)
  textMuted     at oklch(70.0% 0.028 24)
  border        at oklch(58.0% 0.028 24)
  borderSubtle  at oklch(39.5% 0.028 24)
  brandHover    at oklch(80.2% 0.175 42)
  brandSurface  at oklch(36.0% 0.075 42)
  brandBorder   at oklch(50.0% 0.115 42)
  onBrand       at oklch(16.0% 0.020 42)
  brandSecondary  at oklch(72.0% 0.185 12)
  accent        at oklch(84.0% 0.120 200)
  accentSecondary at oklch(84.0% 0.120 240)
  accentSurface at oklch(36.0% 0.075 200)
  accentBorder  at oklch(50.0% 0.115 200)
  canvasSecondary at oklch(30.5% 0.111 352)
  info          at oklch(83.0% 0.110 246)
  warning       at oklch(86.0% 0.105 77)
  danger        at oklch(78.0% 0.135 25)
  rose          at oklch(83.0% 0.115 355)
}

theme highContrast {
  # Proposed: high-contrast obsidian dark theme (WCAG AAA+ text & AA borders)
  canvas      at oklch(11.0% 0.005 261)
  brand       at oklch(92.0% 0.180 131)
  warmth      at oklch(20% 0.012 261)
  readingGray at oklch(85% 0.006 258)
  var stepL       =  0.055
  var sunkenL     = -0.030
  var surfaceDC   =  0.005
  var hoverStep   =  0.030
  var tintStepL   =  0.110
  var tintBorderL =  0.180
  var subtleStepL =  0.035
  var textC       = 12.0
  var mutedC      =  7.0
  var borderC     =  4.5
  var brandSecondaryDH  =  44
  var brandSecondaryDL  = -0.025
  var brandSecondaryC   =  0.145
  var accentSecondaryDH = -40
  var canvasSecondaryDH =  18
  var canvasSecondaryDL =  0.040
  var canvasSecondaryDC =  0.006
  # seeds only
  surface0      at oklch(8.0% 0.005 261)
  surface1      at oklch(16.5% 0.010 261)
  surface2      at oklch(22.0% 0.010 261)
  surface3      at oklch(27.5% 0.010 261)
  text          at oklch(96.0% 0.006 258)
  textStrong    at oklch(99.0% 0.006 258)
  textMuted     at oklch(76.0% 0.006 258)
  border        at oklch(60.0% 0.006 258)
  borderSubtle  at oklch(25.5% 0.006 258)
  brandHover    at oklch(95.0% 0.100 131)
  brandSurface  at oklch(22.0% 0.042 131)
  brandBorder   at oklch(40.0% 0.075 131)
  onBrand       at oklch(18.0% 0.020 131)
  brandSecondary  at oklch(89.5% 0.145 175)
  accent        at oklch(80.0% 0.105 295)
  accentSecondary at oklch(80.0% 0.105 255)
  accentSurface at oklch(22.0% 0.042 295)
  accentBorder  at oklch(40.0% 0.075 295)
  canvasSecondary at oklch(15.0% 0.011 279)
  info          at oklch(82.0% 0.110 246)
  warning       at oklch(86.0% 0.105 77)
  danger        at oklch(78.0% 0.135 25)
  rose          at oklch(82.0% 0.115 355)
}

theme light {
  # Proposed: crisp cool daylight slate theme for prefers-color-scheme: light
  canvas      at oklch(94.8% 0.014 246)
  brand       at oklch(48.0% 0.155 142)
  warmth      at oklch(88% 0.022 248)
  readingGray at oklch(40% 0.025 252)
  var stepL       = -0.036
  var sunkenL     =  0.032
  var surfaceDC   =  0.008
  var hoverStep   = -0.045
  var tintStepL   = -0.055
  var tintBorderL = -0.135
  var subtleStepL = -0.040
  var accentC     =  0.125
  var accentDH    =  155
  var tintC       =  0.050
  var tintBorderC =  0.085
  var brandSecondaryDH  =  48
  var brandSecondaryDL  = -0.020
  var brandSecondaryC   =  0.125
  var accentSecondaryDH = -44
  var canvasSecondaryDH =  24
  var canvasSecondaryDL = -0.028
  var canvasSecondaryDC =  0.012
  # seeds only
  surface0      at oklch(98.0% 0.014 248)
  surface1      at oklch(91.2% 0.022 248)
  surface2      at oklch(87.6% 0.022 248)
  surface3      at oklch(84.0% 0.022 248)
  text          at oklch(22.0% 0.025 252)
  textStrong    at oklch(14.0% 0.025 252)
  textMuted     at oklch(46.0% 0.025 252)
  border        at oklch(58.0% 0.025 252)
  borderSubtle  at oklch(83.6% 0.025 252)
  brandHover    at oklch(43.5% 0.145 142)
  brandSurface  at oklch(89.3% 0.050 142)
  brandBorder   at oklch(75.8% 0.085 142)
  onBrand       at oklch(98.0% 0.012 142)
  brandSecondary  at oklch(46.0% 0.125 190)
  accent        at oklch(46.0% 0.125 297)
  accentSecondary at oklch(46.0% 0.125 253)
  accentSurface at oklch(89.3% 0.050 297)
  accentBorder  at oklch(75.8% 0.085 297)
  canvasSecondary at oklch(92.0% 0.026 272)
  info          at oklch(47.0% 0.110 246)
  warning       at oklch(50.0% 0.105 77)
  danger        at oklch(49.0% 0.135 25)
  rose          at oklch(50.0% 0.115 355)
}

theme warm {
  # Proposed: warm antique linen & kraft-paper canvas with pine-emerald & terracotta-plum
  canvas      at oklch(89.5% 0.044 76)
  brand       at oklch(45.5% 0.150 152)
  warmth      at oklch(82% 0.056 72)
  readingGray at oklch(38% 0.032 64)
  var stepL       = -0.038
  var sunkenL     =  0.044
  var surfaceDC   =  0.012
  var hoverStep   = -0.045
  var tintStepL   = -0.055
  var tintBorderL = -0.135
  var subtleStepL = -0.040
  var accentC     =  0.125
  var accentDH    =  170
  var tintC       =  0.060
  var tintBorderC =  0.100
  var brandSecondaryDH  =  44
  var brandSecondaryDL  = -0.015
  var brandSecondaryC   =  0.120
  var accentSecondaryDH =  36
  var canvasSecondaryDH = -18
  var canvasSecondaryDL = -0.030
  var canvasSecondaryDC =  0.014
  # seeds only
  surface0      at oklch(93.9% 0.044 72)
  surface1      at oklch(85.7% 0.056 72)
  surface2      at oklch(81.9% 0.056 72)
  surface3      at oklch(78.1% 0.056 72)
  text          at oklch(22.0% 0.032 64)
  textStrong    at oklch(14.0% 0.032 64)
  textMuted     at oklch(43.0% 0.032 64)
  border        at oklch(54.0% 0.032 64)
  borderSubtle  at oklch(77.9% 0.032 64)
  brandHover    at oklch(41.0% 0.140 152)
  brandSurface  at oklch(84.0% 0.060 152)
  brandBorder   at oklch(70.5% 0.100 152)
  onBrand       at oklch(98.0% 0.012 152)
  brandSecondary  at oklch(44.0% 0.120 196)
  accent        at oklch(44.0% 0.125 322)
  accentSecondary at oklch(44.0% 0.125 358)
  accentSurface at oklch(84.0% 0.060 322)
  accentBorder  at oklch(70.5% 0.100 322)
  canvasSecondary at oklch(86.5% 0.058 54)
  info          at oklch(44.0% 0.110 246)
  warning       at oklch(46.0% 0.105 77)
  danger        at oklch(46.0% 0.135 25)
  rose          at oklch(46.0% 0.115 355)
}

theme sakura {
  # Proposed: lush cherry-blossom petal-pink canvas with crimson-cherry & matcha jade
  canvas      at oklch(88.0% 0.068 352)
  brand       at oklch(46.0% 0.195 356)
  warmth      at oklch(81% 0.082 350)
  readingGray at oklch(36% 0.038 346)
  var stepL       = -0.040
  var sunkenL     =  0.048
  var surfaceDC   =  0.014
  var hoverStep   = -0.048
  var tintStepL   = -0.058
  var tintBorderL = -0.135
  var subtleStepL = -0.040
  var accentC     =  0.115
  var accentDH    =  166
  var tintC       =  0.072
  var tintBorderC =  0.115
  var brandSecondaryDH  = -42
  var brandSecondaryDL  = -0.020
  var brandSecondaryC   =  0.175
  var accentSecondaryDH = -34
  var canvasSecondaryDH =  26
  var canvasSecondaryDL = -0.030
  var canvasSecondaryDC =  0.014
  # seeds only
  surface0      at oklch(92.8% 0.068 350)
  surface1      at oklch(84.0% 0.082 350)
  surface2      at oklch(80.0% 0.082 350)
  surface3      at oklch(76.0% 0.082 350)
  text          at oklch(20.0% 0.038 346)
  textStrong    at oklch(13.0% 0.038 346)
  textMuted     at oklch(41.0% 0.038 346)
  border        at oklch(52.0% 0.038 346)
  borderSubtle  at oklch(76.0% 0.038 346)
  brandHover    at oklch(41.2% 0.180 356)
  brandSurface  at oklch(82.2% 0.072 356)
  brandBorder   at oklch(68.7% 0.115 356)
  onBrand       at oklch(98.0% 0.012 356)
  brandSecondary  at oklch(44.0% 0.175 314)
  accent        at oklch(43.0% 0.115 162)
  accentSecondary at oklch(44.0% 0.115 128)
  accentSurface at oklch(82.2% 0.072 162)
  accentBorder  at oklch(68.7% 0.115 162)
  canvasSecondary at oklch(85.0% 0.082 16)
  info          at oklch(43.0% 0.110 246)
  warning       at oklch(45.0% 0.105 77)
  danger        at oklch(44.0% 0.135 25)
  rose          at oklch(44.0% 0.115 355)
}

theme oceanic {
  # Proposed: luminous sea-glass & coastal lagoon canvas with deep cobalt & tangerine
  canvas      at oklch(87.5% 0.064 216)
  brand       at oklch(44.5% 0.175 252)
  warmth      at oklch(80% 0.076 220)
  readingGray at oklch(36% 0.036 232)
  var stepL       = -0.040
  var sunkenL     =  0.048
  var surfaceDC   =  0.014
  var hoverStep   = -0.048
  var tintStepL   = -0.058
  var tintBorderL = -0.135
  var subtleStepL = -0.040
  var accentC     =  0.125
  var accentDH    =  158
  var tintC       =  0.068
  var tintBorderC =  0.110
  var brandSecondaryDH  = -46
  var brandSecondaryDL  =  0.010
  var brandSecondaryC   =  0.130
  var accentSecondaryDH = -34
  var canvasSecondaryDH = -28
  var canvasSecondaryDL = -0.030
  var canvasSecondaryDC =  0.014
  # seeds only
  surface0      at oklch(92.3% 0.064 220)
  surface1      at oklch(83.5% 0.078 220)
  surface2      at oklch(79.5% 0.078 220)
  surface3      at oklch(75.5% 0.078 220)
  text          at oklch(20.0% 0.036 232)
  textStrong    at oklch(13.0% 0.036 232)
  textMuted     at oklch(41.0% 0.036 232)
  border        at oklch(52.0% 0.036 232)
  borderSubtle  at oklch(75.5% 0.036 232)
  brandHover    at oklch(39.7% 0.160 252)
  brandSurface  at oklch(81.7% 0.068 252)
  brandBorder   at oklch(68.2% 0.110 252)
  onBrand       at oklch(98.0% 0.012 252)
  brandSecondary  at oklch(45.5% 0.130 206)
  accent        at oklch(44.0% 0.125 50)
  accentSecondary at oklch(44.0% 0.125 16)
  accentSurface at oklch(81.7% 0.068 50)
  accentBorder  at oklch(68.2% 0.110 50)
  canvasSecondary at oklch(84.5% 0.078 192)
  info          at oklch(42.0% 0.110 246)
  warning       at oklch(45.0% 0.105 77)
  danger        at oklch(44.0% 0.135 25)
  rose          at oklch(44.0% 0.115 355)
}

theme solarized {
  # Proposed: sunlit golden ochre parchment canvas with deep cyan-teal & magenta-rose
  canvas      at oklch(89.5% 0.078 92)
  brand       at oklch(44.0% 0.135 198)
  warmth      at oklch(82% 0.090 88)
  readingGray at oklch(38% 0.034 84)
  var stepL       = -0.040
  var sunkenL     =  0.044
  var surfaceDC   =  0.014
  var hoverStep   = -0.048
  var tintStepL   = -0.058
  var tintBorderL = -0.135
  var subtleStepL = -0.040
  var accentC     =  0.130
  var accentDH    =  152
  var tintC       =  0.068
  var tintBorderC =  0.110
  var brandSecondaryDH  =  46
  var brandSecondaryDL  = -0.010
  var brandSecondaryC   =  0.135
  var accentSecondaryDH = -42
  var canvasSecondaryDH = -22
  var canvasSecondaryDL = -0.030
  var canvasSecondaryDC =  0.014
  # seeds only
  surface0      at oklch(93.9% 0.078 88)
  surface1      at oklch(85.5% 0.092 88)
  surface2      at oklch(81.5% 0.092 88)
  surface3      at oklch(77.5% 0.092 88)
  text          at oklch(21.0% 0.034 84)
  textStrong    at oklch(14.0% 0.034 84)
  textMuted     at oklch(42.0% 0.034 84)
  border        at oklch(53.0% 0.034 84)
  borderSubtle  at oklch(77.5% 0.034 84)
  brandHover    at oklch(39.2% 0.120 198)
  brandSurface  at oklch(83.7% 0.068 198)
  brandBorder   at oklch(70.2% 0.110 198)
  onBrand       at oklch(98.0% 0.012 198)
  brandSecondary  at oklch(43.0% 0.135 244)
  accent        at oklch(44.0% 0.130 350)
  accentSecondary at oklch(44.0% 0.130 308)
  accentSurface at oklch(83.7% 0.068 350)
  accentBorder  at oklch(70.2% 0.110 350)
  canvasSecondary at oklch(86.5% 0.092 66)
  info          at oklch(43.0% 0.110 246)
  warning       at oklch(45.0% 0.105 77)
  danger        at oklch(44.0% 0.135 25)
  rose          at oklch(45.0% 0.115 355)
}

theme lavender {
  # Proposed: dreamy wisteria-lilac canvas with royal amethyst & warm olive-gold
  canvas      at oklch(87.0% 0.070 294)
  brand       at oklch(44.0% 0.205 288)
  warmth      at oklch(80% 0.084 292)
  readingGray at oklch(36% 0.040 288)
  var stepL       = -0.040
  var sunkenL     =  0.048
  var surfaceDC   =  0.014
  var hoverStep   = -0.048
  var tintStepL   = -0.058
  var tintBorderL = -0.135
  var subtleStepL = -0.040
  var accentC     =  0.095
  var accentDH    =  164
  var tintC       =  0.072
  var tintBorderC =  0.115
  var brandSecondaryDH  =  44
  var brandSecondaryDL  =  0.000
  var brandSecondaryC   =  0.185
  var accentSecondaryDH = -36
  var canvasSecondaryDH = -26
  var canvasSecondaryDL = -0.030
  var canvasSecondaryDC =  0.014
  # seeds only
  surface0      at oklch(91.8% 0.070 292)
  surface1      at oklch(83.0% 0.084 292)
  surface2      at oklch(79.0% 0.084 292)
  surface3      at oklch(75.0% 0.084 292)
  text          at oklch(20.0% 0.040 288)
  textStrong    at oklch(13.0% 0.040 288)
  textMuted     at oklch(41.0% 0.040 288)
  border        at oklch(52.0% 0.040 288)
  borderSubtle  at oklch(75.0% 0.040 288)
  brandHover    at oklch(39.2% 0.190 288)
  brandSurface  at oklch(81.2% 0.072 288)
  brandBorder   at oklch(67.7% 0.115 288)
  onBrand       at oklch(98.0% 0.012 288)
  brandSecondary  at oklch(44.0% 0.185 332)
  accent        at oklch(43.0% 0.095 92)
  accentSecondary at oklch(43.0% 0.095 56)
  accentSurface at oklch(81.2% 0.072 92)
  accentBorder  at oklch(67.7% 0.115 92)
  canvasSecondary at oklch(84.0% 0.084 266)
  info          at oklch(42.0% 0.110 246)
  warning       at oklch(45.0% 0.105 77)
  danger        at oklch(44.0% 0.135 25)
  rose          at oklch(44.0% 0.115 355)
}

solver gauss-newton iterations 200 tolerance 1e-6`,

  preview: {
    html: `<div class="bar">
  <div>
    <h2>GitScope</h2>
    <span class="muted">Understand every change — ThemeCAD solved palette</span>
  </div>
  <div>
    <span class="pill">main</span>
    <span class="pill accent">lab</span>
  </div>
</div>
<p>
  Body text on <code>canvas</code> with
  <span class="muted">secondary captions in <code>textMuted</code></span> and an
  <a href="#">interactive link</a>.
</p>
<div class="card">
  <b>surface1</b> — dock panel body
  <div class="card">
    <b>surface2</b> — elevated control / hover state
    <div class="card"><b>surface3</b> — active toolbar step</div>
  </div>
</div>
<div class="actions">
  <span class="btn">Commit changes</span>
  <span class="btn secondary">Compare branches</span>
</div>
<div class="lanes">
  <span class="lane info">info / lane 3</span>
  <span class="lane warning">warning / lane 4</span>
  <span class="lane danger">danger / conflict</span>
  <span class="lane rose">rose / lane 5</span>
</div>`,
    css: `body {
  margin: 0;
  padding: 20px;
  font: 13px/1.5 Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  background: var(--color-canvas, #101319);
  color: var(--color-text, #dce1e8);
}
h2 { margin: 0 0 6px; font-size: 18px; color: var(--color-text-strong, #eef2f7); }
code {
  font-family: "Cascadia Code", "SFMono-Regular", Consolas, monospace;
  background: var(--color-surface-0, #0e1218);
  border: 1px solid var(--color-border-subtle, #292e38);
  border-radius: 4px;
  padding: 1px 5px;
}
.muted { color: var(--color-text-muted, #7e899b); }
a { color: var(--color-info, #70c6ff); text-decoration: none; }
a:hover { text-decoration: underline; }
.bar {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  padding: 10px 14px; margin-bottom: 14px; border-radius: 8px;
  background: var(--color-surface-1, #171b23);
  border: 1px solid var(--color-border-subtle, #292e38);
}
.pill {
  display: inline-flex; align-items: center; gap: 6px; padding: 3px 9px;
  border-radius: 999px; font-size: 11px; font-weight: 600;
  background: var(--color-brand-surface, #22301b);
  border: 1px solid var(--color-brand-border, #496535);
  color: var(--color-brand, #b5f477);
}
.pill.accent {
  background: var(--color-accent-surface, #2b263d);
  border-color: var(--color-accent-border, #443b5b);
  color: var(--color-accent, #b69bff);
}
.card {
  background: var(--color-surface-1, #171b23);
  border: 1px solid var(--color-border, #5a626e);
  border-radius: 8px; padding: 12px; margin: 12px 0;
}
.card .card { background: var(--color-surface-2, #232a36); border-color: var(--color-border-subtle, #292e38); }
.card .card .card { background: var(--color-surface-3, #303743); }
.actions { display: flex; flex-wrap: wrap; gap: 8px; margin: 12px 0; }
.btn {
  display: inline-block; background: var(--color-brand, #b5f477);
  color: var(--color-on-brand, #182110); border: 1px solid var(--color-brand, #b5f477);
  border-radius: 6px; padding: 7px 13px; font-weight: 600; cursor: pointer;
}
.btn:hover { background: var(--color-brand-hover, #c6ff90); }
.btn.secondary {
  background: var(--color-surface-2, #20252f); color: var(--color-text, #dce1e8);
  border-color: var(--color-border, #5a626e);
}
.lanes { display: flex; gap: 10px; flex-wrap: wrap; margin-top: 10px; }
.lane {
  font-size: 11px; font-weight: 600; padding: 3px 8px; border-radius: 4px;
  background: var(--color-surface-0, #0e1218); border: 1px solid var(--color-border-subtle, #292e38);
}
.lane.info { color: var(--color-info, #70c6ff); }
.lane.warning { color: var(--color-warning, #f5b851); }
.lane.danger { color: var(--color-danger, #ff7b72); }
.lane.rose { color: var(--color-rose, #fb92bc); }`,
  },

  doc: {
    summary: `- **Files scanned:** \`src/style.css\` (4,935 lines) plus TSX colour audit (\`src/Graph.tsx\`, \`src/Editor.tsx\`)
- **Literals found:** 671 colour occurrences (378 distinct opaque RGBs, 60 alpha colours, 13 \`transparent\`, 1 \`currentColor\`)
- **Distinct OKLab clusters (ΔE_ok <= 0.02):** 103 opaque clusters distilled into 22 semantic tokens
- **Themes:** 1 observed (\`dark\`), 12 proposed (\`synthwave\`, \`cyberAmber\`, \`nordic\`, \`emerald\`, \`crimson\`, \`highContrast\`, \`light\`, \`warm\`, \`sakura\`, \`oceanic\`, \`solarized\`, \`lavender\`)
- **Accessibility findings:** 2 contrast floor upgrades (\`border\` from 1.36:1 to >=3:1; muted/placeholder text floor raised to >=4.5:1 AA)`,
    replacements: `Import \`./tokens.css\` before \`./style.css\`, map legacy \`--green\`, \`--violet\`, \`--muted\`, \`--border\`, \`--panel\` aliases to \`--color-*\`, and replace hardcoded surface/text/accent literals in \`style.css\`, \`Graph.tsx\`, and \`Editor.tsx\`.`,
    plumbing: `Set \`data-theme\` on \`<html>\` (\`dark\`, \`synthwave\`, \`cyberAmber\`, \`nordic\`, \`emerald\`, \`crimson\`, \`highContrast\`, \`light\`, \`warm\`, \`sakura\`, \`oceanic\`, \`solarized\`, \`lavender\`, or omit for \`prefers-color-scheme\`), persist to \`localStorage['gitscope:theme']\`, and sync \`<meta name="theme-color">\` and Monaco Editor theme.`,
    alpha: `Replace hardcoded \`rgba(181,244,119,a)\` and \`rgba(182,155,255,a)\` overlays with \`color-mix(in oklch, var(--color-brand) <pct>%, transparent)\` and \`color-mix(in oklch, var(--color-accent) <pct>%, transparent)\`.`,
    skip: `Elevation drop shadows, \`transparent\`, and \`currentColor\` are preserved as non-palette plumbing.`,
    order: `1. Solve \`src/theme.themecad.js\` via \`.themecad/themecad.mjs\` to emit \`src/tokens.css\` 2. Import \`tokens.css\` in \`style.css\` 3. Wire \`theme.ts\` switcher & Monaco/Graph sync 4. Verify tests and build.`,
    findings: `- **Border contrast floor:** Original \`--border: #292e38\` on \`#101319\` measured 1.36:1 (< 3:1 WCAG UI floor). Solved \`--color-border\` satisfies >=3.0:1 while \`--color-border-subtle\` preserves soft panel dividers.
- **Chromatic backgrounds solved for contrast:** Companion dark themes span rich jewel/earthy mid-dark canvases (L 26.5%–31.5%, C 0.07–0.115) and companion light themes span atmospheric tinted paper/pastel canvases (L 87%–89.5%, C 0.044–0.078), with ThemeCAD solving all text, border, and semantic contrast floors automatically.
- **Proposed themes:** 12 companion dark & light themes were added beyond the observed \`dark\` stylesheet, all solved from the same OKLab constraint graph by \`themecad.mjs\`.`,
    inventory: `671 colour literals in \`src/style.css\` clustered into 103 OKLab clusters (ΔE_ok <= 0.02): slate-blue canvas/surfaces (H~261°), neutral reading grays (H~258°), signature lime brand (#b5f477, H=131°), complementary violet accent (#b69bff, H=295°, dH=164°), and semantic/graph lanes (blue 246°, amber 77°, coral 25°, rose 355°).`,
    tokenMap: `22 exported tokens: \`canvas\`, \`brand\`, \`surface0..3\`, \`text\`, \`textStrong\`, \`textMuted\`, \`border\`, \`borderSubtle\`, \`brandHover\`, \`brandSurface\`, \`brandBorder\`, \`onBrand\`, \`accent\`, \`accentSurface\`, \`accentBorder\`, \`info\`, \`warning\`, \`danger\`, \`rose\`.`,
    relations: `Even lightness ramp (\`dL = stepL\`), orientation-locked surface & text hue/chroma, per-theme complementary/split-complementary \`dH brand accent = accentDH\`, per-theme \`accentC\`/\`tintC\`/\`tintBorderC\`, and WCAG contrast floors (\`text >= 7\`, \`textStrong >= 10\`, \`textMuted = 4.5\`, \`border = 3\`, \`onBrand >= 4.5\`, semantic \`>= 4.5\`).`,
    expected: `Emits \`src/tokens.css\` directly via \`node .themecad/themecad.mjs solve src/theme.themecad.js --strict --json\` with \`ok: true\` and \`unmetCount: 0\`.`,
  },
};
