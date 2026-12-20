import { useEffect, useState, type ReactNode } from 'react'
import { ImagePlus, Loader2, Trash2, UserRound } from 'lucide-react'
import { PROFILE_NAME_MAX, type Profile } from '@shared/schemas/profile'
import { call } from '@renderer/lib/api'
import { notifyDataChanged, useData } from '@renderer/lib/data'
import { Avatar } from '@renderer/components/ui/Avatar'
import { Button } from '@renderer/components/ui/Button'
import { Card, CardHeader } from '@renderer/components/ui/Card'
import { TextInput } from '@renderer/components/ui/Form'
import { useToast } from '@renderer/components/ui/Toast'

/** Seção "Perfil" de Configurações: nome de exibição e foto (opcionais). */
export function ProfileSection(): ReactNode {
  const toast = useToast()
  const { data: profile } = useData(() => call('profile:get'), [])
  const [name, setName] = useState('')
  const [busy, setBusy] = useState<'photo' | 'name' | 'remove' | null>(null)

  useEffect(() => {
    if (profile) setName(profile.name ?? '')
  }, [profile?.name]) // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (kind: 'photo' | 'name' | 'remove', fn: () => Promise<Profile | null>, done: string): Promise<void> => {
    setBusy(kind)
    try {
      const result = await fn()
      if (result) {
        notifyDataChanged()
        toast.success(done)
      }
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const trimmed = name.replace(/\s+/g, ' ').trim()
  const nameChanged = !!profile && trimmed !== (profile.name ?? '')
  const saveName = (): void => {
    if (nameChanged) void run('name', () => call('profile:setName', { name }), trimmed ? 'Nome salvo.' : 'Nome removido.')
  }

  const current: Profile = profile ?? { name: null, photoDataUrl: null }
  const spinner = <Loader2 className="h-4 w-4 animate-spin" />

  return (
    <Card>
      <CardHeader
        title="Perfil"
        description="Opcional. O nome e a foto aparecem no topo do menu lateral. Ficam só neste computador, dentro do banco do app."
      />
      <div className="flex flex-col gap-5 px-5 py-4 sm:flex-row sm:items-center">
        <Avatar profile={current} className="h-20 w-20 text-2xl" fallback={<UserRound className="h-9 w-9" />} />

        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <form
            className="flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              saveName()
            }}
          >
            <TextInput
              aria-label="Nome de exibição"
              placeholder="Seu nome (opcional)"
              maxLength={PROFILE_NAME_MAX}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-72 max-w-full"
            />
            <Button type="submit" variant="secondary" disabled={!nameChanged || busy !== null} icon={busy === 'name' ? spinner : undefined}>
              Salvar nome
            </Button>
          </form>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              icon={busy === 'photo' ? spinner : <ImagePlus className="h-4 w-4" />}
              disabled={busy !== null}
              onClick={() => void run('photo', () => call('profile:choosePhoto'), 'Foto de perfil atualizada.')}
            >
              {current.photoDataUrl ? 'Trocar foto' : 'Escolher foto'}
            </Button>
            {current.photoDataUrl && (
              <Button
                variant="ghost"
                icon={busy === 'remove' ? spinner : <Trash2 className="h-4 w-4" />}
                disabled={busy !== null}
                onClick={() => void run('remove', () => call('profile:removePhoto'), 'Foto removida.')}
              >
                Remover foto
              </Button>
            )}
            <span className="text-xs text-slate-500 dark:text-slate-400">PNG, JPG ou WebP, até 5 MB.</span>
          </div>
        </div>
      </div>
    </Card>
  )
}
