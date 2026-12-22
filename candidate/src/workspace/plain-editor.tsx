export type EditorProps = {
  path: string
  content: string
  onChange: (path: string, text: string) => void
  onPaste: (path: string, chars: number) => void
}

export default function PlainEditor({ path, content, onChange, onPaste }: EditorProps) {
  return (
    <textarea
      className="w-plain"
      aria-label={path}
      value={content}
      onChange={(event) => onChange(path, event.target.value)}
      onPaste={(event) => onPaste(path, event.clipboardData.getData('text').length)}
      spellCheck={false}
      wrap="off"
    />
  )
}
