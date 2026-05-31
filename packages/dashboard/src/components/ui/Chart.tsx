import * as React from 'react'
import * as RechartsPrimitive from 'recharts'
import type { TooltipValueType } from 'recharts'
import { mergeClassNames } from './utils'

/** Maps each supported theme to the CSS selector that scopes its color variables, so {@link ChartStyle} can emit one block of per-series colors per theme; the dark selector mirrors the app's `.dark` class toggle. */
// Format: { THEME_NAME: CSS_SELECTOR }
const THEMES = { light: '', dark: '.dark' } as const

/** Starting width/height for a chart before its responsive container has measured the real layout, so charts render at a sensible size on first paint instead of collapsing to zero. */
const INITIAL_DIMENSION = { width: 320, height: 200 } as const
/** The value types recharts uses for a series' name in tooltip/legend payloads; aliased so this module's tooltip helpers stay readable. */
type TooltipNameType = number | string

/**
 * Per-series chart config consumed by the dashboard's recharts panels.
 * Keys correspond to the dataKey of each series; values carry the
 * legend label (defaulted from the key), an optional icon, and color
 * info (CSS var or theme tokens). Shape mirrors shadcn-charts so each
 * panel passes one object and gets matching legend + tooltip styling.
 */
export type ChartConfig = Record<
  string,
  {
    label?: React.ReactNode
    icon?: React.ComponentType
  } & (
    | { color?: string; theme?: never }
    | { color?: never; theme: Record<keyof typeof THEMES, string> }
  )
>

/** Value held by {@link ChartContext} — just the chart's {@link ChartConfig}; named as its own type so the context and {@link useChart} share one contract. */
type ChartContextProps = {
  config: ChartConfig
}

/** Carries the active {@link ChartConfig} down from {@link ChartContainer} to nested tooltips and legends, so series labels and colors don't have to be threaded through props on every chart subcomponent. Null when used outside a container, which {@link useChart} treats as a hard error. */
const ChartContext = React.createContext<ChartContextProps | null>(null)

/**
 * Reads the nearest {@link ChartContainer}'s config from context. Throws when
 * called outside a container so a misplaced tooltip/legend fails loudly at
 * render rather than silently rendering without series metadata.
 */
function useChart(): ChartContextProps {
  const context = React.useContext(ChartContext)
  if (!context)
    throw new Error('useChart must be used within <ChartContainer />')
  return context
}

/**
 * Wrapper every dashboard recharts chart mounts inside: provides the
 * {@link ChartConfig} via context (so {@link ChartTooltipContent} and the legend
 * can resolve series metadata), injects the color CSS via {@link ChartStyle}, and
 * fits the chart to its container with recharts' responsive container. Reach for
 * this instead of using recharts' `ResponsiveContainer` directly so charts share
 * one styling + config contract.
 */
function ChartContainer({
  id,
  className,
  children,
  config,
  initialDimension = INITIAL_DIMENSION,
  ...props
}: React.ComponentProps<'div'> & {
  config: ChartConfig
  children: React.ComponentProps<
    typeof RechartsPrimitive.ResponsiveContainer
  >['children']
  initialDimension?: { width: number; height: number }
}): React.ReactElement {
  const uniqueId = React.useId()
  const chartId = `chart-${id ?? uniqueId.replace(/:/g, '')}`

  return (
    <ChartContext.Provider value={{ config }}>
      <div
        data-slot="chart"
        data-chart={chartId}
        className={mergeClassNames(
          'flex aspect-video justify-center text-xs',
          '[&_.recharts-cartesian-axis-tick_text]:fill-muted-foreground',
          "[&_.recharts-cartesian-grid_line[stroke='#ccc']]:stroke-border/50",
          '[&_.recharts-curve.recharts-tooltip-cursor]:stroke-border',
          "[&_.recharts-dot[stroke='#fff']]:stroke-transparent",
          '[&_.recharts-layer]:outline-hidden',
          "[&_.recharts-polar-grid_[stroke='#ccc']]:stroke-border",
          '[&_.recharts-radial-bar-background-sector]:fill-muted',
          '[&_.recharts-rectangle.recharts-tooltip-cursor]:fill-muted',
          "[&_.recharts-reference-line_[stroke='#ccc']]:stroke-border",
          '[&_.recharts-sector]:outline-hidden',
          "[&_.recharts-sector[stroke='#fff']]:stroke-transparent",
          '[&_.recharts-surface]:outline-hidden',
          className,
        )}
        {...props}
      >
        <ChartStyle id={chartId} config={config} />
        <RechartsPrimitive.ResponsiveContainer
          initialDimension={initialDimension}
        >
          {children}
        </RechartsPrimitive.ResponsiveContainer>
      </div>
    </ChartContext.Provider>
  )
}

