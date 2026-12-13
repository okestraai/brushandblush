/* GENERATED from tailwind-preset.ts by scripts/build-tokens.mjs. Do not edit by hand. */
module.exports = {
  "content": [],
  "theme": {
    "screens": {
      "sm": "640px",
      "md": "768px",
      "lg": "1024px",
      "xl": "1280px"
    },
    "extend": {
      "colors": {
        "bg": "rgb(var(--bb-color-bg) / <alpha-value>)",
        "surface": "rgb(var(--bb-color-surface) / <alpha-value>)",
        "surface-2": "rgb(var(--bb-color-surface-2) / <alpha-value>)",
        "ink": "rgb(var(--bb-color-ink) / <alpha-value>)",
        "ink-muted": "rgb(var(--bb-color-ink-muted) / <alpha-value>)",
        "line": "rgb(var(--bb-color-line) / <alpha-value>)",
        "line-strong": "rgb(var(--bb-color-line-strong) / <alpha-value>)",
        "primary": "rgb(var(--bb-color-primary) / <alpha-value>)",
        "primary-hover": "rgb(var(--bb-color-primary-hover) / <alpha-value>)",
        "primary-ink": "rgb(var(--bb-color-primary-ink) / <alpha-value>)",
        "primary-soft": "rgb(var(--bb-color-primary-soft) / <alpha-value>)",
        "accent": "rgb(var(--bb-color-accent) / <alpha-value>)",
        "accent-ink": "rgb(var(--bb-color-accent-ink) / <alpha-value>)",
        "success": "rgb(var(--bb-color-success) / <alpha-value>)",
        "warning": "rgb(var(--bb-color-warning) / <alpha-value>)",
        "danger": "rgb(var(--bb-color-danger) / <alpha-value>)",
        "info": "rgb(var(--bb-color-info) / <alpha-value>)",
        "focus": "rgb(var(--bb-color-focus) / <alpha-value>)",
        "overlay": "rgb(var(--bb-color-overlay) / <alpha-value>)"
      },
      "ringColor": {
        "DEFAULT": "rgb(var(--bb-color-focus) / <alpha-value>)"
      },
      "fontFamily": {
        "display": [
          "var(--bb-font-display)"
        ],
        "body": [
          "var(--bb-font-body)"
        ],
        "sans": [
          "var(--bb-font-body)"
        ]
      },
      "fontSize": {
        "micro": [
          "0.75rem",
          {
            "lineHeight": "1rem"
          }
        ],
        "small": [
          "0.875rem",
          {
            "lineHeight": "1.25rem"
          }
        ],
        "body": [
          "1rem",
          {
            "lineHeight": "1.5rem"
          }
        ],
        "lead": [
          "1.125rem",
          {
            "lineHeight": "1.75rem"
          }
        ],
        "h3": [
          "1.125rem",
          {
            "lineHeight": "1.5rem"
          }
        ],
        "h2": [
          "1.375rem",
          {
            "lineHeight": "1.2"
          }
        ],
        "h1": [
          "1.75rem",
          {
            "lineHeight": "1.15"
          }
        ],
        "display": [
          "2rem",
          {
            "lineHeight": "1.05"
          }
        ]
      },
      "borderRadius": {
        "card": "var(--bb-radius-card)",
        "control": "var(--bb-radius-control)",
        "chip": "var(--bb-radius-chip)",
        "sheet": "var(--bb-radius-sheet)"
      },
      "boxShadow": {
        "card": "0 1px 2px rgb(42 31 45 / 0.06), 0 2px 8px rgb(42 31 45 / 0.06)",
        "raised": "0 4px 16px rgb(42 31 45 / 0.12)",
        "sheet": "0 -8px 32px rgb(42 31 45 / 0.18)"
      },
      "minHeight": {
        "tap": "44px"
      },
      "minWidth": {
        "tap": "44px"
      },
      "height": {
        "tap": "44px"
      },
      "width": {
        "tap": "44px"
      },
      "zIndex": {
        "sticky": "30",
        "header": "40",
        "overlay": "50",
        "sheet": "60",
        "toast": "70"
      },
      "transitionDuration": {
        "fast": "150ms",
        "base": "200ms",
        "slow": "250ms"
      },
      "transitionTimingFunction": {
        "out": "cubic-bezier(0.2, 0.8, 0.2, 1)",
        "inOut": "cubic-bezier(0.4, 0, 0.2, 1)"
      },
      "keyframes": {
        "sheet-up": {
          "from": {
            "transform": "translateY(100%)"
          },
          "to": {
            "transform": "translateY(0)"
          }
        },
        "sheet-left": {
          "from": {
            "transform": "translateX(-100%)"
          },
          "to": {
            "transform": "translateX(0)"
          }
        },
        "sheet-right": {
          "from": {
            "transform": "translateX(100%)"
          },
          "to": {
            "transform": "translateX(0)"
          }
        },
        "fade-in": {
          "from": {
            "opacity": "0"
          },
          "to": {
            "opacity": "1"
          }
        },
        "toast-in": {
          "from": {
            "opacity": "0",
            "transform": "translateY(8px)"
          },
          "to": {
            "opacity": "1",
            "transform": "translateY(0)"
          }
        }
      },
      "animation": {
        "sheet-up": "sheet-up 250ms cubic-bezier(0.2, 0.8, 0.2, 1)",
        "sheet-left": "sheet-left 250ms cubic-bezier(0.2, 0.8, 0.2, 1)",
        "sheet-right": "sheet-right 250ms cubic-bezier(0.2, 0.8, 0.2, 1)",
        "fade-in": "fade-in 200ms cubic-bezier(0.2, 0.8, 0.2, 1)",
        "toast-in": "toast-in 200ms cubic-bezier(0.2, 0.8, 0.2, 1)"
      }
    }
  }
};
