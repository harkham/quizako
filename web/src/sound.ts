// Sons courts synthétisés en Web Audio API — aucun asset, aucune dépendance.
// L'AudioContext est créé paresseusement : si le navigateur bloque (autoplay
// sans geste utilisateur), on échoue en silence.

let ctx: AudioContext | null = null
let muted = localStorage.getItem('quiz-muted') === '1'

export function isMuted(): boolean {
  return muted
}

export function setMuted(m: boolean): void {
  muted = m
  localStorage.setItem('quiz-muted', m ? '1' : '0')
}

function beep(freq: number, durationMs: number, startInMs = 0, type: OscillatorType = 'sine', gain = 0.08): void {
  if (muted) return
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') void ctx.resume()
    const t0 = ctx.currentTime + startInMs / 1000
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    osc.type = type
    osc.frequency.value = freq
    g.gain.setValueAtTime(gain, t0)
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + durationMs / 1000)
    osc.connect(g).connect(ctx.destination)
    osc.start(t0)
    osc.stop(t0 + durationMs / 1000)
  } catch {
    // AudioContext indisponible : cas marginal accepté (voir spec, Risques)
  }
}

export const tick = (): void => beep(880, 90, 0, 'square', 0.04)

export const ding = (): void => {
  beep(660, 150)
  beep(990, 300, 120)
}

export const fanfare = (): void => {
  beep(523, 180)
  beep(659, 180, 160)
  beep(784, 180, 320)
  beep(1047, 450, 480)
}

// Montée de combo : une gamme ascendante dont le nombre de notes et la hauteur grimpent avec la
// longueur de la série — plus le combo est long, plus le son est haut et triomphant (dopamine).
export const combo = (streak: number): void => {
  const steps = Math.min(Math.max(Math.floor(streak), 2), 5)
  for (let i = 0; i < steps; i++) {
    beep(523 * Math.pow(2, (i + steps - 2) / 4), 130, i * 65, 'triangle', 0.06)
  }
}

// --- Mode Plateau ------------------------------------------------------------------------

// Petit cliquetis sec joué à chaque tumble visuel du dé 3D (rejoue le tirage serveur).
export const diceTumble = (): void => beep(200 + Math.random() * 300, 45, 0, 'square', 0.03)

// Pas du pion, un par case franchie pendant le déplacement.
export const pawnStep = (): void => beep(340, 60, 0, 'square', 0.05)

export const bonusChime = (): void => {
  beep(880, 120)
  beep(1320, 180, 90)
}

// Machine à sous : arpège rapide et brillant.
export const jackpotChime = (): void => {
  for (let i = 0; i < 6; i++) beep(660 + i * 110, 90, i * 55, 'triangle', 0.07)
}

export const trapBuzz = (): void => {
  beep(180, 220, 0, 'sawtooth', 0.08)
  beep(120, 260, 90, 'sawtooth', 0.07)
}

export const stealSwipe = (): void => {
  beep(700, 80, 0, 'sawtooth', 0.05)
  beep(300, 160, 70, 'sawtooth', 0.06)
}

export const rocketLaunch = (): void => {
  for (let i = 0; i < 8; i++) beep(150 + i * 90, 70, i * 40, 'sawtooth', 0.05)
}

export const mysteryReveal = (): void => {
  beep(440, 90, 0, 'triangle', 0.05)
  beep(880, 220, 500, 'triangle', 0.07)
}

// Bip du décompte 3-2-1 avant un run (note plus aiguë sur le dernier "top départ").
export const countdownBeep = (isLast = false): void => beep(isLast ? 990 : 660, isLast ? 260 : 140, 0, 'square', 0.06)

// Réponse fausse en run (pas de "vote" dans ce mode : verdict immédiat).
export const buzz = (): void => beep(220, 200, 0, 'sawtooth', 0.06)

export const runEndHorn = (): void => {
  beep(392, 220)
  beep(392, 220, 240)
  beep(523, 420, 480)
}
