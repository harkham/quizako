export type JokerId = 'first_letter'

export type JokerDef = {
  id: JokerId
  label: string
  defaultUses: number
  maxUses: number
  penaltyPoints: number
}

export const JOKERS: Record<JokerId, JokerDef> = {
  first_letter: { id: 'first_letter', label: 'Première lettre', defaultUses: 3, maxUses: 10, penaltyPoints: 50 },
}

export function activateJoker(id: JokerId, answer: string): string {
  switch (id) {
    case 'first_letter':
      return answer.trim().charAt(0).toUpperCase()
  }
}
