import * as React from 'react'
import * as RechartsPrimitive from 'recharts'
import type { TooltipValueType } from 'recharts'
import { cn } from './utils'

// Format: { THEME_NAME: CSS_SELECTOR }
const THEMES = { light: '', dark: '.dark' } as const

const INITIAL_DIMENSION = { width: 320, height: 200 } as const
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

type ChartContextProps = {
  config: ChartConfig
}

const ChartContext = React.createContext<ChartContextProps | null>(null)

function useChart(): ChartContextProps {
  const context = React.useContext(ChartContext)
  if (!context)
    throw new Error('useChart must be used within <ChartContainer />')
  return context
}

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
        className={cn(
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

const ChartTooltip: typeof RechartsPrimitive.Tooltip = RechartsPrimitive.Tooltip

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
        <div className={cn('font-medium', labelClassName)}>
          {labelFormatter(value, payload)}
        </div>
      )
    }
    if (!value) return null
    return <div className={cn('font-medium', labelClassName)}>{value}</div>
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

  const nestLabel = payload.length === 1 && indicator !== 'dot'

  return (
    <div className={cn('chart-tooltip grid min-w-32 items-start', className)}>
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
                className={cn(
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
                          className={cn(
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
                      className={cn(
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
