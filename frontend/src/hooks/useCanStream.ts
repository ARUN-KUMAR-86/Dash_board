import { useCallback, useEffect, useRef, useState } from 'react'
import { CANMode, TelemetryPayload } from '../types/telemetry'

export function useCanStream() {
  const [telemetry, setTelemetry] = useState<TelemetryPayload | null>(null)
  const [wsConnected, setWsConnected] = useState(false)
  const [lastError, setLastError] = useState<string | null>(null)
  const wsRef = useRef<WebSocket | null>(null)
  const reconnectTimer = useRef<number | null>(null)

  useEffect(() => {
    let cancelled = false

    const connect = () => {
      if (cancelled) return
      const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws'
      const wsUrl = `${protocol}://${window.location.host}/ws/telemetry`
      const ws = new WebSocket(wsUrl)
      wsRef.current = ws

      ws.onopen = () => {
        setWsConnected(true)
        setLastError(null)
      }
      ws.onmessage = (evt) => {
        try {
          const parsed = JSON.parse(evt.data) as TelemetryPayload
          setTelemetry(parsed)
        } catch {
          // ignore malformed packet
        }
      }
      ws.onerror = () => {
        setWsConnected(false)
        setLastError('Telemetry stream error')
      }
      ws.onclose = () => {
        setWsConnected(false)
        if (!cancelled) {
          reconnectTimer.current = window.setTimeout(connect, 1000)
        }
      }
    }

    connect()
    return () => {
      cancelled = true
      if (reconnectTimer.current !== null) window.clearTimeout(reconnectTimer.current)
      wsRef.current?.close()
    }
  }, [])

  const postJson = useCallback(async (url: string, body: unknown) => {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!res.ok) {
        const txt = await res.text()
        setLastError(txt || `HTTP ${res.status}`)
        return null
      }
      setLastError(null)
      return await res.json()
    } catch (e) {
      setLastError(String(e))
      return null
    }
  }, [])

  const sendControls = useCallback(
    (payload: Record<string, unknown>) => postJson('/api/controls', payload),
    [postJson]
  )

  const toggleEcu = useCallback(
    (ecuId: string, enabled: boolean) => postJson(`/api/ecus/${ecuId}`, { enabled }),
    [postJson]
  )

  const setFault = useCallback(
    (name: string, value: unknown, ecu?: string) =>
      postJson('/api/diagnostics/fault', { name, value, ecu }),
    [postJson]
  )

  const clearFaults = useCallback(
    () => postJson('/api/diagnostics/clear', {}),
    [postJson]
  )

  const configureBus = useCallback(
    (cfg: { transport?: string; channel?: string; baudrate?: number; mode?: CANMode }) =>
      postJson('/api/bus/config', cfg),
    [postJson]
  )

  const setLoggerPaused = useCallback(
    (paused: boolean) => postJson('/api/logs/pause', { paused }),
    [postJson]
  )

  const clearLogs = useCallback(() => postJson('/api/logs/clear', {}), [postJson])

  const sendRawFrame = useCallback(
    (payload: {
      can_id: string
      data_hex: string
      is_extended?: boolean
      is_fd?: boolean
      override_ecu?: boolean
    }) => postJson('/api/tx/frame', payload),
    [postJson]
  )

  const sendSignalMessage = useCallback(
    (payload: {
      message_name: string
      signals: Record<string, unknown>
      override_ecu?: boolean
      cyclic?: boolean
      period_ms?: number
    }) => postJson('/api/tx/signal', payload),
    [postJson]
  )

  const addTxJob = useCallback(
    (payload: {
      label: string
      can_id: string
      data_hex: string
      period_ms: number
      is_extended: boolean
      is_fd: boolean
      override_ecu: boolean
    }) => postJson('/api/tx/jobs', payload),
    [postJson]
  )

  const toggleTxJob = useCallback(
    (jobId: string, enabled: boolean) =>
      postJson(`/api/tx/jobs/${jobId}/toggle`, { enabled }),
    [postJson]
  )

  const deleteTxJob = useCallback(async (jobId: string) => {
    try {
      const res = await fetch(`/api/tx/jobs/${jobId}`, { method: 'DELETE' })
      if (!res.ok) setLastError(`HTTP ${res.status}`)
      return await res.json()
    } catch (e) {
      setLastError(String(e))
      return null
    }
  }, [])

  const clearTxOverrides = useCallback(
    () => postJson('/api/tx/override/clear', {}),
    [postJson]
  )

  return {
    telemetry,
    wsConnected,
    lastError,
    sendControls,
    toggleEcu,
    setFault,
    clearFaults,
    configureBus,
    setLoggerPaused,
    clearLogs,
    sendRawFrame,
    sendSignalMessage,
    addTxJob,
    toggleTxJob,
    deleteTxJob,
    clearTxOverrides,
  }
}
