export default {
  project: "GitScope",

  output: {
    css: "tokens.css",
    prefix: "color-",
    format: "oklch",
    scope: ":root",
    switchMode: ["media", "attribute"],
    defaultTheme: "dark",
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
var accentC     =  0.105  shared      # complementary accent chroma shared across all themes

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
point accent        at oklch(75.3% 0.105 295)  derived label "accent"
point accentSurface at oklch(28.1% 0.042 295)  derived label "accent-surface"
point accentBorder  at oklch(42.1% 0.075 295)  derived label "accent-border"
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
contrast textMuted canvas  >= mutedC         note "AA secondary text"
contrast border canvas     >= borderC        note "WCAG UI border floor (original #292e38 was 1.36:1)"
dL surface2 borderSubtle   = subtleStepL     note "subtle panel divider hairline"
distance canvas textMuted  -> min weight 0.05
distance canvas border     -> min weight 0.05

# ---- brand family -------------------------------------------------------
lock H brand brandHover brandSurface brandBorder onBrand
dL brand brandHover = hoverStep
C brandHover <= 0.25
C brandSurface = 0.042
dL canvas brandSurface = tintStepL
C brandBorder = 0.075
dL brandSurface brandBorder = tintBorderL
C onBrand = 0.020
contrast onBrand brand >= 4.5                note "primary button label on brand fill"

# ---- accent (complementary) family --------------------------------------
dH brand accent = 164                        note "measured 164 deg from brand (#b5f477 -> #b69bff)"
C accent = accentC
contrast accent canvas >= 4.5                note "AA complementary accent legibility"
lock H accent accentSurface accentBorder
C accentSurface = 0.042
dL canvas accentSurface = tintStepL
C accentBorder = 0.075
dL accentSurface accentBorder = tintBorderL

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
  # Proposed: vibrant retro-futuristic plum, hot magenta & electric mint
  canvas      at oklch(17.5% 0.042 298)
  brand       at oklch(74.0% 0.240 344)
  warmth      at oklch(28% 0.055 296)
  readingGray at oklch(76% 0.032 302)
  var stepL       =  0.048
  var sunkenL     = -0.025
  var surfaceDC   =  0.014
  var hoverStep   =  0.045
  var tintStepL   =  0.105
  var tintBorderL =  0.150
  var subtleStepL =  0.032
  # seeds only
  surface0      at oklch(15.0% 0.042 296)
  surface1      at oklch(22.3% 0.056 296)
  surface2      at oklch(27.1% 0.056 296)
  surface3      at oklch(31.9% 0.056 296)
  text          at oklch(93.0% 0.032 302)
  textStrong    at oklch(97.0% 0.032 302)
  textMuted     at oklch(66.0% 0.032 302)
  border        at oklch(52.0% 0.032 302)
  borderSubtle  at oklch(30.3% 0.032 302)
  brandHover    at oklch(78.5% 0.200 344)
  brandSurface  at oklch(28.0% 0.042 344)
  brandBorder   at oklch(43.0% 0.075 344)
  onBrand       at oklch(18.0% 0.020 344)
  accent        at oklch(84.0% 0.105 148)
  accentSurface at oklch(28.0% 0.042 148)
  accentBorder  at oklch(43.0% 0.075 148)
  info          at oklch(82.0% 0.110 246)
  warning       at oklch(85.0% 0.105 77)
  danger        at oklch(74.0% 0.135 25)
  rose          at oklch(80.0% 0.115 355)
}

theme cyberAmber {
  # Proposed: molten amber gold & electric cobalt on warm espresso
  canvas      at oklch(17.2% 0.022 52)
  brand       at oklch(83.5% 0.172 82)
  warmth      at oklch(27% 0.032 55)
  readingGray at oklch(74% 0.024 65)
  var stepL       =  0.046
  var sunkenL     = -0.024
  var surfaceDC   =  0.010
  var hoverStep   =  0.035
  var tintStepL   =  0.095
  var tintBorderL =  0.145
  var subtleStepL =  0.032
  # seeds only
  surface0      at oklch(14.8% 0.022 55)
  surface1      at oklch(21.8% 0.032 55)
  surface2      at oklch(26.4% 0.032 55)
  surface3      at oklch(31.0% 0.032 55)
  text          at oklch(93.0% 0.024 65)
  textStrong    at oklch(97.0% 0.024 65)
  textMuted     at oklch(66.0% 0.024 65)
  border        at oklch(51.0% 0.024 65)
  borderSubtle  at oklch(29.6% 0.024 65)
  brandHover    at oklch(87.0% 0.165 82)
  brandSurface  at oklch(26.7% 0.042 82)
  brandBorder   at oklch(41.2% 0.075 82)
  onBrand       at oklch(18.0% 0.020 82)
  accent        at oklch(76.0% 0.105 246)
  accentSurface at oklch(26.7% 0.042 246)
  accentBorder  at oklch(41.2% 0.075 246)
  info          at oklch(79.0% 0.110 246)
  warning       at oklch(85.0% 0.105 77)
  danger        at oklch(73.0% 0.135 25)
  rose          at oklch(79.0% 0.115 355)
}

theme nordic {
  # Proposed: arctic fjord blue-steel with luminous glacier cyan & coral
  canvas      at oklch(21.5% 0.030 238)
  brand       at oklch(82.5% 0.130 206)
  warmth      at oklch(31% 0.038 236)
  readingGray at oklch(76% 0.024 232)
  var stepL       =  0.045
  var sunkenL     = -0.026
  var surfaceDC   =  0.008
  var hoverStep   =  0.038
  var tintStepL   =  0.090
  var tintBorderL =  0.140
  var subtleStepL =  0.032
  # seeds only
  surface0      at oklch(18.9% 0.030 236)
  surface1      at oklch(26.0% 0.038 236)
  surface2      at oklch(30.5% 0.038 236)
  surface3      at oklch(35.0% 0.038 236)
  text          at oklch(93.0% 0.024 232)
  textStrong    at oklch(97.0% 0.024 232)
  textMuted     at oklch(68.0% 0.024 232)
  border        at oklch(54.0% 0.024 232)
  borderSubtle  at oklch(33.7% 0.024 232)
  brandHover    at oklch(86.3% 0.120 206)
  brandSurface  at oklch(30.5% 0.042 206)
  brandBorder   at oklch(44.5% 0.075 206)
  onBrand       at oklch(18.0% 0.020 206)
  accent        at oklch(79.0% 0.105 10)
  accentSurface at oklch(30.5% 0.042 10)
  accentBorder  at oklch(44.5% 0.075 10)
  info          at oklch(81.0% 0.110 246)
  warning       at oklch(84.0% 0.105 77)
  danger        at oklch(75.0% 0.135 25)
  rose          at oklch(80.0% 0.115 355)
}

theme emerald {
  # Proposed: botanical deep pine canopy with luminous jade & orchid
  canvas      at oklch(18.0% 0.032 160)
  brand       at oklch(84.0% 0.165 158)
  warmth      at oklch(28% 0.042 162)
  readingGray at oklch(74% 0.022 158)
  var stepL       =  0.046
  var sunkenL     = -0.024
  var surfaceDC   =  0.010
  var hoverStep   =  0.035
  var tintStepL   =  0.095
  var tintBorderL =  0.145
  var subtleStepL =  0.032
  # seeds only
  surface0      at oklch(15.6% 0.032 162)
  surface1      at oklch(22.6% 0.042 162)
  surface2      at oklch(27.2% 0.042 162)
  surface3      at oklch(31.8% 0.042 162)
  text          at oklch(92.0% 0.022 158)
  textStrong    at oklch(96.0% 0.022 158)
  textMuted     at oklch(66.0% 0.022 158)
  border        at oklch(51.0% 0.022 158)
  borderSubtle  at oklch(30.4% 0.022 158)
  brandHover    at oklch(87.5% 0.145 158)
  brandSurface  at oklch(27.5% 0.042 158)
  brandBorder   at oklch(42.0% 0.075 158)
  onBrand       at oklch(18.0% 0.020 158)
  accent        at oklch(78.0% 0.105 322)
  accentSurface at oklch(27.5% 0.042 322)
  accentBorder  at oklch(42.0% 0.075 322)
  info          at oklch(80.0% 0.110 246)
  warning       at oklch(84.0% 0.105 77)
  danger        at oklch(74.0% 0.135 25)
  rose          at oklch(79.0% 0.115 355)
}

theme crimson {
  # Proposed: volcanic dark garnet with blazing vermilion & electric aqua
  canvas      at oklch(17.5% 0.032 18)
  brand       at oklch(72.5% 0.200 28)
  warmth      at oklch(28% 0.042 16)
  readingGray at oklch(74% 0.024 22)
  var stepL       =  0.046
  var sunkenL     = -0.024
  var surfaceDC   =  0.010
  var hoverStep   =  0.045
  var tintStepL   =  0.095
  var tintBorderL =  0.145
  var subtleStepL =  0.032
  # seeds only
  surface0      at oklch(15.1% 0.032 16)
  surface1      at oklch(22.1% 0.042 16)
  surface2      at oklch(26.7% 0.042 16)
  surface3      at oklch(31.3% 0.042 16)
  text          at oklch(93.0% 0.024 22)
  textStrong    at oklch(97.0% 0.024 22)
  textMuted     at oklch(66.0% 0.024 22)
  border        at oklch(51.0% 0.024 22)
  borderSubtle  at oklch(29.9% 0.024 22)
  brandHover    at oklch(77.0% 0.165 28)
  brandSurface  at oklch(27.0% 0.042 28)
  brandBorder   at oklch(41.5% 0.075 28)
  onBrand       at oklch(18.0% 0.020 28)
  accent        at oklch(82.0% 0.105 192)
  accentSurface at oklch(27.0% 0.042 192)
  accentBorder  at oklch(41.5% 0.075 192)
  info          at oklch(80.0% 0.110 246)
  warning       at oklch(84.0% 0.105 77)
  danger        at oklch(75.0% 0.135 25)
  rose          at oklch(80.0% 0.115 355)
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
  accent        at oklch(80.0% 0.105 295)
  accentSurface at oklch(22.0% 0.042 295)
  accentBorder  at oklch(40.0% 0.075 295)
  info          at oklch(82.0% 0.110 246)
  warning       at oklch(86.0% 0.105 77)
  danger        at oklch(78.0% 0.135 25)
  rose          at oklch(82.0% 0.115 355)
}

theme light {
  # Proposed: daylight slate theme for prefers-color-scheme: light
  canvas      at oklch(97.8% 0.004 255)
  brand       at oklch(51.5% 0.145 135)
  warmth      at oklch(90% 0.010 255)
  readingGray at oklch(45% 0.018 258)
  var stepL       = -0.034
  var sunkenL     =  0.014
  var surfaceDC   =  0.006
  var hoverStep   = -0.045
  var tintStepL   = -0.055
  var tintBorderL = -0.140
  var subtleStepL = -0.042
  # seeds only
  surface0      at oklch(99.2% 0.004 255)
  surface1      at oklch(94.4% 0.010 255)
  surface2      at oklch(91.0% 0.010 255)
  surface3      at oklch(87.6% 0.010 255)
  text          at oklch(24.0% 0.018 258)
  textStrong    at oklch(16.0% 0.018 258)
  textMuted     at oklch(48.0% 0.018 258)
  border        at oklch(60.0% 0.018 258)
  borderSubtle  at oklch(86.8% 0.018 258)
  brandHover    at oklch(47.0% 0.135 135)
  brandSurface  at oklch(92.3% 0.042 135)
  brandBorder   at oklch(78.3% 0.075 135)
  onBrand       at oklch(98.0% 0.012 135)
  accent        at oklch(48.0% 0.105 299)
  accentSurface at oklch(92.3% 0.042 299)
  accentBorder  at oklch(78.3% 0.075 299)
  info          at oklch(49.0% 0.110 246)
  warning       at oklch(53.0% 0.105 77)
  danger        at oklch(51.0% 0.135 25)
  rose          at oklch(52.0% 0.115 355)
}

theme warm {
  # Proposed: warm studio paper light theme
  canvas      at oklch(97.2% 0.009 85)
  brand       at oklch(49.5% 0.135 138)
  warmth      at oklch(90% 0.018 82)
  readingGray at oklch(42% 0.016 72)
  var stepL       = -0.034
  var sunkenL     =  0.016
  var surfaceDC   =  0.007
  var hoverStep   = -0.045
  var tintStepL   = -0.055
  var tintBorderL = -0.140
  var subtleStepL = -0.042
  # seeds only
  surface0      at oklch(98.8% 0.009 82)
  surface1      at oklch(93.8% 0.016 82)
  surface2      at oklch(90.4% 0.016 82)
  surface3      at oklch(87.0% 0.016 82)
  text          at oklch(25.0% 0.016 72)
  textStrong    at oklch(17.0% 0.016 72)
  textMuted     at oklch(48.0% 0.016 72)
  border        at oklch(60.0% 0.016 72)
  borderSubtle  at oklch(86.2% 0.016 72)
  brandHover    at oklch(45.0% 0.130 138)
  brandSurface  at oklch(91.7% 0.042 138)
  brandBorder   at oklch(77.7% 0.075 138)
  onBrand       at oklch(98.0% 0.012 138)
  accent        at oklch(48.0% 0.105 302)
  accentSurface at oklch(91.7% 0.042 302)
  accentBorder  at oklch(77.7% 0.075 302)
  info          at oklch(48.0% 0.110 246)
  warning       at oklch(52.0% 0.105 77)
  danger        at oklch(51.0% 0.135 25)
  rose          at oklch(52.0% 0.115 355)
}

theme sakura {
  # Proposed: Japanese blossom blush canvas with rich cherry-rose & jade
  canvas      at oklch(96.8% 0.022 352)
  brand       at oklch(51.0% 0.195 354)
  warmth      at oklch(90% 0.032 350)
  readingGray at oklch(42% 0.024 345)
  var stepL       = -0.036
  var sunkenL     =  0.016
  var surfaceDC   =  0.012
  var hoverStep   = -0.048
  var tintStepL   = -0.060
  var tintBorderL = -0.140
  var subtleStepL = -0.042
  # seeds only
  surface0      at oklch(98.4% 0.018 350)
  surface1      at oklch(93.2% 0.034 350)
  surface2      at oklch(89.6% 0.034 350)
  surface3      at oklch(86.0% 0.034 350)
  text          at oklch(24.0% 0.024 345)
  textStrong    at oklch(16.0% 0.024 345)
  textMuted     at oklch(47.0% 0.024 345)
  border        at oklch(59.0% 0.024 345)
  borderSubtle  at oklch(85.4% 0.024 345)
  brandHover    at oklch(46.2% 0.180 354)
  brandSurface  at oklch(90.8% 0.042 354)
  brandBorder   at oklch(76.8% 0.075 354)
  onBrand       at oklch(98.0% 0.012 354)
  accent        at oklch(49.0% 0.105 158)
  accentSurface at oklch(90.8% 0.042 158)
  accentBorder  at oklch(76.8% 0.075 158)
  info          at oklch(48.0% 0.110 246)
  warning       at oklch(52.0% 0.105 77)
  danger        at oklch(50.0% 0.135 25)
  rose          at oklch(50.0% 0.115 355)
}

theme oceanic {
  # Proposed: airy coastal sky canvas with vivid cerulean & tangerine
  canvas      at oklch(96.6% 0.020 224)
  brand       at oklch(49.5% 0.175 248)
  warmth      at oklch(90% 0.030 226)
  readingGray at oklch(42% 0.025 236)
  var stepL       = -0.036
  var sunkenL     =  0.016
  var surfaceDC   =  0.012
  var hoverStep   = -0.048
  var tintStepL   = -0.060
  var tintBorderL = -0.140
  var subtleStepL = -0.042
  # seeds only
  surface0      at oklch(98.2% 0.016 226)
  surface1      at oklch(93.0% 0.032 226)
  surface2      at oklch(89.4% 0.032 226)
  surface3      at oklch(85.8% 0.032 226)
  text          at oklch(24.0% 0.025 236)
  textStrong    at oklch(16.0% 0.025 236)
  textMuted     at oklch(47.0% 0.025 236)
  border        at oklch(59.0% 0.025 236)
  borderSubtle  at oklch(85.2% 0.025 236)
  brandHover    at oklch(44.7% 0.165 248)
  brandSurface  at oklch(90.6% 0.042 248)
  brandBorder   at oklch(76.6% 0.075 248)
  onBrand       at oklch(98.0% 0.012 248)
  accent        at oklch(51.0% 0.105 52)
  accentSurface at oklch(90.6% 0.042 52)
  accentBorder  at oklch(76.6% 0.075 52)
  info          at oklch(47.0% 0.110 246)
  warning       at oklch(52.0% 0.105 77)
  danger        at oklch(50.0% 0.135 25)
  rose          at oklch(51.0% 0.115 355)
}

theme solarized {
  # Proposed: sunlit golden parchment with vivid teal & crimson-magenta
  canvas      at oklch(96.0% 0.028 92)
  brand       at oklch(49.0% 0.125 194)
  warmth      at oklch(89% 0.038 90)
  readingGray at oklch(42% 0.022 85)
  var stepL       = -0.038
  var sunkenL     =  0.020
  var surfaceDC   =  0.012
  var hoverStep   = -0.048
  var tintStepL   = -0.060
  var tintBorderL = -0.140
  var subtleStepL = -0.042
  # seeds only
  surface0      at oklch(98.0% 0.022 90)
  surface1      at oklch(92.2% 0.040 90)
  surface2      at oklch(88.4% 0.040 90)
  surface3      at oklch(84.6% 0.040 90)
  text          at oklch(24.0% 0.022 85)
  textStrong    at oklch(17.0% 0.022 85)
  textMuted     at oklch(46.0% 0.022 85)
  border        at oklch(58.0% 0.022 85)
  borderSubtle  at oklch(84.2% 0.022 85)
  brandHover    at oklch(44.2% 0.115 194)
  brandSurface  at oklch(90.0% 0.042 194)
  brandBorder   at oklch(76.0% 0.075 194)
  onBrand       at oklch(98.0% 0.012 194)
  accent        at oklch(49.0% 0.105 358)
  accentSurface at oklch(90.0% 0.042 358)
  accentBorder  at oklch(76.0% 0.075 358)
  info          at oklch(47.0% 0.110 246)
  warning       at oklch(51.0% 0.105 77)
  danger        at oklch(49.0% 0.135 25)
  rose          at oklch(50.0% 0.115 355)
}

theme lavender {
  # Proposed: dreamy lilac canvas with royal violet & warm chartreuse
  canvas      at oklch(96.6% 0.024 294)
  brand       at oklch(47.5% 0.195 288)
  warmth      at oklch(90% 0.034 292)
  readingGray at oklch(42% 0.025 288)
  var stepL       = -0.036
  var sunkenL     =  0.016
  var surfaceDC   =  0.012
  var hoverStep   = -0.048
  var tintStepL   = -0.060
  var tintBorderL = -0.140
  var subtleStepL = -0.042
  # seeds only
  surface0      at oklch(98.2% 0.018 292)
  surface1      at oklch(93.0% 0.036 292)
  surface2      at oklch(89.4% 0.036 292)
  surface3      at oklch(85.8% 0.036 292)
  text          at oklch(24.0% 0.025 288)
  textStrong    at oklch(16.0% 0.025 288)
  textMuted     at oklch(47.0% 0.025 288)
  border        at oklch(59.0% 0.025 288)
  borderSubtle  at oklch(85.2% 0.025 288)
  brandHover    at oklch(42.7% 0.180 288)
  brandSurface  at oklch(90.6% 0.042 288)
  brandBorder   at oklch(76.6% 0.075 288)
  onBrand       at oklch(98.0% 0.012 288)
  accent        at oklch(51.0% 0.105 92)
  accentSurface at oklch(90.6% 0.042 92)
  accentBorder  at oklch(76.6% 0.075 92)
  info          at oklch(48.0% 0.110 246)
  warning       at oklch(52.0% 0.105 77)
  danger        at oklch(50.0% 0.135 25)
  rose          at oklch(51.0% 0.115 355)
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
- **Near-neutral hue orientation:** \`canvas\` and \`text\` have \`C < 0.02\` in neutral themes; hue is anchored via \`warmth\` and \`readingGray\` orientation points.
- **Proposed themes:** 12 companion dark & light themes were added beyond the observed \`dark\` stylesheet, all solved from the same OKLab constraint graph by \`themecad.mjs\`.`,
    inventory: `671 colour literals in \`src/style.css\` clustered into 103 OKLab clusters (ΔE_ok <= 0.02): slate-blue canvas/surfaces (H~261°), neutral reading grays (H~258°), signature lime brand (#b5f477, H=131°), complementary violet accent (#b69bff, H=295°, dH=164°), and semantic/graph lanes (blue 246°, amber 77°, coral 25°, rose 355°).`,
    tokenMap: `22 exported tokens: \`canvas\`, \`brand\`, \`surface0..3\`, \`text\`, \`textStrong\`, \`textMuted\`, \`border\`, \`borderSubtle\`, \`brandHover\`, \`brandSurface\`, \`brandBorder\`, \`onBrand\`, \`accent\`, \`accentSurface\`, \`accentBorder\`, \`info\`, \`warning\`, \`danger\`, \`rose\`.`,
    relations: `Even lightness ramp (\`dL = stepL\`), orientation-locked surface & text hue/chroma, near-complementary \`dH brand accent = 164\`, shared \`accentC\`, and WCAG contrast floors (\`text >= 7\`, \`textStrong >= 10\`, \`textMuted >= 4.5\`, \`border >= 3\`, \`onBrand >= 4.5\`, semantic \`>= 4.5\`).`,
    expected: `Emits \`src/tokens.css\` directly via \`node .themecad/themecad.mjs solve src/theme.themecad.js --strict --json\` with \`ok: true\` and \`unmetCount: 0\`.`,
  },
};
