import * as monaco from 'monaco-editor'
import EditorWorker from 'monaco-editor/editor/editor.worker?worker'
import CssWorker from 'monaco-editor/language/css/css.worker?worker'
import HtmlWorker from 'monaco-editor/language/html/html.worker?worker'
import JsonWorker from 'monaco-editor/language/json/json.worker?worker'
import TypeScriptWorker from 'monaco-editor/language/typescript/ts.worker?worker'
import { useEffect, useRef } from 'react'
import { languageOf } from './file-kinds.js'
import type { EditorProps } from './plain-editor.js'
import { useDark } from './theme.js'

self.MonacoEnvironment = {
  getWorker(_, label) {
    if (label === 'json') return new JsonWorker()
    if (label === 'css' || label === 'scss' || label === 'less') return new CssWorker()
    if (label === 'html' || label === 'handlebars') return new HtmlWorker()
    if (label === 'typescript' || label === 'javascript') return new TypeScriptWorker()
    return new EditorWorker()
  },
}

const themeName = (dark: boolean) => (dark ? 'colmeia-dark' : 'colmeia-light')

function defineTheme(host: HTMLElement, dark: boolean) {
  const styles = getComputedStyle(host)
  const token = (name: string) => styles.getPropertyValue(name).trim()
  monaco.editor.defineTheme(themeName(dark), {
    base: dark ? 'vs-dark' : 'vs',
    inherit: true,
    rules: [],
    colors: {
      'editor.background': token('--cera-surface'),
      'editor.foreground': token('--cera-ink'),
      'editor.lineHighlightBackground': token('--cera-bg'),
      'editor.lineHighlightBorder': '#00000000',
      'editorLineNumber.foreground': token('--cera-ink-3'),
      'editorLineNumber.activeForeground': token('--cera-ink'),
      'editorCursor.foreground': token('--cera-action-text'),
      'editor.selectionBackground': token('--cera-action-soft'),
      'editorIndentGuide.background1': token('--cera-line'),
      'editorWidget.background': token('--cera-surface'),
      'editorWidget.border': token('--cera-line'),
    },
  })
  monaco.editor.setTheme(themeName(dark))
}

export default function CodeEditor({ path, content, onChange, onPaste, readOnly = false }: EditorProps) {
  const host = useRef<HTMLDivElement>(null)
  const editor = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const applying = useRef(false)
  const initial = useRef(content)
  const calls = useRef({ onChange, onPaste })
  calls.current = { onChange, onPaste }
  const dark = useDark() && !readOnly

  useEffect(() => {
    if (host.current) defineTheme(host.current, dark)
  }, [dark])

  useEffect(() => {
    if (!host.current) return
    const model = monaco.editor.createModel(initial.current, languageOf(path))
    const instance = monaco.editor.create(host.current, {
      model,
      ariaLabel: path,
      readOnly,
      domReadOnly: readOnly,
      automaticLayout: true,
      fontFamily: '"JetBrains Mono Variable", ui-monospace, Menlo, monospace',
      fontSize: 13,
      lineHeight: 20,
      minimap: { enabled: false },
      overviewRulerLanes: 0,
      padding: { top: 10 },
      scrollBeyondLastLine: false,
      tabSize: 2,
      fixedOverflowWidgets: true,
      scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8 },
    })
    const changed = model.onDidChangeContent(() => {
      if (!applying.current) calls.current.onChange(path, model.getValue())
    })
    const pasted = instance.onDidPaste(({ range }) =>
      calls.current.onPaste(path, model.getValueInRange(range).length),
    )
    editor.current = instance
    void document.fonts.ready.then(() => monaco.editor.remeasureFonts())
    return () => {
      changed.dispose()
      pasted.dispose()
      instance.dispose()
      model.dispose()
      editor.current = null
    }
  }, [path, readOnly])

  useEffect(() => {
    const model = editor.current?.getModel()
    if (!model || model.getValue() === content) return
    applying.current = true
    model.pushEditOperations([], [{ range: model.getFullModelRange(), text: content }], () => null)
    applying.current = false
  }, [content])

  return <div className="w-code" ref={host} />
}
