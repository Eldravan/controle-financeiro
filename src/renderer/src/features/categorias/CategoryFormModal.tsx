import { useState, type FormEvent, type ReactNode } from 'react'
import { CATEGORY_ICONS, type CategoryIcon as IconName, type CategoryKind } from '@shared/domain'
import type { CategoryView } from '@shared/schemas/finance'
import { call } from '@renderer/lib/api'
import { cn } from '@renderer/lib/cn'
import { notifyDataChanged } from '@renderer/lib/data'
import { CategoryIcon, ICONS } from '@renderer/lib/categoryIcons'
import { Modal } from '@renderer/components/ui/Modal'
import { Button } from '@renderer/components/ui/Button'
import { Checkbox, Field, TextInput } from '@renderer/components/ui/Form'
import { ColorPicker, ErrorBox } from '@renderer/components/ui/Misc'
import { SegmentedControl } from '@renderer/components/ui/Controls'
import { useToast } from '@renderer/components/ui/Toast'

export function CategoryFormModal({
  state,
  onClose
}: {
  state: { category?: CategoryView; kind: CategoryKind } | null
  onClose: () => void
}): ReactNode {
  return (
    <Modal open={state !== null} onClose={onClose} title={state?.category ? 'Editar categoria' : 'Nova categoria'} width="max-w-lg">
      {state && <CategoryForm category={state.category} initialKind={state.kind} onDone={onClose} />}
    </Modal>
  )
}

function CategoryForm({ category, initialKind, onDone }: { category?: CategoryView; initialKind: CategoryKind; onDone: () => void }): ReactNode {
  const toast = useToast()
  const [name, setName] = useState(category?.name ?? '')
  const [kind, setKind] = useState<CategoryKind>(category?.kind ?? initialKind)
  const [color, setColor] = useState(category?.color ?? (initialKind === 'receita' ? '#16a34a' : '#3b82f6'))
  const [icon, setIcon] = useState<IconName>((category?.icon as IconName) ?? 'tag')
  const [food, setFood] = useState(category?.food ?? false)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const kindLocked = (category?.usageCount ?? 0) > 0

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    if (!name.trim()) return setError('Informe o nome da categoria.')
    setSaving(true)
    setError(null)
    const data = { name, kind, color, icon, food: kind === 'despesa' && food }
    try {
      if (category) await call('categories:update', { id: category.id, data })
      else await call('categories:create', data)
      toast.success(category ? 'Categoria atualizada.' : 'Categoria criada.')
      notifyDataChanged()
      onDone()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-4">
      {error && <ErrorBox message={error} />}
      <div className="flex items-end gap-3">
        <CategoryIcon icon={icon} color={color} />
        <Field label="Nome" className="flex-1">
          {(id) => <TextInput id={id} autoFocus value={name} maxLength={50} onChange={(e) => setName(e.target.value)} />}
        </Field>
      </div>
      {!kindLocked && (
        <SegmentedControl
          label="Tipo"
          value={kind}
          onChange={setKind}
          options={[
            { value: 'despesa', label: 'Despesa' },
            { value: 'receita', label: 'Receita' }
          ]}
        />
      )}
      <Field label="Cor">{() => <ColorPicker value={color} onChange={setColor} />}</Field>
      <Field label="Ícone">
        {() => (
          <div className="grid grid-cols-9 gap-1.5" role="radiogroup" aria-label="Ícone">
            {CATEGORY_ICONS.map((name) => {
              const Icon = ICONS[name]
              const selected = name === icon
              return (
                <button
                  key={name}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  aria-label={name}
                  onClick={() => setIcon(name)}
                  className={cn(
                    'flex h-9 w-9 items-center justify-center rounded-lg border transition-colors',
                    selected
                      ? 'border-transparent text-white'
                      : 'border-slate-200 text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800'
                  )}
                  style={selected ? { backgroundColor: color } : undefined}
                >
                  <Icon className="h-4 w-4" />
                </button>
              )
            })}
          </div>
        )}
      </Field>
      {kind === 'despesa' && (
        <Checkbox checked={food} onChange={setFood} label="Categoria de alimentação (sugerida nas compras com VA/VR)" />
      )}
      <div className="flex justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
        <Button variant="secondary" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" disabled={saving}>
          Salvar
        </Button>
      </div>
    </form>
  )
}
