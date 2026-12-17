import { useRef, useState } from 'react'

export function MobileStreetWalkControls() {
  const padRef = useRef<HTMLDivElement | null>(null)
  const lookRef = useRef<{ x: number; y: number } | null>(null)
  const [knob, setKnob] = useState<{ x: number; y: number }>({ x: 0, y: 0 })

  const emitMove = (nx: number, ny: number) => {
    window.dispatchEvent(new CustomEvent('twin-touch-move', { detail: { x: nx, y: ny } }))
  }

  const updateStick = (clientX: number, clientY: number) => {
    const el = padRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const cx = rect.left + rect.width / 2
    const cy = rect.top + rect.height / 2
    const maxR = rect.width * 0.36
    const dx = clientX - cx
    const dy = clientY - cy
    const dist = Math.hypot(dx, dy)
    const clamped = Math.min(maxR, dist)
    const angle = Math.atan2(dy, dx)
    const kx = Math.cos(angle) * clamped
    const ky = Math.sin(angle) * clamped
    setKnob({ x: kx, y: ky })
    emitMove(kx / maxR, -ky / maxR)
  }

  return (
    <div className="mobile-walk-controls">
      <div
        ref={padRef}
        className="touch-joystick"
        onTouchStart={e => {
          const t = e.touches[0]
          if (t) updateStick(t.clientX, t.clientY)
        }}
        onTouchMove={e => {
          const t = e.touches[0]
          if (t) updateStick(t.clientX, t.clientY)
        }}
        onTouchEnd={() => {
          setKnob({ x: 0, y: 0 })
          emitMove(0, 0)
        }}
      >
        <div
          className="touch-knob"
          style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }}
        />
      </div>

      <div
        className="touch-look-pad"
        onTouchStart={e => {
          const t = e.touches[0]
          if (t) lookRef.current = { x: t.clientX, y: t.clientY }
        }}
        onTouchMove={e => {
          const t = e.touches[0]
          const prev = lookRef.current
          if (!t || !prev) return
          const dx = t.clientX - prev.x
          const dy = t.clientY - prev.y
          lookRef.current = { x: t.clientX, y: t.clientY }
          window.dispatchEvent(new CustomEvent('twin-touch-look', { detail: { dx, dy } }))
        }}
        onTouchEnd={() => {
          lookRef.current = null
        }}
      >
        <span>Drag to Look</span>
      </div>
    </div>
  )
}
