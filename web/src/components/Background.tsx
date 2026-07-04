export default function Background() {
  return (
    <div aria-hidden className="fixed inset-0 -z-10 overflow-hidden bg-night">
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_rgb(20_18_31)_0%,_rgb(10_10_20)_60%)]" />
      <div className="absolute -top-1/4 -left-1/4 h-[70vmax] w-[70vmax] rounded-full bg-neon-violet/20 blur-[120px] animate-drift-slow" />
      <div className="absolute -right-1/4 -bottom-1/4 h-[60vmax] w-[60vmax] rounded-full bg-neon-cyan/15 blur-[120px] animate-drift-slower" />
      <div className="absolute top-1/3 left-1/2 h-[40vmax] w-[40vmax] rounded-full bg-neon-pink/10 blur-[100px] animate-drift-slow" />
      <div className="absolute inset-0 bg-[linear-gradient(rgb(255_255_255/0.025)_1px,transparent_1px),linear-gradient(90deg,rgb(255_255_255/0.025)_1px,transparent_1px)] bg-[size:44px_44px] [mask-image:radial-gradient(ellipse_at_center,black_30%,transparent_75%)]" />
    </div>
  )
}
