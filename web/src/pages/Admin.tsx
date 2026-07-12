import { useEffect, useState } from 'react'
import { api } from '../api'
import { ADMIN_DB_PAGE_SIZE as DB_PAGE_SIZE } from '../config'
import { useAuth } from '../auth'
import PageTransition from '../components/PageTransition'
import GlassCard from '../components/GlassCard'
import NeonInput from '../components/NeonInput'
import NeonButton from '../components/NeonButton'
import Avatar from '../components/Avatar'

type AdminQuestion = {
  id: number
  idx: number
  text: string
  answer: string
  accepted: string
  answerNormalized?: string
  domain?: string
  factKey: string
}
type AdminGame = {
  code: string
  theme: string
  status: string
  mode: string
  numQuestions: number
  date: string
  questions: AdminQuestion[]
}
type AdminDaily = { date: string; theme: string; status: string; questions: AdminQuestion[] }

type AdminUser = {
  id: number
  pseudo: string
  avatar: string
  createdAt: string
  winStreak: number
  gamesPlayed: number
}

type QuestionEntry = {
  id: number
  source: 'game' | 'daily'
  gameCode: string | null
  theme: string
  date: string
  idx: number
  text: string
  answer: string
  factKey: string
  domain: string
}
type DuplicateGroup = { label: string; count: number; entries: QuestionEntry[] }
type Duplicates = { factKeys: DuplicateGroup[]; answers: DuplicateGroup[] }

function formatDate(date: string) {
  // SQLite renvoie "YYYY-MM-DD HH:MM:SS" (UTC) : conversion en ISO avant parsing.
  // Les défis quotidiens n'ont qu'une date "YYYY-MM-DD", affichée telle quelle.
  if (!date.includes(' ')) return date
  return new Date(date.replace(' ', 'T') + 'Z').toLocaleString('fr-FR')
}