/**
 * Side-effect-only component that injects per-chart CSS custom properties
 * (`--color-<series>`) into a `<style>` tag scoped to one chart's `data-chart`
 * id, for both light and dark themes. This is how a {@link ChartConfig}'s color
 * tokens reach recharts elements that can only be styled via CSS variables;
 * renders nothing and cleans up its style tag on unmount.
 */
function ChartStyle({ id, config }: { id: string; config: ChartConfig }): null {
  React.useEffect(() => {
    const colorConfig = Object.entries(config).filter(
      ([, entry]) => entry.theme ?? entry.color,
    )
    if (!colorConfig.length) return

    const css = Object.entries(THEMES)
      .map(
        ([theme, prefix]) => `
${prefix} [data-chart=${id}] {
${colorConfig
  .map(([key, tooltipItemConfig]) => {
    const color =
      tooltipItemConfig.theme?.[
        theme as keyof typeof tooltipItemConfig.theme
      ] ?? tooltipItemConfig.color
    return color ? `  --color-${key}: ${color};` : null
  })
  .join('\n')}
}
`,
      )
      .join('\n')

    const styleElement = document.createElement('style')
    styleElement.setAttribute('data-chart-id', id)
    styleElement.textContent = css
    document.head.appendChild(styleElement)

    return (): void => {
      styleElement.remove()
    }
  }, [id, config])

  return null
}

/**
 * Re-export of recharts' `Tooltip` under the chart-primitive namespace. Panels
 * pair it with {@link ChartTooltipContent} as its `content` so the tooltip
 * inherits the project styling; aliasing it here keeps every chart importing the
 * tooltip from one place rather than reaching into recharts directly.
 */
const ChartTooltip: typeof RechartsPrimitive.Tooltip = RechartsPrimitive.Tooltip

/**
 * Themed replacement for recharts' default tooltip body, rendered inside a
 * {@link ChartTooltip}. Resolves each payload series back to its
 * {@link ChartConfig} entry so labels, colors, and icons match the chart, and
 * supports a few presentation knobs (line/dot/dashed indicator, hidden label,
 * custom formatter) the dashboard panels reuse. Shared here so every chart gets
 * the same tooltip look instead of each panel re-styling recharts' default.
 */
