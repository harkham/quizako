import { io, type Socket } from 'socket.io-client'

export const socket: Socket = io({ autoConnect: false })

export function connectSocket() {
  if (!socket.connected) socket.connect()
}

export function disconnectSocket() {
  if (socket.connected) socket.disconnect()
}

export function emitAck<T extends { ok: boolean; error?: string }>(event: string, payload: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    socket.timeout(10_000).emit(event, payload, (err: Error | null, res: T) => {
      if (err) return reject(new Error('Le serveur ne répond pas.'))
      if (!res.ok) return reject(new Error(res.error ?? 'Erreur inconnue.'))
      resolve(res)
    })
  })
}
