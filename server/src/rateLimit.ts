import type { FastifyReply, FastifyRequest } from 'fastify'

// Limiteur de débit en mémoire par IP (fenêtre fixe), sous forme de preHandler Fastify.
// Comme l'état des parties, il est local au process : suffisant pour ce déploiement
// mono-process, sans dépendance externe. Protège les routes qui acceptent des
// identifiants (login/register) contre le brute-force.
export function rateLimit(max: number, windowMs: number, now: () => number = Date.now) {
  const hits = new Map<string, { count: number; resetAt: number }>()
  return async (req: FastifyRequest, reply: FastifyReply) => {
    const t = now()
    // Purge paresseuse des fenêtres expirées : borne la mémoire face à des IPs qui ne reviennent pas.
    if (hits.size > 10_000) {
      for (const [ip, h] of hits) if (h.resetAt <= t) hits.delete(ip)
    }
    const h = hits.get(req.ip)
    if (!h || h.resetAt <= t) {
      hits.set(req.ip, { count: 1, resetAt: t + windowMs })
      return
    }
    if (++h.count > max) {
      return reply.code(429).send({ error: 'Trop de tentatives. Réessayez dans une minute.' })
    }
  }
}
