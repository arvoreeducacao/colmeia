import { Dialog, type DialogProps } from './dialog.js'

export function Sheet(props: Omit<DialogProps, 'side'>) {
  return <Dialog side="right" {...props} />
}