function ChartTooltipContent({
  active,
  payload,
  className,
  indicator = 'dot',
  hideLabel = false,
  hideIndicator = false,
  label,
  labelFormatter,
  labelClassName,
  formatter,
  color,
  nameKey,
  labelKey,
}: React.ComponentProps<typeof RechartsPrimitive.Tooltip> &
  React.ComponentProps<'div'> & {
    hideLabel?: boolean
    hideIndicator?: boolean
    indicator?: 'line' | 'dot' | 'dashed'
    nameKey?: string
    labelKey?: string
  } & Omit<
    RechartsPrimitive.DefaultTooltipContentProps<
      TooltipValueType,
      TooltipNameType
    >,
    'accessibilityLayer'
  >): React.ReactElement | null {
  const { config } = useChart()

  const tooltipLabel = React.useMemo(() => {
    if (hideLabel || !payload?.length) return null
    const [tooltipItem] = payload
    const key = `${labelKey ?? tooltipItem?.dataKey ?? tooltipItem?.name ?? 'value'}`
    const tooltipItemConfig = getPayloadConfigFromPayload(
      config,
      tooltipItem,
      key,
    )
    const value =
      !labelKey && typeof label === 'string'
        ? (config[label]?.label ?? label)
        : tooltipItemConfig?.label
    if (labelFormatter) {
      return (
        <div className={mergeClassNames('font-medium', labelClassName)}>
          {labelFormatter(value, payload)}
        </div>
      )
    }
    if (!value) return null
    return (
      <div className={mergeClassNames('font-medium', labelClassName)}>
        {value}
      </div>
    )
  }, [
    label,
    labelFormatter,
    payload,
    hideLabel,
    labelClassName,
    config,
    labelKey,
  ])

  if (!(active && payload?.length)) return null

  /**
   * When there's a single series and the indicator isn't a plain dot, the label
   * reads better tucked inside the row next to its value rather than on its own
   * header line; this flag drives that "nested label" layout choice below.
   */
  const nestLabel = payload.length === 1 && indicator !== 'dot'

  return (
    <div
      className={mergeClassNames(
        'chart-tooltip grid min-w-32 items-start',
        className,
      )}
    >
      {!nestLabel ? tooltipLabel : null}
      <div className="grid gap-1.5">
        {payload
          .filter((tooltipItem) => tooltipItem.type !== 'none')
          .map((tooltipItem, index) => {
            const key = `${nameKey ?? tooltipItem.name ?? tooltipItem.dataKey ?? 'value'}`
            const tooltipItemConfig = getPayloadConfigFromPayload(
              config,
              tooltipItem,
              key,
            )
            const indicatorColor =
              color ?? tooltipItem.payload?.fill ?? tooltipItem.color
            const stableKey = `${tooltipItem.dataKey ?? tooltipItem.name ?? index}`

            return (
              <div
                key={stableKey}
                className={mergeClassNames(
                  'flex w-full flex-wrap items-stretch gap-2 [&>svg]:h-2.5 [&>svg]:w-2.5 [&>svg]:text-muted-foreground',
                  indicator === 'dot' && 'items-center',
                )}
              >
                {formatter &&
                tooltipItem?.value !== undefined &&
                tooltipItem.name ? (
                  formatter(
                    tooltipItem.value,
                    tooltipItem.name,
                    tooltipItem,
                    index,
                    tooltipItem.payload,
                  )
                ) : (
                  <>
                    {tooltipItemConfig?.icon ? (
                      <tooltipItemConfig.icon />
                    ) : (
                      !hideIndicator && (
                        <div
                          className={mergeClassNames(
                            'shrink-0 rounded-[2px] border-(--color-border) bg-(--color-bg)',
                            {
                              'h-2.5 w-2.5': indicator === 'dot',
                              'w-1': indicator === 'line',
                              'w-0 border-[1.5px] border-dashed bg-transparent':
                                indicator === 'dashed',
                              'my-0.5': nestLabel && indicator === 'dashed',
                            },
                          )}
                          style={
                            {
                              '--color-bg': indicatorColor,
                              '--color-border': indicatorColor,
                            } as React.CSSProperties
                          }
                        />
                      )
                    )}
                    <div
                      className={mergeClassNames(
                        'flex flex-1 justify-between leading-none',
                        nestLabel ? 'items-end' : 'items-center',
                      )}
                    >
                      <div className="grid gap-1.5">
                        {nestLabel ? tooltipLabel : null}
                        <span className="text-muted-foreground">
                          {tooltipItemConfig?.label ?? tooltipItem.name}
                        </span>
                      </div>
                      {tooltipItem.value != null && (
                        <span className="font-medium font-mono text-foreground tabular-nums">
                          {typeof tooltipItem.value === 'number'
                            ? tooltipItem.value.toLocaleString()
                            : String(tooltipItem.value)}
                        </span>
                      )}
                    </div>
                  </>
                )}
              </div>
            )
          })}
      </div>
    </div>
  )
}

/**
 * Resolves the {@link ChartConfig} entry for one tooltip/legend payload item.
 * Recharts hands back loosely-typed payload objects where the key that names the
 * series can live either on the item itself or on its nested `payload`, so this
 * walks both spots (preferring a string value found there) before falling back to
 * the raw `key`. Centralising that lookup keeps the tooltip rendering resilient to
 * recharts' shape rather than crashing on an unexpected payload.
 */
function getPayloadConfigFromPayload(
  config: ChartConfig,
  payload: unknown,
  key: string,
): ChartConfig[string] | undefined {
  if (typeof payload !== 'object' || payload === null) return undefined

  const payloadPayload =
    'payload' in payload &&
    typeof payload.payload === 'object' &&
    payload.payload !== null
      ? payload.payload
      : undefined

  let configLabelKey: string = key

  if (
    key in payload &&
    typeof payload[key as keyof typeof payload] === 'string'
  ) {
    configLabelKey = payload[key as keyof typeof payload] as string
  } else if (
    payloadPayload &&
    key in payloadPayload &&
    typeof payloadPayload[key as keyof typeof payloadPayload] === 'string'
  ) {
    configLabelKey = payloadPayload[
      key as keyof typeof payloadPayload
    ] as string
  }

  return configLabelKey in config ? config[configLabelKey] : config[key]
}

export { ChartContainer, ChartTooltip, ChartTooltipContent, ChartStyle }
