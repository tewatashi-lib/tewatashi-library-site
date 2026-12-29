import { useEffect, useRef } from 'react'

// ブラウザの <dialog>。Escキーや、外側を押したときも onCancel になる
export default function Dialog({ title, onCancel, wide, children }) {
  const dialog = useRef(null)
  useEffect(() => {
    const element = dialog.current
    if (!element.open) element.showModal()
    return () => element.close()
  }, [])
  return <dialog ref={dialog} className={wide ? 'ad-dialog is-wide' : 'ad-dialog'} aria-label={title}
    onCancel={(e) => { e.preventDefault(); onCancel() }} onClick={(e) => { if (e.target === dialog.current) onCancel() }}>
    <div className="ad-dialog-in"><h2>{title}</h2>{children}</div>
  </dialog>
}
