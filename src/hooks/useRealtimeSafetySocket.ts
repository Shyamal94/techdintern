import { useCallback, useEffect, useRef, useState } from 'react';
import type { LiveSharePayload } from '../types/safety';

export interface RealtimeRoomEvent {
  id: string;
  timestamp: string;
  type: string;
  message: string;
}

interface UseRealtimeSafetySocketReturn {
  connected: boolean;
  remoteShare: LiveSharePayload | null;
  roomEvents: RealtimeRoomEvent[];
  subscribeToRoom: (shareCode: string) => void;
  startTripRoom: (share: LiveSharePayload) => void;
  sendTelemetry: (shareCode: string, lat: number, lng: number, etaMinutes: number, speedKmh?: number) => void;
  sendCheckIn: (shareCode: string) => void;
  triggerSosBroadcast: (shareCode: string, lat: number, lng: number, reason: string) => void;
  updateTripStatus: (shareCode: string, status: 'active' | 'arrived' | 'cancelled') => void;
}

export function useRealtimeSafetySocket(): UseRealtimeSafetySocketReturn {
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const activeSubscriptionRef = useRef<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [remoteShare, setRemoteShare] = useState<LiveSharePayload | null>(null);
  const [roomEvents, setRoomEvents] = useState<RealtimeRoomEvent[]>([]);

  const sendRaw = useCallback((payload: unknown) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }, []);

  useEffect(() => {
    let isDisposed = false;
    let attempt = 0;

    function connect() {
      if (isDisposed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/ws`;
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        if (isDisposed) return;
        attempt = 0;
        setConnected(true);
        if (activeSubscriptionRef.current) {
          ws.send(JSON.stringify({ type: 'subscribe', shareCode: activeSubscriptionRef.current }));
        }
      };

      ws.onmessage = (evt) => {
        if (isDisposed) return;
        try {
          const msg = JSON.parse(String(evt.data)) as {
            type?: string;
            share?: LiveSharePayload;
            events?: RealtimeRoomEvent[];
            event?: RealtimeRoomEvent | null;
          };
          if (msg.type === 'room:init' && msg.share) {
            setRemoteShare(msg.share);
            setRoomEvents(msg.events ?? []);
          } else if ((msg.type === 'telemetry:update' || msg.type === 'sos:alert') && msg.share) {
            setRemoteShare(msg.share);
            if (msg.event) {
              const newEvt = msg.event;
              setRoomEvents((prev) => {
                if (prev.some((e) => e.id === newEvt.id)) return prev;
                return [newEvt, ...prev].slice(0, 30);
              });
            }
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        if (isDisposed) return;
        setConnected(false);
        const delay = Math.min(8000, 800 * Math.pow(1.5, attempt));
        attempt += 1;
        reconnectTimerRef.current = window.setTimeout(connect, delay);
      };

      ws.onerror = () => {
        ws.close();
      };
    }

    connect();

    const heartbeat = window.setInterval(() => {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'ping' }));
      }
    }, 20000);

    return () => {
      isDisposed = true;
      window.clearInterval(heartbeat);
      if (reconnectTimerRef.current !== null) window.clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
    };
  }, []);

  const subscribeToRoom = useCallback(
    (shareCode: string) => {
      activeSubscriptionRef.current = shareCode;
      setRoomEvents([]);
      sendRaw({ type: 'subscribe', shareCode });
    },
    [sendRaw],
  );

  const startTripRoom = useCallback(
    (share: LiveSharePayload) => {
      activeSubscriptionRef.current = share.shareCode;
      sendRaw({ type: 'trip:start', shareCode: share.shareCode, share });
    },
    [sendRaw],
  );

  const sendTelemetry = useCallback(
    (shareCode: string, lat: number, lng: number, etaMinutes: number, speedKmh?: number) => {
      sendRaw({ type: 'trip:telemetry', shareCode, lat, lng, etaMinutes, speedKmh });
    },
    [sendRaw],
  );

  const sendCheckIn = useCallback(
    (shareCode: string) => {
      sendRaw({ type: 'trip:checkin', shareCode });
    },
    [sendRaw],
  );

  const triggerSosBroadcast = useCallback(
    (shareCode: string, lat: number, lng: number, reason: string) => {
      sendRaw({ type: 'sos:trigger', shareCode, lat, lng, reason });
    },
    [sendRaw],
  );

  const updateTripStatus = useCallback(
    (shareCode: string, status: 'active' | 'arrived' | 'cancelled') => {
      sendRaw({ type: 'trip:status', shareCode, status });
    },
    [sendRaw],
  );

  return {
    connected,
    remoteShare,
    roomEvents,
    subscribeToRoom,
    startTripRoom,
    sendTelemetry,
    sendCheckIn,
    triggerSosBroadcast,
    updateTripStatus,
  };
}
