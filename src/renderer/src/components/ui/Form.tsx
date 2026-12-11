import { useId, type ComponentProps, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { formatDecimalBR } from '@shared/money'
import { cn } from '@renderer/lib/cn'

export const inputClass =
  'h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500'

/** Largura total por padrão, a menos que a classe informe outra largura. */
const widthOf = (className?: string): string | false => !/(^|\s)(w-|min-w-|flex-)/.test(className ?? '') && 'w-full'

export function Field({
  label,
  hint,
  error,
  children,
  className
}: {
  label: string
  hint?: ReactNode
  error?: string | null
  children: (id: string) => ReactNode
  className?: string
}): ReactNode {
  const id = useId()
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-sm font-medium text-slate-700 dark:text-slate-300">
        {label}
      </label>
      {children(id)}
      {error ? (
        <p className="text-xs text-red-600 dark:text-red-400">{error}</p>
      ) : hint ? (
        <p className="text-xs text-slate-500 dark:text-slate-400">{hint}</p>
      ) : null}
    </div>
  )
}

export function TextInput({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>): ReactNode {
  return <input type="text" autoComplete="off" className={cn(inputClass, widthOf(className), className)} {...rest} />
}

export function TextArea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>): ReactNode {
  return <textarea rows={2} className={cn(inputClass, 'h-auto w-full py-2', className)} {...rest} />
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>): ReactNode {
  return (
    <select className={cn(inputClass, widthOf(className), 'pr-8', className)} {...rest}>
      {children}
    </select>
  )
}

/** Data com seletor nativo; exibida em DD/MM/AAAA (idioma pt-BR forçado no app). */
export function DateInput({
  value,
  onChange,
  className,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & {
  value: string
  onChange: (iso: string) => void
}): ReactNode {
  return (
    <input
      type="date"
      lang="pt-BR"
      min="1900-01-01"
      max="2999-12-31"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={cn(inputClass, widthOf(className), className)}
      {...rest}
    />
  )
}

/**
 * Campo monetário com digitação rápida: os dígitos entram pela direita
 * (digitar 2550 resulta em 25,50). O valor é sempre mantido em centavos inteiros.
 * Com allowNegative, digitar "-" alterna o sinal.
 */
export function MoneyInput({
  value,
  onChange,
  allowNegative = false,
  className,
  ...rest
}: Omit<ComponentProps<'input'>, 'value' | 'onChange'> & {
  value: number
  onChange: (cents: number) => void
  allowNegative?: boolean
}): ReactNode {
  const display = formatDecimalBR(value)
  return (
    <div className="relative">
      <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-slate-400">R$</span>
      <input
        type="text"
        inputMode="numeric"
        autoComplete="off"
        value={display}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          const raw = e.target.value
          const digits = raw.replace(/\D/g, '').slice(0, 15)
          const cents = digits === '' ? 0 : Number(digits)
          const minusCount = (raw.match(/-/g) ?? []).length
          const negative = allowNegative && minusCount % 2 === 1
          onChange(negative && cents !== 0 ? -cents : cents)
        }}
        onKeyDown={(e) => {
          // "-" alterna o sinal mesmo com o cursor no fim do campo.
          if (allowNegative && e.key === '-') {
            e.preventDefault()
            onChange(-value)
          }
        }}
        className={cn(inputClass, 'w-full pl-10 text-right font-medium tabular-nums', className)}
        {...rest}
      />
    </div>
  )
}

export function Checkbox({
  checked,
  onChange,
  label
}: {
  checked: boolean
  onChange: (v: boolean) => void
  label: ReactNode
}): ReactNode {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-sm">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 rounded border-slate-300 accent-blue-600"
      />
      {label}
    </label>
  )
}