function parseAccepted(accepted: string): string[] {
  try {
    const parsed = JSON.parse(accepted)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function QuestionRow({ q }: { q: AdminQuestion }) {
  const accepted = parseAccepted(q.accepted)
  return (
    <div className="rounded-lg px-3 py-2 text-sm odd:bg-white/[0.03]">
      <p className="font-medium text-slate-200">
        <span className="text-slate-500">#{q.idx + 1}</span> {q.text}
      </p>
      <p className="mt-1 text-slate-400">
        Réponse : <span className="font-semibold text-neon-cyan">{q.answer}</span>
        {q.answerNormalized && <span className="ml-2 text-xs text-slate-500">(normalisée : {q.answerNormalized})</span>}
      </p>
      <p className="mt-0.5 text-xs text-slate-500">
        {accepted.length > 0 && <>Acceptées : {accepted.join(', ')} · </>}
        {q.domain && <>Domaine : {q.domain} · </>}
        {q.factKey && <>Fact key : {q.factKey} · </>}
        id {q.id}
      </p>
    </div>
  )
}

// Question à plat avec son contexte (résultat de recherche ou membre d'un groupe de doublons).
function EntryRow({ e }: { e: QuestionEntry }) {
  return (
    <div className="rounded-lg px-3 py-2 text-sm odd:bg-white/[0.03]">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
        {e.source === 'game' ? (
          <span className="rounded bg-white/5 px-1.5 py-0.5 font-mono">{e.gameCode}</span>
        ) : (
          <span className="rounded bg-neon-violet/15 px-1.5 py-0.5 font-medium text-neon-violet">défi du jour</span>
        )}
        <span className="font-medium text-slate-400">{e.theme}</span>
        <span>{formatDate(e.date)}</span>
        <span>· id {e.id}</span>
      </p>
      <p className="mt-1 font-medium text-slate-200">{e.text}</p>
      <p className="mt-0.5 text-slate-400">
        Réponse : <span className="font-semibold text-neon-cyan">{e.answer}</span>
        <span className="ml-2 text-xs text-slate-500">
          {e.factKey && <>Fact key : {e.factKey}</>}
          {e.domain && <> · Domaine : {e.domain}</>}
        </span>
      </p>
    </div>
  )
}

function DuplicateSection({ title, hint, groups }: { title: string; hint: string; groups: DuplicateGroup[] }) {
  return (
    <div className="mb-4">
      <p className="mb-1 px-1 text-sm font-semibold text-slate-300">
        {title} <span className="text-slate-500">({groups.length})</span>
      </p>
      <p className="mb-2 px-1 text-xs text-slate-500">{hint}</p>
      {groups.length === 0 ? (
        <p className="px-1 text-sm text-emerald-400">Aucun doublon détecté. ✅</p>
      ) : (
        <div className="flex flex-col gap-1">
          {groups.map((g) => (
            <details key={g.label} className="rounded-lg bg-rose-400/[0.06]">
              <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 rounded-lg px-3 py-2 select-none">
                <span className="rounded bg-rose-400/20 px-1.5 py-0.5 text-xs font-bold text-rose-300">×{g.count}</span>
                <span className="font-medium text-slate-200">{g.label}</span>
              </summary>
              <div className="flex flex-col gap-1 px-2 pb-2">
                {g.entries.map((e) => (
                  <EntryRow key={`${e.source}-${e.id}`} e={e} />
                ))}
              </div>
            </details>
          ))}
        </div>
      )}
    </div>
  )
}

type DbColumn = { name: string; type: string; pk: boolean }
type DbTable = { name: string; rowCount: number; columns: DbColumn[] }
type DbRows = { columns: DbColumn[]; rows: Record<string, unknown>[]; total: number; limit: number; offset: number }

function CellValue({ value }: { value: unknown }) {
  if (value === null || value === undefined) return <span className="text-slate-600 italic">null</span>
  const text = String(value)
  return (
    <span className="block max-w-72 truncate" title={text.length > 48 ? text : undefined}>
      {text}
    </span>
  )
}

// Navigateur de base de données : liste des tables, puis contenu paginé de la table choisie.
function DatabaseSection() {
  const [tables, setTables] = useState<DbTable[] | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [offset, setOffset] = useState(0)
  const [data, setData] = useState<DbRows | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api<{ tables: DbTable[] }>('/api/admin/db')
      .then((r) => setTables(r.tables))
      .catch((err) => setError(err instanceof Error ? err.message : 'Erreur.'))
  }, [])

  useEffect(() => {
    if (!selected) return
    api<DbRows>(`/api/admin/db/${selected}?limit=${DB_PAGE_SIZE}&offset=${offset}`)
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : 'Erreur.'))
  }, [selected, offset])

  function selectTable(name: string) {
    setSelected(name === selected ? null : name)
    setOffset(0)
    setData(null)
  }

  if (error) return <GlassCard className="py-8 text-center text-rose-400">{error}</GlassCard>
  if (!tables) return <GlassCard className="py-8 text-center text-slate-400">Chargement…</GlassCard>

  return (
    <GlassCard>
      <div className="flex flex-wrap gap-1.5">
        {tables.map((t) => (
          <button
            key={t.name}
            onClick={() => selectTable(t.name)}
            className={`cursor-pointer rounded-lg px-2.5 py-1 font-mono text-xs transition-colors ${
              t.name === selected
                ? 'bg-neon-cyan/20 text-neon-cyan'
                : 'bg-white/5 text-slate-300 hover:bg-white/10'
            }`}
          >
            {t.name} <span className={t.name === selected ? 'text-neon-cyan/70' : 'text-slate-500'}>{t.rowCount}</span>
          </button>
        ))}
      </div>

      {selected && !data && <p className="py-6 text-center text-sm text-slate-400">Chargement…</p>}
      {selected && data && (
        <>
          {data.total === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">Table vide.</p>
          ) : (
            <>
              <div className="mt-3 overflow-x-auto rounded-lg bg-white/[0.02]">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-white/10 text-slate-400">
                      {data.columns.map((c) => (
                        <th key={c.name} className="px-3 py-2 whitespace-nowrap">
                          {c.pk && <span title="Clé primaire">🔑 </span>}
                          {c.name} <span className="font-normal text-slate-600">{c.type.toLowerCase()}</span>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.rows.map((row, i) => (
                      <tr key={i} className="align-top text-slate-300 odd:bg-white/[0.03]">
                        {data.columns.map((c) => (
                          <td key={c.name} className="px-3 py-1.5 whitespace-nowrap">
                            <CellValue value={row[c.name]} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
                <button
                  onClick={() => setOffset(Math.max(0, offset - DB_PAGE_SIZE))}
                  disabled={offset === 0}
                  className="cursor-pointer rounded-lg bg-white/5 px-2.5 py-1 transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  ← Précédent
                </button>
                <span>
                  Lignes {offset + 1}–{offset + data.rows.length} sur {data.total} (les plus récentes d'abord)
                </span>
                <button
                  onClick={() => setOffset(offset + DB_PAGE_SIZE)}
                  disabled={offset + data.rows.length >= data.total}
                  className="cursor-pointer rounded-lg bg-white/5 px-2.5 py-1 transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Suivant →
                </button>
              </div>
            </>
          )}
        </>
      )}
    </GlassCard>
  )
}

const TOLERANCE_LEVELS = [
  {
    value: 0,
    label: 'Stricte',
    hint: 'Aucune faute tolérée : correspondance exacte (accents, casse, ponctuation et article initial déjà ignorés).',
  },
  {
    value: 1,
    label: 'Équilibrée',
    hint: '1 faute par mot dès 4 lettres, 2 dès 9 (inversion de lettres comprise). Mots courts et nombres exigés exacts.',
  },
  {
    value: 2,
    label: 'Large',
    hint: '1 faute par mot dès 3 lettres, 2 dès 8, 3 dès 12. Les nombres restent exigés exacts.',
  },
] as const

// Tolérance orthographique de la validation automatique des réponses, appliquée à tous les
// modes sans validation manuelle : défi du jour, révision, plateau, survie et la validation
// auto du multijoueur.
function ToleranceSection() {
  const [level, setLevel] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    api<{ answerTolerance: number }>('/api/admin/settings')
      .then((r) => setLevel(r.answerTolerance))
      .catch((err) => setError(err instanceof Error ? err.message : 'Erreur.'))
  }, [])

  async function save(value: number) {
    setSaving(true)
    setError('')
    try {
      const r = await api<{ answerTolerance: number }>('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({ answerTolerance: value }),
      })
      setLevel(r.answerTolerance)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <GlassCard>
      <p className="text-sm text-slate-400">
        Fautes de frappe pardonnées lors de la correction automatique des réponses — tous les modes sans validation
        manuelle : défi du jour, révision, plateau, survie et la validation auto en multijoueur.
      </p>
      {level === null && !error && <p className="mt-3 text-sm text-slate-400">Chargement…</p>}
      {level !== null && (
        <div className="mt-3 flex flex-wrap gap-2">
          {TOLERANCE_LEVELS.map((t) => (
            <button
              key={t.value}
              onClick={() => save(t.value)}
              disabled={saving}
              className={`cursor-pointer rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                t.value === level ? 'bg-neon-cyan/20 text-neon-cyan' : 'bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}
      {level !== null && (
        <p className="mt-2 text-xs text-slate-500">{TOLERANCE_LEVELS.find((t) => t.value === level)?.hint}</p>
      )}
      {error && <p className="mt-2 text-xs text-rose-400">{error}</p>}
    </GlassCard>
  )
}

const TABS = [
  { id: 'questions', label: '📋 Questions' },
  { id: 'duplicates', label: '🔁 Doublons' },
  { id: 'users', label: '👤 Comptes' },
  { id: 'db', label: '🗄️ Base de données' },
  { id: 'settings', label: '⚙️ Réglages' },
] as const
type TabId = (typeof TABS)[number]['id']

function StatusBadge({ status }: { status: string }) {
  const color =
    status === 'finished' || status === 'ready'
      ? 'text-emerald-400'
      : status === 'failed'
        ? 'text-rose-400'
        : 'text-amber-400'
  return <span className={`text-xs font-semibold uppercase ${color}`}>{status}</span>
}

export default function Admin() {
  const { user: me } = useAuth()
  const [games, setGames] = useState<AdminGame[] | null>(null)
  const [daily, setDaily] = useState<AdminDaily[]>([])
  const [users, setUsers] = useState<AdminUser[]>([])
  const [duplicates, setDuplicates] = useState<Duplicates | null>(null)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<QuestionEntry[]>([])
  const [truncated, setTruncated] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [deletingUserId, setDeletingUserId] = useState<number | null>(null)
  const [tab, setTab] = useState<TabId>('questions')

  function load() {
    api<{ games: AdminGame[]; daily: AdminDaily[] }>('/api/admin/questions')
      .then((r) => {
        setGames(r.games)
        setDaily(r.daily)
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Erreur.'))
    api<Duplicates>('/api/admin/duplicates')
      .then(setDuplicates)
      .catch((err) => setError(err instanceof Error ? err.message : 'Erreur.'))
    api<{ users: AdminUser[] }>('/api/admin/users')
      .then((r) => setUsers(r.users))
      .catch((err) => setError(err instanceof Error ? err.message : 'Erreur.'))
  }

  useEffect(load, [])

  async function deleteUser(u: AdminUser) {
    if (
      !window.confirm(
        `Supprimer le compte « ${u.pseudo} » ? Toutes ses données (réponses, scores, succès) et les parties qu'il a créées seront supprimées. Cette action est irréversible.`
      )
    )
      return
    setDeletingUserId(u.id)
    try {
      await api(`/api/admin/users/${u.id}`, { method: 'DELETE' })
      load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur.')
    } finally {
      setDeletingUserId(null)
    }
  }

  async function resetDatabase() {
    if (
      !window.confirm(
        'Supprimer toutes les données (parties, questions, défis, scores, succès) ? Les comptes joueurs sont conservés. Cette action est irréversible.'
      )
    )
      return
    setResetting(true)
    try {
      await api('/api/admin/reset', { method: 'POST' })
      load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur.')
    } finally {
      setResetting(false)
    }
  }

  const searching = query.trim().length >= 2
  useEffect(() => {
    if (!searching) {
      setResults([])
      setTruncated(false)
      return
    }
    const timer = setTimeout(() => {
      api<{ results: QuestionEntry[]; truncated: boolean }>(`/api/admin/search?q=${encodeURIComponent(query.trim())}`)
        .then((r) => {
          setResults(r.results)
          setTruncated(r.truncated)
        })
        .catch(() => setResults([]))
    }, 250)
    return () => clearTimeout(timer)
  }, [query, searching])

  if (error) return <p className="mt-16 text-center text-rose-400">{error}</p>
  if (!games) return <p className="mt-16 text-center text-slate-400">Chargement…</p>

  return (
    <PageTransition>
      <h1 className="mb-6 text-center font-display text-2xl font-bold tracking-widest uppercase">🛠️ Admin</h1>

      <div className="mb-6 flex flex-wrap justify-center gap-2">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`cursor-pointer rounded-lg px-3 py-1.5 font-display text-sm font-bold tracking-wider uppercase transition-colors ${
              tab === t.id ? 'bg-neon-cyan/20 text-neon-cyan' : 'bg-white/5 text-slate-400 hover:bg-white/10 hover:text-slate-200'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'questions' && (
        <>
          <NeonInput
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Rechercher une question, une réponse ou un factKey (insensible aux accents)…"
            className="mb-6"
          />

          {searching ? (
            <>
              <h2 className="mb-3 font-display text-lg font-bold tracking-wider uppercase">
                Résultats <span className="text-slate-500">({results.length}{truncated ? '+' : ''})</span>
              </h2>
              {results.length === 0 ? (
                <GlassCard className="py-8 text-center text-slate-400">Aucune question ne correspond.</GlassCard>
              ) : (
                <GlassCard className="flex flex-col gap-1">
                  {truncated && (
                    <p className="px-3 py-1 text-xs text-amber-400">Résultats tronqués : affine ta recherche.</p>
                  )}
                  {results.map((e) => (
                    <EntryRow key={`${e.source}-${e.id}`} e={e} />
                  ))}
                </GlassCard>
              )}
            </>
          ) : (
            <>
              <h2 className="mb-3 font-display text-lg font-bold tracking-wider uppercase">Parties</h2>
              {games.length === 0 ? (
                <GlassCard className="mb-8 py-8 text-center text-slate-400">Aucune partie en base.</GlassCard>
              ) : (
                <GlassCard className="mb-8 flex flex-col gap-1">
                  {games.map((g) => (
                    <details key={g.code} className="rounded-lg odd:bg-white/[0.03]">
                      <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-3 py-2 select-none">
                        <span className="font-mono text-xs text-slate-500">{g.code}</span>
                        <span className="font-medium text-slate-200">{g.theme}</span>
                        <StatusBadge status={g.status} />
                        <span className="text-xs text-slate-500">
                          {g.mode} · {g.questions.length}/{g.numQuestions} questions · {formatDate(g.date)}
                        </span>
                      </summary>
                      <div className="flex flex-col gap-1 px-2 pb-2">
                        {g.questions.length === 0 ? (
                          <p className="px-3 py-2 text-sm text-slate-500">Aucune question générée.</p>
                        ) : (
                          g.questions.map((q) => <QuestionRow key={q.id} q={q} />)
                        )}
                      </div>
                    </details>
                  ))}
                </GlassCard>
              )}

              <h2 className="mb-3 font-display text-lg font-bold tracking-wider uppercase">Défis quotidiens</h2>
              {daily.length === 0 ? (
                <GlassCard className="py-8 text-center text-slate-400">Aucun défi quotidien en base.</GlassCard>
              ) : (
                <GlassCard className="flex flex-col gap-1">
                  {daily.map((d) => (
                    <details key={d.date} className="rounded-lg odd:bg-white/[0.03]">
                      <summary className="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-3 py-2 select-none">
                        <span className="font-mono text-xs text-slate-500">{d.date}</span>
                        <span className="font-medium text-slate-200">{d.theme}</span>
                        <StatusBadge status={d.status} />
                        <span className="text-xs text-slate-500">{d.questions.length} questions</span>
                      </summary>
                      <div className="flex flex-col gap-1 px-2 pb-2">
                        {d.questions.length === 0 ? (
                          <p className="px-3 py-2 text-sm text-slate-500">Aucune question générée.</p>
                        ) : (
                          d.questions.map((q) => <QuestionRow key={q.id} q={q} />)
                        )}
                      </div>
                    </details>
                  ))}
                </GlassCard>
              )}
            </>
          )}
        </>
      )}

      {tab === 'duplicates' && (
        <GlassCard>
          {!duplicates ? (
            <p className="py-4 text-center text-slate-400">Chargement…</p>
          ) : (
            <>
              <DuplicateSection
                title="Même factKey"
                hint="Deux questions sur le même fait, toutes sources confondues — interdit par l'anti-répétition (fenêtre : 800 dernières questions ; défis du jour dédupliqués séparément)."
                groups={duplicates.factKeys}
              />
              <DuplicateSection
                title="Même réponse sur le même thème"
                hint="Une même réponse peut servir des thèmes différents, mais pas deux fois le même thème (fenêtre : 100 dernières réponses du thème)."
                groups={duplicates.answers}
              />
            </>
          )}
        </GlassCard>
      )}

      {tab === 'users' &&
        (users.length === 0 ? (
          <GlassCard className="py-8 text-center text-slate-400">Aucun compte en base.</GlassCard>
        ) : (
          <GlassCard className="flex flex-col gap-1">
            {users.map((u) => (
              <div
                key={u.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-3 py-2 odd:bg-white/[0.03]"
              >
                <Avatar seed={u.avatar} size={26} />
                <span className="font-medium text-slate-200">{u.pseudo}</span>
                {u.id === me?.id && (
                  <span className="rounded bg-neon-cyan/15 px-1.5 py-0.5 text-xs font-medium text-neon-cyan">toi</span>
                )}
                <span className="text-xs text-slate-500">
                  {u.gamesPlayed} partie{u.gamesPlayed > 1 ? 's' : ''} · série {u.winStreak} · inscrit le{' '}
                  {formatDate(u.createdAt)} · id {u.id}
                </span>
                {u.id !== me?.id && (
                  <button
                    onClick={() => deleteUser(u)}
                    disabled={deletingUserId !== null}
                    className="ml-auto cursor-pointer rounded-lg bg-rose-500/15 px-2.5 py-1 text-xs font-semibold text-rose-300 transition-colors hover:bg-rose-500/30 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {deletingUserId === u.id ? 'Suppression…' : 'Supprimer'}
                  </button>
                )}
              </div>
            ))}
          </GlassCard>
        ))}

      {tab === 'db' && <DatabaseSection />}

      {tab === 'settings' && (
        <>
          <h2 className="mb-3 font-display text-lg font-bold tracking-wider uppercase">✍️ Tolérance des réponses</h2>
          <div className="mb-8">
            <ToleranceSection />
          </div>

          <h2 className="mb-3 font-display text-lg font-bold tracking-wider uppercase text-rose-400">
            ⚠️ Zone dangereuse
          </h2>
          <GlassCard className="flex flex-wrap items-center justify-between gap-4">
            <p className="text-sm text-slate-400">
              Supprime toutes les parties, questions, défis quotidiens, scores et succès.
              <br />
              Les comptes joueurs sont conservés.
            </p>
            <NeonButton variant="danger" onClick={resetDatabase} disabled={resetting}>
              {resetting ? 'Réinitialisation…' : 'Réinitialiser la base'}
            </NeonButton>
          </GlassCard>
        </>
      )}
    </PageTransition>
  )
}
