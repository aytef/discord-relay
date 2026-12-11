import * as React from "react"

type UseCopyToClipboardOptions = {
  /** Wie lange `copied` wahr bleibt, in ms; 0 hält es bis zum nächsten `reset` */
  timeout?: number
  onCopy?: (text: string) => void
  onError?: (error: unknown) => void
}

/** Für Seiten ohne Clipboard-API, etwa über http im lokalen Netz */
function copyWithTextarea(text: string) {
  const textarea = document.createElement("textarea")
  textarea.value = text
  textarea.setAttribute("readonly", "")
  textarea.style.position = "fixed"
  textarea.style.opacity = "0"
  document.body.append(textarea)
  textarea.select()
  try {
    if (!document.execCommand("copy")) throw new Error("Copy command failed")
  } finally {
    textarea.remove()
  }
}

/**
 * Kopiert Text in die Zwischenablage. `copied` ist danach für `timeout` ms wahr,
 * etwa um ein Häkchen zu zeigen.
 */
export function useCopyToClipboard({
  timeout = 2000,
  onCopy,
  onError,
}: UseCopyToClipboardOptions = {}) {
  const [copied, setCopied] = React.useState(false)
  const timer = React.useRef<ReturnType<typeof setTimeout>>(undefined)
  const callbacks = React.useRef({ onCopy, onError })
  React.useLayoutEffect(() => {
    callbacks.current = { onCopy, onError }
  })

  React.useEffect(() => () => clearTimeout(timer.current), [])

  const reset = React.useCallback(() => {
    clearTimeout(timer.current)
    setCopied(false)
  }, [])

  const copy = React.useCallback(
    async (text: string) => {
      try {
        try {
          await navigator.clipboard.writeText(text)
        } catch {
          // ohne Clipboard-API, ohne Fokus oder ohne Erlaubnis
          copyWithTextarea(text)
        }
      } catch (error) {
        callbacks.current.onError?.(error)
        return false
      }
      clearTimeout(timer.current)
      setCopied(true)
      if (timeout > 0) timer.current = setTimeout(() => setCopied(false), timeout)
      callbacks.current.onCopy?.(text)
      return true
    },
    [timeout],
  )

  return { copied, copy, reset }
}
