import { forwardRef, type InputHTMLAttributes } from 'react'

const NeonInput = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function NeonInput({ className = '', ...rest }, ref) {
    return (
      <input
        ref={ref}
        className={`w-full rounded-xl border border-white/10 bg-night-soft/80 px-4 py-3 text-slate-100 placeholder-slate-500 transition-all duration-200 focus:border-neon-cyan/60 focus:shadow-glow-cyan focus:outline-none ${className}`}
        {...rest}
      />
    )
  }
)

export default NeonInput
