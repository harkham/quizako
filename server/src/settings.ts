import type { DB } from './db.js'
import type { Tolerance } from './matching.js'
// Valeur par défaut déplacée dans config.ts ; ré-exportée ici pour les importeurs historiques.
import { DEFAULT_ANSWER_TOLERANCE } from './config.js'

// Tolérance orthographique de la validation automatique des réponses (0 = stricte,
// 1 = équilibrée, 2 = large — seuils dans matching.ts). Réglable depuis le panneau d'admin,
// appliquée à TOUS les modes à validation automatique : défi du jour, révision, plateau,
// survie/run et la validation auto du multijoueur.
const ANSWER_TOLERANCE_KEY = 'answer_tolerance'
export { DEFAULT_ANSWER_TOLERANCE }

export function getAnswerTolerance(db: DB): Tolerance {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(ANSWER_TOLERANCE_KEY) as
    | { value: string }
    | undefined
  const v = row ? Number(row.value) : DEFAULT_ANSWER_TOLERANCE
  return v === 0 || v === 1 || v === 2 ? v : DEFAULT_ANSWER_TOLERANCE
}

export function setAnswerTolerance(db: DB, level: Tolerance) {
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(ANSWER_TOLERANCE_KEY, String(level))
}
