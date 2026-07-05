export type JokerId = 'first_letter'

export type JokerDef = {
  id: JokerId
  maxUsesPerGame: number
  penaltyPoints: number
}

export const JOKERS: Record<JokerId, JokerDef> = {
  first_letter: { id: 'first_letter', maxUsesPerGame: 3, penaltyPoints: 50 },
}

export function activateJoker(id: JokerId, answer: string): string {
  switch (id) {
    case 'first_letter':
      return answer.trim().charAt(0).toUpperCase()
  }
}
