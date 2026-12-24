import { useState, type ReactNode } from 'react'
import { Trash2 } from 'lucide-react'
import { call } from '@renderer/lib/api'
import { notifyDataChanged } from '@renderer/lib/data'
import { Button } from '@renderer/components/ui/Button'
import { useConfirm } from '@renderer/components/ui/ConfirmDialog'
import { SettingRow } from '@renderer/components/ui/Controls'
import { useToast } from '@renderer/components/ui/Toast'

/** Apaga tudo o que foi cadastrado e lançado, menos as categorias. Só depois de confirmar. */
export function ClearDataRow(): ReactNode {
  const confirm = useConfirm()
  const toast = useToast()
  const [busy, setBusy] = useState(false)

  const clear = async (): Promise<void> => {
    const ok = await confirm({
      title: 'Limpar valores',
      message: (
        <>
          Serão apagados <strong>todas as contas, cartões, lançamentos, faturas, dívidas, investimentos e planejamentos</strong>. Suas categorias, o perfil e
          as configurações continuam. <strong>Não dá para desfazer.</strong> Se quiser guardar uma cópia, cancele e exporte a planilha antes.
        </>
      ),
      confirmLabel: 'Confirmar e apagar',
      danger: true,
      focusCancel: true
    })
    if (!ok) return
    setBusy(true)
    try {
      await call('data:clearValues')
      toast.success('Valores apagados. Suas categorias continuam.')
      notifyDataChanged()
    } catch (e) {
      toast.error((e as Error).message)
    }
    setBusy(false)
  }

  return (
    <SettingRow title="Limpar valores" description="Apaga contas, cartões e tudo o que foi lançado, para começar do zero. As categorias continuam.">
      <Button variant="danger" disabled={busy} icon={<Trash2 className="h-4 w-4" />} onClick={() => void clear()}>
        {busy ? 'Apagando…' : 'Limpar valores'}
      </Button>
    </SettingRow>
  )
}
