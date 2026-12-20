import type { ReactNode } from 'react'
import type { Profile } from '@shared/schemas/profile'
import { cn } from '@renderer/lib/cn'

/** Iniciais do nome: primeira e última palavra ("Ana Maria Souza" → "AS"). */
export function initialsOf(name: string | null): string {
  const words = (name ?? '').trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) return ''
  const first = words[0]![0] ?? ''
  const last = words.length > 1 ? (words.at(-1)![0] ?? '') : ''
  return (first + last).toLocaleUpperCase('pt-BR')
}

/** Foto de perfil redonda; sem foto, as iniciais nas cores do app. */
export function Avatar({ profile, className, fallback }: { profile: Profile; className?: string; fallback?: ReactNode }): ReactNode {
  const base = cn('flex shrink-0 items-center justify-center overflow-hidden rounded-full', className)
  if (profile.photoDataUrl) {
    return <img src={profile.photoDataUrl} alt="" draggable={false} className={cn(base, 'object-cover')} />
  }
  const initials = initialsOf(profile.name)
  return (
    <div aria-hidden className={cn(base, 'bg-blue-600 font-semibold text-white select-none')}>
      {initials || fallback}
    </div>
  )
}
